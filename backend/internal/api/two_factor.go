package api

import (
	"errors"
	"net/http"
	"time"

	"github.com/gin-gonic/gin"

	"avikeep/internal/auth"
	"avikeep/internal/db"
	"avikeep/internal/middleware"
	"avikeep/internal/vaultlock"
)

// ─── Two-factor authentication ──────────────────────────────────────────────
//
// Every change here needs a recent proof (middleware.Access.Fresh), which
// includes a code when two-factor is already on. So none of them asks for one
// of its own, except for the first code of a new authenticator app: that one
// shows the app was set up right.

const (
	// totpSetupFor is how long a new authenticator secret waits for its code.
	totpSetupFor = 10 * time.Minute

	backupCodeCount = 10
)

func twoFactorNotOn(c *gin.Context) {
	refuse(c, http.StatusConflict, "TWO_FACTOR_NOT_ON", "two-factor is not on for this account")
}

// newBackupCodes makes a set. The codes go to the person once; only their
// hashes are stored.
func newBackupCodes() (codes, hashes []string) {
	codes = auth.NewBackupCodes(backupCodeCount)
	for _, code := range codes {
		hash, _ := auth.HashBackupCode(code)
		hashes = append(hashes, hash)
	}
	return codes, hashes
}

// setUpTwoFactor — POST /api/auth/two-factor/setup. A secret for a new
// authenticator app. It counts only once a code from it is entered; an app that
// is in use keeps working until then, so somebody who gives up half way, or
// scans it wrong, is not locked out.
func (h *Handler) setUpTwoFactor(c *gin.Context) {
	s := middleware.Signed(c)
	secret, address, err := auth.NewTOTP(s.Email)
	if err == nil {
		err = h.DB.SetPendingTOTP(c, s.UserID, secret)
	}
	if err != nil {
		h.fail(c, "preparing two-factor", err)
		return
	}
	c.JSON(http.StatusOK, gin.H{"secret": secret, "address": address, "expires_in": int(totpSetupFor.Seconds())})
}

// enableTwoFactor — POST /api/auth/two-factor/enable. The first code from the
// new app switches two-factor on, or over to it, and returns new backup codes.
func (h *Handler) enableTwoFactor(c *gin.Context) {
	var req struct {
		Code string `json:"code"`
	}
	if !read(c, &req) {
		return
	}
	u, err := h.DB.GetUser(c, middleware.UserID(c))
	if err != nil {
		h.fail(c, "loading the account", err)
		return
	}
	expired := func() {
		refuse(c, http.StatusConflict, "TOTP_SETUP_EXPIRED", "that setup has expired, start again")
	}
	secret, err := h.DB.GetPendingTOTP(c, u.ID, totpSetupFor)
	if err != nil && !errors.Is(err, db.ErrNotFound) {
		h.fail(c, "loading the new authenticator", err)
		return
	}
	if secret == "" {
		expired()
		return
	}
	// Guessing gains nothing here: the secret was just shown to this session.
	if _, right := vaultlock.CheckTOTP(secret, req.Code, time.Now()); !right {
		refuse(c, http.StatusForbidden, "WRONG_CODE", "wrong code")
		return
	}
	codes, hashes := newBackupCodes()
	err = h.DB.ActivateTOTP(c, h.access.Actor(c), secret, totpSetupFor, hashes)
	if errors.Is(err, db.ErrAccountChanged) { // a newer setup replaced this one
		expired()
		return
	}
	if err != nil {
		h.fail(c, "switching two-factor on", err)
		return
	}
	if u.TOTPEnabled {
		h.tellOwner(c, u, noticeTwoFactorChanged, nil,
			"Two-factor authentication on your account now uses another authenticator app, and new backup codes. The old ones no longer work.")
	}
	c.JSON(http.StatusOK, gin.H{"backup_codes": codes})
}

// disableTwoFactor — POST /api/auth/two-factor/disable. Somebody who must have
// it can only change the authenticator app: in between, the password alone
// would open an account that others depend on.
func (h *Handler) disableTwoFactor(c *gin.Context) {
	if middleware.NeedsSecondFactor(middleware.Signed(c)) {
		refuse(c, http.StatusConflict, "TWO_FACTOR_MANDATORY", "two-factor is required for this account; you can change the authenticator app, but not switch it off")
		return
	}
	u := h.withTwoFactor(c)
	if u == nil {
		return
	}
	if err := h.DB.DisableTOTP(c, h.access.Actor(c)); err != nil {
		h.fail(c, "switching two-factor off", err)
		return
	}
	h.tellOwner(c, u, noticeTwoFactorOff, nil, "Two-factor authentication was switched off on your account.")
	done(c)
}

// renewBackupCodes — POST /api/auth/two-factor/backup-codes. The old ones stop
// working.
func (h *Handler) renewBackupCodes(c *gin.Context) {
	if h.withTwoFactor(c) == nil {
		return
	}
	codes, hashes := newBackupCodes()
	if err := h.DB.ReplaceBackupCodes(c, h.access.Actor(c), hashes); err != nil {
		h.fail(c, "making backup codes", err)
		return
	}
	c.JSON(http.StatusOK, gin.H{"backup_codes": codes})
}

func (h *Handler) withTwoFactor(c *gin.Context) *db.User {
	u, err := h.DB.GetUser(c, middleware.UserID(c))
	if err != nil {
		h.fail(c, "loading the account", err)
		return nil
	}
	if !u.TOTPEnabled {
		twoFactorNotOn(c)
		return nil
	}
	return u
}

// countBackupCodes — GET /api/auth/two-factor/backup-codes: how many are left.
func (h *Handler) countBackupCodes(c *gin.Context) {
	n, err := h.DB.CountBackupCodes(c, middleware.UserID(c))
	if err != nil {
		h.fail(c, "counting backup codes", err)
		return
	}
	c.JSON(http.StatusOK, gin.H{"left": n})
}
