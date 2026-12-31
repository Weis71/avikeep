package api

import (
	"errors"
	"net/http"
	"strings"

	"github.com/gin-gonic/gin"
	"github.com/google/uuid"

	"avikeep/internal/company"
	"avikeep/internal/db"
	"avikeep/internal/middleware"
)

// ─── Administration: the company's rules, spaces and links ──────────────────

// getCompany — GET /api/admin/company.
func (h *Handler) getCompany(c *gin.Context) {
	rules, err := h.DB.GetCompany(c)
	if err != nil {
		h.fail(c, "loading the company's rules", err)
		return
	}
	// With the address the request comes from, so that somebody who sets up the
	// list of networks can put their own on it.
	c.JSON(http.StatusOK, gin.H{"company": rules, "your_address": c.ClientIP()})
}

// setPolicy — PUT /api/admin/company/policy: all rules at once.
func (h *Handler) setPolicy(c *gin.Context) {
	var p company.Policy
	if !read(c, &p) {
		return
	}
	var wrong *company.Error
	if err := p.Normalize(); errors.As(err, &wrong) {
		refuseWith(c, http.StatusBadRequest, "POLICY_INVALID", wrong.Error(), gin.H{"field": wrong.Field, "reason": wrong.Reason})
		return
	} else if err != nil {
		h.fail(c, "checking the company's rules", err)
		return
	}
	if !p.AllowsIP(c.ClientIP()) {
		refuseWith(c, http.StatusConflict, "WOULD_LOCK_YOU_OUT", "your own address is not in the list of networks", gin.H{"your_address": c.ClientIP()})
		return
	}
	if _, err := h.DB.UpdatePolicy(c, h.access.Actor(c), p); err != nil {
		h.fail(c, "changing the company's rules", err)
		return
	}
	h.getCompany(c)
}

func (h *Handler) renameCompany(c *gin.Context) {
	var req struct {
		Name string `json:"name"`
	}
	if !read(c, &req) {
		return
	}
	name, ok := title(c, req.Name)
	if !ok {
		return
	}
	if err := h.DB.RenameCompany(c, h.access.Actor(c), name); err != nil {
		h.fail(c, "renaming the company", err)
		return
	}
	h.getCompany(c)
}

// setMaintenance — PUT /api/admin/company/maintenance: only administrators get
// in while it is on.
func (h *Handler) setMaintenance(c *gin.Context) {
	var req struct {
		On   bool   `json:"on"`
		Note string `json:"note"`
	}
	if !read(c, &req) {
		return
	}
	note, ok := about(c, req.Note)
	if !ok {
		return
	}
	if err := h.DB.SetMaintenance(c, h.access.Actor(c), req.On, note); err != nil {
		h.fail(c, "switching maintenance", err)
		return
	}
	h.getCompany(c)
}

func (h *Handler) getSettings(c *gin.Context) {
	s, err := h.DB.GetSettings(c)
	if err != nil {
		h.fail(c, "loading the settings", err)
		return
	}
	c.JSON(http.StatusOK, struct {
		*db.Settings
		PlacesFile bool `json:"places_file"` // without it, switching geolocation on shows nothing
	}{s, h.PlacesFile})
}

func (h *Handler) setSettings(c *gin.Context) {
	var s db.Settings
	if !read(c, &s) {
		return
	}
	if err := h.DB.UpdateSettings(c, h.access.Actor(c), s); errors.Is(err, db.ErrSetting) {
		invalid(c, "a setting is out of range")
		return
	} else if err != nil {
		h.fail(c, "changing the settings", err)
		return
	}
	if h.SettingsChanged != nil {
		h.SettingsChanged(s)
	}
	h.getSettings(c)
}

// ── Spaces ──────────────────────────────────────────────────────────────────

type staffSpaceJSON struct {
	spaceJSON
	Files      int64 `json:"files"`
	TrashBytes int64 `json:"trash_bytes"`
	Members    int   `json:"members"` // people and groups with access to all of it
}

// allSpaces — GET /api/admin/spaces?kind=&q=: how much is where, not what.
func (h *Handler) allSpaces(c *gin.Context) {
	kind := c.Query("kind")
	if kind != "" && kind != db.Personal && kind != db.Team {
		invalid(c, "unknown kind")
		return
	}
	limit, offset := page(c, 50, 200)
	all, total, err := h.DB.ListAllSpaces(c, h.access.Actor(c), kind, strings.TrimSpace(c.Query("q")), limit, offset)
	if err != nil {
		h.fail(c, "listing all spaces", err)
		return
	}
	out := make([]staffSpaceJSON, len(all))
	for i := range all {
		out[i] = staffSpaceJSON{spaceInfo(&all[i].Space, middleware.UserID(c)), all[i].Files, all[i].TrashBytes, all[i].Members}
	}
	c.JSON(http.StatusOK, gin.H{"spaces": out, "total": total})
}

func (h *Handler) createTeamFolder(c *gin.Context) {
	var req struct {
		Name        string      `json:"name"`
		Description string      `json:"description"`
		Quota       *int64      `json:"quota_bytes"` // null: no limit
		Managers    []uuid.UUID `json:"managers"`
	}
	if !read(c, &req) {
		return
	}
	name, ok := title(c, req.Name)
	if !ok {
		return
	}
	text, ok := about(c, req.Description)
	if !ok {
		return
	}
	if req.Quota != nil && !validQuota(*req.Quota) || len(req.Managers) == 0 || len(req.Managers) > 50 {
		invalid(c, "between 1 and 50 managers and a valid quota are needed")
		return
	}
	id, err := h.DB.CreateTeamFolder(c, h.access.Actor(c), db.NewTeamFolder{Name: name, Description: text, Quota: req.Quota, Managers: req.Managers})
	if err != nil {
		h.fail(c, "making a team folder", err)
		return
	}
	for _, m := range req.Managers {
		h.tellShared(c, db.GrantTarget{Space: id}, db.Principal{UserID: &m}, db.RoleManage)
	}
	c.JSON(http.StatusCreated, gin.H{"id": id})
}

func (h *Handler) changeSpace(c *gin.Context) {
	id, ok := pathID(c, "id")
	if !ok {
		return
	}
	var req struct {
		Name        *string      `json:"name"`
		Description *string      `json:"description"`
		Quota       field[int64] `json:"quota_bytes"`
	}
	if !read(c, &req) {
		return
	}
	change := db.SpaceChange{Quota: req.Quota.change()}
	if req.Name != nil {
		name, ok := title(c, *req.Name)
		if !ok {
			return
		}
		change.Name = &name
	}
	if req.Description != nil {
		text, ok := about(c, *req.Description)
		if !ok {
			return
		}
		change.Description = &text
	}
	if !req.Quota.check(validQuota) {
		invalid(c, "the quota is out of range")
		return
	}
	if err := h.DB.ChangeSpace(c, h.access.Actor(c), id, change); err != nil {
		h.fail(c, "changing a space", err)
		return
	}
	done(c)
}

// deleteTeamFolder — DELETE /api/admin/spaces/:id, with its name to confirm.
func (h *Handler) deleteTeamFolder(c *gin.Context) {
	id, ok := pathID(c, "id")
	if !ok {
		return
	}
	var req struct {
		Confirm string `json:"confirm"`
	}
	if !read(c, &req) {
		return
	}
	if err := h.DB.DeleteTeamFolder(c, h.access.Actor(c), id, req.Confirm); err != nil {
		h.fail(c, "deleting a team folder", err)
		return
	}
	done(c)
}

// allVisits — GET /api/admin/visits: who opened whose files, and why.
func (h *Handler) allVisits(c *gin.Context) {
	limit, _ := page(c, 100, 500)
	all, err := h.DB.ListVisits(c, uuid.Nil, limit)
	if err != nil {
		h.fail(c, "listing visits", err)
		return
	}
	c.JSON(http.StatusOK, gin.H{"visits": visitInfos(all)})
}

// ── Public links ────────────────────────────────────────────────────────────

// allLinks — GET /api/admin/links?state=&q=.
func (h *Handler) allLinks(c *gin.Context) {
	state := c.Query("state")
	if state != "" && state != db.LinkPending && state != db.LinkActive && state != db.LinkRejected {
		invalid(c, "unknown state")
		return
	}
	limit, offset := page(c, 50, 200)
	all, err := h.DB.ListLinks(c, db.LinkFilter{State: state, Search: strings.TrimSpace(c.Query("q"))}, limit+1, offset)
	if err != nil {
		h.fail(c, "listing public links", err)
		return
	}
	more := len(all) > limit
	waiting, err := h.DB.CountPendingLinks(c)
	if err != nil {
		h.fail(c, "counting links that wait", err)
		return
	}
	c.JSON(http.StatusOK, gin.H{"links": linkInfos(all[:min(len(all), limit)], middleware.UserID(c)), "more": more, "waiting": waiting})
}

// decideLink — POST /api/admin/links/:id/decide.
func (h *Handler) decideLink(c *gin.Context) {
	id, ok := pathID(c, "id")
	if !ok {
		return
	}
	var req struct {
		Approve *bool  `json:"approve"`
		Note    string `json:"note"`
	}
	if !read(c, &req) {
		return
	}
	if req.Approve == nil {
		invalid(c, "approve is needed")
		return
	}
	note, ok := about(c, req.Note)
	if !ok {
		return
	}
	l, err := h.DB.DecideLink(c, h.access.Actor(c), id, *req.Approve, note)
	if err != nil {
		h.fail(c, "deciding about a public link", err)
		return
	}
	kind := noticeLinkRejected
	if *req.Approve {
		kind = noticeLinkApproved
	}
	h.notify([]uuid.UUID{l.MakerID}, kind, map[string]any{"name": l.ItemName, "note": note, "link_id": l.ID})
	c.JSON(http.StatusOK, gin.H{"link": linkInfo(l, middleware.UserID(c))})
}

// removeLink — DELETE /api/admin/links/:id. Its maker is told.
func (h *Handler) removeLink(c *gin.Context) {
	id, ok := pathID(c, "id")
	if !ok {
		return
	}
	who := h.access.Actor(c)
	l, _, err := h.DB.LinkHistory(c, who, id, 1)
	if err == nil {
		err = h.DB.DeleteLink(c, who, id)
	}
	if err != nil {
		h.fail(c, "removing a public link", err)
		return
	}
	if l.MakerID != who.ID {
		h.notify([]uuid.UUID{l.MakerID}, noticeLinkRemoved, map[string]any{"name": l.ItemName})
	}
	done(c)
}
