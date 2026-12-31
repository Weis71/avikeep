package db

import (
	"context"
	"errors"
	"time"

	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"

	"avikeep/internal/blob"
)

// Backups of people's own folders. Everything readable about one is sealed in
// the browser; the server stores ciphertext, counts its size in the person's
// space, and enforces the two rules that need no plaintext:
//
//   - a pack that a snapshot uses cannot be deleted while that snapshot exists;
//   - a locked snapshot cannot be deleted, nor its plan, until the lock ends.
//
// Whatever adds a snapshot or removes data locks the plan's row first, so a
// snapshot being committed and the removal of unused packs never interleave:
// whichever starts second waits, and then sees the other's result.

var (
	// ErrBackupLocked: the operation would remove a locked snapshot.
	ErrBackupLocked = errors.New("the backup is locked")
	// ErrBackupPackExists: a pack with this id was uploaded already.
	ErrBackupPackExists = errors.New("the pack is there already")
	// ErrBackupPacksMissing: a snapshot names packs this plan does not have.
	ErrBackupPacksMissing = errors.New("the snapshot names packs that do not exist")
)

// BackupPlan is one backup plan with the figures the overview shows. The
// sealed fields are opaque here.
type BackupPlan struct {
	ID             uuid.UUID  `json:"id"`
	KeyEnc         string     `json:"key_enc"`
	ConfigEnc      string     `json:"config_enc"`
	StateEnc       *string    `json:"state_enc"`
	LockDays       int        `json:"lock_days"`
	Revision       int        `json:"revision"`
	LastSnapshotAt *time.Time `json:"last_snapshot_at"`
	CreatedAt      time.Time  `json:"created_at"`
	UpdatedAt      time.Time  `json:"updated_at"`
	SnapshotCount  int        `json:"snapshot_count"`
	LockedCount    int        `json:"locked_count"`
	LockedUntil    *time.Time `json:"locked_until"`
	StoredBytes    int64      `json:"stored_bytes"`
	PendingBytes   int64      `json:"pending_bytes"`
}

const selectBackupPlan = `
	SELECT p.id, p.key_enc, p.config_enc, p.state_enc, p.lock_days, p.revision, p.last_snapshot_at, p.created_at, p.updated_at,
	       (SELECT count(*) FROM backup_snapshots s WHERE s.plan_id = p.id),
	       (SELECT count(*) FROM backup_snapshots s WHERE s.plan_id = p.id AND s.locked_until > now()),
	       (SELECT max(s.locked_until) FROM backup_snapshots s WHERE s.plan_id = p.id AND s.locked_until > now()),
	       (SELECT COALESCE(sum(k.size_bytes), 0)::bigint FROM backup_packs k WHERE k.plan_id = p.id),
	       (SELECT COALESCE(sum(k.size_bytes), 0)::bigint FROM backup_packs k WHERE k.plan_id = p.id AND NOT k.committed)
	  FROM backup_plans p `

// ListBackupPlans returns a person's plans, the oldest first.
func (d *DB) ListBackupPlans(ctx context.Context, user uuid.UUID) ([]BackupPlan, error) {
	return many[BackupPlan](ctx, d.Pool, selectBackupPlan+`WHERE p.user_id = $1 ORDER BY p.created_at`, user)
}

// GetBackupPlan returns one plan of a person.
func (d *DB) GetBackupPlan(ctx context.Context, user, plan uuid.UUID) (*BackupPlan, error) {
	return single[BackupPlan](ctx, d.Pool, selectBackupPlan+`WHERE p.id = $1 AND p.user_id = $2`, plan, user)
}

func planEvent(action string, plan uuid.UUID, details map[string]any) Event {
	return Event{Action: action, TargetType: "backup_plan", TargetID: plan.String(), Details: details}
}

// CreateBackupPlan adds a plan under the id its browser chose. ErrIDTaken: the
// person has it already. An id of somebody else is only "not found".
// ErrTooMany: the person has most plans.
func (d *DB) CreateBackupPlan(ctx context.Context, who Actor, id uuid.UUID, keyEnc, configEnc string, lockDays, most int) error {
	return d.tx(ctx, func(tx pgx.Tx) error {
		if _, err := tx.Exec(ctx, `SELECT 1 FROM spaces WHERE owner_id = $1 FOR NO KEY UPDATE`, who.ID); err != nil { // one after the other
			return err
		}
		var others int
		if err := tx.QueryRow(ctx, `SELECT count(*) FROM backup_plans WHERE user_id = $1 AND id <> $2`, who.ID, id).Scan(&others); err != nil {
			return err
		}
		if others >= most {
			return ErrTooMany
		}
		tag, err := tx.Exec(ctx, `
			INSERT INTO backup_plans (id, user_id, key_enc, config_enc, lock_days) VALUES ($1, $2, $3, $4, $5)
			ON CONFLICT (id) DO NOTHING`, id, who.ID, keyEnc, configEnc, lockDays)
		if err != nil {
			return err
		}
		if tag.RowsAffected() == 0 {
			if _, err := lockBackupPlan(ctx, tx, who.ID, id); err != nil {
				return err
			}
			return ErrIDTaken
		}
		return d.record(ctx, tx, who, planEvent("backup.plan_created", id, map[string]any{"lock_days": lockDays}))
	})
}

// BackupPlanPatch changes a plan. ConfigEnc must come with the revision it was
// edited from (two devices editing the same plan notice each other instead of
// one silently undoing the other); StateEnc is written only by the device that
// runs the plan and simply replaces what was there. LockDays applies to
// snapshots made from now on: it never changes a lock already given.
type BackupPlanPatch struct {
	ConfigEnc *string
	Revision  int
	StateEnc  *string
	LockDays  *int
}

// UpdateBackupPlan returns the plan's revision after the change. On a stale
// revision it returns the current one with ErrRevisionConflict.
func (d *DB) UpdateBackupPlan(ctx context.Context, who Actor, id uuid.UUID, p BackupPlanPatch) (revision int, err error) {
	err = d.tx(ctx, func(tx pgx.Tx) error {
		lockDays, err := lockBackupPlan(ctx, tx, who.ID, id)
		if err != nil {
			return err
		}
		if err := tx.QueryRow(ctx, `SELECT revision FROM backup_plans WHERE id = $1`, id).Scan(&revision); err != nil {
			return err
		}
		if p.ConfigEnc != nil && p.Revision != revision {
			return ErrRevisionConflict
		}
		if err := tx.QueryRow(ctx, `
			UPDATE backup_plans SET config_enc = COALESCE($2, config_enc), revision = revision + ($2::text IS NOT NULL)::int,
			       state_enc = COALESCE($3, state_enc), lock_days = COALESCE($4, lock_days), updated_at = now()
			 WHERE id = $1 RETURNING revision`, id, p.ConfigEnc, p.StateEnc, p.LockDays).Scan(&revision); err != nil {
			return err
		}
		if p.LockDays == nil || *p.LockDays == lockDays {
			return nil
		}
		return d.record(ctx, tx, who, planEvent("backup.lock_changed", id, map[string]any{"from": lockDays, "to": *p.LockDays}))
	})
	return revision, err
}

// DeleteBackupPlan removes a plan with all its snapshots and packs, and
// returns how many bytes that frees. It refuses (ErrBackupLocked, with the
// latest lock) while any snapshot is locked.
func (d *DB) DeleteBackupPlan(ctx context.Context, who Actor, id uuid.UUID) (freed int64, lockedUntil *time.Time, err error) {
	err = d.tx(ctx, func(tx pgx.Tx) error {
		if _, err := lockBackupPlan(ctx, tx, who.ID, id); err != nil {
			return err
		}
		if err := tx.QueryRow(ctx, `SELECT max(locked_until) FROM backup_snapshots WHERE plan_id = $1 AND locked_until > now()`, id).Scan(&lockedUntil); err != nil {
			return err
		}
		if lockedUntil != nil {
			return ErrBackupLocked
		}
		tag, err := tx.Exec(ctx, `DELETE FROM backup_snapshots WHERE plan_id = $1`, id)
		if err != nil {
			return err
		}
		if _, freed, err = deletePacks(ctx, tx, `DELETE FROM backup_packs WHERE plan_id = $1 RETURNING size_bytes`, id); err != nil {
			return err
		}
		if _, err := tx.Exec(ctx, `DELETE FROM backup_plans WHERE id = $1`, id); err != nil {
			return err
		}
		return d.record(ctx, tx, who, planEvent("backup.plan_deleted", id, map[string]any{"snapshots": tag.RowsAffected(), "bytes": freed}))
	})
	return freed, lockedUntil, err
}

// lockBackupPlan takes the plan's turn.
func lockBackupPlan(ctx context.Context, tx pgx.Tx, user, plan uuid.UUID) (lockDays int, err error) {
	err = notFound(tx.QueryRow(ctx, `SELECT lock_days FROM backup_plans WHERE id = $1 AND user_id = $2 FOR UPDATE`, plan, user).Scan(&lockDays))
	return lockDays, err
}

// deletePacks runs a DELETE … RETURNING size_bytes. The stored content goes
// with the rows, and so does the space they took (001_init.sql).
func deletePacks(ctx context.Context, tx pgx.Tx, sql string, args ...any) (count int, freed int64, err error) {
	sizes, err := column[int64](ctx, tx, sql, args...)
	for _, n := range sizes {
		freed += n
	}
	return len(sizes), freed, err
}

// ── Packs ───────────────────────────────────────────────────────────────────

// BackupPack is a bundle of encrypted pieces of files, or a snapshot's list.
type BackupPack struct {
	ID        uuid.UUID `json:"id"`
	Kind      string    `json:"kind"`
	SizeBytes int64     `json:"size_bytes"`
	SHA256    string    `json:"sha256"`
	Committed bool      `json:"committed"`
	CreatedAt time.Time `json:"created_at"`
}

const backupPackCols = `p.id, p.kind, p.size_bytes, p.sha256, p.committed, p.created_at`

// InsertBackupPack puts written content to use as a pack of a plan. ErrQuota:
// it does not fit in the person's space.
func (d *DB) InsertBackupPack(ctx context.Context, user, plan uuid.UUID, p BackupPack, content blob.Info) error {
	return d.tx(ctx, func(tx pgx.Tx) error {
		// The plan first and the space second, like whatever deletes packs.
		if err := one(tx.Exec(ctx, `SELECT 1 FROM backup_plans WHERE id = $1 AND user_id = $2 FOR KEY SHARE`, plan, user)); err != nil {
			return err
		}
		return withinQuota(ctx, tx, user, func() error {
			tag, err := tx.Exec(ctx, `
				INSERT INTO backup_packs (id, plan_id, user_id, kind, size_bytes, sha256, blob_id) VALUES ($1, $2, $3, $4, $5, $6, $7)
				ON CONFLICT (id) DO NOTHING`, p.ID, plan, user, p.Kind, p.SizeBytes, p.SHA256, content.ID)
			if err == nil && tag.RowsAffected() == 0 {
				return ErrBackupPackExists
			}
			return err
		})
	})
}

// GetBackupPack returns a pack of this plan of this person, with its content.
func (d *DB) GetBackupPack(ctx context.Context, user, plan, pack uuid.UUID) (*BackupPack, blob.Info, error) {
	var p BackupPack
	var b blob.Info
	err := d.Pool.QueryRow(ctx, `
		SELECT `+backupPackCols+`, b.id, b.key_sealed, b.size_bytes FROM backup_packs p JOIN blobs b ON b.id = p.blob_id
		 WHERE p.id = $1 AND p.plan_id = $2 AND p.user_id = $3`, pack, plan, user).
		Scan(&p.ID, &p.Kind, &p.SizeBytes, &p.SHA256, &p.Committed, &p.CreatedAt, &b.ID, &b.KeySealed, &b.Size)
	return &p, b, notFound(err)
}

// ListBackupPacks lists a plan's packs, the oldest first. A device that
// resumes an interrupted run learns from it which of its packs still exist.
func (d *DB) ListBackupPacks(ctx context.Context, user, plan uuid.UUID) ([]BackupPack, error) {
	return many[BackupPack](ctx, d.Pool, `SELECT `+backupPackCols+` FROM backup_packs p WHERE p.plan_id = $1 AND p.user_id = $2 ORDER BY p.created_at, p.id`, plan, user)
}

// ── Snapshots ───────────────────────────────────────────────────────────────

// BackupSnapshot is a finished run of a backup.
type BackupSnapshot struct {
	ID             uuid.UUID  `json:"id"`
	ManifestPackID uuid.UUID  `json:"manifest_pack_id"`
	SummaryEnc     string     `json:"summary_enc"`
	StoredBytes    int64      `json:"stored_bytes"`
	PackCount      int        `json:"pack_count"`
	Pinned         bool       `json:"pinned"`
	LockedUntil    *time.Time `json:"locked_until"`
	CreatedAt      time.Time  `json:"created_at"`
}

const backupSnapshotCols = `s.id, s.manifest_pack_id, s.summary_enc, s.stored_bytes, s.pack_count, s.pinned, s.locked_until, s.created_at`

// ListBackupSnapshots returns a plan's snapshots, the newest first.
func (d *DB) ListBackupSnapshots(ctx context.Context, user, plan uuid.UUID, limit int) ([]BackupSnapshot, error) {
	return many[BackupSnapshot](ctx, d.Pool, `
		SELECT `+backupSnapshotCols+` FROM backup_snapshots s WHERE s.plan_id = $1 AND s.user_id = $2
		 ORDER BY s.created_at DESC, s.id LIMIT $3`, plan, user, limit)
}

// NewBackupSnapshot is a finished run: the manifest pack that describes it and
// every data pack it needs.
type NewBackupSnapshot struct {
	ID, Manifest uuid.UUID
	Packs        []uuid.UUID
	SummaryEnc   string
}

// CommitBackupSnapshot records a finished run.
//
// It is idempotent per snapshot id: a retry after a lost answer returns the
// snapshot that was recorded already. When packs are missing (never uploaded,
// or removed since the device last looked) nothing is recorded and the missing
// ids come back with ErrBackupPacksMissing, so the device can upload them again.
//
// The lock is computed here, from the database's clock and the plan's
// lock_days, never from anything the browser sends. ErrTooMany: the plan has
// most snapshots.
func (d *DB) CommitBackupSnapshot(ctx context.Context, user, plan uuid.UUID, n NewBackupSnapshot, most int) (snap *BackupSnapshot, missing []uuid.UUID, err error) {
	err = d.tx(ctx, func(tx pgx.Tx) error {
		lockDays, err := lockBackupPlan(ctx, tx, user, plan)
		if err != nil {
			return err
		}
		var otherPlan uuid.UUID
		err = tx.QueryRow(ctx, `SELECT plan_id FROM backup_snapshots WHERE id = $1`, n.ID).Scan(&otherPlan)
		if err == nil {
			if otherPlan != plan {
				return ErrNotFound
			}
			snap, err = single[BackupSnapshot](ctx, tx, `SELECT `+backupSnapshotCols+` FROM backup_snapshots s WHERE s.id = $1`, n.ID)
			return err
		}
		if !errors.Is(err, pgx.ErrNoRows) {
			return err
		}
		var have int
		if err := tx.QueryRow(ctx, `SELECT count(*) FROM backup_snapshots WHERE plan_id = $1`, plan).Scan(&have); err != nil {
			return err
		}
		if have >= most {
			return ErrTooMany
		}
		missing, err = column[uuid.UUID](ctx, tx, `
			SELECT $1::uuid WHERE NOT EXISTS (SELECT 1 FROM backup_packs p WHERE p.id = $1 AND p.plan_id = $2 AND p.kind = 'manifest')
			                   OR EXISTS (SELECT 1 FROM backup_snapshots s WHERE s.manifest_pack_id = $1)
			UNION ALL
			SELECT DISTINCT x FROM unnest($3::uuid[]) x
			 WHERE NOT EXISTS (SELECT 1 FROM backup_packs p WHERE p.id = x AND p.plan_id = $2 AND p.kind = 'data')`, n.Manifest, plan, n.Packs)
		if err != nil {
			return err
		}
		if len(missing) > 0 {
			return ErrBackupPacksMissing
		}
		if _, err := tx.Exec(ctx, `
			INSERT INTO backup_snapshots (id, plan_id, user_id, manifest_pack_id, summary_enc, locked_until)
			VALUES ($1, $2, $3, $4, $5, CASE WHEN $6::int > 0 THEN now() + make_interval(days => $6::int) END)`,
			n.ID, plan, user, n.Manifest, n.SummaryEnc, lockDays); err != nil {
			return err
		}
		if _, err := tx.Exec(ctx, `
			INSERT INTO backup_snapshot_packs (snapshot_id, pack_id) SELECT DISTINCT $1::uuid, x FROM unnest($2::uuid[]) x`, n.ID, n.Packs); err != nil {
			return err
		}
		if _, err := tx.Exec(ctx, `
			UPDATE backup_packs SET committed = true
			 WHERE plan_id = $1 AND NOT committed AND (id = $2 OR id IN (SELECT pack_id FROM backup_snapshot_packs WHERE snapshot_id = $3))`,
			plan, n.Manifest, n.ID); err != nil {
			return err
		}
		snap, err = single[BackupSnapshot](ctx, tx, `
			UPDATE backup_snapshots s SET pack_count = t.n, stored_bytes = t.bytes + m.size_bytes
			  FROM (SELECT count(*) AS n, COALESCE(sum(p.size_bytes), 0)::bigint AS bytes
			          FROM backup_snapshot_packs sp JOIN backup_packs p ON p.id = sp.pack_id WHERE sp.snapshot_id = $1) t,
			       backup_packs m
			 WHERE s.id = $1 AND m.id = s.manifest_pack_id RETURNING `+backupSnapshotCols, n.ID)
		if err != nil {
			return err
		}
		_, err = tx.Exec(ctx, `UPDATE backup_plans SET last_snapshot_at = $2, updated_at = now() WHERE id = $1`, plan, snap.CreatedAt)
		return err
	})
	if err != nil {
		snap = nil
	}
	return snap, missing, err
}

// UpdateBackupSnapshot pins or unpins a snapshot, or extends its lock. A lock
// only ever moves later.
func (d *DB) UpdateBackupSnapshot(ctx context.Context, user, plan, id uuid.UUID, pinned *bool, lockDays *int) (*BackupSnapshot, error) {
	return single[BackupSnapshot](ctx, d.Pool, `
		UPDATE backup_snapshots s
		   SET pinned = COALESCE($4, s.pinned),
		       locked_until = CASE WHEN $5::int IS NULL OR $5::int <= 0 THEN s.locked_until
		                           ELSE GREATEST(COALESCE(s.locked_until, now()), now() + make_interval(days => $5::int)) END
		 WHERE s.id = $1 AND s.plan_id = $2 AND s.user_id = $3 RETURNING `+backupSnapshotCols, id, plan, user, pinned, lockDays)
}

// LockedSnapshot is a snapshot a delete had to leave in place.
type LockedSnapshot struct {
	ID          uuid.UUID `json:"id"`
	LockedUntil time.Time `json:"locked_until"`
}

// SnapshotDeletion says which snapshots went, which are locked and stayed,
// and how much space that frees.
type SnapshotDeletion struct {
	Deleted    []uuid.UUID
	Locked     []LockedSnapshot
	FreedBytes int64
}

// DeleteBackupSnapshots deletes the named snapshots that are not locked, and
// the packs no remaining snapshot needs. Packs never used by any snapshot are
// left alone: they may belong to a run that is still going
// (DeleteAbandonedBackupPacks handles those).
func (d *DB) DeleteBackupSnapshots(ctx context.Context, who Actor, plan uuid.UUID, ids []uuid.UUID) (*SnapshotDeletion, error) {
	out := &SnapshotDeletion{}
	err := d.tx(ctx, func(tx pgx.Tx) error {
		_, err := lockBackupPlan(ctx, tx, who.ID, plan)
		if err != nil {
			return err
		}
		if out.Deleted, err = column[uuid.UUID](ctx, tx, `
			DELETE FROM backup_snapshots WHERE plan_id = $1 AND id = ANY ($2::uuid[]) AND (locked_until IS NULL OR locked_until <= now())
			RETURNING id`, plan, ids); err != nil {
			return err
		}
		if out.Locked, err = many[LockedSnapshot](ctx, tx, `
			SELECT id, locked_until FROM backup_snapshots WHERE plan_id = $1 AND id = ANY ($2::uuid[]) AND locked_until > now()`, plan, ids); err != nil {
			return err
		}
		if len(out.Deleted) == 0 {
			return nil
		}
		if _, out.FreedBytes, err = deletePacks(ctx, tx, `
			DELETE FROM backup_packs p WHERE p.plan_id = $1 AND p.committed AND `+packUnused+` RETURNING p.size_bytes`, plan); err != nil {
			return err
		}
		return d.record(ctx, tx, who, planEvent("backup.snapshots_deleted", plan, map[string]any{"snapshots": len(out.Deleted), "bytes": out.FreedBytes}))
	})
	return out, err
}

const packUnused = `NOT EXISTS (SELECT 1 FROM backup_snapshot_packs sp WHERE sp.pack_id = p.id)
	AND NOT EXISTS (SELECT 1 FROM backup_snapshots s WHERE s.manifest_pack_id = p.id)`

// DiscardBackupPacks deletes packs of a plan that no snapshot uses yet: what
// a device uploaded for a run it then cancelled.
func (d *DB) DiscardBackupPacks(ctx context.Context, user, plan uuid.UUID, ids []uuid.UUID) (count int, freed int64, err error) {
	err = d.tx(ctx, func(tx pgx.Tx) error {
		_, err := lockBackupPlan(ctx, tx, user, plan)
		if err != nil {
			return err
		}
		count, freed, err = deletePacks(ctx, tx, `
			DELETE FROM backup_packs p WHERE p.plan_id = $1 AND p.id = ANY ($2::uuid[]) AND NOT p.committed AND `+packUnused+` RETURNING p.size_bytes`, plan, ids)
		return err
	})
	return count, freed, err
}

// DeleteAbandonedBackupPacks removes packs that were uploaded longer than
// olderThan ago and never became part of a snapshot: runs that were
// interrupted and never resumed. One plan at a time under its lock, so a
// snapshot that is using one of those packs right now is waited for.
func (d *DB) DeleteAbandonedBackupPacks(ctx context.Context, olderThan time.Duration) (freed int64, err error) {
	type planRef struct{ Plan, User uuid.UUID }
	plans, err := many[planRef](ctx, d.Pool, `
		SELECT DISTINCT plan_id, user_id FROM backup_packs
		 WHERE NOT committed AND created_at < now() - make_interval(secs => $1) LIMIT 500`, seconds(olderThan))
	if err != nil {
		return 0, err
	}
	for _, p := range plans {
		var n int64
		err := d.tx(ctx, func(tx pgx.Tx) error {
			_, err := lockBackupPlan(ctx, tx, p.User, p.Plan)
			if err != nil {
				return err
			}
			_, n, err = deletePacks(ctx, tx, `
				DELETE FROM backup_packs p WHERE p.plan_id = $1 AND NOT p.committed AND p.created_at < now() - make_interval(secs => $2)
				   AND `+packUnused+` RETURNING p.size_bytes`, p.Plan, seconds(olderThan))
			return err
		})
		if err != nil && !errors.Is(err, ErrNotFound) { // not found: deleted meanwhile, with its packs
			return freed, err
		}
		freed += n
	}
	return freed, nil
}
