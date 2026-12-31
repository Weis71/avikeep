package api

import (
	"crypto/ecdsa"
	"crypto/elliptic"
	"crypto/x509"
	"encoding/base64"
	"errors"
	"net/http"

	"github.com/gin-gonic/gin"
	"github.com/google/uuid"

	"avikeep/internal/db"
	"avikeep/internal/middleware"
)

// ─── Workspace: sharing documents ───────────────────────────────────────────
//
// To share a document, its owner's browser seals the document's key for the
// other person's public key and signs that. The server passes it on. What it
// can check is who asks, that the form is right, and that the key is the one
// the document has now; whether it is genuine, the other browser checks.
//
// Taking somebody out ends what the server hands them. That they cannot read
// what is written from then on, even with a copy of the database, takes a new
// key: the owner's browser does that right after it (rotateDocument).

// publicKey reports whether s is a public key the way browsers export them:
// the base64 of an ECDH or ECDSA key on the curve P-256 (SPKI).
func publicKey(s string) bool {
	if !validBase64(s, 91) {
		return false
	}
	raw, _ := base64.StdEncoding.DecodeString(s)
	key, err := x509.ParsePKIXPublicKey(raw)
	ec, ok := key.(*ecdsa.PublicKey)
	return err == nil && ok && ec.Curve == elliptic.P256()
}

// sealedFor reports whether k can be a document's key, sealed and signed for
// one person in somebody's browser.
func sealedFor(k db.SharedKey) bool {
	return (k.Role == db.DocumentViewer || k.Role == db.DocumentEditor) && publicKey(k.EphemeralPub) && validWrap(k.WrappedKey, "g1.") && validBase64(k.Signature, 64)
}

const needsSealedKey = "a role and the document's key, sealed and signed in the browser, are needed"

// accessMoved tells the person concerned and the owner's pages, and has the
// Office editor looked at.
func (h *Handler) accessMoved(c *gin.Context, person uuid.UUID, news workspaceNews) {
	h.tellPeople(news, person)
	if owner, err := h.DB.DocumentOwner(c, news.Document); err == nil {
		h.tellPeople(workspaceNews{Kind: "access.changed", Document: news.Document, Actor: news.Actor}, owner)
	}
	h.office.look()
}

// shareDocument — POST /api/workspace/documents/:id/grants.
func (h *Handler) shareDocument(c *gin.Context) {
	id, ok := pathID(c, "id")
	if !ok {
		return
	}
	var req struct {
		db.SharedKey
		Epoch int16 `json:"epoch"`
	}
	if !read(c, &req) {
		return
	}
	if req.RecipientID == uuid.Nil || !sealedFor(req.SharedKey) {
		invalid(c, needsSealedKey)
		return
	}
	user := middleware.UserID(c)
	if req.RecipientID == user {
		refuse(c, http.StatusBadRequest, "SELF_SHARE", "that is you")
		return
	}
	if err := h.DB.ShareDocument(c, user, id, req.Epoch, keyAlgorithm, req.SharedKey); err != nil {
		h.fail(c, "sharing a document", err)
		return
	}
	h.accessMoved(c, req.RecipientID, workspaceNews{Kind: "share.granted", Document: id, Role: req.Role, Actor: user})
	h.did(c, id, "", "shared")
	if kind, _, err := h.DB.GetOwnDocumentMode(c, user, id); err == nil {
		h.notifyIf([]uuid.UUID{req.RecipientID}, noticeDocument, map[string]any{"by": middleware.Signed(c).FullName, "kind": kind, "document_id": id, "role": roleNames[int(req.Role)]},
			func(p db.NotificationPreferences) bool { return p.ShareAlerts })
	}
	c.Status(http.StatusCreated)
}

// documentShares — GET /api/workspace/documents/:id/grants, for the owner.
func (h *Handler) documentShares(c *gin.Context) {
	id, ok := pathID(c, "id")
	if !ok {
		return
	}
	all, err := h.DB.ListDocumentShares(c, middleware.UserID(c), id)
	if err != nil {
		h.fail(c, "listing who has a document", err)
		return
	}
	c.JSON(http.StatusOK, gin.H{"grants": list(all)})
}

// changeShare — PUT /api/workspace/documents/:id/grants/:person: another role.
// The role is part of what is signed, so the key comes along again.
func (h *Handler) changeShare(c *gin.Context) {
	id, ok := pathID(c, "id")
	if !ok {
		return
	}
	person, ok := pathID(c, "person")
	if !ok {
		return
	}
	var req struct {
		db.SharedKey
		Epoch int16 `json:"epoch"`
	}
	if !read(c, &req) {
		return
	}
	if req.RecipientID = person; !sealedFor(req.SharedKey) {
		invalid(c, needsSealedKey)
		return
	}
	user := middleware.UserID(c)
	if err := h.DB.ChangeDocumentShare(c, user, id, req.Epoch, keyAlgorithm, req.SharedKey); err != nil {
		h.fail(c, "changing a role", err)
		return
	}
	h.accessMoved(c, person, workspaceNews{Kind: "share.role_changed", Document: id, Role: req.Role, Actor: user})
	done(c)
}

// endShare — DELETE /api/workspace/documents/:id/grants/:person, by the owner or
// by that person.
func (h *Handler) endShare(c *gin.Context) {
	id, ok := pathID(c, "id")
	if !ok {
		return
	}
	person, ok := pathID(c, "person")
	if !ok {
		return
	}
	user := middleware.UserID(c)
	if err := h.DB.EndDocumentShare(c, user, id, person); err != nil {
		h.fail(c, "taking somebody out of a document", err)
		return
	}
	h.accessMoved(c, person, workspaceNews{Kind: "share.revoked", Document: id, Actor: user})
	if person != user {
		h.did(c, id, "", "unshared")
	}
	done(c)
}

// rotateDocument — POST /api/workspace/documents/:id/rotate: the document under
// a new key, sealed for whoever stays. revision is that of the text it was made
// from.
func (h *Handler) rotateDocument(c *gin.Context) {
	id, ok := pathID(c, "id")
	if !ok {
		return
	}
	var req struct {
		Epoch    int16          `json:"epoch"`
		Revision int64          `json:"revision"`
		Key      string         `json:"wrapped_cek"`
		Title    string         `json:"title_enc"`
		Content  string         `json:"content"`
		Grants   []db.SharedKey `json:"grants"`
	}
	if !read(c, &req) || !h.textFits(c, req.Content) {
		return
	}
	good := req.Epoch > 0 && documentKey(req.Epoch, req.Key) && under(req.Epoch, req.Title, documentTitleMost) && under(req.Epoch, req.Content, documentTextMost) &&
		len(req.Grants) <= db.MostDocumentShares
	user := middleware.UserID(c)
	stay := map[uuid.UUID]bool{user: true}
	for _, k := range req.Grants {
		good = good && sealedFor(k) && !stay[k.RecipientID]
		stay[k.RecipientID] = true
	}
	if !good {
		invalid(c, "everything has to be encrypted under the new key, and sealed once for everybody who stays")
		return
	}
	had, err := h.DB.DocumentAudience(c, id)
	if err != nil {
		h.fail(c, "changing a document's key", err)
		return
	}
	revision, err := h.DB.RotateDocumentKey(c, user, id, db.DocumentRotation{Epoch: req.Epoch, Revision: req.Revision, Alg: keyAlgorithm, WrappedKey: req.Key,
		TitleEnc: req.Title, Content: req.Content, Shares: req.Grants})
	if errors.Is(err, db.ErrRevisionConflict) {
		movedOn(c, revision)
		return
	}
	if err != nil {
		h.fail(c, "changing a document's key", err)
		return
	}
	for _, person := range had {
		if stay[person] {
			h.tellPeople(workspaceNews{Kind: "document.rekeyed", Document: id, Epoch: req.Epoch, Revision: revision, Actor: user}, person)
		} else {
			h.tellPeople(workspaceNews{Kind: "share.revoked", Document: id, Actor: user}, person)
		}
	}
	h.office.look()
	c.JSON(http.StatusOK, gin.H{"revision": revision, "epoch": req.Epoch})
}

// documentsShared lists documents: GET /api/workspace/shared, accepted or not.
func (h *Handler) documentsShared(c *gin.Context) {
	all, err := h.DB.ListDocumentsSharedWith(c, middleware.UserID(c))
	if err != nil {
		h.fail(c, "listing shared documents", err)
		return
	}
	c.JSON(http.StatusOK, gin.H{"shared": list(all)})
}

// acceptShare — POST /api/workspace/shared/:id/accept. Until then the document's
// text is not handed out.
func (h *Handler) acceptShare(c *gin.Context) {
	id, ok := pathID(c, "id")
	if !ok {
		return
	}
	user := middleware.UserID(c)
	if err := h.DB.AcceptDocumentShare(c, user, id); err != nil {
		h.fail(c, "accepting a document", err)
		return
	}
	h.accessMoved(c, user, workspaceNews{Kind: "share.granted", Document: id, Actor: user})
	done(c)
}

// documentHistory — GET /api/workspace/documents/:id/history: who got access
// when, for the owner.
func (h *Handler) documentHistory(c *gin.Context) {
	id, ok := pathID(c, "id")
	if !ok {
		return
	}
	limit, _ := page(c, 100, 500)
	all, err := h.DB.ListAccessEvents(c, middleware.UserID(c), id, limit)
	if err != nil {
		h.fail(c, "loading a document's history", err)
		return
	}
	c.JSON(http.StatusOK, gin.H{"events": list(all)})
}
