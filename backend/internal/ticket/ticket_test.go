package ticket

import (
	"errors"
	"net/url"
	"strings"
	"testing"
	"time"

	"avikeep/internal/keyring"
)

type link struct {
	ID   string `json:"id"`
	Pass bool   `json:"pass"`
}

func ring(t *testing.T, entries ...string) *keyring.Ring {
	t.Helper()
	r, err := keyring.Parse(strings.Join(entries, ","))
	if err != nil {
		t.Fatal(err)
	}
	return r
}

func TestTickets(t *testing.T) {
	key := keyring.Generate("k-1_a")
	r := ring(t, key)
	want := link{"0b1c", true}
	for range 200 { // random bytes: every base64 character turns up
		raw, err := Issue(r, "public_link", time.Minute, want)
		if err != nil {
			t.Fatal(err)
		}
		if url.QueryEscape(raw) != raw || strings.ContainsAny(raw, "=;, \"") || strings.Contains(raw, "0b1c") {
			t.Fatalf("not fit for a URL or a cookie, or readable: %s", raw)
		}
		var got link
		if err := Open(r, "public_link", raw, &got); err != nil || got != want {
			t.Fatalf("%+v, %v", got, err)
		}
	}

	raw, _ := Issue(r, "public_link", time.Minute, want)
	old, _ := Issue(r, "public_link", -time.Second, want)
	flipped := []byte(raw)
	flipped[len(flipped)-2] ^= 1
	var got link
	for name, c := range map[string]struct {
		ring *keyring.Ring
		kind string
		raw  string
	}{
		"another purpose": {r, "office_file", raw},
		"too old":         {r, "public_link", old},
		"changed":         {r, "public_link", string(flipped)},
		"cut off":         {r, "public_link", raw[:len(raw)-4]},
		"empty":           {r, "public_link", ""},
		"another server":  {ring(t, keyring.Generate("k-1_a")), "public_link", raw},
	} {
		if err := Open(c.ring, c.kind, c.raw, &got); !errors.Is(err, ErrInvalid) {
			t.Errorf("%s: %v", name, err)
		}
	}
	// After the server's key was replaced, tickets made before still open.
	if err := Open(ring(t, keyring.Generate("k2"), key), "public_link", raw, &got); err != nil {
		t.Errorf("after a key change: %v", err)
	}
}
