package api

import (
	"context"
	"errors"
	"net/http"
	"time"

	"github.com/gin-gonic/gin"
	"github.com/google/uuid"

	"avikeep/internal/auth"
	"avikeep/internal/db"
	"avikeep/internal/ratelimit"
	"avikeep/internal/ticket"
)

// ─── What a visitor of a public link sees ───────────────────────────────────
//
// The page sends the token from the address once and gets a cookie for this one
// link. The cookie holds a sealed ticket and is sent only to the link's own
// addresses. Every request looks the link up again: whether it still opens, and
// whether its password is still the one the visitor knew.

const (
	linkTicket = "public-link"
	linkCookie = "avikeep_link"
	linkFor    = 12 * time.Hour
)

// linkGuesses limits passwords for one link, from wherever they come: a link's
// address may be known to many, its password to few.
var linkGuesses = ratelimit.Rule{Name: "link.password", Rate: 1.0 / 30, Burst: 10}

// visitor is what the ticket says.
type visitor struct {
	Link uuid.UUID `json:"l"`
	Lock string    `json:"p"` // the hash of the password hash they passed, or ""
}

func lockOf(l *db.PublicLink) string {
	if l.PasswordHash == "" {
		return ""
	}
	return auth.HashCode(l.PasswordHash)
}

func linkPath(id uuid.UUID) string { return "/api/public/links/" + id.String() }

type publicItemJSON struct {
	ID        uuid.UUID `json:"id"`
	Kind      string    `json:"kind"`
	Name      string    `json:"name"`
	Mime      string    `json:"mime,omitempty"`
	Size      int64     `json:"size"`
	UpdatedAt time.Time `json:"updated_at"`
}

func publicInfo(p *db.PublicItem) publicItemJSON {
	return publicItemJSON{p.ID, p.Kind, p.Name, p.Mime, p.Size, p.Updated}
}

// linkGone answers for a link that does not open. Whoever has the address may
// know why, so that they can ask for a new one.
func linkGone(c *gin.Context, l *db.PublicLink) {
	why := "closed"
	if l != nil {
		switch {
		case l.State == db.LinkPending:
			why = "pending"
		case l.Problem == "expired", l.Problem == "used_up":
			why = l.Problem
		}
	}
	refuseWith(c, http.StatusGone, "LINK_CLOSED", "this link does not open any more", gin.H{"why": why})
}

// notMaintained closes the links while the server is being maintained, as it
// closes the app for everybody but administrators.
func (h *Handler) notMaintained(c *gin.Context) {
	rules, err := h.DB.GetCompany(c)
	if err != nil {
		h.fail(c, "loading the company", err)
		c.Abort()
		return
	}
	if rules.Maintenance {
		refuseWith(c, http.StatusServiceUnavailable, "MAINTENANCE_MODE", "the server is being maintained", gin.H{"note": rules.MaintenanceNote})
		c.Abort()
	}
}

// openPublicLink — POST /api/public/links/open.
func (h *Handler) openPublicLink(c *gin.Context) {
	var req struct {
		Token    string `json:"token"`
		Password string `json:"password"`
	}
	if !read(c, &req) {
		return
	}
	if len(req.Token) > 100 || len(req.Password) > 4*linkPasswordLongest {
		h404(c)
		return
	}
	l, err := h.DB.OpenLink(c, req.Token)
	if errors.Is(err, db.ErrLinkClosed) {
		linkGone(c, l)
		return
	}
	if err != nil {
		h.fail(c, "opening a public link", err)
		return
	}
	who := h.access.Actor(c)
	if l.PasswordHash != "" {
		if req.Password == "" {
			refuse(c, http.StatusUnauthorized, "LINK_PASSWORD", "this link has a password")
			return
		}
		may, err := h.DB.RateLimitStore().Take(c, linkGuesses, l.ID.String())
		if err != nil {
			h.fail(c, "counting tries for a link's password", err)
			return
		}
		if !may.Allowed {
			refuseWith(c, http.StatusTooManyRequests, "RATE_LIMITED", "too many tries, wait a moment", gin.H{"retry_after": seconds(may.RetryAfter)})
			return
		}
		right, _, err := auth.CheckKey(c, req.Password, l.PasswordHash)
		if err != nil {
			h.fail(c, "checking a link's password", err)
			return
		}
		if !right {
			if err := h.DB.LinkUsed(c, who, l, db.LinkWrongPassword, nil); err != nil {
				h.fail(c, "recording a wrong password", err)
				return
			}
			refuse(c, http.StatusUnauthorized, "LINK_PASSWORD_WRONG", "that is not the password")
			return
		}
	}
	if err := h.DB.LinkUsed(c, who, l, db.LinkOpened, nil); err != nil {
		h.fail(c, "recording a visit", err)
		return
	}
	t, err := ticket.Issue(h.DB.Ring, linkTicket, linkFor, visitor{l.ID, lockOf(l)})
	if err != nil {
		h.fail(c, "opening a public link", err)
		return
	}
	http.SetCookie(c.Writer, &http.Cookie{Name: linkCookie, Value: t, Path: linkPath(l.ID), MaxAge: int(linkFor.Seconds()),
		HttpOnly: true, Secure: h.Config.CookieSecure, SameSite: http.SameSiteStrictMode})
	h.showLink(c, l)
}

// visited loads the link behind the cookie, or answers. finishing lets a visitor
// go on who took the last download.
func (h *Handler) visited(c *gin.Context) *db.PublicLink {
	id, ok := pathID(c, "id")
	if !ok {
		return nil
	}
	l, why, err := h.stillOpen(c, id, h.ticketOf(c))
	switch {
	case err != nil && !errors.Is(err, db.ErrNotFound):
		h.fail(c, "opening a public link", err)
	case why == "ticket":
		// The page asks for the address, or the password, again.
		refuse(c, http.StatusUnauthorized, "LINK_REOPEN", "open the link again")
	case why != "" || err != nil:
		linkGone(c, l)
	default:
		return l
	}
	return nil
}

func (h *Handler) ticketOf(c *gin.Context) *visitor {
	value, err := c.Cookie(linkCookie)
	v := &visitor{}
	if err != nil || ticket.Open(h.DB.Ring, linkTicket, value, v) != nil {
		return nil
	}
	return v
}

// stillOpen looks a link up again for somebody who opened it before. why is ""
// when it opens, "ticket" when the visitor has to open it again.
func (h *Handler) stillOpen(ctx context.Context, id uuid.UUID, v *visitor) (l *db.PublicLink, why string, err error) {
	if v == nil || v.Link != id {
		return nil, "ticket", nil
	}
	l, err = h.DB.ReopenLink(ctx, id)
	if errors.Is(err, db.ErrLinkClosed) {
		return l, "closed", nil
	}
	if err != nil {
		return nil, "", err
	}
	if v.Lock != lockOf(l) {
		return l, "ticket", nil
	}
	return l, "", nil
}

// showPublicLink — GET /api/public/links/:id, for a page that was reloaded.
func (h *Handler) showPublicLink(c *gin.Context) {
	if l := h.visited(c); l != nil {
		h.showLink(c, l)
	}
}

func (h *Handler) showLink(c *gin.Context, l *db.PublicLink) {
	it, err := h.DB.LinkItem(c, l, l.ItemID)
	if err != nil {
		h.fail(c, "loading a shared item", err)
		return
	}
	rules, err := h.DB.GetCompany(c)
	if err != nil {
		h.fail(c, "loading the company", err)
		return
	}
	var left *int
	if l.MaxDownloads != nil {
		n := max(0, *l.MaxDownloads-l.Downloads)
		left = &n
	}
	c.JSON(http.StatusOK, gin.H{"id": l.ID, "label": l.Label, "maker": l.Maker, "company": rules.Name, "may_download": l.MayDownload,
		"may_view": left == nil, "downloads_left": left, "expires_at": l.ExpiresAt, "item": publicInfo(it)})
}

// publicFolder — GET /api/public/links/:id/items?folder=&limit=&offset=.
func (h *Handler) publicFolder(c *gin.Context) {
	l := h.visited(c)
	if l == nil {
		return
	}
	folder, ok := queryID(c, "folder")
	if !ok {
		return
	}
	if folder == nil {
		folder = &l.ItemID
	}
	it, err := h.DB.LinkItem(c, l, *folder)
	if err == nil && it.Kind != db.Folder {
		err = db.ErrNotFound
	}
	if err != nil {
		h.fail(c, "loading a shared folder", err)
		return
	}
	limit, offset := page(c, 200, 1000)
	all, err := h.DB.LinkChildren(c, l, *folder, limit+1, offset)
	if err != nil {
		h.fail(c, "listing a shared folder", err)
		return
	}
	more := len(all) > limit
	all = all[:min(len(all), limit)]
	out := make([]publicItemJSON, len(all))
	for i := range all {
		out[i] = publicInfo(&all[i])
	}
	c.JSON(http.StatusOK, gin.H{"folder": publicInfo(it), "items": out, "more": more})
}

// stillShared asks whether a transfer to a visitor may go on. Whoever took the
// last download of a link gets all of it.
func (h *Handler) stillShared(c *gin.Context, id uuid.UUID, items ...uuid.UUID) func(context.Context) (bool, error) {
	v := h.ticketOf(c)
	return func(ctx context.Context) (bool, error) {
		l, why, err := h.stillOpen(ctx, id, v)
		if errors.Is(err, db.ErrNotFound) {
			return false, nil
		}
		if err != nil {
			return false, err
		}
		if why != "" && !(why == "closed" && l.State == db.LinkActive && l.Problem == "used_up") {
			return false, nil
		}
		for _, item := range items {
			if _, err := h.DB.LinkItem(ctx, l, item); errors.Is(err, db.ErrNotFound) {
				return false, nil
			} else if err != nil {
				return false, err
			}
		}
		return true, nil
	}
}

// publicContent — GET /api/public/links/:id/items/:item/content[?download=1].
// Without the right to download, a visitor sees what a browser can show; that
// keeps honest people from saving a copy, not everybody. A link with a limit is
// for downloading only: showing a file hands out all of it as well, and would
// not be counted.
func (h *Handler) publicContent(c *gin.Context) {
	l := h.visited(c)
	if l == nil {
		return
	}
	id, ok := pathID(c, "item")
	if !ok {
		return
	}
	it, err := h.DB.LinkItem(c, l, id)
	if err == nil && it.Kind != db.File {
		err = db.ErrNotFound
	}
	if err != nil {
		h.fail(c, "loading a shared file", err)
		return
	}
	_, save := opened(c)
	if _, show, _ := contentType(it.Mime); (save || !show) && !l.MayDownload {
		refuse(c, http.StatusForbidden, "LINK_VIEW_ONLY", "this link is for viewing only")
		return
	}
	if !save && l.MaxDownloads != nil {
		refuse(c, http.StatusForbidden, "LINK_DOWNLOAD_ONLY", "this link counts downloads, so files cannot be viewed here")
		return
	}
	if !h.used(c, l, it, save) {
		return
	}
	h.deliver(c, delivery{what: "a file of link " + l.ID.String(), name: it.Name, mime: it.Mime, modified: it.Updated, content: it.Blob, save: save, still: h.stillShared(c, l.ID, id)})
}

// used records a view or a download. A viewer asks for a video or a PDF in many
// parts: that is one view a minute. Every download counts, in parts or not, as
// parts add up to the whole.
func (h *Handler) used(c *gin.Context, l *db.PublicLink, it *db.PublicItem, save bool) bool {
	kind := db.LinkViewed
	if save {
		kind = db.LinkDownloaded
	}
	if kind == db.LinkViewed && !h.once.Allow("link "+l.ID.String()+" "+it.ID.String()+" "+c.ClientIP()) {
		return true
	}
	err := h.DB.LinkUsed(c, h.access.Actor(c), l, kind, it)
	if errors.Is(err, db.ErrLinkClosed) {
		l.Problem = "used_up"
		linkGone(c, l)
		return false
	}
	if err != nil {
		h.fail(c, "recording a visit", err)
		return false
	}
	return true
}

// publicArchive — GET /api/public/links/:id/archive?folder=.
func (h *Handler) publicArchive(c *gin.Context) {
	l := h.visited(c)
	if l == nil {
		return
	}
	folder, ok := queryID(c, "folder")
	if !ok {
		return
	}
	if folder == nil {
		folder = &l.ItemID
	}
	if !l.MayDownload {
		refuse(c, http.StatusForbidden, "LINK_VIEW_ONLY", "this link is for viewing only")
		return
	}
	it, err := h.DB.LinkItem(c, l, *folder)
	if err == nil && it.Kind != db.Folder {
		err = db.ErrNotFound
	}
	var below []db.BelowItem
	if err == nil {
		below, err = h.DB.LinkBelow(c, l, *folder, maxArchived)
	}
	if err != nil {
		h.fail(c, "packing a shared folder", err)
		return
	}
	if !h.used(c, l, it, true) {
		return
	}
	h.sendArchive(c, it.Name, pack(it.Name, it.ID, it.Updated, below), nil, h.stillShared(c, l.ID, *folder))
}
