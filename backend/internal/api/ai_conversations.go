package api

import (
	"errors"
	"net/http"

	"github.com/gin-gonic/gin"

	"avikeep/internal/db"
	"avikeep/internal/middleware"
)

// Saved AI conversations are encrypted in the browser, titles too. The server
// checks whose they are, the order of changes and how much they take. They count
// to the person's space.

const (
	conversationsMost     = 1000
	conversationTextMost  = 30 << 20 // characters, sealed
	conversationTitleMost = 8 << 10

	conversationSealed = "a conversation has to be encrypted in the browser"
)

func (h *Handler) aiConversations(c *gin.Context) {
	all, err := h.DB.ListAIConversations(c, middleware.UserID(c), conversationsMost)
	if err != nil {
		h.fail(c, "listing AI conversations", err)
		return
	}
	c.JSON(http.StatusOK, gin.H{"conversations": list(all)})
}

func (h *Handler) aiConversation(c *gin.Context) {
	id, ok := pathID(c, "id")
	if !ok {
		return
	}
	one, err := h.DB.GetAIConversation(c, id, middleware.UserID(c))
	if err != nil {
		h.fail(c, "loading an AI conversation", err)
		return
	}
	c.JSON(http.StatusOK, one)
}

// saveAIConversation — PUT /api/ai/conversations/:id, a new one with revision 0.
func (h *Handler) saveAIConversation(c *gin.Context) {
	id, ok := pathID(c, "id")
	if !ok {
		return
	}
	var req struct {
		Title    string `json:"title_enc"`
		Body     string `json:"body_enc"`
		Revision int    `json:"revision"`
	}
	if !read(c, &req) {
		return
	}
	switch {
	case len(req.Body) > conversationTextMost:
		refuseWith(c, http.StatusRequestEntityTooLarge, "TOO_LARGE", "the conversation is too large", gin.H{"most": conversationTextMost})
		return
	case req.Revision < 0 || !under(0, req.Title, conversationTitleMost) || !under(0, req.Body, conversationTextMost):
		invalid(c, conversationSealed)
		return
	case !h.roomOnDisk(c, int64(len(req.Body))):
		return
	}
	revision, err := h.DB.SaveAIConversation(c, id, middleware.UserID(c), req.Title, req.Body, req.Revision, conversationsMost)
	switch {
	case errors.Is(err, db.ErrRevisionConflict):
		refuseWith(c, http.StatusConflict, "REVISION_CONFLICT", "it was changed somewhere else meanwhile", gin.H{"server_revision": revision})
	case errors.Is(err, db.ErrTooMany):
		refuseWith(c, http.StatusConflict, "TOO_MANY", "no more conversations can be saved", gin.H{"most": conversationsMost})
	case err != nil:
		h.fail(c, "saving an AI conversation", err)
	default:
		c.JSON(http.StatusOK, gin.H{"revision": revision})
	}
}

// changeAIConversation — PATCH /api/ai/conversations/:id: its title, and whether
// it is pinned.
func (h *Handler) changeAIConversation(c *gin.Context) {
	id, ok := pathID(c, "id")
	if !ok {
		return
	}
	var req struct {
		Title  *string `json:"title_enc"`
		Pinned *bool   `json:"pinned"`
	}
	if !read(c, &req) {
		return
	}
	if req.Title == nil && req.Pinned == nil || req.Title != nil && !under(0, *req.Title, conversationTitleMost) {
		invalid(c, conversationSealed)
		return
	}
	if err := h.DB.PatchAIConversation(c, id, middleware.UserID(c), req.Title, req.Pinned); err != nil {
		h.fail(c, "changing an AI conversation", err)
		return
	}
	done(c)
}

func (h *Handler) deleteAIConversation(c *gin.Context) {
	id, ok := pathID(c, "id")
	if !ok {
		return
	}
	if err := h.DB.DeleteAIConversation(c, id, middleware.UserID(c)); err != nil {
		h.fail(c, "deleting an AI conversation", err)
		return
	}
	done(c)
}
