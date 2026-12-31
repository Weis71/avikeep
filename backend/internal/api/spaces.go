package api

import (
	"bytes"
	"errors"
	"net/http"
	"strings"
	"time"

	"github.com/gin-gonic/gin"
	"github.com/google/uuid"

	"avikeep/internal/blob"
	"avikeep/internal/db"
	"avikeep/internal/email"
	"avikeep/internal/middleware"
)

// ─── Spaces ─────────────────────────────────────────────────────────────────
//
// Everybody has a personal space, and there are team folders. The server can
// read what is in both, and administrators can open them: with a reason, for a
// while, and on record (startVisit). What nobody but the people themselves may
// read belongs into the Vault.

type spaceJSON struct {
	ID            uuid.UUID  `json:"id"`
	Kind          string     `json:"kind"` // personal or team
	Name          string     `json:"name"` // of a team folder
	Description   string     `json:"description"`
	OwnerID       *uuid.UUID `json:"owner_id"` // of a personal space
	OwnerName     string     `json:"owner_name"`
	OwnerEmail    string     `json:"owner_email"`
	Mine          bool       `json:"mine"`
	QuotaBytes    *int64     `json:"quota_bytes"` // null: no limit
	UsedBytes     int64      `json:"used_bytes"`
	ReservedBytes int64      `json:"reserved_bytes"` // by uploads that are under way
	Role          string     `json:"role"`
	Visit         *uuid.UUID `json:"visit"` // the open visit of an administrator
	CreatedAt     time.Time  `json:"created_at"`
}

func spaceInfo(s *db.Space, me uuid.UUID) spaceJSON {
	return spaceJSON{ID: s.ID, Kind: s.Kind, Name: s.Name, Description: s.Description, OwnerID: s.OwnerID, OwnerName: s.OwnerName, OwnerEmail: s.OwnerEmail,
		Mine: s.OwnerID != nil && *s.OwnerID == me, QuotaBytes: s.QuotaBytes, UsedBytes: s.UsedBytes, ReservedBytes: s.Reserved,
		Role: roleNames[s.Role()], Visit: s.Visit, CreatedAt: s.CreatedAt}
}

// listSpaces — GET /api/spaces: one's own, team folders, and what is open for
// a visit.
func (h *Handler) listSpaces(c *gin.Context) {
	all, err := h.DB.ListSpaces(c, h.access.Actor(c))
	if err != nil {
		h.fail(c, "listing spaces", err)
		return
	}
	out := make([]spaceJSON, len(all))
	for i := range all {
		out[i] = spaceInfo(&all[i], middleware.UserID(c))
	}
	c.JSON(http.StatusOK, gin.H{"spaces": out})
}

func (h *Handler) getSpace(c *gin.Context) {
	id, ok := pathID(c, "id")
	if !ok {
		return
	}
	s, err := h.DB.GetSpace(c, h.access.Actor(c), id)
	if err != nil {
		h.fail(c, "loading a space", err)
		return
	}
	c.JSON(http.StatusOK, spaceInfo(s, middleware.UserID(c)))
}

// insights — GET /api/spaces/:id/insights: what takes up the room.
func (h *Handler) insights(c *gin.Context) {
	id, ok := pathID(c, "id")
	if !ok {
		return
	}
	in, err := h.DB.GetInsights(c, h.access.Actor(c), id)
	if err != nil {
		h.fail(c, "describing a space", err)
		return
	}
	c.JSON(http.StatusOK, in)
}

// index — GET /api/spaces/:id/index: names, sizes and dates of a whole space,
// for views that sort all of it (Space Lens, the assistant).
func (h *Handler) index(c *gin.Context) {
	id, ok := pathID(c, "id")
	if !ok {
		return
	}
	limit, _ := page(c, 5000, 20_000)
	entries, truncated, err := h.DB.GetIndex(c, h.access.Actor(c), id, limit)
	if err != nil {
		h.fail(c, "listing a whole space", err)
		return
	}
	c.JSON(http.StatusOK, gin.H{"items": list(entries), "truncated": truncated})
}

// ── Trash ───────────────────────────────────────────────────────────────────

type trashedJSON struct {
	ID        uuid.UUID `json:"id"` // for restoring and deleting
	ItemID    uuid.UUID `json:"item_id"`
	SpaceID   uuid.UUID `json:"space_id"`
	Kind      string    `json:"kind"`
	Name      string    `json:"name"`
	Mime      string    `json:"mime,omitempty"`
	Path      string    `json:"path"` // where it was
	Items     int       `json:"items"`
	Size      int64     `json:"size"`
	DeletedBy string    `json:"deleted_by"`
	DeletedAt time.Time `json:"deleted_at"`
	PurgeAt   time.Time `json:"purge_at"`
	Role      string    `json:"role"` // managers delete for good, editors restore
}

func (h *Handler) listTrash(c *gin.Context) {
	id, ok := pathID(c, "id")
	if !ok {
		return
	}
	limit, offset := page(c, 200, 1000)
	all, err := h.DB.ListTrash(c, h.access.Actor(c), id, limit+1, offset)
	if err != nil {
		h.fail(c, "listing the trash", err)
		return
	}
	more := len(all) > limit
	all = all[:min(len(all), limit)]
	out := make([]trashedJSON, len(all))
	for i, t := range all {
		out[i] = trashedJSON{t.ID, t.ItemID, t.SpaceID, t.Kind, t.Name, t.Mime, t.Path, t.Items, t.Size, t.DeletedBy, t.DeletedAt, t.PurgeAt, roleNames[t.Role()]}
	}
	c.JSON(http.StatusOK, gin.H{"items": out, "more": more})
}

func (h *Handler) emptyTrash(c *gin.Context) {
	id, ok := pathID(c, "id")
	if !ok {
		return
	}
	n, err := h.DB.EmptyTrash(c, h.access.Actor(c), id)
	if err != nil {
		h.fail(c, "emptying the trash", err)
		return
	}
	c.JSON(http.StatusOK, gin.H{"deleted": n})
}

// ── Visits of administrators ────────────────────────────────────────────────

const (
	visitShortest = 5 * time.Minute
	visitLongest  = 8 * time.Hour
	visitUsual    = time.Hour
)

// startVisit — POST /api/spaces/:id/visit. An administrator opens somebody's
// files or a team folder. It takes a fresh proof and a reason, ends by itself,
// works only in this session, and everything done in it is on record. The
// person whose files they are is told at once.
func (h *Handler) startVisit(c *gin.Context) {
	id, ok := pathID(c, "id")
	if !ok {
		return
	}
	var req struct {
		Reason  string `json:"reason"`
		Minutes int    `json:"minutes"`
	}
	if !read(c, &req) {
		return
	}
	reason := strings.Join(strings.Fields(strings.ToValidUTF8(req.Reason, "")), " ")
	if n := len([]rune(reason)); n < 5 || n > 500 {
		refuse(c, http.StatusBadRequest, "REASON_NEEDED", "a reason of 5 to 500 characters is needed")
		return
	}
	last := visitUsual
	if req.Minutes != 0 {
		last = time.Duration(req.Minutes) * time.Minute
	}
	if last < visitShortest || last > visitLongest {
		invalid(c, "minutes must be between 5 and 480")
		return
	}
	who := h.access.Actor(c)
	visit, owner, err := h.DB.StartVisit(c, who, id, reason, last)
	if err != nil {
		h.fail(c, "starting a visit", err)
		return
	}
	until := time.Now().Add(last)
	if owner != nil && *owner != who.ID {
		// Not a matter of taste: these messages cannot be switched off.
		by := middleware.Signed(c).FullName
		h.notify([]uuid.UUID{*owner}, noticeVisitStarted, map[string]any{"administrator": by, "reason": reason, "until": until})
		if u, err := h.DB.GetUser(c, *owner); err == nil {
			h.Mail.Queue(email.FilesOpened(u.Email, u.FullName, by, reason, until))
		}
	}
	c.JSON(http.StatusCreated, gin.H{"visit": visit, "until": until})
}

func (h *Handler) endVisit(c *gin.Context) {
	id, ok := pathID(c, "id")
	if !ok {
		return
	}
	if err := h.DB.EndVisit(c, h.access.Actor(c), id); err != nil {
		h.fail(c, "ending a visit", err)
		return
	}
	done(c)
}

type visitJSON struct {
	ID        uuid.UUID  `json:"id"`
	SpaceID   uuid.UUID  `json:"space_id"`
	Space     string     `json:"space"`
	Kind      string     `json:"kind"`
	Admin     string     `json:"administrator"`
	Reason    string     `json:"reason"`
	CreatedAt time.Time  `json:"created_at"`
	ExpiresAt time.Time  `json:"expires_at"`
	EndedAt   *time.Time `json:"ended_at"`
}

func visitInfos(all []db.Visit) []visitJSON {
	out := make([]visitJSON, len(all))
	for i, v := range all {
		out[i] = visitJSON{v.ID, v.SpaceID, v.Space, v.Kind, v.Admin, v.Reason, v.CreatedAt, v.ExpiresAt, v.EndedAt}
	}
	return out
}

// spaceVisits — GET /api/spaces/:id/visits: who opened this space as an
// administrator. The person whose files they are sees it, and the managers of a
// team folder.
func (h *Handler) spaceVisits(c *gin.Context) {
	id, ok := pathID(c, "id")
	if !ok {
		return
	}
	s, err := h.DB.GetSpace(c, h.access.Actor(c), id)
	if err == nil && s.Role() < db.RoleManage {
		err = db.ErrReadOnly
	}
	var all []db.Visit
	if err == nil {
		all, err = h.DB.ListVisits(c, id, 100)
	}
	if err != nil {
		h.fail(c, "listing visits", err)
		return
	}
	c.JSON(http.StatusOK, gin.H{"visits": visitInfos(all)})
}

// ─── Who has access ─────────────────────────────────────────────────────────

type grantJSON struct {
	ID        uuid.UUID  `json:"id"`
	UserID    *uuid.UUID `json:"user_id"`
	GroupID   *uuid.UUID `json:"group_id"`
	Everyone  bool       `json:"everyone"`
	Name      string     `json:"name"`
	Email     string     `json:"email,omitempty"`
	Avatar    string     `json:"avatar,omitempty"`
	Members   int        `json:"members,omitempty"` // of a group
	Role      string     `json:"role"`
	CreatedAt time.Time  `json:"created_at"`
	// From: the folder above it comes from; "" is the whole space. null: given
	// right here.
	From *string `json:"from"`
}

// target reads what an access route is about: /api/access/space/:id or
// /api/access/item/:id.
func (h *Handler) target(c *gin.Context) (t db.GrantTarget, ok bool) {
	id, ok := pathID(c, "id")
	if !ok {
		return t, false
	}
	switch c.Param("what") {
	case "space":
		return db.GrantTarget{Space: id}, true
	case "item":
		it, err := h.DB.GetItem(c, h.access.Actor(c), id)
		if err != nil {
			h.fail(c, "loading an item", err)
			return t, false
		}
		return db.GrantTarget{Space: it.SpaceID, Item: &id}, true
	}
	h404(c)
	return t, false
}

// listAccess — GET /api/access/{space|item}/:id.
func (h *Handler) listAccess(c *gin.Context) {
	t, ok := h.target(c)
	if !ok {
		return
	}
	s, grants, err := h.DB.ListGrants(c, h.access.Actor(c), t)
	if err != nil {
		h.fail(c, "listing who has access", err)
		return
	}
	out := make([]grantJSON, len(grants))
	for i, g := range grants {
		out[i] = grantJSON{ID: g.ID, UserID: g.UserID, GroupID: g.GroupID, Everyone: g.UserID == nil && g.GroupID == nil, Name: g.Name, Email: g.Email,
			Members: g.Members, Role: roleNames[g.Role], CreatedAt: g.CreatedAt, From: g.From}
		if g.UserID != nil {
			out[i].Avatar = avatarAddress(*g.UserID, g.AvatarAt)
		}
	}
	c.JSON(http.StatusOK, gin.H{"space": spaceInfo(s, middleware.UserID(c)), "grants": out})
}

// giveAccess — PUT /api/access/{space|item}/:id, for one person, one group or
// everybody in the company.
func (h *Handler) giveAccess(c *gin.Context) {
	t, ok := h.target(c)
	if !ok {
		return
	}
	var req struct {
		User     *uuid.UUID `json:"user_id"`
		Group    *uuid.UUID `json:"group_id"`
		Everyone bool       `json:"everyone"`
		Role     string     `json:"role"`
	}
	if !read(c, &req) {
		return
	}
	role, known := roleNamed(req.Role)
	named := 0
	for _, given := range []bool{req.User != nil, req.Group != nil, req.Everyone} {
		if given {
			named++
		}
	}
	if !known || named != 1 {
		invalid(c, "a role and either user_id, group_id or everyone are needed")
		return
	}
	who, to := h.access.Actor(c), db.Principal{UserID: req.User, GroupID: req.Group}
	added, err := h.DB.SetGrant(c, who, t, to, role)
	if err != nil {
		h.fail(c, "giving access", err)
		return
	}
	if added {
		h.tellShared(c, t, to, role)
	}
	done(c)
}

const mostTold = 500 // people told about one shared folder

// tellShared lets people know about something that was shared with them.
func (h *Handler) tellShared(c *gin.Context, t db.GrantTarget, to db.Principal, role int) {
	who := h.access.Actor(c)
	data := map[string]any{"by": middleware.Signed(c).FullName, "space_id": t.Space, "role": roleNames[role]}
	if t.Item != nil {
		it, err := h.DB.GetItem(c, who, *t.Item)
		if err != nil {
			return
		}
		data["item_id"], data["name"], data["kind"] = it.ID, it.Name, it.Kind
	} else {
		// Not GetSpace: an administrator shares team folders without being in
		// them.
		s, _, err := h.DB.ListGrants(c, who, t)
		if err != nil {
			return
		}
		data["name"], data["kind"] = s.Name, "space"
	}
	people, err := h.DB.PeopleWithAccess(c, to, mostTold)
	if err != nil {
		return
	}
	var tell []uuid.UUID
	for _, id := range people {
		if id != who.ID {
			tell = append(tell, id)
		}
	}
	h.notifyIf(tell, noticeShared, data, func(p db.NotificationPreferences) bool { return p.ShareAlerts })
}

// removeAccess — DELETE /api/access/grants/:id.
func (h *Handler) removeAccess(c *gin.Context) {
	id, ok := pathID(c, "id")
	if !ok {
		return
	}
	if err := h.DB.RemoveGrant(c, h.access.Actor(c), id); err != nil {
		h.fail(c, "taking access away", err)
		return
	}
	done(c)
}

// ─── People ─────────────────────────────────────────────────────────────────

type personJSON struct {
	ID     uuid.UUID `json:"id"`
	Name   string    `json:"name"`
	Email  string    `json:"email"`
	Avatar string    `json:"avatar,omitempty"`
}

func people(entries []db.DirectoryEntry) []personJSON {
	out := make([]personJSON, len(entries))
	for i, e := range entries {
		out[i] = personJSON{e.ID, e.Name, e.Email, avatarAddress(e.ID, e.AvatarAt)}
	}
	return out
}

// directory — GET /api/people?q=: colleagues, for sharing something with them.
func (h *Handler) directory(c *gin.Context) {
	text := strings.TrimSpace(c.Query("q"))
	if len([]rune(text)) > 100 {
		invalid(c, "q is too long")
		return
	}
	limit, _ := page(c, 20, 100)
	found, err := h.DB.Directory(c, text, limit)
	if err != nil {
		h.fail(c, "searching people", err)
		return
	}
	c.JSON(http.StatusOK, gin.H{"people": people(found)})
}

type groupJSON struct {
	ID          uuid.UUID `json:"id"`
	Name        string    `json:"name"`
	Description string    `json:"description"`
	Members     int       `json:"members"`
	Spaces      int       `json:"spaces"` // team folders it has access to
	CreatedAt   time.Time `json:"created_at"`
}

// listGroups — GET /api/groups.
func (h *Handler) listGroups(c *gin.Context) {
	all, err := h.DB.ListGroups(c)
	if err != nil {
		h.fail(c, "listing groups", err)
		return
	}
	out := make([]groupJSON, len(all))
	for i, g := range all {
		out[i] = groupJSON{g.ID, g.Name, g.Description, g.Members, g.Spaces, g.CreatedAt}
	}
	c.JSON(http.StatusOK, gin.H{"groups": out})
}

const maxAvatar = 1 << 20

// avatar — GET /api/people/:id/avatar?v=: colleagues see each other's picture.
// The address changes with the picture, so the browser may keep it.
func (h *Handler) avatar(c *gin.Context) {
	id, ok := pathID(c, "id")
	if !ok {
		return
	}
	content, kind, at, err := h.DB.GetAvatar(c, id)
	if err != nil {
		h.fail(c, "loading a picture", err)
		return
	}
	r, err := h.Blobs.Open(c.Request.Context(), content)
	if err != nil {
		h.fail(c, "opening a picture", err)
		return
	}
	defer r.Close()
	contentHeaders(c, kind, "avatar", false)
	c.Writer.Header().Set("Cache-Control", "private, max-age=86400")
	http.ServeContent(c.Writer, c.Request, "", at, r)
}

// setAvatar — PUT /api/auth/avatar: the picture itself. The browser cuts it to
// size and writes it anew, which leaves out where and when it was taken.
func (h *Handler) setAvatar(c *gin.Context) {
	raw, ok := body(c, maxAvatar)
	if !ok {
		return
	}
	kind := http.DetectContentType(raw)
	if kind != "image/jpeg" && kind != "image/png" && kind != "image/webp" {
		refuse(c, http.StatusBadRequest, "BAD_PICTURE", "a JPEG, PNG or WebP picture is needed")
		return
	}
	id := middleware.UserID(c)
	if _, err := h.store(c, bytes.NewReader(raw), int64(len(raw)), func(b blob.Info) error { return h.DB.SetAvatar(c, id, b, kind) }); err != nil {
		h.fail(c, "storing a picture", err)
		return
	}
	u, err := h.DB.GetUser(c, id)
	if err != nil {
		h.fail(c, "loading the account", err)
		return
	}
	c.JSON(http.StatusOK, gin.H{"avatar": avatarAddress(id, u.AvatarAt)})
}

func (h *Handler) removeAvatar(c *gin.Context) {
	if err := h.DB.RemoveAvatar(c, middleware.UserID(c)); err != nil && !errors.Is(err, db.ErrNotFound) {
		h.fail(c, "removing a picture", err)
		return
	}
	done(c)
}
