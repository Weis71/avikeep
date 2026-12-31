package api_test

import (
	"fmt"
	"slices"
	"strings"
	"testing"

	"github.com/google/uuid"

	"avikeep/internal/company"
	"avikeep/internal/confidential"
	"avikeep/internal/confidential/spacetest"
	"avikeep/internal/db"
)

// insider is somebody whose browser takes part in confidential spaces.
type insider struct {
	*vaultOf
	keys *spacetest.Person
}

func identityOf(k *spacetest.Person) obj {
	return obj{"public_kem": k.KEM, "public_sig": k.Sig, "proof": k.Proof(), "private_enc": text64(300)}
}

func (p *person) insider() insider {
	p.Helper()
	v, keys := p.vault(), spacetest.NewPerson(p.id)
	p.post("/api/vault/identity", identityOf(keys)).good()
	return insider{v, keys}
}

// room is a confidential space as its members' browsers know it.
type room struct{ *spacetest.Space }

func (r *room) at(path string, more ...any) string {
	return "/api/vault/spaces/" + r.ID.String() + fmt.Sprintf(path, more...)
}

func statementOf(c spacetest.Change) obj {
	keys := []obj{}
	for id, key := range c.Keys {
		keys = append(keys, obj{"user_id": id, "key_enc": key})
	}
	return obj{"statement": c.Statement, "signature": c.Signature, "keys": keys, "name_enc": c.NameEnc, "previous_enc": c.PreviousEnc,
		"state": obj{"seq": c.Seq, "signature": c.StateSignature}}
}

func changeOf(c spacetest.Commit) obj {
	put := []obj{}
	for _, p := range c.Put {
		put = append(put, obj{"id": p.ID, "meta_enc": p.MetaEnc, "contents": p.Contents})
	}
	return obj{"put": put, "delete": c.Delete, "name_enc": c.NameEnc, "state": obj{"seq": c.Seq, "signature": c.Signature}}
}

// makes a space with these people in it.
func (p insider) makes(others ...confidential.Change) *room {
	p.Helper()
	s := spacetest.NewSpace()
	c := s.Change(p.keys, true, append([]confidential.Change{p.keys.In(confidential.Manager)}, others...)...)
	req := statementOf(c)
	req["id"] = s.ID
	p.post("/api/vault/spaces", req).good()
	return &room{c.Next}
}

// says changes who is in a space.
func (p insider) says(r *room, newKey bool, changes ...confidential.Change) *answer {
	p.Helper()
	c := r.Change(p.keys, newKey, changes...)
	a := p.post(r.at("/members"), statementOf(c))
	if a.Status < 300 {
		r.Space = c.Next
	}
	return a
}

// puts changes what is in a space.
func (p insider) puts(r *room, put []spacetest.Put, remove ...uuid.UUID) *answer {
	p.Helper()
	c := r.Commit(p.keys, put, remove, false)
	a := p.post(r.at("/changes"), changeOf(c))
	if a.Status < 300 {
		r.Space = c.Next
	}
	return a
}

// sends uploads content that nothing names yet.
func (p insider) sends(r *room, content string) uuid.UUID {
	p.Helper()
	id := uuid.New()
	p.put(r.at("/uploads/%s", id), content).good()
	return id
}

const spacesURL = "/api/vault/spaces"

func TestConfidentialSpaces(t *testing.T) {
	w := newWorld(t)
	w.owner()
	ann, bob := w.person(company.Member, "ann"), w.person(company.Member, "bob")
	ann.get(spacesURL).is(423, "VAULT_LOCKED")
	ann.vault()
	ann.get("/api/vault/identity").is(404, "NOT_FOUND")
	keys := spacetest.NewPerson(ann.id)
	same(t, "her keys", ann.post("/api/vault/identity", identityOf(keys)).good().str("public_sig"), keys.Sig)
	same(t, "a second tab gets the first keys", ann.post("/api/vault/identity", identityOf(spacetest.NewPerson(ann.id))).good().str("public_sig"), keys.Sig)
	same(t, "and so does a page that is opened later", ann.get("/api/vault/identity").good().str("public_kem"), keys.KEM)
	mia := insider{&vaultOf{person: ann}, keys}

	mia.get("/api/vault/people/"+bob.id.String()).is(409, "NO_VAULT")
	mia.get("/api/vault/people/"+uuid.NewString()).is(404, "NOT_FOUND")
	tom := bob.insider()
	found := mia.get("/api/vault/people/" + bob.id.String()).good()
	same(t, "Bob's keys", say(found.str("name"), found.str("public_sig") == tom.keys.Sig, found.at("private_enc")), "Bob Example true <nil>")

	watched(w, w.h)
	ears := bob.listen()
	r := mia.makes(tom.keys.In(confidential.Editor))
	ears.next("spaces")
	same(t, "Bob is told", bob.notices("vault.space_added"), 1)
	same(t, "Ann is not", ann.notices("vault.space_added"), 0)
	l := tom.get(spacesURL).good()
	same(t, "Bob's list", say(l.len("spaces"), l.str("spaces", 0, "role"), l.at("spaces", 0, "opened_at"), l.str("spaces", 0, "name_enc") == r.Name, l.at("may_create")), "1 editor <nil> true true")

	// A file of more than one piece, and one of a single piece.
	large, id := noise(8<<20+100), uuid.New()
	up := tom.post(r.at("/uploads"), obj{"id": id, "size": len(large)}).good()
	same(t, "in pieces", say(up.num("chunk_size"), up.num("chunks")), "8388608 2")
	tom.post(r.at("/uploads"), obj{"id": id, "size": 100}).is(409, "ID_TAKEN")
	tom.put(r.at("/uploads/%s/chunks/1", id), large[8<<20:]).good()
	same(t, "what arrived", say(tom.get(r.at("/uploads/%s", id)).good().at("have")), "[1]")
	mia.get(r.at("/uploads/%s", id)).is(404, "NOT_FOUND")
	file, small := uuid.New(), mia.sends(r, "the salaries of all")
	tom.puts(r, []spacetest.Put{r.Item(file, id)}).is(409, "UPLOAD_INCOMPLETE")
	tom.put(r.at("/uploads/%s/chunks/2", id), "x").is(404, "NOT_FOUND")
	tom.put(r.at("/uploads/%s/chunks/0", id), "x").is(400, "CHUNK_SIZE")
	tom.put(r.at("/uploads/%s/chunks/0", id), large[:8<<20]).good()
	tom.puts(r, []spacetest.Put{r.Item(file, id)}).good()
	mia.puts(r, []spacetest.Put{r.Item(uuid.New(), small), r.Item(uuid.New())}).good()
	ears.next("spaces")

	a := tom.get(r.at("")).good()
	same(t, "what Bob's browser gets", say(a.len("items"), a.len("log"), a.len("members"), a.len("epochs"), a.num("state", "seq"), a.str("state", "by") == ann.id.String(), a.num("space", "used_bytes") == len(large)+19),
		"3 1 2 0 3 true true")
	same(t, "the first member", say(a.str("members", 0, "name"), a.str("members", 0, "role"), a.at("members", 0, "active")), "Ann Example manager true")
	news := func(have int64) string {
		t.Helper()
		a := tom.get(r.at("?have=%d", have)).good()
		return say(a.len("items"), a.len("gone"), a.num("since"))
	}
	same(t, "with the newest state", news(r.Seq), "0 0 3")
	same(t, "with the one before", news(r.Seq-1), "2 0 2")
	same(t, "with one from before a restore", news(r.Seq+9), "3 0 0")

	got := mia.get(r.at("/contents/%s", id)).good()
	if string(got.Raw) != large {
		t.Fatalf("other content: %d bytes", len(got.Raw))
	}
	same(t, "its headers", say(got.Header.Get("Content-Type"), got.Header.Get("Cache-Control"), got.Header.Get("Content-Disposition")),
		"application/octet-stream no-store attachment; filename=content")
	req := tom.request("GET", r.at("/contents/%s", small), nil)
	req.Header.Set("Range", "bytes=4-11")
	same(t, "a part", string(tom.send(req).good().Raw), "salaries")

	// Names are changed by managers; everything else by editors too.
	c := r.Commit(mia.keys, nil, nil, true)
	mia.post(r.at("/changes"), changeOf(c)).good()
	r.Space = c.Next
	tom.puts(r, nil, file).good()
	same(t, "what was deleted since", news(r.Seq-1), "0 1 4")
	mia.get(r.at("/contents/%s", id)).is(404, "NOT_FOUND")
	same(t, "a wrong signature", mia.post(r.at("/changes"), func() obj {
		o := changeOf(r.Commit(mia.keys, nil, []uuid.UUID{uuid.New()}, false))
		return o
	}()).is(409, "VAULT_MISMATCH").str("code"), "VAULT_MISMATCH")
	mia.post(r.at("/changes"), changeOf(c)).is(409, "VAULT_STALE") // sent twice

	h := mia.get(r.at("/history?limit=4")).good()
	same(t, "the newest of the history", say(h.at("more"), h.str("events", 0, "kind"), h.str("events", 0, "actor"), h.at("events", 0, "details")),
		"true changed Bob Example map[added:0 changed:0 deleted:1]")
	h = mia.get(r.at("/history?limit=200")).good()
	kinds := []string{}
	for i := range h.len("events") {
		kinds = append(kinds, h.str("events", i, "kind"))
	}
	slices.Reverse(kinds)
	same(t, "all of it", strings.Join(kinds, " "), "created member_added changed changed opened read read renamed changed")

	mia.stale()
	mia.delete(r.at("")).is(403, "REAUTH_REQUIRED")
	mia.reauth().good()
	mia.delete(r.at("")).good()
	same(t, "Bob is told that it is gone", bob.notices("vault.space_deleted"), 1)
	tom.get(r.at("")).is(404, "NOT_FOUND")
	same(t, "nothing is left", one[int](w, `SELECT count(*) FROM vault_spaces`), 0)
	w.audited("confidential.space_created")
	w.audited("confidential.space_deleted", `details::jsonb->>'members' = '2'`)
}

// Whoever is not in a space cannot even learn that it exists, whatever they are
// in the company. Whoever is in it needs an open Vault for everything.
func TestConfidentialSpacesAreClosed(t *testing.T) {
	w := newWorld(t)
	owner := w.owner()
	ann, bob := w.person(company.Member, "ann"), w.person(company.Member, "bob")
	mia, tom := ann.insider(), bob.insider()
	r := mia.makes(tom.keys.In(confidential.Viewer))
	file, content := uuid.New(), mia.sends(r, "the salaries of all")
	mia.puts(r, []spacetest.Put{r.Item(file, content)}).good()
	open := mia.sends(r, "not used by anything yet")
	last := *r.Space

	outsiders := []insider{owner.insider(), w.person(company.Owner, "olga").insider(), w.person(company.Admin, "ada").insider(), w.person(company.Auditor, "aud").insider(), w.person(company.Member, "zoe").insider()}
	type try struct {
		method, path string
		body         func(p insider) any
	}
	none := func(insider) any { return nil }
	tries := []try{
		{"GET", "", none}, {"GET", "?have=1", none}, {"DELETE", "", none}, {"GET", "/history", none}, {"POST", "/leave", none},
		{"GET", "/contents/{content}", none}, {"GET", "/uploads/{open}", none}, {"DELETE", "/uploads/{open}", none},
		{"PUT", "/uploads/{open}", func(insider) any { return "twenty bytes of text" }},
		{"PUT", "/uploads/{open}/chunks/0", func(insider) any { return "not used by anything yet" }},
		{"POST", "/uploads", func(insider) any { return obj{"id": uuid.NewString(), "size": 20} }},
		{"POST", "/integrity-alert", func(insider) any { return obj{"problem": "contents"} }},
		{"POST", "/changes", func(p insider) any { return changeOf(r.Commit(p.keys, []spacetest.Put{r.Item(file)}, nil, false)) }},
		{"POST", "/changes", func(p insider) any { return changeOf(r.Commit(p.keys, nil, nil, false)) }},
		{"POST", "/members", func(p insider) any {
			return statementOf(r.Change(p.keys, false, p.keys.In(confidential.Manager)))
		}},
		{"POST", "/members", func(p insider) any { return statementOf(r.Change(mia.keys, false, p.keys.In(confidential.Viewer))) }},
	}
	fill := func(path string, space, content, open uuid.UUID) string {
		return spacesURL + "/" + space.String() + strings.NewReplacer("{content}", content.String(), "{open}", open.String()).Replace(path)
	}
	for _, p := range outsiders {
		p.reauth().good()
		same(t, "their list", say(p.get(spacesURL).good().len("spaces")), "0")
		for _, x := range tries {
			body := x.body(p)
			there := p.do(x.method, fill(x.path, r.ID, content, open), body)
			invented := p.do(x.method, fill(x.path, uuid.New(), uuid.New(), uuid.New()), body)
			if there.is(404, "NOT_FOUND"); string(there.Raw) != string(invented.Raw) || invented.Status != 404 {
				t.Errorf("%s: %s %s tells that the space exists: %s, for an invented one %d %s", p.email, x.method, x.path, there.Raw, invented.Status, invented.Raw)
			}
		}
	}

	// A member with a locked Vault gets nothing either, nor one without a
	// session, and a viewer nothing that changes something.
	tom.post("/api/vault/lock", nil).good()
	for _, x := range tries {
		tom.do(x.method, fill(x.path, r.ID, content, open), x.body(tom)).is(423, "VAULT_LOCKED")
		w.browser().do(x.method, fill(x.path, r.ID, content, open), x.body(tom)).is(401, "SIGNED_OUT")
	}
	for _, path := range []string{"/api/vault/identity", "/api/vault/people/" + ann.id.String(), spacesURL} {
		tom.get(path).is(423, "VAULT_LOCKED")
	}
	tom.unlock(tom.proof).good()
	tom.reauth().good()
	for _, x := range tries {
		a := tom.do(x.method, fill(x.path, r.ID, content, open), x.body(tom))
		switch x.method + " " + x.path {
		case "GET ", "GET ?have=1", "GET /contents/{content}", "POST /integrity-alert":
			a.good()
		case "POST /leave":
			a.good()
			mia.says(r, true, tom.keys.Out()).good()
			mia.says(r, false, tom.keys.In(confidential.Viewer)).good()
		case "GET /uploads/{open}", "DELETE /uploads/{open}", "PUT /uploads/{open}/chunks/0": // Ann's
			a.is(404, "NOT_FOUND")
		default:
			a.is(403, "READ_ONLY")
		}
	}

	// An editor changes contents, not members.
	mia.says(r, false, tom.keys.Now(confidential.Editor)).good()
	tom.says(r, false, tom.keys.Now(confidential.Manager)).is(403, "READ_ONLY")
	tom.get(r.at("/history")).is(403, "READ_ONLY")
	tom.delete(r.at("")).is(403, "READ_ONLY")
	tom.puts(r, []spacetest.Put{r.Item(uuid.New())}).good()

	// Whoever is taken out is a stranger from this moment.
	mia.says(r, true, tom.keys.Out()).good()
	same(t, "Bob is told", bob.notices("vault.space_removed"), 1)
	for _, x := range tries {
		tom.do(x.method, fill(x.path, r.ID, content, open), x.body(tom)).is(404, "NOT_FOUND")
	}
	a := mia.get(r.at("")).good()
	same(t, "nobody changed anything they may not", say(a.len("items"), a.len("members"), a.num("space", "epoch"), a.num("space", "epoch") > last.Log.Epoch), "2 1 3 true")

	// What administrators see: how many and how much, and nothing in any list.
	ada := outsiders[2]
	o := ada.get("/api/admin/overview").good()
	same(t, "in the overview", say(o.num("now", "confidential_spaces"), o.num("now", "confidential_bytes")), "1 19")
	person := ada.get("/api/admin/people/" + ann.id.String()).good()
	same(t, "at a person", say(person.at("confidential")), "map[only_manager:0 only_member:1]")
	same(t, "as a space", ada.get("/api/admin/spaces?q=").good().at("total") != nil && !strings.Contains(string(ada.get("/api/admin/spaces").good().Raw), r.ID.String()), true)
	for _, p := range outsiders[:4] {
		for _, path := range []string{"/api/spaces/" + r.ID.String(), "/api/admin/spaces?q=" + r.ID.String()} {
			if a := p.get(path); strings.Contains(string(a.Raw), r.Name) || (a.Status == 200 && a.len("spaces") > 0) {
				t.Errorf("%s finds the space at %s: %s", p.email, path, a.Raw)
			}
		}
		p.post("/api/spaces/"+r.ID.String()+"/visit", obj{"reason": "I want to see it", "minutes": 30}).is(404, "NOT_FOUND")
	}
}

// The company decides who makes spaces; nobody decides who gets in but their
// managers.
func TestWhoMakesConfidentialSpaces(t *testing.T) {
	w := newWorld(t)
	w.owner()
	mia, ada := w.person(company.Member, "mia").insider(), w.person(company.Admin, "ada").insider()
	w.policy(func(p *company.Policy) { p.ConfidentialCreators = company.Administrators })
	same(t, "she may not", say(mia.get(spacesURL).good().at("may_create"), mia.get("/api/auth/me").good().at("company", "may_create_confidential")), "false false")
	s := spacetest.NewSpace()
	req := statementOf(s.Change(mia.keys, true, mia.keys.In(confidential.Manager)))
	req["id"] = s.ID
	mia.post(spacesURL, req).is(403, "NOT_ALLOWED")
	r := ada.makes(mia.keys.In(confidential.Manager))
	same(t, "she manages one", mia.get(r.at("")).good().str("space", "role"), "manager")

	ada.post(spacesURL, func() obj {
		c := statementOf(s.Change(ada.keys, true, ada.keys.In(confidential.Manager)))
		c["id"] = r.ID
		return c
	}()).is(409, "ID_TAKEN")
	w.policy(func(p *company.Policy) { p.ConfidentialQuotaBytes = ptr(int64(100)) })
	mia.sends(r, noise(60))
	mia.put(r.at("/uploads/%s", uuid.New()), noise(60)).is(409, "QUOTA_EXCEEDED")
	mia.post(r.at("/uploads"), obj{"id": uuid.New(), "size": 60}).is(409, "QUOTA_EXCEEDED")
	same(t, "the limit", mia.get(r.at("")).good().num("space", "quota_bytes"), 100)
}

func TestConfidentialInput(t *testing.T) {
	w := newWorld(t)
	w.owner()
	mia, tom := w.person(company.Member, "mia").insider(), w.person(company.Member, "tom").insider()
	other := w.person(company.Member, "sam")
	other.vault()
	good := spacetest.NewPerson(other.id)
	for name, change := range map[string]obj{
		"a key of another kind": {"public_kem": text64(91)},
		"a proof by another":    {"proof": tom.keys.Proof()},
		"keys of somebody else": identityOf(tom.keys),
		"no private keys":       {"private_enc": ""},
		"too much":              {"private_enc": text64(3000)},
	} {
		req := identityOf(good)
		for k, v := range change {
			req[k] = v
		}
		if a := other.post("/api/vault/identity", req); a.Status != 400 {
			t.Errorf("%s: %d %s", name, a.Status, a.Raw)
		}
	}

	r := mia.makes(tom.keys.In(confidential.Viewer))
	item := uuid.New()
	content := mia.sends(r, "some content of a file")
	for name, spoil := range map[string]func(o obj){
		"no state":              func(o obj) { delete(o, "state") },
		"no signature":          func(o obj) { o["state"] = obj{"seq": 2} },
		"an item without an id": func(o obj) { o["put"].([]obj)[0]["id"] = uuid.Nil },
		"an open description":   func(o obj) { o["put"].([]obj)[0]["meta_enc"] = `{"name":"salaries.xlsx"}` },
		"an item twice":         func(o obj) { o["put"] = append(o["put"].([]obj), o["put"].([]obj)[0]) },
		"an item put and deleted": func(o obj) {
			o["delete"] = []uuid.UUID{item}
		},
		"a content twice":      func(o obj) { o["put"].([]obj)[0]["contents"] = []uuid.UUID{content, content} },
		"too large":            func(o obj) { o["put"].([]obj)[0]["meta_enc"] = spacetest.Sealed(1, 34<<10) },
		"an open name":         func(o obj) { o["name_enc"] = "Salaries" },
		"an open note":         func(o obj) { o["note_enc"] = "deleted salaries.xlsx" },
		"too many changes":     func(o obj) { o["delete"] = manyIDs(501) },
		"too many in one item": func(o obj) { o["put"].([]obj)[0]["contents"] = manyIDs(101) },
	} {
		o := changeOf(r.Commit(mia.keys, []spacetest.Put{r.Item(item, content)}, nil, false))
		spoil(o)
		if a := mia.post(r.at("/changes"), o); a.Status != 400 || a.str("code") != "INVALID_REQUEST" {
			t.Errorf("%s: %d %s", name, a.Status, a.Raw)
		}
	}
	old := changeOf(r.Commit(mia.keys, []spacetest.Put{{ID: item, MetaEnc: spacetest.Sealed(0, 50)}}, nil, false))
	mia.post(r.at("/changes"), old).is(409, "EPOCH_STALE")

	for name, c := range map[string]struct {
		code  string
		spoil func(o obj)
	}{
		"no statement":          {"STATEMENT_INVALID", func(o obj) { o["statement"] = "" }},
		"a statement changed":   {"STATEMENT_INVALID", func(o obj) { o["statement"] = strings.Replace(o["statement"].(string), "role", "add", 1) }},
		"a role changed":        {"STATEMENT_INVALID", func(o obj) { o["statement"] = strings.Replace(o["statement"].(string), "editor", "manager", 1) }},
		"a very long statement": {"STATEMENT_INVALID", func(o obj) { o["statement"] = o["statement"].(string) + strings.Repeat("\n", 130<<10) }},
		"no signature":          {"INVALID_REQUEST", func(o obj) { o["signature"] = "" }},
		"no state":              {"INVALID_REQUEST", func(o obj) { delete(o, "state") }},
		"an open key":           {"INVALID_REQUEST", func(o obj) { o["keys"] = []obj{{"user_id": tom.id, "key_enc": text64(32)}} }},
		"a key for nobody new":  {"STATEMENT_INVALID", func(o obj) { o["keys"] = []obj{{"user_id": tom.id, "key_enc": spacetest.SealedKey()}} }},
		"a key twice": {"INVALID_REQUEST", func(o obj) {
			o["keys"] = []obj{{"user_id": tom.id, "key_enc": spacetest.SealedKey()}, {"user_id": tom.id, "key_enc": spacetest.SealedKey()}}
		}},
		"an open name":        {"INVALID_REQUEST", func(o obj) { o["name_enc"] = "Salaries" }},
		"a name under no key": {"INVALID_REQUEST", func(o obj) { o["name_enc"] = spacetest.Sealed(9, 20) }},
		"an open old key":     {"INVALID_REQUEST", func(o obj) { o["previous_enc"] = text64(32) }},
	} {
		o := statementOf(r.Change(mia.keys, false, tom.keys.Now(confidential.Editor)))
		c.spoil(o)
		if a := mia.post(r.at("/members"), o); a.Status != 400 || a.str("code") != c.code {
			t.Errorf("%s: %d %s", name, a.Status, a.Raw)
		}
	}
	sam := insider{&vaultOf{person: other}, good}
	mia.says(r, false, sam.keys.In(confidential.Viewer)).is(409, "MEMBER_KEYS")
	mia.post(spacesURL, obj{"id": uuid.Nil}).is(400, "INVALID_REQUEST")
	mia.post(r.at("/integrity-alert"), obj{"problem": "something"}).is(400, "INVALID_REQUEST")

	for name, a := range map[string]*answer{
		"no size":             mia.post(r.at("/uploads"), obj{"id": uuid.New()}),
		"no id":               mia.post(r.at("/uploads"), obj{"size": 100}),
		"smaller than sealed": mia.post(r.at("/uploads"), obj{"id": uuid.New(), "size": 15}),
		"nothing":             mia.put(r.at("/uploads/%s", uuid.New()), ""),
	} {
		if a.Status != 400 {
			t.Errorf("%s: %d %s", name, a.Status, a.Raw)
		}
	}
	most := int(testConfig().MaxUploadSize)
	same(t, "too large", mia.post(r.at("/uploads"), obj{"id": uuid.New(), "size": most + most/8 + 1<<20 + 1}).is(413, "FILE_TOO_LARGE").num("most"), most)
	mia.post(r.at("/uploads"), obj{"id": uuid.New(), "size": most + most/8 + 1<<20}).good()
	same(t, "all of this changed nothing", mia.get(r.at("")).good().num("state", "seq"), 1)
}

func manyIDs(n int) []uuid.UUID {
	out := make([]uuid.UUID, n)
	for i := range out {
		out[i] = uuid.New()
	}
	return out
}

// A download ends when the person is taken out, and when their Vault locks.
func TestConfidentialTransfersEnd(t *testing.T) {
	w := newWorld(t)
	w.owner()
	mia, tom := w.person(company.Member, "mia").insider(), w.person(company.Member, "tom").insider()
	r := mia.makes(tom.keys.In(confidential.Viewer))
	text := noise(3 << 20)
	content := mia.sends(r, text)
	mia.puts(r, []spacetest.Put{r.Item(uuid.New(), content)}).good()
	halfway := func(then func()) *answer {
		return tom.sendTo(tom.request("GET", r.at("/contents/%s", content), nil), &halfway{after: 200_000, then: then})
	}
	if a := halfway(func() {}); a.Cut || string(a.Raw) != text {
		t.Fatalf("a download that nothing disturbs: cut %v after %d", a.Cut, len(a.Raw))
	}
	for name, x := range map[string]struct{ end, undo func() }{
		"they were taken out":           {func() { mia.says(r, true, tom.keys.Out()).good() }, func() { mia.says(r, false, tom.keys.In(confidential.Viewer)).good() }},
		"their Vault locked everywhere": {func() { tom.there().post("/api/vault/lock-all", nil).good() }, func() { tom.unlock(tom.proof).good() }},
		"their Vault locked itself": {func() {
			w.exec(`UPDATE vault_sessions SET last_used_at = now() - interval '1 hour' WHERE user_id = $1`, tom.id)
		}, func() { tom.unlock(tom.proof).good() }},
		"they were suspended": {func() { w.exec(`UPDATE users SET status = 'suspended' WHERE id = $1`, tom.id) }, func() { w.exec(`UPDATE users SET status = 'active' WHERE id = $1`, tom.id) }},
	} {
		if a := halfway(x.end); !a.Cut || len(a.Raw) > len(text)/2 {
			t.Errorf("%s: the download went on: cut %v after %d bytes", name, a.Cut, len(a.Raw))
		}
		x.undo()
	}
	// An upload ends with the membership as well.
	mia.says(r, false, tom.keys.Now(confidential.Editor)).good()
	id := uuid.New()
	tom.post(r.at("/uploads"), obj{"id": id, "size": 20}).good()
	mia.says(r, false, tom.keys.Now(confidential.Viewer)).good()
	tom.put(r.at("/uploads/%s/chunks/0", id), "twenty bytes of text").is(404, "NOT_FOUND")
	mia.says(r, true, tom.keys.Out()).good()
	same(t, "nothing is on its way any more", one[int](w, `SELECT count(*) FROM vault_space_uploads`), 0)
}

// Members who are gone, and what the others hear.
func TestConfidentialMembersAreGone(t *testing.T) {
	w := newWorld(t)
	owner := w.owner()
	mia, tom, eve := w.person(company.Member, "mia").insider(), w.person(company.Member, "tom").insider(), w.person(company.Member, "eve").insider()
	r := mia.makes(tom.keys.In(confidential.Viewer), eve.keys.In(confidential.Viewer))
	tom.makes()
	mia.post(r.at("/leave"), nil).is(409, "LAST_MANAGER")

	// Before an account is deleted, the administrator learns what goes with it.
	details := owner.get("/api/admin/people/" + tom.id.String()).good()
	same(t, "what goes with Tom", say(details.at("confidential")), "map[only_manager:0 only_member:1]")
	same(t, "and with Mia", say(owner.get("/api/admin/people/"+mia.id.String()).good().at("confidential")), "map[only_manager:1 only_member:0]")
	owner.reauth().good()
	owner.do("DELETE", "/api/admin/people/"+tom.id.String(), obj{"confirm": tom.email}).good()
	same(t, "the spaces that are left", one[int](w, `SELECT count(*) FROM vault_spaces`), 1)

	watched(w, w.h)
	ears := mia.listen()
	w.ok(w.h.TellRenewals(w.ctx))
	w.ok(w.h.TellRenewals(w.ctx))
	ears.next("spaces")
	same(t, "Mia is told once", say(mia.notices("vault.space_renew"), eve.notices("vault.space_renew")), "1 0")
	mia.says(r, true).is(409, "MEMBERS_CHANGED")
	mia.says(r, true, tom.keys.Out()).good()

	// Eve starts over: her old keys are gone, so she is out; with new keys she
	// can be taken in again.
	password := w.stored("her second password")
	w.ok(w.d.ResetPassword(w.ctx, w.actor(owner), eve.id, password, 1e12))
	w.ok(w.d.SetOwnPassword(w.ctx, db.Actor{ID: eve.id}, password.Hash, w.stored("her third password"), db.SealedKey{Wrapped: sealed("k2."), Check: strings.Repeat("ab", 32)}, true))
	same(t, "she is in no space", one[int](w, `SELECT count(*) FROM vault_space_members WHERE user_id = $1`, eve.id), 0)
	mia.get("/api/vault/people/"+eve.id.String()).is(409, "NO_VAULT")

	// Somebody's browser finds that the space is not what was signed.
	same(t, "news", mia.post(r.at("/integrity-alert"), obj{"problem": "rollback"}).good().at("notified"), true)
	same(t, "no news", mia.post(r.at("/integrity-alert"), obj{"problem": "rollback"}).good().at("notified"), false)
	w.soon("the managers and the administrators are told", func() bool {
		return mia.notices("vault.space_differs") == 1 && owner.notices("alert.raised") == 1
	})
	w.audited("confidential.integrity_alert", `details::jsonb->>'problem' = 'rollback'`)
}
