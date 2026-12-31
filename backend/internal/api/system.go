package api

import (
	"context"
	"math"
	"net/http"
	"strings"
	"sync"
	"time"

	"github.com/gin-gonic/gin"
	"github.com/google/uuid"

	"avikeep/internal/db"
	"avikeep/internal/live"
	"avikeep/internal/middleware"
	"avikeep/internal/servicestatus"
)

// ─── The server itself ──────────────────────────────────────────────────────

// health — GET /api/health, for the container's health check. It says that the
// process answers; whether everything behind it works is on the status page.
func health(c *gin.Context) { c.JSON(http.StatusOK, gin.H{"status": "ok"}) }

// welcome — GET /api/system/status, public: what the sign-in page needs before
// anybody has signed in.
func (h *Handler) welcome(c *gin.Context) {
	rules, err := h.DB.GetCompany(c)
	if err != nil {
		h.signInUnavailable(c, err)
		return
	}
	captcha := "" // none
	if h.Config.TurnstileWidget() {
		captcha = "turnstile"
	}
	c.JSON(http.StatusOK, gin.H{
		"company": rules.Name, "maintenance": rules.Maintenance, "maintenance_note": rules.MaintenanceNote,
		// A fresh server: the app sends visitors to /setup.
		"setup_required": h.Setup.IsOpen(),
		"captcha":        captcha,
		"passkeys":       h.Passkeys != nil,
	})
}

const statusDays = 90

// coreComponents are what nearly every page needs: one of them being down is a
// major outage. The office server only opens documents.
var coreComponents = map[string]bool{"database": true, "storage": true}

// serviceStatus — GET /api/status: a live check of what this server depends on
// (shared by all visitors for a few seconds) and 90 days of history.
func (h *Handler) serviceStatus(c *gin.Context) {
	results := h.Status.Snapshot(c)
	now := time.Now().UTC()
	today := time.Date(now.Year(), now.Month(), now.Day(), 0, 0, 0, 0, time.UTC)
	days, first, err := h.DB.HealthHistory(c, today.AddDate(0, 0, 1-statusDays))
	if err != nil {
		h.fail(c, "loading the status history", err)
		return
	}
	history := servicestatus.History(h.Status.IDs(), days, first, now, statusDays, h.Status.Interval())

	type component struct {
		servicestatus.Result
		UptimePct *float64            `json:"uptime_pct"` // null until something was recorded
		History   []servicestatus.Day `json:"history"`
	}
	components, checked := make([]component, len(results)), time.Time{}
	for i, r := range results {
		components[i] = component{Result: r, History: history[r.ID]}
		if pct, ok := servicestatus.Uptime(history[r.ID]); ok {
			pct = math.Round(pct*1000) / 1000
			components[i].UptimePct = &pct
		}
		if r.CheckedAt.After(checked) {
			checked = r.CheckedAt
		}
	}
	maintenance := middleware.Signed(c).Company.Maintenance
	c.JSON(http.StatusOK, gin.H{
		"overall": servicestatus.Overall(results, maintenance, coreComponents), "maintenance": maintenance,
		"checked_at": checked, "interval_sec": int(h.Status.Interval().Seconds()),
		"history_days": statusDays, "monitoring_since": first, "components": components,
	})
}

// ─── Live updates ───────────────────────────────────────────────────────────

// liveSocket — GET /api/ws. The session was checked like for every request; the
// hub checks it again whenever access changes and once a minute.
func (h *Handler) liveSocket(c *gin.Context) {
	s := middleware.Signed(c)
	h.hub.Serve(c.Writer, c.Request, live.Conn{User: s.UserID, Session: s.SessionID, IP: c.ClientIP()})
}

// stillWelcome is the hub's check: the rules for requests, for many connections
// at once.
func (h *Handler) stillWelcome(ctx context.Context, conns []live.Conn) ([]bool, error) {
	ids := make([]uuid.UUID, len(conns))
	for i, conn := range conns {
		ids[i] = conn.Session
	}
	signed, err := h.DB.SignedSessions(ctx, ids)
	if err != nil {
		return nil, err
	}
	now, out := time.Now(), make([]bool, len(conns))
	for i, conn := range conns {
		s := signed[conn.Session]
		out[i] = s != nil && s.UserID == conn.User && middleware.Refuse(s, conn.IP, now, middleware.Ready) == nil
	}
	return out, nil
}

// WatchAccess keeps live connections and open Office editors in step with the
// database until ctx ends: whoever loses access loses them within a moment.
func (h *Handler) WatchAccess(ctx context.Context) {
	var all sync.WaitGroup
	all.Go(func() {
		h.DB.ListenAccessChanges(ctx, func(what string) {
			h.hub.Changed(what)
			h.office.look()
		})
	})
	all.Go(func() { h.guardOffice(ctx) })
	h.hub.Run(ctx)
	all.Wait()
}

// ─── How dates and times are shown ──────────────────────────────────────────

func (h *Handler) getPreferences(c *gin.Context) {
	p, err := h.DB.GetUserPreferences(c, middleware.UserID(c))
	if err != nil {
		h.fail(c, "loading preferences", err)
		return
	}
	c.JSON(http.StatusOK, p)
}

// setPreferences — PUT /api/auth/preferences: all five at once. They only change
// how things are shown to this person; what is checked keeps the data clean.
func (h *Handler) setPreferences(c *gin.Context) {
	var p db.UserPreferences
	if !read(c, &p) {
		return
	}
	for _, v := range []*string{&p.Timezone, &p.LocaleRegion, &p.TimeFormat, &p.DateFormat, &p.WeekStart} {
		if *v = strings.TrimSpace(*v); *v == "" {
			*v = "auto"
		}
	}
	oneOf := func(v string, allowed ...string) bool {
		for _, a := range append(allowed, "auto") {
			if v == a {
				return true
			}
		}
		return false
	}
	switch {
	case !validTimezone(p.Timezone):
		invalid(c, "unknown time zone")
	case !validRegion(p.LocaleRegion):
		invalid(c, "unknown region")
	case !oneOf(p.TimeFormat, "12h", "24h"), !oneOf(p.DateFormat, "dmy", "mdy", "ymd"), !oneOf(p.WeekStart, "sat", "sun", "mon"):
		invalid(c, "unknown format")
	default:
		if err := h.DB.SetUserPreferences(c, middleware.UserID(c), p); err != nil {
			h.fail(c, "storing preferences", err)
			return
		}
		c.JSON(http.StatusOK, p)
	}
}

// validTimezone accepts "auto" or a zone the server knows.
func validTimezone(tz string) bool {
	if tz == "auto" {
		return true
	}
	if len(tz) > 64 || strings.ContainsAny(tz, " \t\r\n") {
		return false
	}
	_, err := time.LoadLocation(tz)
	return err == nil
}

// validRegion accepts "auto" or a language tag like en, en-GB or es-419.
func validRegion(tag string) bool {
	if tag == "auto" {
		return true
	}
	if len(tag) > 12 {
		return false
	}
	for i, part := range strings.Split(tag, "-") {
		if len(part) < 2 || len(part) > 8 {
			return false
		}
		for _, r := range part {
			letter := r >= 'a' && r <= 'z' || r >= 'A' && r <= 'Z'
			if !letter && !(i > 0 && r >= '0' && r <= '9') {
				return false
			}
		}
	}
	return true
}
