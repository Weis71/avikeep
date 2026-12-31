package auth

import (
	"context"
	"encoding/base64"
	"errors"
	"fmt"
	"strings"
	"sync"
	"testing"

	"golang.org/x/crypto/argon2"
)

var bg = context.Background()

func TestSignInKeys(t *testing.T) {
	key := strings.Repeat("ab", 32)
	hash, err := HashKey(bg, key)
	if err != nil {
		t.Fatal(err)
	}
	again, _ := HashKey(bg, key)
	if hash == again || !strings.HasPrefix(hash, "$argon2id$v=19$m=65536,t=3,p=2$") || strings.Contains(hash, key) {
		t.Fatalf("hash %s, again %s", hash, again)
	}
	if ok, stale, err := CheckKey(bg, key, hash); !ok || stale || err != nil {
		t.Fatalf("the right key: %v %v %v", ok, stale, err)
	}
	if ok, _, err := CheckKey(bg, "ac"+key[2:], hash); ok || err != nil {
		t.Fatalf("a wrong key: %v %v", ok, err)
	}
	// A hash with weaker settings still works, once more.
	salt := []byte("0123456789abcdef")
	weak := fmt.Sprintf("$argon2id$v=19$m=8192,t=1,p=1$%s$%s", base64.RawStdEncoding.EncodeToString(salt),
		base64.RawStdEncoding.EncodeToString(argon2.IDKey([]byte(key), salt, 1, 8192, 1, 32)))
	if ok, stale, err := CheckKey(bg, key, weak); !ok || !stale || err != nil {
		t.Fatalf("a weaker hash: %v %v %v", ok, stale, err)
	}
	for _, bad := range []string{"", "x", "$2a$10$abcdefghijklmnopqrstuv", strings.Replace(hash, "argon2id", "argon2i", 1), strings.Replace(hash, "v=19", "v=18", 1),
		strings.Replace(hash, "t=3", "t=0", 1), hash[:strings.LastIndex(hash, "$")+1]} {
		if ok, _, err := CheckKey(bg, key, bad); ok || !errors.Is(err, ErrHash) {
			t.Errorf("%q: %v %v", bad, ok, err)
		}
	}
}

func TestOnlyDerivedKeysAreAccepted(t *testing.T) {
	for s, want := range map[string]bool{
		strings.Repeat("0f", 32): true, strings.Repeat("0F", 32): false, strings.Repeat("0f", 31): false,
		"correct horse battery staple": false, "": false, strings.Repeat("0g", 32): false,
	} {
		if ValidKey(s) != want || ValidSalt(s) != want {
			t.Errorf("%q: want %v", s, want)
		}
	}
}

// Many sign-ins at once wait for their turn, and one whose browser left does
// not take a turn.
func TestChecksTakeTurns(t *testing.T) {
	for range cap(turns) {
		turns <- struct{}{}
	}
	gone, cancel := context.WithCancel(bg)
	cancel()
	if _, err := HashKey(gone, "x"); !errors.Is(err, context.Canceled) {
		t.Errorf("did not wait: %v", err)
	}
	var wg sync.WaitGroup
	wg.Go(func() { SameWork(bg, "x") })
	for range cap(turns) {
		<-turns
	}
	wg.Wait()
}

func TestCodes(t *testing.T) {
	codes := NewBackupCodes(10)
	seen := map[string]bool{}
	for _, c := range codes {
		want, ok := HashBackupCode(c)
		if !ok || seen[want] || len(c) != 11 {
			t.Fatalf("%s: %v", c, ok)
		}
		seen[want] = true
		for _, typed := range []string{strings.ToLower(c), strings.ReplaceAll(c, "-", ""), " " + c[:5] + " " + c[6:] + " "} {
			if got, ok := HashBackupCode(typed); !ok || got != want {
				t.Errorf("%q was not recognized as %q", typed, c)
			}
		}
	}
	for _, bad := range []string{"", "123456", "3F9A2-B7E1", "3F9A2-B7E1G", "3F9A2-B7E1C0"} {
		if _, ok := HashBackupCode(bad); ok {
			t.Errorf("%q passed as a backup code", bad)
		}
	}
	for range 200 {
		if c := NewEmailCode(); len(c) != 6 || strings.Trim(c, "0123456789") != "" {
			t.Fatalf("code %q", c)
		}
	}
	secret, address, err := NewTOTP("mia@example.com")
	if err != nil || len(secret) < 32 || !strings.Contains(address, "issuer=AVIkeep") {
		t.Fatalf("%d characters, %s, %v", len(secret), address, err)
	}
}
