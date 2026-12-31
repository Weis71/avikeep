package api

import (
	"encoding/base64"
	"encoding/binary"
	"errors"
	"log"
	"math"
	"net/http"
	"slices"
	"strconv"
	"strings"
	"time"

	"github.com/gin-gonic/gin"
	"github.com/google/uuid"

	"avikeep/internal/db"
	"avikeep/internal/middleware"
)

// ─── Workspace: documents ───────────────────────────────────────────────────
//
// A document's title and text are encrypted in the browser under a key of its
// own, and that key under its owner's. Tags are only for the owner, who seals
// them under their own key. The server knows the kind, the folder, the status,
// the star and the dates. (Documents in Office mode are the exception their
// owner chose: office.go.)
//
// Everything that is sealed names, in the open, the key it is sealed under.
// The server cannot check more than this and the form, but it does check this:
// a text under a key that was replaced meanwhile would be unreadable for
// everybody the new one was given to.

const (
	documentsMost       = 2000
	documentFoldersMost = 200
	documentTextMost    = 8 << 20 // characters, sealed
	documentTitleMost   = 4 << 10
	documentTagsMost    = 8 << 10
	// While somebody writes, the text is saved every few seconds. A version of
	// it is kept this often.
	versionEvery = 3 * time.Minute
)

var (
	documentKinds    = []string{"document", "spreadsheet", "presentation"}
	documentStatuses = []string{"draft", "in_review", "final", "archived"}
	folderColours    = []string{"slate", "blue", "green", "amber", "violet", "rose"}
)

// keyAlgorithm is the only way documents and their keys are sealed so far
// (AES-256-GCM; ECDH and ECDSA with P-256 between people).
const keyAlgorithm = 1

// envelopeExtra is what sealing adds: the algorithm, the key's number, a nonce
// and a tag.
const envelopeExtra = 1 + 2 + 12 + 16

// envelope reads the open part of a sealed value: "2." and the base64 of the
// algorithm, the number of the key (its epoch), a nonce and the sealed bytes.
func envelope(s string, most int) (epoch int16, ok bool) {
	text, is := strings.CutPrefix(s, "2.")
	if !is || len(text) > most {
		return 0, false
	}
	raw, err := base64.StdEncoding.Strict().DecodeString(text)
	if err != nil || len(raw) < envelopeExtra || raw[0] != keyAlgorithm || base64.StdEncoding.EncodedLen(len(raw)) != len(text) {
		return 0, false
	}
	n := binary.BigEndian.Uint16(raw[1:])
	return int16(n), n <= math.MaxInt16
}

// under reports whether s is a value sealed under this key.
func under(epoch int16, s string, most int) bool {
	e, ok := envelope(s, most)
	return ok && e == epoch
}

// documentKey reports whether s is a document's key with this number, sealed
// for its owner.
func documentKey(epoch int16, s string) bool {
	return len(s) == len("2.")+base64.StdEncoding.EncodedLen(envelopeExtra+32) && under(epoch, s, len(s))
}

// textFits answers when a document's text is larger than the server takes.
func (h *Handler) textFits(c *gin.Context, sealed string) bool {
	if len(sealed) > documentTextMost {
		refuseWith(c, http.StatusRequestEntityTooLarge, "TOO_LARGE", "the document is too large", gin.H{"most": documentTextMost})
		return false
	}
	return h.roomOnDisk(c, int64(len(sealed)))
}

// workspaceNews tells open pages that something about a document changed. It
// says what to look at again, never what is there now.
type workspaceNews struct {
	Kind     string    `json:"kind"`
	Document uuid.UUID `json:"document_id"`
	Revision int64     `json:"revision,omitempty"`
	Epoch    int16     `json:"epoch,omitempty"`
	Role     int16     `json:"role,omitempty"`
	Actor    uuid.UUID `json:"actor_id,omitzero"`
}

func (h *Handler) tellPeople(news workspaceNews, people ...uuid.UUID) {
	for _, id := range people {
		h.hub.Send(id, "workspace", news)
	}
}

// tellAudience tells everybody who has the document, whoever caused it included:
// they may have it open twice.
func (h *Handler) tellAudience(c *gin.Context, news workspaceNews) {
	people, err := h.DB.DocumentAudience(c, news.Document)
	if err != nil {
		log.Printf("[workspace] could not tell anybody about %s: %v", news.Kind, err)
	}
	h.tellPeople(news, people...)
}

// did adds a line to the person's own recent activity. Nothing depends on it.
func (h *Handler) did(c *gin.Context, document uuid.UUID, kind, action string) {
	if err := h.DB.AddDocumentActivity(c, middleware.UserID(c), document, kind, action); err != nil {
		log.Printf("[workspace] could not note that a document was %s: %v", action, err)
	}
}

// ── The library ─────────────────────────────────────────────────────────────

// listDocuments — GET /api/workspace/documents: everything but the texts.
func (h *Handler) listDocuments(c *gin.Context) {
	user := middleware.UserID(c)
	documents, err := h.DB.ListDocuments(c, user)
	if err != nil {
		h.fail(c, "listing documents", err)
		return
	}
	folders, err := h.DB.ListDocumentFolders(c, user)
	if err != nil {
		h.fail(c, "listing document folders", err)
		return
	}
	c.JSON(http.StatusOK, gin.H{"documents": list(documents), "folders": list(folders)})
}

// documentKeys — GET /api/workspace/keys: the sealed key of every document.
func (h *Handler) documentKeys(c *gin.Context) {
	keys, err := h.DB.ListDocumentKeys(c, middleware.UserID(c))
	if err != nil {
		h.fail(c, "listing document keys", err)
		return
	}
	c.JSON(http.StatusOK, gin.H{"keys": list(keys)})
}

// createDocument — POST /api/workspace/documents.
func (h *Handler) createDocument(c *gin.Context) {
	var req struct {
		ID       uuid.UUID  `json:"id"` // from the browser: the encryption is bound to it
		Kind     string     `json:"kind"`
		Title    string     `json:"title_enc"`
		Content  string     `json:"content"`
		Key      string     `json:"wrapped_cek"`
		Folder   *uuid.UUID `json:"folder_id"`
		Imported bool       `json:"imported"`
	}
	if !read(c, &req) || !h.textFits(c, req.Content) {
		return
	}
	if req.ID == uuid.Nil || !slices.Contains(documentKinds, req.Kind) || !under(0, req.Title, documentTitleMost) || !under(0, req.Content, documentTextMost) || !documentKey(0, req.Key) {
		invalid(c, "a document, encrypted in the browser, is needed")
		return
	}
	doc, err := h.DB.CreateDocument(c, middleware.UserID(c), db.NewDocument{ID: req.ID, Kind: req.Kind, TitleEnc: req.Title, Content: req.Content,
		FolderID: req.Folder, WrappedKey: req.Key, Alg: keyAlgorithm}, documentsMost)
	if err != nil {
		h.fail(c, "creating a document", err)
		return
	}
	action := "created"
	if req.Imported {
		action = "imported"
	}
	h.did(c, doc.ID, doc.Kind, action)
	c.JSON(http.StatusCreated, doc)
}

// renameDocument — PUT /api/workspace/documents/:id. An editor may.
func (h *Handler) renameDocument(c *gin.Context) {
	id, ok := pathID(c, "id")
	if !ok {
		return
	}
	var req struct {
		Title string `json:"title_enc"`
	}
	if !read(c, &req) {
		return
	}
	epoch, ok := envelope(req.Title, documentTitleMost)
	if !ok {
		invalid(c, "a title, encrypted in the browser, is needed")
		return
	}
	user := middleware.UserID(c)
	if err := h.DB.RenameDocument(c, user, id, req.Title, epoch); err != nil {
		h.fail(c, "renaming a document", err)
		return
	}
	h.tellAudience(c, workspaceNews{Kind: "document.renamed", Document: id, Actor: user})
	done(c)
}

// starDocument — PATCH /api/workspace/documents/:id/star.
func (h *Handler) starDocument(c *gin.Context) {
	id, ok := pathID(c, "id")
	if !ok {
		return
	}
	var req struct {
		Starred bool `json:"starred"`
	}
	if !read(c, &req) {
		return
	}
	if err := h.DB.FileDocument(c, middleware.UserID(c), id, db.DocumentFiling{Starred: &req.Starred}); err != nil {
		h.fail(c, "starring a document", err)
		return
	}
	action := "unstarred"
	if req.Starred {
		action = "starred"
	}
	h.did(c, id, "", action)
	done(c)
}

// fileDocument — PATCH /api/workspace/documents/:id/meta: the folder (only with
// set_folder, so that null can mean "none"), the status, the tags.
func (h *Handler) fileDocument(c *gin.Context) {
	id, ok := pathID(c, "id")
	if !ok {
		return
	}
	var req struct {
		SetFolder bool       `json:"set_folder"`
		Folder    *uuid.UUID `json:"folder_id"`
		Status    *string    `json:"status"`
		Tags      *string    `json:"tags_enc"`
	}
	if !read(c, &req) {
		return
	}
	if req.Status != nil && !slices.Contains(documentStatuses, *req.Status) {
		invalid(c, "that is not a status")
		return
	}
	// An owner's own key is never replaced: its number is always 0.
	if req.Tags != nil && !under(0, *req.Tags, documentTagsMost) {
		invalid(c, "tags have to be encrypted in the browser, under its owner's key")
		return
	}
	f := db.DocumentFiling{Status: req.Status, TagsEnc: req.Tags}
	if req.SetFolder {
		f.Folder = &req.Folder
	}
	if err := h.DB.FileDocument(c, middleware.UserID(c), id, f); err != nil {
		h.fail(c, "filing a document", err)
		return
	}
	if req.SetFolder {
		h.did(c, id, "", "moved")
	}
	if req.Status != nil {
		h.did(c, id, "", "status_changed")
	}
	done(c)
}

// deleteDocument — DELETE /api/workspace/documents/:id.
func (h *Handler) deleteDocument(c *gin.Context) {
	id, ok := pathID(c, "id")
	if !ok {
		return
	}
	user := middleware.UserID(c)
	people, err := h.DB.DocumentAudience(c, id)
	if err != nil {
		h.fail(c, "deleting a document", err)
		return
	}
	leave := h.officePages(c, id)
	kind, err := h.DB.DeleteDocument(c, user, id)
	if err != nil {
		h.fail(c, "deleting a document", err)
		return
	}
	leave()
	h.did(c, id, kind, "deleted")
	for _, person := range people {
		if person != user {
			h.tellPeople(workspaceNews{Kind: "share.revoked", Document: id, Actor: user}, person)
		}
	}
	done(c)
}

// ── Folders ─────────────────────────────────────────────────────────────────

type documentFolderInput struct {
	ID     uuid.UUID `json:"id"`
	Name   string    `json:"name_enc"`
	Colour string    `json:"color"`
}

func (h *Handler) readDocumentFolder(c *gin.Context) (f documentFolderInput, ok bool) {
	if !read(c, &f) {
		return f, false
	}
	if f.Colour == "" {
		f.Colour = folderColours[0]
	}
	if !under(0, f.Name, documentTitleMost) || !slices.Contains(folderColours, f.Colour) {
		invalid(c, "a folder needs a name, encrypted in the browser, and a colour")
		return f, false
	}
	return f, true
}

func (h *Handler) createDocumentFolder(c *gin.Context) {
	f, ok := h.readDocumentFolder(c)
	if !ok {
		return
	}
	if f.ID == uuid.Nil {
		invalid(c, "id is missing")
		return
	}
	folder, err := h.DB.CreateDocumentFolder(c, middleware.UserID(c), f.ID, f.Name, f.Colour, documentFoldersMost)
	if err != nil {
		h.fail(c, "creating a document folder", err)
		return
	}
	c.JSON(http.StatusCreated, folder)
}

func (h *Handler) changeDocumentFolder(c *gin.Context) {
	id, ok := pathID(c, "id")
	if !ok {
		return
	}
	f, ok := h.readDocumentFolder(c)
	if !ok {
		return
	}
	if err := h.DB.ChangeDocumentFolder(c, middleware.UserID(c), id, f.Name, f.Colour); err != nil {
		h.fail(c, "changing a document folder", err)
		return
	}
	done(c)
}

func (h *Handler) deleteDocumentFolder(c *gin.Context) {
	id, ok := pathID(c, "id")
	if !ok {
		return
	}
	if err := h.DB.DeleteDocumentFolder(c, middleware.UserID(c), id); err != nil {
		h.fail(c, "deleting a document folder", err)
		return
	}
	done(c)
}

func (h *Handler) documentActivity(c *gin.Context) {
	limit, _ := page(c, 30, 200)
	all, err := h.DB.ListDocumentActivity(c, middleware.UserID(c), limit)
	if err != nil {
		h.fail(c, "listing document activity", err)
		return
	}
	c.JSON(http.StatusOK, gin.H{"activity": list(all)})
}

// ── The text ────────────────────────────────────────────────────────────────

func (h *Handler) documentText(c *gin.Context) {
	id, ok := pathID(c, "id")
	if !ok {
		return
	}
	user := middleware.UserID(c)
	content, err := h.DB.GetDocumentContent(c, user, id)
	if err != nil {
		h.fail(c, "loading a document", err)
		return
	}
	if err := h.DB.DocumentOpened(c, user, id); err != nil {
		log.Printf("[workspace] could not note that a document was opened: %v", err)
	}
	c.JSON(http.StatusOK, content)
}

// saveDocument — PUT /api/workspace/documents/:id/content. revision is the one
// the page had, so that nobody writes over what they have not seen; 0 is for
// somebody who was asked and wants to. restored: this is an earlier version
// again, so what it replaces is kept.
func (h *Handler) saveDocument(c *gin.Context) {
	id, ok := pathID(c, "id")
	if !ok {
		return
	}
	var req struct {
		Content  string `json:"content"`
		Revision int64  `json:"revision"`
		Restored bool   `json:"restored"`
	}
	if !read(c, &req) || !h.textFits(c, req.Content) {
		return
	}
	epoch, ok := envelope(req.Content, documentTextMost)
	if !ok || req.Revision < 0 {
		invalid(c, "a text, encrypted in the browser, is needed")
		return
	}
	s := db.DocumentSave{Content: req.Content, Epoch: epoch, Expected: req.Revision, KeepEvery: versionEvery}
	if req.Revision == 0 || req.Restored {
		s.KeepEvery = 0
	}
	user := middleware.UserID(c)
	revision, err := h.DB.SaveDocument(c, user, id, s)
	if errors.Is(err, db.ErrRevisionConflict) {
		movedOn(c, revision)
		return
	}
	if err != nil {
		h.fail(c, "saving a document", err)
		return
	}
	if req.Restored {
		h.did(c, id, "", "restored")
	}
	h.tellAudience(c, workspaceNews{Kind: "document.updated", Document: id, Revision: revision, Actor: user})
	c.JSON(http.StatusOK, gin.H{"revision": revision})
}

// movedOn answers when somebody else saved in between.
func movedOn(c *gin.Context, revision int64) {
	refuseWith(c, http.StatusConflict, "REVISION_CONFLICT", "it was changed somewhere else meanwhile", gin.H{"server_revision": revision})
}

// Earlier versions are for the owner. They stay sealed under the key the
// document had at that time.

func (h *Handler) documentVersions(c *gin.Context) {
	id, ok := pathID(c, "id")
	if !ok {
		return
	}
	all, err := h.DB.ListDocumentVersions(c, middleware.UserID(c), id)
	if err != nil {
		h.fail(c, "listing versions of a document", err)
		return
	}
	c.JSON(http.StatusOK, gin.H{"versions": list(all)})
}

func (h *Handler) documentVersion(c *gin.Context) {
	id, ok := pathID(c, "id")
	if !ok {
		return
	}
	version, err := strconv.ParseInt(c.Param("version"), 10, 64)
	if err != nil {
		h404(c)
		return
	}
	content, err := h.DB.GetDocumentVersion(c, middleware.UserID(c), id, version)
	if err != nil {
		h.fail(c, "loading a version of a document", err)
		return
	}
	c.JSON(http.StatusOK, gin.H{"content": content})
}
