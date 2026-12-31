package db

import (
	"context"
	"errors"
	"time"

	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"

	"avikeep/internal/company"
)

// ErrAlreadySetUp: the server has an account already. Setup happens once, and
// the first request to get there wins.
var ErrAlreadySetUp = errors.New("this server already has an account")

// setupLock is held while the first account is made. (4711001 is the lock
// that keeps an owner, in 001_init.sql.)
const setupLock int64 = 4711002

// HasAnyUser reports whether the server has at least one account.
func (d *DB) HasAnyUser(ctx context.Context) (exists bool, err error) {
	err = d.Pool.QueryRow(ctx, `SELECT EXISTS (SELECT 1 FROM users)`).Scan(&exists)
	return exists, err
}

// FirstOwner is what setup needs to make the server's first account. With a
// Key the person chose the password themselves; without one it is a first
// password that works for PasswordTTL.
type FirstOwner struct {
	CompanyName string
	Email       string
	FullName    string
	Password    Password
	Key         *SealedKey
	PasswordTTL time.Duration
}

// CreateFirstOwner makes the first account and names the company. Of two
// requests that arrive together, one makes an account and the other gets
// ErrAlreadySetUp.
func (d *DB) CreateFirstOwner(ctx context.Context, who Actor, f FirstOwner) (*User, error) {
	var u *User
	err := d.tx(ctx, func(tx pgx.Tx) error {
		if _, err := tx.Exec(ctx, `SELECT pg_advisory_xact_lock($1)`, setupLock); err != nil {
			return err
		}
		var exists bool
		if err := tx.QueryRow(ctx, `SELECT EXISTS (SELECT 1 FROM users)`).Scan(&exists); err != nil {
			return err
		}
		if exists {
			return ErrAlreadySetUp
		}
		var wrapped, check *string
		if f.Key != nil {
			wrapped, check = &f.Key.Wrapped, &f.Key.Check
		}
		var id uuid.UUID
		if err := tx.QueryRow(ctx, `
			INSERT INTO users (email, full_name, role, password_hash, password_salt, password_iterations,
			                   password_wrapped_master_key, master_key_check, must_change_password, password_expires_at)
			VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $7::text IS NULL, CASE WHEN $7::text IS NULL THEN now() + make_interval(secs => $9) END)
			RETURNING id`, NormalizeEmail(f.Email), f.FullName, company.Owner, f.Password.Hash, f.Password.Salt, f.Password.Iterations,
			wrapped, check, seconds(f.PasswordTTL)).Scan(&id); err != nil {
			return err
		}
		if err := createPersonalSpace(ctx, tx, id, nil, false); err != nil {
			return err
		}
		if f.CompanyName != "" {
			if _, err := tx.Exec(ctx, `UPDATE company SET name = $1, updated_at = now()`, f.CompanyName); err != nil {
				return err
			}
		}
		var err error
		if u, err = getUser(ctx, tx, `u.id = $1`, id); err != nil {
			return err
		}
		return d.record(ctx, tx, who, personEvent("server.set_up", u, map[string]any{"company": f.CompanyName}))
	})
	return u, err
}
