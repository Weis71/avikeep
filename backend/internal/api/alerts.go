package api

import (
	"net/http"

	"github.com/gin-gonic/gin"
	"github.com/google/uuid"

	"avikeep/internal/db"
	"avikeep/internal/secalert"
)

// ─── Alerts ─────────────────────────────────────────────────────────────────
//
// What an administrator should look at: raised by package secalert, which
// watches the audit log, and where something is noticed right away.

// serverTrouble is what owners also get a mail about, in case nobody is looking
// at the app.
var serverTrouble = map[string]struct{ subject, text string }{
	secalert.StorageDamaged: {"A stored file was damaged", "The content of a stored file is missing or does not match its checksum. What a backup has is brought back without further action. Look at Administration → Alerts to see which files it is about and whether they are back."},
	secalert.DiskSpace:      {"A disk is nearly full", "A disk this server uses is nearly full. When it is, nothing more can be uploaded or backed up, and in the end the server stops. Look at Administration → Alerts to see which one it is, and free space or add some."},
	secalert.BackupFailed:   {"There is no fresh backup", "The scheduled backups of this server do not succeed. Look at Administration → Backups for the reason."},
	secalert.BackupDamaged:  {"Files in the backups were damaged", "Files in the backups of this server were no longer what had been written there. They have been copied again, so the backups are complete. A disk that does this is usually about to fail: have a look at it soon."},
	secalert.ComponentDown:  {"A part of the server does not answer", "The server cannot reach one of the services it needs. Look at Administration → System."},
	secalert.AuditBroken:    {"The audit log is not intact", "The check of the audit log found entries that were changed or removed outside the app. Look at Administration → Audit log before anything else is done on this server."},
}

func confirmGuessing(ip string, user uuid.UUID, failures int) db.AlertEvent {
	return db.AlertEvent{Severity: "high", Category: secalert.ConfirmGuessing, IP: ip, UserID: user, Metadata: map[string]any{"failures": failures}}
}

// listAlerts — GET /api/admin/alerts?severity=&category=&open=.
func (h *Handler) listAlerts(c *gin.Context) {
	limit, offset := page(c, 50, 200)
	f := db.AlertFilter{Severity: c.Query("severity"), Category: c.Query("category"), Open: c.Query("open") == "true"}
	all, total, err := h.DB.ListAlerts(c, f, limit, offset)
	if err != nil {
		h.fail(c, "listing alerts", err)
		return
	}
	c.JSON(http.StatusOK, gin.H{"alerts": list(all), "total": total})
}

// resolveAlert — POST /api/admin/alerts/:id/resolve.
func (h *Handler) resolveAlert(c *gin.Context) {
	id, ok := pathID(c, "id")
	if !ok {
		return
	}
	if err := h.DB.ResolveAlert(c, h.access.Actor(c), id); err != nil {
		h.fail(c, "resolving an alert", err)
		return
	}
	done(c)
}
