package api

import (
	"encoding/base64"
	"errors"
	"net/http"
	"strings"

	"github.com/gin-gonic/gin"

	"avikeep/internal/auth"
	"avikeep/internal/company"
	"avikeep/internal/db"
	"avikeep/internal/middleware"
)

// ─── The password, the account key and the recovery key ─────────────────────
//
// What is encrypted in the browser (the Vault, private documents, AI chats,
// device backups) hangs on one key per account, which only that person's
// browsers have. The server keeps it sealed twice: under the password and
// under the recovery key. Two rules follow, and internal/db enforces them:
//
//   - a password is only stored together with the account key sealed under it;
//   - a new seal must hold the same key (its check value), because another one
//     would leave everything encrypted before unreadable.
//
// Whether a password is strong enough, only the browser can tell: the server
// sees keys derived from it, and those all look alike.

// passwordInput is a new password as the browser sends it.
type passwordInput struct {
	Key        string `json:"sign_in_key"`
	Salt       string `json:"salt"`
	Iterations int    `json:"iterations"`
}

// keyInput is the account key sealed under that password.
type keyInput struct {
	Wrapped string `json:"wrapped_key"`
	Check   string `json:"key_check"`
}

// newPassword checks the form and hashes the sign-in key, or answers.
func (h *Handler) newPassword(c *gin.Context, p passwordInput) (db.Password, bool) {
	if !auth.ValidKey(p.Key) || !auth.ValidSalt(p.Salt) || p.Iterations < minIterations || p.Iterations > maxIterations {
		refuse(c, http.StatusBadRequest, "PASSWORD_FORMAT", "a sign-in key with its salt and rounds is needed")
		return db.Password{}, false
	}
	hash, err := auth.HashKey(c, p.Key)
	if err != nil {
		h.fail(c, "hashing a sign-in key", err)
		return db.Password{}, false
	}
	return db.Password{Hash: hash, Salt: p.Salt, Iterations: p.Iterations}, true
}

// sealedKey checks the form of a sealed account key, or answers: a password is
// never stored without it.
func sealedKey(c *gin.Context, k keyInput) (db.SealedKey, bool) {
	if !validWrap(k.Wrapped, "k2.") || !validDigest(k.Check) {
		refuse(c, http.StatusBadRequest, "KEY_REQUIRED", "the account key, sealed under the password, is missing")
		return db.SealedKey{}, false
	}
	return db.SealedKey{Wrapped: k.Wrapped, Check: k.Check}, true
}

// validWrap reports whether s is one sealed 32-byte key as the browser writes
// it: a prefix ("k2." under a password, "r1." under a recovery key) and the
// base64 of iv(12) ‖ AES-256-GCM(key) ‖ tag(16). What is inside, the server
// cannot check, and is not supposed to be able to.
func validWrap(s, prefix string) bool {
	body, ok := strings.CutPrefix(s, prefix)
	return ok && validBase64(body, 12+32+16)
}

// validBase64 reports whether s is the standard base64 of exactly size bytes.
// The length is compared first: Go's decoder skips line breaks.
func validBase64(s string, size int) bool {
	if len(s) != base64.StdEncoding.EncodedLen(size) {
		return false
	}
	raw, err := base64.StdEncoding.Strict().DecodeString(s)
	return err == nil && len(raw) == size
}

// validDigest reports whether s is 32 bytes in lower-case hex.
func validDigest(s string) bool { return len(s) == 64 && strings.Trim(s, "0123456789abcdef") == "" }

// accountKey — GET /api/auth/key: what the browser needs to open the account
// key with the password, for example after the page was reloaded. wrapped_key
// is empty while the person still has a first password.
func (h *Handler) accountKey(c *gin.Context) {
	in, err := h.DB.GetSignInByID(c, middleware.UserID(c))
	if err != nil {
		h.fail(c, "loading the account key", err)
		return
	}
	c.JSON(http.StatusOK, gin.H{"salt": in.Password.Salt, "iterations": in.Password.Iterations, "wrapped_key": in.WrappedKey, "key_check": in.KeyCheck})
}

// changePassword — POST /api/auth/password. The current password (and a code
// with two-factor on) comes in the same request; every other session ends.
func (h *Handler) changePassword(c *gin.Context) {
	var req struct {
		CurrentKey string        `json:"current_key"`
		Code       string        `json:"code"`
		Password   passwordInput `json:"password"`
		keyInput
	}
	if !read(c, &req) {
		return
	}
	// What can be refused without the password comes first, so that it does not
	// use up a code.
	key, ok := sealedKey(c, req.keyInput)
	if !ok {
		return
	}
	p, ok := h.newPassword(c, req.Password)
	if !ok {
		return
	}
	in := h.confirm(c, req.CurrentKey, req.Code, "change_password")
	if in == nil {
		return
	}
	if err := h.DB.ChangePassword(c, h.access.Actor(c), in.Password.Hash, p, key); err != nil {
		h.fail(c, "changing a password", err)
		return
	}
	h.tellOwner(c, &in.User, noticePasswordChanged, nil, "The password of your account was changed. Every other device was signed out.")
	done(c)
}

// ownPassword — POST /api/auth/first-password. Somebody whose account an
// administrator made, or whose password one reset, chooses their own. Their
// browser makes the account key at the same moment, or brings the key they had
// before (lockedKey). start_over gives up what was encrypted under the old one.
func (h *Handler) ownPassword(c *gin.Context) {
	var req struct {
		Password passwordInput `json:"password"`
		// SameKey is the new password stretched with the salt of the current
		// one: it shows somebody who wants to keep the password they were
		// given, which others have seen.
		SameKey   string `json:"same_key"`
		StartOver bool   `json:"start_over"`
		keyInput
	}
	if !read(c, &req) {
		return
	}
	in, err := h.DB.GetSignInByID(c, middleware.UserID(c))
	if err != nil {
		h.fail(c, "loading the account", err)
		return
	}
	if !in.MustChangePassword {
		refuse(c, http.StatusConflict, "PASSWORD_ALREADY_SET", "this account has a password of its own already")
		return
	}
	key, ok := sealedKey(c, req.keyInput)
	if !ok {
		return
	}
	if !auth.ValidKey(req.SameKey) {
		invalid(c, "same_key is missing")
		return
	}
	if same, _, err := auth.CheckKey(c, req.SameKey, in.Password.Hash); err != nil {
		h.fail(c, "comparing passwords", err)
		return
	} else if same {
		refuse(c, http.StatusConflict, "SAME_PASSWORD", "choose a password of your own, not the one you were given")
		return
	}
	p, ok := h.newPassword(c, req.Password)
	if !ok {
		return
	}
	if err := h.DB.SetOwnPassword(c, h.access.Actor(c), in.Password.Hash, p, key, req.StartOver); err != nil {
		h.fail(c, "storing the first own password", err)
		return
	}
	done(c)
}

// ── The account key after an administrator's reset ──────────────────────────

const purposeLockedKey = "locked_key"

// lockedKeyInfo — GET /api/auth/locked-key: how to stretch the old password.
func (h *Handler) lockedKeyInfo(c *gin.Context) {
	k, err := h.DB.GetLockedKey(c, middleware.UserID(c))
	if err != nil {
		h.fail(c, "loading the locked key", err)
		return
	}
	c.JSON(http.StatusOK, gin.H{"salt": k.Password.Salt, "iterations": k.Password.Iterations, "key_check": k.Check})
}

// openLockedKey — POST /api/auth/locked-key. After a reset the account key is
// still sealed under the password before it, and under the recovery key. It is
// handed out, sealed, to somebody who shows they know one of the two. Whoever
// made the first password knows neither.
func (h *Handler) openLockedKey(c *gin.Context) {
	var req struct {
		OldKey string `json:"old_key"`
		Proof  string `json:"recovery_proof"`
	}
	if !read(c, &req) {
		return
	}
	id := middleware.UserID(c)
	locked, err := h.DB.GetLockedKey(c, id)
	if err != nil {
		h.fail(c, "loading the locked key", err)
		return
	}
	if req.Proof != "" {
		m, err := h.DB.GetRecoveryMaterialByID(c, id)
		if err != nil && !errors.Is(err, db.ErrNotFound) {
			h.fail(c, "loading the recovery key", err)
			return
		}
		if err != nil || !proofFits(req.Proof, m.Verifier) {
			recoveryRefused(c)
			return
		}
		c.JSON(http.StatusOK, gin.H{"recovery_wrapped_key": m.Wrapped, "key_check": locked.Check})
		return
	}
	if !auth.ValidKey(req.OldKey) {
		refuse(c, http.StatusBadRequest, "PASSWORD_REQUIRED", "the password is needed")
		return
	}
	in, err := h.DB.GetSignInByID(c, id)
	if err != nil {
		h.fail(c, "loading the account", err)
		return
	}
	if !h.checkCounted(c, in, locked.Password.Hash, req.OldKey, "", purposeLockedKey) {
		return
	}
	c.JSON(http.StatusOK, gin.H{"wrapped_key": locked.Wrapped, "key_check": locked.Check})
}

// setRecoveryKey — POST /api/auth/recovery-key. The first recovery key, or a
// new one in place of the old, which stops working. The browser makes it and
// keeps it to itself: the server gets the verifier of a proof derived from it,
// and the account key sealed under it, together or not at all.
func (h *Handler) setRecoveryKey(c *gin.Context) {
	var req struct {
		Verifier string `json:"recovery_verifier"`
		Wrapped  string `json:"recovery_wrapped_key"`
		Check    string `json:"key_check"`
	}
	if !read(c, &req) {
		return
	}
	if !validDigest(req.Verifier) || !validWrap(req.Wrapped, "r1.") || !validDigest(req.Check) {
		refuse(c, http.StatusBadRequest, "KEY_REQUIRED", "the account key, sealed under the recovery key, is missing")
		return
	}
	replaced, err := h.DB.SetRecoveryKey(c, h.access.Actor(c), req.Verifier, req.Wrapped, req.Check)
	if err != nil {
		h.fail(c, "storing a recovery key", err)
		return
	}
	if replaced {
		if u, err := h.DB.GetUser(c, middleware.UserID(c)); err == nil {
			h.tellOwner(c, u, noticeRecoveryKeyChanged, nil, "A new recovery key was made for your account. The old one no longer works.")
		}
	}
	c.JSON(http.StatusOK, gin.H{"replaced": replaced})
}

// ─── The person ─────────────────────────────────────────────────────────────

const maxName = 100

// setName — PUT /api/auth/name.
func (h *Handler) setName(c *gin.Context) {
	var req struct {
		FullName string `json:"full_name"`
	}
	if !read(c, &req) {
		return
	}
	name, err := company.CleanName(req.FullName, maxName)
	if err != nil {
		refuse(c, http.StatusBadRequest, "BAD_NAME", "the name "+err.Error())
		return
	}
	if err := h.DB.SetFullName(c, middleware.UserID(c), name); err != nil {
		h.fail(c, "changing a name", err)
		return
	}
	c.JSON(http.StatusOK, gin.H{"full_name": name})
}
