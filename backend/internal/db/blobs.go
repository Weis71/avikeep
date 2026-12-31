package db

import (
	"context"
	"time"

	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"

	"avikeep/internal/blob"
)

// Content gets its row before it is written, so an interrupted write leaves
// something behind that DeleteUnusedBlobs finds. The triggers in 001_init.sql
// delete a blob together with its last reference.

func insertBlob(ctx context.Context, q querier, b blob.Info) error {
	_, err := q.Exec(ctx, `INSERT INTO blobs (id, key_sealed, size_bytes, chunks) VALUES ($1, $2, $3, $4)`, b.ID, b.KeySealed, b.Size, blob.Chunks(b.Size))
	return err
}

// AddBlob registers content that is about to be written.
func (d *DB) AddBlob(ctx context.Context, b blob.Info) error { return insertBlob(ctx, d.Pool, b) }

// DeleteUnusedBlobs removes content that nothing refers to: writes that were
// interrupted before their content was put to use.
func (d *DB) DeleteUnusedBlobs(ctx context.Context, olderThan time.Duration) (int64, error) {
	tag, err := d.Pool.Exec(ctx, `
		DELETE FROM blobs b WHERE b.created_at < now() - make_interval(secs => $1)
		   AND NOT EXISTS (SELECT 1 FROM blob_uses u WHERE u.blob_id = b.id)`, seconds(olderThan))
	return tag.RowsAffected(), err
}

// DropBlob removes content that was written but could not be put to use, so
// it does not wait for DeleteUnusedBlobs. Content in use stays.
func (d *DB) DropBlob(ctx context.Context, id uuid.UUID) error {
	_, err := d.Pool.Exec(ctx, `DELETE FROM blobs b WHERE b.id = $1 AND NOT EXISTS (SELECT 1 FROM blob_uses u WHERE u.blob_id = b.id)`, id)
	return err
}

// BlobDeletion is deleted content whose stored objects still have to go.
type BlobDeletion struct {
	ID     uuid.UUID
	Chunks int
}

// backupLock is held (shared) while stored objects are removed and
// (exclusively) while a server backup copies them.
const backupLock int64 = 4711003

// RemoveDeletedBlobs calls remove for deleted content that is due, and
// forgets what was removed. What failed is tried again later. It returns how
// many it handled; nothing happens while a server backup runs.
func (d *DB) RemoveDeletedBlobs(ctx context.Context, limit int, remove func(BlobDeletion) error) (done, failed int, err error) {
	err = d.tx(ctx, func(tx pgx.Tx) error {
		done, failed = 0, 0
		var free bool
		if err := tx.QueryRow(ctx, `SELECT pg_try_advisory_xact_lock_shared($1)`, backupLock).Scan(&free); err != nil || !free {
			return err
		}
		rows, err := tx.Query(ctx, `
			SELECT blob_id, chunks FROM blob_deletions WHERE not_before <= now()
			 ORDER BY not_before LIMIT $1 FOR UPDATE SKIP LOCKED`, limit)
		if err != nil {
			return err
		}
		due, err := pgx.CollectRows(rows, pgx.RowToStructByPos[BlobDeletion])
		if err != nil {
			return err
		}
		for _, b := range due {
			if rmErr := remove(b); rmErr != nil {
				failed++
				if _, err := tx.Exec(ctx, `
					UPDATE blob_deletions SET attempts = attempts + 1, last_error = $2,
					       not_before = now() + LEAST(interval '1 day', interval '1 minute' * (2 ^ LEAST(attempts, 11)))
					 WHERE blob_id = $1`, b.ID, clip(rmErr.Error(), 500)); err != nil {
					return err
				}
				continue
			}
			done++
			if _, err := tx.Exec(ctx, `DELETE FROM blob_deletions WHERE blob_id = $1`, b.ID); err != nil {
				return err
			}
		}
		return nil
	})
	return done, failed, err
}

// BlobDeletionsWaiting counts deleted content whose objects are still there,
// and how many of them failed at least once.
func (d *DB) BlobDeletionsWaiting(ctx context.Context) (waiting, failing int, err error) {
	err = d.Pool.QueryRow(ctx, `SELECT count(*), count(*) FILTER (WHERE attempts > 0) FROM blob_deletions`).Scan(&waiting, &failing)
	return waiting, failing, err
}

// EachBlob walks over all content that is complete, for a check of the store.
func (d *DB) EachBlob(ctx context.Context, each func(blob.Info) error) error {
	return eachContent(ctx, d.Pool, each)
}

func eachContent(ctx context.Context, q querier, each func(blob.Info) error) error {
	rows, err := q.Query(ctx, `
		SELECT b.id, b.key_sealed, b.size_bytes FROM blobs b WHERE EXISTS (SELECT 1 FROM blob_content u WHERE u.blob_id = b.id) ORDER BY b.id`)
	if err != nil {
		return err
	}
	var b blob.Info
	_, err = pgx.ForEachRow(rows, []any{&b.ID, &b.KeySealed, &b.Size}, func() error { return each(b) })
	return err
}

// GetBlobs returns those of the blobs that still exist and are in use.
func (d *DB) GetBlobs(ctx context.Context, ids []uuid.UUID) ([]blob.Info, error) {
	return many[blob.Info](ctx, d.Pool, `
		SELECT b.id, b.key_sealed, b.size_bytes FROM blobs b
		 WHERE b.id = ANY (COALESCE($1::uuid[], '{}')) AND EXISTS (SELECT 1 FROM blob_content u WHERE u.blob_id = b.id) ORDER BY b.id`, ids)
}

// UnknownBlobs returns the ids that no content has or had until just now.
// Content gets its row before its first object is stored, and loses it for a
// place in the queue of deletions: objects of an unknown id belong to nothing.
func (d *DB) UnknownBlobs(ctx context.Context, ids []uuid.UUID) ([]uuid.UUID, error) {
	return column[uuid.UUID](ctx, d.Pool, `
		SELECT x.id FROM unnest($1::uuid[]) AS x (id)
		 WHERE NOT EXISTS (SELECT 1 FROM blobs b WHERE b.id = x.id) AND NOT EXISTS (SELECT 1 FROM blob_deletions q WHERE q.blob_id = x.id)`, ids)
}

// BlobUse says to people what content is.
type BlobUse struct {
	Blob  uuid.UUID
	What  string // file, version, picture, office document, folder backup, confidential file
	Name  string
	Where string // the space, or whose it is
}

// BlobUses says what content is, for the message that it is damaged.
func (d *DB) BlobUses(ctx context.Context, ids []uuid.UUID) ([]BlobUse, error) {
	return many[BlobUse](ctx, d.Pool, `
		SELECT i.blob_id, 'file', i.name, COALESCE(o.email, s.name) FROM items i
		  JOIN spaces s ON s.id = i.space_id LEFT JOIN users o ON o.id = s.owner_id WHERE i.blob_id = ANY ($1)
		UNION ALL
		SELECT v.blob_id, 'version ' || v.version, i.name, COALESCE(o.email, s.name) FROM file_versions v JOIN items i ON i.id = v.item_id
		  JOIN spaces s ON s.id = i.space_id LEFT JOIN users o ON o.id = s.owner_id WHERE v.blob_id = ANY ($1)
		UNION ALL
		SELECT a.blob_id, 'picture', '', u.email FROM avatars a JOIN users u ON u.id = a.user_id WHERE a.blob_id = ANY ($1)
		UNION ALL
		SELECT c.blob_id, 'office document', c.document_id::text, u.email FROM workspace_collab_content c JOIN users u ON u.id = c.user_id WHERE c.blob_id = ANY ($1)
		UNION ALL
		SELECT p.blob_id, 'folder backup', p.id::text, u.email FROM backup_packs p JOIN users u ON u.id = p.user_id WHERE p.blob_id = ANY ($1)
		UNION ALL
		SELECT v.blob_id, 'confidential file', v.id::text, v.space_id::text FROM vault_space_contents v WHERE v.blob_id = ANY ($1)
		ORDER BY 4, 2, 3, 1`, ids)
}

// ── Pictures of people ──────────────────────────────────────────────────────

// SetAvatar puts new content (already written) in place of a person's picture.
func (d *DB) SetAvatar(ctx context.Context, user uuid.UUID, b blob.Info, mime string) error {
	_, err := d.Pool.Exec(ctx, `
		INSERT INTO avatars (user_id, blob_id, mime) VALUES ($1, $2, $3)
		ON CONFLICT (user_id) DO UPDATE SET blob_id = $2, mime = $3, updated_at = now()`, user, b.ID, mime)
	return err
}

// RemoveAvatar deletes a person's picture.
func (d *DB) RemoveAvatar(ctx context.Context, user uuid.UUID) error {
	_, err := d.Pool.Exec(ctx, `DELETE FROM avatars WHERE user_id = $1`, user)
	return err
}

// GetAvatar returns a person's picture.
func (d *DB) GetAvatar(ctx context.Context, user uuid.UUID) (b blob.Info, mime string, at time.Time, err error) {
	err = notFound(d.Pool.QueryRow(ctx, `
		SELECT b.id, b.key_sealed, b.size_bytes, a.mime, a.updated_at FROM avatars a JOIN blobs b ON b.id = a.blob_id WHERE a.user_id = $1`, user).
		Scan(&b.ID, &b.KeySealed, &b.Size, &mime, &at))
	return b, mime, at, err
}
