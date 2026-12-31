package db

import (
	"context"
	"errors"
	"fmt"
	"time"

	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgconn"

	"avikeep/internal/blob"
	"avikeep/internal/keyring"
)

// What internal/backup needs from the database. The other backups, of folders
// on people's own devices, are in backups.go.

// ServerBackup is one run.
type ServerBackup struct {
	ID         uuid.UUID
	Snapshot   string // its name at the place where backups are kept
	StartedBy  string // schedule, administrator or command
	State      string // running, done or failed
	StartedAt  time.Time
	FinishedAt *time.Time
	BackupNumbers
	Reason    string
	Error     string
	RemovedAt *time.Time
}

// BackupNumbers is what a run did so far.
type BackupNumbers struct {
	DatabaseBytes int64
	Blobs         int64 // pieces of content in the backup
	BlobBytes     int64
	NewBlobs      int64 // of them, copied by this run
	NewBytes      int64
	Damaged       int64 // could not be read from the storage, so not in it
}

const serverBackupCols = `id, snapshot, started_by, state, started_at, finished_at, database_bytes, blobs, blob_bytes, new_blobs, new_bytes, damaged, reason, error, removed_at`

// ErrBackupRunning: another backup is being made.
var ErrBackupRunning = errors.New("a backup is being made already")

// BackupLock keeps other backups away, and the removal of deleted content: what
// is in the database when a backup begins has to be there when it is copied.
type BackupLock struct{ conn *pgx.Conn }

// LockBackups takes the lock. The removal of deleted content holds it for
// moments, a backup for as long as it takes.
func (d *DB) LockBackups(ctx context.Context) (*BackupLock, error) {
	// A connection of its own: when it ends, for whatever reason, the lock is
	// free again.
	pooled, err := d.Pool.Acquire(ctx)
	if err != nil {
		return nil, err
	}
	l := &BackupLock{conn: pooled.Hijack()}
	for try := 0; ; try++ {
		var held bool
		if err := l.conn.QueryRow(ctx, `SELECT pg_try_advisory_lock($1)`, backupLock).Scan(&held); err != nil {
			l.Release()
			return nil, err
		}
		if held {
			return l, nil
		}
		var busy bool // with a backup, not with removing content
		if err := l.conn.QueryRow(ctx, `
			SELECT EXISTS (SELECT 1 FROM pg_locks WHERE locktype = 'advisory' AND objsubid = 1 AND granted AND mode = 'ExclusiveLock'
			                 AND (classid::bigint << 32 | objid::bigint) = $1 AND database = (SELECT oid FROM pg_database WHERE datname = current_database()))`,
			backupLock).Scan(&busy); err != nil {
			l.Release()
			return nil, err
		}
		if busy || try == 60 {
			l.Release()
			return nil, ErrBackupRunning
		}
		select {
		case <-ctx.Done():
			l.Release()
			return nil, ctx.Err()
		case <-time.After(time.Second):
		}
	}
}

// Held reports whether the lock was held all the time until now.
func (l *BackupLock) Held(ctx context.Context) error {
	if err := l.conn.Ping(ctx); err != nil {
		return fmt.Errorf("the connection to the database was lost meanwhile: %w", err)
	}
	return nil
}

// Release gives the lock back.
func (l *BackupLock) Release() {
	ctx, cancel := context.WithTimeout(context.Background(), 5*time.Second)
	defer cancel()
	// The end of the connection would do it too, but a moment later.
	_, _ = l.conn.Exec(ctx, `SELECT pg_advisory_unlock_all()`)
	_ = l.conn.Close(ctx)
}

// ServerID says which server this is, at the place where its backups are.
func (d *DB) ServerID(ctx context.Context) (id uuid.UUID, err error) {
	err = d.Pool.QueryRow(ctx, `SELECT value::uuid FROM settings WHERE key = 'server_id'`).Scan(&id)
	return id, err
}

// StartServerBackup notes that a backup begins. The caller has the lock, so
// whatever still counts as running was interrupted. who is empty when nobody
// asked for it.
func (d *DB) StartServerBackup(ctx context.Context, who Actor, by, snapshot string, newPlace bool) (id uuid.UUID, err error) {
	err = d.tx(ctx, func(tx pgx.Tx) error {
		if err := endInterrupted(ctx, tx); err != nil {
			return err
		}
		if err := tx.QueryRow(ctx, `INSERT INTO server_backups (snapshot, started_by, state) VALUES ($1, $2, 'running') RETURNING id`, snapshot, by).Scan(&id); err != nil {
			return err
		}
		if who == (Actor{}) {
			return nil // the schedule
		}
		return d.record(ctx, tx, who, Event{Action: "server.backup_started", TargetType: "backup", TargetID: snapshot, Details: map[string]any{"new_place": newPlace}})
	})
	return id, err
}

func endInterrupted(ctx context.Context, q querier) error {
	_, err := q.Exec(ctx, `UPDATE server_backups SET state = 'failed', reason = 'interrupted', finished_at = now() WHERE state = 'running'`)
	return err
}

// EndInterruptedBackups marks backups as failed that nobody works on any more,
// because the server stopped in between.
func (d *DB) EndInterruptedBackups(ctx context.Context) error {
	return d.tx(ctx, func(tx pgx.Tx) error {
		var free bool
		if err := tx.QueryRow(ctx, `SELECT pg_try_advisory_xact_lock($1)`, backupLock).Scan(&free); err != nil || !free {
			return err
		}
		return endInterrupted(ctx, tx)
	})
}

// BackupProgress updates what a run did so far.
func (d *DB) BackupProgress(ctx context.Context, id uuid.UUID, n BackupNumbers) error {
	return one(d.Pool.Exec(ctx, `
		UPDATE server_backups SET database_bytes = $2, blobs = $3, blob_bytes = $4, new_blobs = $5, new_bytes = $6, damaged = $7 WHERE id = $1`,
		id, n.DatabaseBytes, n.Blobs, n.BlobBytes, n.NewBlobs, n.NewBytes, n.Damaged))
}

// FinishServerBackup notes how a run ended: without a reason, it succeeded.
// What went wrong afterwards (while tidying up) may be said in problem.
func (d *DB) FinishServerBackup(ctx context.Context, id uuid.UUID, reason, problem string) error {
	return d.tx(ctx, func(tx pgx.Tx) error {
		state, ev := "done", Event{Action: "server.backup_made", TargetType: "backup"}
		if reason != "" {
			state, ev = "failed", Event{Action: "server.backup_failed", Result: Failure, TargetType: "backup", Details: map[string]any{"reason": reason}}
		}
		var by string
		var n BackupNumbers
		if err := tx.QueryRow(ctx, `
			UPDATE server_backups SET state = $2, reason = $3, error = $4, finished_at = now() WHERE id = $1
			RETURNING snapshot, started_by, database_bytes, blobs, blob_bytes, new_blobs, new_bytes, damaged`, id, state, reason, clip(problem, 500)).
			Scan(&ev.TargetID, &by, &n.DatabaseBytes, &n.Blobs, &n.BlobBytes, &n.NewBlobs, &n.NewBytes, &n.Damaged); err != nil {
			return notFound(err)
		}
		if ev.Details == nil {
			ev.Details = map[string]any{"files": n.Blobs, "bytes": n.DatabaseBytes + n.BlobBytes, "new_bytes": n.NewBytes}
			if n.Damaged > 0 {
				ev.Details["damaged"] = n.Damaged
			}
		}
		ev.Details["by"] = by
		return d.record(ctx, tx, Actor{}, ev)
	})
}

// ListServerBackups returns the latest runs, the last one first.
func (d *DB) ListServerBackups(ctx context.Context, limit int) ([]ServerBackup, error) {
	return many[ServerBackup](ctx, d.Pool, `SELECT `+serverBackupCols+` FROM server_backups ORDER BY started_at DESC, id LIMIT $1`, limit)
}

// KeptServerBackups returns the names of the backups that should be there.
func (d *DB) KeptServerBackups(ctx context.Context) ([]string, error) {
	return column[string](ctx, d.Pool, `SELECT snapshot FROM server_backups WHERE state = 'done' AND removed_at IS NULL ORDER BY started_at DESC`)
}

// ServerBackupsLeft notes which backups are still there, and forgets runs that
// nobody needs to read about any more.
func (d *DB) ServerBackupsLeft(ctx context.Context, names []string) error {
	return d.tx(ctx, func(tx pgx.Tx) error {
		if _, err := tx.Exec(ctx, `
			UPDATE server_backups SET removed_at = now()
			 WHERE state = 'done' AND removed_at IS NULL AND NOT snapshot = ANY (COALESCE($1::text[], '{}'))`, names); err != nil {
			return err
		}
		_, err := tx.Exec(ctx, `
			DELETE FROM server_backups WHERE state <> 'running' AND (state = 'failed' OR removed_at IS NOT NULL) AND started_at < now() - interval '400 days'`)
		return err
	})
}

// BackupHealth is what the schedule and the alerts go by.
type BackupHealth struct {
	// LastGood is when the last successful backup began, nil if there is none.
	LastGood *time.Time
	// Since is when the first account was made: before that there is nothing
	// worth a backup. Nil on a server that is not set up.
	Since *time.Time
	// Runs are the runs since a moment, the last one first.
	Runs []ServerBackup
}

// GetBackupHealth looks at the runs since a moment.
func (d *DB) GetBackupHealth(ctx context.Context, since time.Time) (*BackupHealth, error) {
	h := &BackupHealth{}
	if err := d.Pool.QueryRow(ctx, `
		SELECT (SELECT max(started_at) FROM server_backups WHERE state = 'done'), (SELECT min(created_at) FROM users)`).Scan(&h.LastGood, &h.Since); err != nil {
		return nil, err
	}
	var err error
	h.Runs, err = many[ServerBackup](ctx, d.Pool, `SELECT `+serverBackupCols+` FROM server_backups WHERE started_at >= $1 ORDER BY started_at DESC, id`, since)
	return h, err
}

// BackupState is the state of the backups in a few words, for people who may
// not see more.
type BackupState struct {
	On         bool       `json:"on"`
	LastGoodAt *time.Time `json:"last_good_at"`
	Last       string     `json:"last"` // running, done, failed; empty: none yet
	Reason     string     `json:"reason"`
	KeySaved   bool       `json:"key_saved"` // somebody has the key outside of this server
	Late       bool       `json:"late"`      // the last good one is too old (backup.Late)
}

// GetBackupState sums it up.
func (d *DB) GetBackupState(ctx context.Context) (*BackupState, error) {
	set, err := d.GetSettings(ctx)
	if err != nil {
		return nil, err
	}
	s := &BackupState{On: set.BackupsOn}
	err = d.Pool.QueryRow(ctx, `
		SELECT (SELECT max(started_at) FROM server_backups WHERE state = 'done'), COALESCE(r.state, ''), COALESCE(r.reason, ''),
		       EXISTS (SELECT 1 FROM backup_keys WHERE retired_at IS NULL AND saved_at IS NOT NULL)
		  FROM (SELECT 1) one LEFT JOIN (SELECT state, reason FROM server_backups ORDER BY started_at DESC, id LIMIT 1) r ON true`).
		Scan(&s.LastGoodAt, &s.Last, &s.Reason, &s.KeySaved)
	return s, err
}

// Moment is the database at one moment, for a backup: what pg_dump writes with
// this snapshot and what the methods return belong together.
type Moment struct {
	Snapshot string // for pg_dump --snapshot
	tx       pgx.Tx
}

// AtOneMoment calls f with the state of the database now. Changes go on
// meanwhile; f does not see them.
func (d *DB) AtOneMoment(ctx context.Context, f func(*Moment) error) error {
	return pgx.BeginTxFunc(ctx, d.Pool, pgx.TxOptions{IsoLevel: pgx.RepeatableRead, AccessMode: pgx.ReadOnly}, func(tx pgx.Tx) error {
		m := &Moment{tx: tx}
		if err := tx.QueryRow(ctx, `SELECT pg_export_snapshot()`).Scan(&m.Snapshot); err != nil {
			return err
		}
		return f(m)
	})
}

// EachContent walks over all content that is complete.
func (m *Moment) EachContent(ctx context.Context, each func(blob.Info) error) error {
	return eachContent(ctx, m.tx, each)
}

// MomentInfo describes a backup to people.
type MomentInfo struct {
	Company   string
	People    int
	Files     int
	Migration string // the newest one in the database
	Postgres  string
}

// Info counts what is there.
func (m *Moment) Info(ctx context.Context) (i MomentInfo, err error) {
	err = m.tx.QueryRow(ctx, `
		SELECT (SELECT name FROM company), (SELECT count(*) FROM users), (SELECT count(*) FROM items WHERE kind = 'file'),
		       (SELECT max(version) FROM schema_migrations), current_setting('server_version')`).
		Scan(&i.Company, &i.People, &i.Files, &i.Migration, &i.Postgres)
	return i, err
}

// ── Backup keys ─────────────────────────────────────────────────────────────

// BackupKey is a key backups are encrypted with.
type BackupKey struct {
	Mark    string
	Code    string // the key itself
	MadeAt  time.Time
	Retired *time.Time
	SavedAt *time.Time
	SavedBy string
}

// BackupKeys returns every key, the one in use first.
func (d *DB) BackupKeys(ctx context.Context) ([]BackupKey, error) {
	rows, err := d.Pool.Query(ctx, `
		SELECT k.id, k.mark, k.key_sealed, k.made_at, k.retired_at, k.saved_at, COALESCE(u.full_name, '')
		  FROM backup_keys k LEFT JOIN users u ON u.id = k.saved_by ORDER BY k.retired_at DESC NULLS FIRST, k.made_at DESC`)
	if err != nil {
		return nil, err
	}
	var out []BackupKey
	var k BackupKey
	var id uuid.UUID
	var sealed string
	_, err = pgx.ForEachRow(rows, []any{&id, &k.Mark, &sealed, &k.MadeAt, &k.Retired, &k.SavedAt, &k.SavedBy}, func() error {
		code, err := d.Ring.Open(keyring.Secrets, sealed, bindBackupKey(id.String())...)
		if err != nil {
			return fmt.Errorf("backup key %s: %w", k.Mark, err)
		}
		k.Code = string(code)
		out = append(out, k)
		return nil
	})
	return out, err
}

// AddBackupKey puts a new key in use. With onlyFirst it does nothing when there
// is one already.
func (d *DB) AddBackupKey(ctx context.Context, who Actor, mark, code string, onlyFirst bool) error {
	return d.tx(ctx, func(tx pgx.Tx) error {
		if _, err := tx.Exec(ctx, `LOCK TABLE backup_keys IN EXCLUSIVE MODE`); err != nil {
			return err
		}
		tag, err := tx.Exec(ctx, `UPDATE backup_keys SET retired_at = now() WHERE retired_at IS NULL AND NOT $1`, onlyFirst)
		if err != nil {
			return err
		}
		id := uuid.New()
		sealed := d.Ring.Seal(keyring.Secrets, []byte(code), bindBackupKey(id.String())...)
		made, err := tx.Exec(ctx, `
			INSERT INTO backup_keys (id, mark, key_sealed) SELECT $1, $2, $3
			 WHERE NOT EXISTS (SELECT 1 FROM backup_keys WHERE retired_at IS NULL)`, id, mark, sealed)
		if err != nil || made.RowsAffected() == 0 {
			return err
		}
		return d.record(ctx, tx, who, Event{Action: "server.backup_key_made", TargetType: "backup_key", TargetID: mark, Details: map[string]any{"first": tag.RowsAffected() == 0}})
	})
}

// BackupKeySaved notes that somebody keeps the key in use outside of this
// server. Without that a backup is of no use on the day it is needed.
func (d *DB) BackupKeySaved(ctx context.Context, who Actor, mark string) error {
	return d.tx(ctx, func(tx pgx.Tx) error {
		if err := one(tx.Exec(ctx, `UPDATE backup_keys SET saved_at = now(), saved_by = $2 WHERE mark = $1 AND retired_at IS NULL`, mark, nullID(who.ID))); err != nil {
			return err
		}
		return d.record(ctx, tx, who, Event{Action: "server.backup_key_saved", TargetType: "backup_key", TargetID: mark})
	})
}

// ── Restoring ───────────────────────────────────────────────────────────────

// RestoreMark is the key in settings that says that a restore is not finished.
// It arrives in the same transaction as the restored data, and goes when the
// files are there too. Meanwhile the server does not start.
const RestoreMark = "restoring"

// ErrServerInUse: a restore would replace what is there.
var ErrServerInUse = errors.New("this server has accounts already; a backup can only be restored onto an empty server")

// ErrServerRunning: something else is connected to the database.
var ErrServerRunning = errors.New("the server is still running; stop it first")

// UnfinishedRestore names the backup whose restore was interrupted, or "".
func (d *DB) UnfinishedRestore(ctx context.Context) (name string, err error) {
	err = d.Pool.QueryRow(ctx, `SELECT value FROM settings WHERE key = $1`, RestoreMark).Scan(&name)
	if pe := (*pgconn.PgError)(nil); errors.Is(err, pgx.ErrNoRows) || errors.As(err, &pe) && pe.Code == "42P01" { // no table: an empty database
		return "", nil
	}
	return name, err
}

// MayRestore makes sure that a restore replaces nothing: there are no accounts,
// or an earlier restore was interrupted.
func (d *DB) MayRestore(ctx context.Context) error {
	// The connections of a server that was stopped just now are gone a moment
	// later.
	for try := 0; ; try++ {
		var others int
		if err := d.Pool.QueryRow(ctx, `
			SELECT count(*) FROM pg_stat_activity WHERE datname = current_database() AND application_name = $1`, AppName).Scan(&others); err != nil {
			return err
		}
		if others == 0 {
			break
		}
		if try == 10 {
			return ErrServerRunning
		}
		time.Sleep(200 * time.Millisecond)
	}
	unfinished, err := d.UnfinishedRestore(ctx)
	if err != nil || unfinished != "" {
		return err
	}
	used, err := d.HasAnyUser(ctx)
	if pe := (*pgconn.PgError)(nil); errors.As(err, &pe) && pe.Code == "42P01" {
		return nil
	}
	if err == nil && used {
		return ErrServerInUse
	}
	return err
}

// ForgetTheOldServer removes from restored data what was true for the server
// it comes from only: nobody is signed in, nothing is half uploaded, no Office
// document is open, and this server makes backups of its own, in a place of
// their own.
func (d *DB) ForgetTheOldServer(ctx context.Context) error {
	return d.tx(ctx, func(tx pgx.Tx) error {
		for _, sql := range []string{
			`DELETE FROM sessions`, // and with them every open Vault
			`UPDATE admin_visits SET ended_at = now() WHERE ended_at IS NULL`,
			`UPDATE account_guard SET grant_hash = NULL, grant_login_session = NULL, grant_expires_at = NULL`,
			`DELETE FROM login_failures`,
			`DELETE FROM rate_limit_buckets`,
			`DELETE FROM uploads`,
			`DELETE FROM blobs b WHERE NOT EXISTS (SELECT 1 FROM blob_uses u WHERE u.blob_id = b.id)`,
			// The Office server may remember what it had under the old keys.
			`DELETE FROM workspace_office_editors`,
			`UPDATE workspace_collab_content SET session = 'closed', doc_key = replace(gen_random_uuid()::text || gen_random_uuid()::text, '-', '')`,
			`UPDATE security_alerts SET resolved_at = now() WHERE resolved_at IS NULL AND ip IS NULL`,
			`DELETE FROM service_health_samples`,
			`DELETE FROM server_backups`,
			`UPDATE settings SET value = gen_random_uuid()::text WHERE key = 'server_id'`,
		} {
			if _, err := tx.Exec(ctx, sql); err != nil {
				return fmt.Errorf("%s: %w", sql, err)
			}
		}
		return nil
	})
}

// FinishRestore opens the restored server.
func (d *DB) FinishRestore(ctx context.Context, snapshot string, madeAt time.Time, missing int) error {
	return d.tx(ctx, func(tx pgx.Tx) error {
		if err := one(tx.Exec(ctx, `DELETE FROM settings WHERE key = $1`, RestoreMark)); err != nil {
			return err
		}
		// The log goes on where the backup ended. Whoever compares it with an
		// export from later finds the reason here.
		return d.record(ctx, tx, Actor{}, Event{Action: "server.restored", TargetType: "backup", TargetID: snapshot,
			Details: map[string]any{"made_at": madeAt.UTC().Format(time.RFC3339), "missing": missing}})
	})
}
