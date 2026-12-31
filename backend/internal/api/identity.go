package api

import (
	"errors"
	"net/http"

	"github.com/gin-gonic/gin"
	"github.com/google/uuid"

	"avikeep/internal/db"
	"avikeep/internal/middleware"
)

// ─── The keys people share with ─────────────────────────────────────────────
//
// Every account has two key pairs: one others seal document keys for, one to
// sign with. The private halves come sealed under the account's key. The public
// ones are handed out by this server, which could hand out its own instead, so
// browsers remember whose they have seen (a pin, sealed as well), warn when
// they change, and let two people compare them.

// Everything an account keeps sealed under its own key is numbered 0: that key
// is not one that is replaced.
const identityMost = 4 << 10

func (h *Handler) identityKeys(c *gin.Context) {
	k, err := h.DB.GetIdentityKeys(c, middleware.UserID(c))
	if errors.Is(err, db.ErrNotFound) {
		refuse(c, http.StatusNotFound, "NO_IDENTITY", "this account has no keys for sharing yet")
		return
	}
	if err != nil {
		h.fail(c, "loading the keys for sharing", err)
		return
	}
	c.JSON(http.StatusOK, k)
}

// createIdentityKeys — POST /api/identity/keys. Two tabs may do this at the same
// moment: the first one counts, and both get that answer.
func (h *Handler) createIdentityKeys(c *gin.Context) {
	var req struct {
		KEM     string `json:"public_kem"`
		Sig     string `json:"public_sig"`
		Private string `json:"wrapped_private"`
	}
	if !read(c, &req) {
		return
	}
	if !publicKey(req.KEM) || !publicKey(req.Sig) || !under(0, req.Private, identityMost) {
		invalid(c, "two public keys and the private ones, encrypted in the browser, are needed")
		return
	}
	k, err := h.DB.EnsureIdentityKeys(c, middleware.UserID(c), db.IdentityKeys{Alg: keyAlgorithm, PublicKEM: req.KEM, PublicSig: req.Sig, WrappedPrivate: req.Private})
	if err != nil {
		h.fail(c, "storing the keys for sharing", err)
		return
	}
	c.JSON(http.StatusOK, k)
}

// findIdentity — GET /api/identity/lookup?email= or ?account_id=: a person's
// public keys. Nobody there, not active and no keys yet are one answer.
func (h *Handler) findIdentity(c *gin.Context) {
	at := db.NormalizeEmail(c.Query("email"))
	id, ok := queryID(c, "account_id")
	if !ok {
		return
	}
	if (at == "") == (id == nil) {
		invalid(c, "either email or account_id is needed")
		return
	}
	if id == nil {
		id = &uuid.Nil
	}
	p, err := h.DB.FindIdentity(c, at, *id)
	if errors.Is(err, db.ErrNotFound) {
		refuse(c, http.StatusNotFound, "NO_RECIPIENT", "nobody with these details can receive documents yet")
		return
	}
	if err != nil {
		h.fail(c, "looking up a person's keys", err)
		return
	}
	if p.UserID == middleware.UserID(c) {
		refuse(c, http.StatusBadRequest, "SELF_SHARE", "that is you")
		return
	}
	c.JSON(http.StatusOK, p)
}

// keyPins — GET /api/identity/pins: what the person noted about others' keys.
func (h *Handler) keyPins(c *gin.Context) {
	pins, err := h.DB.ListKeyPins(c, middleware.UserID(c))
	if err != nil {
		h.fail(c, "loading the pinned keys", err)
		return
	}
	c.JSON(http.StatusOK, gin.H{"pins": list(pins)})
}

// setKeyPin — PUT /api/identity/pins/:person.
func (h *Handler) setKeyPin(c *gin.Context) {
	person, ok := pathID(c, "person")
	if !ok {
		return
	}
	var req struct {
		Pin string `json:"pinned_enc"`
	}
	if !read(c, &req) {
		return
	}
	if !under(0, req.Pin, identityMost) {
		invalid(c, "a pin has to be encrypted in the browser")
		return
	}
	if err := h.DB.PutKeyPin(c, middleware.UserID(c), person, req.Pin); err != nil {
		h.fail(c, "pinning a key", err)
		return
	}
	done(c)
}
