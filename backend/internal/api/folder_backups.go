package api

import (
	"crypto/sha256"
	"encoding/hex"
	"errors"
	"io"
	"net/http"
	"time"

	"github.com/gin-gonic/gin"
	"github.com/google/uuid"

	"avikeep/internal/blob"
	"avikeep/internal/db"
	"avikeep/internal/middleware"
)

// Folder backups: somebody's browser reads folders of their device and keeps
// encrypted copies here. It does the reading, cutting and encrypting. The
// server keeps the packs, counts them to the person's space, and knows what
// needs no key: whose a pack is, which packs a snapshot needs, and until when a
// snapshot is locked.

const (
	backupPlansMost     = 20
	backupSnapshotsMost = 5000
	backupLockMost      = 365 // days
	// backupPackMost: a pack holds up to 16 MiB of encrypted pieces, each with
	// its nonce and tag.
	backupPackMost   = 16<<20 + 256<<10
	backupSealedMost = 256 << 10
	backupPacksMost  = 400_000 // of one snapshot, about 6 TiB
	backupIDsMost    = 5000
)

// BackupPacksKept is how long packs wait for a snapshot that uses them, so that
// an interrupted run can go on another day.
const BackupPacksKept = 7 * 24 * time.Hour

func (h *Handler) backupPlans(c *gin.Context) {
	plans, err := h.DB.ListBackupPlans(c, middleware.UserID(c))
	if err != nil {
		h.fail(c, "listing backup plans", err)
		return
	}
	var stored int64
	for _, p := range plans {
		stored += p.StoredBytes
	}
	c.JSON(http.StatusOK, gin.H{"plans": list(plans), "stored_bytes": stored})
}

const (
	needsSealedPlan = "a plan has to be encrypted in the browser"
	wrongLock       = "a lock lasts at most 365 days"
)

func (h *Handler) createBackupPlan(c *gin.Context) {
	var req struct {
		ID       uuid.UUID `json:"id"`
		Key      string    `json:"key_enc"`
		Config   string    `json:"config_enc"`
		LockDays int       `json:"lock_days"`
	}
	if !read(c, &req) {
		return
	}
	switch {
	case req.ID == uuid.Nil || !under(0, req.Key, backupSealedMost) || !under(0, req.Config, backupSealedMost):
		invalid(c, needsSealedPlan)
		return
	case req.LockDays < 0 || req.LockDays > backupLockMost:
		invalid(c, wrongLock)
		return
	}
	who := h.access.Actor(c)
	err := h.DB.CreateBackupPlan(c, who, req.ID, req.Key, req.Config, req.LockDays, backupPlansMost)
	if errors.Is(err, db.ErrTooMany) {
		refuseWith(c, http.StatusConflict, "PLAN_LIMIT", "there are too many backup plans", gin.H{"most": backupPlansMost})
		return
	}
	var plan *db.BackupPlan
	if err == nil {
		plan, err = h.DB.GetBackupPlan(c, who.ID, req.ID)
	}
	if err != nil {
		h.fail(c, "creating a backup plan", err)
		return
	}
	c.JSON(http.StatusCreated, gin.H{"plan": plan})
}

// changeBackupPlan — PATCH /api/backups/plans/:id. The settings come with the
// revision they were edited from, so two devices notice each other. The state is
// written only by the device the plan runs on.
func (h *Handler) changeBackupPlan(c *gin.Context) {
	id, ok := pathID(c, "id")
	if !ok {
		return
	}
	var req struct {
		Config   *string `json:"config_enc"`
		Revision int     `json:"revision"`
		State    *string `json:"state_enc"`
		LockDays *int    `json:"lock_days"`
	}
	if !read(c, &req) {
		return
	}
	switch {
	case req.Config != nil && !under(0, *req.Config, backupSealedMost), req.State != nil && !under(0, *req.State, backupSealedMost):
		invalid(c, needsSealedPlan)
		return
	case req.LockDays != nil && (*req.LockDays < 0 || *req.LockDays > backupLockMost):
		invalid(c, wrongLock)
		return
	}
	revision, err := h.DB.UpdateBackupPlan(c, h.access.Actor(c), id, db.BackupPlanPatch{ConfigEnc: req.Config, Revision: req.Revision, StateEnc: req.State, LockDays: req.LockDays})
	if errors.Is(err, db.ErrRevisionConflict) {
		refuseWith(c, http.StatusConflict, "REVISION_CONFLICT", "the plan was changed on another device", gin.H{"server_revision": revision})
		return
	}
	if err != nil {
		h.fail(c, "changing a backup plan", err)
		return
	}
	c.JSON(http.StatusOK, gin.H{"revision": revision})
}

func (h *Handler) deleteBackupPlan(c *gin.Context) {
	id, ok := pathID(c, "id")
	if !ok {
		return
	}
	freed, until, err := h.DB.DeleteBackupPlan(c, h.access.Actor(c), id)
	if errors.Is(err, db.ErrBackupLocked) {
		refuseWith(c, http.StatusConflict, "BACKUP_LOCKED", "a snapshot of this plan is locked", gin.H{"locked_until": until})
		return
	}
	if err != nil {
		h.fail(c, "deleting a backup plan", err)
		return
	}
	c.JSON(http.StatusOK, gin.H{"freed_bytes": freed})
}

// ownPlan reads the plan's id from the address and makes sure it is the
// person's, or answers.
func (h *Handler) ownPlan(c *gin.Context) (uuid.UUID, bool) {
	id, ok := pathID(c, "id")
	if !ok {
		return uuid.Nil, false
	}
	if _, err := h.DB.GetBackupPlan(c, middleware.UserID(c), id); err != nil {
		h.fail(c, "loading a backup plan", err)
		return uuid.Nil, false
	}
	return id, true
}

// ── Packs ───────────────────────────────────────────────────────────────────

func (h *Handler) backupPacks(c *gin.Context) {
	plan, ok := h.ownPlan(c)
	if !ok {
		return
	}
	packs, err := h.DB.ListBackupPacks(c, middleware.UserID(c), plan)
	if err != nil {
		h.fail(c, "listing the packs of a backup", err)
		return
	}
	c.JSON(http.StatusOK, gin.H{"packs": list(packs)})
}

// storePack — PUT /api/backups/plans/:id/packs/:pack?kind=data|manifest, the
// body is the pack.
//
// The browser chooses the id, so that sending a pack again after a lost answer
// stores and counts it once. Another pack under the same id is refused.
func (h *Handler) storePack(c *gin.Context) {
	pack, ok := pathID(c, "pack")
	if !ok {
		return
	}
	plan, ok := h.ownPlan(c)
	if !ok {
		return
	}
	p := db.BackupPack{ID: pack, Kind: c.DefaultQuery("kind", "data"), SizeBytes: c.Request.ContentLength}
	if p.Kind != "data" && p.Kind != "manifest" || p.SizeBytes <= 0 {
		invalid(c, "a pack has a kind and a size")
		return
	}
	user, sum := middleware.UserID(c), sha256.New()
	in, status := io.TeeReader(c.Request.Body, sum), http.StatusOK
	_, _, err := h.DB.GetBackupPack(c, user, plan, pack)
	switch {
	case err == nil:
		_, err = io.Copy(io.Discard, in)
	case errors.Is(err, db.ErrNotFound):
		if !h.roomOnDisk(c, p.SizeBytes) {
			return
		}
		_, err = h.store(c.Request.Context(), in, p.SizeBytes, func(b blob.Info) error {
			p.SHA256 = hex.EncodeToString(sum.Sum(nil))
			return h.DB.InsertBackupPack(c, user, plan, p, b)
		})
		if err == nil {
			status = http.StatusCreated
		}
	}
	if err != nil && !errors.Is(err, db.ErrBackupPackExists) { // sent twice at once
		if !contentProblem(c, err) {
			h.fail(c, "storing a pack", err)
		}
		return
	}
	there, _, err := h.DB.GetBackupPack(c, user, plan, pack)
	if err != nil && !errors.Is(err, db.ErrNotFound) {
		h.fail(c, "storing a pack", err)
		return
	}
	if err != nil || there.Kind != p.Kind || there.SizeBytes != p.SizeBytes || there.SHA256 != hex.EncodeToString(sum.Sum(nil)) {
		refuse(c, http.StatusConflict, "PACK_CONFLICT", "there is another pack with this id")
		return
	}
	c.JSON(status, gin.H{"pack": there, "existing": status == http.StatusOK})
}

// packContent — GET /api/backups/plans/:id/packs/:pack. The browser compares
// what arrives with the checksum in X-Pack-Sha256, and decrypting it proves it
// again.
func (h *Handler) packContent(c *gin.Context) {
	plan, ok := pathID(c, "id")
	if !ok {
		return
	}
	pack, ok := pathID(c, "pack")
	if !ok {
		return
	}
	p, content, err := h.DB.GetBackupPack(c, middleware.UserID(c), plan, pack)
	if err != nil {
		h.fail(c, "loading a pack", err)
		return
	}
	c.Header("X-Pack-Sha256", p.SHA256)
	h.deliver(c, delivery{what: "backup pack " + pack.String(), name: pack.String() + ".pack", mime: "application/octet-stream", modified: p.CreatedAt,
		content: content, save: true, pace: h.pace(c), still: h.stillMine(c)})
}

// ids reads {"ids": […]}, at most so many, or answers.
func ids(c *gin.Context, most int) ([]uuid.UUID, bool) {
	var req struct {
		IDs []uuid.UUID `json:"ids"`
	}
	if !read(c, &req) {
		return nil, false
	}
	if len(req.IDs) == 0 || len(req.IDs) > most {
		invalid(c, "that is none or too many")
		return nil, false
	}
	return req.IDs, true
}

// discardPacks removes what a cancelled run had stored. What a snapshot uses
// stays.
func (h *Handler) discardPacks(c *gin.Context) {
	plan, ok := pathID(c, "id")
	if !ok {
		return
	}
	packs, ok := ids(c, backupPacksMost)
	if !ok {
		return
	}
	n, freed, err := h.DB.DiscardBackupPacks(c, middleware.UserID(c), plan, packs)
	if err != nil {
		h.fail(c, "discarding packs", err)
		return
	}
	c.JSON(http.StatusOK, gin.H{"discarded": n, "freed_bytes": freed})
}

// ── Snapshots ───────────────────────────────────────────────────────────────

func (h *Handler) backupSnapshots(c *gin.Context) {
	plan, ok := h.ownPlan(c)
	if !ok {
		return
	}
	snapshots, err := h.DB.ListBackupSnapshots(c, middleware.UserID(c), plan, backupSnapshotsMost)
	if err != nil {
		h.fail(c, "listing the snapshots of a backup", err)
		return
	}
	c.JSON(http.StatusOK, gin.H{"snapshots": list(snapshots)})
}

// commitSnapshot ends a run: from now on it can be restored, and its lock
// counts.
func (h *Handler) commitSnapshot(c *gin.Context) {
	plan, ok := pathID(c, "id")
	if !ok {
		return
	}
	var req struct {
		ID       uuid.UUID   `json:"id"`
		Manifest uuid.UUID   `json:"manifest_pack_id"`
		Packs    []uuid.UUID `json:"pack_ids"`
		Summary  string      `json:"summary_enc"`
	}
	if !read(c, &req) {
		return
	}
	if req.ID == uuid.Nil || req.Manifest == uuid.Nil || len(req.Packs) > backupPacksMost || !under(0, req.Summary, backupSealedMost) {
		invalid(c, "a snapshot needs an id, its packs and an encrypted summary")
		return
	}
	snapshot, missing, err := h.DB.CommitBackupSnapshot(c, middleware.UserID(c), plan, db.NewBackupSnapshot{ID: req.ID, Manifest: req.Manifest, Packs: req.Packs, SummaryEnc: req.Summary}, backupSnapshotsMost)
	switch {
	case errors.Is(err, db.ErrBackupPacksMissing):
		refuseWith(c, http.StatusConflict, "PACKS_MISSING", "some packs are not here", gin.H{"missing": missing})
	case errors.Is(err, db.ErrTooMany):
		refuseWith(c, http.StatusConflict, "SNAPSHOT_LIMIT", "this plan has too many snapshots", gin.H{"most": backupSnapshotsMost})
	case err != nil:
		h.fail(c, "saving a snapshot", err)
	default:
		c.JSON(http.StatusCreated, gin.H{"snapshot": snapshot})
	}
}

// changeSnapshot keeps a snapshot for good, or locks it for longer. No lock ever
// becomes shorter.
func (h *Handler) changeSnapshot(c *gin.Context) {
	plan, ok := pathID(c, "id")
	if !ok {
		return
	}
	id, ok := pathID(c, "snapshot")
	if !ok {
		return
	}
	var req struct {
		Pinned   *bool `json:"pinned"`
		LockDays *int  `json:"lock_days"`
	}
	if !read(c, &req) {
		return
	}
	if req.LockDays != nil && (*req.LockDays < 1 || *req.LockDays > backupLockMost) {
		invalid(c, wrongLock)
		return
	}
	snapshot, err := h.DB.UpdateBackupSnapshot(c, middleware.UserID(c), plan, id, req.Pinned, req.LockDays)
	if err != nil {
		h.fail(c, "changing a snapshot", err)
		return
	}
	c.JSON(http.StatusOK, gin.H{"snapshot": snapshot})
}

// deleteSnapshots — POST /api/backups/plans/:id/snapshots/delete. Locked ones
// stay, and the answer names them.
func (h *Handler) deleteSnapshots(c *gin.Context) {
	plan, ok := pathID(c, "id")
	if !ok {
		return
	}
	which, ok := ids(c, backupIDsMost)
	if !ok {
		return
	}
	out, err := h.DB.DeleteBackupSnapshots(c, h.access.Actor(c), plan, which)
	if err != nil {
		h.fail(c, "deleting snapshots", err)
		return
	}
	c.JSON(http.StatusOK, gin.H{"deleted": list(out.Deleted), "locked": list(out.Locked), "freed_bytes": out.FreedBytes})
}
