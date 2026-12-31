package api

import (
	"net/http"
	"strings"
	"time"

	"github.com/gin-gonic/gin"
	"github.com/google/uuid"

	"avikeep/internal/db"
	"avikeep/internal/middleware"
)

// ─── Files and folders ──────────────────────────────────────────────────────

const maxPicked = 1000 // items one request may name

// roleNames are the roles as the API writes them.
var roleNames = [...]string{"", "viewer", "editor", "manager"}

func roleNamed(name string) (int, bool) {
	for role := db.RoleView; role <= db.RoleManage; role++ {
		if roleNames[role] == name {
			return role, true
		}
	}
	return 0, false
}

type itemJSON struct {
	ID        uuid.UUID  `json:"id"`
	SpaceID   uuid.UUID  `json:"space_id"`
	ParentID  *uuid.UUID `json:"parent_id"`
	Kind      string     `json:"kind"`
	Name      string     `json:"name"`
	Mime      string     `json:"mime,omitempty"`
	Size      int64      `json:"size"`
	Version   int        `json:"version"`
	CreatedAt time.Time  `json:"created_at"`
	UpdatedAt time.Time  `json:"updated_at"`
	UpdatedBy string     `json:"updated_by"` // a name; empty when the account is gone
	Starred   bool       `json:"starred"`
	Shared    bool       `json:"shared"`
	Linked    bool       `json:"linked"`
	Role      string     `json:"role"`            // what this person may do with it
	Visit     bool       `json:"visit,omitempty"` // as a visiting administrator
	Place     *placeJSON `json:"place,omitempty"` // in lists across spaces
}

// placeJSON says where an item lies.
type placeJSON struct {
	Kind   string `json:"kind"`   // personal or team
	Space  string `json:"space"`  // a team folder's name, or whose space it is
	Mine   bool   `json:"mine"`   // the person's own space
	Folder string `json:"folder"` // "" at the top, and when they may not see it
}

func itemInfo(it *db.Item) itemJSON {
	return itemJSON{ID: it.ID, SpaceID: it.SpaceID, ParentID: it.ParentID, Kind: it.Kind, Name: it.Name, Mime: it.Mime, Size: it.Size,
		Version: it.Version, CreatedAt: it.CreatedAt, UpdatedAt: it.UpdatedAt, UpdatedBy: it.UpdatedByName, Starred: it.Starred,
		Shared: it.Shared, Linked: it.Linked, Role: roleNames[it.Role()], Visit: it.Visit != nil}
}

func itemInfos(items []db.Item) []itemJSON {
	out := make([]itemJSON, len(items))
	for i := range items {
		out[i] = itemInfo(&items[i])
	}
	return out
}

// placed answers for items that lie in different places, and says where.
func (h *Handler) placed(c *gin.Context, who db.Actor, items []db.Item) ([]itemJSON, error) {
	where, err := h.DB.Whereabouts(c, who, items)
	if err != nil {
		return nil, err
	}
	out := itemInfos(items)
	for i := range out {
		if w, ok := where[out[i].ID]; ok {
			out[i].Place = &placeJSON{w.Kind, w.Space, w.Mine, w.Folder}
		}
	}
	return out, nil
}

// listFolder — GET /api/spaces/:id/items?parent=&sort=&limit=&offset=.
func (h *Handler) listFolder(c *gin.Context) {
	space, ok := pathID(c, "id")
	if !ok {
		return
	}
	parent, ok := queryID(c, "parent")
	if !ok {
		return
	}
	limit, offset := page(c, 200, 1000)
	l, err := h.DB.List(c, h.access.Actor(c), space, parent, c.Query("sort"), limit, offset)
	if err == nil && l.Space.ID != space {
		err = db.ErrNotFound // the folder is somewhere else
	}
	if err != nil {
		h.fail(c, "listing a folder", err)
		return
	}
	var folder *itemJSON
	if l.Folder != nil {
		f := itemInfo(l.Folder)
		folder = &f
	}
	c.JSON(http.StatusOK, gin.H{"space": spaceInfo(l.Space, middleware.UserID(c)), "folder": folder, "path": list(l.Crumbs), "items": itemInfos(l.Items), "more": l.More})
}

// getItem — GET /api/items/:id, with the way to it.
func (h *Handler) getItem(c *gin.Context) {
	id, ok := pathID(c, "id")
	if !ok {
		return
	}
	who := h.access.Actor(c)
	it, err := h.DB.GetItem(c, who, id)
	if err != nil {
		h.fail(c, "loading an item", err)
		return
	}
	path, err := h.DB.Crumbs(c, who, it)
	if err != nil {
		h.fail(c, "loading the way to an item", err)
		return
	}
	c.JSON(http.StatusOK, gin.H{"item": itemInfo(it), "path": list(path)})
}

// createFolder — POST /api/folders.
func (h *Handler) createFolder(c *gin.Context) {
	var req struct {
		Space    uuid.UUID  `json:"space_id"`
		Parent   *uuid.UUID `json:"parent_id"`
		Name     string     `json:"name"`
		Conflict string     `json:"conflict"`
	}
	if !read(c, &req) {
		return
	}
	conflict, ok := conflictMode(c, req.Conflict, db.Ask, db.Rename, db.Merge)
	if !ok {
		return
	}
	it, err := h.DB.CreateFolder(c, h.access.Actor(c), req.Space, req.Parent, req.Name, conflict)
	if err != nil {
		h.fail(c, "making a folder", err)
		return
	}
	c.JSON(http.StatusCreated, itemInfo(it))
}

// conflictMode reads what to do when a name is taken; asking is the default.
func conflictMode(c *gin.Context, given string, allowed ...string) (string, bool) {
	if given == "" {
		return db.Ask, true
	}
	for _, a := range allowed {
		if given == a {
			return given, true
		}
	}
	invalid(c, "conflict must be one of "+strings.Join(allowed, ", "))
	return "", false
}

// renameItem — PATCH /api/items/:id.
func (h *Handler) renameItem(c *gin.Context) {
	id, ok := pathID(c, "id")
	if !ok {
		return
	}
	var req struct {
		Name string `json:"name"`
	}
	if !read(c, &req) {
		return
	}
	who := h.access.Actor(c)
	err := h.DB.RenameItem(c, who, id, req.Name)
	if err != nil {
		h.fail(c, "renaming an item", err)
		return
	}
	it, err := h.DB.GetItem(c, who, id)
	if err != nil {
		h.fail(c, "loading an item", err)
		return
	}
	c.JSON(http.StatusOK, itemInfo(it))
}

// picked reads the ids of an action on several items, or answers.
func picked(c *gin.Context, ids []uuid.UUID) bool {
	if len(ids) == 0 || len(ids) > maxPicked {
		invalid(c, "between 1 and 1000 ids are needed")
		return false
	}
	return true
}

type placeInput struct {
	IDs      []uuid.UUID `json:"ids"`
	Space    uuid.UUID   `json:"space_id"`
	Parent   *uuid.UUID  `json:"parent_id"`
	Conflict string      `json:"conflict"`
}

// moveItems — POST /api/items/move. All or none.
func (h *Handler) moveItems(c *gin.Context) {
	var req placeInput
	if !read(c, &req) || !picked(c, req.IDs) {
		return
	}
	conflict, ok := conflictMode(c, req.Conflict, db.Ask, db.Rename)
	if !ok {
		return
	}
	if err := h.DB.MoveItems(c, h.access.Actor(c), req.IDs, req.Space, req.Parent, conflict); err != nil {
		h.fail(c, "moving items", err)
		return
	}
	done(c)
}

// copyItems — POST /api/items/copy. A name that is taken gets a number.
func (h *Handler) copyItems(c *gin.Context) {
	var req placeInput
	if !read(c, &req) || !picked(c, req.IDs) {
		return
	}
	ids, err := h.DB.CopyItems(c, h.access.Actor(c), req.IDs, req.Space, req.Parent)
	if err != nil {
		h.fail(c, "copying items", err)
		return
	}
	c.JSON(http.StatusCreated, gin.H{"ids": list(ids)})
}

// withIDs runs an action on several items, all or none.
func (h *Handler) withIDs(doing string, do func(*gin.Context, db.Actor, []uuid.UUID) error) gin.HandlerFunc {
	return func(c *gin.Context) {
		var req idsInput
		if !read(c, &req) || !picked(c, req.IDs) {
			return
		}
		if err := do(c, h.access.Actor(c), req.IDs); err != nil {
			h.fail(c, doing, err)
			return
		}
		done(c)
	}
}

type idsInput struct {
	IDs []uuid.UUID `json:"ids"`
}

// trashItems — POST /api/items/trash. The answer names the entries in the
// trash, in the order given: /api/items/restore takes them back.
func (h *Handler) trashItems(c *gin.Context) {
	var req idsInput
	if !read(c, &req) || !picked(c, req.IDs) {
		return
	}
	entries, err := h.DB.TrashItems(c, h.access.Actor(c), req.IDs)
	if err != nil {
		h.fail(c, "deleting items", err)
		return
	}
	c.JSON(http.StatusOK, gin.H{"entries": list(entries)})
}

func (h *Handler) restoreTrash(c *gin.Context, who db.Actor, ids []uuid.UUID) error {
	return h.DB.RestoreTrash(c, who, ids)
}

func (h *Handler) purgeTrash(c *gin.Context, who db.Actor, ids []uuid.UUID) error {
	return h.DB.PurgeTrash(c, who, ids)
}

// setStar — PUT and DELETE /api/items/:id/star.
func (h *Handler) setStar(on bool) gin.HandlerFunc {
	return func(c *gin.Context) {
		id, ok := pathID(c, "id")
		if !ok {
			return
		}
		if err := h.DB.SetStar(c, h.access.Actor(c), id, on); err != nil {
			h.fail(c, "marking an item", err)
			return
		}
		done(c)
	}
}

// ── Lists across spaces ─────────────────────────────────────────────────────

// collection answers with one of the lists below.
func (h *Handler) collection(doing string, get func(*gin.Context, db.Actor, int) ([]db.Item, error)) gin.HandlerFunc {
	return func(c *gin.Context) {
		limit, _ := page(c, 100, 500)
		who := h.access.Actor(c)
		items, err := get(c, who, limit)
		var out []itemJSON
		if err == nil {
			out, err = h.placed(c, who, items)
		}
		if err != nil {
			h.fail(c, doing, err)
			return
		}
		c.JSON(http.StatusOK, gin.H{"items": out})
	}
}

func (h *Handler) recentItems(c *gin.Context, who db.Actor, n int) ([]db.Item, error) {
	return h.DB.Recent(c, who, n)
}

func (h *Handler) starredItems(c *gin.Context, who db.Actor, n int) ([]db.Item, error) {
	return h.DB.Starred(c, who, n)
}

func (h *Handler) sharedWithMe(c *gin.Context, who db.Actor, n int) ([]db.Item, error) {
	return h.DB.SharedWithMe(c, who, n)
}

func (h *Handler) sharedByMe(c *gin.Context, who db.Actor, n int) ([]db.Item, error) {
	return h.DB.SharedByMe(c, who, n)
}

// searched are the kinds of files a search can be narrowed to. office is
// whatever people write and calculate with.
var searched = map[string][]string{
	"image": {"image/"}, "video": {"video/"}, "audio": {"audio/"}, "pdf": {"application/pdf"}, "text": {"text/"},
	"office": {"application/pdf", "text/plain", "text/csv", "application/msword", "application/rtf",
		"application/vnd.ms-excel", "application/vnd.ms-powerpoint", "application/vnd.openxmlformats-officedocument.", "application/vnd.oasis.opendocument."},
	"document": {"application/msword", "application/vnd.openxmlformats-officedocument.wordprocessingml", "application/vnd.oasis.opendocument.text", "application/rtf"},
	"sheet":    {"application/vnd.ms-excel", "application/vnd.openxmlformats-officedocument.spreadsheetml", "application/vnd.oasis.opendocument.spreadsheet", "text/csv"},
	"slides":   {"application/vnd.ms-powerpoint", "application/vnd.openxmlformats-officedocument.presentationml", "application/vnd.oasis.opendocument.presentation"},
	"archive":  {"application/zip", "application/x-7z", "application/x-rar", "application/vnd.rar", "application/x-tar", "application/gzip"},
}

// search — GET /api/search?q=&type=: a part of a name, everywhere the person
// gets to. type is file, folder or a kind of file; with a kind, q may be left
// out to list them all.
func (h *Handler) search(c *gin.Context) {
	text := strings.TrimSpace(c.Query("q"))
	if n := len([]rune(text)); n > 200 || n < 2 && (n > 0 || searched[c.Query("type")] == nil) {
		invalid(c, "q needs 2 to 200 characters")
		return
	}
	kind, types := "", []string(nil)
	switch t := c.Query("type"); t {
	case "", "all":
	case db.File, db.Folder:
		kind = t
	default:
		if types = searched[t]; types == nil {
			invalid(c, "unknown type")
			return
		}
		kind = db.File
	}
	limit, offset := page(c, 50, 200)
	who := h.access.Actor(c)
	items, err := h.DB.Search(c, who, text, kind, types, limit+1, offset)
	more := len(items) > limit
	if more {
		items = items[:limit]
	}
	var out []itemJSON
	if err == nil {
		out, err = h.placed(c, who, items)
	}
	if err != nil {
		h.fail(c, "searching", err)
		return
	}
	c.JSON(http.StatusOK, gin.H{"items": out, "more": more})
}

// ── Content ─────────────────────────────────────────────────────────────────

func opened(c *gin.Context) (how db.Opened, save bool) {
	if c.Query("download") != "" {
		return db.Downloaded, true
	}
	return db.Viewed, false
}

// itemContent — GET /api/items/:id/content[?download=1].
func (h *Handler) itemContent(c *gin.Context) {
	id, ok := pathID(c, "id")
	if !ok {
		return
	}
	how, save := opened(c)
	it, content, err := h.DB.OpenFile(c, h.access.Actor(c), id, how)
	if err != nil {
		h.fail(c, "opening a file", err)
		return
	}
	h.deliver(c, delivery{what: "item " + id.String(), name: it.Name, mime: it.Mime, modified: it.UpdatedAt, content: content, save: save, pace: h.pace(c), still: h.stillMine(c, id)})
}

type versionJSON struct {
	ID        uuid.UUID `json:"id"`
	Version   int       `json:"version"`
	Size      int64     `json:"size"`
	By        string    `json:"by"`
	CreatedAt time.Time `json:"created_at"`
}

// listVersions — GET /api/items/:id/versions: earlier contents, the latest
// first.
func (h *Handler) listVersions(c *gin.Context) {
	id, ok := pathID(c, "id")
	if !ok {
		return
	}
	it, versions, err := h.DB.ListVersions(c, h.access.Actor(c), id)
	if err != nil {
		h.fail(c, "listing versions", err)
		return
	}
	out := make([]versionJSON, len(versions))
	for i, v := range versions {
		out[i] = versionJSON{v.ID, v.Version, v.Size, v.By, v.CreatedAt}
	}
	c.JSON(http.StatusOK, gin.H{"item": itemInfo(it), "versions": out})
}

// version reads both ids of an address below /api/items/:id/versions/:version.
func version(c *gin.Context) (item, v uuid.UUID, ok bool) {
	if item, ok = pathID(c, "id"); ok {
		v, ok = pathID(c, "version")
	}
	return item, v, ok
}

func (h *Handler) versionContent(c *gin.Context) {
	id, vid, ok := version(c)
	if !ok {
		return
	}
	it, v, content, err := h.DB.OpenVersion(c, h.access.Actor(c), id, vid)
	if err != nil {
		h.fail(c, "opening a version", err)
		return
	}
	_, save := opened(c)
	h.deliver(c, delivery{what: "a version of item " + id.String(), name: it.Name, mime: v.Mime, modified: v.CreatedAt, content: content, save: save, pace: h.pace(c), still: h.stillMine(c, id)})
}

func (h *Handler) restoreVersion(c *gin.Context) {
	id, vid, ok := version(c)
	if !ok {
		return
	}
	if err := h.DB.RestoreVersion(c, h.access.Actor(c), id, vid); err != nil {
		h.fail(c, "restoring a version", err)
		return
	}
	done(c)
}

func (h *Handler) deleteVersion(c *gin.Context) {
	id, vid, ok := version(c)
	if !ok {
		return
	}
	if err := h.DB.DeleteVersion(c, h.access.Actor(c), id, vid); err != nil {
		h.fail(c, "deleting a version", err)
		return
	}
	done(c)
}

// archive — GET /api/archive?item=…&item=…: files and folders as one ZIP file.
func (h *Handler) archive(c *gin.Context) {
	raw := c.QueryArray("item")
	if len(raw) == 0 || len(raw) > 100 {
		invalid(c, "between 1 and 100 items are needed")
		return
	}
	who, names := h.access.Actor(c), distinct{}
	var ids []uuid.UUID
	var entries []packed
	title := "Files"
	for _, s := range raw {
		id, err := uuid.Parse(s)
		if err != nil {
			h404(c)
			return
		}
		it, err := h.DB.GetItem(c, who, id)
		if err != nil {
			h.fail(c, "packing an archive", err)
			return
		}
		if len(raw) == 1 {
			title = it.Name
		}
		if it.Kind == db.File {
			_, content, err := h.DB.OpenFile(c, who, id, db.Downloaded)
			if err != nil {
				h.fail(c, "packing an archive", err)
				return
			}
			entries = append(entries, packed{path: names.name(it.Name), updated: it.UpdatedAt, content: content})
		} else {
			_, below, err := h.DB.Below(c, who, id, maxArchived)
			if err != nil {
				h.fail(c, "packing an archive", err)
				return
			}
			files, bytes := 0, int64(0)
			for _, b := range below {
				if b.Kind == db.File {
					files, bytes = files+1, bytes+b.Blob.Size
				}
			}
			if err := h.DB.RecordFolderDownload(c, who, it, files, bytes); err != nil {
				h.fail(c, "packing an archive", err)
				return
			}
			entries = append(entries, pack(names.name(it.Name), it.ID, it.UpdatedAt, below)...)
		}
		if ids = append(ids, id); len(entries) > maxArchived {
			h.fail(c, "packing an archive", db.ErrTooMany)
			return
		}
	}
	h.sendArchive(c, title, entries, h.pace(c), h.stillMine(c, ids...))
}
