package db

import (
	"context"
	"time"

	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"
)

// Passkey is a key pair on somebody's device that signs them in. The server
// has only the public half.
type Passkey struct {
	ID              uuid.UUID
	UserID          uuid.UUID
	CredentialID    []byte
	PublicKey       []byte
	AttestationType string
	AAGUID          []byte
	Transport       []string
	// SignCount only ever grows on a real device; one that does not is a sign
	// of a copy. Locked is set when that happened: the passkey stays refused
	// until its owner removes it.
	SignCount  int64
	Locked     bool
	Name       string
	CreatedAt  time.Time
	LastUsedAt *time.Time
	// KeyCapable: the device can derive a secret ("PRF") that unlocks the
	// account key. WrappedKey is that key, sealed in the browser under the
	// secret, when the person linked the passkey for it.
	KeyCapable     bool
	WrappedKey     []byte
	BackupEligible bool
	BackupState    bool
}

const selectPasskey = `
	SELECT id, user_id, credential_id, public_key, attestation_type, aaguid, transport, sign_count, clone_warning, COALESCE(name, ''),
	       created_at, last_used_at, prf_supported, prf_wrapped_master_key, backup_eligible, backup_state FROM webauthn_credentials `

func passkeyEvent(action string, id uuid.UUID, name string) Event {
	return Event{Action: action, TargetType: "passkey", TargetID: id.String(), TargetLabel: name}
}

// AddPasskey stores a passkey the person just registered, unless they have
// most already (ErrTooMany).
func (d *DB) AddPasskey(ctx context.Context, who Actor, p Passkey, most int) (*Passkey, error) {
	var out *Passkey
	err := d.tx(ctx, func(tx pgx.Tx) error {
		if err := lockGuard(ctx, tx, who.ID); err != nil {
			return err
		}
		var n int
		if err := tx.QueryRow(ctx, `SELECT count(*) FROM webauthn_credentials WHERE user_id = $1`, who.ID).Scan(&n); err != nil {
			return err
		}
		if n >= most {
			return ErrTooMany
		}
		id := uuid.New()
		if _, err := tx.Exec(ctx, `
			INSERT INTO webauthn_credentials (id, user_id, credential_id, public_key, attestation_type, aaguid, transport, sign_count, name, prf_supported, backup_eligible, backup_state)
			VALUES ($1, $2, $3, $4, $5, $6, $7, $8, nullif($9, ''), $10, $11, $12)`,
			id, who.ID, p.CredentialID, p.PublicKey, p.AttestationType, p.AAGUID, append([]string{}, p.Transport...), p.SignCount, p.Name, p.KeyCapable,
			p.BackupEligible, p.BackupState); err != nil {
			if violates(err, "") {
				return ErrIDTaken
			}
			return err
		}
		var err error
		if out, err = single[Passkey](ctx, tx, selectPasskey+`WHERE id = $1`, id); err != nil {
			return err
		}
		return d.record(ctx, tx, who, passkeyEvent("passkey.added", id, p.Name))
	})
	return out, err
}

// ListPasskeys returns a person's passkeys, the oldest first.
func (d *DB) ListPasskeys(ctx context.Context, user uuid.UUID) ([]Passkey, error) {
	return many[Passkey](ctx, d.Pool, selectPasskey+`WHERE user_id = $1 ORDER BY created_at, id`, user)
}

// GetPasskey returns one of a person's passkeys.
func (d *DB) GetPasskey(ctx context.Context, user, id uuid.UUID) (*Passkey, error) {
	return single[Passkey](ctx, d.Pool, selectPasskey+`WHERE id = $1 AND user_id = $2`, id, user)
}

// PasskeyUsed stores what a verified answer of the device reported. The
// counter never goes down, so two sign-ins at the same moment cannot lower
// it. A locked passkey stays as it is.
func (d *DB) PasskeyUsed(ctx context.Context, id uuid.UUID, signCount uint32, backupState bool) error {
	_, err := d.Pool.Exec(ctx, `
		UPDATE webauthn_credentials SET sign_count = GREATEST(sign_count, $2), last_used_at = now(), backup_state = $3
		 WHERE id = $1 AND NOT clone_warning`, id, int64(signCount), backupState)
	return err
}

// LockPasskey refuses a passkey from now on: its counter did not move on, so
// somebody may have copied it. Any session it opened may be theirs, so all of
// them end.
func (d *DB) LockPasskey(ctx context.Context, who Actor, user, id uuid.UUID) error {
	return d.tx(ctx, func(tx pgx.Tx) error {
		var name string
		if err := tx.QueryRow(ctx, `UPDATE webauthn_credentials SET clone_warning = true WHERE id = $1 AND user_id = $2 RETURNING COALESCE(name, '')`, id, user).Scan(&name); err != nil {
			return notFound(err)
		}
		if err := endPasskeySessions(ctx, tx, id, uuid.Nil); err != nil {
			return err
		}
		return d.record(ctx, tx, who, passkeyEvent("passkey.locked", id, name))
	})
}

// LinkPasskey stores the account key as the browser sealed it under the
// passkey's secret.
func (d *DB) LinkPasskey(ctx context.Context, who Actor, id uuid.UUID, wrapped []byte) error {
	return d.tx(ctx, func(tx pgx.Tx) error {
		var name string
		if err := tx.QueryRow(ctx, `
			UPDATE webauthn_credentials SET prf_wrapped_master_key = $3 WHERE id = $1 AND user_id = $2 AND prf_supported AND NOT clone_warning
			RETURNING COALESCE(name, '')`, id, who.ID, wrapped).Scan(&name); err != nil {
			return notFound(err)
		}
		return d.record(ctx, tx, who, passkeyEvent("passkey.linked", id, name))
	})
}

// RemovePasskey deletes one of the person's passkeys, and signs out where it
// was used: that is what somebody who lost a device expects.
func (d *DB) RemovePasskey(ctx context.Context, who Actor, id uuid.UUID) error {
	return d.tx(ctx, func(tx pgx.Tx) error {
		// Before the passkey: afterwards nothing says which sessions were its.
		if err := one(tx.Exec(ctx, `SELECT 1 FROM webauthn_credentials WHERE id = $1 AND user_id = $2 FOR UPDATE`, id, who.ID)); err != nil {
			return err
		}
		if err := endPasskeySessions(ctx, tx, id, who.SessionID); err != nil {
			return err
		}
		var name string
		if err := tx.QueryRow(ctx, `DELETE FROM webauthn_credentials WHERE id = $1 AND user_id = $2 RETURNING COALESCE(name, '')`, id, who.ID).Scan(&name); err != nil {
			return notFound(err)
		}
		return d.record(ctx, tx, who, passkeyEvent("passkey.removed", id, name))
	})
}
