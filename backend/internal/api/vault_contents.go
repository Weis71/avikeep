package api

import (
	"context"
	"net/http"

	"github.com/gin-gonic/gin"
	"github.com/google/uuid"

	"avikeep/internal/blob"
	"avikeep/internal/db"
)

// The bytes of files in confidential spaces. They arrive encrypted and padded,
// under an id that only the sealed description of a file names; the server
// knows neither what they are nor what they belong to until a signed change
// says so.

// smallestContent is an empty file: one sealed segment with only its tag.
const smallestContent = 16

// checkVaultContent says whether content of this size may come, or answers. A
// file grows on its way through the browser, by its padding and its tags.
func (h *Handler) checkVaultContent(c *gin.Context, size int64) bool {
	if size < smallestContent {
		invalid(c, "size is missing")
		return false
	}
	if most := h.Config.MaxUploadSize; size > most+most/8+1<<20 {
		refuseWith(c, http.StatusRequestEntityTooLarge, "FILE_TOO_LARGE", "the file is larger than this server takes", gin.H{"most": most})
		return false
	}
	return h.roomOnDisk(c, size)
}

// startVaultUpload — POST /api/vault/spaces/:id/uploads {id, size}: the browser
// chooses the id.
func (h *Handler) startVaultUpload(c *gin.Context) {
	space, ok := pathID(c, "id")
	if !ok {
		return
	}
	var req struct {
		ID   uuid.UUID `json:"id"`
		Size int64     `json:"size"`
	}
	if !read(c, &req) {
		return
	}
	if req.ID == uuid.Nil {
		invalid(c, "id is missing")
		return
	}
	if !h.checkVaultContent(c, req.Size) {
		return
	}
	if err := h.DB.StartVaultUpload(c, h.access.Actor(c), space, req.ID, h.Blobs.New(req.Size)); err != nil {
		h.fail(c, "starting an upload to a confidential space", err)
		return
	}
	c.JSON(http.StatusCreated, gin.H{"chunk_size": blob.ChunkSize, "chunks": blob.Chunks(req.Size)})
}

// vaultUploadOf reads the upload a route names, or answers.
func (h *Handler) vaultUploadOf(c *gin.Context) (space, id uuid.UUID, u *db.VaultUpload, ok bool) {
	if space, ok = pathID(c, "id"); !ok {
		return
	}
	if id, ok = pathID(c, "content"); !ok {
		return
	}
	u, err := h.DB.GetVaultUpload(c, h.access.Actor(c), space, id)
	if err != nil {
		h.fail(c, "loading an upload to a confidential space", err)
		return space, id, nil, false
	}
	return space, id, u, true
}

// vaultUpload — GET /api/vault/spaces/:id/uploads/:content: what arrived, to go
// on after an interruption.
func (h *Handler) vaultUpload(c *gin.Context) {
	if _, _, u, ok := h.vaultUploadOf(c); ok {
		c.JSON(http.StatusOK, gin.H{"size": u.Blob.Size, "chunk_size": blob.ChunkSize, "chunks": u.Chunks, "have": list(u.Have)})
	}
}

// putVaultChunk — PUT /api/vault/spaces/:id/uploads/:content/chunks/:n.
func (h *Handler) putVaultChunk(c *gin.Context) {
	if space, id, u, ok := h.vaultUploadOf(c); ok {
		h.storeChunk(c, u.Blob, u.Chunks, func(n int) error { return h.DB.VaultChunkStored(c, space, id, n) })
	}
}

// uploadVaultWhole — PUT /api/vault/spaces/:id/uploads/:content: content of one
// piece in one request.
func (h *Handler) uploadVaultWhole(c *gin.Context) {
	space, ok := pathID(c, "id")
	if !ok {
		return
	}
	id, ok := pathID(c, "content")
	if !ok || !h.checkVaultContent(c, c.Request.ContentLength) {
		return
	}
	who, b := h.access.Actor(c), h.Blobs.New(c.Request.ContentLength)
	if err := h.DB.StartVaultUpload(c, who, space, id, b); err != nil {
		h.fail(c, "starting an upload to a confidential space", err)
		return
	}
	if h.storeWhole(c, b, func() error { return h.DB.VaultChunkStored(c, space, id, 0) },
		func(ctx context.Context) error { return h.DB.CancelVaultUpload(ctx, who, space, id) }) {
		c.Status(http.StatusCreated)
	}
}

// cancelVaultUpload — DELETE /api/vault/spaces/:id/uploads/:content.
func (h *Handler) cancelVaultUpload(c *gin.Context) {
	space, ok := pathID(c, "id")
	if !ok {
		return
	}
	id, ok := pathID(c, "content")
	if !ok {
		return
	}
	if err := h.DB.CancelVaultUpload(c, h.access.Actor(c), space, id); err != nil {
		h.fail(c, "giving up an upload to a confidential space", err)
		return
	}
	done(c)
}

// vaultContent — GET /api/vault/spaces/:id/contents/:content: the encrypted
// bytes, whole or in part. It is noted in the space's history who read them.
// The transfer ends when the person is taken out or their Vault locks itself.
func (h *Handler) vaultContent(c *gin.Context) {
	space, ok := pathID(c, "id")
	if !ok {
		return
	}
	id, ok := pathID(c, "content")
	if !ok {
		return
	}
	content, at, err := h.DB.OpenVaultContent(c, h.access.Actor(c), space, id)
	if err != nil {
		h.fail(c, "opening content of a confidential space", err)
		return
	}
	open := openVault(c).ID
	h.deliver(c, delivery{what: "confidential content " + id.String(), name: "content", mime: "application/octet-stream", modified: at, content: content,
		save: true, once: true, pace: h.pace(c),
		still: h.stillIn(c, func(ctx context.Context, s *db.Signed) (bool, error) {
			return h.DB.InVaultSpace(ctx, s.UserID, space, open)
		})})
}
