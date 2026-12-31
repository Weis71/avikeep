package api

import (
	"crypto/rand"
	"encoding/base64"
	"net/http"
	"strings"
	"time"

	"github.com/gin-gonic/gin"
	"github.com/google/uuid"

	"avikeep/internal/auth"
	"avikeep/internal/company"
	"avikeep/internal/db"
	"avikeep/internal/middleware"
	"avikeep/internal/useragent"
)

// ─── Public links ───────────────────────────────────────────────────────────
//
// A public link opens one file or folder to people without an account. Its
// address holds a random token behind the #, which browsers do not send, so it
// is in no log of any server on the way. A link works only as long as its maker
// could still make it: internal/db checks that each time it is opened.
//
// Here are the routes for its maker; what visitors see is in public_links.go.

const (
	linkPasswordShortest = 8
	linkPasswordLongest  = 200
	linkLabelLongest     = 100
	linkMostDownloads    = 1_000_000
)

type linkJSON struct {
	ID           uuid.UUID  `json:"id"`
	ItemID       uuid.UUID  `json:"item_id"`
	ItemName     string     `json:"item_name"`
	ItemKind     string     `json:"item_kind"`
	SpaceID      uuid.UUID  `json:"space_id"`
	Mine         bool       `json:"mine"`
	Maker        string     `json:"maker"`
	MakerEmail   string     `json:"maker_email"`
	Label        string     `json:"label"`
	MayDownload  bool       `json:"may_download"`
	HasPassword  bool       `json:"has_password"`
	ExpiresAt    *time.Time `json:"expires_at"`
	MaxDownloads *int       `json:"max_downloads"`
	Downloads    int        `json:"downloads"`
	State        string     `json:"state"` // pending, active or rejected
	Note         string     `json:"note"`  // of whoever decided
	Problem      string     `json:"problem"`
	CreatedAt    time.Time  `json:"created_at"`
	LastUsedAt   *time.Time `json:"last_used_at"`
}

func linkInfo(l *db.Link, me uuid.UUID) linkJSON {
	return linkJSON{ID: l.ID, ItemID: l.ItemID, ItemName: l.ItemName, ItemKind: l.ItemKind, SpaceID: l.SpaceID, Mine: l.MakerID == me,
		Maker: l.Maker, MakerEmail: l.MakerEmail, Label: l.Label, MayDownload: l.MayDownload, HasPassword: l.HasPassword, ExpiresAt: l.ExpiresAt,
		MaxDownloads: l.MaxDownloads, Downloads: l.Downloads, State: l.State, Note: l.DecisionNote, Problem: l.Problem, CreatedAt: l.CreatedAt, LastUsedAt: l.LastUsedAt}
}

func linkInfos(all []db.Link, me uuid.UUID) []linkJSON {
	out := make([]linkJSON, len(all))
	for i := range all {
		out[i] = linkInfo(&all[i], me)
	}
	return out
}

// linkInput is what a maker decides. Password: null leaves it as it is, ""
// removes it.
type linkInput struct {
	Item         uuid.UUID  `json:"item_id"`
	Label        string     `json:"label"`
	MayDownload  bool       `json:"may_download"`
	Password     *string    `json:"password"`
	ExpiresAt    *time.Time `json:"expires_at"`
	MaxDownloads *int       `json:"max_downloads"`
}

// settings checks the input, or answers. The company's own rules (a password, a
// longest life) are checked by internal/db, together with the rest.
func (h *Handler) linkSettings(c *gin.Context, in *linkInput) (n db.LinkSettings, keepPassword, ok bool) {
	n = db.LinkSettings{Label: strings.Join(strings.Fields(strings.ToValidUTF8(in.Label, "")), " "), MayDownload: in.MayDownload,
		ExpiresAt: in.ExpiresAt, MaxDownloads: in.MaxDownloads}
	switch {
	case len([]rune(n.Label)) > linkLabelLongest:
		invalid(c, "the label is too long")
		return n, false, false
	case n.ExpiresAt != nil && !n.ExpiresAt.After(time.Now()):
		invalid(c, "expires_at is in the past")
		return n, false, false
	case n.MaxDownloads != nil && (*n.MaxDownloads < 1 || *n.MaxDownloads > linkMostDownloads):
		invalid(c, "max_downloads is out of range")
		return n, false, false
	case n.MaxDownloads != nil && !n.MayDownload:
		invalid(c, "a link for viewing only has no downloads to count")
		return n, false, false
	case in.Password == nil:
		return n, true, true
	case *in.Password == "":
		return n, false, true
	}
	if l := len([]rune(*in.Password)); l < linkPasswordShortest || l > linkPasswordLongest {
		refuse(c, http.StatusBadRequest, "LINK_PASSWORD_SHORT", "a link's password needs 8 to 200 characters")
		return n, false, false
	}
	hash, err := auth.HashKey(c, *in.Password)
	if err != nil {
		h.fail(c, "hashing a link's password", err)
		return n, false, false
	}
	n.PasswordHash = &hash
	return n, false, true
}

// linkAddress is what the maker gives away.
func (h *Handler) linkAddress(token string) string {
	return strings.TrimRight(h.Config.AppURL, "/") + "/s#" + token
}

// createLink — POST /api/links.
func (h *Handler) createLink(c *gin.Context) {
	var in linkInput
	if !read(c, &in) {
		return
	}
	n, _, ok := h.linkSettings(c, &in)
	if !ok {
		return
	}
	raw := make([]byte, 32)
	_, _ = rand.Read(raw) // never fails (crypto/rand)
	token := base64.RawURLEncoding.EncodeToString(raw)
	l, err := h.DB.CreateLink(c, h.access.Actor(c), in.Item, token, n)
	if err != nil {
		h.fail(c, "making a public link", err)
		return
	}
	if l.State == db.LinkPending {
		h.askApproval(c, l)
	}
	c.JSON(http.StatusCreated, gin.H{"link": linkInfo(l, middleware.UserID(c)), "address": h.linkAddress(token)})
}

// askApproval tells the administrators that a link waits for them.
func (h *Handler) askApproval(c *gin.Context, l *db.Link) {
	staff, err := h.DB.Administrators(c)
	if err != nil {
		return
	}
	var ids []uuid.UUID
	for _, u := range staff {
		if u.ID != l.MakerID && u.Role.Can(company.ManageLinks) {
			ids = append(ids, u.ID)
		}
	}
	h.notify(ids, noticeLinkRequested, map[string]any{"by": l.Maker, "name": l.ItemName, "link_id": l.ID})
}

// myLinks — GET /api/links.
func (h *Handler) myLinks(c *gin.Context) {
	me := middleware.UserID(c)
	limit, offset := page(c, 100, 500)
	all, err := h.DB.ListLinks(c, db.LinkFilter{Maker: me}, limit, offset)
	if err != nil {
		h.fail(c, "listing public links", err)
		return
	}
	c.JSON(http.StatusOK, gin.H{"links": linkInfos(all, me)})
}

// itemLinks — GET /api/items/:id/links.
func (h *Handler) itemLinks(c *gin.Context) {
	id, ok := pathID(c, "id")
	if !ok {
		return
	}
	all, err := h.DB.ItemLinks(c, h.access.Actor(c), id)
	if err != nil {
		h.fail(c, "listing public links", err)
		return
	}
	c.JSON(http.StatusOK, gin.H{"links": linkInfos(all, middleware.UserID(c))})
}

// showAddress — GET /api/links/:id/address, for the maker to copy it again.
func (h *Handler) showAddress(c *gin.Context) {
	id, ok := pathID(c, "id")
	if !ok {
		return
	}
	token, err := h.DB.LinkToken(c, h.access.Actor(c), id)
	if err != nil {
		h.fail(c, "loading the address of a public link", err)
		return
	}
	c.JSON(http.StatusOK, gin.H{"address": h.linkAddress(token)})
}

// changeLink — PATCH /api/links/:id, with all settings.
func (h *Handler) changeLink(c *gin.Context) {
	id, ok := pathID(c, "id")
	if !ok {
		return
	}
	var in linkInput
	if !read(c, &in) {
		return
	}
	n, keep, ok := h.linkSettings(c, &in)
	if !ok {
		return
	}
	l, err := h.DB.ChangeLink(c, h.access.Actor(c), id, n, keep)
	if err != nil {
		h.fail(c, "changing a public link", err)
		return
	}
	if l.State == db.LinkPending {
		h.askApproval(c, l)
	}
	c.JSON(http.StatusOK, gin.H{"link": linkInfo(l, middleware.UserID(c))})
}

func (h *Handler) deleteLink(c *gin.Context) {
	id, ok := pathID(c, "id")
	if !ok {
		return
	}
	if err := h.DB.DeleteLink(c, h.access.Actor(c), id); err != nil {
		h.fail(c, "removing a public link", err)
		return
	}
	done(c)
}

type linkEventJSON struct {
	Kind      string           `json:"kind"`
	Item      string           `json:"item"`
	IP        string           `json:"ip"`
	Location  string           `json:"location"`
	Device    useragent.Parsed `json:"device"`
	CreatedAt time.Time        `json:"created_at"`
}

// linkHistory — GET /api/links/:id/history: who used it, and when.
func (h *Handler) linkHistory(c *gin.Context) {
	id, ok := pathID(c, "id")
	if !ok {
		return
	}
	limit, _ := page(c, 100, 500)
	l, events, err := h.DB.LinkHistory(c, h.access.Actor(c), id, limit)
	if err != nil {
		h.fail(c, "loading the history of a public link", err)
		return
	}
	out := make([]linkEventJSON, len(events))
	for i, e := range events {
		out[i] = linkEventJSON{e.Kind, e.Item, e.IP, e.Location, useragent.Parse(e.UserAgent), e.CreatedAt}
	}
	c.JSON(http.StatusOK, gin.H{"link": linkInfo(l, middleware.UserID(c)), "events": out})
}
