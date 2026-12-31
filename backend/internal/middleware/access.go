package middleware

import (
	"context"
	"crypto/hmac"
	"crypto/rand"
	"crypto/sha256"
	"encoding/base64"
	"errors"
	"log"
	"net/http"
	"sync"
	"time"

	"github.com/gin-gonic/gin"
	"github.com/google/uuid"

	"avikeep/internal/company"
	"avikeep/internal/db"
)

// ─── Who a request is from, and whether it may go on ─────────────────────────
//
// Signing in gives the browser one random token in a cookie that scripts
// cannot read. The server stores its SHA-256 only. One query turns the cookie
// into the person, their session and the company's rules (db.GetSigned), so
// every request is decided by what is true now: suspending somebody, changing
// a role or ending a session works at once, everywhere.
//
// Refuse is the only place where the rules are applied. The websocket uses the
// same function when it is opened and every time access changes (internal/api,
// realtime.go).

// Step is what a person still has to do before the app is open to them. A
// route names the first step from which it can be used.
type Step int

const (
	// Always: usable whatever the rules say, so that the app can explain
	// what is missing, and signing out always works.
	Always Step = iota
	// OwnPassword: still signed in with a first password.
	OwnPassword
	// RecoveryKey: has not saved a recovery key.
	RecoveryKey
	// SecondFactor: the rules ask for two-factor and it is not on.
	SecondFactor
	// Ready: nothing is missing. Almost every route.
	Ready
)

// String is the step's name in the API.
func (s Step) String() string {
	switch s {
	case OwnPassword:
		return "password"
	case RecoveryKey:
		return "recovery_key"
	case SecondFactor:
		return "two_factor"
	}
	return ""
}

// StepOf says what the person still has to do.
func StepOf(s *db.Signed) Step {
	switch {
	case s.MustChangePassword:
		return OwnPassword
	case !s.HasRecoveryKey:
		return RecoveryKey
	case NeedsSecondFactor(s) && !s.TOTPEnabled && !s.SecondFactor:
		return SecondFactor
	}
	return Ready
}

// NeedsSecondFactor: the company asks it of everybody, or the role can see or
// change other people's things.
func NeedsSecondFactor(s *db.Signed) bool {
	return s.Company.Policy.Require2FA || s.Role.Elevated()
}

// elevatedIdle ends the sessions of owners, administrators and auditors after
// this much inactivity, or sooner if the company says so.
const elevatedIdle = 20 * time.Minute

// IdleLimit is how long the session may go unused; 0 means no limit beyond the
// database's own (two weeks).
func IdleLimit(s *db.Signed) time.Duration {
	var limit time.Duration
	if m := s.Company.Policy.SessionIdleMinutes; m != nil {
		limit = time.Duration(*m) * time.Minute
	}
	if s.Role.Elevated() && (limit == 0 || limit > elevatedIdle) {
		return elevatedIdle
	}
	return limit
}

// Refusal is why a signed-in person's request does not go on.
type Refusal struct {
	Status  int
	Code    string
	Message string
	Details map[string]any
	// Over: the session has to end.
	Over bool
}

// Refuse applies the rules to a session, for a route usable from the given
// step, and returns nil when nothing speaks against it.
func Refuse(s *db.Signed, ip string, now time.Time, from Step) *Refusal {
	if s.Status != db.Active {
		return &Refusal{Status: http.StatusForbidden, Code: "ACCOUNT_DISABLED", Message: "this account is suspended", Over: true}
	}
	if limit := IdleLimit(s); limit > 0 && now.Sub(s.LastActivity) > limit {
		return &Refusal{Status: http.StatusUnauthorized, Code: "SESSION_TIMEOUT", Message: "signed out after a time without activity", Over: true}
	}
	if from == Always {
		return nil
	}
	if s.Company.Maintenance && !s.Role.Elevated() {
		return &Refusal{Status: http.StatusServiceUnavailable, Code: "MAINTENANCE_MODE", Message: "the server is being maintained",
			Details: map[string]any{"note": s.Company.MaintenanceNote}}
	}
	if !s.Company.Policy.AllowsIP(ip) {
		return &Refusal{Status: http.StatusForbidden, Code: "NETWORK_BLOCKED", Message: "your company does not allow this network"}
	}
	if missing := StepOf(s); missing < from {
		r := &Refusal{Status: http.StatusForbidden}
		switch missing {
		case OwnPassword:
			r.Code, r.Message = "OWN_PASSWORD_REQUIRED", "choose your own password first"
		case RecoveryKey:
			r.Code, r.Message = "RECOVERY_KEY_REQUIRED", "save your recovery key first"
		default:
			r.Code, r.Message = "TWO_FACTOR_REQUIRED", "set up two-factor authentication first"
		}
		return r
	}
	return nil
}

// Access checks requests against the database.
type Access struct {
	db     *db.DB
	secure bool
	where  func(ip string) string
	denied Throttle
}

// NewAccess: secure says that cookies travel over HTTPS only; where turns an
// address into a place for the audit log ("" when unknown).
func NewAccess(database *db.DB, secure bool, where func(ip string) string) *Access {
	if where == nil {
		where = func(string) string { return "" }
	}
	return &Access{db: database, secure: secure, where: where}
}

// The cookies. With __Host- the browser itself guarantees that the cookie came
// from this very host over HTTPS, with no Domain and the path "/", so another
// host of the same domain cannot plant one.
const (
	sessionCookie = "avikeep_session"
	csrfCookie    = "avikeep_csrf"
	csrfHeader    = "X-CSRF-Token"
	// BackgroundHeader marks a request the app makes by itself (looking for
	// news). It does not count as using the app, or an open tab would never
	// be signed out.
	BackgroundHeader = "X-Background"
)

const signedKey = "avikeep.signed"

func (a *Access) sessionCookieName() string {
	if a.secure {
		return "__Host-" + sessionCookie
	}
	return sessionCookie
}

// NewToken makes the token of a new session and what the database stores of it.
func NewToken() (token string, hash []byte) {
	b := make([]byte, 32)
	_, _ = rand.Read(b)
	token = base64.RawURLEncoding.EncodeToString(b)
	return token, hashToken(token)
}

func hashToken(token string) []byte {
	sum := sha256.Sum256([]byte(token))
	return sum[:]
}

// csrfToken belongs to one session: it cannot be made without the session's
// token, and knowing it does not give that token away.
func csrfToken(token string) string {
	mac := hmac.New(sha256.New, []byte(token))
	mac.Write([]byte("avikeep/csrf"))
	return base64.RawURLEncoding.EncodeToString(mac.Sum(nil))
}

// SignIn gives the browser the cookies of a session. How long the session
// lives is the database's business; the cookie may be older than that.
func (a *Access) SignIn(c *gin.Context, token string) {
	a.cookie(c, a.sessionCookieName(), token, int(db.SessionMax.Seconds()), true)
	a.cookie(c, csrfCookie, csrfToken(token), int(db.SessionMax.Seconds()), false)
}

// SignOut takes them away.
func (a *Access) SignOut(c *gin.Context) {
	a.cookie(c, a.sessionCookieName(), "", -1, true)
	a.cookie(c, csrfCookie, "", -1, false)
}

func (a *Access) cookie(c *gin.Context, name, value string, maxAge int, httpOnly bool) {
	http.SetCookie(c.Writer, &http.Cookie{
		Name: name, Value: value, Path: "/", MaxAge: maxAge,
		Secure: a.secure, HttpOnly: httpOnly, SameSite: http.SameSiteStrictMode,
	})
}

// Load finds the session a request belongs to, without applying any rule. The
// error is db.ErrNotFound when there is none.
func (a *Access) Load(c *gin.Context) (*db.Signed, error) {
	token, err := c.Cookie(a.sessionCookieName())
	if err != nil || token == "" {
		return nil, db.ErrNotFound
	}
	return a.db.GetSigned(c.Request.Context(), hashToken(token))
}

// Session lets a signed-in person through, on a route usable from the given
// step.
func (a *Access) Session(from Step) gin.HandlerFunc {
	return func(c *gin.Context) {
		s, err := a.Load(c)
		if errors.Is(err, db.ErrNotFound) {
			// The browser drops cookies that no longer mean anything.
			if _, err := c.Cookie(a.sessionCookieName()); err == nil {
				a.SignOut(c)
			}
			c.AbortWithStatusJSON(http.StatusUnauthorized, gin.H{"error": "sign in to continue", "code": "SIGNED_OUT"})
			return
		}
		if err != nil {
			if c.Request.Context().Err() == nil {
				log.Printf("[access] could not read a session: %v", err)
			}
			c.Header("Retry-After", "5")
			c.AbortWithStatusJSON(http.StatusServiceUnavailable, gin.H{"error": "temporarily unavailable, try again", "code": "UNAVAILABLE"})
			return
		}
		c.Set(signedKey, s)

		if r := Refuse(s, c.ClientIP(), time.Now(), from); r != nil {
			a.refuse(c, s, r)
			return
		}
		if !safeMethod(c.Request.Method) && !a.csrfOK(c) {
			c.AbortWithStatusJSON(http.StatusForbidden, gin.H{"error": "this page is out of date; reload it", "code": "CSRF_FAILED"})
			return
		}
		if c.GetHeader(BackgroundHeader) == "" && time.Since(s.LastActivity) > time.Minute {
			if err := a.db.TouchSession(c.Request.Context(), s.SessionID); err != nil && c.Request.Context().Err() == nil {
				log.Printf("[access] could not note the activity of a session: %v", err)
			}
		}
		c.Next()
	}
}

func (a *Access) csrfOK(c *gin.Context) bool {
	token, err := c.Cookie(a.sessionCookieName())
	if err != nil {
		return false
	}
	return hmac.Equal([]byte(c.GetHeader(csrfHeader)), []byte(csrfToken(token)))
}

func safeMethod(m string) bool {
	return m == http.MethodGet || m == http.MethodHead || m == http.MethodOptions
}

// refuse answers with the reason and ends the session when it is over.
func (a *Access) refuse(c *gin.Context, s *db.Signed, r *Refusal) {
	who := a.Actor(c)
	switch {
	case r.Code == "SESSION_TIMEOUT":
		if err := a.db.SessionTimedOut(c.Request.Context(), who); err != nil && !errors.Is(err, db.ErrNotFound) {
			log.Printf("[access] could not end an idle session: %v", err)
		}
	case r.Code == "NETWORK_BLOCKED" && a.denied.Allow(s.SessionID.String()+r.Code):
		a.record(who, db.Event{Action: "access.denied", Result: db.Denied, Details: map[string]any{"reason": "network", "path": c.FullPath()}})
	}
	if r.Over {
		a.SignOut(c)
	}
	body := gin.H{"error": r.Message, "code": r.Code}
	for k, v := range r.Details {
		body[k] = v
	}
	c.AbortWithStatusJSON(r.Status, body)
}

// Need is for routes of Administration. Whoever lacks the permission gets the
// answer of a page that does not exist, and the attempt is recorded. Goes
// after Session.
func (a *Access) Need(p company.Permission) gin.HandlerFunc {
	return func(c *gin.Context) {
		s := Signed(c)
		if s != nil && s.Role.Can(p) {
			c.Next()
			return
		}
		if s != nil && a.denied.Allow(s.SessionID.String()+string(p)) {
			a.record(a.Actor(c), db.Event{Action: "access.denied", Result: db.Denied,
				Details: map[string]any{"reason": "permission", "permission": string(p), "path": c.FullPath()}})
		}
		c.AbortWithStatusJSON(http.StatusNotFound, gin.H{"error": "not found", "code": "NOT_FOUND"})
	}
}

// FreshProofFor is how long a proof of who you are counts: signing in, or the
// password (and code) entered again at /api/auth/reauth.
const FreshProofFor = 10 * time.Minute

// Fresh guards everything that could take an account away from its owner, or
// reach into somebody else's: recovery key, two-factor, passkeys, address,
// other people's accounts, their files. An open session is not enough for
// those, because anybody at an unlocked computer has one. Without a recent
// proof the answer is REAUTH_REQUIRED; the app then asks for the password, and
// a code when the account has two-factor on, and repeats the request. Goes
// after Session.
func (a *Access) Fresh() gin.HandlerFunc {
	return func(c *gin.Context) {
		if HasFreshProof(c) {
			c.Next()
		}
	}
}

// HasFreshProof is Fresh for a handler that only sometimes needs it. It
// returns false after writing the refusal.
func HasFreshProof(c *gin.Context) bool {
	s := Signed(c)
	if s != nil && s.ProvenAgo != nil && *s.ProvenAgo <= FreshProofFor {
		return true
	}
	c.AbortWithStatusJSON(http.StatusForbidden, gin.H{
		"error":         "confirm that it is you to continue",
		"code":          "REAUTH_REQUIRED",
		"code_required": s != nil && s.TOTPEnabled,
	})
	return false
}

// Signed is the person a request is from; nil without Session in front.
func Signed(c *gin.Context) *db.Signed {
	v, _ := c.Get(signedKey)
	s, _ := v.(*db.Signed)
	return s
}

// UserID is Signed's id.
func UserID(c *gin.Context) uuid.UUID {
	if s := Signed(c); s != nil {
		return s.UserID
	}
	return uuid.Nil
}

// Actor is who the audit log names for this request. Without a session it says
// only where the request came from.
func (a *Access) Actor(c *gin.Context) db.Actor {
	ip := c.ClientIP()
	who := db.Actor{IP: ip, Location: a.where(ip), UserAgent: c.Request.UserAgent()}
	if s := Signed(c); s != nil {
		who.ID, who.Email, who.Role, who.SessionID = s.UserID, s.Email, string(s.Role), s.SessionID
	}
	return who
}

// record writes an audit entry that no other change depends on.
func (a *Access) record(who db.Actor, ev db.Event) {
	ctx, cancel := context.WithTimeout(context.Background(), 5*time.Second)
	defer cancel()
	if err := a.db.Record(ctx, who, ev); err != nil {
		log.Printf("[audit] could not record %s: %v", ev.Action, err)
	}
}

// Throttle says yes at most once a minute per key, so that repeating a refused
// request does not fill the audit log.
type Throttle struct {
	mu   sync.Mutex
	last map[string]time.Time
}

// Allow says whether the key was not seen within the last minute.
func (t *Throttle) Allow(key string) bool {
	now := time.Now()
	t.mu.Lock()
	defer t.mu.Unlock()
	if t.last == nil || len(t.last) > 10000 {
		t.last = map[string]time.Time{}
	}
	if at, ok := t.last[key]; ok && now.Sub(at) < time.Minute {
		return false
	}
	t.last[key] = now
	return true
}
