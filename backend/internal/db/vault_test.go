package db_test

import (
	"crypto/sha256"
	"encoding/hex"
	"errors"
	"strings"
	"sync"
	"testing"
	"time"

	"github.com/google/uuid"
	"github.com/pquerna/otp/totp"

	"avikeep/internal/db"
	"avikeep/internal/dbtest"
)

// The same vector is in frontend/tests/vaultManifest.test.ts: the browser and
// the server must write byte-identical lists.
func TestVaultManifestVector(t *testing.T) {
	t.Parallel()
	h := func(s string) string {
		sum := sha256.Sum256([]byte(s))
		return hex.EncodeToString(sum[:])
	}
	folder, user := "11111111-1111-4111-8111-111111111111", uuid.MustParse("6f1c2b3a-0000-4000-8000-000000000001")
	// Given out of order: the list is sorted by id.
	body := db.BuildVaultManifest(user, 7, []db.VaultManifestItem{
		{ID: "bbbbbbbb-0000-4000-8000-000000000002", Type: "note", Folder: folder, Favorite: true, Hash: h("ciphertext-b")},
		{ID: "aaaaaaaa-0000-4000-8000-000000000001", Type: "login", Folder: "-", Hash: h("ciphertext-a")},
	}, []db.VaultManifestFolder{{ID: folder, Hash: h("folder-name")}})
	want := `avikeep-vault-manifest v1
user 6f1c2b3a-0000-4000-8000-000000000001
seq 7
item aaaaaaaa-0000-4000-8000-000000000001 login - 0 c24667b8eb6fe835ff32fe16d6c2eb38853c511b8135acb7e871ab063325fae9
item bbbbbbbb-0000-4000-8000-000000000002 note 11111111-1111-4111-8111-111111111111 1 8d69e5d115bf0397cdb7b97e077c4d664c054d17159ee6305159fbcf4d7f9c27
folder 11111111-1111-4111-8111-111111111111 fc6328cfa91ca7759e34499d88882ed188605646766a23694230011cf39c4552`
	if body != want {
		t.Fatalf("list:\n%s\nwant:\n%s", body, want)
	}
	if root := db.VaultManifestRoot(body); root != "71e2fad84ec7c797c55fc6e454c5bc5e010b7167ae78ca3a6eab797e5e5b9e63" {
		t.Fatalf("root %s", root)
	}
	if got := db.BuildVaultManifest(user, 1, nil, nil); got != "avikeep-vault-manifest v1\nuser 6f1c2b3a-0000-4000-8000-000000000001\nseq 1" {
		t.Fatalf("empty vault: %q", got)
	}
}

// unlock tries to open the Vault with PIN number n.
func (w *world) unlock(who db.Actor, n byte, code, token string) *db.Unlock {
	w.Helper()
	out, err := w.d.UnlockVault(w.ctx, who, vaultPIN(n).Proof, code, vaultSession(token, ""))
	w.ok(err)
	return out
}

func (w *world) isOpen(who db.Actor, token string) bool {
	w.Helper()
	s, err := w.d.TouchVaultSession(w.ctx, who, hash(token))
	w.ok(err)
	return s != nil
}

func TestVaultLock(t *testing.T) {
	w := newWorld(t)
	mia, tom := w.member("mia"), w.member("tom")
	_, err := w.d.GetVaultKeyring(w.ctx, mia.ID)
	w.fails(db.ErrNoVault, err)
	_, err = w.d.UnlockVault(w.ctx, mia, vaultPIN(1).Proof, "", vaultSession("t", ""))
	w.fails(db.ErrNoVault, err)
	w.ok(w.d.CreateVault(w.ctx, mia, vaultPIN(1), "account-wrap", vaultSession("first", "")))
	w.fails(db.ErrVaultExists, w.d.CreateVault(w.ctx, mia, vaultPIN(2), "x", vaultSession("second", "")))
	if !w.isOpen(mia, "first") || w.isOpen(mia, "second") || w.isOpen(tom, "first") {
		t.Fatal("the vault has to be open in the browser that made it, and only there")
	}
	// Nothing in the database helps to test a PIN.
	row := value[string](w, `SELECT row_to_json(k)::text FROM vault_keyrings k`)
	pin := vaultPIN(1)
	sum := sha256.Sum256(pin.Proof)
	for what, secret := range map[string][]byte{"proof": pin.Proof, "hash of the proof": sum[:], "share": pin.Share} {
		if strings.Contains(row, hex.EncodeToString(secret)) {
			t.Errorf("the %s is readable in the database", what)
		}
	}

	out := w.unlock(mia, 1, "", "again")
	if out.Status != db.Unlocked || string(out.Share) != string(pin.Share) || out.Keyring.KeyPINWrap != "pin-wrap" || !w.isOpen(mia, "again") {
		t.Fatalf("got %+v", out)
	}
	// The same sign-in only: another browser with the cookie gets nothing.
	elsewhere := mia
	elsewhere.SessionID, err = w.d.StartSession(w.ctx, mia, hash("elsewhere"), db.Proven{How: "password"})
	w.ok(err)
	if w.isOpen(elsewhere, "again") {
		t.Error("the cookie works in another sign-in")
	}
	w.ok(w.d.LockVault(w.ctx, mia.ID, hash("again")))
	if w.isOpen(mia, "again") || !w.isOpen(mia, "first") {
		t.Error("locking here has to lock here only")
	}
	w.unlock(mia, 1, "", "third")
	if n, err := w.d.LockVaultEverywhere(w.ctx, mia); err != nil || n != 2 || w.isOpen(mia, "first") {
		t.Errorf("locked %d, %v", n, err)
	}
	// It closes by itself.
	w.unlock(mia, 1, "", "idle")
	w.exec(`UPDATE vault_sessions SET last_used_at = now() - interval '6 minutes'`)
	if w.isOpen(mia, "idle") {
		t.Error("still open after the auto-lock time")
	}
	w.ok(w.d.DeleteVaultLeftovers(w.ctx))
	if n := value[int](w, `SELECT count(*) FROM vault_sessions`); n != 0 {
		t.Errorf("%d sessions left", n)
	}
	// Signing out closes it.
	w.unlock(mia, 1, "", "last")
	w.ok(w.d.EndSession(w.ctx, mia, mia.SessionID))
	if n := value[int](w, `SELECT count(*) FROM vault_sessions`); n != 0 {
		t.Error("the vault stays open after signing out")
	}
	w.consistent()
}

func TestGuessingThePIN(t *testing.T) {
	w := newWorld(t)
	mia := w.member("mia")
	w.ok(w.d.CreateVault(w.ctx, mia, vaultPIN(1), "account-wrap", vaultSession("first", "")))
	// Thirty guesses at once: the first four cost nothing, the fifth makes the
	// PIN rest, and none of the others is even looked at.
	var wg sync.WaitGroup
	var mu sync.Mutex
	seen := map[db.UnlockStatus]int{}
	for range 30 {
		wg.Go(func() {
			out, err := w.d.UnlockVault(w.ctx, mia, vaultPIN(9).Proof, "", vaultSession("guess", ""))
			if err != nil {
				t.Error(err)
				return
			}
			mu.Lock()
			seen[out.Status]++
			mu.Unlock()
		})
	}
	wg.Wait()
	if seen[db.WrongPIN] != 5 || seen[db.PINResting] != 25 {
		t.Fatalf("got %v", seen)
	}
	if out := w.unlock(mia, 1, "", "x"); out.Status != db.PINResting || out.RetryAfter < 50*time.Second || out.Share != nil {
		t.Errorf("the right PIN while it rests: %+v", out)
	}
	for i := 6; i <= 10; i++ {
		w.exec(`UPDATE vault_keyrings SET pin_locked_until = now()`)
		if out := w.unlock(mia, 9, "", "x"); out.Status != db.WrongPIN || out.Failures != i || out.Disabled != (i == 10) || out.Share != nil {
			t.Fatalf("failure %d: %+v", i, out)
		}
	}
	w.exec(`UPDATE vault_keyrings SET pin_locked_until = NULL`)
	if out := w.unlock(mia, 1, "", "x"); out.Status != db.PINDisabled || out.Share != nil {
		t.Fatalf("the right PIN after ten wrong ones: %+v", out)
	}
	w.logged("vault.unlock_failed", 10)

	// Only a new PIN helps, and that takes the account's password.
	w.fails(db.ErrVaultGrant, w.d.ResetVaultPIN(w.ctx, mia, hash("grant"), vaultPIN(2), vaultSession("new", "")))
	grant := func(ok bool) *db.CheckOutcome {
		t.Helper()
		out, err := w.d.GrantVaultReset(w.ctx, mia, hash("grant"), 5*time.Minute, func() (bool, int64, error) { return ok, 0, nil })
		w.ok(err)
		return out
	}
	if out := grant(false); out.Status != db.CheckWrong {
		t.Errorf("got %+v", out)
	}
	w.fails(db.ErrVaultGrant, w.d.ResetVaultPIN(w.ctx, mia, hash("grant"), vaultPIN(2), vaultSession("new", "")))
	grant(true)
	elsewhere := mia
	var err error
	elsewhere.SessionID, err = w.d.StartSession(w.ctx, mia, hash("elsewhere"), db.Proven{How: "password"})
	w.ok(err)
	w.fails(db.ErrVaultGrant, w.d.ResetVaultPIN(w.ctx, elsewhere, hash("grant"), vaultPIN(2), vaultSession("new", "")))
	w.fails(db.ErrVaultGrant, w.d.ResetVaultPIN(w.ctx, mia, hash("guess"), vaultPIN(2), vaultSession("new", "")))
	w.ok(w.d.ResetVaultPIN(w.ctx, mia, hash("grant"), vaultPIN(2), vaultSession("new", "")))
	w.fails(db.ErrVaultGrant, w.d.ResetVaultPIN(w.ctx, mia, hash("grant"), vaultPIN(3), vaultSession("n", ""))) // once
	if w.isOpen(mia, "first") || !w.isOpen(mia, "new") {
		t.Error("a new PIN has to close the vault everywhere else")
	}
	if out := w.unlock(mia, 2, "", "x"); out.Status != db.Unlocked || out.Failures != 0 {
		t.Errorf("got %+v", out)
	}
	if out := w.unlock(mia, 1, "", "x"); out.Status != db.WrongPIN {
		t.Error("the old PIN still works")
	}
	w.consistent()
}

func TestVaultSettings(t *testing.T) {
	w := newWorld(t)
	mia := w.member("mia")
	w.ok(w.d.CreateVault(w.ctx, mia, vaultPIN(1), "account-wrap", vaultSession("a", "")))
	s, err := w.d.TouchVaultSession(w.ctx, mia, hash("a"))
	w.ok(err)
	if !s.Fresh {
		t.Error("the PIN was typed a moment ago")
	}
	stale := db.VaultSession{ID: s.ID}
	w.ok(w.d.SetVaultAutolock(w.ctx, mia, stale, 1, true)) // stricter: always
	w.fails(db.ErrVaultNotFresh, w.d.SetVaultAutolock(w.ctx, mia, stale, 5, true))
	w.fails(db.ErrVaultNotFresh, w.d.SetVaultAutolock(w.ctx, mia, stale, 1, false))
	w.ok(w.d.SetVaultAutolock(w.ctx, mia, *s, 15, false))
	w.unlock(mia, 1, "", "b")
	w.ok(w.d.ChangeVaultPIN(w.ctx, mia, s.ID, vaultPIN(2)))
	if !w.isOpen(mia, "a") || w.isOpen(mia, "b") {
		t.Error("a changed PIN has to close the vault everywhere but here")
	}

	// The authenticator code.
	_, err = w.d.AskForCode(w.ctx, mia, *s, "000000")
	w.fails(db.ErrNoSecondFactor, err)
	key, err := totp.Generate(totp.GenerateOpts{Issuer: "Test", AccountName: "mia"})
	w.ok(err)
	code := func(offset time.Duration) string {
		c, err := totp.GenerateCode(key.Secret(), time.Now().Add(offset))
		w.ok(err)
		return c
	}
	w.ok(w.d.SetPendingTOTP(w.ctx, mia.ID, key.Secret()))
	w.ok(w.d.ActivateTOTP(w.ctx, mia, key.Secret(), time.Hour, nil))
	now := code(0)
	if out, err := w.d.AskForCode(w.ctx, mia, *s, now); err != nil || out.Status != db.CheckOK {
		t.Fatalf("%+v, %v", out, err)
	}
	if out := w.unlock(mia, 2, "", "c"); out.Status != db.CodeMissing || out.Failures != 0 {
		t.Errorf("without a code: %+v", out)
	}
	// A code that was used is no guess, whether the PIN is right or not.
	used := func(pin byte, code string) {
		t.Helper()
		out, err := w.d.UnlockVault(w.ctx, mia, vaultPIN(pin).Proof, code, vaultSession("c", ""))
		if !errors.Is(err, db.ErrCodeUsed) || out != nil {
			t.Errorf("got %+v, %v", out, err)
		}
	}
	used(2, now)
	used(9, now)
	if n := value[int](w, `SELECT pin_failures FROM vault_keyrings WHERE user_id = $1`, mia.ID); n != 0 {
		t.Errorf("%d failures", n)
	}
	if out := w.unlock(mia, 9, code(30*time.Second), "c"); out.Status != db.WrongPIN {
		t.Errorf("the right code with a wrong PIN: %+v", out)
	}
	if out := w.unlock(mia, 2, code(30*time.Second), "c"); out.Status != db.Unlocked {
		t.Errorf("both right: %+v", out) // the failed try did not use the code up
	}
	used(2, code(30*time.Second))
	// Nor does it sign anybody in, or confirm who they are.
	w.fails(db.ErrCodeUsed, w.d.SpendCode(w.ctx, mia.ID, time.Now().Add(30*time.Second).Unix()/30))
	if ok, err := w.d.StopAskingForCode(w.ctx, mia, stale); err == nil || ok {
		t.Error("a weaker lock without the PIN")
	}
	if ok, err := w.d.StopAskingForCode(w.ctx, mia, *s); err != nil || !ok {
		t.Errorf("got %v, %v", ok, err)
	}
	for range db.MaxVaultSessions + 5 {
		w.unlock(mia, 2, "", uuid.NewString())
	}
	if n := value[int](w, `SELECT count(*) FROM vault_sessions`); n != db.MaxVaultSessions {
		t.Errorf("open in %d browsers", n)
	}
	w.consistent()
}

func TestVaultWrites(t *testing.T) {
	w := newWorld(t)
	mia, tom := w.member("mia"), w.member("tom")
	none := func(db.VaultTx) error { return nil }
	w.fails(db.ErrNoVault, w.d.VaultWrite(w.ctx, mia, db.VaultProof{Seq: 1}, db.Event{}, none))
	for _, who := range []db.Actor{mia, tom} {
		w.ok(w.d.CreateVault(w.ctx, who, vaultPIN(1), "account-wrap", vaultSession("v"+who.Email, "")))
	}
	item, folder := uuid.New(), uuid.New()
	add := func(v db.VaultTx) error {
		if _, err := v.CreateFolder(w.ctx, folder, "2.folder"); err != nil {
			return err
		}
		_, err := v.CreateItem(w.ctx, item, "login", &folder, false, "2.one")
		return err
	}
	// What the browser signed has to be what is in the database afterwards.
	w.fails(db.ErrVaultMismatch, w.d.VaultWrite(w.ctx, mia, db.VaultProof{Seq: 1, Root: dbtest.Hex(32), Sig: "s"}, db.Event{}, add))
	if n := value[int](w, `SELECT count(*) FROM vault_items`); n != 0 {
		t.Fatal("a refused write was kept")
	}
	w.ok(w.vaultWrite(mia, db.Event{}, add))
	root, err := db.VaultRootAfter(w.ctx, w.d, mia.ID, 1, nil)
	w.ok(err)
	w.fails(db.ErrVaultStale, w.d.VaultWrite(w.ctx, mia, db.VaultProof{Seq: 1, Root: root, Sig: "s"}, db.Event{}, nil))
	w.fails(db.ErrVaultStale, w.d.VaultWrite(w.ctx, mia, db.VaultProof{Seq: 3, Root: root, Sig: "s"}, db.Event{}, nil))
	for what, c := range map[string]struct {
		who   db.Actor
		write func(db.VaultTx) error
		want  error
	}{
		"an id that is taken": {tom, func(v db.VaultTx) error { _, err := v.CreateItem(w.ctx, item, "note", nil, false, "x"); return err }, db.ErrIDTaken},
		"somebody's folder": {tom, func(v db.VaultTx) error {
			_, err := v.CreateItem(w.ctx, uuid.New(), "note", &folder, false, "x")
			return err
		}, db.ErrBadPlace},
		"change":            {tom, func(v db.VaultTx) error { return v.UpdateItem(w.ctx, item, nil, false, "x") }, db.ErrNotFound},
		"favourite":         {tom, func(v db.VaultTx) error { return v.SetFavorite(w.ctx, item, true) }, db.ErrNotFound},
		"delete":            {tom, func(v db.VaultTx) error { return v.DeleteItem(w.ctx, item) }, db.ErrNotFound},
		"rename the folder": {tom, func(v db.VaultTx) error { return v.RenameFolder(w.ctx, folder, "x") }, db.ErrNotFound},
		"delete the folder": {tom, func(v db.VaultTx) error { return v.DeleteFolder(w.ctx, folder) }, db.ErrNotFound},
		"move into nothing": {mia, func(v db.VaultTx) error { return v.UpdateItem(w.ctx, item, ptr(uuid.New()), false, "x") }, db.ErrBadPlace},
	} {
		if err := w.vaultWrite(c.who, db.Event{}, c.write); err != c.want {
			t.Errorf("%s: %v, want %v", what, err, c.want)
		}
	}
	// Two tabs write at once: one of them has to read again first.
	roots := [2]string{}
	writes := [2]func(db.VaultTx) error{
		func(v db.VaultTx) error { return v.SetFavorite(w.ctx, item, true) },
		func(v db.VaultTx) error { return v.UpdateItem(w.ctx, item, &folder, false, "2.two") },
	}
	for i, write := range writes {
		roots[i], err = db.VaultRootAfter(w.ctx, w.d, mia.ID, 2, write)
		w.ok(err)
	}
	var wg sync.WaitGroup
	errs := [2]error{}
	for i := range writes {
		wg.Go(func() {
			errs[i] = w.d.VaultWrite(w.ctx, mia, db.VaultProof{Seq: 2, Root: roots[i], Sig: "s"}, db.Event{}, writes[i])
		})
	}
	wg.Wait()
	if (errs[0] == nil) == (errs[1] == nil) {
		t.Errorf("both or none: %v", errs)
	}
	items, folders, m, err := w.d.VaultSnapshot(w.ctx, mia.ID)
	w.ok(err)
	if len(items) != 1 || len(folders) != 1 || m.Seq != 2 || items[0].Rev != 2 {
		t.Errorf("got %+v, %+v, %+v", items, folders, m)
	}
	// What the folder held stays.
	w.ok(w.vaultWrite(mia, db.Event{}, func(v db.VaultTx) error { return v.DeleteFolder(w.ctx, folder) }))
	if by, n, err := w.d.VaultSummary(w.ctx, mia.ID); err != nil || by["login"] != 1 || n != 0 {
		t.Errorf("got %v, %d, %v", by, n, err)
	}
	for i := range 3 {
		if due, err := w.d.VaultIntegrityAlertDue(w.ctx, mia, map[string]any{"reason": "test"}); err != nil || due != (i == 0) {
			t.Errorf("alert %d: %v, %v", i, due, err)
		}
	}
	w.logged("vault.integrity_alert", 1)
	w.consistent()
}
