package api

import (
	"context"
	"crypto/hmac"
	"crypto/sha256"
	"encoding/hex"
	"errors"
	"log"
	"net/http"
	"strconv"
	"strings"
	"time"

	"github.com/gin-gonic/gin"
	"github.com/google/uuid"

	"avikeep/internal/auth"
	"avikeep/internal/db"
	"avikeep/internal/email"
	"avikeep/internal/middleware"
	"avikeep/internal/security"
	"avikeep/internal/useragent"
	"avikeep/internal/vaultlock"
)

// ─── Signing in ─────────────────────────────────────────────────────────────
//
// The password stays in the browser (internal/auth): it asks for the account's
// salt (prelogin), derives the sign-in key and sends that (signIn).

const (
	// minIterations is what a new password is stretched with, and the least
	// that is accepted. The database has the same limit.
	minIterations = 600_000
	maxIterations = 10_000_000
)

// prelogin — POST /api/auth/prelogin. The salt and rounds of an account. An
// address without one gets a made-up salt that stays the same, so the answer
// does not tell who has an account here.
func (h *Handler) preloginInfo(c *gin.Context) {
	var req struct {
		Email string `json:"email"`
	}
	if !read(c, &req) {
		return
	}
	address := db.NormalizeEmail(req.Email)
	if !db.ValidEmail(address) {
		refuse(c, http.StatusBadRequest, "EMAIL_INVALID", "that is not an email address")
		return
	}
	in, err := h.DB.GetSignIn(c, address)
	switch {
	case errors.Is(err, db.ErrNotFound):
		salt, err := h.madeUpSalt(c, address)
		if err != nil {
			h.signInUnavailable(c, err)
			return
		}
		c.JSON(http.StatusOK, gin.H{"salt": salt, "iterations": minIterations})
	case err != nil:
		h.signInUnavailable(c, err)
	default:
		c.JSON(http.StatusOK, gin.H{"salt": in.Password.Salt, "iterations": in.Password.Iterations})
	}
}

func (h *Handler) madeUpSalt(ctx context.Context, address string) (string, error) {
	h.prelogin.Lock()
	defer h.prelogin.Unlock()
	if h.prelogin.secret == "" {
		secret, err := h.DB.PreloginSecret(ctx)
		if err != nil {
			return "", err
		}
		h.prelogin.secret = secret
	}
	mac := hmac.New(sha256.New, []byte(h.prelogin.secret))
	mac.Write([]byte("avikeep/prelogin/v1\n" + address))
	return hex.EncodeToString(mac.Sum(nil)), nil
}

// signInUnavailable: without the database nobody can be let in, and no failure
// could be counted.
func (h *Handler) signInUnavailable(c *gin.Context, err error) {
	log.Printf("[signin] %v", err)
	c.Header("Retry-After", "5")
	refuse(c, http.StatusServiceUnavailable, "LOGIN_UNAVAILABLE", "signing in does not work right now, try again")
}

// signIn — POST /api/auth/login.
func (h *Handler) signIn(c *gin.Context) {
	var req struct {
		Email   string `json:"email"`
		Key     string `json:"sign_in_key"`
		Code    string `json:"code"`
		Captcha string `json:"captcha_token"`
	}
	if !read(c, &req) {
		return
	}
	address, code := db.NormalizeEmail(req.Email), strings.TrimSpace(req.Code)
	if !db.ValidEmail(address) || !auth.ValidKey(req.Key) || len(code) > 64 {
		invalid(c, "an email address and a sign-in key are needed")
		return
	}
	if !h.signInAllowed(c, address, req.Captcha) {
		return
	}

	in, err := h.DB.GetSignIn(c, address)
	if errors.Is(err, db.ErrNotFound) {
		auth.SameWork(c, req.Key)
		h.signInFailed(c, address, nil, "unknown_address")
		return
	}
	if err != nil {
		h.signInUnavailable(c, err)
		return
	}
	ok, stale, err := auth.CheckKey(c, req.Key, in.Password.Hash)
	if err != nil {
		h.signInUnavailable(c, err)
		return
	}
	if !ok {
		h.signInFailed(c, address, &in.User, "password")
		return
	}

	proven := db.Proven{How: "password", PasswordHash: in.Password.Hash}
	if in.TOTPEnabled {
		if proven.How, proven.SecondFactor = h.signInCode(c, address, in, code); !proven.SecondFactor {
			return
		}
	}
	if h.entryRefused(c, &in.User, in.HasPasskey && !proven.SecondFactor) {
		return
	}
	// The right credentials: whoever only mistyped starts over. A failure to
	// store that does not matter, the streak ends by itself.
	if err := h.Guard.Reset(c, c.ClientIP(), address); err != nil {
		log.Printf("[signin] could not reset the failures: %v", err)
	}
	signed := h.enter(c, &in.User, proven)
	if signed == nil {
		return
	}
	if stale {
		if hash, err := auth.HashKey(c, req.Key); err == nil {
			_ = h.DB.RehashPassword(c, in.ID, in.Password.Hash, hash)
		}
	}
	if proven.How == "backup_code" {
		left, _ := h.DB.CountBackupCodes(c, in.ID)
		h.notify([]uuid.UUID{in.ID}, noticeBackupCodeUsed, map[string]any{"left": left})
	}
	h.answerMe(c, signed, gin.H{"wrapped_key": in.WrappedKey})
}

// signInCode checks the second factor of a sign-in: a code of the authenticator
// app that was not used before, or a backup code. It says how the person
// signed in, or answers and returns false.
func (h *Handler) signInCode(c *gin.Context, address string, in *db.SignIn, code string) (how string, ok bool) {
	if code == "" {
		// The usual second step, not a failure.
		refuse(c, http.StatusUnauthorized, "TOTP_REQUIRED", "the code of your authenticator app is needed")
		return "", false
	}
	if step, right := vaultlock.CheckTOTP(in.TOTPSecret, code, time.Now()); right {
		err := h.DB.SpendCode(c, in.ID, step)
		if errors.Is(err, db.ErrCodeUsed) {
			// Right, but it was used before: no guess.
			h.recordFailedSignIn(c, address, &in.User, "code_already_used")
			refuse(c, http.StatusUnauthorized, "TOTP_ALREADY_USED", "that code was used already, wait for the next one")
			return "", false
		}
		if err != nil {
			h.signInUnavailable(c, err)
			return "", false
		}
		return "password", true
	}
	if hash, plausible := auth.HashBackupCode(code); plausible {
		spent, err := h.DB.SpendBackupCode(c, in.ID, hash)
		if err != nil {
			h.signInUnavailable(c, err)
			return "", false
		}
		if spent {
			return "backup_code", true
		}
	}
	h.signInFailed(c, address, &in.User, "code")
	return "", false
}

// signInAllowed checks the lock and the captcha before anything is compared.
func (h *Handler) signInAllowed(c *gin.Context, address, captcha string) bool {
	ip := c.ClientIP()
	st, err := h.Guard.Status(c, ip, address)
	if err != nil {
		h.signInUnavailable(c, err)
		return false
	}
	if st.Blocked {
		if h.once.Allow("blocked " + ip + " " + address) {
			who := h.access.Actor(c)
			who.Email = address
			h.record(c, who, db.Event{Action: "signin.blocked", Result: db.Denied})
		}
		signInLocked(c, st)
		return false
	}
	if h.asksForCaptcha(st) && !security.VerifyCaptcha(c, h.Config.CaptchaVerifyURL, h.Config.CaptchaSecret, captcha, ip) {
		refuse(c, http.StatusUnauthorized, "REQUIRE_CAPTCHA", "confirm that you are not a robot")
		return false
	}
	return true
}

// asksForCaptcha: only with a captcha service. A check of our own would be one
// that every script can pass; without a service, the limit on requests and the
// lock after ten failures are what slows down guessing.
func (h *Handler) asksForCaptcha(st security.Status) bool {
	return st.RequireCaptcha && h.Config.TurnstileWidget()
}

func signInLocked(c *gin.Context, st security.Status) {
	c.Header("Retry-After", strconv.Itoa(seconds(st.RetryAfter)))
	refuseWith(c, http.StatusTooManyRequests, "ACCOUNT_LOCKED", "too many failed attempts, try again later", gin.H{"retry_after": seconds(st.RetryAfter)})
}

// signInFailed counts a wrong answer and says so. Whether the address or the
// password was wrong stays between the server and its log.
func (h *Handler) signInFailed(c *gin.Context, address string, u *db.User, reason string) {
	// It counts also when the browser does not wait for the answer.
	ctx, cancel := context.WithTimeout(context.WithoutCancel(c.Request.Context()), 5*time.Second)
	defer cancel()
	ip := c.ClientIP()
	failures, warn, err := h.Guard.RecordFailure(ctx, ip, address)
	if err != nil {
		h.signInUnavailable(c, err)
		return
	}
	h.recordFailedSignIn(c, address, u, reason)
	if warn && u != nil {
		h.Mail.Queue(email.FailedSignIns(u.Email, u.FullName, failures, h.device(c), time.Now()))
	}
	st, err := h.Guard.Status(ctx, ip, address)
	switch {
	case err == nil && st.Blocked:
		signInLocked(c, st)
	case err == nil && h.asksForCaptcha(st):
		refuseWith(c, http.StatusUnauthorized, "INVALID_CREDENTIALS", "that does not match", gin.H{"captcha": true})
	default:
		refuse(c, http.StatusUnauthorized, "INVALID_CREDENTIALS", "that does not match")
	}
}

func (h *Handler) recordFailedSignIn(c *gin.Context, address string, u *db.User, reason string) {
	who, ev := h.access.Actor(c), db.Event{Action: "signin.failed", Result: db.Failure, Details: map[string]any{"reason": reason}}
	who.Email = address
	if u != nil {
		ev.TargetType, ev.TargetID, ev.TargetLabel = "person", u.ID.String(), u.Email
	}
	h.record(c, who, ev)
}

// record writes an entry that is not part of a transaction. Not being able to
// write it does not change the answer.
func (h *Handler) record(c *gin.Context, who db.Actor, ev db.Event) {
	ctx, cancel := context.WithTimeout(context.WithoutCancel(c.Request.Context()), 5*time.Second)
	defer cancel()
	if err := h.DB.Record(ctx, who, ev); err != nil {
		log.Printf("[audit] could not record %s: %v", ev.Action, err)
	}
}

// entryRefused answers when somebody with the right credentials may not come in
// now. It comes after the credentials, so that it tells nothing to anybody else.
//
// skipped: they showed only the password, although their account has a passkey.
// Where a second factor is required that is not enough. Without this rule a
// stolen password would open such an account, and the thief could set up the
// second factor of their choice.
func (h *Handler) entryRefused(c *gin.Context, u *db.User, skipped bool) bool {
	if u.MustChangePassword && u.PasswordExpiresAt != nil && time.Now().After(*u.PasswordExpiresAt) {
		h.recordFailedSignIn(c, u.Email, u, "first_password_expired")
		refuse(c, http.StatusForbidden, "FIRST_PASSWORD_EXPIRED", "this first password has expired, ask your administrator for a new one")
		return true
	}
	rules, err := h.DB.GetCompany(c)
	if err != nil {
		h.signInUnavailable(c, err)
		return true
	}
	now := time.Now()
	s := &db.Signed{UserID: u.ID, Email: u.Email, Role: u.Role, Status: u.Status, LastActivity: now, Company: *rules}
	r := middleware.Refuse(s, c.ClientIP(), now, middleware.OwnPassword)
	if r == nil && skipped && middleware.NeedsSecondFactor(s) {
		h.recordFailedSignIn(c, u.Email, u, "passkey_needed")
		refuse(c, http.StatusForbidden, "PASSKEY_NEEDED", "this account needs more than its password: sign in with its passkey")
		return true
	}
	if r == nil {
		return false
	}
	h.recordFailedSignIn(c, u.Email, u, strings.ToLower(r.Code))
	more := gin.H{}
	for k, v := range r.Details {
		more[k] = v
	}
	if r.Code == "ACCOUNT_DISABLED" && u.StatusReason != "" {
		more["reason"] = u.StatusReason
	}
	refuseWith(c, r.Status, r.Code, r.Message, more)
	return true
}

// enter opens the session of somebody who proved who they are, or answers and
// returns nil.
func (h *Handler) enter(c *gin.Context, u *db.User, proven db.Proven) *db.Signed {
	who := h.access.Actor(c)
	who.ID, who.Email, who.Role = u.ID, u.Email, string(u.Role)
	before, known, err := h.DB.KnownDevice(c, u.ID, who.IP, who.UserAgent)
	if err != nil {
		h.signInUnavailable(c, err)
		return nil
	}
	token, hash := middleware.NewToken()
	if _, err := h.DB.StartSession(c, who, hash, proven); err != nil {
		if errors.Is(err, db.ErrAccountChanged) {
			// The password was changed between the check and now.
			refuse(c, http.StatusUnauthorized, "INVALID_CREDENTIALS", "that does not match any more, try again")
			return nil
		}
		h.signInUnavailable(c, err)
		return nil
	}
	signed, err := h.DB.GetSigned(c, hash)
	if err != nil {
		h.signInUnavailable(c, err)
		return nil
	}
	h.access.SignIn(c, token)
	if before && !known {
		if p, err := h.DB.GetNotificationPreferences(c, u.ID); err == nil && p.LoginAlerts {
			h.Mail.Queue(email.NewDevice(u.Email, u.FullName, h.device(c), time.Now()))
		}
	}
	return signed
}

// ─── Who is signed in ───────────────────────────────────────────────────────

// me — GET /api/auth/me: the person, what they may do, and what the app has to
// ask them for before it can go on.
func (h *Handler) me(c *gin.Context) { h.answerMe(c, middleware.Signed(c), gin.H{}) }

func (h *Handler) answerMe(c *gin.Context, s *db.Signed, more gin.H) {
	in, err := h.DB.GetSignInByID(c, s.UserID)
	if err != nil {
		h.fail(c, "loading the account", err)
		return
	}
	space, err := h.DB.PersonalSpace(c, s.UserID)
	if err != nil {
		h.fail(c, "loading the space", err)
		return
	}
	p := s.Company.Policy
	more["user"] = person(&in.User)
	more["key_check"] = in.KeyCheck
	more["step"] = middleware.StepOf(s).String()
	more["blocked"] = ""
	if r := middleware.Refuse(s, c.ClientIP(), time.Now(), middleware.OwnPassword); r != nil {
		more["blocked"] = r.Code
	}
	more["permissions"] = s.Role.Permissions()
	more["storage"] = gin.H{"space_id": space.ID, "quota_bytes": space.QuotaBytes, "used_bytes": space.UsedBytes, "reserved_bytes": space.Reserved}
	more["session_id"] = s.SessionID
	more["idle_seconds"] = int(middleware.IdleLimit(s).Seconds()) // 0: no limit
	more["company"] = gin.H{
		"name": s.Company.Name, "maintenance": s.Company.Maintenance, "maintenance_note": s.Company.MaintenanceNote,
		"two_factor_required": middleware.NeedsSecondFactor(s),
		"public_links":        p.PublicLinks, "link_max_days": p.LinkMaxDays, "link_password_required": p.LinkPasswordRequired,
		"third_party_ai": p.ThirdPartyAI, "admins_open_personal": p.AdminsOpenPersonal,
		"may_create_confidential": mayCreateConfidential(s), "office_editor": h.Config.OnlyOffice.Enabled(),
		"trash_days": p.TrashDays, "versions_kept": p.VersionsKept, "max_file_bytes": h.Config.MaxUploadSize,
	}
	c.JSON(http.StatusOK, more)
}

// person is an account as its owner and administrators see it.
func person(u *db.User) gin.H {
	out := gin.H{
		"id": u.ID, "email": u.Email, "full_name": u.FullName, "role": u.Role, "status": u.Status, "created_at": u.CreatedAt,
		"totp_enabled": u.TOTPEnabled, "must_change_password": u.MustChangePassword, "key_locked": u.KeyLocked,
		"recovery_key_set_at": u.RecoveryKeySetAt, "avatar": avatarAddress(u.ID, u.AvatarAt),
	}
	if u.Status == db.Suspended {
		out["status_reason"] = u.StatusReason
	}
	if u.MustChangePassword {
		out["password_expires_at"] = u.PasswordExpiresAt
	}
	return out
}

// avatarAddress changes with every new picture, so browsers may keep it.
func avatarAddress(id uuid.UUID, at *time.Time) string {
	if at == nil {
		return ""
	}
	return "/api/people/" + id.String() + "/avatar?v=" + strconv.FormatInt(at.UnixMilli(), 36)
}

// signOut — POST /api/auth/logout.
func (h *Handler) signOut(c *gin.Context) {
	if err := h.DB.EndSession(c, h.access.Actor(c), middleware.Signed(c).SessionID); err != nil && !errors.Is(err, db.ErrNotFound) {
		h.fail(c, "signing out", err)
		return
	}
	h.access.SignOut(c)
	done(c)
}

// ─── Confirming that it is still them ───────────────────────────────────────

// reauth — POST /api/auth/reauth. The password, and a code with two-factor on,
// make the session fresh for ten minutes: enough for what could take the
// account away from its owner (middleware.Access.Fresh).
func (h *Handler) reauth(c *gin.Context) {
	var req struct {
		Key  string `json:"sign_in_key"`
		Code string `json:"code"`
	}
	if !read(c, &req) {
		return
	}
	if in := h.confirm(c, req.Key, req.Code, "reauth"); in != nil {
		c.JSON(http.StatusOK, gin.H{"fresh_for_seconds": int(middleware.FreshProofFor.Seconds())})
	}
}

// confirm checks the password of somebody who is signed in, and a second factor
// when the account has one. When both are right the session is fresh and the
// account is returned; otherwise it answers and returns nil.
//
// Wrong answers count per account, together with those at the Vault's "Forgot
// PIN"; from the fifth on the check rests. The answer never says which part was
// wrong, and is a 403: a 401 would tell the browser that the session is over.
func (h *Handler) confirm(c *gin.Context, key, code, purpose string) *db.SignIn {
	in, err := h.DB.GetSignInByID(c, middleware.UserID(c))
	if err != nil {
		h.fail(c, "loading the account", err)
		return nil
	}
	code = strings.TrimSpace(code)
	if !auth.ValidKey(key) {
		refuse(c, http.StatusBadRequest, "PASSWORD_REQUIRED", "the password is needed")
		return nil
	}
	if in.TOTPEnabled && code == "" {
		refuse(c, http.StatusBadRequest, "CODE_REQUIRED", "the code of your authenticator app is needed")
		return nil
	}
	if !h.checkCounted(c, in, in.Password.Hash, key, code, purpose) {
		return nil
	}
	return in
}

// checkCounted compares a sign-in key with a stored hash of this account, and a
// code when the account has two-factor on, under the one counter for wrong
// passwords inside a session.
func (h *Handler) checkCounted(c *gin.Context, in *db.SignIn, hash, key, code, purpose string) bool {
	// Before the transaction, which holds a lock: this takes a moment.
	keyOK, _, err := auth.CheckKey(c, key, hash)
	if err != nil {
		h.fail(c, "checking a password", err)
		return false
	}
	out, err := h.DB.ConfirmAccount(c, h.access.Actor(c), func(a db.CredentialAttempt) (bool, int64, error) {
		if !in.TOTPEnabled || purpose == purposeLockedKey {
			return keyOK, 0, nil
		}
		if step, ok := vaultlock.CheckTOTP(in.TOTPSecret, code, time.Now()); ok {
			return keyOK, step, nil
		}
		hash, ok := auth.HashBackupCode(code)
		if !ok {
			return false, 0, nil
		}
		ok, err := a.BackupCode(hash, keyOK) // used up only when the password is right too
		return keyOK && ok, 0, err
	}, vaultlock.AfterReauthFailure)
	if err != nil {
		h.fail(c, "checking a password", err)
		return false
	}
	return h.credentialsRight(c, in, out)
}

// credentialsRight answers for a counted check that did not pass.
func (h *Handler) credentialsRight(c *gin.Context, in *db.SignIn, out *db.CheckOutcome) bool {
	switch out.Status {
	case db.CheckOK:
		return true
	case db.CheckWrong:
		h.afterWrongPassword(c, &in.User, out.Failures)
		more := gin.H{}
		if out.RetryAfter > 0 {
			more["retry_after_seconds"] = seconds(out.RetryAfter)
		}
		refuseWith(c, http.StatusForbidden, "WRONG_CREDENTIALS", "wrong password or code", more)
	default:
		c.Header("Retry-After", strconv.Itoa(seconds(out.RetryAfter)))
		refuseWith(c, http.StatusTooManyRequests, "REAUTH_RESTING", "too many wrong attempts", gin.H{"retry_after_seconds": seconds(out.RetryAfter)})
	}
	return false
}

// afterWrongPassword tells the owner once per streak, and administrators from
// then on, that somebody inside a session does not know the password.
func (h *Handler) afterWrongPassword(c *gin.Context, u *db.User, failures int) {
	if failures < vaultlock.ReauthWaitFrom {
		return
	}
	if failures == vaultlock.ReauthWaitFrom {
		h.tellOwner(c, u, noticeConfirmFailures, map[string]any{"count": failures},
			"Somebody who is signed in to your account entered a wrong password or code "+strconv.Itoa(failures)+" times in a row.")
	}
	h.Raise(c.Request.Context(), confirmGuessing(c.ClientIP(), u.ID, failures))
}

// ─── Sessions and sign-ins ──────────────────────────────────────────────────

type sessionJSON struct {
	ID           uuid.UUID        `json:"id"`
	Email        string           `json:"email,omitempty"`
	FullName     string           `json:"full_name,omitempty"`
	UserID       *uuid.UUID       `json:"user_id,omitempty"`
	IP           string           `json:"ip"`
	Location     string           `json:"location"`
	Device       useragent.Parsed `json:"device"`
	SecondFactor bool             `json:"second_factor"`
	CreatedAt    time.Time        `json:"created_at"`
	LastActivity time.Time        `json:"last_activity"`
	Current      bool             `json:"current"`
}

func (h *Handler) mySessions(c *gin.Context) {
	all, err := h.DB.ListSessions(c, middleware.UserID(c), 200)
	if err != nil {
		h.fail(c, "listing sessions", err)
		return
	}
	c.JSON(http.StatusOK, gin.H{"sessions": sessions(all, middleware.Signed(c).SessionID, false)})
}

func sessions(all []db.Session, current uuid.UUID, withPerson bool) []sessionJSON {
	out := make([]sessionJSON, len(all))
	for i, s := range all {
		out[i] = sessionJSON{ID: s.ID, IP: s.IP, Location: s.Location, Device: useragent.Parse(s.UserAgent), SecondFactor: s.SecondFactor,
			CreatedAt: s.CreatedAt, LastActivity: s.LastActivity, Current: s.ID == current}
		if withPerson {
			out[i].Email, out[i].FullName, out[i].UserID = s.Email, s.FullName, &s.UserID
		}
	}
	return out
}

func (h *Handler) endMySession(c *gin.Context) {
	id, ok := pathID(c, "id")
	if !ok {
		return
	}
	if err := h.DB.EndSession(c, h.access.Actor(c), id); err != nil {
		h.fail(c, "ending a session", err)
		return
	}
	if id == middleware.Signed(c).SessionID {
		h.access.SignOut(c)
	}
	done(c)
}

func (h *Handler) endOtherSessions(c *gin.Context) {
	if err := h.DB.EndOtherSessions(c, h.access.Actor(c)); err != nil {
		h.fail(c, "ending the other sessions", err)
		return
	}
	done(c)
}

// mySignIns — GET /api/auth/sign-ins: where and when the account was opened, or
// somebody tried to.
func (h *Handler) mySignIns(c *gin.Context) { h.answerSignIns(c, middleware.UserID(c)) }

func (h *Handler) answerSignIns(c *gin.Context, user uuid.UUID) {
	limit, offset := page(c, 50, 200)
	entries, total, err := h.DB.SignInHistory(c, user, limit, offset)
	if err != nil {
		h.fail(c, "listing sign-ins", err)
		return
	}
	places, err := h.DB.SignInPlaces(c, user)
	if err != nil {
		h.fail(c, "listing sign-ins", err)
		return
	}
	type entry struct {
		At       time.Time        `json:"at"`
		Action   string           `json:"action"`
		Details  rawJSON          `json:"details"`
		IP       string           `json:"ip"`
		Location string           `json:"location"`
		Device   useragent.Parsed `json:"device"`
	}
	type place struct {
		IP        string           `json:"ip"`
		Location  string           `json:"location"`
		FirstSeen time.Time        `json:"first_seen"`
		LastSeen  time.Time        `json:"last_seen"`
		Count     int              `json:"count"`
		Last      string           `json:"last_action"`
		Device    useragent.Parsed `json:"device"`
	}
	history, by := make([]entry, len(entries)), make([]place, len(places))
	for i, e := range entries {
		history[i] = entry{e.At, e.Action, rawJSON(e.Details), e.IP, e.Location, useragent.Parse(e.UserAgent)}
	}
	for i, p := range places {
		by[i] = place{p.IP, p.Location, p.FirstSeen, p.LastSeen, p.Count, p.Last, useragent.Parse(p.UserAgent)}
	}
	c.JSON(http.StatusOK, gin.H{"history": history, "places": by, "total": total})
}

// rawJSON is JSON text from the database, passed on as it is.
type rawJSON string

func (j rawJSON) MarshalJSON() ([]byte, error) {
	if j == "" {
		return []byte("null"), nil
	}
	return []byte(j), nil
}
