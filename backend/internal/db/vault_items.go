package db

// What is in the personal Vault, and the signed list of it.
//
// The browser signs, with the person's ECDSA P-256 identity key, a list of
// the whole Vault: every item's id, type, folder, favourite mark and the
// SHA-256 of its ciphertext, every folder's id and the SHA-256 of its
// encrypted name, and a sequence number. Every write goes through VaultWrite,
// which applies it and, in the same transaction, checks that the list the
// rows now give hashes to what the browser signed. So the stored list always
// describes the rows as they were written, and a difference found later means
// that somebody changed rows (or the list) behind the Vault's back. The
// server cannot judge the signature and does not try to: the browser checks
// it, against its own key, on every open.

import (
	"context"
	"crypto/sha256"
	"encoding/hex"
	"errors"
	"sort"
	"strconv"
	"strings"
	"time"

	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"
)

var (
	// ErrVaultStale: the write carried a sequence number other than the next
	// one. Another tab or device wrote first.
	ErrVaultStale = errors.New("another write to the vault came first")
	// ErrVaultMismatch: after the write, the rows do not give the list the
	// browser signed. Nothing is written.
	ErrVaultMismatch = errors.New("the signed list does not match the vault")
	// ErrVaultFull: a person cannot have more in their Vault.
	ErrVaultFull = errors.New("the vault is full")
)

// VaultItem is an item as the browser encrypted it.
type VaultItem struct {
	ID        uuid.UUID  `json:"id"`
	ItemType  string     `json:"item_type"`
	FolderID  *uuid.UUID `json:"folder_id,omitempty"`
	Favorite  bool       `json:"favorite"`
	Data      string     `json:"data"`
	Rev       int        `json:"rev"`
	CreatedAt time.Time  `json:"created_at"`
	UpdatedAt time.Time  `json:"updated_at"`
}

// VaultFolder is a folder with its encrypted name.
type VaultFolder struct {
	ID        uuid.UUID `json:"id"`
	NameEnc   string    `json:"name_enc"`
	Rev       int       `json:"rev"`
	CreatedAt time.Time `json:"created_at"`
}

const vaultItemCols = `id, item_type, folder_id, favorite, data, rev, created_at, updated_at`
const vaultFolderCols = `id, name_enc, rev, created_at`

// VaultManifestHeader is the first line of every list.
const VaultManifestHeader = "avikeep-vault-manifest v1"

// VaultProof is what a write carries: the next sequence number, the hex
// SHA-256 of the list the browser expects after it, and its signature over
// that list.
type VaultProof struct {
	Seq  int64
	Root string
	Sig  string
}

// VaultManifest is the stored, signed list.
type VaultManifest struct {
	Seq  int64     `json:"seq"`
	Body string    `json:"body"`
	Sig  string    `json:"sig"`
	At   time.Time `json:"at"`
}

// VaultManifestItem and VaultManifestFolder are a line each.
type VaultManifestItem struct {
	ID, Type, Folder string // Folder is "-" for none
	Favorite         bool
	Hash             string // hex SHA-256 of the item's ciphertext
}

type VaultManifestFolder struct {
	ID, Hash string
}

// BuildVaultManifest writes the list. The browser builds the same text
// (frontend/src/utils/vaultManifest.ts): one line per entry, items and then
// folders, each sorted by id, joined by "\n".
func BuildVaultManifest(user uuid.UUID, seq int64, items []VaultManifestItem, folders []VaultManifestFolder) string {
	sort.Slice(items, func(i, j int) bool { return items[i].ID < items[j].ID })
	sort.Slice(folders, func(i, j int) bool { return folders[i].ID < folders[j].ID })
	var b strings.Builder
	b.WriteString(VaultManifestHeader)
	b.WriteString("\nuser " + user.String())
	b.WriteString("\nseq " + strconv.FormatInt(seq, 10))
	for _, it := range items {
		fav := "0"
		if it.Favorite {
			fav = "1"
		}
		b.WriteString("\nitem " + it.ID + " " + it.Type + " " + it.Folder + " " + fav + " " + it.Hash)
	}
	for _, f := range folders {
		b.WriteString("\nfolder " + f.ID + " " + f.Hash)
	}
	return b.String()
}

// VaultManifestRoot is the hex SHA-256 of a list.
func VaultManifestRoot(body string) string {
	sum := sha256.Sum256([]byte(body))
	return hex.EncodeToString(sum[:])
}

// vaultManifest builds the list of what is in the database now.
func vaultManifest(ctx context.Context, q querier, user uuid.UUID, seq int64) (string, error) {
	rows, err := q.Query(ctx, `
		SELECT id::text, item_type, COALESCE(folder_id::text, '-'), favorite, encode(sha256(convert_to(data, 'UTF8')), 'hex')
		  FROM vault_items WHERE user_id = $1`, user)
	if err != nil {
		return "", err
	}
	items, err := pgx.CollectRows(rows, pgx.RowToStructByPos[VaultManifestItem])
	if err != nil {
		return "", err
	}
	rows, err = q.Query(ctx, `SELECT id::text, encode(sha256(convert_to(name_enc, 'UTF8')), 'hex') FROM vault_folders WHERE user_id = $1`, user)
	if err != nil {
		return "", err
	}
	folders, err := pgx.CollectRows(rows, pgx.RowToStructByPos[VaultManifestFolder])
	if err != nil {
		return "", err
	}
	return BuildVaultManifest(user, seq, items, folders), nil
}

// VaultWrite applies one write while holding the keyring (so writes from
// several tabs or devices queue up), then checks proof against the rows as
// the write left them and stores it as the new list. write may be nil: that
// signs the Vault as it stands (the first list, or the owner accepting what is
// there after a warning). On any error nothing is written.
func (d *DB) VaultWrite(ctx context.Context, who Actor, p VaultProof, ev Event, write func(VaultTx) error) error {
	return d.tx(ctx, func(tx pgx.Tx) error {
		var seq int64
		err := tx.QueryRow(ctx, `SELECT manifest_seq FROM vault_keyrings WHERE user_id = $1 FOR UPDATE`, who.ID).Scan(&seq)
		if errors.Is(err, pgx.ErrNoRows) {
			return ErrNoVault
		}
		if err != nil {
			return err
		}
		if p.Seq != seq+1 {
			return ErrVaultStale
		}
		if write != nil {
			if err := write(VaultTx{tx: tx, user: who.ID}); err != nil {
				return err
			}
		}
		body, err := vaultManifest(ctx, tx, who.ID, p.Seq)
		if err != nil {
			return err
		}
		if VaultManifestRoot(body) != p.Root {
			return ErrVaultMismatch
		}
		if _, err := tx.Exec(ctx, `
			UPDATE vault_keyrings SET manifest_seq = $2, manifest_body = $3, manifest_sig = $4, manifest_at = now(), updated_at = now()
			 WHERE user_id = $1`, who.ID, p.Seq, body, p.Sig); err != nil {
			return err
		}
		if ev.Action == "" {
			return nil
		}
		return d.record(ctx, tx, who, ev)
	})
}

// VaultSnapshot reads items, folders and the signed list in one snapshot, so
// a write that commits meanwhile cannot make them disagree. The list is nil
// for a Vault that was never signed.
func (d *DB) VaultSnapshot(ctx context.Context, user uuid.UUID) (items []VaultItem, folders []VaultFolder, m *VaultManifest, err error) {
	err = pgx.BeginTxFunc(ctx, d.Pool, pgx.TxOptions{IsoLevel: pgx.RepeatableRead, AccessMode: pgx.ReadOnly}, func(tx pgx.Tx) error {
		rows, err := tx.Query(ctx, `SELECT `+vaultItemCols+` FROM vault_items WHERE user_id = $1 ORDER BY updated_at DESC`, user)
		if err != nil {
			return err
		}
		if items, err = pgx.CollectRows(rows, pgx.RowToStructByPos[VaultItem]); err != nil {
			return err
		}
		rows, err = tx.Query(ctx, `SELECT `+vaultFolderCols+` FROM vault_folders WHERE user_id = $1 ORDER BY created_at`, user)
		if err != nil {
			return err
		}
		if folders, err = pgx.CollectRows(rows, pgx.RowToStructByPos[VaultFolder]); err != nil {
			return err
		}
		m = &VaultManifest{}
		err = tx.QueryRow(ctx, `SELECT manifest_seq, manifest_body, manifest_sig, manifest_at FROM vault_keyrings WHERE user_id = $1 AND manifest_seq > 0`, user).
			Scan(&m.Seq, &m.Body, &m.Sig, &m.At)
		if errors.Is(err, pgx.ErrNoRows) {
			m = nil
			return nil
		}
		return err
	})
	return items, folders, m, err
}

// VaultIntegrityAlertDue notes that the browser found the Vault differing
// from its signed list, and reports whether its owner should be told: at most
// once an hour, however often the Vault is opened meanwhile.
func (d *DB) VaultIntegrityAlertDue(ctx context.Context, who Actor, details map[string]any) (due bool, err error) {
	err = d.tx(ctx, func(tx pgx.Tx) error {
		tag, err := tx.Exec(ctx, `UPDATE vault_keyrings SET integrity_alert_at = now()
			WHERE user_id = $1 AND (integrity_alert_at IS NULL OR integrity_alert_at < now() - interval '1 hour')`, who.ID)
		if due = tag.RowsAffected() == 1; err != nil || !due {
			return err
		}
		return d.record(ctx, tx, who, Event{Action: "vault.integrity_alert", Result: Failure, Details: details})
	})
	return due, err
}

// VaultSummary counts a person's items by type, and their folders. The types
// are not secret; no content is read.
func (d *DB) VaultSummary(ctx context.Context, user uuid.UUID) (byType map[string]int, folders int, err error) {
	rows, err := d.Pool.Query(ctx, `SELECT item_type, count(*) FROM vault_items WHERE user_id = $1 AND item_type <> 'trust' GROUP BY item_type`, user)
	if err != nil {
		return nil, 0, err
	}
	byType = map[string]int{}
	var t string
	var n int
	if _, err := pgx.ForEachRow(rows, []any{&t, &n}, func() error { byType[t] = n; return nil }); err != nil {
		return nil, 0, err
	}
	err = d.Pool.QueryRow(ctx, `SELECT count(*) FROM vault_folders WHERE user_id = $1`, user).Scan(&folders)
	return byType, folders, err
}

// VaultTx is one write to the Vault, inside VaultWrite: no write can skip the
// signed list.
type VaultTx struct {
	tx   pgx.Tx
	user uuid.UUID
}

// Counts returns how many items and folders there are.
func (v VaultTx) Counts(ctx context.Context) (items, folders int, err error) {
	err = v.tx.QueryRow(ctx, `SELECT (SELECT count(*) FROM vault_items WHERE user_id = $1), (SELECT count(*) FROM vault_folders WHERE user_id = $1)`, v.user).
		Scan(&items, &folders)
	return
}

// ownFolder refuses a folder that is not the person's.
func (v VaultTx) ownFolder(ctx context.Context, folder *uuid.UUID) error {
	if folder == nil {
		return nil
	}
	var ok bool
	if err := v.tx.QueryRow(ctx, `SELECT EXISTS (SELECT 1 FROM vault_folders WHERE id = $2 AND user_id = $1)`, v.user, *folder).Scan(&ok); err != nil {
		return err
	}
	if !ok {
		return ErrBadPlace
	}
	return nil
}

// CreateItem stores an item under the id the browser chose: its encryption is
// bound to the id, so it has to exist before the first save.
func (v VaultTx) CreateItem(ctx context.Context, id uuid.UUID, itemType string, folder *uuid.UUID, favorite bool, data string) (*VaultItem, error) {
	if err := v.ownFolder(ctx, folder); err != nil {
		return nil, err
	}
	rows, err := v.tx.Query(ctx, `INSERT INTO vault_items (id, user_id, item_type, folder_id, favorite, data) VALUES ($1, $2, $3, $4, $5, $6) RETURNING `+vaultItemCols,
		id, v.user, itemType, folder, favorite, data)
	if err != nil {
		return nil, err
	}
	it, err := pgx.CollectExactlyOneRow(rows, pgx.RowToStructByPos[VaultItem])
	if violates(err, "") {
		err = ErrIDTaken
	}
	return &it, err
}

// UpdateItem replaces an item's ciphertext, folder and favourite mark.
func (v VaultTx) UpdateItem(ctx context.Context, id uuid.UUID, folder *uuid.UUID, favorite bool, data string) error {
	if err := v.ownFolder(ctx, folder); err != nil {
		return err
	}
	return one(v.tx.Exec(ctx, `UPDATE vault_items SET folder_id = $3, favorite = $4, data = $5, rev = rev + 1, updated_at = now() WHERE id = $2 AND user_id = $1`,
		v.user, id, folder, favorite, data))
}

// SetFavorite changes only the favourite mark.
func (v VaultTx) SetFavorite(ctx context.Context, id uuid.UUID, favorite bool) error {
	return one(v.tx.Exec(ctx, `UPDATE vault_items SET favorite = $3, rev = rev + 1, updated_at = now() WHERE id = $2 AND user_id = $1`, v.user, id, favorite))
}

// DeleteItem deletes an item.
func (v VaultTx) DeleteItem(ctx context.Context, id uuid.UUID) error {
	return one(v.tx.Exec(ctx, `DELETE FROM vault_items WHERE id = $2 AND user_id = $1`, v.user, id))
}

// CreateFolder stores a folder under the id the browser chose.
func (v VaultTx) CreateFolder(ctx context.Context, id uuid.UUID, nameEnc string) (*VaultFolder, error) {
	rows, err := v.tx.Query(ctx, `INSERT INTO vault_folders (id, user_id, name_enc) VALUES ($1, $2, $3) RETURNING `+vaultFolderCols, id, v.user, nameEnc)
	if err != nil {
		return nil, err
	}
	f, err := pgx.CollectExactlyOneRow(rows, pgx.RowToStructByPos[VaultFolder])
	if violates(err, "") {
		err = ErrIDTaken
	}
	return &f, err
}

// RenameFolder replaces a folder's encrypted name.
func (v VaultTx) RenameFolder(ctx context.Context, id uuid.UUID, nameEnc string) error {
	return one(v.tx.Exec(ctx, `UPDATE vault_folders SET name_enc = $3, rev = rev + 1, updated_at = now() WHERE id = $2 AND user_id = $1`, v.user, id, nameEnc))
}

// DeleteFolder removes a folder; its items stay, without a folder.
func (v VaultTx) DeleteFolder(ctx context.Context, id uuid.UUID) error {
	return one(v.tx.Exec(ctx, `DELETE FROM vault_folders WHERE id = $2 AND user_id = $1`, v.user, id))
}
