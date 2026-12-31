package api

import (
	"context"
	"encoding/base64"
	"encoding/json"
	"errors"
	"io"
	"log"
	"net/http"
	"strconv"
	"time"

	"github.com/gin-gonic/gin"
	"github.com/google/uuid"

	"avikeep/internal/blob"
	"avikeep/internal/db"
)

// ─── Files on their way in ──────────────────────────────────────────────────
//
// A file arrives in pieces of blob.ChunkSize. Each is encrypted and stored as it
// comes, in any order and more than once if need be, so an upload can go on
// after a break. It becomes a file only when all pieces are there. A small file
// comes in one request (uploadWhole).

type uploadInput struct {
	Space    uuid.UUID  `json:"space_id"`
	Parent   *uuid.UUID `json:"parent_id"`
	Name     string     `json:"name"`
	Mime     string     `json:"mime"`
	Size     int64      `json:"size"`
	Conflict string     `json:"conflict"`
}

// check answers when a file of this size, or this wish, cannot be taken.
func (h *Handler) checkUpload(c *gin.Context, req *uploadInput) (db.NewUpload, bool) {
	conflict, ok := conflictMode(c, req.Conflict, db.Ask, db.Rename, db.NewVersion)
	if !ok {
		return db.NewUpload{}, false
	}
	if req.Size < 0 {
		invalid(c, "size is missing")
		return db.NewUpload{}, false
	}
	if req.Size > h.Config.MaxUploadSize {
		refuseWith(c, http.StatusRequestEntityTooLarge, "FILE_TOO_LARGE", "the file is larger than this server takes", gin.H{"most": h.Config.MaxUploadSize})
		return db.NewUpload{}, false
	}
	if !h.roomOnDisk(c, req.Size) {
		return db.NewUpload{}, false
	}
	return db.NewUpload{Space: req.Space, Parent: req.Parent, Name: req.Name, Mime: cleanMime(req.Mime), Conflict: conflict}, true
}

// roomOnDisk refuses content that would fill the server's disk: a database
// without room stops everything.
func (h *Handler) roomOnDisk(c *gin.Context, size int64) bool {
	if h.Room != nil && !h.Room(size) {
		refuse(c, http.StatusInsufficientStorage, "DISK_FULL", "the server is running out of disk space")
		return false
	}
	return true
}

type uploadJSON struct {
	ID        uuid.UUID  `json:"id"`
	SpaceID   uuid.UUID  `json:"space_id"`
	ParentID  *uuid.UUID `json:"parent_id"`
	Name      string     `json:"name"`
	Mime      string     `json:"mime"`
	Size      int64      `json:"size"`
	ChunkSize int64      `json:"chunk_size"`
	Chunks    int        `json:"chunks"`
	Have      []int      `json:"have"` // the pieces that arrived
	CreatedAt time.Time  `json:"created_at"`
}

func uploadInfo(u *db.Upload) uploadJSON {
	return uploadJSON{u.ID, u.Space, u.Parent, u.Name, u.Mime, u.Blob.Size, blob.ChunkSize, u.Chunks, list(u.Have), u.Created}
}

// startUpload — POST /api/uploads.
func (h *Handler) startUpload(c *gin.Context) {
	var req uploadInput
	if !read(c, &req) {
		return
	}
	n, ok := h.checkUpload(c, &req)
	if !ok {
		return
	}
	id, err := h.DB.StartUpload(c, h.access.Actor(c), n, h.Blobs.New(req.Size))
	if err != nil {
		h.fail(c, "starting an upload", err)
		return
	}
	c.JSON(http.StatusCreated, gin.H{"id": id, "chunk_size": blob.ChunkSize, "chunks": blob.Chunks(req.Size)})
}

func (h *Handler) listUploads(c *gin.Context) {
	all, err := h.DB.ListUploads(c, h.access.Actor(c))
	if err != nil {
		h.fail(c, "listing uploads", err)
		return
	}
	out := make([]uploadJSON, len(all))
	for i := range all {
		out[i] = uploadInfo(&all[i])
	}
	c.JSON(http.StatusOK, gin.H{"uploads": out})
}

func (h *Handler) getUpload(c *gin.Context) {
	id, ok := pathID(c, "id")
	if !ok {
		return
	}
	u, err := h.DB.GetUpload(c, h.access.Actor(c), id)
	if err != nil {
		h.fail(c, "loading an upload", err)
		return
	}
	c.JSON(http.StatusOK, uploadInfo(u))
}

// contentProblem answers when content could not be written because of the
// content or the connection, not the storage.
func contentProblem(c *gin.Context, err error) bool {
	var tooLarge *http.MaxBytesError
	switch {
	case errors.As(err, &tooLarge), errors.Is(err, io.ErrUnexpectedEOF), c.Request.Context().Err() != nil:
		refuse(c, http.StatusBadRequest, "INCOMPLETE", "the content did not arrive complete")
		return true
	}
	return false
}

// putChunk — PUT /api/uploads/:id/chunks/:n, the body is the piece itself.
func (h *Handler) putChunk(c *gin.Context) {
	id, ok := pathID(c, "id")
	if !ok {
		return
	}
	u, err := h.DB.GetUpload(c, h.access.Actor(c), id)
	if err != nil {
		h.fail(c, "loading an upload", err)
		return
	}
	h.storeChunk(c, u.Blob, u.Chunks, func(n int) error { return h.DB.ChunkStored(c, id, n) })
}

// storeChunk stores piece :n of b from the request, and answers.
func (h *Handler) storeChunk(c *gin.Context, b blob.Info, chunks int, stored func(n int) error) {
	n, err := strconv.Atoi(c.Param("n"))
	if err != nil || n < 0 || n >= chunks {
		h404(c)
		return
	}
	want := blob.ChunkBytes(b.Size, n)
	if c.Request.ContentLength != want {
		refuseWith(c, http.StatusBadRequest, "CHUNK_SIZE", "the piece does not have the right size", gin.H{"size": want})
		return
	}
	if !h.roomOnDisk(c, want) {
		return
	}
	if err := h.Blobs.PutChunk(c.Request.Context(), b, n, c.Request.Body); err != nil {
		if !contentProblem(c, err) {
			h.fail(c, "storing a piece of an upload", err)
		}
		return
	}
	if err := stored(n); err != nil {
		h.fail(c, "recording a piece of an upload", err)
		return
	}
	done(c)
}

// finishUpload — POST /api/uploads/:id/finish. The body may say anew what to do
// with a name that is taken: somebody may have taken it during the upload.
func (h *Handler) finishUpload(c *gin.Context) {
	id, ok := pathID(c, "id")
	if !ok {
		return
	}
	var req struct {
		Conflict string `json:"conflict"`
	}
	if c.Request.ContentLength != 0 && !read(c, &req) {
		return
	}
	if req.Conflict != "" {
		if _, ok = conflictMode(c, req.Conflict, db.Ask, db.Rename, db.NewVersion); !ok {
			return
		}
	}
	who := h.access.Actor(c)
	it, err := h.DB.FinishUpload(c, who, id, req.Conflict)
	if err != nil {
		h.fail(c, "finishing an upload", err)
		return
	}
	h.warnFull(c, who, it)
	c.JSON(http.StatusCreated, itemInfo(it))
}

func (h *Handler) cancelUpload(c *gin.Context) {
	id, ok := pathID(c, "id")
	if !ok {
		return
	}
	if err := h.DB.CancelUpload(c, h.access.Actor(c), id); err != nil {
		h.fail(c, "cancelling an upload", err)
		return
	}
	done(c)
}

// uploadWhole — POST /api/uploads/whole: a file of at most one piece. What it is
// comes in the header X-Upload, as the base64 of the JSON that startUpload takes
// (an address would end up in the logs of proxies), the body is the content.
func (h *Handler) uploadWhole(c *gin.Context) {
	var req uploadInput
	raw, err := base64.StdEncoding.DecodeString(c.GetHeader("X-Upload"))
	if err != nil || json.Unmarshal(raw, &req) != nil {
		invalid(c, "the header X-Upload is needed")
		return
	}
	req.Size = c.Request.ContentLength
	n, ok := h.checkUpload(c, &req)
	if !ok {
		return
	}
	who, b := h.access.Actor(c), h.Blobs.New(req.Size)
	id, err := h.DB.StartUpload(c, who, n, b)
	if err != nil {
		h.fail(c, "starting an upload", err)
		return
	}
	var it *db.Item
	if h.storeWhole(c, b, func() (err error) {
		if err = h.DB.ChunkStored(c, id, 0); err == nil {
			it, err = h.DB.FinishUpload(c, who, id, "")
		}
		return err
	}, func(ctx context.Context) error { return h.DB.CancelUpload(ctx, who, id) }) {
		h.warnFull(c, who, it)
		c.JSON(http.StatusCreated, itemInfo(it))
	}
}

// storeWhole stores content that came in one request and calls stored. When
// anything goes wrong it takes the upload back, since nobody comes back to one
// that began and ended in one request, and answers.
func (h *Handler) storeWhole(c *gin.Context, b blob.Info, stored func() error, cancel func(context.Context) error) bool {
	err := h.Blobs.PutChunk(c.Request.Context(), b, 0, c.Request.Body)
	if err == nil {
		err = stored()
	}
	if err == nil {
		return true
	}
	ctx, over := context.WithTimeout(context.WithoutCancel(c.Request.Context()), 10*time.Second)
	defer over()
	if undo := cancel(ctx); undo != nil && !errors.Is(undo, db.ErrNotFound) {
		log.Printf("[uploads] could not take back the upload of blob %s: %v", b.ID, undo)
	}
	if !contentProblem(c, err) {
		h.fail(c, "storing a file", err)
	}
	return false
}

const fullFrom = 90 // percent

// warnFull tells the person whose space it is when a file takes it past 90 per
// cent, once each time that happens.
func (h *Handler) warnFull(c *gin.Context, who db.Actor, it *db.Item) {
	s, err := h.DB.GetSpace(c, who, it.SpaceID)
	if err != nil || s.OwnerID == nil || s.QuotaBytes == nil || *s.QuotaBytes <= 0 {
		return
	}
	mark := *s.QuotaBytes / 100 * fullFrom
	if s.UsedBytes < mark || s.UsedBytes-it.Size >= mark {
		return
	}
	h.notifyIf([]uuid.UUID{*s.OwnerID}, noticeSpaceFull, map[string]any{"percent": s.UsedBytes * 100 / *s.QuotaBytes, "space_id": s.ID, "name": s.Name},
		func(p db.NotificationPreferences) bool { return p.StorageAlerts })
}

// ── Small content in one piece ──────────────────────────────────────────────

// body reads the request's content, up to most bytes, or answers.
func body(c *gin.Context, most int64) ([]byte, bool) {
	raw, err := io.ReadAll(io.LimitReader(c.Request.Body, most+1))
	switch {
	case err != nil:
		refuse(c, http.StatusBadRequest, "INCOMPLETE", "the content did not arrive complete")
	case int64(len(raw)) > most:
		refuse(c, http.StatusRequestEntityTooLarge, "TOO_LARGE", "the content is too large")
	case len(raw) == 0:
		invalid(c, "there is no content")
	default:
		return raw, true
	}
	return nil, false
}

// store writes content of this size and hands it to attach, which puts it to
// use. The row comes before the content and the use after it, so nothing is ever
// stored without somebody knowing about it: what is not used is removed.
func (h *Handler) store(ctx context.Context, content io.Reader, size int64, attach func(blob.Info) error) (blob.Info, error) {
	b := h.Blobs.New(size)
	if err := h.DB.AddBlob(ctx, b); err != nil {
		return b, err
	}
	err := error(nil)
	for n := range blob.Chunks(size) {
		if err = h.Blobs.PutChunk(ctx, b, n, io.LimitReader(content, blob.ChunkBytes(size, n))); err != nil {
			break
		}
	}
	if err == nil {
		err = attach(b)
	}
	if err != nil {
		ctx, cancel := context.WithTimeout(context.WithoutCancel(ctx), 10*time.Second)
		defer cancel()
		if undo := h.DB.DropBlob(ctx, b.ID); undo != nil {
			log.Printf("[content] could not drop blob %s: %v", b.ID, undo)
		}
	}
	return b, err
}
