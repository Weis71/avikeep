// Package setup holds the one-time code that protects a new server
// until its first account, the owner's, exists.
//
// A new server starts with an empty database and a setup page anyone who can
// reach it could open. Whoever submits that
// page first becomes the server's owner, so the page asks for a code
// that only the person running the server can see: the backend makes one at
// each start while the database has no accounts, keeps it only in memory and
// prints it in its own log (scripts/install.sh shows it). Nextcloud
// All-in-One protects its first page with a passphrase for the same reason.
//
// The code is closed for good once the first account exists: the handlers
// answer 404 from then on, and the code is dropped from memory.
package setup

import (
	"crypto/subtle"
	"sync"

	"avikeep/internal/codes"
)

// NewCode returns a new setup code: 100 random bits, shown as four groups of
// five characters, "7KQ2M-XR4TD-9HFWN-C3VJP". Nobody guesses that; the limit of
// the route is there so that nobody tries at volume either.
func NewCode() string { return codes.New(4, 5) }

// Gate is the server's setup state: open while it holds a code, closed once
// the first account exists. The zero value is closed. Safe for
// concurrent use.
type Gate struct {
	mu   sync.Mutex
	code string // canonical form; "" when closed
}

// Open arms the gate with code. An empty code leaves it closed.
func (g *Gate) Open(code string) {
	g.mu.Lock()
	g.code = codes.Normalize(code)
	g.mu.Unlock()
}

// Close shuts the gate for good and forgets the code.
func (g *Gate) Close() {
	g.mu.Lock()
	g.code = ""
	g.mu.Unlock()
}

// IsOpen reports whether setup is still possible on this server. A nil Gate
// (a public instance) is never open.
func (g *Gate) IsOpen() bool {
	if g == nil {
		return false
	}
	g.mu.Lock()
	defer g.mu.Unlock()
	return g.code != ""
}

// Check reports whether given is the current code, comparing in constant
// time. A closed or nil gate accepts nothing.
func (g *Gate) Check(given string) bool {
	if g == nil {
		return false
	}
	g.mu.Lock()
	want := g.code
	g.mu.Unlock()
	if want == "" {
		return false
	}
	got := codes.Normalize(given)
	return subtle.ConstantTimeCompare([]byte(got), []byte(want)) == 1
}
