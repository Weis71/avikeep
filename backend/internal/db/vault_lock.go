package db

// The lock of the personal Vault. The rules (how long a wrong PIN rests, how
// codes are checked) live in internal/vaultlock and the encryption in the
// browser; this file keeps the state consistent: every counter is read and
// written under a row lock, every change of several rows is one transaction.
//
// The browser derives a proof from the PIN. The database holds only a sealed
// hash of it, and a random share that is released after a right proof and
// without which the PIN opens nothing. Both are sealed under the server's
// key, so a copy of the database cannot test a single guess.

import (
	"context"
	"crypto/sha256"
	"crypto/subtle"
	"errors"
	"time"

	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"

	"avikeep/internal/keyring"
	"avikeep/internal/vaultlock"
)

var (
	// ErrNoVault: the person has not set up their Vault yet.
	ErrNoVault = errors.New("there is no vault yet")
	// ErrVaultExists: the person has one already.
	ErrVaultExists = errors.New("there is a vault already")
	// ErrVaultGrant: no unused, unexpired permission to set a new PIN matches.
	ErrVaultGrant = errors.New("confirm the password again")
	// ErrVaultNotFresh: this needs the PIN typed a moment ago.
	ErrVaultNotFresh = errors.New("enter the PIN again first")
	// ErrNoSecondFactor: the account has no two-factor sign-in.
	ErrNoSecondFactor = errors.New("two-factor sign-in is off")
)

// VaultKeyring is a Vault's lock, as its owner may see it, and the two sealed
// copies of its key.
type VaultKeyring struct {
	PINSalt         []byte
	PINIterations   int
	KeyPINWrap      string
	KeyAccountWrap  string
	Failures        int
	RestsFor        time.Duration
	PINDisabled     bool
	AutolockMinutes int
	LockOnHide      bool
	RequireCode     bool // the owner's choice
	AccountTOTP     bool // whether the account has two-factor sign-in

	verifier, share, totpSecret string // sealed
}

// AsksForCode reports whether opening takes an authenticator code. Without
// two-factor sign-in on the account there is none to ask for.
func (k *VaultKeyring) AsksForCode() bool { return k.RequireCode && k.AccountTOTP }

func getVaultKeyring(ctx context.Context, q querier, user uuid.UUID, lock string) (*VaultKeyring, error) {
	k := &VaultKeyring{}
	var rests float64
	err := q.QueryRow(ctx, `
		SELECT k.pin_salt, k.pin_iterations, k.key_pin_wrap, k.key_account_wrap, k.pin_failures,
		       GREATEST(COALESCE(EXTRACT(EPOCH FROM k.pin_locked_until - now()), 0), 0)::float8, k.pin_disabled, k.autolock_minutes, k.lock_on_hide,
		       k.require_totp, u.totp_enabled, k.pin_verifier, k.pin_share, COALESCE(u.totp_secret, '')
		  FROM vault_keyrings k JOIN users u ON u.id = k.user_id WHERE k.user_id = $1`+lock, user).
		Scan(&k.PINSalt, &k.PINIterations, &k.KeyPINWrap, &k.KeyAccountWrap, &k.Failures, &rests, &k.PINDisabled, &k.AutolockMinutes, &k.LockOnHide,
			&k.RequireCode, &k.AccountTOTP, &k.verifier, &k.share, &k.totpSecret)
	if errors.Is(err, pgx.ErrNoRows) {
		return nil, ErrNoVault
	}
	k.RestsFor = time.Duration(rests * float64(time.Second))
	return k, err
}

// GetVaultKeyring returns a person's keyring, or ErrNoVault.
func (d *DB) GetVaultKeyring(ctx context.Context, user uuid.UUID) (*VaultKeyring, error) {
	return getVaultKeyring(ctx, d.Pool, user, "")
}

// checkCode checks an authenticator code against the sealed secret.
func (d *DB) checkCode(user uuid.UUID, sealed, code string) (step int64, ok bool, err error) {
	secret, err := d.Ring.Open(keyring.Secrets, sealed, bindTOTP(user.String())...)
	if err != nil {
		return 0, false, err
	}
	step, ok = vaultlock.CheckTOTP(string(secret), code, time.Now())
	return step, ok, nil
}

// ── A new PIN ───────────────────────────────────────────────────────────────

// VaultPIN is everything a new PIN changes, as the browser made it.
type VaultPIN struct {
	Salt       []byte
	Iterations int
	Proof      []byte
	Share      []byte
	KeyPINWrap string // the Vault's key, sealed under PIN and share
}

func (d *DB) sealPIN(user uuid.UUID, p VaultPIN) (verifier, share string) {
	sum := sha256.Sum256(p.Proof)
	return d.Ring.Seal(keyring.VaultPIN, sum[:], bindPINVerifier(user.String())...),
		d.Ring.Seal(keyring.VaultPIN, p.Share, bindPINShare(user.String())...)
}

// NewVaultSession is an opened Vault in one browser. ReplaceHash, when set, is
// the cookie that browser already had; that older session ends.
type NewVaultSession struct {
	TokenHash   []byte
	ReplaceHash []byte
	Fresh       time.Duration
	Lifetime    time.Duration
}

// CreateVault sets up a Vault with its first PIN and opens it.
func (d *DB) CreateVault(ctx context.Context, who Actor, p VaultPIN, keyAccountWrap string, s NewVaultSession) error {
	return d.tx(ctx, func(tx pgx.Tx) error {
		verifier, share := d.sealPIN(who.ID, p)
		tag, err := tx.Exec(ctx, `
			INSERT INTO vault_keyrings (user_id, pin_salt, pin_iterations, pin_verifier, pin_share, key_pin_wrap, key_account_wrap)
			VALUES ($1, $2, $3, $4, $5, $6, $7) ON CONFLICT (user_id) DO NOTHING`, who.ID, p.Salt, p.Iterations, verifier, share, p.KeyPINWrap, keyAccountWrap)
		if err != nil {
			return err
		}
		if tag.RowsAffected() == 0 {
			return ErrVaultExists
		}
		if err := openVaultSession(ctx, tx, who, s); err != nil {
			return err
		}
		return d.record(ctx, tx, who, Event{Action: "vault.created"})
	})
}

func (d *DB) setVaultPIN(ctx context.Context, tx pgx.Tx, user uuid.UUID, p VaultPIN) error {
	verifier, share := d.sealPIN(user, p)
	tag, err := tx.Exec(ctx, `
		UPDATE vault_keyrings SET pin_salt = $2, pin_iterations = $3, pin_verifier = $4, pin_share = $5, key_pin_wrap = $6,
		       pin_failures = 0, pin_locked_until = NULL, pin_disabled = false, pin_changed_at = now(), updated_at = now()
		 WHERE user_id = $1`, user, p.Salt, p.Iterations, verifier, share, p.KeyPINWrap)
	if err == nil && tag.RowsAffected() == 0 {
		return ErrNoVault
	}
	return err
}

// ChangeVaultPIN replaces the PIN from an open Vault and closes it everywhere
// else.
func (d *DB) ChangeVaultPIN(ctx context.Context, who Actor, keepSession uuid.UUID, p VaultPIN) error {
	return d.tx(ctx, func(tx pgx.Tx) error {
		if err := d.setVaultPIN(ctx, tx, who.ID, p); err != nil {
			return err
		}
		if _, err := tx.Exec(ctx, `DELETE FROM vault_sessions WHERE user_id = $1 AND id <> $2`, who.ID, keepSession); err != nil {
			return err
		}
		return d.record(ctx, tx, who, Event{Action: "vault.pin_changed"})
	})
}

// GrantVaultReset runs one counted check of the account's credentials. When
// it passes it stores a permission, usable once and only in this session, to
// set a new PIN.
func (d *DB) GrantVaultReset(ctx context.Context, who Actor, grantHash []byte, ttl time.Duration,
	check func() (ok bool, totpStep int64, err error),
) (*CheckOutcome, error) {
	var out *CheckOutcome
	err := d.tx(ctx, func(tx pgx.Tx) error {
		var err error
		if out, err = countedCheck(ctx, tx, who.ID, check, vaultlock.AfterReauthFailure, false); err != nil || out.Status == CheckResting {
			return err
		}
		if out.Status == CheckWrong {
			return d.record(ctx, tx, who, Event{Action: "confirm.failed", Result: Failure, Details: map[string]any{"failures": out.Failures, "for": "vault"}})
		}
		_, err = tx.Exec(ctx, `
			UPDATE account_guard SET grant_hash = $2, grant_login_session = $3, grant_expires_at = now() + make_interval(secs => $4)
			 WHERE user_id = $1`, who.ID, grantHash, who.SessionID, seconds(ttl))
		return err
	})
	return out, err
}

// ResetVaultPIN replaces a forgotten PIN: it uses up the permission, closes
// the Vault everywhere and opens it here.
func (d *DB) ResetVaultPIN(ctx context.Context, who Actor, grantHash []byte, p VaultPIN, s NewVaultSession) error {
	return d.tx(ctx, func(tx pgx.Tx) error {
		// The keyring before the guard, as everywhere: two requests of the
		// same person never wait for each other.
		if _, err := getVaultKeyring(ctx, tx, who.ID, ` FOR UPDATE OF k`); err != nil {
			return err
		}
		tag, err := tx.Exec(ctx, `
			UPDATE account_guard SET grant_hash = NULL, grant_login_session = NULL, grant_expires_at = NULL, updated_at = now()
			 WHERE user_id = $1 AND grant_login_session = $2 AND grant_hash = $3 AND grant_expires_at > now()`, who.ID, who.SessionID, grantHash)
		if err != nil {
			return err
		}
		if tag.RowsAffected() != 1 {
			return ErrVaultGrant
		}
		if err := d.setVaultPIN(ctx, tx, who.ID, p); err != nil {
			return err
		}
		if _, err := tx.Exec(ctx, `DELETE FROM vault_sessions WHERE user_id = $1`, who.ID); err != nil {
			return err
		}
		if err := openVaultSession(ctx, tx, who, s); err != nil {
			return err
		}
		return d.record(ctx, tx, who, Event{Action: "vault.pin_reset"})
	})
}

// ── Opening and closing ─────────────────────────────────────────────────────

// UnlockStatus is how an attempt to open the Vault ended.
type UnlockStatus int

const (
	Unlocked UnlockStatus = iota
	WrongPIN
	PINResting
	PINDisabled
	CodeMissing
)

// Unlock reports an attempt. Failures counts it.
type Unlock struct {
	Status     UnlockStatus
	Failures   int
	RetryAfter time.Duration
	Disabled   bool // this failure switched the PIN off
	Share      []byte
	Keyring    *VaultKeyring
}

// UnlockVault checks a PIN (and an authenticator code where the Vault asks
// for one) while holding the keyring, so guesses sent in parallel are decided
// one at a time against the true count. A PIN that rests or is disabled is
// not checked. When all is right the Vault opens in this browser.
func (d *DB) UnlockVault(ctx context.Context, who Actor, proof []byte, code string, s NewVaultSession) (*Unlock, error) {
	var out *Unlock
	err := d.tx(ctx, func(tx pgx.Tx) error {
		k, err := getVaultKeyring(ctx, tx, who.ID, ` FOR UPDATE OF k`)
		if err != nil {
			return err
		}
		out = &Unlock{Keyring: k, Failures: k.Failures}
		switch {
		case k.PINDisabled:
			out.Status, out.Disabled = PINDisabled, true
			return nil
		case k.RestsFor > 0:
			out.Status, out.RetryAfter = PINResting, k.RestsFor
			return nil
		case k.AsksForCode() && code == "":
			out.Status = CodeMissing // not a guess, so not counted
			return nil
		}
		share, err := d.Ring.Open(keyring.VaultPIN, k.share, bindPINShare(who.ID.String())...)
		if err != nil {
			return err
		}
		want, err := d.Ring.Open(keyring.VaultPIN, k.verifier, bindPINVerifier(who.ID.String())...)
		if err != nil {
			return err
		}
		// Both factors are always checked, so neither the answer nor the time
		// it takes says which one was wrong.
		got := sha256.Sum256(proof)
		pinOK := subtle.ConstantTimeCompare(got[:], want) == 1
		codeOK, step := true, int64(0)
		if k.AsksForCode() {
			var last int64
			if err := tx.QueryRow(ctx, `SELECT totp_last_step FROM users WHERE id = $1`, who.ID).Scan(&last); err != nil {
				return err
			}
			if step, codeOK, err = d.checkCode(who.ID, k.totpSecret, code); err != nil {
				return err
			}
			if codeOK && step <= last {
				return ErrCodeUsed // no guess, and nothing is said about the PIN
			}
		}
		if !pinOK || !codeOK {
			out.Status, out.Failures = WrongPIN, k.Failures+1
			out.RetryAfter, out.Disabled = vaultlock.AfterPinFailure(out.Failures)
			if _, err := tx.Exec(ctx, `
				UPDATE vault_keyrings SET pin_failures = $2, pin_disabled = $4, updated_at = now(),
				       pin_locked_until = CASE WHEN $3::float8 > 0 THEN now() + make_interval(secs => $3) END
				 WHERE user_id = $1`, who.ID, out.Failures, seconds(out.RetryAfter), out.Disabled); err != nil {
				return err
			}
			return d.record(ctx, tx, who, Event{Action: "vault.unlock_failed", Result: Failure,
				Details: map[string]any{"failures": out.Failures, "disabled": out.Disabled}})
		}
		if _, err := tx.Exec(ctx, `UPDATE vault_keyrings SET pin_failures = 0, pin_locked_until = NULL, updated_at = now() WHERE user_id = $1`, who.ID); err != nil {
			return err
		}
		if step > 0 {
			if err := spendCode(ctx, tx, who.ID, step); err != nil {
				return err
			}
		}
		if err := openVaultSession(ctx, tx, who, s); err != nil {
			return err
		}
		out.Status, out.Failures, out.Share = Unlocked, 0, share
		return d.record(ctx, tx, who, Event{Action: "vault.unlocked"})
	})
	if err != nil {
		return nil, err
	}
	return out, nil
}

// maxVaultSessions is how many browsers may have the Vault of one person open;
// the oldest closes first.
const maxVaultSessions = 20

func openVaultSession(ctx context.Context, tx pgx.Tx, who Actor, s NewVaultSession) error {
	if _, err := tx.Exec(ctx, `DELETE FROM vault_sessions WHERE user_id = $1 AND (expires_at <= now() OR token_hash = $2)`, who.ID, s.ReplaceHash); err != nil {
		return err
	}
	if _, err := tx.Exec(ctx, `
		INSERT INTO vault_sessions (user_id, login_session_id, token_hash, fresh_until, expires_at)
		VALUES ($1, $2, $3, now() + make_interval(secs => $4), now() + make_interval(secs => $5))`,
		who.ID, who.SessionID, s.TokenHash, seconds(s.Fresh), seconds(s.Lifetime)); err != nil {
		return err
	}
	_, err := tx.Exec(ctx, `
		DELETE FROM vault_sessions WHERE id IN (SELECT id FROM vault_sessions WHERE user_id = $1 ORDER BY created_at DESC, id OFFSET $2)`, who.ID, maxVaultSessions)
	return err
}

// VaultSession is an open Vault. Fresh: the PIN was typed a moment ago.
type VaultSession struct {
	ID    uuid.UUID
	Fresh bool
}

// TouchVaultSession accepts an open Vault only for the person and the sign-in
// it was opened with, and only while it was used within the auto-lock time;
// this use counts. nil means locked.
func (d *DB) TouchVaultSession(ctx context.Context, who Actor, tokenHash []byte) (*VaultSession, error) {
	s := &VaultSession{}
	err := d.Pool.QueryRow(ctx, `
		UPDATE vault_sessions s SET last_used_at = now() FROM vault_keyrings k
		 WHERE s.token_hash = $3 AND s.user_id = $1 AND s.login_session_id = $2 AND k.user_id = s.user_id
		   AND s.expires_at > now() AND s.last_used_at > now() - make_interval(mins => k.autolock_minutes)
		RETURNING s.id, s.fresh_until > now()`, who.ID, who.SessionID, tokenHash).Scan(&s.ID, &s.Fresh)
	if errors.Is(err, pgx.ErrNoRows) {
		return nil, nil
	}
	return s, err
}

// LockVault closes the Vault in the browser that has this cookie.
func (d *DB) LockVault(ctx context.Context, user uuid.UUID, tokenHash []byte) error {
	_, err := d.Pool.Exec(ctx, `DELETE FROM vault_sessions WHERE user_id = $1 AND token_hash = $2`, user, tokenHash)
	return err
}

// LockVaultEverywhere closes it on every device.
func (d *DB) LockVaultEverywhere(ctx context.Context, who Actor) (n int64, err error) {
	err = d.tx(ctx, func(tx pgx.Tx) error {
		tag, err := tx.Exec(ctx, `DELETE FROM vault_sessions WHERE user_id = $1`, who.ID)
		if err != nil {
			return err
		}
		n = tag.RowsAffected()
		return d.record(ctx, tx, who, Event{Action: "vault.locked_everywhere", Details: map[string]any{"sessions": n}})
	})
	return n, err
}

// DeleteVaultLeftovers removes sessions that ended and permissions that ran
// out.
func (d *DB) DeleteVaultLeftovers(ctx context.Context) error {
	if _, err := d.Pool.Exec(ctx, `
		DELETE FROM vault_sessions s WHERE s.expires_at <= now() OR NOT EXISTS (
			SELECT 1 FROM vault_keyrings k WHERE k.user_id = s.user_id AND s.last_used_at > now() - make_interval(mins => k.autolock_minutes))`); err != nil {
		return err
	}
	_, err := d.Pool.Exec(ctx, `UPDATE account_guard SET grant_hash = NULL, grant_login_session = NULL, grant_expires_at = NULL WHERE grant_expires_at <= now()`)
	return err
}

// ── Settings of the lock ────────────────────────────────────────────────────

// SetVaultAutolock stores when the Vault closes by itself. Keeping it open
// longer than now takes a fresh unlock.
func (d *DB) SetVaultAutolock(ctx context.Context, who Actor, s VaultSession, minutes int, onHide bool) error {
	return d.tx(ctx, func(tx pgx.Tx) error {
		k, err := getVaultKeyring(ctx, tx, who.ID, ` FOR UPDATE OF k`)
		if err != nil {
			return err
		}
		if weaker := minutes > k.AutolockMinutes || (k.LockOnHide && !onHide); weaker && !s.Fresh {
			return ErrVaultNotFresh
		}
		if minutes == k.AutolockMinutes && onHide == k.LockOnHide {
			return nil
		}
		if _, err := tx.Exec(ctx, `UPDATE vault_keyrings SET autolock_minutes = $2, lock_on_hide = $3, updated_at = now() WHERE user_id = $1`, who.ID, minutes, onHide); err != nil {
			return err
		}
		return d.record(ctx, tx, who, Event{Action: "vault.settings_changed", Details: map[string]any{"autolock_minutes": minutes, "lock_on_hide": onHide}})
	})
}

// StopAskingForCode turns the authenticator code for the Vault off, which
// takes a fresh unlock. It reports whether it was on.
func (d *DB) StopAskingForCode(ctx context.Context, who Actor, s VaultSession) (changed bool, err error) {
	if !s.Fresh {
		return false, ErrVaultNotFresh
	}
	err = d.tx(ctx, func(tx pgx.Tx) error {
		tag, err := tx.Exec(ctx, `UPDATE vault_keyrings SET require_totp = false, updated_at = now() WHERE user_id = $1 AND require_totp`, who.ID)
		if changed = tag.RowsAffected() == 1; err != nil || !changed {
			return err
		}
		return d.record(ctx, tx, who, Event{Action: "vault.code_off"})
	})
	return changed, err
}

// AskForCode makes the Vault ask for the authenticator code from now on, once
// a current one is right: an authenticator that does not match cannot lock
// its owner out. That code is used up, and the Vault closes everywhere else,
// where it was opened without one. Wrong codes count with the account's other
// checks; a right one does not clear that count, since it proves no password.
func (d *DB) AskForCode(ctx context.Context, who Actor, s VaultSession, code string) (*CheckOutcome, error) {
	var out *CheckOutcome
	err := d.tx(ctx, func(tx pgx.Tx) error {
		k, err := getVaultKeyring(ctx, tx, who.ID, ` FOR UPDATE OF k`)
		if err != nil {
			return err
		}
		if !k.AccountTOTP {
			return ErrNoSecondFactor
		}
		out, err = countedCheck(ctx, tx, who.ID, func() (bool, int64, error) {
			step, ok, err := d.checkCode(who.ID, k.totpSecret, code)
			return ok, step, err
		}, vaultlock.AfterReauthFailure, true)
		if err != nil || out.Status == CheckResting {
			return err
		}
		if out.Status == CheckWrong {
			return d.record(ctx, tx, who, Event{Action: "confirm.failed", Result: Failure, Details: map[string]any{"failures": out.Failures, "for": "vault"}})
		}
		if _, err := tx.Exec(ctx, `UPDATE vault_keyrings SET require_totp = true, updated_at = now() WHERE user_id = $1`, who.ID); err != nil {
			return err
		}
		if _, err := tx.Exec(ctx, `DELETE FROM vault_sessions WHERE user_id = $1 AND id <> $2`, who.ID, s.ID); err != nil {
			return err
		}
		return d.record(ctx, tx, who, Event{Action: "vault.code_on"})
	})
	return out, err
}
