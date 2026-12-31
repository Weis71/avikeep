package api_test

import (
	"crypto/ed25519"
	"encoding/csv"
	"encoding/json"
	"strings"
	"testing"
	"time"

	"github.com/google/uuid"

	"avikeep/internal/audit"
	"avikeep/internal/company"
	"avikeep/internal/db"
	"avikeep/internal/secalert"
)

// Every route of the administration, with the roles that get in. The table is
// checked against the router: a route that is missing here fails the test.
func TestAdministrationPermissions(t *testing.T) {
	w := newWorld(t)
	owner := w.owner()
	people := map[string]*person{"owner": owner, "admin": w.person(company.Admin, "ada"), "auditor": w.person(company.Auditor, "aud"), "member": w.person(company.Member, "mia")}
	const (
		all    = "owner admin auditor"
		admins = "owner admin"
		owners = "owner"
	)
	routes := map[string]string{
		"GET /overview": all, "GET /security": all, "GET /people": all, "GET /people/export": all, "GET /people/:id": all, "GET /people/:id/sign-ins": all,
		"GET /sessions": all, "GET /groups/:id/members": all, "GET /spaces": all, "GET /visits": all, "GET /links": all, "GET /company": all,
		"GET /audit": all, "GET /audit/actions": all, "GET /audit/export": all, "GET /audit/check": all, "POST /audit/check": all, "GET /alerts": all,

		"POST /people": admins, "PATCH /people/:id": admins, "PUT /people/:id/role": admins, "POST /people/:id/suspend": admins, "POST /people/:id/reactivate": admins,
		"POST /people/:id/sign-out": admins, "POST /people/:id/password": admins, "DELETE /people/:id/two-factor": admins, "DELETE /people/:id": admins,
		"DELETE /sessions/:session": admins, "POST /groups": admins, "PATCH /groups/:id": admins, "DELETE /groups/:id": admins,
		"PUT /groups/:id/members/:person": admins, "DELETE /groups/:id/members/:person": admins, "POST /spaces": admins, "PATCH /spaces/:id": admins,
		"DELETE /spaces/:id": admins, "POST /links/:id/decide": admins, "DELETE /links/:id": admins, "PUT /company/policy": admins, "GET /system": admins, "GET /ai": admins,
		"POST /alerts/:id/resolve": admins, "GET /announcements": admins, "POST /announcements": admins, "DELETE /announcements/:id": admins,

		"PUT /company/name": owners, "PUT /company/maintenance": owners, "GET /settings": owners, "PUT /settings": owners, "POST /system/test-mail": owners,
		"GET /backups": owners, "POST /backups": owners, "POST /backups/key/show": owners, "POST /backups/key/saved": owners, "POST /backups/key/new": owners,
	}
	engine, err := w.h.Routes()
	w.ok(err)
	for _, r := range engine.Routes() {
		if path, ok := strings.CutPrefix(r.Path, "/api/admin"); ok && routes[r.Method+" "+path] == "" {
			t.Errorf("%s %s is not in the table", r.Method, path)
		}
	}
	call := func(p *person, route string, ids map[string]string) *answer {
		method, path, _ := strings.Cut(route, " ")
		for name, id := range ids {
			path = strings.ReplaceAll(path, name, id)
		}
		return p.do(method, "/api/admin"+path, obj{})
	}

	// Those who may get in, with ids that do not exist: nobody is turned away
	// at the door.
	for route, allowed := range routes {
		ids := map[string]string{":id": uuid.NewString(), ":session": uuid.NewString(), ":person": uuid.NewString()}
		for role, p := range people {
			if strings.Contains(allowed, role) {
				call(p, route, ids)
			}
		}
	}
	for _, role := range []string{"owner", "admin", "auditor", "member"} {
		if n := w.audited("access.denied", `actor_role = '`+role+`'`); n > 0 {
			t.Errorf("%s was refused %d times where the table lets them in, first at %s", role, n,
				one[string](w, `SELECT min(details::jsonb->>'path') FROM audit_log WHERE action = 'access.denied' AND actor_role = $1`, role))
		}
	}

	// Everybody else, with ids that exist: they learn nothing, and nothing
	// happens.
	mia := people["member"]
	link, _ := mia.link(mia.upload("a.txt", "x").good().str("id"))
	w.ok(w.d.SetGroupMember(w.ctx, w.actor(owner), uuid.MustParse(owner.post("/api/admin/groups", obj{"name": "G"}).good().str("id")), mia.id, true))
	announcement := owner.post("/api/admin/announcements", obj{"severity": "info", "title": "T", "body": "B"}).good().str("id")
	_, err = w.d.RaiseAlert(w.ctx, db.AlertEvent{Severity: "medium", Category: secalert.DeniedRequests, IP: "9.9.9.9"})
	w.ok(err)
	things := map[string]string{
		"people": mia.id.String(), "groups": one[string](w, `SELECT id::text FROM groups`), "spaces": w.team(owner, "T", mia), "links": link,
		"announcements": announcement, "alerts": one[string](w, `SELECT id::text FROM security_alerts LIMIT 1`),
		"sessions": one[string](w, `SELECT id::text FROM sessions WHERE user_id = $1`, mia.id),
	}
	w.soon("the end of the owner's backup", func() bool { return one[int](w, `SELECT count(*) FROM server_backups WHERE state = 'running'`) == 0 })
	before := one[int64](w, `SELECT max(seq) FROM audit_log`)
	for route, allowed := range routes {
		_, path, _ := strings.Cut(route, " ")
		thing := things[strings.Split(path, "/")[1]]
		if strings.Contains(path, "/:") && thing == "" {
			t.Fatalf("no example for %s", route)
		}
		ids := map[string]string{":id": thing, ":session": thing, ":person": mia.id.String()}
		for role, p := range people {
			if strings.Contains(allowed, role) {
				continue
			}
			if a := call(p, route, ids); a.Status != 404 || string(a.Raw) != `{"code":"NOT_FOUND","error":"not found"}` {
				t.Errorf("%s as %s: %d %s", route, role, a.Status, a.Raw)
			}
		}
		method, _, _ := strings.Cut(route, " ")
		if a := w.browser().do(method, "/api/admin"+path, obj{}); a.Status != 401 && a.Status != 403 {
			t.Errorf("%s without a session: %d", route, a.Status)
		}
	}
	same(t, "what they did", one[string](w, `SELECT string_agg(DISTINCT action, ' ') FROM audit_log WHERE seq > $1`, before), "access.denied")
}

func TestManagingPeople(t *testing.T) {
	w := newWorld(t)
	owner := w.owner()
	admin := w.person(company.Admin, "ada")
	first := "7KQ2M-XR4TD-9HFWN-C3VJP"
	req := func(more ...obj) obj {
		o := obj{"email": " New@Example.com ", "name": "  Nele   New ", "role": "member", "password": passwordOf(first)}
		for _, m := range more {
			for k, v := range m {
				o[k] = v
			}
		}
		return o
	}
	for name, c := range map[string]struct {
		change obj
		status int
		code   string
	}{
		"no address":        {obj{"email": "nele"}, 400, "EMAIL_INVALID"},
		"no name":           {obj{"name": " "}, 400, "NAME_INVALID"},
		"no role":           {obj{"role": "king"}, 400, "INVALID_REQUEST"},
		"a password itself": {obj{"password": obj{"sign_in_key": first, "salt": "x", "iterations": 1}}, 400, "PASSWORD_FORMAT"},
		"a negative quota":  {obj{"quota_bytes": -1}, 400, "INVALID_REQUEST"},
		"a taken address":   {obj{"email": "ADA@example.com"}, 409, "EMAIL_TAKEN"},
		"a role above":      {obj{"role": "admin"}, 403, "NOT_ALLOWED"},
		"a group of dreams": {obj{"groups": []string{uuid.NewString()}}, 404, "NOT_FOUND"},
	} {
		if a := admin.post("/api/admin/people", req(c.change)); a.Status != c.status || a.JSON["code"] != c.code {
			t.Errorf("%s: %d %s", name, a.Status, a.Raw)
		}
	}
	group := admin.post("/api/admin/groups", obj{"name": "Sales"}).good().str("id")
	a := admin.post("/api/admin/people", req(obj{"groups": []string{group}, "quota_bytes": 5000})).good()
	id := a.str("person", "id")
	same(t, "the new person", say(a.str("person", "email"), a.str("person", "name"), a.at("person", "must_change_password"), a.num("person", "quota_bytes"),
		a.str("groups", 0, "name"), a.at("person", "may_manage")), "new@example.com Nele New true 5000 Sales true")
	nele := &person{browser: w.browser(), id: uuid.MustParse(id), email: "new@example.com", password: first, keyCheck: strings.Repeat("ab", 32)}
	nele.signIn().good()
	nele.ownPassword("a password of her own", false).good()
	nele.saveRecoveryKey()

	// Lists.
	same(t, "searching", say(admin.get("/api/admin/people?q=nele").good().num("total"), admin.get("/api/admin/people?role=member&group="+group).good().len("people")), "1 1")
	same(t, "who is signed in", owner.get("/api/admin/sessions").good().len("sessions"), 3)
	same(t, "her sign-ins", owner.get("/api/admin/people/"+id+"/sign-ins").good().num("total") > 0, true)

	// Changes.
	path := "/api/admin/people/" + id
	admin.stale()
	admin.patch(path, obj{"name": "X"}).is(403, "REAUTH_REQUIRED")
	admin.delete(path).is(403, "REAUTH_REQUIRED")
	admin.reauth().good()
	a = admin.patch(path, obj{"name": "Nele Nice", "quota_bytes": nil, "download_limit": 100_000}).good()
	same(t, "changed", say(a.str("person", "name"), a.at("person", "quota_bytes"), a.num("person", "download_limit")), "Nele Nice <nil> 100000")
	a = admin.patch(path, obj{"download_limit": nil}).good()
	same(t, "the rest stays", say(a.str("person", "name"), a.at("person", "download_limit")), "Nele Nice <nil>")
	admin.patch(path, obj{"download_limit": 5}).is(400, "INVALID_REQUEST")
	admin.patch(path, obj{"email": "nice@example.com"}).good()
	same(t, "she is told", nele.notices("account.email_changed"), 1)
	w.got("new@example.com", "was changed")
	nele.email = "nice@example.com"
	nele.signIn().good()

	// Suspending ends everything at once.
	admin.post(path+"/suspend", obj{"reason": "On leave"}).good()
	nele.get("/api/auth/me").is(401, "SIGNED_OUT")
	same(t, "the reason", nele.signIn().is(403, "ACCOUNT_DISABLED").str("reason"), "On leave")
	admin.post(path+"/reactivate", nil).good()
	nele.signIn().good()
	admin.post(path+"/sign-out", nil).good()
	nele.get("/api/auth/me").is(401, "SIGNED_OUT")
	nele.signIn().good()
	one := admin.get(path).good().str("open_sessions", 0, "id")
	admin.delete("/api/admin/sessions/" + one).good()
	nele.get("/api/auth/me").is(401, "SIGNED_OUT")
	nele.signIn().good()

	// A new first password signs her out, and she hears about it. What only she
	// can read stays closed until she proves who she is.
	admin.post(path+"/password", obj{"password": passwordOf("another first password")}).good()
	w.got("nice@example.com", "security changed")
	nele.get("/api/auth/me").is(401, "SIGNED_OUT")
	nele.signIn().is(401, "INVALID_CREDENTIALS")
	nele.password = "another first password"
	same(t, "what she has to do", nele.signIn().good().str("step"), "password")
	same(t, "her key is locked", admin.get(path).good().at("person", "key_locked"), true)

	// Administrators do not touch each other; owners do.
	other := w.person(company.Admin, "ben")
	for _, a := range []*answer{
		admin.patch("/api/admin/people/"+other.id.String(), obj{"name": "X"}),
		admin.post("/api/admin/people/"+owner.id.String()+"/suspend", obj{}),
		admin.put("/api/admin/people/"+id+"/role", obj{"role": "admin"}),
		admin.put("/api/admin/people/"+admin.id.String()+"/role", obj{"role": "owner"}),
		admin.post("/api/admin/people/"+other.id.String()+"/password", obj{"password": passwordOf("x")}),
		admin.do("DELETE", "/api/admin/people/"+other.id.String()+"/two-factor", nil),
	} {
		a.is(403, "NOT_ALLOWED")
	}
	owner.do("DELETE", "/api/admin/people/"+other.id.String()+"/two-factor", nil).good()
	same(t, "ben is told", other.notices("account.two_factor_reset"), 1)
	other.get("/api/auth/me").is(401, "SIGNED_OUT")
	owner.put(path+"/role", obj{"role": "auditor"}).good()
	same(t, "her role", owner.get(path).good().str("person", "role"), "auditor")

	// The last owner stays.
	mine := "/api/admin/people/" + owner.id.String()
	owner.put(mine+"/role", obj{"role": "admin"}).is(409, "LAST_OWNER")
	owner.put("/api/admin/people/"+admin.id.String()+"/role", obj{"role": "owner"}).good()
	owner.put(mine+"/role", obj{"role": "member"}).good()
	owner.get("/api/admin/overview").is(404, "NOT_FOUND")
	owner.get("/api/spaces").good()
}

func TestDeletingPeople(t *testing.T) {
	w := newWorld(t)
	owner := w.owner()
	ann, bob, cem := w.person(company.Member, "ann"), w.person(company.Member, "bob"), w.person(company.Member, "cem")
	file := ann.upload("Contract.txt", "signed").good().str("id")
	path := "/api/admin/people/" + ann.id.String()
	remove := func(p *person, body obj) *answer {
		return owner.do("DELETE", "/api/admin/people/"+p.id.String(), body)
	}
	remove(ann, obj{}).is(409, "CONFIRM_MISMATCH")
	remove(ann, obj{"confirm": "bob@example.com"}).is(409, "CONFIRM_MISMATCH")
	remove(ann, obj{"confirm": ann.email, "team_folder": "From Ann"}).is(400, "INVALID_REQUEST")
	remove(ann, obj{"confirm": ann.email, "team_folder": "From Ann", "manager": ann.id}).is(400, "INVALID_REQUEST")
	ann.get("/api/auth/me").good()
	remove(ann, obj{"confirm": "ANN@example.com", "team_folder": "From Ann", "manager": bob.id}).good()
	ann.get("/api/auth/me").is(401, "SIGNED_OUT")
	owner.get(path).is(404, "NOT_FOUND")
	same(t, "bob has her files", bob.content(file), "signed")
	same(t, "and was told", bob.notices("files.shared"), 1)
	cem.upload("mine.txt", "x").good()
	remove(cem, obj{"confirm": cem.email}).good()
	same(t, "cem's files are gone", one[int](w, `SELECT count(*) FROM items WHERE name = 'mine.txt'`), 0)
	same(t, "and wait to be removed from the disk", one[int](w, `SELECT count(*) FROM blob_deletions`), 1)
	remove(owner, obj{"confirm": owner.email}).is(403, "NOT_ALLOWED")
}

func TestCompanyRules(t *testing.T) {
	w := newWorld(t)
	owner := w.owner()
	admin, ann := w.person(company.Admin, "ada"), w.person(company.Member, "ann")
	a := admin.get("/api/admin/company").good()
	policy, _ := a.at("company", "policy").(map[string]any)
	with := func(k string, v any) obj {
		o := obj{}
		for name, old := range policy {
			o[name] = old
		}
		o[k] = v
		return o
	}
	put := func(p *person, k string, v any) *answer { return p.put("/api/admin/company/policy", with(k, v)) }

	b := put(admin, "session_idle_minutes", 1).is(400, "POLICY_INVALID")
	same(t, "the field", b.str("field"), "session_idle_minutes")
	put(admin, "admins_open_personal", false).is(403, "OWNER_ONLY")
	put(owner, "admins_open_personal", false).good()
	policy["admins_open_personal"] = false

	// Nobody shuts themselves out with the list of networks.
	put(admin, "ip_allowlist", []string{"10.0.0.0/8"}).is(409, "WOULD_LOCK_YOU_OUT")
	put(admin, "ip_allowlist", []string{"nonsense"}).is(400, "POLICY_INVALID")
	put(admin, "ip_allowlist", []string{admin.ip, owner.ip}).good()
	ann.get("/api/spaces").is(403, "NETWORK_BLOCKED")
	put(admin, "ip_allowlist", []string{}).good()
	ann.get("/api/spaces").good()

	// Two-factor for everybody takes effect at once.
	put(admin, "require_2fa", true).good()
	ann.get("/api/spaces").is(403, "TWO_FACTOR_REQUIRED")
	ann.reauth().good()
	ann.addTwoFactor()
	ann.get("/api/spaces").good()

	owner.put("/api/admin/company/name", obj{"name": "  New   Name "}).good()
	owner.put("/api/admin/company/name", obj{"name": ""}).is(400, "BAD_NAME")
	same(t, "its name", ann.get("/api/auth/me").good().str("company", "name"), "New Name")

	// Maintenance keeps everybody but administrators out.
	owner.put("/api/admin/company/maintenance", obj{"on": true, "note": "Back at noon"}).good()
	same(t, "what ann reads", ann.get("/api/spaces").is(503, "MAINTENANCE_MODE").str("note"), "Back at noon")
	admin.get("/api/spaces").good()
	owner.put("/api/admin/company/maintenance", obj{"on": false}).good()
	ann.get("/api/spaces").good()

	s := owner.get("/api/admin/settings").good()
	same(t, "there is a file for places", s.at("places_file"), any(true))
	s.JSON["backup_hour"] = 24
	owner.put("/api/admin/settings", s.JSON).is(400, "INVALID_REQUEST")
	s.JSON["backup_hour"] = 5
	same(t, "the hour", owner.put("/api/admin/settings", s.JSON).good().num("backup_hour"), 5)
	same(t, "on record", say(w.audited("policy.changed"), w.audited("settings.changed")), "4 1")
}

func TestManagingSpaces(t *testing.T) {
	w := newWorld(t)
	owner := w.owner()
	admin, ann := w.person(company.Admin, "ada"), w.person(company.Member, "ann")
	admin.post("/api/admin/spaces", obj{"name": "Sales"}).is(400, "INVALID_REQUEST")
	id := admin.post("/api/admin/spaces", obj{"name": " Sales ", "description": "Offers", "quota_bytes": 1000, "managers": []uuid.UUID{ann.id}}).good().str("id")
	admin.post("/api/admin/spaces", obj{"name": "SALES", "managers": []uuid.UUID{ann.id}}).is(409, "NAME_TAKEN")
	same(t, "ann is told", ann.notices("files.shared"), 1)
	ann.upload("a.txt", "12345", obj{"space_id": id}).good()
	list := owner.get("/api/admin/spaces?kind=team").good()
	same(t, "the list", say(list.num("total"), list.str("spaces", 0, "name"), list.num("spaces", 0, "files"), list.num("spaces", 0, "used_bytes"), list.num("spaces", 0, "members")), "1 Sales 1 5 1")
	same(t, "administrators see no names of files in it", strings.Contains(string(list.Raw), "a.txt"), false)
	same(t, "personal ones", owner.get("/api/admin/spaces?kind=personal&q=ann").good().num("total"), 1)
	path := "/api/admin/spaces/" + id
	admin.patch(path, obj{"name": "Sales 2", "quota_bytes": nil}).good()
	same(t, "changed", say(ann.get("/api/spaces/"+id).good().str("name"), ann.get("/api/spaces/"+id).good().at("quota_bytes")), "Sales 2 <nil>")
	admin.do("DELETE", path, obj{"confirm": "Sales"}).is(409, "CONFIRM_MISMATCH")
	admin.do("DELETE", "/api/admin/spaces/"+ann.home(), obj{"confirm": "ann"}).is(403, "NOT_ALLOWED")
	admin.do("DELETE", path, obj{"confirm": "Sales 2"}).good()
	ann.get("/api/spaces/"+id).is(404, "NOT_FOUND")
}

func TestManagingLinks(t *testing.T) {
	w := newWorld(t)
	owner := w.owner()
	admin, ann := w.person(company.Admin, "ada"), w.person(company.Member, "ann")
	w.policy(func(p *company.Policy) { p.PublicLinks = company.LinksApproval })
	id, token := ann.link(ann.upload("a.txt", "x").good().str("id"))
	list := admin.get("/api/admin/links?state=pending").good()
	same(t, "waiting", say(list.num("waiting"), list.str("links", 0, "maker_email"), list.str("links", 0, "item_name")), "1 ann@example.com a.txt")
	if strings.Contains(string(list.Raw), token) {
		t.Error("the list contains what opens a link")
	}
	admin.get("/api/links/"+id+"/address").is(404, "NOT_FOUND")
	admin.post("/api/admin/links/"+id+"/decide", obj{}).is(400, "INVALID_REQUEST")
	admin.post("/api/admin/links/"+id+"/decide", obj{"approve": false, "note": "Use the team folder"}).good()
	same(t, "ann is told", ann.notices("link.rejected"), 1)
	same(t, "and reads why", ann.get("/api/links").good().str("links", 0, "note"), "Use the team folder")
	w.browser().open(token).is(410, "LINK_CLOSED")
	admin.post("/api/admin/links/"+id+"/decide", obj{"approve": true}).is(404, "NOT_FOUND")

	id, token = ann.link(ann.upload("b.txt", "x").good().str("id"))
	owner.post("/api/admin/links/"+id+"/decide", obj{"approve": true}).good()
	w.browser().open(token).good()
	admin.get("/api/links/" + id + "/history").good()
	admin.delete("/api/admin/links/" + id).good()
	w.browser().open(token).is(404, "NOT_FOUND")
	same(t, "ann hears about it", ann.notices("link.removed_by_admin"), 1)
}

// ── The audit log ───────────────────────────────────────────────────────────

func TestReadingTheAuditLog(t *testing.T) {
	w := newWorld(t)
	owner := w.owner()
	auditor, ann := w.person(company.Auditor, "aud"), w.person(company.Member, "ann")
	file := ann.upload("=cmd|'calc'!A0.txt", "x").good().str("id")
	ann.content(file)
	since := time.Now().Add(-time.Hour).UTC().Format(time.RFC3339)

	a := auditor.get("/api/admin/audit?actor=" + ann.id.String() + "&actions=file.&from=" + since).good()
	same(t, "what ann did", say(a.len("entries"), a.str("entries", 0, "action"), a.str("entries", 0, "actor_email"), a.str("entries", 0, "target_id") == file), "2 file.viewed ann@example.com true")
	same(t, "with the place", a.str("entries", 0, "location"), "Test City")
	a = auditor.get("/api/admin/audit?limit=1").good()
	last := a.num("entries", 0, "seq")
	next := auditor.get("/api/admin/audit?limit=1&before=" + a.str("x") + json.Number(say(last)).String()).good()
	same(t, "the next page", next.num("entries", 0, "seq"), last-1)
	for _, bad := range []string{"actor=x", "from=yesterday", "before=-1", "before=x"} {
		auditor.get("/api/admin/audit?"+bad).is(400, "INVALID_REQUEST")
	}
	same(t, "kinds", auditor.get("/api/admin/audit/actions").good().len("actions") > 5, true)

	// The export can be checked without this server.
	a = auditor.get("/api/admin/audit/export?format=jsonl").good()
	lines := strings.Split(strings.TrimSpace(string(a.Raw)), "\n")
	var end struct {
		Proof db.AuditProof `json:"proof"`
	}
	w.ok(json.Unmarshal([]byte(lines[len(lines)-1]), &end))
	var entries []audit.Entry
	for _, l := range lines[:len(lines)-1] {
		var e audit.Entry
		w.ok(json.Unmarshal([]byte(l), &e))
		entries = append(entries, e)
	}
	same(t, "the last entry is the export itself", entries[len(entries)-1].Action, "audit.exported")
	if err := checkExport(entries, end.Proof); err != "" {
		t.Errorf("the export: %s", err)
	}
	entries[3].ActorEmail = "somebody@example.com"
	if checkExport(entries, end.Proof) == "" {
		t.Error("a changed export looks right")
	}

	a = owner.get("/api/admin/audit/export?format=csv&actions=file.uploaded").good()
	rows, err := csv.NewReader(strings.NewReader(string(a.Raw))).ReadAll()
	w.ok(err)
	same(t, "a name that looks like a formula", say(len(rows), rows[1][7]), "2 '=cmd|'calc'!A0.txt")
	auditor.get("/api/admin/audit/export?format=xml").is(400, "INVALID_REQUEST")

	// The check, and what happens when somebody changed the database by hand.
	auditor.post("/api/admin/audit/check", nil).good()
	report := func() *answer {
		for range 100 {
			if a := auditor.get("/api/admin/audit/check").good(); a.at("running") == false && a.at("last") != nil {
				return a
			}
			time.Sleep(20 * time.Millisecond)
		}
		t.Fatal("the check does not end")
		return nil
	}
	same(t, "intact", report().at("last", "report", "ok"), true)
	w.exec(`ALTER TABLE audit_log DISABLE TRIGGER ALL`)
	w.exec(`UPDATE audit_log SET actor_email = 'somebody@example.com' WHERE seq = 5`)
	w.h.CheckAuditLog(w.ctx)
	a = report()
	same(t, "not intact", say(a.at("last", "report", "ok"), a.num("last", "report", "at")), "false 5")
	same(t, "the owner is told", owner.notices("alert.raised"), 1)
	w.got(owner.email, "audit log is not intact")
}

// checkExport checks an export the way somebody without this server would.
func checkExport(entries []audit.Entry, proof db.AuditProof) string {
	keys := map[string]ed25519.PublicKey{}
	for id, k := range proof.PublicKeys {
		keys[id] = k
	}
	v := audit.NewVerifier(proof.Head, keys)
	for i := range entries {
		if v.Add(&entries[i]) != nil {
			break
		}
	}
	return v.Finish().Reason
}

func TestActivityOfASpace(t *testing.T) {
	w := newWorld(t)
	w.owner()
	admin, ann, bob := w.person(company.Admin, "ada"), w.person(company.Member, "ann"), w.person(company.Member, "bob")
	home := ann.home()
	file := ann.upload("Diary.txt", "x").good().str("id")
	ann.upload("Other.txt", "x").good()
	visit := admin.post("/api/spaces/"+home+"/visit", obj{"reason": "Looking for the contract"}).good().str("visit")
	admin.content(file)
	// Ann sees what was done to her files, and by whom.
	path := "/api/spaces/" + home + "/activity"
	a := ann.get(path + "?visit=" + visit).good()
	same(t, "during the visit", say(a.len("entries"), a.str("entries", 0, "action"), a.str("entries", 0, "who"), a.str("entries", 0, "item_name"), a.str("entries", 1, "action")),
		"2 file.viewed ada@example.com Diary.txt visit.started")
	same(t, "one file", ann.get(path+"?item="+file).good().len("entries"), 2)
	if strings.Contains(string(a.Raw), admin.ip) {
		t.Error("it shows the administrator's address")
	}
	bob.get(path).is(404, "NOT_FOUND")
}

func TestSystemPages(t *testing.T) {
	w := newWorld(t)
	owner := w.owner()
	ann := w.person(company.Member, "ann")
	ann.upload("a.txt", "12345").good()
	o := owner.get("/api/admin/overview").good()
	same(t, "the overview", say(o.num("now", "owners"), o.num("now", "members"), o.num("now", "files"), o.num("now", "stored_bytes"), o.len("trends", "sign_ins")), "1 1 1 5 30")
	for range 3 {
		w.browser().post("/api/auth/login", obj{"email": ann.email, "sign_in_key": derive("not", "it")}).is(401, "INVALID_CREDENTIALS")
	}
	day := owner.get("/api/admin/security").good()
	same(t, "the last day", day.len("day", "hours"), 24)
	guessed := false
	for i := range day.len("watched") {
		if day.str("watched", i, "kind") == "email" && day.str("watched", i, "key") == ann.email {
			guessed = day.num("watched", i, "failures") == 3 && day.at("watched", i, "locked") == false
		}
	}
	same(t, "the address somebody guesses at is watched", guessed, true)
	s := owner.get("/api/admin/system").good()
	same(t, "the server", say(s.at("mail", "delivers"), s.at("passkeys"), s.str("components", 0, "id"), s.num("database", "size_bytes") > 0), "true true database true")
	owner.post("/api/admin/system/test-mail", nil).good()
	w.got(owner.email, "works")
	owner.get("/api/admin/ai").good()
	csvFile := owner.get("/api/admin/people/export").good()
	same(t, "the list of people", strings.Count(string(csvFile.Raw), "@example.com"), 2)
}
