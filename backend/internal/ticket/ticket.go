// Package ticket makes short-lived values the server hands out and gets back:
// the state of a passkey ceremony, a public link somebody opened, the address
// the office server reads a document from.
//
// Nothing about them is stored. A ticket is sealed under the server's keys, so
// whoever holds one can neither read nor change it, and one made for a purpose
// is worth nothing for another.
package ticket

import (
	"encoding/json"
	"errors"
	"strings"
	"time"

	"avikeep/internal/keyring"
)

// ErrInvalid: not a ticket of this kind from this server, or too old.
var ErrInvalid = errors.New("the ticket is not valid or has expired")

type body struct {
	Until   int64           `json:"u"`
	Payload json.RawMessage `json:"p"`
}

// Issue seals payload for ttl. The result fits into a cookie and a URL.
func Issue(ring *keyring.Ring, kind string, ttl time.Duration, payload any) (string, error) {
	p, err := json.Marshal(payload)
	if err != nil {
		return "", err
	}
	raw, err := json.Marshal(body{Until: time.Now().Add(ttl).Unix(), Payload: p})
	if err != nil {
		return "", err
	}
	return swap(ring.Seal(keyring.Tokens, raw, kind), urlSafe), nil
}

// Open reads a ticket of this kind into payload.
func Open(ring *keyring.Ring, kind, ticket string, payload any) error {
	raw, err := ring.Open(keyring.Tokens, swap(ticket, standard), kind)
	if err != nil {
		return ErrInvalid
	}
	var b body
	if json.Unmarshal(raw, &b) != nil || time.Now().Unix() >= b.Until || json.Unmarshal(b.Payload, payload) != nil {
		return ErrInvalid
	}
	return nil
}

var (
	urlSafe  = strings.NewReplacer("+", "-", "/", "_")
	standard = strings.NewReplacer("-", "+", "_", "/")
)

// swap changes the base64 alphabet of a sealed value and leaves the name of
// the key in front of it alone.
func swap(sealed string, to *strings.Replacer) string {
	i := strings.LastIndexByte(sealed, '.') + 1
	return sealed[:i] + to.Replace(sealed[i:])
}
