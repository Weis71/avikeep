package api

import (
	"crypto/rand"
	"crypto/sha256"
	"encoding/base64"
	"errors"
	"log"
	"net/http"
	"slices"
	"strconv"
	"strings"
	"time"

	"github.com/gin-gonic/gin"
	"github.com/google/uuid"

	"avikeep/internal/auth"
	"avikeep/internal/db"
	"avikeep/internal/keyring"
	"avikeep/internal/middleware"
	"avikeep/internal/secalert"
	"avikeep/internal/vaultlock"
)

// ─── The lock of the Vault ──────────────────────────────────────────────────
//
// The Vault (passwords, notes, codes, and the confidential spaces) has a lock
// of its own on top of the sign-in. The browser derives a proof from the PIN and
// sends that; the server counts wrong ones and hands out, after a right one, the
// share without which the PIN opens nothing (internal/db/vault_lock.go). Until
// then every route behind h.vaultOpen answers 423. An open Vault belongs to one
// browser and one sign-in, and closes by itself when it is not used.
//
// None of the answers is a 401: that would tell the browser that the sign-in is
// over.

const (
	vaultCookie = "avikeep_vault"
	vaultPath   = "/api/vault" // the cookie goes nowhere else
	// vaultFor is the longest a Vault stays open. Usually auto-lock is sooner.
	vaultFor = 12 * time.Hour
	// vaultFreshFor is how long the PIN counts as just typed, for changing the
	// lock itself.
	vaultFreshFor = 2 * time.Minute
	// vaultGrantFor is how long "Forgot PIN" may take after the password.
	vaultGrantFor = 5 * time.Minute

	pinMinIterations = 600_000
	pinMaxIterations = 10_000_000

	inVault = "vault" // the open Vault, in the request's context
)

// token returns 32 random bytes as text, and their hash.
func token() (text string, hash []byte) {
	raw := make([]byte, 32)
	_, _ = rand.Read(raw) // never fails: Go stops the program instead
	text = base64.RawURLEncoding.EncodeToString(raw)
	return text, tokenHash(text)
}

func tokenHash(text string) []byte {
	sum := sha256.Sum256([]byte(text))
	return sum[:]
}

func (h *Handler) setVaultCookie(c *gin.Context, value string, maxAge int) {
	http.SetCookie(c.Writer, &http.Cookie{Name: vaultCookie, Value: value, Path: vaultPath, MaxAge: maxAge,
		HttpOnly: true, Secure: h.Config.CookieSecure, SameSite: http.SameSiteStrictMode})
}

// vaultToken is the hash of the request's Vault cookie, or nil.
func vaultToken(c *gin.Context) []byte {
	text, err := c.Cookie(vaultCookie)
	if err != nil || text == "" || len(text) > 128 {
		return nil
	}
	return tokenHash(text)
}

// newVaultSession is what the database stores for a Vault that opens in this
// browser, and the cookie for it.
func newVaultSession(c *gin.Context) (cookie string, s db.NewVaultSession) {
	cookie, hash := token()
	return cookie, db.NewVaultSession{TokenHash: hash, ReplaceHash: vaultToken(c), Fresh: vaultFreshFor, Lifetime: vaultFor}
}

// vaultOpen guards everything in the Vault.
func (h *Handler) vaultOpen(c *gin.Context) {
	var s *db.VaultSession
	if hash := vaultToken(c); hash != nil {
		var err error
		if s, err = h.DB.TouchVaultSession(c, h.access.Actor(c), hash); err != nil {
			h.fail(c, "checking whether the vault is open", err)
			return
		}
	}
	if s == nil {
		refuse(c, http.StatusLocked, "VAULT_LOCKED", "the vault is locked")
		return
	}
	c.Set(inVault, *s)
}

func openVault(c *gin.Context) db.VaultSession {
	s, _ := c.Get(inVault)
	return s.(db.VaultSession)
}

// vaultState — GET /api/vault/state: what the browser needs to ask for the PIN.
func (h *Handler) vaultState(c *gin.Context) {
	k, err := h.DB.GetVaultKeyring(c, middleware.UserID(c))
	if errors.Is(err, db.ErrNoVault) {
		c.JSON(http.StatusOK, gin.H{"exists": false, "two_factor": middleware.Signed(c).TOTPEnabled})
		return
	}
	if err != nil {
		h.fail(c, "loading the vault's lock", err)
		return
	}
	state := gin.H{"exists": true, "pin": gin.H{"salt": base64.StdEncoding.EncodeToString(k.PINSalt), "iterations": k.PINIterations},
		"pin_disabled": k.PINDisabled, "attempts_left": max(0, vaultlock.PinDisableAt-k.Failures), "retry_after_seconds": resting(k.RestsFor),
		// The owner's choice stays when two-factor is switched off for the account;
		// then the Vault asks only for the PIN, and the app says why.
		"asks_for_code": k.AsksForCode(), "code_wanted": k.RequireCode, "two_factor": k.AccountTOTP}
	c.JSON(http.StatusOK, withLock(state, k))
}

// resting is seconds for a time that may be over.
func resting(d time.Duration) int {
	if d <= 0 {
		return 0
	}
	return seconds(d)
}

func withLock(answer gin.H, k *db.VaultKeyring) gin.H {
	answer["autolock_minutes"], answer["lock_on_hide"] = k.AutolockMinutes, k.LockOnHide
	return answer
}

// vaultSummary — GET /api/vault/summary: how many items of which type. The
// server knows that much, so this needs no open Vault.
func (h *Handler) vaultSummary(c *gin.Context) {
	byType, folders, err := h.DB.VaultSummary(c, middleware.UserID(c))
	if err != nil {
		h.fail(c, "counting what is in the vault", err)
		return
	}
	total := 0
	for _, n := range byType {
		total += n
	}
	c.JSON(http.StatusOK, gin.H{"total": total, "by_type": byType, "folders": folders})
}

// ── A new PIN ───────────────────────────────────────────────────────────────

type pinInput struct {
	Salt       string `json:"salt"`
	Iterations int    `json:"iterations"`
	Proof      string `json:"proof"`
	Share      string `json:"share"`
}

// pin checks what the browser made from a new PIN, or answers.
func (p pinInput) pin(c *gin.Context, wrap string) (db.VaultPIN, bool) {
	if !validBase64(p.Salt, 32) || p.Iterations < pinMinIterations || p.Iterations > pinMaxIterations ||
		!validBase64(p.Proof, 32) || !validBase64(p.Share, 32) || !validBase64(wrap, 12+32+16) {
		refuse(c, http.StatusBadRequest, "PIN_FORMAT", "the PIN has to be derived in the browser")
		return db.VaultPIN{}, false
	}
	return db.VaultPIN{Salt: bytesOf(p.Salt), Iterations: p.Iterations, Proof: bytesOf(p.Proof), Share: bytesOf(p.Share), KeyPINWrap: wrap}, true
}

// bytesOf decodes base64 that was checked before.
func bytesOf(s string) []byte {
	raw, _ := base64.StdEncoding.DecodeString(s)
	return raw
}

// setUpVault — POST /api/vault/setup: the first PIN. The Vault's key is made in
// the browser and arrives sealed twice, under the PIN and under the account key.
func (h *Handler) setUpVault(c *gin.Context) {
	var req struct {
		PIN            pinInput `json:"pin"`
		KeyPINWrap     string   `json:"key_pin_wrap"`
		KeyAccountWrap string   `json:"key_account_wrap"`
	}
	if !read(c, &req) {
		return
	}
	p, ok := req.PIN.pin(c, req.KeyPINWrap)
	if !ok {
		return
	}
	if !validBase64(req.KeyAccountWrap, 12+32+16) {
		invalid(c, "key_account_wrap is not a sealed key")
		return
	}
	cookie, s := newVaultSession(c)
	if err := h.DB.CreateVault(c, h.access.Actor(c), p, req.KeyAccountWrap, s); err != nil {
		h.fail(c, "setting up a vault", err)
		return
	}
	h.setVaultCookie(c, cookie, int(vaultFor.Seconds()))
	h.vaultState(c)
}

// changePIN — POST /api/vault/pin/change, from a Vault whose PIN was typed a
// moment ago. It closes everywhere else.
func (h *Handler) changePIN(c *gin.Context) {
	var req struct {
		PIN        pinInput `json:"pin"`
		KeyPINWrap string   `json:"key_pin_wrap"`
	}
	if !read(c, &req) {
		return
	}
	s := openVault(c)
	if !s.Fresh {
		h.fail(c, "changing the PIN", db.ErrVaultNotFresh)
		return
	}
	p, ok := req.PIN.pin(c, req.KeyPINWrap)
	if !ok {
		return
	}
	if err := h.DB.ChangeVaultPIN(c, h.access.Actor(c), s.ID, p); err != nil {
		h.fail(c, "changing the PIN", err)
		return
	}
	h.tellVaultOwner(c, noticePINChanged, nil, "The PIN of your Vault was changed.")
	done(c)
}

// forgotPIN — POST /api/vault/forgot-pin {sign_in_key, code}: the password, and a
// code with two-factor on, for the permission to set a new PIN once within five
// minutes, and for the copy of the Vault's key that only the account key opens.
// Having signed in a moment ago is not enough here.
func (h *Handler) forgotPIN(c *gin.Context) {
	var req struct {
		Key  string `json:"sign_in_key"`
		Code string `json:"code"`
	}
	if !read(c, &req) {
		return
	}
	in, err := h.DB.GetSignInByID(c, middleware.UserID(c))
	if err != nil {
		h.fail(c, "loading the account", err)
		return
	}
	code := strings.TrimSpace(req.Code)
	switch {
	case !auth.ValidKey(req.Key):
		refuse(c, http.StatusBadRequest, "PASSWORD_REQUIRED", "the password is needed")
		return
	case in.TOTPEnabled && code == "":
		refuse(c, http.StatusBadRequest, "CODE_REQUIRED", "the code of your authenticator app is needed")
		return
	}
	k, err := h.DB.GetVaultKeyring(c, in.ID)
	if err != nil {
		h.fail(c, "loading the vault's lock", err)
		return
	}
	keyOK, _, err := auth.CheckKey(c, req.Key, in.Password.Hash)
	if err != nil {
		h.fail(c, "checking a password", err)
		return
	}
	grant, hash := token()
	out, err := h.DB.GrantVaultReset(c, h.access.Actor(c), hash, vaultGrantFor, func() (bool, int64, error) {
		if !in.TOTPEnabled {
			return keyOK, 0, nil
		}
		step, ok := vaultlock.CheckTOTP(in.TOTPSecret, code, time.Now())
		return keyOK && ok, step, nil
	})
	if err != nil {
		h.fail(c, "checking a password", err)
		return
	}
	if h.credentialsRight(c, in, out) {
		c.JSON(http.StatusOK, gin.H{"grant": grant, "expires_in_seconds": int(vaultGrantFor.Seconds()), "key_account_wrap": k.KeyAccountWrap})
	}
}

// resetPIN — POST /api/vault/pin/reset, with the permission from forgotPIN. The
// Vault closes everywhere and opens here.
func (h *Handler) resetPIN(c *gin.Context) {
	var req struct {
		Grant      string   `json:"grant"`
		PIN        pinInput `json:"pin"`
		KeyPINWrap string   `json:"key_pin_wrap"`
	}
	if !read(c, &req) {
		return
	}
	p, ok := req.PIN.pin(c, req.KeyPINWrap)
	if !ok {
		return
	}
	cookie, s := newVaultSession(c)
	if err := h.DB.ResetVaultPIN(c, h.access.Actor(c), tokenHash(req.Grant), p, s); err != nil {
		h.fail(c, "resetting the PIN", err)
		return
	}
	h.setVaultCookie(c, cookie, int(vaultFor.Seconds()))
	h.tellVaultOwner(c, noticePINReset, nil, "The PIN of your Vault was reset with the password of your account.")
	h.vaultState(c)
}

// ── Opening and closing ─────────────────────────────────────────────────────

// unlockVault — POST /api/vault/unlock {proof, code}.
func (h *Handler) unlockVault(c *gin.Context) {
	var req struct {
		Proof string `json:"proof"`
		Code  string `json:"code"`
	}
	if !read(c, &req) {
		return
	}
	if !validBase64(req.Proof, 32) {
		refuse(c, http.StatusBadRequest, "PIN_FORMAT", "the PIN has to be derived in the browser")
		return
	}
	cookie, s := newVaultSession(c)
	who := h.access.Actor(c)
	out, err := h.DB.UnlockVault(c, who, bytesOf(req.Proof), strings.TrimSpace(req.Code), s)
	if errors.Is(err, keyring.ErrSealed) || errors.Is(err, keyring.ErrUnknownKey) {
		log.Printf("[vault] the PIN of %s cannot be checked: %v", who.ID, err)
		refuse(c, http.StatusConflict, "PIN_UNAVAILABLE", "this PIN can no longer be checked, reset it with your password")
		return
	}
	if err != nil {
		h.fail(c, "opening a vault", err)
		return
	}
	switch out.Status {
	case db.Unlocked:
		h.setVaultCookie(c, cookie, int(vaultFor.Seconds()))
		c.JSON(http.StatusOK, withLock(gin.H{"share": base64.StdEncoding.EncodeToString(out.Share), "key_pin_wrap": out.Keyring.KeyPINWrap,
			"fresh_for_seconds": int(vaultFreshFor.Seconds())}, out.Keyring))
	case db.CodeMissing:
		refuse(c, http.StatusBadRequest, "CODE_REQUIRED", "the code of your authenticator app is needed")
	case db.PINResting:
		c.Header("Retry-After", strconv.Itoa(seconds(out.RetryAfter)))
		refuseWith(c, http.StatusTooManyRequests, "PIN_RESTING", "too many wrong attempts", gin.H{"retry_after_seconds": seconds(out.RetryAfter)})
	case db.PINDisabled:
		refuse(c, http.StatusLocked, "PIN_DISABLED", "the PIN is switched off after too many wrong attempts, reset it with your password")
	default:
		h.afterWrongPIN(c, out)
		// Never which of the two was wrong.
		refuseWith(c, http.StatusForbidden, "WRONG_PIN", "wrong PIN or code", gin.H{"attempts_left": max(0, vaultlock.PinDisableAt-out.Failures),
			"retry_after_seconds": resting(out.RetryAfter), "disabled": out.Disabled})
	}
}

// afterWrongPIN tells the owner at the third and fifth wrong PIN in a row and
// when the PIN is switched off, and administrators from the fifth on.
func (h *Handler) afterWrongPIN(c *gin.Context, out *db.Unlock) {
	id := middleware.UserID(c)
	switch {
	case out.Disabled:
		h.tellVaultOwner(c, noticePINDisabled, map[string]any{"count": out.Failures},
			"The PIN of your Vault was switched off after "+strconv.Itoa(out.Failures)+" wrong attempts in a row. You can set a new one with your password.")
	case out.Failures == vaultlock.PinNotifyFrom, out.Failures == vaultlock.PinWaitFrom:
		h.notify([]uuid.UUID{id}, noticeWrongPINs, map[string]any{"count": out.Failures})
	}
	if out.Failures >= vaultlock.PinWaitFrom {
		severity := "medium"
		if out.Disabled {
			severity = "high"
		}
		h.Raise(c.Request.Context(), db.AlertEvent{Severity: severity, Category: secalert.VaultGuessing, IP: c.ClientIP(), UserID: id,
			Metadata: map[string]any{"failures": out.Failures, "disabled": out.Disabled}})
	}
}

// tellVaultOwner tells the owner in the app and by mail that the lock changed.
func (h *Handler) tellVaultOwner(c *gin.Context, kind string, data map[string]any, change string) {
	u, err := h.DB.GetUser(c, middleware.UserID(c))
	if err != nil {
		log.Printf("[notices] %s: %v", kind, err)
		return
	}
	h.tellOwner(c, u, kind, data, change)
}

// lockVault — POST /api/vault/lock: closes it in this browser.
func (h *Handler) lockVault(c *gin.Context) {
	if hash := vaultToken(c); hash != nil {
		if err := h.DB.LockVault(c, middleware.UserID(c), hash); err != nil {
			h.fail(c, "locking a vault", err)
			return
		}
	}
	h.setVaultCookie(c, "", -1)
	done(c)
}

// lockVaultEverywhere — POST /api/vault/lock-all.
func (h *Handler) lockVaultEverywhere(c *gin.Context) {
	n, err := h.DB.LockVaultEverywhere(c, h.access.Actor(c))
	if err != nil {
		h.fail(c, "locking a vault everywhere", err)
		return
	}
	h.setVaultCookie(c, "", -1)
	c.JSON(http.StatusOK, gin.H{"ended": n})
}

// ── Settings of the lock ────────────────────────────────────────────────────

// setAutolock — PUT /api/vault/settings.
func (h *Handler) setAutolock(c *gin.Context) {
	var req struct {
		Minutes int   `json:"autolock_minutes"`
		OnHide  *bool `json:"lock_on_hide"`
	}
	if !read(c, &req) {
		return
	}
	if !slices.Contains([]int{1, 5, 15, 30}, req.Minutes) || req.OnHide == nil {
		invalid(c, "autolock_minutes must be 1, 5, 15 or 30, and lock_on_hide is needed")
		return
	}
	if err := h.DB.SetVaultAutolock(c, h.access.Actor(c), openVault(c), req.Minutes, *req.OnHide); err != nil {
		h.fail(c, "changing when the vault locks itself", err)
		return
	}
	c.JSON(http.StatusOK, req)
}

// setVaultCode — PUT /api/vault/code {on, code}: whether opening the Vault takes
// the code of the authenticator app as well.
func (h *Handler) setVaultCode(c *gin.Context) {
	var req struct {
		On   *bool  `json:"on"`
		Code string `json:"code"`
	}
	if !read(c, &req) {
		return
	}
	if req.On == nil {
		invalid(c, "on is needed")
		return
	}
	who, s := h.access.Actor(c), openVault(c)
	if !*req.On {
		changed, err := h.DB.StopAskingForCode(c, who, s)
		if err != nil {
			h.fail(c, "changing what opens the vault", err)
			return
		}
		if changed {
			h.tellVaultOwner(c, noticeVaultCodeOff, nil, "Your Vault no longer asks for the code of your authenticator app.")
		}
		done(c)
		return
	}
	if strings.TrimSpace(req.Code) == "" {
		refuse(c, http.StatusBadRequest, "CODE_REQUIRED", "the code of your authenticator app is needed")
		return
	}
	out, err := h.DB.AskForCode(c, who, s, req.Code)
	if err != nil {
		h.fail(c, "changing what opens the vault", err)
		return
	}
	in, err := h.DB.GetSignInByID(c, who.ID)
	if err != nil {
		h.fail(c, "changing what opens the vault", err)
		return
	}
	if h.credentialsRight(c, in, out) {
		h.notify([]uuid.UUID{who.ID}, noticeVaultCodeOn, nil)
		done(c)
	}
}
