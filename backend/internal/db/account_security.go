package db

// What keeps an account, and what is encrypted for it, safe from one open
// session, one lost thing or one failed request:
//
//   - a signed-in person proves again who they are (ConfirmAccount) before
//     anything that could take the account away;
//   - the account key is only ever sealed again, never replaced: everything
//     here that writes a password writes the key's new seal in the same
//     statement, and refuses another key;
//   - a first password seals nothing, so nobody who made one can open what
//     belongs to the person;
//   - a second factor is replaced only once the new one works.

import (
	"context"
	"crypto/subtle"
	"errors"
	"time"

	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"

	"avikeep/internal/keyring"
)

var (
	// ErrAccountChanged: the account is no longer what the caller checked (the
	// password was changed meanwhile, say). Nothing was written.
	ErrAccountChanged = errors.New("the account changed meanwhile")
	// ErrCodeUsed: the authenticator code is right, but it was used before.
	ErrCodeUsed = errors.New("that code was used already")
	// ErrNoAccountKey: the account has no key yet.
	ErrNoAccountKey = errors.New("the account has no key yet")
	// ErrAccountKeyMismatch: the sealed key is not this account's key. Storing
	// it would leave everything encrypted for the person unreadable.
	ErrAccountKeyMismatch = errors.New("that is not this account's key")
	// ErrRecoveryKeyWrong: not this account's recovery key.
	ErrRecoveryKeyWrong = errors.New("not this account's recovery key")
	// ErrRecoveryKeySetPassword: the recovery key already replaced the password
	// and no second factor was proven since, so it cannot remove that one too.
	ErrRecoveryKeySetPassword = errors.New("the recovery key already replaced the password")
)

// SealedKey is an account key, sealed in the browser under the new password,
// with a one-way value that recognizes it. The key itself never arrives here.
type SealedKey struct {
	Wrapped string
	Check   string
}

// accountRow is what the functions below decide on, read under a lock.
type accountRow struct {
	passwordHash, wrappedKey, keyCheck, recoveryVerifier, lockedKey string
	secondFactor, mustChange, passwordSetByRecovery                 bool // secondFactor: an authenticator app or a passkey
}

func lockAccount(ctx context.Context, tx pgx.Tx, id uuid.UUID) (*accountRow, error) {
	r := &accountRow{}
	return r, notFound(tx.QueryRow(ctx, `
		SELECT password_hash, COALESCE(password_wrapped_master_key, ''), COALESCE(master_key_check, ''), COALESCE(recovery_verifier, ''),
		       COALESCE(locked_master_key, ''), totp_enabled OR EXISTS (SELECT 1 FROM webauthn_credentials c WHERE c.user_id = users.id),
		       must_change_password, password_set_by_recovery
		  FROM users WHERE id = $1 FOR NO KEY UPDATE`, id).
		Scan(&r.passwordHash, &r.wrappedKey, &r.keyCheck, &r.recoveryVerifier, &r.lockedKey, &r.secondFactor, &r.mustChange, &r.passwordSetByRecovery))
}

func same(a, b string) bool { return subtle.ConstantTimeCompare([]byte(a), []byte(b)) == 1 }

// sameKey refuses a key other than the account's.
func (r *accountRow) sameKey(check string) error {
	if r.keyCheck == "" {
		return ErrNoAccountKey
	}
	if !same(r.keyCheck, check) {
		return ErrAccountKeyMismatch
	}
	return nil
}

func (r *accountRow) recoveryKeyIs(verifier string) bool {
	return r.recoveryVerifier != "" && same(r.recoveryVerifier, verifier)
}

// setPassword writes a password the person chose and the account key sealed
// under it, in one statement: they can never disagree.
func setPassword(ctx context.Context, tx pgx.Tx, id uuid.UUID, p Password, key SealedKey, byRecovery bool) error {
	_, err := tx.Exec(ctx, `
		UPDATE users SET password_hash = $2, password_salt = $3, password_iterations = $4,
		       password_wrapped_master_key = $5, master_key_check = $6, must_change_password = false, password_expires_at = NULL,
		       locked_master_key = NULL, locked_password_hash = NULL, locked_salt = NULL, locked_iterations = NULL,
		       password_set_by_recovery = $7, updated_at = now()
		 WHERE id = $1`, id, p.Hash, p.Salt, p.Iterations, key.Wrapped, key.Check, byRecovery)
	return err
}

// ── Proving who you are, inside a session ───────────────────────────────────

// CredentialAttempt is what a check of somebody's credentials may use.
type CredentialAttempt struct {
	// BackupCode reports whether the account has this backup code (by hash),
	// and uses it up when spend is set.
	BackupCode func(codeHash string, spend bool) (bool, error)
}

// CheckStatus is how a counted check ended.
type CheckStatus int

const (
	CheckOK CheckStatus = iota
	CheckWrong
	CheckResting // too many wrong ones; the check did not run
)

// CheckOutcome reports a counted check.
type CheckOutcome struct {
	Status     CheckStatus
	Failures   int
	RetryAfter time.Duration
}

// lockGuard makes sure the account's guard row exists and holds it for the
// rest of tx.
func lockGuard(ctx context.Context, tx pgx.Tx, id uuid.UUID) error {
	if _, err := tx.Exec(ctx, `INSERT INTO account_guard (user_id) VALUES ($1) ON CONFLICT (user_id) DO NOTHING`, id); err != nil {
		return err
	}
	_, err := tx.Exec(ctx, `SELECT 1 FROM account_guard WHERE user_id = $1 FOR UPDATE`, id)
	return err
}

// countedCheck runs one check of the account's credentials by somebody who is
// already signed in, under the guard row: guesses sent in parallel are counted
// one by one, and after says how long the check then rests. A right answer
// clears the count unless keepCount is set (a code alone proves no password).
// The caller commits tx for every outcome, or the wrong ones would not count.
func countedCheck(ctx context.Context, tx pgx.Tx, id uuid.UUID,
	check func() (ok bool, totpStep int64, err error), after func(failures int) time.Duration, keepCount bool,
) (*CheckOutcome, error) {
	if err := lockGuard(ctx, tx, id); err != nil {
		return nil, err
	}
	var failures int
	var rest *float64
	var lastStep int64
	if err := tx.QueryRow(ctx, `
		SELECT g.reauth_failures, EXTRACT(EPOCH FROM g.reauth_locked_until - now())::float8, u.totp_last_step
		  FROM account_guard g JOIN users u ON u.id = g.user_id WHERE g.user_id = $1`, id).Scan(&failures, &rest, &lastStep); err != nil {
		return nil, err
	}
	if rest != nil && *rest > 0 {
		return &CheckOutcome{Status: CheckResting, Failures: failures, RetryAfter: time.Duration(*rest * float64(time.Second))}, nil
	}
	ok, step, err := check()
	if err != nil {
		return nil, err
	}
	if step > 0 && step <= lastStep {
		return nil, ErrCodeUsed // no guess, and nothing is said about the password
	}
	if !ok {
		failures++
		wait := after(failures)
		_, err := tx.Exec(ctx, `
			UPDATE account_guard SET reauth_failures = $2, updated_at = now(),
			       reauth_locked_until = CASE WHEN $3::float8 > 0 THEN now() + make_interval(secs => $3) END
			 WHERE user_id = $1`, id, failures, seconds(wait))
		return &CheckOutcome{Status: CheckWrong, Failures: failures, RetryAfter: wait}, err
	}
	if step > 0 {
		if err := spendCode(ctx, tx, id, step); err != nil {
			return nil, err
		}
	}
	_, err = tx.Exec(ctx, `
		UPDATE account_guard SET updated_at = now(),
		       reauth_failures = CASE WHEN $2 THEN reauth_failures ELSE 0 END,
		       reauth_locked_until = CASE WHEN $2 THEN reauth_locked_until END
		 WHERE user_id = $1`, id, keepCount)
	return &CheckOutcome{Status: CheckOK}, err
}

// ConfirmAccount runs one counted check of the person's credentials and, when
// it passes, notes on their session that they have just proved who they are.
func (d *DB) ConfirmAccount(ctx context.Context, who Actor,
	check func(CredentialAttempt) (ok bool, totpStep int64, err error), after func(failures int) time.Duration,
) (*CheckOutcome, error) {
	var out *CheckOutcome
	err := d.tx(ctx, func(tx pgx.Tx) error {
		var err error
		out, err = countedCheck(ctx, tx, who.ID, func() (bool, int64, error) {
			return check(CredentialAttempt{BackupCode: func(codeHash string, spend bool) (bool, error) {
				if spend {
					return spendBackupCode(ctx, tx, who.ID, codeHash)
				}
				var ok bool
				err := tx.QueryRow(ctx, `SELECT EXISTS (SELECT 1 FROM mfa_backup_codes WHERE user_id = $1 AND code_hash = $2)`, who.ID, codeHash).Scan(&ok)
				return ok, err
			}})
		}, after, false)
		if err != nil || out.Status == CheckResting {
			return err
		}
		if out.Status == CheckWrong {
			return d.record(ctx, tx, who, Event{Action: "confirm.failed", Result: Failure, Details: map[string]any{"failures": out.Failures}})
		}
		_, err = tx.Exec(ctx, `UPDATE sessions SET reauthenticated_at = now() WHERE id = $1 AND user_id = $2`, who.SessionID, who.ID)
		return err
	})
	return out, err
}

// MarkConfirmed notes that the person has just proved who they are by other
// means, a passkey for example.
func (d *DB) MarkConfirmed(ctx context.Context, who Actor) error {
	return one(d.Pool.Exec(ctx, `UPDATE sessions SET reauthenticated_at = now() WHERE id = $1 AND user_id = $2`, who.SessionID, who.ID))
}

// ── Passwords ───────────────────────────────────────────────────────────────

// RehashPassword replaces the hash of a password with a stronger hash of the
// same one, unless the password was changed meanwhile.
func (d *DB) RehashPassword(ctx context.Context, id uuid.UUID, checkedHash, newHash string) error {
	_, err := d.Pool.Exec(ctx, `UPDATE users SET password_hash = $3, updated_at = now() WHERE id = $1 AND password_hash = $2`, id, checkedHash, newHash)
	return err
}

// ChangePassword sets a new password together with the account key sealed
// under it, and ends every other session. checkedHash is the hash the current
// password was checked against.
func (d *DB) ChangePassword(ctx context.Context, who Actor, checkedHash string, p Password, key SealedKey) error {
	return d.tx(ctx, func(tx pgx.Tx) error {
		r, err := lockAccount(ctx, tx, who.ID)
		if err != nil {
			return err
		}
		if r.mustChange || r.passwordHash != checkedHash {
			return ErrAccountChanged
		}
		if err := r.sameKey(key.Check); err != nil {
			return err
		}
		if err := setPassword(ctx, tx, who.ID, p, key, false); err != nil {
			return err
		}
		if err := endSessions(ctx, tx, who.ID, who.SessionID); err != nil {
			return err
		}
		return d.record(ctx, tx, who, Event{Action: "password.changed"})
	})
}

// ResetPassword gives a person a new first password, made in the browser of
// an administrator. The account key stays sealed as it was: only the old
// password or the recovery key opens it, not the administrator.
func (d *DB) ResetPassword(ctx context.Context, who Actor, id uuid.UUID, p Password, ttl time.Duration) error {
	return d.manage(ctx, who, id, func(tx pgx.Tx, u *User) (Event, error) {
		_, err := tx.Exec(ctx, `
			UPDATE users SET
			       locked_master_key    = COALESCE(password_wrapped_master_key, locked_master_key),
			       locked_password_hash = CASE WHEN password_wrapped_master_key IS NULL THEN locked_password_hash ELSE password_hash END,
			       locked_salt          = CASE WHEN password_wrapped_master_key IS NULL THEN locked_salt ELSE password_salt END,
			       locked_iterations    = CASE WHEN password_wrapped_master_key IS NULL THEN locked_iterations ELSE password_iterations END,
			       password_wrapped_master_key = NULL, password_set_by_recovery = false,
			       password_hash = $2, password_salt = $3, password_iterations = $4,
			       must_change_password = true, password_expires_at = now() + make_interval(secs => $5), updated_at = now()
			 WHERE id = $1`, id, p.Hash, p.Salt, p.Iterations, seconds(ttl))
		if err != nil {
			return Event{}, err
		}
		return personEvent("password.reset", u, nil), endSessions(ctx, tx, id, uuid.Nil)
	})
}

// LockedKey is the account key of somebody whose password an administrator
// reset, as the old password sealed it.
type LockedKey struct {
	Password Password // the old one
	Wrapped  string
	Check    string
}

// GetLockedKey returns it, or ErrNotFound. Wrapped may leave the server only
// after the old password was checked.
func (d *DB) GetLockedKey(ctx context.Context, id uuid.UUID) (*LockedKey, error) {
	k := &LockedKey{}
	return k, notFound(d.Pool.QueryRow(ctx, `
		SELECT locked_password_hash, locked_salt, locked_iterations, locked_master_key, master_key_check
		  FROM users WHERE id = $1 AND locked_master_key IS NOT NULL`, id).
		Scan(&k.Password.Hash, &k.Password.Salt, &k.Password.Iterations, &k.Wrapped, &k.Check))
}

// SetOwnPassword replaces a first password with the one the person chose, and
// stores the account key sealed under it: a new key for a new account, the
// same one after a reset. With startOver the person gives up what was
// encrypted for them and begins with a new key.
func (d *DB) SetOwnPassword(ctx context.Context, who Actor, checkedHash string, p Password, key SealedKey, startOver bool) error {
	return d.tx(ctx, func(tx pgx.Tx) error {
		r, err := lockAccount(ctx, tx, who.ID)
		if err != nil {
			return err
		}
		if !r.mustChange || r.passwordHash != checkedHash {
			return ErrAccountChanged
		}
		details := map[string]any{}
		switch {
		case r.keyCheck == "":
		case startOver:
			if same(r.keyCheck, key.Check) {
				return ErrAccountChanged
			}
			if details["deleted"], err = forgetEncrypted(ctx, tx, who.ID); err != nil {
				return err
			}
		default:
			if err := r.sameKey(key.Check); err != nil {
				return err
			}
		}
		if err := setPassword(ctx, tx, who.ID, p, key, false); err != nil {
			return err
		}
		if err := endSessions(ctx, tx, who.ID, who.SessionID); err != nil {
			return err
		}
		return d.record(ctx, tx, who, Event{Action: "password.first_set", Details: details})
	})
}

// forgetEncrypted deletes everything that only the person's account key
// opens, and says how much that was.
func forgetEncrypted(ctx context.Context, tx pgx.Tx, id uuid.UUID) (map[string]int64, error) {
	if _, err := tx.Exec(ctx, `UPDATE users SET recovery_verifier = NULL, recovery_wrapped_master_key = NULL, recovery_key_set_at = NULL WHERE id = $1`, id); err != nil {
		return nil, err
	}
	if _, err := tx.Exec(ctx, `UPDATE webauthn_credentials SET prf_wrapped_master_key = NULL WHERE user_id = $1`, id); err != nil {
		return nil, err
	}
	out := map[string]int64{}
	var err error
	if out["confidential_spaces"], err = leaveVaultSpaces(ctx, tx, id); err != nil {
		return nil, err
	}
	for _, s := range []struct{ name, sql string }{
		{"", `DELETE FROM vault_identities WHERE user_id = $1`},
		{"vault_items", `DELETE FROM vault_items WHERE user_id = $1`},
		{"", `DELETE FROM vault_folders WHERE user_id = $1`},
		{"", `DELETE FROM vault_sessions WHERE user_id = $1`},
		{"", `DELETE FROM vault_keyrings WHERE user_id = $1`},
		{"documents", `DELETE FROM workspace_documents WHERE user_id = $1`},
		{"", `DELETE FROM workspace_folders WHERE user_id = $1`},
		{"shared_documents", `DELETE FROM workspace_document_grants WHERE recipient_id = $1`},
		{"", `DELETE FROM user_key_pins WHERE owner_id = $1`},
		{"", `DELETE FROM user_identity_keys WHERE user_id = $1`},
		{"ai_conversations", `DELETE FROM ai_conversations WHERE user_id = $1`},
		{"backup_snapshots", `DELETE FROM backup_snapshots WHERE user_id = $1`},
		{"", `DELETE FROM backup_packs WHERE user_id = $1`},
		{"", `DELETE FROM backup_plans WHERE user_id = $1`},
	} {
		tag, err := tx.Exec(ctx, s.sql, id)
		if err != nil {
			return nil, err
		}
		if s.name != "" {
			out[s.name] = tag.RowsAffected()
		}
	}
	return out, nil
}

// ── The recovery key ────────────────────────────────────────────────────────

// SetRecoveryKey stores what belongs to a new recovery key: the verifier of
// its proof and the account key sealed under it. It reports whether an
// earlier recovery key was replaced, which then opens nothing.
func (d *DB) SetRecoveryKey(ctx context.Context, who Actor, verifier, wrapped, keyCheck string) (replaced bool, err error) {
	err = d.tx(ctx, func(tx pgx.Tx) error {
		r, err := lockAccount(ctx, tx, who.ID)
		if err != nil {
			return err
		}
		if r.wrappedKey == "" {
			return ErrNoAccountKey
		}
		if err := r.sameKey(keyCheck); err != nil {
			return err
		}
		replaced = r.recoveryVerifier != ""
		if _, err := tx.Exec(ctx, `
			UPDATE users SET recovery_verifier = $2, recovery_wrapped_master_key = $3, recovery_key_set_at = now(), updated_at = now()
			 WHERE id = $1`, who.ID, verifier, wrapped); err != nil {
			return err
		}
		return d.record(ctx, tx, who, Event{Action: "recovery_key.set", Details: map[string]any{"replaced": replaced}})
	})
	return replaced, err
}

// RecoveryMaterial is what the server holds for somebody who comes with their
// recovery key.
type RecoveryMaterial struct {
	User     User
	Verifier string
	Wrapped  string // the account key, sealed under the recovery key
}

// GetRecoveryMaterial finds it by address; ErrNotFound when no account has the
// address or the account has no recovery key.
func (d *DB) GetRecoveryMaterial(ctx context.Context, email string) (*RecoveryMaterial, error) {
	return d.recoveryMaterial(ctx, `u.email = $1`, NormalizeEmail(email))
}

// GetRecoveryMaterialByID finds it for somebody who is signed in.
func (d *DB) GetRecoveryMaterialByID(ctx context.Context, id uuid.UUID) (*RecoveryMaterial, error) {
	return d.recoveryMaterial(ctx, `u.id = $1`, id)
}

func (d *DB) recoveryMaterial(ctx context.Context, where string, arg any) (*RecoveryMaterial, error) {
	m := &RecoveryMaterial{}
	return m, notFound(d.Pool.QueryRow(ctx, `SELECT `+userCols+`, u.recovery_verifier, u.recovery_wrapped_master_key
		FROM users u WHERE u.recovery_verifier IS NOT NULL AND `+where, arg).Scan(append(m.User.fields(), &m.Verifier, &m.Wrapped)...))
}

// ResetPasswordWithRecoveryKey sets a new password for somebody who proved to
// hold the recovery key, with the account key sealed under it, and ends every
// session. The recovery key keeps working. With two-factor on, signing in
// still takes the second factor.
func (d *DB) ResetPasswordWithRecoveryKey(ctx context.Context, who Actor, verifier string, p Password, key SealedKey) error {
	return d.tx(ctx, func(tx pgx.Tx) error {
		r, err := lockAccount(ctx, tx, who.ID)
		if err != nil {
			return err
		}
		if !r.recoveryKeyIs(verifier) {
			return ErrRecoveryKeyWrong
		}
		if err := r.sameKey(key.Check); err != nil {
			return err
		}
		if err := setPassword(ctx, tx, who.ID, p, key, r.secondFactor); err != nil {
			return err
		}
		if err := endSessions(ctx, tx, who.ID, uuid.Nil); err != nil {
			return err
		}
		return d.record(ctx, tx, who, Event{Action: "password.recovered"})
	})
}

// ── Two-factor sign-in ──────────────────────────────────────────────────────

// SetPendingTOTP keeps a new authenticator secret until a code from it is
// entered. The one in use, if any, keeps working.
func (d *DB) SetPendingTOTP(ctx context.Context, id uuid.UUID, secret string) error {
	return one(d.Pool.Exec(ctx, `UPDATE users SET totp_pending = $2, totp_pending_at = now() WHERE id = $1`,
		id, d.Ring.Seal(keyring.Secrets, []byte(secret), bindTOTP(id.String())...)))
}

func (d *DB) pendingTOTP(ctx context.Context, q querier, id uuid.UUID, maxAge time.Duration, lock string) (string, error) {
	var sealed string
	if err := q.QueryRow(ctx, `
		SELECT CASE WHEN totp_pending_at > now() - make_interval(secs => $2) THEN COALESCE(totp_pending, '') ELSE '' END
		  FROM users WHERE id = $1`+lock, id, seconds(maxAge)).Scan(&sealed); err != nil || sealed == "" {
		return "", notFound(err)
	}
	secret, err := d.Ring.Open(keyring.Secrets, sealed, bindTOTP(id.String())...)
	return string(secret), err
}

// GetPendingTOTP returns the secret that waits for its first code, "" when
// there is none or it is older than maxAge.
func (d *DB) GetPendingTOTP(ctx context.Context, id uuid.UUID, maxAge time.Duration) (string, error) {
	return d.pendingTOTP(ctx, d.Pool, id, maxAge, "")
}

// ActivateTOTP puts the pending secret, whose code the caller checked, into
// use together with new backup codes: two-factor is never on without them.
// The session that did it counts as two-factor from now on.
func (d *DB) ActivateTOTP(ctx context.Context, who Actor, checkedSecret string, maxAge time.Duration, backupCodeHashes []string) error {
	return d.tx(ctx, func(tx pgx.Tx) error {
		secret, err := d.pendingTOTP(ctx, tx, who.ID, maxAge, ` FOR NO KEY UPDATE`)
		if err != nil {
			return err
		}
		if secret == "" || !same(secret, checkedSecret) {
			return ErrAccountChanged
		}
		var replaced bool
		if err := tx.QueryRow(ctx, `SELECT totp_enabled FROM users WHERE id = $1`, who.ID).Scan(&replaced); err != nil {
			return err
		}
		// Both columns bind the secret to the same owner, so it moves sealed.
		if _, err := tx.Exec(ctx, `
			UPDATE users SET totp_secret = totp_pending, totp_enabled = true, totp_pending = NULL, totp_pending_at = NULL,
			       password_set_by_recovery = false, updated_at = now() WHERE id = $1`, who.ID); err != nil {
			return err
		}
		if err := replaceBackupCodes(ctx, tx, who.ID, backupCodeHashes); err != nil {
			return err
		}
		if _, err := tx.Exec(ctx, `UPDATE sessions SET second_factor = true WHERE id = $1 AND user_id = $2`, who.SessionID, who.ID); err != nil {
			return err
		}
		return d.record(ctx, tx, who, Event{Action: "2fa.enabled", Details: map[string]any{"replaced": replaced}})
	})
}

// SpendCode uses up the authenticator code of one 30-second step. Each works
// once, wherever it is entered: signing in, confirming who one is, opening the
// Vault. ErrCodeUsed: that step or a later one was used before.
func (d *DB) SpendCode(ctx context.Context, id uuid.UUID, step int64) error {
	return spendCode(ctx, d.Pool, id, step)
}

func spendCode(ctx context.Context, q querier, id uuid.UUID, step int64) error {
	tag, err := q.Exec(ctx, `UPDATE users SET totp_last_step = $2 WHERE id = $1 AND totp_last_step < $2`, id, step)
	if err == nil && tag.RowsAffected() == 0 {
		return ErrCodeUsed
	}
	return err
}

// DisableTOTP turns two-factor off and removes its backup codes.
func (d *DB) DisableTOTP(ctx context.Context, who Actor) error {
	return d.tx(ctx, func(tx pgx.Tx) error {
		if err := clearTOTP(ctx, tx, who.ID); err != nil {
			return err
		}
		return d.record(ctx, tx, who, Event{Action: "2fa.disabled"})
	})
}

func clearTOTP(ctx context.Context, tx pgx.Tx, id uuid.UUID) error {
	if _, err := tx.Exec(ctx, `
		UPDATE users SET totp_enabled = false, totp_secret = NULL, totp_pending = NULL, totp_pending_at = NULL,
		       password_set_by_recovery = false, updated_at = now() WHERE id = $1`, id); err != nil {
		return err
	}
	// A Vault that asks for a code goes by its PIN alone from now on, and asks
	// again as soon as there is an authenticator (VaultKeyring.AsksForCode).
	//
	// A session that was opened with a code has no second factor behind it any
	// more; one that was opened with a passkey still has.
	if _, err := tx.Exec(ctx, `UPDATE sessions SET second_factor = false WHERE user_id = $1 AND passkey_id IS NULL`, id); err != nil {
		return err
	}
	_, err := tx.Exec(ctx, `DELETE FROM mfa_backup_codes WHERE user_id = $1`, id)
	return err
}

// removeSecondFactor is for a lost phone: two-factor off, no backup codes, no
// passkeys (they were probably on that phone), every session over. The
// password, the recovery key and all content stay.
func removeSecondFactor(ctx context.Context, tx pgx.Tx, id uuid.UUID) error {
	if err := clearTOTP(ctx, tx, id); err != nil {
		return err
	}
	if _, err := tx.Exec(ctx, `DELETE FROM webauthn_credentials WHERE user_id = $1`, id); err != nil {
		return err
	}
	return endSessions(ctx, tx, id, uuid.Nil)
}

// RemoveSecondFactor does that for somebody else, as an administrator or with
// the server's command.
func (d *DB) RemoveSecondFactor(ctx context.Context, who Actor, id uuid.UUID) error {
	by := "administrator"
	if who == Operator {
		by = "command"
	}
	return d.manage(ctx, who, id, func(tx pgx.Tx, u *User) (Event, error) {
		return personEvent("2fa.removed", u, map[string]any{"by": by}), removeSecondFactor(ctx, tx, id)
	})
}

// RemoveSecondFactorWithRecoveryKey does it for the person themselves, who
// proved to hold the recovery key. It is refused while that same key is what
// replaced the password: one recovery key stands in for one lost thing.
func (d *DB) RemoveSecondFactorWithRecoveryKey(ctx context.Context, who Actor, verifier string) error {
	return d.tx(ctx, func(tx pgx.Tx) error {
		r, err := lockAccount(ctx, tx, who.ID)
		if err != nil {
			return err
		}
		if !r.recoveryKeyIs(verifier) {
			return ErrRecoveryKeyWrong
		}
		if r.passwordSetByRecovery {
			return ErrRecoveryKeySetPassword
		}
		if err := removeSecondFactor(ctx, tx, who.ID); err != nil {
			return err
		}
		return d.record(ctx, tx, who, Event{Action: "2fa.removed", TargetType: "person", TargetID: who.ID.String(), TargetLabel: who.Email,
			Details: map[string]any{"by": "recovery_key"}})
	})
}

func replaceBackupCodes(ctx context.Context, tx pgx.Tx, id uuid.UUID, hashes []string) error {
	if _, err := tx.Exec(ctx, `DELETE FROM mfa_backup_codes WHERE user_id = $1`, id); err != nil {
		return err
	}
	_, err := tx.Exec(ctx, `INSERT INTO mfa_backup_codes (user_id, code_hash) SELECT $1, unnest($2::text[])`, id, hashes)
	return err
}

// ReplaceBackupCodes makes earlier backup codes useless.
func (d *DB) ReplaceBackupCodes(ctx context.Context, who Actor, hashes []string) error {
	return d.tx(ctx, func(tx pgx.Tx) error {
		if err := replaceBackupCodes(ctx, tx, who.ID, hashes); err != nil {
			return err
		}
		return d.record(ctx, tx, who, Event{Action: "2fa.backup_codes_renewed"})
	})
}

// CountBackupCodes returns how many codes are left.
func (d *DB) CountBackupCodes(ctx context.Context, id uuid.UUID) (n int, err error) {
	err = d.Pool.QueryRow(ctx, `SELECT count(*) FROM mfa_backup_codes WHERE user_id = $1`, id).Scan(&n)
	return n, err
}

func spendBackupCode(ctx context.Context, q querier, id uuid.UUID, codeHash string) (bool, error) {
	tag, err := q.Exec(ctx, `DELETE FROM mfa_backup_codes WHERE user_id = $1 AND code_hash = $2`, id, codeHash)
	return tag.RowsAffected() == 1, err
}

// SpendBackupCode uses up a backup code; false when there is no such code.
func (d *DB) SpendBackupCode(ctx context.Context, id uuid.UUID, codeHash string) (bool, error) {
	return spendBackupCode(ctx, d.Pool, id, codeHash)
}
