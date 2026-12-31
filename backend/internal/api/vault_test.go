package api_test

import (
	"crypto/rand"
	"encoding/base64"
	"encoding/json"
	"fmt"
	"net/http"
	"net/url"
	"slices"
	"strings"
	"sync"
	"testing"

	"github.com/google/uuid"

	"avikeep/internal/company"
	"avikeep/internal/db"
)

// vaultOf is a person's Vault as their browser knows it. The server never learns
// how a proof is made from a PIN, so random bytes do for one here.
type vaultOf struct {
	*person
	proof   string
	share   string
	seq     int64
	items   map[string]db.VaultManifestItem
	folders map[string]string
}

func text64(n int) string {
	b := make([]byte, n)
	_, _ = rand.Read(b)
	return base64.StdEncoding.EncodeToString(b)
}

func pinOf(proof, share string) obj {
	return obj{"salt": text64(32), "iterations": 600_000, "proof": proof, "share": share}
}

// vault sets a Vault up; it is open then.
func (p *person) vault() *vaultOf {
	p.Helper()
	v := &vaultOf{person: p, proof: text64(32), share: text64(32), items: map[string]db.VaultManifestItem{}, folders: map[string]string{}}
	p.post("/api/vault/setup", obj{"pin": pinOf(v.proof, v.share), "key_pin_wrap": text64(60), "key_account_wrap": text64(60)}).good()
	return v
}

func (v *vaultOf) unlock(proof string, code ...string) *answer {
	v.Helper()
	req := obj{"proof": proof}
	if len(code) > 0 {
		req["code"] = code[0]
	}
	return v.post("/api/vault/unlock", req)
}

// there is the same Vault in another browser of its owner, still locked there.
func (v *vaultOf) there() *vaultOf {
	v.Helper()
	c := *v
	c.person = v.elsewhere()
	c.signIn().good()
	return &c
}

var vaultURL, _ = url.Parse(site + "/api/vault/items")

// vaultCookie is what keeps the Vault open in this browser.
func (b *browser) vaultCookie() *http.Cookie {
	for _, c := range b.jar.Cookies(vaultURL) {
		if c.Name == "avikeep_vault" {
			return &http.Cookie{Name: c.Name, Value: c.Value, Path: "/api/vault"}
		}
	}
	return nil
}

func (v *vaultOf) root(seq int64) string {
	var items []db.VaultManifestItem
	var folders []db.VaultManifestFolder
	for _, i := range v.items {
		items = append(items, i)
	}
	for id, hash := range v.folders {
		folders = append(folders, db.VaultManifestFolder{ID: id, Hash: hash})
	}
	return db.VaultManifestRoot(db.BuildVaultManifest(v.id, seq, items, folders))
}

// write sends a change with the signed list as it will be after it.
func (v *vaultOf) write(method, path string, body any) *answer {
	v.Helper()
	req := v.request(method, "/api/vault"+path, body)
	req.Header.Set("X-Vault-Manifest", fmt.Sprintf("%d.%s.%s", v.seq+1, v.root(v.seq+1), text64(64)))
	a := v.send(req)
	if a.Status < 300 {
		v.seq++
	}
	return a
}

func (v *vaultOf) add(kind string, folder *string) (string, *answer) {
	v.Helper()
	id, data := uuid.NewString(), text64(80)
	in := "-"
	if folder != nil {
		in = *folder
	}
	v.items[id] = db.VaultManifestItem{ID: id, Type: kind, Folder: in, Hash: db.VaultManifestRoot(data)}
	a := v.write("POST", "/items", obj{"items": []obj{{"id": id, "item_type": kind, "folder_id": folder, "data": data}}})
	if a.Status >= 300 {
		delete(v.items, id)
	}
	return id, a
}

func TestVaultNeedsItsPIN(t *testing.T) {
	w := newWorld(t)
	w.owner()
	mia, tom := w.person(company.Member, "mia"), w.person(company.Member, "tom")
	mia.post("/api/vault/unlock", obj{"proof": text64(32)}).is(409, "NO_VAULT")
	same(t, "no vault yet", mia.get("/api/vault/state").good().at("exists"), false)
	for name, change := range map[string]obj{
		"a short salt":    {"salt": text64(8)},
		"few rounds":      {"iterations": 599_999},
		"no proof":        {"proof": ""},
		"the PIN itself":  {"proof": "1234"},
		"a short share":   {"share": text64(16)},
		"too many rounds": {"iterations": 10_000_001},
	} {
		p := pinOf(text64(32), text64(32))
		for k, x := range change {
			p[k] = x
		}
		a := mia.post("/api/vault/setup", obj{"pin": p, "key_pin_wrap": text64(60), "key_account_wrap": text64(60)})
		if a.Status != 400 || a.JSON["code"] != "PIN_FORMAT" {
			t.Errorf("%s: %d %s", name, a.Status, a.Raw)
		}
	}
	v := mia.vault()
	mia.post("/api/vault/setup", obj{"pin": pinOf(v.proof, v.share), "key_pin_wrap": text64(60), "key_account_wrap": text64(60)}).is(409, "VAULT_EXISTS")
	id, a := v.add("login", nil)
	a.good()
	same(t, "one item", mia.get("/api/vault/items").good().str("items", 0, "id"), id)

	// Neither a new browser of hers nor somebody else with the cookie gets in.
	hers := v.there()
	hers.get("/api/vault/items").is(423, "VAULT_LOCKED")
	stolen := []*http.Cookie{mia.vaultCookie()}
	hers.jar.SetCookies(vaultURL, stolen)
	hers.get("/api/vault/items").is(423, "VAULT_LOCKED")
	tom.jar.SetCookies(vaultURL, stolen)
	tom.get("/api/vault/items").is(423, "VAULT_LOCKED")
	b := w.browser()
	b.jar.SetCookies(vaultURL, stolen)
	b.get("/api/vault/items").is(401, "SIGNED_OUT")

	// Every route but the lock's own is closed while it is locked. The list is
	// the router's: a new route is covered without anybody thinking of it.
	mia.post("/api/vault/lock", nil).good()
	engine, err := w.h.Routes()
	w.ok(err)
	open := []string{"/state", "/summary", "/setup", "/unlock", "/lock", "/lock-all", "/forgot-pin", "/pin/reset"}
	n := 0
	for _, r := range engine.Routes() {
		path, ok := strings.CutPrefix(r.Path, "/api/vault")
		if !ok || slices.Contains(open, path) {
			continue
		}
		n++
		mia.do(r.Method, "/api/vault"+strings.ReplaceAll(path, ":id", id), obj{}).is(423, "VAULT_LOCKED")
	}
	if n < 14 {
		t.Errorf("only %d routes", n)
	}
	same(t, "what a locked vault tells", mia.get("/api/vault/summary").good().num("by_type", "login"), 1)

	a = v.unlock(v.proof).good()
	same(t, "the share is what she stored", a.str("share"), v.share)
	if c := a.Header.Get("Set-Cookie"); !strings.Contains(c, "; Path=/api/vault; ") || !strings.HasSuffix(c, "; HttpOnly; Secure; SameSite=Strict") {
		t.Errorf("the cookie: %s", c[strings.Index(c, ";"):])
	}
	mia.get("/api/vault/items").good()

	// The PIN and the share are nowhere in the database in the clear.
	same(t, "sealed", one[bool](w, `SELECT pin_verifier LIKE 's1.%' AND pin_share LIKE 's1.%' AND position($1 in pin_share) = 0 FROM vault_keyrings`, v.share), true)

	// It closes by itself, and with the session.
	w.exec(`UPDATE vault_sessions SET last_used_at = now() - interval '5 minutes 1 second'`)
	mia.get("/api/vault/items").is(423, "VAULT_LOCKED")
	v.unlock(v.proof).good()
	w.exec(`UPDATE vault_sessions SET expires_at = now()`)
	mia.get("/api/vault/items").is(423, "VAULT_LOCKED")
	v.unlock(v.proof).good()
	hers.unlock(v.proof).good()
	same(t, "both open", one[int](w, `SELECT count(*) FROM vault_sessions WHERE expires_at > now()`), 2)
	same(t, "all closed", hers.post("/api/vault/lock-all", nil).good().num("ended"), 2)
	mia.get("/api/vault/items").is(423, "VAULT_LOCKED")
	v.unlock(v.proof).good()
	mia.post("/api/auth/logout", nil).good()
	same(t, "none left", one[int](w, `SELECT count(*) FROM vault_sessions`), 0)
}

func TestGuessingThePIN(t *testing.T) {
	w := newWorld(t)
	owner := w.owner()
	mia := w.person(company.Member, "mia")
	v := mia.vault()
	mia.post("/api/vault/lock", nil).good()
	wrong := func(left, wait int, disabled bool) {
		t.Helper()
		a := v.unlock(text64(32)).is(403, "WRONG_PIN")
		same(t, "a wrong PIN", say(a.num("attempts_left"), a.num("retry_after_seconds"), a.at("disabled")), say(left, wait, disabled))
	}
	rested := func() { w.exec(`UPDATE vault_keyrings SET pin_locked_until = NULL`) }
	wrong(9, 0, false)
	wrong(8, 0, false)
	wrong(7, 0, false)
	same(t, "she hears about it", mia.notices("vault.wrong_pins"), 1)
	wrong(6, 0, false)
	wrong(5, 60, false)
	// The right one does not help either while it rests, and nothing is counted.
	a := v.unlock(v.proof).is(429, "PIN_RESTING")
	if s := a.num("retry_after_seconds"); s < 55 || s > 60 {
		t.Errorf("rests for %d s", s)
	}
	for _, wait := range []int{120, 240, 480, 960} {
		rested()
		v.unlock(text64(32)).is(403, "WRONG_PIN")
		same(t, "doubling", one[int](w, `SELECT round(extract(epoch FROM pin_locked_until - now()))::int FROM vault_keyrings`), wait)
	}
	rested()
	wrong(0, 0, true)
	v.unlock(v.proof).is(423, "PIN_DISABLED")
	w.got(mia.email, "security changed")
	same(t, "she is told", mia.notices("vault.pin_disabled"), 1)
	same(t, "administrators too", owner.notices("alert.raised"), 1)
	same(t, "on record", w.audited("vault.unlock_failed"), 10)

	// "Forgot PIN": the password, right now, whatever was entered before.
	key := mia.key(mia.email, mia.password)
	mia.post("/api/vault/forgot-pin", obj{}).is(400, "PASSWORD_REQUIRED")
	mia.post("/api/vault/forgot-pin", obj{"sign_in_key": derive("wrong", "x")}).is(403, "WRONG_CREDENTIALS")
	a = mia.post("/api/vault/forgot-pin", obj{"sign_in_key": key}).good()
	grant := a.str("grant")
	same(t, "the sealed key comes with it", len(a.str("key_account_wrap")), 80)
	proof, share := text64(32), text64(32)
	reset := func(p *person, grant string) *answer {
		return p.post("/api/vault/pin/reset", obj{"grant": grant, "pin": pinOf(proof, share), "key_pin_wrap": text64(60)})
	}
	reset(mia, text64(32)).is(403, "GRANT_INVALID")
	other := mia.elsewhere()
	other.signIn().good()
	reset(other, grant).is(403, "GRANT_INVALID") // only where the password was entered
	reset(mia, grant).good()
	mia.get("/api/vault/items").good()
	reset(mia, grant).is(403, "GRANT_INVALID") // once
	same(t, "she is told of the new PIN", mia.notices("vault.pin_reset"), 1)
	mia.post("/api/vault/lock", nil).good()
	v.unlock(v.proof).is(403, "WRONG_PIN")
	v.unlock(proof).good()

	// A permission lasts five minutes.
	grant = mia.post("/api/vault/forgot-pin", obj{"sign_in_key": key}).good().str("grant")
	w.exec(`UPDATE account_guard SET grant_expires_at = now()`)
	reset(mia, grant).is(403, "GRANT_INVALID")

	// Wrong passwords here and at "Confirm it's you" are one count.
	for i := range 5 {
		if i%2 == 0 {
			mia.post("/api/vault/forgot-pin", obj{"sign_in_key": derive("wrong", "x")}).is(403, "WRONG_CREDENTIALS")
		} else {
			mia.post("/api/auth/reauth", obj{"sign_in_key": derive("wrong", "x")}).is(403, "WRONG_CREDENTIALS")
		}
	}
	mia.post("/api/vault/forgot-pin", obj{"sign_in_key": key}).is(429, "REAUTH_RESTING")
}

// Guesses sent at the same moment are counted one by one.
func TestGuessingThePINInParallel(t *testing.T) {
	w := newWorld(t)
	w.owner()
	mia := w.person(company.Member, "mia")
	v := mia.vault()
	var wait sync.WaitGroup
	codes := make([]string, 30)
	for i := range codes {
		wait.Go(func() { codes[i], _ = v.unlock(text64(32)).JSON["code"].(string) })
	}
	wait.Wait()
	n := 0
	for _, c := range codes {
		if c == "WRONG_PIN" {
			n++
		}
	}
	same(t, "guesses that were looked at", say(n, one[int](w, `SELECT pin_failures FROM vault_keyrings`)), "5 5")
}

func TestVaultSettings(t *testing.T) {
	w := newWorld(t)
	w.owner()
	mia := w.person(company.Member, "mia")
	v := mia.vault()
	there := v.there()
	there.unlock(v.proof).good()
	calm := func() { w.exec(`UPDATE vault_sessions SET fresh_until = now()`) }

	// Closing sooner is always fine, staying open longer needs the PIN again.
	calm()
	mia.put("/api/vault/settings", obj{"autolock_minutes": 1, "lock_on_hide": true}).good()
	mia.put("/api/vault/settings", obj{"autolock_minutes": 30, "lock_on_hide": true}).is(403, "UNLOCK_NOT_FRESH")
	mia.put("/api/vault/settings", obj{"autolock_minutes": 1, "lock_on_hide": false}).is(403, "UNLOCK_NOT_FRESH")
	mia.put("/api/vault/settings", obj{"autolock_minutes": 7, "lock_on_hide": false}).is(400, "INVALID_REQUEST")
	mia.put("/api/vault/settings", obj{"autolock_minutes": 5}).is(400, "INVALID_REQUEST")
	v.unlock(v.proof).good()
	mia.put("/api/vault/settings", obj{"autolock_minutes": 30, "lock_on_hide": false}).good()

	// A new PIN needs the old one a moment ago, and closes the Vault elsewhere.
	proof := text64(32)
	change := obj{"pin": pinOf(proof, text64(32)), "key_pin_wrap": text64(60)}
	calm()
	mia.post("/api/vault/pin/change", change).is(403, "UNLOCK_NOT_FRESH")
	v.unlock(v.proof).good()
	mia.post("/api/vault/pin/change", change).good()
	mia.get("/api/vault/items").good()
	there.get("/api/vault/items").is(423, "VAULT_LOCKED")
	same(t, "she is told", mia.notices("vault.pin_changed"), 1)
	v.unlock(v.proof).is(403, "WRONG_PIN")
	v.proof = proof
	v.unlock(proof).good()

	// The code of the authenticator app as a second key.
	mia.put("/api/vault/code", obj{"on": true, "code": "123456"}).is(409, "TWO_FACTOR_NOT_ON")
	mia.addTwoFactor()
	mia.put("/api/vault/code", obj{"on": true}).is(400, "CODE_REQUIRED")
	mia.put("/api/vault/code", obj{"on": true, "code": "000000"}).is(403, "WRONG_CREDENTIALS")
	there.unlock(proof).good()
	code := mia.totpCode()
	mia.put("/api/vault/code", obj{"on": true, "code": code}).good()
	there.get("/api/vault/items").is(423, "VAULT_LOCKED") // it was opened without a code
	mia.get("/api/vault/items").good()
	same(t, "asked for", mia.get("/api/vault/state").good().at("asks_for_code"), true)
	mia.post("/api/vault/lock", nil).good()
	v.unlock(proof).is(400, "CODE_REQUIRED")
	// A code works once, wherever it was entered, and that is no guess.
	v.unlock(proof, code).is(409, "TOTP_ALREADY_USED")
	v.unlock(text64(32), code).is(409, "TOTP_ALREADY_USED")
	same(t, "a wrong code", v.unlock(proof, "000000").is(403, "WRONG_PIN").num("attempts_left"), 9)
	same(t, "a wrong PIN", v.unlock(text64(32), mia.totpCode()).is(403, "WRONG_PIN").num("attempts_left"), 8)
	v.unlock(proof, mia.totpCode()).good()
	calm()
	mia.put("/api/vault/code", obj{"on": false}).is(403, "UNLOCK_NOT_FRESH")

	// "Forgot PIN" takes the code too.
	mia.post("/api/vault/forgot-pin", obj{"sign_in_key": mia.key(mia.email, mia.password)}).is(400, "CODE_REQUIRED")
	mia.post("/api/vault/forgot-pin", obj{"sign_in_key": mia.key(mia.email, mia.password), "code": "000000"}).is(403, "WRONG_CREDENTIALS")

	// Without two-factor there is no code to ask for; the wish stays.
	mia.post("/api/auth/two-factor/disable", nil).good()
	mia.totp = ""
	st := mia.get("/api/vault/state").good()
	same(t, "the PIN alone again", say(st.at("asks_for_code"), st.at("code_wanted")), "false true")
	v.unlock(proof).good()
	mia.put("/api/vault/code", obj{"on": false}).good()
	same(t, "off", mia.notices("vault.code_off"), 1)
}

func TestVaultItems(t *testing.T) {
	w := newWorld(t)
	owner := w.owner()
	mia, tom := w.person(company.Member, "mia"), w.person(company.Member, "tom")
	v, his := mia.vault(), tom.vault()
	mia.post("/api/vault/items", obj{"items": []obj{{"id": uuid.New(), "item_type": "login", "data": text64(80)}}}).is(400, "MANIFEST_REQUIRED")
	v.write("PUT", "/manifest", nil).good() // the first list, of nothing

	// Folders and items in one change, as an import sends them.
	folder, id := uuid.NewString(), uuid.NewString()
	name, data := text64(40), text64(300)
	v.folders[folder] = db.VaultManifestRoot(name)
	v.items[id] = db.VaultManifestItem{ID: id, Type: "note", Folder: folder, Favorite: true, Hash: db.VaultManifestRoot(data)}
	v.write("POST", "/items", obj{"folders": []obj{{"id": folder, "name_enc": name}}, "items": []obj{{"id": id, "item_type": "note", "folder_id": folder, "favorite": true, "data": data}}}).good()
	a := mia.get("/api/vault/items").good()
	same(t, "what comes back", say(a.str("items", 0, "data") == data, a.str("folders", 0, "name_enc") == name, a.num("manifest", "seq")), "true true 2")

	for what, item := range map[string]obj{
		"not encrypted": {"id": uuid.New(), "item_type": "login", "data": "my password"},
		"an empty one":  {"id": uuid.New(), "item_type": "login", "data": text64(28)},
		"too large":     {"id": uuid.New(), "item_type": "login", "data": text64(50_000)},
		"unknown type":  {"id": uuid.New(), "item_type": "key", "data": text64(80)},
		"no id":         {"item_type": "login", "data": text64(80)},
	} {
		if a := v.write("POST", "/items", obj{"items": []obj{item}}); a.Status != 400 {
			t.Errorf("%s: %d %s", what, a.Status, a.Raw)
		}
	}

	// A change that does not give the list that was signed changes nothing.
	change := obj{"folder_id": nil, "favorite": false, "data": text64(90)}
	v.write("PUT", "/items/"+id, change).is(409, "VAULT_MISMATCH")
	same(t, "nothing changed", mia.get("/api/vault/items").good().str("items", 0, "data") == data, true)
	v.seq--
	v.write("DELETE", "/items/"+id, nil).is(409, "VAULT_STALE")
	v.seq++
	v.items[id] = db.VaultManifestItem{ID: id, Type: "note", Folder: "-", Hash: db.VaultManifestRoot(change["data"].(string))}
	v.write("PUT", "/items/"+id, change).good()

	// Other people's things are not there.
	theirs, b := his.add("login", nil)
	b.good()
	v.write("PUT", "/items/"+theirs, change).is(404, "NOT_FOUND")
	v.write("DELETE", "/items/"+theirs, nil).is(404, "NOT_FOUND")
	v.write("DELETE", "/folders/"+uuid.NewString(), nil).is(404, "NOT_FOUND")
	if _, a := his.add("login", &folder); a.Status != 409 {
		t.Errorf("an item in somebody else's folder: %d %s", a.Status, a.Raw)
	}
	v.items[theirs] = v.items[id]
	v.write("POST", "/items", obj{"items": []obj{{"id": theirs, "item_type": "note", "data": text64(80)}}}).is(409, "ID_TAKEN")
	delete(v.items, theirs)

	star := v.items[id]
	star.Favorite = true
	v.items[id] = star
	v.write("PUT", "/items/"+id+"/star", nil).good()
	name = text64(44)
	v.folders[folder] = db.VaultManifestRoot(name)
	v.write("PUT", "/folders/"+folder, obj{"name_enc": name}).good()
	delete(v.folders, folder)
	v.write("DELETE", "/folders/"+folder, nil).good()
	delete(v.items, id)
	v.write("DELETE", "/items/"+id, nil).good()
	a = mia.get("/api/vault/items").good()
	same(t, "empty again", say(a.len("items"), a.len("folders")), "0 0")

	// Nobody has more than 5,000.
	w.exec(`INSERT INTO vault_items (id, user_id, item_type, data) SELECT gen_random_uuid(), $1, 'login', 'x' FROM generate_series(1, 5000)`, mia.id)
	_, b = v.add("login", nil)
	b.is(409, "VAULT_FULL")

	// Somebody changed the database: she hears about it, administrators too, once.
	report := obj{"problem": "contents", "changed": 0, "missing": 0, "extra": 5000}
	same(t, "recorded", mia.post("/api/vault/integrity-alert", report).good().at("notified"), true)
	same(t, "once", mia.post("/api/vault/integrity-alert", report).good().at("notified"), false)
	mia.post("/api/vault/integrity-alert", obj{"problem": "everything"}).is(400, "INVALID_REQUEST")
	same(t, "told", say(mia.notices("vault.differs"), owner.notices("alert.raised"), w.audited("vault.integrity_alert")), "1 1 1")

	// What the audit log says about it: what happened, never what is inside.
	raw, err := json.Marshal(owner.get("/api/admin/audit?actions=vault.&limit=200").good().JSON)
	w.ok(err)
	if strings.Contains(string(raw), data[:40]) || !strings.Contains(string(raw), "vault.items_added") {
		t.Errorf("the audit log: %s", raw)
	}
}
