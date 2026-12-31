package api

import (
	"context"
	"encoding/csv"
	"encoding/json"
	"errors"
	"io"
	"log"
	"net/http"
	"runtime"
	"slices"
	"strconv"
	"strings"
	"sync"
	"time"

	"github.com/gin-gonic/gin"
	"github.com/google/uuid"

	"avikeep/internal/audit"
	"avikeep/internal/backup"
	"avikeep/internal/db"
	"avikeep/internal/email"
	"avikeep/internal/middleware"
	"avikeep/internal/secalert"
	"avikeep/internal/storage"
	"avikeep/internal/useragent"
)

// ─── Administration: overview, audit log, system ────────────────────────────

// overview — GET /api/admin/overview.
func (h *Handler) overview(c *gin.Context) {
	o, err := h.DB.GetOverview(c)
	if err != nil {
		h.fail(c, "loading the overview", err)
		return
	}
	trends, err := h.DB.GetTrends(c, 30)
	if err != nil {
		h.fail(c, "loading the overview", err)
		return
	}
	backups, err := h.DB.GetBackupState(c)
	if err != nil {
		h.fail(c, "loading the overview", err)
		return
	}
	backups.Late = backups.On && backups.LastGoodAt != nil && backup.Late(time.Now(), *backups.LastGoodAt)
	c.JSON(http.StatusOK, gin.H{"now": o, "trends": trends, "storage": h.storageInfo(), "backups": backups, "live": h.hub.Connections()})
}

// securityOverview — GET /api/admin/security: the last 24 hours.
func (h *Handler) securityOverview(c *gin.Context) {
	o, err := h.DB.GetSecurityOverview(c)
	if err != nil {
		h.fail(c, "loading the security overview", err)
		return
	}
	watched, err := h.Guard.Snapshot(c)
	if err != nil {
		h.fail(c, "loading the security overview", err)
		return
	}
	c.JSON(http.StatusOK, gin.H{"day": o, "watched": list(watched)})
}

// ── Audit log ───────────────────────────────────────────────────────────────

// recordJSON is an entry as people read it. Exports have all of it, with what is
// needed to check it (docs/audit-log.md).
type recordJSON struct {
	Seq         int64            `json:"seq"`
	At          time.Time        `json:"at"`
	ActorID     string           `json:"actor_id"`
	ActorEmail  string           `json:"actor_email"`
	ActorRole   string           `json:"actor_role"`
	Action      string           `json:"action"`
	Result      string           `json:"result"`
	TargetType  string           `json:"target_type"`
	TargetID    string           `json:"target_id"`
	TargetLabel string           `json:"target_label"`
	SpaceID     string           `json:"space_id"`
	VisitID     string           `json:"visit_id"`
	IP          string           `json:"ip"`
	Location    string           `json:"location"`
	Device      useragent.Parsed `json:"device"`
	Details     rawJSON          `json:"details"`
}

func recordInfo(e *audit.Entry) recordJSON {
	return recordJSON{e.Seq, e.At, e.ActorID, e.ActorEmail, e.ActorRole, e.Action, e.Result, e.TargetType, e.TargetID, e.TargetLabel,
		e.SpaceID, e.VisitID, e.IP, e.Location, useragent.Parse(e.UserAgent), rawJSON(e.Details)}
}

// auditFilter reads what to show, or answers.
func auditFilter(c *gin.Context) (f db.AuditFilter, ok bool) {
	for name, into := range map[string]*uuid.UUID{"actor": &f.ActorID, "about": &f.AboutUser, "space": &f.SpaceID, "visit": &f.VisitID} {
		id, ok := queryID(c, name)
		if !ok {
			return f, false
		}
		if id != nil {
			*into = *id
		}
	}
	for name, into := range map[string]*time.Time{"from": &f.From, "to": &f.To} {
		at, ok := queryDate(c, name)
		if !ok {
			return f, false
		}
		if at != nil {
			*into = *at
		}
	}
	f.TargetID, f.Result, f.Search = c.Query("target"), c.Query("result"), strings.TrimSpace(c.Query("q"))
	f.Actions = slices.DeleteFunc(strings.Split(c.Query("actions"), ","), func(a string) bool { return a == "" })
	if raw := c.Query("before"); raw != "" {
		n, err := strconv.ParseInt(raw, 10, 64)
		if err != nil || n < 1 {
			invalid(c, "before is not a number")
			return f, false
		}
		f.Before = n
	}
	if len(f.Search) > 200 || len(f.Actions) > 100 || len(f.TargetID) > 100 {
		invalid(c, "the filter is too long")
		return f, false
	}
	return f, true
}

// auditLog — GET /api/admin/audit, the latest first. The next page begins
// before the last number of this one.
func (h *Handler) auditLog(c *gin.Context) {
	f, ok := auditFilter(c)
	if !ok {
		return
	}
	h.answerAudit(c, f)
}

func (h *Handler) answerAudit(c *gin.Context, f db.AuditFilter) {
	limit, _ := page(c, 50, 200)
	all, err := h.DB.ListAudit(c, f, limit+1)
	if err != nil {
		h.fail(c, "reading the audit log", err)
		return
	}
	more := len(all) > limit
	all = all[:min(len(all), limit)]
	out := make([]recordJSON, len(all))
	for i := range all {
		out[i] = recordInfo(&all[i])
	}
	c.JSON(http.StatusOK, gin.H{"entries": out, "more": more})
}

func (h *Handler) auditActions(c *gin.Context) {
	all, err := h.DB.AuditActions(c)
	if err != nil {
		h.fail(c, "listing the kinds of entries", err)
		return
	}
	c.JSON(http.StatusOK, gin.H{"actions": list(all)})
}

// exportAudit — GET /api/admin/audit/export?format=jsonl|csv. JSON Lines come
// with everything that is needed to check them without this server; its last line
// holds the keys and the signed ends of the log. CSV is for reading.
func (h *Handler) exportAudit(c *gin.Context) {
	f, ok := auditFilter(c)
	if !ok {
		return
	}
	format := c.Query("format")
	if format != "csv" && format != "jsonl" {
		invalid(c, "format must be csv or jsonl")
		return
	}
	// First, so that the export contains it.
	if err := h.DB.Record(c, h.access.Actor(c), db.Event{Action: "audit.exported", Details: map[string]any{"format": format, "query": exportedQuery(c)}}); err != nil {
		h.fail(c, "exporting the audit log", err)
		return
	}
	kind := "application/x-ndjson"
	if format == "csv" {
		kind = "text/csv; charset=utf-8"
	}
	h.stream(c, kind, "audit-"+time.Now().UTC().Format("2006-01-02")+"."+format, func(t *transfer) error {
		if format == "csv" {
			return h.auditCSV(t, c.Writer, f)
		}
		enc := json.NewEncoder(c.Writer)
		if err := h.DB.ExportAudit(t.ctx, f, func(e audit.Entry) error {
			if err := t.goOn(); err != nil {
				return err
			}
			return enc.Encode(e)
		}); err != nil {
			return err
		}
		proof, err := h.DB.GetAuditProof(t.ctx)
		if err != nil {
			return err
		}
		return enc.Encode(gin.H{"proof": proof})
	})
}

// exportedQuery is the filter as it is recorded.
func exportedQuery(c *gin.Context) map[string]string {
	out := map[string]string{}
	for _, name := range []string{"actor", "about", "space", "visit", "from", "to", "target", "result", "q", "actions", "before"} {
		if v := c.Query(name); v != "" {
			out[name] = v
		}
	}
	return out
}

func (h *Handler) auditCSV(t *transfer, to io.Writer, f db.AuditFilter) error {
	w := csv.NewWriter(to)
	_ = w.Write([]string{"seq", "at", "actor", "role", "action", "result", "target_type", "target", "target_id", "space_id", "visit_id", "ip", "location", "browser", "details"})
	err := h.DB.ExportAudit(t.ctx, f, func(e audit.Entry) error {
		if err := t.goOn(); err != nil {
			return err
		}
		return w.Write([]string{strconv.FormatInt(e.Seq, 10), e.At.UTC().Format(time.RFC3339), cell(e.ActorEmail), e.ActorRole, e.Action, e.Result, e.TargetType,
			cell(e.TargetLabel), cell(e.TargetID), e.SpaceID, e.VisitID, e.IP, cell(e.Location), cell(e.UserAgent), e.Details})
	})
	w.Flush()
	if err == nil {
		err = w.Error()
	}
	return err
}

// stream sends an answer that is made while it is sent.
func (h *Handler) stream(c *gin.Context, kind, name string, write func(*transfer) error) {
	contentHeaders(c, kind, name, true)
	c.Writer.Header().Set("Cache-Control", "no-store")
	t := newTransfer(c, nil, h.stillMine(c))
	c.Status(http.StatusOK)
	c.Writer.WriteHeaderNow()
	if err := write(t); err != nil {
		t.err = err
	}
	h.ended(t, name, uuid.Nil)
}

// auditChecks remembers the last check of the audit log. It reads every entry,
// which takes a while on an old server, so it does not run inside a request.
type auditChecks struct {
	sync.Mutex
	running bool
	last    *auditCheck
}

type auditCheck struct {
	At     time.Time     `json:"at"`
	Took   float64       `json:"seconds"`
	Report *audit.Report `json:"report"` // null: the check itself failed
}

// CheckAuditLog checks the whole audit log, once at a time, and raises an alert
// when it is not intact. The server does it every day, an administrator when they
// like.
func (h *Handler) CheckAuditLog(ctx context.Context) {
	h.checks.Lock()
	if h.checks.running {
		h.checks.Unlock()
		return
	}
	h.checks.running = true
	h.checks.Unlock()

	start := time.Now()
	report, err := h.DB.VerifyAudit(ctx)
	result := &auditCheck{At: start.UTC()}
	if err != nil {
		log.Printf("[audit] could not check the log: %v", err)
	} else {
		result.Report = &report
		if !report.OK {
			log.Printf("[audit] THE AUDIT LOG IS NOT INTACT: %s (entry %d)", report.Reason, report.At)
			h.Raise(ctx, db.AlertEvent{Severity: "critical", Category: secalert.AuditBroken, Metadata: map[string]any{"reason": report.Reason, "entry": report.At}})
		}
	}
	result.Took = time.Since(start).Seconds()
	h.checks.Lock()
	h.checks.running, h.checks.last = false, result
	h.checks.Unlock()
}

// startAuditCheck — POST /api/admin/audit/check.
func (h *Handler) startAuditCheck(c *gin.Context) {
	if err := h.DB.Record(c, h.access.Actor(c), db.Event{Action: "audit.checked"}); err != nil {
		h.fail(c, "starting a check of the audit log", err)
		return
	}
	go h.CheckAuditLog(context.WithoutCancel(c.Request.Context()))
	c.Status(http.StatusAccepted)
}

// lastAuditCheck — GET /api/admin/audit/check.
func (h *Handler) lastAuditCheck(c *gin.Context) {
	h.checks.Lock()
	defer h.checks.Unlock()
	c.JSON(http.StatusOK, gin.H{"running": h.checks.running, "last": h.checks.last})
}

// activityShown are the entries that say what happened with files.
var activityShown = []string{"file.", "folder.", "item.", "items.", "trash.", "access.", "link.", "visit.", "space."}

// spaceActivity — GET /api/spaces/:id/activity?item=&visit=: what happened in a
// space, for those who manage it: the person whose files they are, the managers
// of a team folder. This is where somebody sees what an administrator did
// during a visit. Without addresses and devices: they are for administrators.
func (h *Handler) spaceActivity(c *gin.Context) {
	id, ok := pathID(c, "id")
	if !ok {
		return
	}
	item, ok := queryID(c, "item")
	if !ok {
		return
	}
	visit, ok := queryID(c, "visit")
	if !ok {
		return
	}
	f, ok := auditFilter(c)
	if !ok {
		return
	}
	s, err := h.DB.GetSpace(c, h.access.Actor(c), id)
	if err == nil && s.Role() < db.RoleManage {
		err = db.ErrReadOnly
	}
	if err != nil {
		h.fail(c, "loading a space", err)
		return
	}
	f = db.AuditFilter{SpaceID: id, Actions: activityShown, Before: f.Before}
	if item != nil {
		f.TargetID = item.String()
	}
	if visit != nil {
		f.VisitID = *visit
	}
	limit, _ := page(c, 50, 200)
	all, err := h.DB.ListAudit(c, f, limit+1)
	if err != nil {
		h.fail(c, "reading what happened in a space", err)
		return
	}
	type entry struct {
		Seq      int64     `json:"seq"`
		At       time.Time `json:"at"`
		Who      string    `json:"who"` // empty: a visitor of a public link, or the server
		Action   string    `json:"action"`
		Result   string    `json:"result"`
		ItemID   string    `json:"item_id"`
		ItemName string    `json:"item_name"`
		Visit    bool      `json:"visit"` // by an administrator on a visit
		Details  rawJSON   `json:"details"`
	}
	more := len(all) > limit
	all = all[:min(len(all), limit)]
	out := make([]entry, len(all))
	for i, e := range all {
		out[i] = entry{e.Seq, e.At, e.ActorEmail, e.Action, e.Result, e.TargetID, e.TargetLabel, e.VisitID != "", rawJSON(e.Details)}
	}
	c.JSON(http.StatusOK, gin.H{"entries": out, "more": more})
}

// ── System ──────────────────────────────────────────────────────────────────

func (h *Handler) storageInfo() gin.H {
	store := h.Blobs.Objects()
	info := gin.H{"name": store.Name(), "disk": nil}
	if s, ok := store.(storage.Spacer); ok {
		if room, err := s.Space(); err == nil {
			info["disk"] = room
		}
	}
	return info
}

// system — GET /api/admin/system: how the server is doing.
func (h *Handler) system(c *gin.Context) {
	waiting, _, err := h.DB.BlobDeletionsWaiting(c)
	if err != nil {
		h.fail(c, "loading the state of the server", err)
		return
	}
	size, err := h.DB.DatabaseSize(c)
	if err != nil {
		h.fail(c, "loading the state of the server", err)
		return
	}
	places := h.storageInfo()
	places["waiting_for_deletion"] = waiting
	c.JSON(http.StatusOK, gin.H{
		"version": h.Version, "go": runtime.Version(), "started_at": h.Started,
		"load": h.Load.Latest(), "history": h.Load.History(), "requests": h.Requests.Stats(300), "live": h.hub.Connections(),
		"storage": places, "database": gin.H{"size_bytes": size},
		"mail":     gin.H{"delivers": h.Mail.Delivers(), "how": h.Mail.How()},
		"passkeys": h.Passkeys != nil, "captcha": h.Config.TurnstileWidget(), "office": h.Config.OnlyOffice.Enabled(),
		"components": h.Status.Snapshot(c),
	})
}

// testMail — POST /api/admin/system/test-mail: a message to oneself, now, so
// that a mistake in the mail settings shows itself here and not when it matters.
func (h *Handler) testMail(c *gin.Context) {
	s := middleware.Signed(c)
	if !h.Mail.Delivers() {
		refuse(c, http.StatusConflict, "MAIL_NOT_SET_UP", "this server has no mail settings yet")
		return
	}
	ctx, cancel := context.WithTimeout(c.Request.Context(), 30*time.Second)
	defer cancel()
	err := h.Mail.Send(ctx, email.Test(s.Email, s.FullName))
	if errors.Is(err, context.DeadlineExceeded) {
		err = errors.New("the mail server did not answer within 30 seconds")
	}
	if err != nil {
		refuseWith(c, http.StatusBadGateway, "MAIL_FAILED", "the message could not be sent", gin.H{"reason": err.Error()})
		return
	}
	done(c)
}

// aiUsage — GET /api/admin/ai: what the AI services were used for in 30 days, in
// numbers. What people asked is not there: the server cannot read it.
func (h *Handler) aiUsage(c *gin.Context) {
	models, err := h.DB.AIModelUsageSince(c, time.Now().AddDate(0, 0, -30))
	if err != nil {
		h.fail(c, "loading the use of AI", err)
		return
	}
	c.JSON(http.StatusOK, gin.H{"days": 30, "models": list(models)})
}
