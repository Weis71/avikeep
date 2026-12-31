package api_test

import (
	"errors"
	"slices"
	"strings"
	"testing"

	"github.com/gin-gonic/gin"
	"github.com/google/uuid"

	"avikeep/internal/company"
	"avikeep/internal/config"
)

// endless is a body without an end. It counts how much of it was read.
type endless struct{ read int64 }

func (e *endless) Read(p []byte) (int, error) {
	if e.read > 200<<20 {
		return 0, errors.New("nobody stops")
	}
	for i := range p {
		p[i] = ' '
	}
	e.read += int64(len(p))
	return len(p), nil
}

func (*endless) Close() error { return nil }

// No route reads more than 64 KiB, but for these, and they no more than this.
// A new route that takes more has to be written down here.
func TestHowMuchEveryRouteReads(t *testing.T) {
	const kib, mib = 1 << 10, 1 << 20
	larger := map[string]int64{
		"PUT /api/auth/avatar":               mib,
		"POST /api/uploads/whole":            8 * mib,
		"PUT /api/uploads/:id/chunks/:n":     8 * mib,
		"POST /api/vault/items":              8 * mib,
		"PUT /api/vault/items/:id":           68 * kib,
		"POST /api/vault/spaces":             mib,
		"POST /api/workspace/documents":      9 * mib,
		"PUT /api/ai/conversations/:id":      32 * mib,
		"POST /api/ai/chat":                  32 * mib,
		"POST /api/backups/plans":            mib,
		"PATCH /api/backups/plans/:id":       mib,
		"POST /internal/onlyoffice/callback": 4 * mib,

		"POST /api/vault/spaces/:id/members":                   mib,
		"POST /api/vault/spaces/:id/changes":                   8 * mib,
		"PUT /api/vault/spaces/:id/uploads/:content":           8 * mib,
		"PUT /api/vault/spaces/:id/uploads/:content/chunks/:n": 8 * mib,

		"PUT /api/workspace/documents/:id/content":         9 * mib,
		"POST /api/workspace/documents/:id/rotate":         9 * mib,
		"POST /api/workspace/documents/:id/collab/return":  9 * mib,
		"POST /api/workspace/documents/:id/collab/convert": 100 * mib,

		"POST /api/backups/plans/:id/packs/discard":    17 * mib,
		"PUT /api/backups/plans/:id/packs/:pack":       16*mib + 256*kib,
		"POST /api/backups/plans/:id/snapshots":        17 * mib,
		"POST /api/backups/plans/:id/snapshots/delete": mib,
	}
	w, _ := newOfficeWorld(t)
	owner := w.owner()
	owner.vault()
	own := owner.ip

	routes := w.r.(*gin.Engine).Routes()
	last := []string{"/api/auth/logout", "/api/vault/lock", "/api/vault/lock-all"}
	slices.SortStableFunc(routes, func(a, b gin.RouteInfo) int { return slices.Index(last, a.Path) - slices.Index(last, b.Path) })
	seen, stopped := 0, 0
	for _, route := range routes {
		name := route.Method + " " + route.Path
		parts := strings.Split(route.Path, "/")
		for i, p := range parts {
			switch {
			case p == ":n":
				parts[i] = "0"
			case p == ":what":
				parts[i] = "space"
			case strings.HasPrefix(p, ":"):
				parts[i] = uuid.NewString()
			}
		}
		owner.ip = own
		if strings.HasPrefix(route.Path, "/internal/") {
			owner.ip = "10.1.2.3"
		}
		in := &endless{}
		req := owner.request(route.Method, strings.Join(parts, "/"), "")
		if most, ok := larger[name]; ok {
			seen++
			req.Body, req.ContentLength = in, most+1
			if a := owner.send(req); a.Status != 413 || a.str("code") != "TOO_LARGE" || int64(a.num("most")) != most || in.read != 0 {
				t.Errorf("%s: %d %s after %d bytes, want at most %d", name, a.Status, a.Raw, in.read, most)
			}
			continue
		}
		req.Body, req.ContentLength = in, -1
		a := owner.send(req)
		if in.read > 64*kib+1 {
			t.Errorf("%s read %d bytes and answered %d", name, in.read, a.Status)
		}
		if a.Status == 413 && a.str("code") == "TOO_LARGE" && in.read == 64*kib+1 {
			stopped++
		}
	}
	same(t, "routes that take more", seen, len(larger))
	// The others take no body. If many more answer before they read, for example
	// because a session ended, this test says nothing about them any more.
	if stopped < 70 {
		t.Errorf("only %d of %d routes read until the limit stopped them", stopped, len(routes))
	}
}

// One person needs many pieces of content at once: a folder full of pictures, a
// film. That has a limit of its own, and the one for everything else stays.
func TestContentHasALimitOfItsOwn(t *testing.T) {
	w := newWorld(t)
	w.owner()
	ann := w.person(company.Member, "ann")
	file := ann.upload("a.txt", "one").good().str("id")
	w.limited()
	_, ann.r = w.process(testConfig(func(c *config.Config) { c.RateLimitRPS, c.RateLimitBurst = 5, 10 }))
	for i := range 60 {
		if a := ann.get("/api/items/" + file + "/content"); a.Status != 200 {
			t.Fatalf("picture %d: %d %s", i, a.Status, a.Raw)
		}
	}
	refused := func(path string, most int) (n int) {
		for range most {
			if a := ann.get(path); a.Status == 429 {
				a.is(429, "RATE_LIMITED")
				n++
			}
		}
		return n
	}
	if n := refused("/api/items/"+file, 40); n < 10 {
		t.Errorf("the limit for everything else: %d of 40 refused", n)
	}
	if n := refused("/api/items/"+file+"/content", 400); n == 0 {
		t.Error("content has no limit at all")
	}
}

func TestNotifications(t *testing.T) {
	w := newWorld(t)
	w.owner()
	ann, bob := w.person(company.Member, "ann"), w.person(company.Member, "bob")
	for _, name := range []string{"one", "two", "three"} {
		bob.share("item", bob.folder(name), ann, "viewer").good()
	}
	unread := func() int { t.Helper(); return ann.get("/api/notifications/unread").good().num("unread") }
	a := ann.get("/api/notifications").good()
	same(t, "her notifications", say(a.len("notifications"), a.num("unread"), a.str("notifications", 0, "kind"), a.str("notifications", 0, "data", "name"), a.at("notifications", 0, "read_at")), "3 3 files.shared three <nil>")
	same(t, "the newest one", ann.get("/api/notifications?limit=1").good().len("notifications"), 1)
	first, second := a.str("notifications", 0, "id"), a.str("notifications", 1, "id")

	read := func(p *person, ids ...string) int {
		t.Helper()
		return p.post("/api/notifications/read", obj{"ids": ids}).good().num("marked")
	}
	same(t, "one read", say(read(ann, first), read(ann, first), unread()), "1 0 2")
	same(t, "read by somebody else", say(read(bob, second), read(bob), unread()), "0 0 2")
	a = ann.get("/api/notifications").good()
	same(t, "which one", say(a.at("notifications", 0, "read_at") != nil, a.at("notifications", 1, "read_at") != nil), "true false")
	same(t, "all of them", say(read(ann), unread()), "2 0")
	ann.post("/api/notifications/read", obj{"ids": slices.Repeat([]string{first}, 201)}).is(400, "INVALID_REQUEST")
	same(t, "what Bob sees", bob.get("/api/notifications").good().len("notifications"), 0)
}
