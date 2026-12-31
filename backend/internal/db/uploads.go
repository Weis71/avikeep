package db

import (
	"context"
	"errors"
	"time"

	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"

	"avikeep/internal/blob"
)

// maxOpenUploads is how many uploads of one person may be open at a time.
const maxOpenUploads = 500

var (
	// ErrUploadsOpen: the person has too many unfinished uploads.
	ErrUploadsOpen = errors.New("too many unfinished uploads")
	// ErrIncomplete: parts of the upload are still missing.
	ErrIncomplete = errors.New("parts of the upload are missing")
)

// NewUpload is a file somebody is about to send.
type NewUpload struct {
	Space    uuid.UUID
	Parent   *uuid.UUID
	Name     string
	Mime     string
	Conflict string // Ask, Rename or NewVersion
}

// Upload is a file on its way in.
type Upload struct {
	ID       uuid.UUID
	Space    uuid.UUID
	Parent   *uuid.UUID
	Name     string
	Mime     string
	Conflict string
	Blob     blob.Info
	Chunks   int
	Have     []int // the chunks that arrived
	Created  time.Time
}

// StartUpload reserves room for a file and registers its content b. With Ask
// a name that is taken is refused here, before anything is sent.
func (d *DB) StartUpload(ctx context.Context, who Actor, n NewUpload, b blob.Info) (uuid.UUID, error) {
	name, err := CleanItemName(n.Name)
	if err != nil {
		return uuid.Nil, err
	}
	var id uuid.UUID
	err = d.tx(ctx, func(tx pgx.Tx) error {
		s, err := getSpace(ctx, tx, who, n.Space, true)
		if err != nil {
			return err
		}
		p, err := getPlace(ctx, tx, who, s, n.Parent, RoleEdit)
		if err != nil {
			return err
		}
		if n.Conflict == Ask {
			if name, err = settle(ctx, tx, p, name, File, Ask); err != nil {
				return err
			}
		}
		if err := s.room(b.Size); err != nil {
			return err
		}
		var open int
		if err := tx.QueryRow(ctx, `SELECT count(*) FROM uploads WHERE user_id = $1`, who.ID).Scan(&open); err != nil {
			return err
		}
		if open >= maxOpenUploads {
			return ErrUploadsOpen
		}
		if err := insertBlob(ctx, tx, b); err != nil {
			return err
		}
		return tx.QueryRow(ctx, `
			INSERT INTO uploads (user_id, space_id, parent_id, name, mime, conflict, blob_id, reserved_bytes)
			VALUES ($1, $2, $3, $4, $5, $6, $7, $8) RETURNING id`, who.ID, n.Space, n.Parent, name, n.Mime, n.Conflict, b.ID, b.Size).Scan(&id)
	})
	return id, err
}

func getUpload(ctx context.Context, q querier, user, id uuid.UUID, lock string) (*Upload, error) {
	u := &Upload{ID: id}
	err := q.QueryRow(ctx, `
		SELECT u.space_id, u.parent_id, u.name, u.mime, u.conflict, u.created_at, b.id, b.key_sealed, b.size_bytes, b.chunks,
		       ARRAY(SELECT c.n FROM upload_chunks c WHERE c.upload_id = u.id ORDER BY c.n)
		  FROM uploads u JOIN blobs b ON b.id = u.blob_id WHERE u.id = $1 AND u.user_id = $2`+lock, id, user).
		Scan(&u.Space, &u.Parent, &u.Name, &u.Mime, &u.Conflict, &u.Created, &u.Blob.ID, &u.Blob.KeySealed, &u.Blob.Size, &u.Chunks, &u.Have)
	return u, notFound(err)
}

// GetUpload returns an upload of the person, with the chunks that arrived, so
// it can be continued.
func (d *DB) GetUpload(ctx context.Context, who Actor, id uuid.UUID) (*Upload, error) {
	return getUpload(ctx, d.Pool, who.ID, id, "")
}

// ChunkStored notes that a chunk is written.
func (d *DB) ChunkStored(ctx context.Context, id uuid.UUID, n int) error {
	return d.tx(ctx, func(tx pgx.Tx) error {
		if err := one(tx.Exec(ctx, `UPDATE uploads SET updated_at = now() WHERE id = $1`, id)); err != nil {
			return err
		}
		_, err := tx.Exec(ctx, `INSERT INTO upload_chunks (upload_id, n) VALUES ($1, $2) ON CONFLICT DO NOTHING`, id, n)
		return err
	})
}

// FinishUpload turns a complete upload into a file, or into the next version
// of one. Access and name are checked again: hours may have passed. conflict,
// unless it is "", replaces the wish the upload began with.
func (d *DB) FinishUpload(ctx context.Context, who Actor, id uuid.UUID, conflict string) (*Item, error) {
	var out *Item
	err := d.tx(ctx, func(tx pgx.Tx) error {
		// The space first: everything that locks both does it in this order.
		var space uuid.UUID
		if err := tx.QueryRow(ctx, `SELECT space_id FROM uploads WHERE id = $1 AND user_id = $2`, id, who.ID).Scan(&space); err != nil {
			return notFound(err)
		}
		s, err := getSpace(ctx, tx, who, space, true)
		if err != nil {
			return err
		}
		u, err := getUpload(ctx, tx, who.ID, id, ` FOR UPDATE OF u`)
		if err != nil {
			return err
		}
		if len(u.Have) != u.Chunks {
			return ErrIncomplete
		}
		if conflict != "" {
			u.Conflict = conflict
		}
		p, err := getPlace(ctx, tx, who, s, u.Parent, RoleEdit)
		if err != nil {
			return err
		}
		action, details := "file.uploaded", map[string]any{"bytes": u.Blob.Size}
		existing, kind, err := named(ctx, tx, p, u.Name)
		if err != nil && !errors.Is(err, ErrNotFound) {
			return err
		}
		item := existing
		if err == nil && u.Conflict == NewVersion && kind == File {
			action = "file.version_added"
			err = replaceContent(ctx, tx, who, existing, u.Blob.ID, u.Blob.Size, u.Mime)
		} else {
			conflict := u.Conflict
			if conflict == NewVersion {
				conflict = Rename // a folder has the name
			}
			var name string
			if name, err = settle(ctx, tx, p, u.Name, File, conflict); err != nil {
				return err
			}
			err = tx.QueryRow(ctx, `
				INSERT INTO items (space_id, parent_id, kind, name, blob_id, mime, size_bytes, created_by, updated_by)
				VALUES ($1, $2, 'file', $3, $4, $5, $6, $7, $7) RETURNING id`, space, u.Parent, name, u.Blob.ID, u.Mime, u.Blob.Size, who.ID).Scan(&item)
		}
		if err != nil {
			return friendly(err)
		}
		// Only now: the content must never be without a reference.
		if _, err := tx.Exec(ctx, `DELETE FROM uploads WHERE id = $1`, id); err != nil {
			return err
		}
		if err := touchRecent(ctx, tx, who.ID, item); err != nil {
			return err
		}
		if out, err = getItem(ctx, tx, who, item, RoleView); err != nil {
			return err
		}
		details["version"] = out.Version
		return d.record(ctx, tx, who, out.event(action, details))
	})
	return out, err
}

// CancelUpload gives up an upload; its content and the room it held are
// free again.
func (d *DB) CancelUpload(ctx context.Context, who Actor, id uuid.UUID) error {
	return one(d.Pool.Exec(ctx, `DELETE FROM uploads WHERE id = $1 AND user_id = $2`, id, who.ID))
}

// ListUploads returns the person's unfinished uploads.
func (d *DB) ListUploads(ctx context.Context, who Actor) ([]Upload, error) {
	rows, err := d.Pool.Query(ctx, `
		SELECT u.id, u.space_id, u.parent_id, u.name, u.mime, u.conflict, u.created_at, b.id, b.key_sealed, b.size_bytes, b.chunks,
		       ARRAY(SELECT c.n FROM upload_chunks c WHERE c.upload_id = u.id ORDER BY c.n)
		  FROM uploads u JOIN blobs b ON b.id = u.blob_id WHERE u.user_id = $1 ORDER BY u.created_at LIMIT 500`, who.ID)
	if err != nil {
		return nil, err
	}
	return pgx.CollectRows(rows, func(row pgx.CollectableRow) (Upload, error) {
		var u Upload
		err := row.Scan(&u.ID, &u.Space, &u.Parent, &u.Name, &u.Mime, &u.Conflict, &u.Created, &u.Blob.ID, &u.Blob.KeySealed, &u.Blob.Size, &u.Chunks, &u.Have)
		return u, err
	})
}

// DeleteIdleUploads gives up uploads nothing arrived for in a long time, those
// into confidential spaces too.
func (d *DB) DeleteIdleUploads(ctx context.Context, idle time.Duration) (int64, error) {
	n := int64(0)
	for _, table := range []string{"uploads", "vault_space_uploads"} {
		tag, err := d.Pool.Exec(ctx, `DELETE FROM `+table+` WHERE updated_at < now() - make_interval(secs => $1)`, seconds(idle))
		if err != nil {
			return n, err
		}
		n += tag.RowsAffected()
	}
	return n, nil
}
