package db

import (
	"context"
	"errors"
	"time"

	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"
)

// Changing the address of an account. The new address waits in email_changes
// until the code sent to it is entered. Until then the account signs in with
// the address it has, and the new one is not reserved: whoever confirms an
// address first gets it.

const (
	// EmailChangeTTL is how long a change waits, counted from its last code.
	EmailChangeTTL = 24 * time.Hour
	// EmailChangeCodeTTL is how long one code works.
	EmailChangeCodeTTL = 10 * time.Minute
	// EmailChangeResendAfter is the wait between two codes for one address.
	EmailChangeResendAfter = time.Minute
	// This many wrong codes use a code up, and a new one has to be sent.
	emailChangeMaxAttempts = 8
)

// EmailChange is a change of address that waits for its code.
type EmailChange struct {
	NewEmail   string
	CodeHash   string
	CodeUsable bool // neither expired nor used up by wrong codes
	ExpiresAt  time.Time
	ResendIn   time.Duration // until another code may be sent to this address
}

// GetEmailChange returns the change the account waits to confirm, or nil.
func (d *DB) GetEmailChange(ctx context.Context, user uuid.UUID) (*EmailChange, error) {
	var ch EmailChange
	var sentAgo float64
	err := d.Pool.QueryRow(ctx, `
		SELECT new_email, code_hash, attempts < $2 AND code_expires_at > now(), expires_at, EXTRACT(EPOCH FROM now() - last_sent_at)::float8
		  FROM email_changes WHERE user_id = $1 AND expires_at > now()`, user, emailChangeMaxAttempts).
		Scan(&ch.NewEmail, &ch.CodeHash, &ch.CodeUsable, &ch.ExpiresAt, &sentAgo)
	if errors.Is(err, pgx.ErrNoRows) {
		return nil, nil
	}
	if err != nil {
		return nil, err
	}
	ch.ResendIn = max(0, EmailChangeResendAfter-time.Duration(sentAgo*float64(time.Second)))
	return &ch, nil
}

// StartEmailChange makes newEmail the address the account waits to confirm, in
// place of one it waited for before.
func (d *DB) StartEmailChange(ctx context.Context, who Actor, newEmail, codeHash string) error {
	return d.tx(ctx, func(tx pgx.Tx) error {
		if _, err := tx.Exec(ctx, `
			INSERT INTO email_changes (user_id, new_email, code_hash, code_expires_at, expires_at)
			VALUES ($1, $2, $3, now() + $4::interval, now() + $5::interval)
			ON CONFLICT (user_id) DO UPDATE
			   SET new_email = EXCLUDED.new_email, code_hash = EXCLUDED.code_hash, code_expires_at = EXCLUDED.code_expires_at,
			       expires_at = EXCLUDED.expires_at, attempts = 0, last_sent_at = now()`,
			who.ID, newEmail, codeHash, EmailChangeCodeTTL, EmailChangeTTL); err != nil {
			return err
		}
		return d.record(ctx, tx, who, Event{Action: "email.change_requested", Details: map[string]any{"to": newEmail}})
	})
}

// RenewEmailChangeCode replaces the code of the change that waits for
// newEmail. It reports false when no such change waits any more.
func (d *DB) RenewEmailChangeCode(ctx context.Context, user uuid.UUID, newEmail, codeHash string) (bool, error) {
	tag, err := d.Pool.Exec(ctx, `
		UPDATE email_changes SET code_hash = $3, code_expires_at = now() + $4::interval, expires_at = now() + $5::interval,
		       attempts = 0, last_sent_at = now()
		 WHERE user_id = $1 AND new_email = $2 AND expires_at > now()`, user, newEmail, codeHash, EmailChangeCodeTTL, EmailChangeTTL)
	return tag.RowsAffected() == 1, err
}

// CancelEmailChange drops the change that waits; false when there was none.
func (d *DB) CancelEmailChange(ctx context.Context, who Actor) (bool, error) {
	found := false
	err := d.tx(ctx, func(tx pgx.Tx) error {
		var newEmail string
		err := tx.QueryRow(ctx, `DELETE FROM email_changes WHERE user_id = $1 RETURNING new_email`, who.ID).Scan(&newEmail)
		if errors.Is(err, pgx.ErrNoRows) {
			return nil
		}
		if err != nil {
			return err
		}
		found = true
		return d.record(ctx, tx, who, Event{Action: "email.change_cancelled", Details: map[string]any{"to": newEmail}})
	})
	return found, err
}

var (
	ErrNoEmailChange        = errors.New("no change of address is waiting")
	ErrEmailChangeWrongCode = errors.New("wrong or expired code")
)

// ConfirmEmailChange gives the account its new address when codeHash is the
// hash of the code that was sent there. It returns both addresses.
//
// The row stays locked from the comparison to the end, so guesses made at the
// same time are counted one by one, and a code is good for one change only.
func (d *DB) ConfirmEmailChange(ctx context.Context, who Actor, codeHash string) (oldEmail, newEmail string, err error) {
	refused := error(nil) // an answer that still has something to commit
	err = d.tx(ctx, func(tx pgx.Tx) error {
		var wantHash string
		var usable bool
		err := tx.QueryRow(ctx, `
			SELECT new_email, code_hash, attempts < $2 AND code_expires_at > now()
			  FROM email_changes WHERE user_id = $1 AND expires_at > now() FOR UPDATE`, who.ID, emailChangeMaxAttempts).
			Scan(&newEmail, &wantHash, &usable)
		if errors.Is(err, pgx.ErrNoRows) {
			return ErrNoEmailChange
		}
		if err != nil {
			return err
		}
		if !usable || !same(wantHash, codeHash) {
			refused = ErrEmailChangeWrongCode
			_, err := tx.Exec(ctx, `UPDATE email_changes SET attempts = attempts + 1 WHERE user_id = $1`, who.ID)
			return err
		}
		if _, err := tx.Exec(ctx, `DELETE FROM email_changes WHERE user_id = $1`, who.ID); err != nil {
			return err
		}
		if err := tx.QueryRow(ctx, `SELECT email FROM users WHERE id = $1 FOR UPDATE`, who.ID).Scan(&oldEmail); err != nil {
			return err
		}
		// A savepoint: when somebody else has the address by now, this change
		// can never succeed and only its removal stays.
		err = pgx.BeginFunc(ctx, tx, func(sp pgx.Tx) error {
			_, err := sp.Exec(ctx, `UPDATE users SET email = $2, updated_at = now() WHERE id = $1`, who.ID, newEmail)
			return err
		})
		if violates(err, "") {
			refused = ErrEmailTaken
			return nil
		}
		if err != nil {
			return err
		}
		return d.record(ctx, tx, who, Event{Action: "email.changed", Details: map[string]any{"from": oldEmail, "to": newEmail}})
	})
	if err == nil {
		err = refused
	}
	if err != nil {
		return "", "", err
	}
	return oldEmail, newEmail, nil
}

// EmailTaken reports whether an account other than user has the address.
func (d *DB) EmailTaken(ctx context.Context, email string, user uuid.UUID) (taken bool, err error) {
	err = d.Pool.QueryRow(ctx, `SELECT EXISTS (SELECT 1 FROM users WHERE email = $1 AND id <> $2)`, NormalizeEmail(email), user).Scan(&taken)
	return taken, err
}

// DeleteExpiredEmailChanges removes changes nobody confirmed in time.
func (d *DB) DeleteExpiredEmailChanges(ctx context.Context) (int64, error) {
	tag, err := d.Pool.Exec(ctx, `DELETE FROM email_changes WHERE expires_at <= now()`)
	return tag.RowsAffected(), err
}
