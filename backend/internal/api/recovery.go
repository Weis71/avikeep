package api

import (
	"crypto/sha256"
	"crypto/subtle"
	"encoding/hex"
	"errors"
	"log"
	"net/http"
	"strings"

	"github.com/gin-gonic/gin"

	"avikeep/internal/auth"
	"avikeep/internal/db"
)

// ─── Lost password, lost phone ──────────────────────────────────────────────
//
// The recovery key stands in for one lost thing: for the password (recoverKey,
// recoverPassword) or for the second factor (recoverTwoFactor), not for both.
// Somebody who has lost both asks an administrator to reset the second factor.
//
// The key itself never arrives here. The browser derives a proof from it that
// only shows the person has the key, and the server compares the proof's hash
// with the one it stored. Every refusal reads the same, whether the address is
// unknown, the account has no recovery key or the key is wrong.

func recoveryRefused(c *gin.Context) {
	refuse(c, http.StatusForbidden, "RECOVERY_REFUSED", "that recovery key does not fit this account")
}

// noVerifier is compared with when there is none: nothing hashes to it.
var noVerifier = strings.Repeat("0", 64)

// proofFits reports whether a proof (32 bytes in hex) hashes to verifier.
func proofFits(proof, verifier string) bool {
	raw, err := hex.DecodeString(proof)
	sum := sha256.Sum256(raw)
	fits := subtle.ConstantTimeCompare([]byte(hex.EncodeToString(sum[:])), []byte(verifier)) == 1
	return err == nil && len(raw) == 32 && fits
}

// recoveryProof looks the account up and compares. An address without a
// recovery key costs the same work and is no error.
func (h *Handler) recoveryProof(c *gin.Context, address, proof string) (m *db.RecoveryMaterial, fits bool, err error) {
	m, err = h.DB.GetRecoveryMaterial(c, db.NormalizeEmail(address))
	if errors.Is(err, db.ErrNotFound) {
		m, err = nil, nil
	}
	if err != nil {
		log.Printf("[recovery] could not look up a recovery key: %v", err)
		return nil, false, err
	}
	stored := noVerifier
	if m != nil {
		stored = m.Verifier
	}
	return m, proofFits(proof, stored) && m != nil, nil
}

// provenRecoveryKey is that for the routes that need nothing else. It answers
// and returns nil when the proof does not fit.
func (h *Handler) provenRecoveryKey(c *gin.Context, address, proof string) *db.RecoveryMaterial {
	m, fits, err := h.recoveryProof(c, address, proof)
	if err != nil {
		h.signInUnavailable(c, err)
		return nil
	}
	if !fits {
		h.recordRefusedRecovery(c, address, m, "proof")
		recoveryRefused(c)
		return nil
	}
	return m
}

func (h *Handler) recordRefusedRecovery(c *gin.Context, address string, m *db.RecoveryMaterial, reason string) {
	var u *db.User
	if m != nil {
		u = &m.User
	}
	who, ev := h.access.Actor(c), db.Event{Action: "recovery.refused", Result: db.Failure, Details: map[string]any{"reason": reason}}
	who.Email = db.NormalizeEmail(address)
	if u != nil {
		ev.TargetType, ev.TargetID, ev.TargetLabel = "person", u.ID.String(), u.Email
	}
	h.record(c, who, ev)
}

// as is the actor of what somebody without a session proved to be allowed to do.
func (h *Handler) as(c *gin.Context, u *db.User) db.Actor {
	who := h.access.Actor(c)
	who.ID, who.Email, who.Role = u.ID, u.Email, string(u.Role)
	return who
}

// recoverKey — POST /api/auth/recover/key. Hands the account key, sealed under
// the recovery key, to somebody who proves they have that key. The browser
// opens it and seals it under the new password before the password changes at
// all: if any step on the way fails, nothing has changed.
func (h *Handler) recoverKey(c *gin.Context) {
	var req struct {
		Email string `json:"email"`
		Proof string `json:"recovery_proof"`
	}
	if !read(c, &req) {
		return
	}
	if m := h.provenRecoveryKey(c, req.Email, req.Proof); m != nil {
		c.JSON(http.StatusOK, gin.H{"recovery_wrapped_key": m.Wrapped})
	}
}

// recoverPassword — POST /api/auth/recover/password. Sets a new password with
// the recovery key, together with the account key sealed under it, and signs
// out every device. The recovery key keeps working. With two-factor on, signing
// in still takes a code.
func (h *Handler) recoverPassword(c *gin.Context) {
	var req struct {
		Email    string        `json:"email"`
		Proof    string        `json:"recovery_proof"`
		Password passwordInput `json:"password"`
		keyInput
	}
	if !read(c, &req) {
		return
	}
	key, ok := sealedKey(c, req.keyInput)
	if !ok {
		return
	}
	m := h.provenRecoveryKey(c, req.Email, req.Proof)
	if m == nil {
		return
	}
	p, ok := h.newPassword(c, req.Password)
	if !ok {
		return
	}
	err := h.DB.ResetPasswordWithRecoveryKey(c, h.as(c, &m.User), m.Verifier, p, key)
	if errors.Is(err, db.ErrRecoveryKeyWrong) { // replaced in the last instant
		recoveryRefused(c)
		return
	}
	if err != nil {
		h.fail(c, "resetting a password with the recovery key", err)
		return
	}
	if err := h.Guard.Reset(c, c.ClientIP(), m.User.Email); err != nil {
		log.Printf("[recovery] could not reset the failures: %v", err)
	}
	h.tellOwner(c, &m.User, noticePasswordReset, map[string]any{"by": "recovery_key"},
		"The password of your account was reset with its recovery key. Every device was signed out.")
	done(c)
}

// recoverTwoFactor — POST /api/auth/recover/two-factor, for a lost phone when
// the backup codes are gone too: the password and the recovery key together
// switch two-factor off and remove the passkeys. Signing in is a separate step; the app then asks to
// set two-factor up again where that is required.
//
// It checks the same password as signing in, so it counts in the same lockout.
func (h *Handler) recoverTwoFactor(c *gin.Context) {
	var req struct {
		Email   string `json:"email"`
		Key     string `json:"sign_in_key"`
		Proof   string `json:"recovery_proof"`
		Captcha string `json:"captcha_token"`
	}
	if !read(c, &req) {
		return
	}
	address := db.NormalizeEmail(req.Email)
	if !db.ValidEmail(address) || !auth.ValidKey(req.Key) {
		invalid(c, "an email address and a sign-in key are needed")
		return
	}
	if !h.signInAllowed(c, address, req.Captcha) {
		return
	}
	in, err := h.DB.GetSignIn(c, address)
	passwordOK := false
	switch {
	case errors.Is(err, db.ErrNotFound):
		auth.SameWork(c, req.Key)
	case err != nil:
		h.signInUnavailable(c, err)
		return
	default:
		if passwordOK, _, err = auth.CheckKey(c, req.Key, in.Password.Hash); err != nil {
			h.signInUnavailable(c, err)
			return
		}
	}
	m, proofOK, err := h.recoveryProof(c, address, req.Proof)
	if err != nil {
		h.signInUnavailable(c, err)
		return
	}
	if !passwordOK || !proofOK {
		if _, _, err := h.Guard.RecordFailure(c, c.ClientIP(), address); err != nil {
			h.signInUnavailable(c, err)
			return
		}
		h.recordRefusedRecovery(c, address, m, "password_or_proof")
		recoveryRefused(c)
		return
	}

	// From here on the person has shown both, so the reasons can be named.
	if h.entryRefused(c, &in.User, false) {
		return
	}
	if !in.TOTPEnabled && !in.HasPasskey {
		twoFactorNotOn(c)
		return
	}
	err = h.DB.RemoveSecondFactorWithRecoveryKey(c, h.as(c, &in.User), m.Verifier)
	switch {
	case errors.Is(err, db.ErrRecoveryKeySetPassword):
		h.recordRefusedRecovery(c, address, m, "recovery_key_set_password")
		refuse(c, http.StatusForbidden, "RECOVERY_KEY_SPENT", "this recovery key already replaced the password, ask your administrator to reset two-factor")
		return
	case errors.Is(err, db.ErrRecoveryKeyWrong):
		recoveryRefused(c)
		return
	case err != nil:
		h.fail(c, "removing the second factor with the recovery key", err)
		return
	}
	if err := h.Guard.Reset(c, c.ClientIP(), address); err != nil {
		log.Printf("[recovery] could not reset the failures: %v", err)
	}
	h.tellOwner(c, &in.User, noticeTwoFactorReset, map[string]any{"by": "recovery_key"},
		"Two-factor authentication was switched off on your account with your password and recovery key. Every device was signed out.")
	done(c)
}
