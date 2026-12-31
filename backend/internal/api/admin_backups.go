package api

import (
	"errors"
	"log"
	"net/http"
	"time"

	"github.com/gin-gonic/gin"
	"github.com/google/uuid"

	"avikeep/internal/backup"
	"avikeep/internal/company"
	"avikeep/internal/db"
	"avikeep/internal/email"
	"avikeep/internal/middleware"
)

// ── Backups of the server ───────────────────────────────────────────────────
//
// Only owners see them. The key of the backups, together with the place where
// they are, opens everything in Standard Storage without a visit and without an
// entry in the audit log. That is why every look at it is an entry of its own,
// and the other owners are told.

type backupJSON struct {
	ID            uuid.UUID  `json:"id"`
	Name          string     `json:"name"`
	StartedBy     string     `json:"started_by"` // schedule, administrator, command
	State         string     `json:"state"`      // running, done, failed
	StartedAt     time.Time  `json:"started_at"`
	FinishedAt    *time.Time `json:"finished_at"`
	DatabaseBytes int64      `json:"database_bytes"`
	Files         int64      `json:"files"`
	FileBytes     int64      `json:"file_bytes"`
	NewFiles      int64      `json:"new_files"` // copied by this run
	NewBytes      int64      `json:"new_bytes"`
	Damaged       int64      `json:"damaged"` // files the storage could not give
	Reason        string     `json:"reason"`  // why it failed, one word
	Error         string     `json:"error"`   // the same for somebody who knows servers
	RemovedAt     *time.Time `json:"removed_at"`
}

// backupKeyJSON describes a key. The key itself is only in the answers that are
// made to show it.
type backupKeyJSON struct {
	Mark    string     `json:"mark"`
	MadeAt  time.Time  `json:"made_at"`
	Retired *time.Time `json:"retired_at"`
	SavedAt *time.Time `json:"saved_at"`
	SavedBy string     `json:"saved_by"`
	Code    string     `json:"code,omitempty"`
}

func backupKeys(all []db.BackupKey, withCode bool) []backupKeyJSON {
	out := make([]backupKeyJSON, len(all))
	for i, k := range all {
		out[i] = backupKeyJSON{Mark: k.Mark, MadeAt: k.MadeAt, Retired: k.Retired, SavedAt: k.SavedAt, SavedBy: k.SavedBy}
		if withCode {
			out[i].Code = k.Code
		}
	}
	return out
}

// listBackups — GET /api/admin/backups.
func (h *Handler) listBackups(c *gin.Context) {
	runs, err := h.DB.ListServerBackups(c, 100)
	if err != nil {
		h.fail(c, "listing the backups", err)
		return
	}
	_, keys, err := h.Backups.Keys(c)
	if err != nil {
		h.fail(c, "loading the backup keys", err)
		return
	}
	out := make([]backupJSON, len(runs))
	for i, r := range runs {
		out[i] = backupJSON{r.ID, r.Snapshot, r.StartedBy, r.State, r.StartedAt, r.FinishedAt, r.DatabaseBytes,
			r.Blobs, r.BlobBytes, r.NewBlobs, r.NewBytes, r.Damaged, r.Reason, r.Error, r.RemovedAt}
	}
	c.JSON(http.StatusOK, gin.H{"place": h.Backups.Place(), "keys": backupKeys(keys, false), "runs": out})
}

// startBackup — POST /api/admin/backups: now, and not at the usual hour.
// new_place says that the earlier backups are not at this place on purpose.
func (h *Handler) startBackup(c *gin.Context) {
	var req struct {
		NewPlace bool `json:"new_place"`
	}
	if !read(c, &req) {
		return
	}
	switch err := h.Backups.Start(c, h.access.Actor(c), backup.ByAdministrator, req.NewPlace); {
	case errors.Is(err, db.ErrBackupRunning):
		refuse(c, http.StatusConflict, "BACKUP_RUNNING", "a backup is being made already")
	case err != nil:
		h.fail(c, "starting a backup", err)
	default:
		c.Status(http.StatusAccepted)
	}
}

// showBackupKey — POST /api/admin/backups/key/show. Earlier keys are there too:
// the backups made with them still need them.
func (h *Handler) showBackupKey(c *gin.Context) {
	_, keys, err := h.Backups.Keys(c)
	if err != nil {
		h.fail(c, "loading the backup keys", err)
		return
	}
	who := h.access.Actor(c)
	// First the entry: without it nobody sees the key.
	if err := h.DB.Record(c, who, db.Event{Action: "server.backup_key_shown", TargetType: "backup_key", TargetID: keys[0].Mark}); err != nil {
		h.fail(c, "recording who sees the backup key", err)
		return
	}
	h.tellOtherOwners(c, noticeBackupKey, "The backup key was shown",
		"looked at the key that opens the backups of this server. Whoever has it together with the backups can read all files in Standard Storage.")
	c.JSON(http.StatusOK, gin.H{"keys": backupKeys(keys, true)})
}

// newBackupKey — POST /api/admin/backups/key/new: for the backups from now on.
func (h *Handler) newBackupKey(c *gin.Context) {
	if _, err := h.Backups.ChangeKey(c, h.access.Actor(c)); err != nil {
		h.fail(c, "changing the backup key", err)
		return
	}
	_, keys, err := h.Backups.Keys(c)
	if err != nil {
		h.fail(c, "loading the backup keys", err)
		return
	}
	h.tellOtherOwners(c, noticeNewBackupKey, "There is a new backup key",
		"put a new backup key in use. The key you may have written down opens only the backups made until now.")
	c.JSON(http.StatusOK, gin.H{"keys": backupKeys(keys, true)})
}

// backupKeySaved — POST /api/admin/backups/key/saved: somebody keeps the key
// outside of this server.
func (h *Handler) backupKeySaved(c *gin.Context) {
	var req struct {
		Mark string `json:"mark"`
	}
	if !read(c, &req) {
		return
	}
	if err := h.DB.BackupKeySaved(c, h.access.Actor(c), req.Mark); err != nil {
		h.fail(c, "noting who has the backup key", err)
		return
	}
	done(c)
}

// tellOtherOwners is for what one owner does and every owner should know. what
// follows their name in the mail.
func (h *Handler) tellOtherOwners(c *gin.Context, kind, subject, what string) {
	me := middleware.Signed(c)
	staff, err := h.DB.Administrators(c)
	if err != nil {
		log.Printf("[notices] could not tell the other owners: %v", err)
		return
	}
	var ids []uuid.UUID
	for _, u := range staff {
		if u.Role != company.Owner || u.ID == me.UserID {
			continue
		}
		ids = append(ids, u.ID)
		h.Mail.Queue(email.ServerAlert(u.Email, u.FullName, subject, me.FullName+" ("+me.Email+") "+what))
	}
	h.notify(ids, kind, map[string]any{"by": me.FullName})
}
