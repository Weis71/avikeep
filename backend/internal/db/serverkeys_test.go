package db_test

import (
	"context"
	"errors"
	"slices"
	"strings"
	"testing"

	"avikeep/internal/db"
	"avikeep/internal/dbtest"
	"avikeep/internal/keyring"
)

func ring(t *testing.T, raw ...string) *keyring.Ring {
	t.Helper()
	r, err := keyring.Parse(strings.Join(raw, ","))
	if err != nil {
		t.Fatal(err)
	}
	return r
}

// Every value sealed under the server's key has a CHECK that says so. Each of
// them has to be known to RotateServerKeys, or it could never be opened again
// once an old key is taken away.
func TestEverySealedColumnIsRotated(t *testing.T) {
	w := newWorld(t)
	rows, err := w.d.Pool.Query(w.ctx, `
		SELECT DISTINCT c.conrelid::regclass::text, a.attname FROM pg_constraint c JOIN pg_attribute a ON a.attrelid = c.conrelid AND a.attnum = ANY (c.conkey)
		 WHERE c.contype = 'c' AND pg_get_constraintdef(c.oid) LIKE '%s1.%'`)
	w.ok(err)
	var inDatabase []db.SealedColumn
	for rows.Next() {
		var c db.SealedColumn
		w.ok(rows.Scan(&c.Table, &c.Column))
		inDatabase = append(inDatabase, c)
	}
	w.ok(rows.Err())
	known := db.SealedColumns()
	for _, c := range inDatabase {
		if !slices.Contains(known, c) {
			t.Errorf("%v is sealed but not rotated", c)
		}
	}
	for _, c := range known {
		if !slices.Contains(inDatabase, c) {
			t.Errorf("%v is rotated but the database does not require it to be sealed", c)
		}
	}
	if len(known) < 6 {
		t.Errorf("only %d columns", len(known))
	}
}

func TestServerKeysAreRecognized(t *testing.T) {
	t.Parallel()
	ctx := context.Background()
	d := dbtest.New(t)
	open := func(r *keyring.Ring) error {
		d.Ring = r
		return d.AdoptServerKeys(ctx)
	}
	own := d.Ring
	if err := open(own); err != nil {
		t.Fatal("the same key again:", err)
	}
	if err := open(ring(t, keyring.Generate("test"))); !errors.Is(err, db.ErrServerKeys) {
		t.Fatal("another key under the same name:", err)
	}
	if err := open(ring(t, keyring.Generate("other"))); !errors.Is(err, db.ErrServerKeys) {
		t.Fatal("without the key in use:", err)
	}
	var n int
	if err := d.Pool.QueryRow(ctx, `SELECT count(*) FROM server_keys`).Scan(&n); err != nil || n != 1 {
		t.Fatalf("a refused key was remembered: %d, %v", n, err)
	}
}

func TestRotateServerKeys(t *testing.T) {
	t.Parallel()
	ctx := context.Background()
	d := dbtest.New(t)
	oldRaw, newRaw := keyring.Generate("old"), keyring.Generate("new")
	if _, err := d.Pool.Exec(ctx, `DELETE FROM server_keys`); err != nil {
		t.Fatal(err)
	}
	d.Ring = ring(t, oldRaw)
	if err := d.AdoptServerKeys(ctx); err != nil {
		t.Fatal(err)
	}
	w := &world{T: t, ctx: ctx, d: d, blobs: dbtest.Blobs(t, d)}
	w.owner = dbtest.Owner(t, d)
	w.ok(d.SetPendingTOTP(ctx, w.owner.ID, "SECRETSECRET"))
	w.ok(d.ActivateTOTP(ctx, w.owner, "SECRETSECRET", 1e12, []string{"a", "b"}))
	file := w.upload(w.owner, w.personal(w.owner), nil, "a.txt", "hello")
	link, err := d.CreateLink(ctx, w.owner, file.ID, strings.Repeat("t", 43), db.LinkSettings{MayDownload: true})
	w.ok(err)
	w.ok(d.CreateVault(ctx, w.owner, vaultPIN(1), "wrap", vaultSession("one", "")))

	// The new key comes first in the list; the old one still opens.
	d.Ring = ring(t, newRaw, oldRaw)
	w.ok(d.AdoptServerKeys(ctx))
	if used, err := d.ServerKeysInUse(ctx); err != nil || !slices.Equal(used, []string{"old"}) {
		t.Fatalf("in use: %v, %v", used, err)
	}
	total := 0
	w.ok(d.RotateServerKeys(ctx, func(_ string, done int) { total++ }))
	if used, err := d.ServerKeysInUse(ctx); err != nil || !slices.Equal(used, []string{"new"}) {
		t.Fatalf("in use after the change: %v, %v", used, err)
	}
	if total < 5 {
		t.Errorf("only %d columns changed", total)
	}

	// Without the old key everything still opens, and the audit log, whose
	// older entries it signed, still proves itself.
	d.Ring = ring(t, newRaw)
	w.ok(d.AdoptServerKeys(ctx))
	in, err := d.GetSignIn(ctx, w.owner.Email)
	w.ok(err)
	if in.TOTPSecret != "SECRETSECRET" {
		t.Error("the two-factor secret was lost")
	}
	if token, err := d.LinkToken(ctx, w.owner, link.ID); err != nil || token != strings.Repeat("t", 43) {
		t.Error("the link's address was lost:", err)
	}
	if u, err := d.UnlockVault(ctx, w.owner, vaultPIN(1).Proof, "", vaultSession("two", "")); err != nil || u.Status != db.Unlocked || string(u.Share) != string(vaultPIN(1).Share) {
		t.Error("the Vault does not open:", u, err)
	}
	w.blobs = dbtest.Blobs(t, d)
	w.ok(d.Record(ctx, w.owner, db.Event{Action: "test"}))
	r, err := d.VerifyAudit(ctx)
	w.ok(err)
	if !r.OK || r.Checked < 5 {
		t.Errorf("audit log: %+v", r)
	}

	// A retired key must not become the active one again.
	d.Ring = ring(t, oldRaw, newRaw)
	w.fails(db.ErrServerKeys, d.AdoptServerKeys(ctx))
	// Somebody who can write to the database cannot swap a public key.
	d.Ring = ring(t, newRaw)
	w.exec(`UPDATE server_keys SET audit_key = sha256('x') WHERE key_id = 'old'`)
	w.fails(db.ErrServerKeys, d.AdoptServerKeys(ctx))
}
