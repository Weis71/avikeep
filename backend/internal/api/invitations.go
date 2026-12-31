package api

import (
	"errors"
	"net/http"
	"time"

	"github.com/gin-gonic/gin"
	"github.com/google/uuid"

	"avikeep/internal/db"
	"avikeep/internal/middleware"
)

// ─── Workspace: invitations ─────────────────────────────────────────────────
//
// Somebody whose account has no keys yet cannot be given a document's key. An
// invitation seals it for a key pair made for this one time, and the private
// half goes into the link, behind the "#", which browsers do not send. So the
// server never has it, and whoever sends the link should know that it opens the
// document: only for the account with the address it was written for, once, and
// for a week.

const (
	invitationsMost = 25 // open ones for one document
	invitationLasts = 7 * 24 * time.Hour
)

// inviteToDocument — POST /api/workspace/documents/:id/invitations.
func (h *Handler) inviteToDocument(c *gin.Context) {
	document, ok := pathID(c, "id")
	if !ok {
		return
	}
	var req struct {
		db.SharedKey
		ID    uuid.UUID `json:"id"` // from the browser: it is part of what is signed
		Email string    `json:"email"`
		Epoch int16     `json:"epoch"`
		Pub   string    `json:"recipient_pub"` // of the pair in the link
	}
	if !read(c, &req) {
		return
	}
	at, ok := address(c, req.Email)
	if !ok {
		return
	}
	if req.ID == uuid.Nil || !publicKey(req.Pub) || !sealedFor(req.SharedKey) {
		invalid(c, needsSealedKey)
		return
	}
	who := middleware.Signed(c)
	if at == who.Email {
		refuse(c, http.StatusBadRequest, "SELF_SHARE", "that is you")
		return
	}
	i := db.Invitation{ID: req.ID, DocumentID: document, Epoch: req.Epoch, Role: req.Role, Alg: keyAlgorithm, Email: at, RecipientPub: req.Pub,
		EphemeralPub: req.EphemeralPub, WrappedKey: req.WrappedKey, Signature: req.Signature, ExpiresAt: time.Now().Add(invitationLasts)}
	if err := h.DB.InviteToDocument(c, who.UserID, i, invitationsMost); err != nil {
		h.fail(c, "inviting somebody to a document", err)
		return
	}
	h.tellPeople(workspaceNews{Kind: "access.changed", Document: document, Actor: who.UserID}, who.UserID)
	c.JSON(http.StatusCreated, gin.H{"id": i.ID, "expires_at": i.ExpiresAt})
}

// documentInvitations — GET /api/workspace/documents/:id/invitations.
func (h *Handler) documentInvitations(c *gin.Context) {
	document, ok := pathID(c, "id")
	if !ok {
		return
	}
	all, err := h.DB.ListInvitations(c, middleware.UserID(c), document)
	if err != nil {
		h.fail(c, "listing invitations", err)
		return
	}
	c.JSON(http.StatusOK, gin.H{"invitations": list(all)})
}

// withdrawInvitation — DELETE /api/workspace/documents/:id/invitations/:invitation.
func (h *Handler) withdrawInvitation(c *gin.Context) {
	document, ok := pathID(c, "id")
	if !ok {
		return
	}
	id, ok := pathID(c, "invitation")
	if !ok {
		return
	}
	user := middleware.UserID(c)
	if err := h.DB.WithdrawInvitation(c, user, document, id); err != nil {
		h.fail(c, "withdrawing an invitation", err)
		return
	}
	h.tellPeople(workspaceNews{Kind: "access.changed", Document: document, Actor: user}, user)
	done(c)
}

// ── For whoever has the link ────────────────────────────────────────────────

// showInvitation — GET /api/invitations/:id, without a session: who invites
// which address to what kind of document. No key, and no title: that is
// encrypted.
func (h *Handler) showInvitation(c *gin.Context) {
	id, ok := pathID(c, "id")
	if !ok {
		return
	}
	i, err := h.DB.GetInvitationPreview(c, id)
	if err != nil {
		h.fail(c, "loading an invitation", err)
		return
	}
	c.JSON(http.StatusOK, i)
}

// openInvitation — GET /api/invitations/:id/material: the sealed key, for the
// account the invitation is for.
func (h *Handler) openInvitation(c *gin.Context) {
	id, ok := pathID(c, "id")
	if !ok {
		return
	}
	i, err := h.DB.GetInvitation(c, id, middleware.UserID(c))
	if err != nil {
		h.fail(c, "loading an invitation", err)
		return
	}
	c.JSON(http.StatusOK, i)
}

// claimInvitation — POST /api/invitations/:id/claim: the document's key again,
// sealed and signed by the person for their own keys. From now on the link
// opens nothing.
func (h *Handler) claimInvitation(c *gin.Context) {
	id, ok := pathID(c, "id")
	if !ok {
		return
	}
	var k db.SharedKey
	if !read(c, &k) {
		return
	}
	k.Role = db.DocumentViewer // whatever it says: the invitation decides
	if !sealedFor(k) {
		invalid(c, needsSealedKey)
		return
	}
	user := middleware.UserID(c)
	document, err := h.DB.ClaimInvitation(c, user, id, k)
	if errors.Is(err, db.ErrHasAccess) {
		refuseWith(c, http.StatusConflict, "ALREADY_HAVE_ACCESS", "you have this document already", gin.H{"document_id": document})
		return
	}
	if err != nil {
		h.fail(c, "claiming an invitation", err)
		return
	}
	h.accessMoved(c, user, workspaceNews{Kind: "share.granted", Document: document, Actor: user})
	c.JSON(http.StatusOK, gin.H{"document_id": document})
}
