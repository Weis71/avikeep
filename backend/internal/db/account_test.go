package db_test

import (
	"errors"
	"sync"
	"testing"
	"time"

	"github.com/google/uuid"

	"avikeep/internal/company"
	"avikeep/internal/db"
	"avikeep/internal/dbtest"
)

// check returns a comparison that counts how often it ran.
func check(ok bool, runs *int) func(db.CredentialAttempt) (bool, int64, error) {
	return func(db.CredentialAttempt) (bool, int64, error) { *runs++; return ok, 0, nil }
}

func restsAfterThree(failures int) time.Duration {
	if failures < 3 {
		return 0
	}
	return time.Minute
}

func TestConfirmingWhoYouAreIsCounted(t *testing.T) {
	w := newWorld(t)
	w.exec(`UPDATE sessions SET reauthenticated_at = NULL`)
	runs := 0
	for i := 1; i <= 2; i++ {
		out, err := w.d.ConfirmAccount(w.ctx, w.owner, check(false, &runs), restsAfterThree)
		w.ok(err)
		if out.Status != db.CheckWrong || out.Failures != i || out.RetryAfter != 0 {
			t.Fatalf("attempt %d: %+v", i, out)
		}
	}
	// Many at once: only one more is checked, the others find it resting.
	var wg sync.WaitGroup
	var mu sync.Mutex
	statuses := map[db.CheckStatus]int{}
	for range 8 {
		wg.Go(func() {
			out, err := w.d.ConfirmAccount(w.ctx, w.owner, func(db.CredentialAttempt) (bool, int64, error) {
				mu.Lock()
				defer mu.Unlock()
				runs++
				return false, 0, nil
			}, restsAfterThree)
			if err != nil {
				t.Error(err)
				return
			}
			mu.Lock()
			statuses[out.Status]++
			mu.Unlock()
		})
	}
	wg.Wait()
	if runs != 3 || statuses[db.CheckWrong] != 1 || statuses[db.CheckResting] != 7 {
		t.Fatalf("%d checks ran, %v", runs, statuses)
	}
	// Resting: even the right answer is not looked at.
	out, err := w.d.ConfirmAccount(w.ctx, w.owner, check(true, &runs), restsAfterThree)
	w.ok(err)
	if out.Status != db.CheckResting || runs != 3 || out.RetryAfter < 50*time.Second {
		t.Fatalf("%+v after %d runs", out, runs)
	}
	w.logged("confirm.failed", 3)
	proven := func() *time.Duration {
		s, err := w.d.SignedSessions(w.ctx, []uuid.UUID{w.owner.SessionID})
		w.ok(err)
		return s[w.owner.SessionID].ProvenAgo
	}
	if proven() != nil {
		t.Fatal("the session counts as proven")
	}
	w.exec(`UPDATE account_guard SET reauth_locked_until = now()`)
	if out, err = w.d.ConfirmAccount(w.ctx, w.owner, check(true, &runs), restsAfterThree); err != nil || out.Status != db.CheckOK {
		t.Fatalf("%+v, %v", out, err)
	}
	if ago := proven(); ago == nil || *ago > time.Minute {
		t.Fatalf("proven %v ago", ago)
	}
	if n := value[int](w, `SELECT reauth_failures FROM account_guard`); n != 0 {
		t.Errorf("%d failures are left", n)
	}
	w.consistent()
}

func TestPasswordChange(t *testing.T) {
	w := newWorld(t)
	mia := w.member("mia")
	in, err := w.d.GetSignInByID(w.ctx, mia.ID)
	w.ok(err)
	keyCheck := value[string](w, `SELECT master_key_check FROM users WHERE id = $1`, mia.ID)
	other := dbtest.SignIn(t, w.d, &in.User)
	next, sealed := dbtest.Password(), db.SealedKey{Wrapped: "k2.new", Check: keyCheck}

	w.fails(db.ErrAccountChanged, w.d.ChangePassword(w.ctx, mia, "another hash", next, sealed))
	w.fails(db.ErrAccountKeyMismatch, w.d.ChangePassword(w.ctx, mia, in.Password.Hash, next, dbtest.Key()))
	if now, err := w.d.GetSignInByID(w.ctx, mia.ID); err != nil || now.Password != in.Password || now.WrappedKey != in.WrappedKey {
		t.Fatalf("a refused change changed something: %+v, %v", now, err)
	}
	w.ok(w.d.ChangePassword(w.ctx, mia, in.Password.Hash, next, sealed))
	now, err := w.d.GetSignInByID(w.ctx, mia.ID)
	w.ok(err)
	if now.Password != next || now.WrappedKey != "k2.new" {
		t.Errorf("got %+v", now)
	}
	alive, err := w.d.SignedSessions(w.ctx, []uuid.UUID{mia.SessionID, other.SessionID})
	w.ok(err)
	if alive[mia.SessionID] == nil || alive[other.SessionID] != nil {
		t.Error("the change has to end every session but this one")
	}
	// A sign-in that was checked against the old password a moment ago.
	_, err = w.d.StartSession(w.ctx, mia, hash("x"), db.Proven{How: "password", PasswordHash: in.Password.Hash})
	w.fails(db.ErrAccountChanged, err)
	_, err = w.d.StartSession(w.ctx, mia, hash("x"), db.Proven{How: "password", PasswordHash: next.Hash})
	w.ok(err)
	// Replacing the stored hash (stronger settings) does nothing when the
	// password changed meanwhile.
	w.ok(w.d.RehashPassword(w.ctx, mia.ID, in.Password.Hash, "rehashed old"))
	if now, err := w.d.GetSignInByID(w.ctx, mia.ID); err != nil || now.Password.Hash != next.Hash {
		t.Errorf("the old password came back: %v", err)
	}
	w.logged("password.changed", 1)
	w.consistent()
}

func TestResetPasswordKeepsTheKeyLocked(t *testing.T) {
	w := newWorld(t)
	admin, mia := w.person(company.Admin, "ada"), w.member("mia")
	old, err := w.d.GetSignInByID(w.ctx, mia.ID)
	w.ok(err)
	keyCheck := value[string](w, `SELECT master_key_check FROM users WHERE id = $1`, mia.ID)
	first := dbtest.Password()
	w.fails(db.ErrNotAllowed, w.d.ResetPassword(w.ctx, admin, w.owner.ID, first, time.Hour))
	w.ok(w.d.ResetPassword(w.ctx, admin, mia.ID, first, time.Hour))

	now, err := w.d.GetSignInByID(w.ctx, mia.ID)
	w.ok(err)
	if !now.MustChangePassword || !now.KeyLocked || now.WrappedKey != "" || now.Password != first || now.PasswordExpiresAt == nil {
		t.Fatalf("got %+v", now)
	}
	if n := value[int](w, `SELECT count(*) FROM sessions WHERE user_id = $1`, mia.ID); n != 0 {
		t.Errorf("%d sessions stayed", n)
	}
	locked, err := w.d.GetLockedKey(w.ctx, mia.ID)
	w.ok(err)
	if locked.Password != old.Password || locked.Wrapped != old.WrappedKey || locked.Check != keyCheck {
		t.Errorf("got %+v", locked)
	}
	// A second reset must not lock the key under the first one.
	second := dbtest.Password()
	w.ok(w.d.ResetPassword(w.ctx, admin, mia.ID, second, time.Hour))
	if again, err := w.d.GetLockedKey(w.ctx, mia.ID); err != nil || *again != *locked {
		t.Fatalf("the locked key changed: %+v, %v", again, err)
	}
	mia = dbtest.SignIn(t, w.d, &now.User)
	// The person brings the key back with the old password; a new key would
	// leave everything encrypted for them unreadable, so it is refused.
	own := dbtest.Password()
	w.fails(db.ErrAccountChanged, w.d.SetOwnPassword(w.ctx, mia, first.Hash, own, db.SealedKey{Wrapped: "k2.x", Check: keyCheck}, false))
	w.fails(db.ErrAccountKeyMismatch, w.d.SetOwnPassword(w.ctx, mia, second.Hash, own, dbtest.Key(), false))
	w.ok(w.d.SetOwnPassword(w.ctx, mia, second.Hash, own, db.SealedKey{Wrapped: "k2.x", Check: keyCheck}, false))
	now, err = w.d.GetSignInByID(w.ctx, mia.ID)
	w.ok(err)
	if now.MustChangePassword || now.KeyLocked || now.WrappedKey != "k2.x" || now.PasswordExpiresAt != nil {
		t.Errorf("got %+v", now)
	}
	_, err = w.d.GetLockedKey(w.ctx, mia.ID)
	w.fails(db.ErrNotFound, err)
	w.fails(db.ErrAccountChanged, w.d.SetOwnPassword(w.ctx, mia, own.Hash, dbtest.Password(), db.SealedKey{Check: keyCheck}, false))
	w.consistent()
}

func TestStartingOverGivesUpWhatWasEncrypted(t *testing.T) {
	w := newWorld(t)
	mia, tom := w.member("mia"), w.member("tom")
	home := w.personal(mia)
	file := w.upload(mia, home, nil, "a.txt", "hello")
	fillEncrypted(w, mia, tom)
	first := dbtest.Password()
	w.ok(w.d.ResetPassword(w.ctx, w.owner, mia.ID, first, time.Hour))
	u, err := w.d.GetUser(w.ctx, mia.ID)
	w.ok(err)
	mia = dbtest.SignIn(t, w.d, u)
	oldCheck := value[string](w, `SELECT master_key_check FROM users WHERE id = $1`, mia.ID)
	w.fails(db.ErrAccountChanged, w.d.SetOwnPassword(w.ctx, mia, first.Hash, dbtest.Password(), db.SealedKey{Wrapped: "k2.x", Check: oldCheck}, true))
	key := dbtest.Key()
	w.ok(w.d.SetOwnPassword(w.ctx, mia, first.Hash, dbtest.Password(), key, true))
	for _, table := range []string{"vault_items", "vault_folders", "vault_keyrings", "vault_sessions", "vault_identities", "vault_space_members", "workspace_documents", "workspace_folders", "user_identity_keys",
		"ai_conversations", "backup_plans", "backup_packs", "backup_snapshots"} {
		if n := value[int](w, `SELECT count(*) FROM `+table+` WHERE user_id = $1`, mia.ID); n != 0 {
			t.Errorf("%d rows stayed in %s", n, table)
		}
	}
	if n := value[int](w, `SELECT count(*) FROM users WHERE id = $1 AND recovery_verifier IS NULL AND master_key_check = $2`, mia.ID, key.Check); n != 1 {
		t.Error("the old recovery key still opens something")
	}
	// Standard Storage is not encrypted for the person and stays; so does
	// what others own.
	if _, err := w.d.GetItem(w.ctx, mia, file.ID); err != nil {
		t.Error("a file was lost:", err)
	}
	if n := value[int](w, `SELECT count(*) FROM workspace_documents WHERE user_id = $1`, tom.ID); n != 1 {
		t.Error("somebody else's document was lost")
	}
	w.consistent()
}

func TestRecoveryKey(t *testing.T) {
	w := newWorld(t)
	mia := w.member("mia")
	keyCheck := value[string](w, `SELECT master_key_check FROM users WHERE id = $1`, mia.ID)
	_, err := w.d.GetRecoveryMaterial(w.ctx, mia.Email)
	w.fails(db.ErrNotFound, err)
	_, err = w.d.SetRecoveryKey(w.ctx, mia, "v1", "r1.a", dbtest.Hex(32))
	w.fails(db.ErrAccountKeyMismatch, err)
	replaced, err := w.d.SetRecoveryKey(w.ctx, mia, "v1", "r1.a", keyCheck)
	w.ok(err)
	if replaced {
		t.Error("there was none before")
	}
	replaced, err = w.d.SetRecoveryKey(w.ctx, mia, "v2", "r1.b", keyCheck)
	w.ok(err)
	if !replaced {
		t.Error("the first one was replaced")
	}
	m, err := w.d.GetRecoveryMaterial(w.ctx, " MIA@example.com")
	w.ok(err)
	if m.Verifier != "v2" || m.Wrapped != "r1.b" || m.User.ID != mia.ID {
		t.Errorf("got %+v", m)
	}
	secret := "SECRET"
	w.ok(w.d.SetPendingTOTP(w.ctx, mia.ID, secret))
	w.ok(w.d.ActivateTOTP(w.ctx, mia, secret, time.Hour, []string{"a"}))

	next := dbtest.Password()
	key := db.SealedKey{Wrapped: "k2.new", Check: keyCheck}
	w.fails(db.ErrRecoveryKeyWrong, w.d.ResetPasswordWithRecoveryKey(w.ctx, mia, "v1", next, key))
	w.fails(db.ErrAccountKeyMismatch, w.d.ResetPasswordWithRecoveryKey(w.ctx, mia, "v2", next, dbtest.Key()))
	w.ok(w.d.ResetPasswordWithRecoveryKey(w.ctx, mia, "v2", next, key))
	if n := value[int](w, `SELECT count(*) FROM sessions WHERE user_id = $1`, mia.ID); n != 0 {
		t.Errorf("%d sessions stayed", n)
	}
	// One recovery key replaces one lost thing, not both.
	w.fails(db.ErrRecoveryKeySetPassword, w.d.RemoveSecondFactorWithRecoveryKey(w.ctx, mia, "v2"))
	// A sign-in with the second factor proves that it is not lost.
	_, err = w.d.StartSession(w.ctx, mia, hash("s"), db.Proven{How: "password", PasswordHash: next.Hash, SecondFactor: true})
	w.ok(err)
	w.fails(db.ErrRecoveryKeyWrong, w.d.RemoveSecondFactorWithRecoveryKey(w.ctx, mia, "v1"))
	w.ok(w.d.RemoveSecondFactorWithRecoveryKey(w.ctx, mia, "v2"))
	u, err := w.d.GetUser(w.ctx, mia.ID)
	w.ok(err)
	if u.TOTPEnabled {
		t.Error("two-factor is still on")
	}
	w.consistent()
}

func TestSecondFactor(t *testing.T) {
	w := newWorld(t)
	mia := w.member("mia")
	w.ok(w.d.SetPendingTOTP(w.ctx, mia.ID, "FIRST"))
	if sealed := value[string](w, `SELECT totp_pending FROM users WHERE id = $1`, mia.ID); sealed[:3] != "s1." {
		t.Error("the secret is readable in the database")
	}
	if s, err := w.d.GetPendingTOTP(w.ctx, mia.ID, time.Hour); err != nil || s != "FIRST" {
		t.Fatalf("got %q, %v", s, err)
	}
	w.fails(db.ErrAccountChanged, w.d.ActivateTOTP(w.ctx, mia, "OTHER", time.Hour, nil))
	w.ok(w.d.ActivateTOTP(w.ctx, mia, "FIRST", time.Hour, []string{"a", "b", "c"}))
	in, err := w.d.GetSignIn(w.ctx, mia.Email)
	w.ok(err)
	if in.TOTPSecret != "FIRST" || !in.TOTPEnabled {
		t.Errorf("got %+v", in)
	}
	s, err := w.d.SignedSessions(w.ctx, []uuid.UUID{mia.SessionID})
	w.ok(err)
	if !s[mia.SessionID].SecondFactor {
		t.Error("the session that set it up does not count as two-factor")
	}
	// A new device: the old secret works until the new one is confirmed, and
	// a pending one gets too old.
	w.ok(w.d.SetPendingTOTP(w.ctx, mia.ID, "SECOND"))
	if in, err = w.d.GetSignIn(w.ctx, mia.Email); err != nil || in.TOTPSecret != "FIRST" {
		t.Errorf("got %q, %v", in.TOTPSecret, err)
	}
	w.exec(`UPDATE users SET totp_pending_at = now() - interval '2 hours'`)
	w.fails(db.ErrAccountChanged, w.d.ActivateTOTP(w.ctx, mia, "SECOND", time.Hour, nil))

	for _, c := range []struct {
		step int64
		want bool
	}{{100, true}, {100, false}, {99, false}, {101, true}} {
		if err := w.d.SpendCode(w.ctx, mia.ID, c.step); (err == nil) != c.want || (err != nil && !errors.Is(err, db.ErrCodeUsed)) {
			t.Errorf("step %d: %v", c.step, err)
		}
	}
	// Two sign-ins at once with one backup code: one gets in.
	var wg sync.WaitGroup
	got := make([]bool, 5)
	for i := range got {
		wg.Go(func() { got[i], _ = w.d.SpendBackupCode(w.ctx, mia.ID, "b") })
	}
	wg.Wait()
	used := 0
	for _, ok := range got {
		if ok {
			used++
		}
	}
	if n, err := w.d.CountBackupCodes(w.ctx, mia.ID); used != 1 || n != 2 || err != nil {
		t.Errorf("used %d times, %d left, %v", used, n, err)
	}
	w.ok(w.d.RemoveSecondFactor(w.ctx, w.owner, mia.ID))
	if n := value[int](w, `SELECT count(*) FROM sessions WHERE user_id = $1`, mia.ID); n != 0 {
		t.Errorf("%d sessions stayed", n)
	}
	w.fails(db.ErrNotAllowed, w.d.RemoveSecondFactor(w.ctx, w.owner, w.owner.ID))
	w.consistent()
}

func TestEmailChange(t *testing.T) {
	w := newWorld(t)
	mia, tom := w.member("mia"), w.member("tom")
	w.ok(w.d.StartEmailChange(w.ctx, mia, "new@example.com", "right"))
	w.ok(w.d.StartEmailChange(w.ctx, tom, "new@example.com", "right-too"))
	if u, err := w.d.GetUserByEmail(w.ctx, "mia@example.com"); err != nil || u.ID != mia.ID {
		t.Fatal("the old address has to work until the new one is confirmed:", err)
	}
	for range 8 {
		_, _, err := w.d.ConfirmEmailChange(w.ctx, mia, "wrong")
		w.fails(db.ErrEmailChangeWrongCode, err)
	}
	_, _, err := w.d.ConfirmEmailChange(w.ctx, mia, "right")
	w.fails(db.ErrEmailChangeWrongCode, err) // used up
	if ok, err := w.d.RenewEmailChangeCode(w.ctx, mia.ID, "other@example.com", "x"); err != nil || ok {
		t.Errorf("a code for another address: %v, %v", ok, err)
	}
	if ok, err := w.d.RenewEmailChangeCode(w.ctx, mia.ID, "new@example.com", "fresh"); err != nil || !ok {
		t.Fatalf("got %v, %v", ok, err)
	}
	from, to, err := w.d.ConfirmEmailChange(w.ctx, mia, "fresh")
	w.ok(err)
	if from != "mia@example.com" || to != "new@example.com" {
		t.Errorf("from %s to %s", from, to)
	}
	_, _, err = w.d.ConfirmEmailChange(w.ctx, tom, "right-too")
	w.fails(db.ErrEmailTaken, err)
	if ch, err := w.d.GetEmailChange(w.ctx, tom.ID); err != nil || ch != nil {
		t.Errorf("a change that can never succeed still waits: %+v, %v", ch, err)
	}
	_, _, err = w.d.ConfirmEmailChange(w.ctx, tom, "right-too")
	w.fails(db.ErrNoEmailChange, err)
	w.ok(w.d.StartEmailChange(w.ctx, tom, "third@example.com", "c"))
	if ok, err := w.d.CancelEmailChange(w.ctx, tom); err != nil || !ok {
		t.Errorf("got %v, %v", ok, err)
	}
	if ok, err := w.d.CancelEmailChange(w.ctx, tom); err != nil || ok {
		t.Errorf("again: %v, %v", ok, err)
	}
	w.consistent()
}

func TestSessions(t *testing.T) {
	w := newWorld(t)
	mia, tom := w.member("mia"), w.member("tom")
	token := hash("token")
	id, err := w.d.StartSession(w.ctx, db.Actor{ID: mia.ID, Email: mia.Email, Role: "member", IP: "::ffff:198.51.100.4", UserAgent: "Firefox"}, token, db.Proven{How: "password", SecondFactor: true})
	w.ok(err)
	s, err := w.d.GetSigned(w.ctx, token)
	w.ok(err)
	if s.UserID != mia.ID || s.SessionID != id || !s.SecondFactor || s.Role != company.Member || s.Company.Name != "Example Ltd" || s.HasRecoveryKey || s.ProvenAgo == nil {
		t.Errorf("got %+v", s)
	}
	_, err = w.d.GetSigned(w.ctx, hash("another"))
	w.fails(db.ErrNotFound, err)
	list, err := w.d.ListSessions(w.ctx, mia.ID, 10)
	w.ok(err)
	if len(list) != 2 || list[0].IP != "198.51.100.4" {
		t.Errorf("got %+v", list)
	}
	// Only one's own, unless as an administrator.
	w.fails(db.ErrNotFound, w.d.EndSession(w.ctx, tom, id))
	w.fails(db.ErrNotAllowed, w.d.EndSessionOf(w.ctx, tom, id))
	w.ok(w.d.EndSessionOf(w.ctx, w.owner, id))
	_, err = w.d.GetSigned(w.ctx, token)
	w.fails(db.ErrNotFound, err)

	w.exec(`UPDATE sessions SET last_activity_at = now() - interval '2 minutes', expires_at = now() + interval '1 hour' WHERE id = $1`, mia.SessionID)
	w.ok(w.d.TouchSession(w.ctx, mia.SessionID))
	if !value[bool](w, `SELECT expires_at > now() + interval '13 days' AND last_activity_at > now() - interval '5 seconds' FROM sessions WHERE id = $1`, mia.SessionID) {
		t.Error("use does not keep a session open")
	}
	w.exec(`UPDATE sessions SET last_activity_at = now() - interval '2 minutes', created_at = now() - interval '89 days' WHERE id = $1`, mia.SessionID)
	w.ok(w.d.TouchSession(w.ctx, mia.SessionID))
	if !value[bool](w, `SELECT expires_at < now() + interval '25 hours' FROM sessions WHERE id = $1`, mia.SessionID) {
		t.Error("a session has to end after 90 days")
	}
	w.ok(w.d.SessionTimedOut(w.ctx, mia))
	w.ok(w.d.SessionTimedOut(w.ctx, mia)) // the second request finds nothing to do
	w.logged("session.timed_out", 1)
	w.exec(`UPDATE sessions SET expires_at = now() WHERE id = $1`, tom.SessionID)
	if n, err := w.d.DeleteExpiredSessions(w.ctx); err != nil || n != 1 {
		t.Errorf("removed %d, %v", n, err)
	}
	w.consistent()
}

func TestPasskeys(t *testing.T) {
	w := newWorld(t)
	mia, tom := w.member("mia"), w.member("tom")
	p, err := w.d.AddPasskey(w.ctx, mia, db.Passkey{CredentialID: []byte("c1"), PublicKey: []byte("k"), Transport: []string{"usb"}, SignCount: 5, Name: "Key", KeyCapable: true}, 2)
	w.ok(err)
	if p.SignCount != 5 || p.Name != "Key" || p.Transport[0] != "usb" || p.WrappedKey != nil {
		t.Errorf("got %+v", p)
	}
	_, err = w.d.AddPasskey(w.ctx, tom, db.Passkey{CredentialID: []byte("c1"), PublicKey: []byte("k")}, 2)
	w.fails(db.ErrIDTaken, err)
	// Two at once at the limit: one is refused.
	var wg sync.WaitGroup
	errs := make([]error, 2)
	for i := range errs {
		wg.Go(func() {
			_, errs[i] = w.d.AddPasskey(w.ctx, mia, db.Passkey{CredentialID: []byte("c2" + text(i)), PublicKey: []byte("k")}, 2)
		})
	}
	wg.Wait()
	if n := value[int](w, `SELECT count(*) FROM webauthn_credentials WHERE user_id = $1`, mia.ID); n != 2 {
		t.Errorf("%d passkeys, %v", n, errs)
	}
	w.ok(w.d.PasskeyUsed(w.ctx, p.ID, 9, true))
	w.ok(w.d.PasskeyUsed(w.ctx, p.ID, 7, true)) // an answer that arrives late
	if p, err = w.d.GetPasskey(w.ctx, mia.ID, p.ID); err != nil || p.SignCount != 9 || p.LastUsedAt == nil || !p.BackupState {
		t.Errorf("got %+v, %v", p, err)
	}
	_, err = w.d.GetPasskey(w.ctx, tom.ID, p.ID)
	w.fails(db.ErrNotFound, err)
	w.fails(db.ErrNotFound, w.d.LinkPasskey(w.ctx, tom, p.ID, []byte("x")))
	w.ok(w.d.LinkPasskey(w.ctx, mia, p.ID, []byte("wrapped")))
	w.ok(w.d.LockPasskey(w.ctx, db.Actor{IP: "192.0.2.9"}, mia.ID, p.ID))
	_, err = w.d.StartSession(w.ctx, mia, hash("p"), db.Proven{How: "passkey", Passkey: p.ID, SecondFactor: true})
	w.fails(db.ErrAccountChanged, err)
	w.fails(db.ErrNotFound, w.d.LinkPasskey(w.ctx, mia, p.ID, []byte("y")))
	w.ok(w.d.PasskeyUsed(w.ctx, p.ID, 50, true))
	if p, err = w.d.GetPasskey(w.ctx, mia.ID, p.ID); err != nil || p.SignCount != 9 || !p.Locked || string(p.WrappedKey) != "wrapped" {
		t.Errorf("a locked passkey changed: %+v, %v", p, err)
	}
	w.fails(db.ErrNotFound, w.d.RemovePasskey(w.ctx, tom, p.ID))
	w.ok(w.d.RemovePasskey(w.ctx, mia, p.ID))
	w.logged("passkey.removed", 1)
	w.consistent()
}
