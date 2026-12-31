package keyring

import (
	"bytes"
	"crypto/ed25519"
	"encoding/base64"
	"errors"
	"os"
	"path/filepath"
	"strings"
	"testing"
)

func ring(t *testing.T, raw string) *Ring {
	t.Helper()
	r, err := Parse(raw)
	if err != nil {
		t.Fatal(err)
	}
	return r
}

func TestParseRefusesWeakOrAmbiguousKeys(t *testing.T) {
	good := Generate("k1")
	for name, raw := range map[string]string{
		"empty":          " ",
		"no id":          good[3:],
		"bad id":         "k 1" + good[2:],
		"not base64":     "k1:***",
		"too short":      "k1:" + base64.StdEncoding.EncodeToString([]byte("0123456789abcdef")),
		"too long":       "k1:" + base64.StdEncoding.EncodeToString(make([]byte, 33)),
		"not random":     "k1:" + base64.StdEncoding.EncodeToString(bytes.Repeat([]byte{7}, 32)),
		"same id twice":  good + "," + Generate("k1"),
		"same key twice": good + ",k2" + good[2:],
	} {
		if _, err := Parse(raw); err == nil {
			t.Errorf("%s: accepted", name)
		}
	}
	r := ring(t, Generate("new")+", "+good)
	if r.ActiveID() != "new" || strings.Join(r.IDs(), " ") != "new k1" {
		t.Fatalf("ids %v, active %s", r.IDs(), r.ActiveID())
	}
}

func TestSealOpensOnlyWhereItBelongs(t *testing.T) {
	r := ring(t, Generate("k1"))
	secret := []byte("JBSWY3DPEHPK3PXP")
	sealed := r.Seal(Secrets, secret, "user-1", "totp")
	if strings.Contains(sealed, base64.RawStdEncoding.EncodeToString(secret)) {
		t.Fatal("the plaintext is readable in the sealed value")
	}
	got, err := r.Open(Secrets, sealed, "user-1", "totp")
	if err != nil || !bytes.Equal(got, secret) {
		t.Fatalf("open: %q %v", got, err)
	}
	if again := r.Seal(Secrets, secret, "user-1", "totp"); again == sealed {
		t.Fatal("sealing twice gave the same value")
	}
	body := []byte(sealed)
	body[len(body)-1] ^= 1
	for name, open := range map[string]func() ([]byte, error){
		"another account":  func() ([]byte, error) { return r.Open(Secrets, sealed, "user-2", "totp") },
		"another field":    func() ([]byte, error) { return r.Open(Secrets, sealed, "user-1", "pending") },
		"joined binding":   func() ([]byte, error) { return r.Open(Secrets, sealed, "user-1totp") },
		"moved boundary":   func() ([]byte, error) { return r.Open(Secrets, sealed, "user-1t", "otp") },
		"another purpose":  func() ([]byte, error) { return r.Open(BlobKeys, sealed, "user-1", "totp") },
		"changed":          func() ([]byte, error) { return r.Open(Secrets, string(body), "user-1", "totp") },
		"cut":              func() ([]byte, error) { return r.Open(Secrets, sealed[:20], "user-1", "totp") },
		"not sealed":       func() ([]byte, error) { return r.Open(Secrets, "JBSWY3DPEHPK3PXP", "user-1", "totp") },
		"other server key": func() ([]byte, error) { return ring(t, Generate("k1")).Open(Secrets, sealed, "user-1", "totp") },
	} {
		if v, err := open(); err == nil {
			t.Errorf("%s: opened as %q", name, v)
		}
	}
}

func TestRotation(t *testing.T) {
	k1, k2 := Generate("k1"), Generate("k2")
	old, both, now := ring(t, k1), ring(t, k2+","+k1), ring(t, k2)

	sealed := old.Seal(BlobKeys, []byte("file key"), "blob")
	if v, err := both.Open(BlobKeys, sealed, "blob"); err != nil || string(v) != "file key" {
		t.Fatalf("the old value does not open with both keys: %q %v", v, err)
	}
	moved, err := both.Reseal(BlobKeys, sealed, "blob")
	if err != nil {
		t.Fatal(err)
	}
	if !strings.HasPrefix(sealed, SealedPrefix("k1")) || !strings.HasPrefix(moved, SealedPrefix("k2")) {
		t.Fatalf("prefixes: %.6s %.6s", sealed, moved)
	}
	if v, err := now.Open(BlobKeys, moved, "blob"); err != nil || string(v) != "file key" {
		t.Fatalf("after the rotation: %q %v", v, err)
	}
	if _, err := now.Open(BlobKeys, sealed, "blob"); !errors.Is(err, ErrUnknownKey) {
		t.Fatalf("a value of the removed key: %v", err)
	}

	mac := old.MAC(Tokens, "a", "b")
	if !both.CheckMAC(Tokens, mac, "a", "b") || now.CheckMAC(Tokens, mac, "a", "b") {
		t.Fatal("a MAC of the old key must verify exactly while the key is in the ring")
	}
	if both.CheckMAC(Tokens, mac, "ab") || both.CheckMAC(Audit, mac, "a", "b") || both.CheckMAC(Tokens, nil, "a", "b") {
		t.Fatal("a MAC verified for something else")
	}

	a, _ := old.CheckValue("k1")
	b, _ := both.CheckValue("k1")
	c, _ := both.CheckValue("k2")
	d, _ := ring(t, Generate("k1")).CheckValue("k1")
	if a != b || a == c || a == d || len(a) != 32 {
		t.Fatalf("check values %s %s %s %s", a, b, c, d)
	}
	if _, ok := now.CheckValue("k1"); ok {
		t.Fatal("a check value for a key the ring does not have")
	}
}

func TestJoin(t *testing.T) {
	mine, theirs := ring(t, Generate("new")), ring(t, Generate("old")+","+Generate("older"))
	sealed := theirs.Seal(BlobKeys, []byte("secret"), "x")
	both, err := mine.Join(theirs)
	if err != nil {
		t.Fatal(err)
	}
	if got := strings.Join(both.IDs(), " "); got != "new old older" || len(mine.IDs()) != 1 || len(theirs.IDs()) != 2 {
		t.Fatalf("the keys of both: %s (and the two rings must stay as they were)", got)
	}
	if plain, err := both.Open(BlobKeys, sealed, "x"); err != nil || string(plain) != "secret" {
		t.Fatalf("what the other ring sealed: %q, %v", plain, err)
	}
	if again, err := both.Join(theirs); err != nil || len(again.IDs()) != 3 {
		t.Errorf("joining the same keys again: %v, %v", again, err)
	}
	if _, err := ring(t, Generate("old")).Join(theirs); !errors.Is(err, ErrSameName) {
		t.Errorf("another key with the same name: %v", err)
	}
	// What Export gives is the ring again.
	copied := ring(t, both.Export())
	if a, _ := copied.CheckValue("older"); strings.Join(copied.IDs(), " ") != "new old older" || a == "" {
		t.Errorf("exported and read again: %v", copied.IDs())
	}
	if plain, err := copied.Open(BlobKeys, sealed, "x"); err != nil || string(plain) != "secret" {
		t.Errorf("the exported keys are not the same: %v", err)
	}
	if a, b := NewID(), NewID(); a == b || ring(t, Generate(a)).ActiveID() != a {
		t.Errorf("names of new keys: %q, %q", a, b)
	}
}

func TestSigningKeysDifferByPurposeAndKey(t *testing.T) {
	r := ring(t, Generate("k2")+","+Generate("k1"))
	id, key := r.SigningKey(Audit)
	pub, ok := r.PublicKey(Audit, id)
	if id != "k2" || !ok || !ed25519.Verify(pub, []byte("entry"), ed25519.Sign(key, []byte("entry"))) {
		t.Fatal("the public key does not verify the active key's signature")
	}
	other, _ := r.PublicKey(Audit, "k1")
	purpose, _ := r.PublicKey(Endorse, "k2")
	if pub.Equal(other) || pub.Equal(purpose) {
		t.Fatal("two keys or purposes share a signing key")
	}
}

func TestLoadNeverReplacesAKey(t *testing.T) {
	path := filepath.Join(t.TempDir(), "keys", "server.keys")
	if _, _, err := Load("", path, false); err == nil {
		t.Fatal("production started without a key")
	}
	first, src, err := Load("", path, true)
	if err != nil || !src.Generated {
		t.Fatalf("generate: %v %+v", err, src)
	}
	again, src, err := Load("", path, true)
	if err != nil || src.Generated {
		t.Fatalf("second start: %v %+v", err, src)
	}
	a, _ := first.CheckValue("k1")
	if b, _ := again.CheckValue("k1"); a != b {
		t.Fatal("the second start made another key")
	}
	if err := os.WriteFile(path, []byte("damaged"), 0o600); err != nil {
		t.Fatal(err)
	}
	if _, _, err := Load("", path, true); err == nil {
		t.Fatal("a damaged key file was accepted or replaced")
	}
	if raw, _ := os.ReadFile(path); string(raw) != "damaged" {
		t.Fatal("the damaged key file was overwritten")
	}
	if r, src, err := Load(Generate("env"), path, false); err != nil || r.ActiveID() != "env" || src.Where != "SERVER_KEYS" {
		t.Fatalf("the setting must win over the file: %v", err)
	}
}
