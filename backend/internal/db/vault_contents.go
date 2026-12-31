package db

import (
	"context"
	"errors"
	"slices"
	"time"

	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"

	"avikeep/internal/blob"
	"avikeep/internal/confidential"
)

// What is in a confidential space. A file's bytes arrive first, encrypted and
// padded in the browser, under an id only the sealed description names. Then one
// signed change puts descriptions and contents to use together.

// VaultSpacePut is a new or changed item. Contents are all it holds, now and in
// earlier versions: what it no longer names is deleted.
type VaultSpacePut struct {
	ID       uuid.UUID
	MetaEnc  string
	Epoch    int // the number of the key MetaEnc is sealed under
	Contents []uuid.UUID
}

// VaultSpaceCommit is one signed change of what is in a space.
type VaultSpaceCommit struct {
	Seq       int64
	Signature string
	Put       []VaultSpacePut // each item once
	Delete    []uuid.UUID
	NameEnc   string // a new name, by a manager; "" keeps the old one
	NameEpoch int
	NoteEnc   *string // for the history: what was done, with names
	NoteEpoch int
}

// CommitVaultSpace applies a change. With nothing to change it signs the space
// as it is: a manager looked at a warning and accepts what is there. On any
// error nothing is changed.
func (d *DB) CommitVaultSpace(ctx context.Context, who Actor, id uuid.UUID, c VaultSpaceCommit, mostItems int) error {
	return d.tx(ctx, func(tx pgx.Tx) error {
		accept := len(c.Put)+len(c.Delete) == 0 && c.NameEnc == ""
		role := RoleEdit
		if accept || c.NameEnc != "" {
			role = RoleManage
		}
		s, err := lockVaultSpace(ctx, tx, who, id, role)
		if err != nil {
			return err
		}
		if c.Seq != s.stateSeq+1 {
			return ErrVaultStale
		}
		old := func(p VaultSpacePut) bool { return p.Epoch != s.epoch }
		if slices.ContainsFunc(c.Put, old) || (c.NameEnc != "" && c.NameEpoch != s.epoch) || (c.NoteEnc != nil && c.NoteEpoch != s.epoch) {
			return ErrStaleKey
		}
		added, changed, err := putVaultItems(ctx, tx, who, id, c.Seq, c.Put)
		if err != nil {
			return err
		}
		if len(c.Delete) > 0 {
			tag, err := tx.Exec(ctx, `
				WITH gone AS (DELETE FROM vault_space_items WHERE space_id = $1 AND id = ANY ($2) RETURNING id)
				INSERT INTO vault_space_gone (space_id, id, seq) SELECT $1, id, $3 FROM gone ON CONFLICT (space_id, id) DO UPDATE SET seq = EXCLUDED.seq`,
				id, c.Delete, c.Seq)
			if err != nil {
				return err
			}
			if int(tag.RowsAffected()) != len(c.Delete) {
				return ErrVaultMismatch
			}
		}
		if added > 0 {
			var n int
			if err := tx.QueryRow(ctx, `SELECT count(*) FROM vault_space_items WHERE space_id = $1`, id).Scan(&n); err != nil {
				return err
			}
			if n > mostItems {
				return ErrVaultFull
			}
		}
		e := VaultSpaceEvent{Kind: "changed", NoteEnc: c.NoteEnc, Details: map[string]any{"added": added, "changed": changed, "deleted": len(c.Delete)}}
		if c.NameEnc != "" {
			s.nameEnc = c.NameEnc
			if err := vaultSpaceEvent(ctx, tx, id, who.ID, VaultSpaceEvent{Kind: "renamed"}); err != nil {
				return err
			}
		}
		if accept {
			e = VaultSpaceEvent{Kind: "accepted"}
		}
		if err := s.sign(ctx, tx, who, c.Seq, c.Signature); err != nil {
			return err
		}
		if !accept && len(c.Put)+len(c.Delete) == 0 {
			return nil // only a new name
		}
		return vaultSpaceEvent(ctx, tx, id, who.ID, e)
	})
}

func putVaultItems(ctx context.Context, tx pgx.Tx, who Actor, space uuid.UUID, seq int64, put []VaultSpacePut) (added, changed int, err error) {
	if len(put) == 0 {
		return 0, 0, nil
	}
	ids, metas, hashes := make([]uuid.UUID, len(put)), make([]string, len(put)), make([]string, len(put))
	items, contents := []uuid.UUID{}, []uuid.UUID{} // pairs
	for i, p := range put {
		ids[i], metas[i], hashes[i] = p.ID, p.MetaEnc, confidential.Digest(p.MetaEnc)
		for _, c := range p.Contents {
			items, contents = append(items, p.ID), append(contents, c)
		}
	}
	fresh, err := column[bool](ctx, tx, `
		INSERT INTO vault_space_items AS i (space_id, id, meta_enc, meta_hash, changed_in, created_by, updated_by)
		SELECT $1, x.id, x.meta, x.hash, $6, $5, $5 FROM unnest($2::uuid[], $3::text[], $4::text[]) x (id, meta, hash)
		ON CONFLICT (space_id, id) DO UPDATE SET meta_enc = EXCLUDED.meta_enc, meta_hash = EXCLUDED.meta_hash, rev = i.rev + 1,
		   changed_in = EXCLUDED.changed_in, updated_by = EXCLUDED.updated_by, updated_at = now()
		RETURNING i.rev = 1`, space, ids, metas, hashes, who.ID, seq)
	if err != nil {
		return 0, 0, err
	}
	for _, f := range fresh {
		if f {
			added++
		} else {
			changed++
		}
	}

	// What an item no longer names is deleted; what it newly names comes from
	// this person's finished uploads.
	if _, err := tx.Exec(ctx, `
		DELETE FROM vault_space_contents c WHERE c.space_id = $1 AND c.item_id = ANY ($2)
		   AND NOT EXISTS (SELECT 1 FROM unnest($3::uuid[], $4::uuid[]) x (item, content) WHERE x.item = c.item_id AND x.content = c.id)`,
		space, ids, items, contents); err != nil {
		return 0, 0, err
	}
	if len(contents) == 0 {
		return added, changed, nil
	}
	if _, err := tx.Exec(ctx, `
		INSERT INTO vault_space_contents (space_id, id, item_id, blob_id, size_bytes, created_by)
		SELECT u.space_id, u.id, x.item, u.blob_id, u.size_bytes, u.user_id
		  FROM unnest($3::uuid[], $4::uuid[]) x (item, content)
		  JOIN vault_space_uploads u ON u.space_id = $1 AND u.id = x.content AND u.user_id = $2
		  JOIN blobs b ON b.id = u.blob_id
		 WHERE (SELECT count(*) FROM vault_space_upload_chunks c WHERE c.space_id = u.space_id AND c.upload_id = u.id) = b.chunks`,
		space, who.ID, items, contents); err != nil {
		return 0, 0, err
	}
	// Only now: the content must never be without a reference.
	if _, err := tx.Exec(ctx, `
		DELETE FROM vault_space_uploads u USING vault_space_contents c
		 WHERE u.space_id = $1 AND u.id = ANY ($2) AND c.space_id = u.space_id AND c.id = u.id`, space, contents); err != nil {
		return 0, 0, err
	}
	var there int
	if err := tx.QueryRow(ctx, `
		SELECT count(*) FROM unnest($2::uuid[], $3::uuid[]) x (item, content)
		  JOIN vault_space_contents c ON c.space_id = $1 AND c.id = x.content AND c.item_id = x.item`, space, items, contents).Scan(&there); err != nil {
		return 0, 0, err
	}
	if there != len(contents) {
		return 0, 0, ErrIncomplete
	}
	return added, changed, nil
}

// ── Contents ────────────────────────────────────────────────────────────────

// VaultUpload is content on its way in.
type VaultUpload struct {
	Blob   blob.Info
	Chunks int
	Have   []int // the chunks that arrived
}

// StartVaultUpload reserves room for content under the id the browser chose.
func (d *DB) StartVaultUpload(ctx context.Context, who Actor, space, id uuid.UUID, b blob.Info) error {
	return d.tx(ctx, func(tx pgx.Tx) error {
		if _, err := lockVaultSpace(ctx, tx, who, space, RoleEdit); err != nil {
			return err
		}
		var room, taken bool
		var open int
		if err := tx.QueryRow(ctx, `
			SELECT c.confidential_quota_bytes IS NULL OR s.used_bytes + s.reserved_bytes + $4 <= c.confidential_quota_bytes,
			       EXISTS (SELECT 1 FROM vault_space_contents x WHERE x.space_id = s.id AND x.id = $3),
			       (SELECT count(*) FROM vault_space_uploads x WHERE x.space_id = s.id AND x.user_id = $2)
			  FROM vault_spaces s CROSS JOIN company c WHERE s.id = $1`, space, who.ID, id, b.Size).Scan(&room, &taken, &open); err != nil {
			return err
		}
		switch {
		case taken:
			return ErrIDTaken
		case !room:
			return ErrQuota
		case open >= maxOpenUploads:
			return ErrUploadsOpen
		}
		if err := insertBlob(ctx, tx, b); err != nil {
			return err
		}
		_, err := tx.Exec(ctx, `INSERT INTO vault_space_uploads (space_id, id, user_id, blob_id, size_bytes) VALUES ($1, $2, $3, $4, $5)`, space, id, who.ID, b.ID, b.Size)
		if violates(err, "") {
			return ErrIDTaken
		}
		return err
	})
}

// GetVaultUpload returns the person's upload, with the chunks that arrived.
// Uploads end when somebody may no longer write, not only when they are taken
// out.
func (d *DB) GetVaultUpload(ctx context.Context, who Actor, space, id uuid.UUID) (*VaultUpload, error) {
	u := &VaultUpload{}
	err := d.Pool.QueryRow(ctx, `
		SELECT b.id, b.key_sealed, b.size_bytes, b.chunks,
		       ARRAY(SELECT c.n FROM vault_space_upload_chunks c WHERE c.space_id = u.space_id AND c.upload_id = u.id ORDER BY c.n)
		  FROM vault_space_uploads u JOIN blobs b ON b.id = u.blob_id JOIN vault_space_members m ON m.space_id = u.space_id AND m.user_id = u.user_id
		 WHERE u.space_id = $1 AND u.id = $2 AND u.user_id = $3 AND m.role >= 2`, space, id, who.ID).
		Scan(&u.Blob.ID, &u.Blob.KeySealed, &u.Blob.Size, &u.Chunks, &u.Have)
	return u, notFound(err)
}

// VaultChunkStored notes that a chunk is written.
func (d *DB) VaultChunkStored(ctx context.Context, space, id uuid.UUID, n int) error {
	return d.tx(ctx, func(tx pgx.Tx) error {
		if err := one(tx.Exec(ctx, `UPDATE vault_space_uploads SET updated_at = now() WHERE space_id = $1 AND id = $2`, space, id)); err != nil {
			return err
		}
		_, err := tx.Exec(ctx, `INSERT INTO vault_space_upload_chunks (space_id, upload_id, n) VALUES ($1, $2, $3) ON CONFLICT DO NOTHING`, space, id, n)
		return err
	})
}

// CancelVaultUpload gives up an upload.
func (d *DB) CancelVaultUpload(ctx context.Context, who Actor, space, id uuid.UUID) error {
	return one(d.Pool.Exec(ctx, `DELETE FROM vault_space_uploads WHERE space_id = $1 AND id = $2 AND user_id = $3`, space, id, who.ID))
}

// readsNotedEvery is how often reading the same content again is news.
const readsNotedEvery = 5 * time.Minute

// OpenVaultContent returns content for a member, and notes in the space's
// history who read it before anything is read.
func (d *DB) OpenVaultContent(ctx context.Context, who Actor, space, id uuid.UUID) (b blob.Info, at time.Time, err error) {
	err = d.tx(ctx, func(tx pgx.Tx) error {
		err := tx.QueryRow(ctx, `
			SELECT b.id, b.key_sealed, b.size_bytes, c.created_at
			  FROM vault_space_contents c JOIN vault_space_members m ON m.space_id = c.space_id JOIN blobs b ON b.id = c.blob_id
			 WHERE c.space_id = $1 AND c.id = $2 AND m.user_id = $3`, space, id, who.ID).Scan(&b.ID, &b.KeySealed, &b.Size, &at)
		if err != nil {
			return notFound(err)
		}
		var noted bool
		if err := tx.QueryRow(ctx, `
			SELECT EXISTS (SELECT 1 FROM vault_space_events WHERE space_id = $1 AND content_id = $2 AND actor_id = $3 AND kind = 'read' AND at > now() - make_interval(secs => $4))`,
			space, id, who.ID, seconds(readsNotedEvery)).Scan(&noted); err != nil || noted {
			return err
		}
		err = vaultSpaceEvent(ctx, tx, space, who.ID, VaultSpaceEvent{Kind: "read", ContentID: &id})
		if violates(err, "vault_space_events_space_id_fkey") {
			return ErrNotFound // the space was deleted this moment
		}
		return err
	})
	if errors.Is(err, ErrNotFound) {
		return blob.Info{}, time.Time{}, ErrNotFound
	}
	return b, at, err
}
