package api_test

import (
	"fmt"
	"net/http"
	"strings"
	"testing"
	"time"

	"github.com/google/uuid"

	"avikeep/internal/company"
)

// link makes a public link and returns its id and the token in its address.
func (p *person) link(item string, more ...obj) (id, token string) {
	p.Helper()
	about := obj{"item_id": item, "may_download": true}
	for _, m := range more {
		for k, v := range m {
			about[k] = v
		}
	}
	a := p.post("/api/links", about).good()
	return a.str("link", "id"), tokenOf(a.str("address"))
}

func tokenOf(address string) string { _, token, _ := strings.Cut(address, "/s#"); return token }

func (b *browser) open(token string, password ...string) *answer {
	b.Helper()
	req := obj{"token": token}
	if len(password) > 0 {
		req["password"] = password[0]
	}
	return b.post("/api/public/links/open", req)
}

func TestPublicLinks(t *testing.T) {
	w := newWorld(t)
	w.owner()
	ann, bob := w.person(company.Member, "ann"), w.person(company.Member, "bob")
	folder := ann.folder("Press")
	sub := ann.folder("Photos", obj{"parent_id": folder})
	photo := ann.upload("sea.jpg", "sea", obj{"parent_id": sub, "mime": "image/jpeg"}).good().str("id")
	text := ann.upload("text.txt", "news", obj{"parent_id": folder}).good().str("id")
	private := ann.upload("private.txt", "private").good().str("id")

	made := ann.post("/api/links", obj{"item_id": folder, "label": "  For   the press ", "may_download": true}).good()
	id, address := made.str("link", "id"), made.str("address")
	if !strings.HasPrefix(address, site+"/s#") || len(tokenOf(address)) != 43 {
		t.Fatalf("the address %s", address)
	}
	token := tokenOf(address)
	same(t, "its label", made.str("link", "label"), "For the press")
	same(t, "the address again", ann.get("/api/links/"+id+"/address").good().str("address"), address)
	same(t, "ann's links", say(ann.get("/api/links").good().len("links"), ann.get("/api/items/"+folder+"/links").good().len("links")), "1 1")
	bob.post("/api/links", obj{"item_id": folder}).is(404, "NOT_FOUND")
	// The database does not hold what opens it.
	same(t, "the token as it is", one[int](w, `SELECT count(*) FROM links l WHERE to_jsonb(l)::text LIKE '%' || $1 || '%'`, token), 0)

	// A stranger opens it.
	v := w.browser()
	path := "/api/public/links/" + id
	v.get(path).is(401, "LINK_REOPEN")
	v.open("wrong").is(404, "NOT_FOUND")
	v.open("").is(404, "NOT_FOUND")
	a := v.open(token).good()
	same(t, "what they see", say(a.str("item", "name"), a.str("label"), a.str("maker"), a.str("company")), "Press For the press Ann Example Example Ltd")
	c := a.Header.Get("Set-Cookie")
	for _, part := range []string{"avikeep_link=", "Path=" + path, "HttpOnly", "Secure", "SameSite=Strict"} {
		if !strings.Contains(c, part) {
			t.Errorf("the cookie has no %s: %s", part, c)
		}
	}
	if strings.Contains(string(a.Raw)+c, "ann@example.com") {
		t.Error("a stranger learns ann's address")
	}
	same(t, "after a reload", v.get(path).good().str("item", "name"), "Press")
	same(t, "the folder", joined(v.get(path+"/items").good(), "items"), "Photos, text.txt")
	same(t, "a folder in it", joined(v.get(path+"/items?folder="+sub).good(), "items"), "sea.jpg")
	same(t, "a picture", string(v.get(path+"/items/"+photo+"/content").good().Raw), "sea")
	same(t, "a file to keep", v.get(path+"/items/"+text+"/content?download=1").good().Header.Get("Content-Disposition"), "attachment; filename=text.txt")
	same(t, "all of it", unzip(v.get(path+"/archive").good()), "Press/= Press/Photos/= Press/text.txt=news Press/Photos/sea.jpg=sea")
	same(t, "a part of it", unzip(v.get(path+"/archive?folder="+sub).good()), "Photos/= Photos/sea.jpg=sea")

	// And nothing else.
	v.get(path+"/items/"+private+"/content").is(404, "NOT_FOUND")
	v.get(path+"/items/"+folder+"/content").is(404, "NOT_FOUND")
	v.get(path+"/items?folder="+text).is(404, "NOT_FOUND")
	v.get(path+"/items?folder="+uuid.NewString()).is(404, "NOT_FOUND")
	v.get(path+"/archive?folder="+text).is(404, "NOT_FOUND")
	for _, p := range []string{"/items/" + text, "/items/" + text + "/content", "/spaces", "/auth/me", "/search?q=text", "/links/" + id + "/address"} {
		v.get("/api"+p).is(401, "SIGNED_OUT")
	}
	// What opens one link does not open another.
	other, otherToken := ann.link(private)
	req := v.request("GET", "/api/public/links/"+other, nil)
	for _, c := range v.jar.Cookies(v.request("GET", path, nil).URL) {
		req.AddCookie(c)
	}
	v.send(req).is(401, "LINK_REOPEN")
	v.open(otherToken).good()
	v.get("/api/public/links/" + other + "/items/" + private + "/content").good()
	v.get("/api/public/links/"+other+"/items/"+text+"/content").is(404, "NOT_FOUND")

	// Ann sees what happened, bob does not, and all of it is on record.
	h := ann.get("/api/links/" + id + "/history").good()
	kinds := map[string]int{}
	for i := range h.len("events") {
		kinds[h.str("events", i, "kind")]++
	}
	same(t, "the history", fmt.Sprint(kinds), "map[download:3 open:1 view:1]")
	same(t, "from where", say(h.str("events", 0, "ip"), h.str("events", 0, "location")), v.ip+" Test City")
	bob.get("/api/links/"+id+"/history").is(404, "NOT_FOUND")
	same(t, "the audit log", say(w.audited("link.created"), w.audited("link.open"), w.audited("link.download")), "2 2 3")

	ann.delete("/api/links/" + id).good()
	v.get(path+"/items").is(410, "LINK_CLOSED")
	v.open(token).is(404, "NOT_FOUND")
}

func TestLinksDuringMaintenance(t *testing.T) {
	w := newWorld(t)
	owner := w.owner()
	ann := w.person(company.Member, "ann")
	file := ann.upload("a.txt", "abc").good().str("id")
	id, token := ann.link(file)
	path := "/api/public/links/" + id
	v := w.browser()
	v.open(token).good()

	owner.reauth()
	owner.put("/api/admin/company/maintenance", obj{"on": true, "note": "Moving to a new disk"}).good()
	same(t, "what a visitor is told", v.open(token).is(503, "MAINTENANCE_MODE").str("note"), "Moving to a new disk")
	for _, address := range []string{path, path + "/items/" + file + "/content", path + "/items/" + file + "/content?download=1"} {
		v.get(address).is(503, "MAINTENANCE_MODE")
	}
	owner.put("/api/admin/company/maintenance", obj{"on": false}).good()
	same(t, "the file, afterwards", string(v.get(path+"/items/"+file+"/content").good().Raw), "abc")
}

func TestLinkPasswords(t *testing.T) {
	w := newWorld(t)
	w.owner()
	ann := w.person(company.Member, "ann")
	file := ann.upload("a.txt", "x").good().str("id")
	ann.post("/api/links", obj{"item_id": file, "password": "short"}).is(400, "LINK_PASSWORD_SHORT")
	id, token := ann.link(file, obj{"password": "a long password"})
	v := w.browser()
	v.open(token).is(401, "LINK_PASSWORD")
	v.open(token, "not this one").is(401, "LINK_PASSWORD_WRONG")
	v.open(token, "a long password").good()
	path := "/api/public/links/" + id
	v.get(path + "/items/" + file + "/content").good()

	// Changing other settings leaves the password; a new one shuts out those who
	// knew the old one.
	settings := obj{"label": "x", "may_download": true}
	same(t, "it still has one", ann.patch("/api/links/"+id, settings).good().at("link", "has_password"), true)
	v.get(path).good()
	settings["password"] = "another password"
	ann.patch("/api/links/"+id, settings).good()
	v.get(path+"/items/"+file+"/content").is(401, "LINK_REOPEN")
	v.open(token, "a long password").is(401, "LINK_PASSWORD_WRONG")
	settings["password"] = ""
	same(t, "without", ann.patch("/api/links/"+id, settings).good().at("link", "has_password"), false)
	w.browser().open(token).good()

	// Guessing is slow, from however many addresses.
	settings["password"] = "a third password"
	ann.patch("/api/links/"+id, settings).good()
	refused := 0
	for i := range 12 {
		a := w.browser().open(token, fmt.Sprint("guess number ", i))
		if a.Status == 429 {
			refused++
			a.is(429, "RATE_LIMITED")
		} else {
			a.is(401, "LINK_PASSWORD_WRONG")
		}
	}
	if refused < 4 { // ten in a row, of which three were used above
		t.Errorf("only %d of 12 guesses were refused", refused)
	}
	same(t, "on record", w.audited("link.wrong_password", "result = 'failure'") > 8, true)
	// That does not close the door to those who are inside or to other links.
	_, open := ann.link(file, obj{"password": "a long password"})
	w.browser().open(open, "a long password").good()
}

func TestLinksForViewing(t *testing.T) {
	w := newWorld(t)
	w.owner()
	ann := w.person(company.Member, "ann")
	folder := ann.folder("Drafts")
	in := obj{"parent_id": folder}
	pdf := ann.upload("a.pdf", "pdf", in, obj{"mime": "application/pdf"}).good().str("id")
	drawing := ann.upload("a.svg", "svg", in, obj{"mime": "image/svg+xml"}).good().str("id")
	other := ann.upload("a.bin", "bin", in, obj{"mime": "application/zip"}).good().str("id")
	id, token := ann.link(folder, obj{"may_download": false})
	path := "/api/public/links/" + id
	v := w.browser()
	same(t, "may download", v.open(token).good().at("may_download"), false)
	v.get(path + "/items/" + pdf + "/content").good()
	v.get(path + "/items/" + drawing + "/content").good()
	v.get(path+"/items/"+pdf+"/content?download=1").is(403, "LINK_VIEW_ONLY")
	v.get(path+"/items/"+other+"/content").is(403, "LINK_VIEW_ONLY")
	v.get(path+"/archive").is(403, "LINK_VIEW_ONLY")
	ann.post("/api/links", obj{"item_id": folder, "may_download": false, "max_downloads": 3}).is(400, "INVALID_REQUEST")
}

func TestLinksWithALimit(t *testing.T) {
	w := newWorld(t)
	w.owner()
	ann := w.person(company.Member, "ann")
	content := noise(1 << 20)
	file := ann.upload("a.txt", content).good().str("id")
	id, token := ann.link(file, obj{"max_downloads": 2})
	path := "/api/public/links/" + id
	get := path + "/items/" + file + "/content?download=1"
	first, second := w.browser(), w.browser()
	same(t, "two left", say(first.open(token).good().num("downloads_left"), second.open(token).good().at("may_view")), "2 false")
	first.get(path+"/items/"+file+"/content").is(403, "LINK_DOWNLOAD_ONLY")
	first.get(get).good()
	// The last one is counted when it begins, and whoever began it gets all of
	// it.
	a := second.sendTo(second.request("GET", get, nil), &halfway{after: 100_000, then: func() {
		first.get(get).is(410, "LINK_CLOSED")
	}})
	if a.Cut || string(a.Raw) != content {
		t.Errorf("the last download: cut %v after %d bytes", a.Cut, len(a.Raw))
	}
	same(t, "why it is closed", second.get(get).is(410, "LINK_CLOSED").str("why"), "used_up")
	same(t, "for everybody", w.browser().open(token).is(410, "LINK_CLOSED").str("why"), "used_up")
	same(t, "counted", ann.get("/api/links").good().num("links", 0, "downloads"), 2)
	// A part of the file is a download as well.
	id, token = ann.link(file, obj{"max_downloads": 1})
	v := w.browser()
	v.open(token).good()
	req := v.request("GET", "/api/public/links/"+id+"/items/"+file+"/content?download=1", nil)
	req.Header.Set("Range", "bytes=1-")
	same(t, "a part", v.send(req).good().Status, 206)
	v.get("/api/public/links/"+id+"/items/"+file+"/content?download=1").is(410, "LINK_CLOSED")
}

func TestLinksThatEnd(t *testing.T) {
	w := newWorld(t)
	owner := w.owner()
	ann, bob := w.person(company.Member, "ann"), w.person(company.Member, "bob")
	team := w.team(owner, "Marketing", ann, bob)
	content := noise(3 << 20)
	file := ann.upload("a.bin", content, obj{"space_id": team}).good().str("id")
	soon := time.Now().Add(time.Hour)
	ann.post("/api/links", obj{"item_id": file, "expires_at": time.Now().Add(-time.Hour)}).is(400, "INVALID_REQUEST")

	for name, c := range map[string]struct {
		end  func(id string)
		why  string
		undo func()
	}{
		"it expired": {func(id string) { w.exec(`UPDATE links SET expires_at = now() WHERE id = $1`, id) }, "expired", func() {}},
		"the file went to the trash": {func(string) { bob.post("/api/items/trash", obj{"ids": []string{file}}).good() }, "closed", func() {
			bob.post("/api/items/restore", obj{"ids": []string{bob.get("/api/spaces/"+team+"/trash").good().str("items", 0, "id")}}).good()
		}},
		"its maker may not share it any more": {func(string) { w.exec(`UPDATE grants SET role = 2 WHERE space_id = $1 AND user_id = $2`, team, ann.id) }, "closed",
			func() { w.exec(`UPDATE grants SET role = 3 WHERE space_id = $1 AND user_id = $2`, team, ann.id) }},
		"its maker was suspended": {func(string) { w.exec(`UPDATE users SET status = 'suspended' WHERE id = $1`, ann.id) }, "closed",
			func() { w.exec(`UPDATE users SET status = 'active' WHERE id = $1`, ann.id) }},
		"the company allows none": {func(string) { w.policy(func(p *company.Policy) { p.PublicLinks = company.LinksDisabled }) }, "closed",
			func() { w.policy(func(p *company.Policy) { p.PublicLinks = company.LinksAllowed }) }},
		"it was removed": {func(id string) { w.exec(`DELETE FROM links WHERE id = $1`, id) }, "", func() {}},
	} {
		if ann.sessions() == 0 {
			ann.signIn().good()
		}
		id, token := ann.link(file, obj{"expires_at": soon})
		v := w.browser()
		v.open(token).good()
		path := "/api/public/links/" + id
		// In the middle of a download, and for whoever comes later.
		a := v.sendTo(v.request("GET", path+"/items/"+file+"/content?download=1", nil), &halfway{after: 200_000, then: func() { c.end(id) }})
		if !a.Cut || len(a.Raw) > len(content)/2 {
			t.Errorf("%s: a running download went on: cut %v after %d bytes", name, a.Cut, len(a.Raw))
		}
		v.get(path).is(410, "LINK_CLOSED")
		if c.why == "" {
			w.browser().open(token).is(404, "NOT_FOUND")
		} else {
			same(t, name, w.browser().open(token).is(410, "LINK_CLOSED").str("why"), c.why)
		}
		c.undo()
	}
}

func TestLinkRules(t *testing.T) {
	w := newWorld(t)
	owner := w.owner()
	ann := w.person(company.Member, "ann")
	file := ann.upload("a.txt", "x").good().str("id")
	year := time.Now().AddDate(1, 0, 0)

	w.policy(func(p *company.Policy) { p.LinkPasswordRequired = true })
	ann.post("/api/links", obj{"item_id": file}).is(409, "LINK_NEEDS_PASSWORD")
	id, _ := ann.link(file, obj{"password": "a long password"})
	ann.patch("/api/links/"+id, obj{"password": ""}).is(409, "LINK_NEEDS_PASSWORD")
	w.policy(func(p *company.Policy) { p.LinkPasswordRequired = false; n := 30; p.LinkMaxDays = &n })
	ann.post("/api/links", obj{"item_id": file}).is(409, "LINK_TOO_LONG")
	ann.post("/api/links", obj{"item_id": file, "expires_at": year}).is(409, "LINK_TOO_LONG")
	w.policy(func(p *company.Policy) { p.LinkMaxDays = nil; p.PublicLinks = company.LinksDisabled })
	ann.post("/api/links", obj{"item_id": file}).is(403, "LINKS_OFF")

	// With approval, a link opens when an administrator said yes.
	w.policy(func(p *company.Policy) { p.PublicLinks = company.LinksApproval })
	made := ann.post("/api/links", obj{"item_id": file, "may_download": false}).good()
	id, token := made.str("link", "id"), tokenOf(made.str("address"))
	same(t, "waiting", made.str("link", "state"), "pending")
	same(t, "the owner was asked", owner.notices("link.approval_requested"), 1)
	same(t, "a visitor", w.browser().open(token).is(410, "LINK_CLOSED").str("why"), "pending")
	_, err := w.d.DecideLink(w.ctx, w.actor(owner), uuid.MustParse(id), true, "")
	w.ok(err)
	v := w.browser()
	v.open(token).good()
	// More than what was approved has to be approved again.
	same(t, "a new label", ann.patch("/api/links/"+id, obj{"label": "x", "may_download": false}).good().str("link", "state"), "active")
	same(t, "a password", ann.patch("/api/links/"+id, obj{"may_download": false, "password": "a long password"}).good().str("link", "state"), "active")
	same(t, "downloads too", ann.patch("/api/links/"+id, obj{"may_download": true}).good().str("link", "state"), "pending")
	same(t, "asked again", owner.notices("link.approval_requested"), 2)
	v.get("/api/public/links/"+id).is(410, "LINK_CLOSED")
	same(t, "administrators do not ask themselves", owner.post("/api/links", obj{"item_id": owner.upload("o.txt", "x").good().str("id")}).good().str("link", "state"), "active")
}

// A link's page belongs to this site only.
func TestLinksFromOtherSites(t *testing.T) {
	w := newWorld(t)
	w.owner()
	ann := w.person(company.Member, "ann")
	_, token := ann.link(ann.upload("a.txt", "x").good().str("id"))
	req := w.browser().request("POST", "/api/public/links/open", obj{"token": token})
	req.Header.Set("Sec-Fetch-Site", "cross-site")
	req.Header.Set("Origin", "https://evil.example")
	w.browser().send(req).is(http.StatusForbidden, "OTHER_SITE")
}
