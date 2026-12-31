package db

import (
	"context"
	"crypto/ed25519"
	"encoding/hex"
	"errors"
	"fmt"
	"slices"
	"strings"

	"github.com/jackc/pgx/v5"

	"avikeep/internal/keyring"
)

// ErrServerKeys: SERVER_KEYS does not fit this database.
var ErrServerKeys = errors.New("SERVER_KEYS does not fit this server's data")

type serverKey struct {
	ID          string
	Check       string
	AuditKey    []byte
	Endorsement string
	Retired     bool
}

func serverKeys(ctx context.Context, q querier) ([]serverKey, error) {
	rows, err := q.Query(ctx, `SELECT key_id, check_value, audit_key, endorsement, retired_at IS NOT NULL FROM server_keys ORDER BY first_seen_at, key_id`)
	if err != nil {
		return nil, err
	}
	return pgx.CollectRows(rows, pgx.RowToStructByPos[serverKey])
}

// AdoptServerKeys compares the configured keys with the ones this database
// was written with, and remembers new ones. With the wrong keys the server
// must not run: it would seal new data nobody can read together with the old.
func (d *DB) AdoptServerKeys(ctx context.Context) error {
	return d.tx(ctx, func(tx pgx.Tx) error {
		if _, err := tx.Exec(ctx, `LOCK TABLE server_keys IN EXCLUSIVE MODE`); err != nil {
			return err
		}
		known, err := serverKeys(ctx, tx)
		if err != nil {
			return err
		}
		configured := d.Ring.IDs()
		for _, k := range known {
			check, have := d.Ring.CheckValue(k.ID)
			switch {
			case have && check != k.Check:
				return fmt.Errorf("%w: %q is not the key this server used under that name before", ErrServerKeys, k.ID)
			case !have && !k.Retired:
				return fmt.Errorf("%w: the key %q is missing; without it stored files cannot be opened (see SELF-HOSTING.md, \"Changing the server key\")", ErrServerKeys, k.ID)
			case have && k.Retired && k.ID == d.Ring.ActiveID():
				return fmt.Errorf("%w: %q was retired; put a new key first", ErrServerKeys, k.ID)
			}
		}
		for _, id := range configured {
			check, _ := d.Ring.CheckValue(id)
			public, _ := d.Ring.PublicKey(keyring.Audit, id)
			if !slices.ContainsFunc(known, func(k serverKey) bool { return k.ID == id }) {
				if _, err := tx.Exec(ctx,
					`INSERT INTO server_keys (key_id, check_value, audit_key, endorsement) VALUES ($1, $2, $3, $4)`,
					id, check, []byte(public), d.endorse(id, public)); err != nil {
					return err
				}
				continue
			}
		}
		// The key in use now vouches for the public keys of the others, so
		// old audit entries stay checkable when an old key is taken away.
		for _, k := range known {
			if !d.endorsed(k) {
				return fmt.Errorf("%w: the stored public key of %q was changed", ErrServerKeys, k.ID)
			}
			if e := d.endorse(k.ID, k.AuditKey); e != k.Endorsement {
				if _, err := tx.Exec(ctx, `UPDATE server_keys SET endorsement = $2 WHERE key_id = $1`, k.ID, e); err != nil {
					return err
				}
			}
		}
		return nil
	})
}

// CheckServerKeys makes sure that the keys are the ones the server runs with:
// a command must not seal anything with a key the server does not have yet.
func (d *DB) CheckServerKeys(ctx context.Context) error {
	known, err := serverKeys(ctx, d.Pool)
	if err != nil {
		return err
	}
	for _, id := range d.Ring.IDs() {
		check, _ := d.Ring.CheckValue(id)
		i := slices.IndexFunc(known, func(k serverKey) bool { return k.ID == id })
		if i < 0 {
			return fmt.Errorf("%w: the server has not been started with the key %q yet; do that first", ErrServerKeys, id)
		}
		if check != known[i].Check {
			return fmt.Errorf("%w: %q is not the key this server used under that name before", ErrServerKeys, id)
		}
	}
	for _, k := range known {
		if _, have := d.Ring.CheckValue(k.ID); !have && !k.Retired {
			return fmt.Errorf("%w: the key %q is missing", ErrServerKeys, k.ID)
		}
	}
	return nil
}

func (d *DB) endorse(id string, public []byte) string {
	return hex.EncodeToString(d.Ring.MAC(keyring.Endorse, id, string(public)))
}

// endorsed: the public key is the one that belongs to the key itself, or one
// that a key in the ring vouched for.
func (d *DB) endorsed(k serverKey) bool {
	if public, ok := d.Ring.PublicKey(keyring.Audit, k.ID); ok {
		return public.Equal(ed25519.PublicKey(k.AuditKey))
	}
	sum, err := hex.DecodeString(k.Endorsement)
	return err == nil && d.Ring.CheckMAC(keyring.Endorse, sum, k.ID, string(k.AuditKey))
}

// auditKeys are the public keys entries of the audit log may be signed with.
func (d *DB) auditKeys(ctx context.Context, q querier) (map[string]ed25519.PublicKey, error) {
	known, err := serverKeys(ctx, q)
	if err != nil {
		return nil, err
	}
	out := map[string]ed25519.PublicKey{}
	for _, k := range known {
		if d.endorsed(k) {
			out[k.ID] = k.AuditKey
		}
	}
	return out, nil
}

// sealedColumn is a column whose values are sealed under the server's keys.
// Every such column has to be listed here, or RotateServerKeys would leave
// values behind that nobody can open once the old key is gone. A test
// compares the list with the database.
type sealedColumn struct {
	table, id, column string
	purpose           keyring.Purpose
	binding           func(id string) []string
}

var sealedColumns = []sealedColumn{
	{"blobs", "id", "key_sealed", keyring.BlobKeys, func(id string) []string { return []string{id} }},
	{"users", "id", "totp_secret", keyring.Secrets, bindTOTP},
	{"users", "id", "totp_pending", keyring.Secrets, bindTOTP},
	{"links", "id", "token_sealed", keyring.Secrets, bindLink},
	{"vault_keyrings", "user_id", "pin_verifier", keyring.VaultPIN, bindPINVerifier},
	{"vault_keyrings", "user_id", "pin_share", keyring.VaultPIN, bindPINShare},
	{"backup_keys", "id", "key_sealed", keyring.Secrets, bindBackupKey},
}

func bindTOTP(user string) []string        { return []string{"totp", user} }
func bindLink(link string) []string        { return []string{"link", link} }
func bindPINVerifier(user string) []string { return []string{"verifier", user} }
func bindPINShare(user string) []string    { return []string{"share", user} }
func bindBackupKey(id string) []string     { return []string{"backup", id} }

// RotateServerKeys seals everything again with the active key and retires the
// others, which may then be removed from SERVER_KEYS. File contents are not
// touched: only their small keys are. It can be repeated after an
// interruption and runs next to a working server.
func (d *DB) RotateServerKeys(ctx context.Context, progress func(table string, done int)) error {
	active := keyring.SealedPrefix(d.Ring.ActiveID())
	for _, c := range sealedColumns {
		done := 0
		for {
			n, err := d.resealSome(ctx, c, active)
			if err != nil {
				return fmt.Errorf("%s.%s: %w", c.table, c.column, err)
			}
			if n == 0 {
				break
			}
			done += n
			progress(c.table, done)
		}
	}
	_, err := d.Pool.Exec(ctx, `UPDATE server_keys SET retired_at = now() WHERE key_id <> $1 AND retired_at IS NULL`, d.Ring.ActiveID())
	return err
}

func (d *DB) resealSome(ctx context.Context, c sealedColumn, active string) (int, error) {
	n := 0
	err := d.tx(ctx, func(tx pgx.Tx) error {
		rows, err := tx.Query(ctx, fmt.Sprintf(
			`SELECT %[2]s::text, %[3]s FROM %[1]s WHERE %[3]s IS NOT NULL AND NOT starts_with(%[3]s, $1) ORDER BY %[2]s LIMIT 500 FOR UPDATE`,
			c.table, c.id, c.column), active)
		if err != nil {
			return err
		}
		type row struct{ ID, Sealed string }
		todo, err := pgx.CollectRows(rows, pgx.RowToStructByPos[row])
		if err != nil {
			return err
		}
		ids, values := make([]string, len(todo)), make([]string, len(todo))
		for i, r := range todo {
			ids[i] = r.ID
			if values[i], err = d.Ring.Reseal(c.purpose, r.Sealed, c.binding(r.ID)...); err != nil {
				return fmt.Errorf("%s: %w", r.ID, err)
			}
		}
		if len(todo) == 0 {
			return nil
		}
		_, err = tx.Exec(ctx, fmt.Sprintf(
			`UPDATE %[1]s t SET %[3]s = x.v FROM unnest($1::uuid[], $2::text[]) AS x(id, v) WHERE t.%[2]s = x.id`,
			c.table, c.id, c.column), ids, values)
		n = len(todo)
		return err
	})
	return n, err
}

// ServerKeysInUse names every key that still seals something, for the check
// before an old key is removed.
func (d *DB) ServerKeysInUse(ctx context.Context) ([]string, error) {
	seen := map[string]bool{}
	for _, c := range sealedColumns {
		rows, err := d.Pool.Query(ctx, fmt.Sprintf(`SELECT DISTINCT split_part(%[2]s, '.', 2) FROM %[1]s WHERE %[2]s IS NOT NULL`, c.table, c.column))
		if err != nil {
			return nil, err
		}
		ids, err := pgx.CollectRows(rows, pgx.RowTo[string])
		if err != nil {
			return nil, err
		}
		for _, id := range ids {
			seen[strings.TrimSpace(id)] = true
		}
	}
	out := []string{}
	for id := range seen {
		out = append(out, id)
	}
	slices.Sort(out)
	return out, nil
}
