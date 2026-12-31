package api_test

import (
	"context"
	"crypto/ecdh"
	"crypto/rand"
	"crypto/x509"
	"encoding/base64"
	"encoding/json"
	"fmt"
	"io"
	"net/http"
	"net/http/httptest"
	"net/url"
	"slices"
	"strings"
	"testing"
	"time"

	"github.com/google/uuid"
	"github.com/gorilla/websocket"

	"avikeep/internal/api"
	"avikeep/internal/company"
)

// What a browser sends for the Workspace. The server cannot open any of it; it
// checks the form, and the number of the key.

// under is a value sealed under the key with this number.
func under(epoch int, size int) string {
	raw := append([]byte{1, byte(epoch >> 8), byte(epoch)}, noise(12+size+16)...)
	return "2." + base64.StdEncoding.EncodeToString(raw)
}

// p256 is a new public key on this curve.
func p256() string { return publicKeyOf(ecdh.P256()) }

func publicKeyOf(curve ecdh.Curve) string {
	key, _ := curve.GenerateKey(rand.Reader)
	raw, _ := x509.MarshalPKIXPublicKey(key.PublicKey())
	return base64.StdEncoding.EncodeToString(raw)
}

func base64Of(n int) string { return base64.StdEncoding.EncodeToString([]byte(noise(n))) }

// sharedWith is a document's key, sealed for one person.
func sharedWith(p *person, role int, more ...obj) obj {
	o := obj{"recipient_id": p.id, "role": role, "ephemeral_pub": p256(), "wrapped_cek": sealed("g1."), "signature": base64Of(64)}
	for _, m := range more {
		for k, v := range m {
			o[k] = v
		}
	}
	return o
}

func (p *person) identity() {
	p.Helper()
	p.post("/api/identity/keys", obj{"public_kem": p256(), "public_sig": p256(), "wrapped_private": under(0, 300)}).good()
}

func (p *person) document(kind string) string {
	p.Helper()
	id := uuid.NewString()
	p.post("/api/workspace/documents", obj{"id": id, "kind": kind, "title_enc": under(0, 10), "content": under(0, 100), "wrapped_cek": under(0, 32)}).good()
	return id
}

const documents = "/api/workspace/documents/"

// give shares a document, and the other person accepts it.
func (p *person) give(document string, to *person, role int) {
	p.Helper()
	p.post(documents+document+"/grants", sharedWith(to, role)).good()
	to.post("/api/workspace/shared/"+document+"/accept", nil).good()
}

// ears hear what the live connection of a browser says.
type ears struct {
	*world
	heard chan obj
	over  chan struct{}
}

// listen opens it, over a real connection.
func (p *person) listen() *ears {
	p.Helper()
	srv := httptest.NewServer(p.r)
	p.Cleanup(srv.Close)
	at, _ := url.Parse(site + "/api/ws")
	head := http.Header{"Origin": {site}, "User-Agent": {p.agent}}
	for _, c := range p.jar.Cookies(at) {
		head.Add("Cookie", c.Name+"="+c.Value)
	}
	ws, resp, err := websocket.DefaultDialer.Dial("ws"+strings.TrimPrefix(srv.URL, "http")+"/api/ws", head)
	if err != nil {
		if resp == nil {
			p.Fatal(err)
		}
		said, _ := io.ReadAll(resp.Body)
		p.Fatalf("%v: %d %s", err, resp.StatusCode, said)
	}
	p.Cleanup(func() { ws.Close() })
	e := &ears{world: p.world, heard: make(chan obj, 100), over: make(chan struct{})}
	go func() {
		defer close(e.over)
		for {
			_, raw, err := ws.ReadMessage()
			if err != nil {
				return
			}
			var m struct {
				Type    string
				Payload obj
			}
			_ = json.Unmarshal(raw, &m)
			if m.Type == "workspace" || m.Type == "vault" {
				e.heard <- m.Payload
			}
		}
	}()
	return e
}

// next waits for news of this kind and returns them; others are passed over.
func (e *ears) next(kind string) obj {
	e.Helper()
	timeout := time.After(10 * time.Second)
	for {
		select {
		case m := <-e.heard:
			if m["kind"] == kind {
				return m
			}
		case <-timeout:
			e.Fatalf("no news of %s", kind)
		}
	}
}

// not checks what came so far.
func (e *ears) not(kind string) {
	e.Helper()
	for {
		select {
		case m := <-e.heard:
			if m["kind"] == kind {
				e.Errorf("there was news of %s: %v", kind, m)
			}
		default:
			return
		}
	}
}

// watched runs what keeps connections in step with the database.
func watched(w *world, h *api.Handler) {
	ctx, stop := context.WithCancel(context.Background())
	done := make(chan struct{})
	go func() { h.WatchAccess(ctx); close(done) }()
	w.Cleanup(func() { stop(); <-done })
}

func TestDocuments(t *testing.T) {
	w := newWorld(t)
	w.owner()
	mia := w.person(company.Member, "mia")
	doc := mia.document("document")
	other := mia.document("spreadsheet")

	// Only what a browser encrypted is taken.
	create := func(change obj) *answer {
		body := obj{"id": uuid.NewString(), "kind": "document", "title_enc": under(0, 5), "content": under(0, 50), "wrapped_cek": under(0, 32)}
		for k, v := range change {
			body[k] = v
		}
		return mia.post("/api/workspace/documents", body)
	}
	for _, bad := range []obj{
		{"id": ""}, {"id": uuid.Nil}, {"kind": "video"}, {"title_enc": "Salaries 2027"}, {"title_enc": ""}, {"content": "Dear Mr Smith"}, {"content": under(1, 50)},
		{"wrapped_cek": under(0, 16)}, {"wrapped_cek": under(1, 32)}, {"title_enc": under(0, 5000)}, {"content": "2.AAAA"}, {"content": "2." + strings.Repeat("!", 80)},
		{"content": "1" + under(0, 50)[1:]}, {"content": under(0, 50) + "="}, {"title_enc": "2." + base64.StdEncoding.EncodeToString(append([]byte{2, 0, 0}, noise(40)...))},
	} {
		create(bad).is(400, "INVALID_REQUEST")
	}
	create(obj{"id": doc}).is(409, "ID_TAKEN")
	create(obj{"folder_id": uuid.NewString()}).is(409, "BAD_PLACE")
	create(obj{"content": under(0, 6<<20+100)}).is(413, "TOO_LARGE")

	// Its place in the library.
	folder := uuid.NewString()
	mia.post("/api/workspace/folders", obj{"id": folder, "name_enc": "HR"}).is(400, "INVALID_REQUEST")
	mia.post("/api/workspace/folders", obj{"id": folder, "name_enc": under(0, 5), "color": "pink"}).is(400, "INVALID_REQUEST")
	mia.post("/api/workspace/folders", obj{"id": folder, "name_enc": under(0, 5)}).good()
	mia.put("/api/workspace/folders/"+folder, obj{"name_enc": under(0, 6), "color": "blue"}).good()
	mia.patch(documents+doc+"/star", obj{"starred": true}).good()
	mia.patch(documents+doc+"/meta", obj{"set_folder": true, "folder_id": folder, "status": "final", "tags_enc": under(0, 9)}).good()
	mia.patch(documents+doc+"/meta", obj{"status": "secret"}).is(400, "INVALID_REQUEST")
	mia.patch(documents+doc+"/meta", obj{"tags_enc": "salaries"}).is(400, "INVALID_REQUEST")
	mia.patch(documents+doc+"/meta", obj{"tags_enc": under(1, 9)}).is(400, "INVALID_REQUEST") // tags are under the owner's own key
	mia.put(documents+doc, obj{"title_enc": "Salaries"}).is(400, "INVALID_REQUEST")
	mia.put(documents+doc, obj{"title_enc": under(3, 9)}).is(409, "EPOCH_STALE")
	title := under(0, 11)
	mia.put(documents+doc, obj{"title_enc": title}).good()
	all := mia.get("/api/workspace/documents").good()
	if all.len("documents") != 2 || all.str("folders", 0, "color") != "blue" {
		t.Errorf("got %s", all.Raw)
	}
	i := slices.IndexFunc(all.at("documents").([]any), func(d any) bool { return d.(obj)["id"] == doc })
	if d := all.at("documents", i).(obj); d["title_enc"] != title || d["starred"] != true || d["status"] != "final" || d["folder_id"] != folder || d["edit_mode"] != "e2ee" {
		t.Errorf("got %v", d)
	}
	mia.delete("/api/workspace/folders/" + folder).good()
	if keys := mia.get("/api/workspace/keys").good(); keys.len("keys") != 2 || !strings.HasPrefix(keys.str("keys", 0, "wrapped_cek"), "2.") {
		t.Errorf("got %s", keys.Raw)
	}

	// The text. Nobody writes over what they have not seen.
	at := documents + doc + "/content"
	first := mia.get(at).good()
	second := under(0, 80)
	if n := mia.put(at, obj{"content": second, "revision": first.num("revision")}).good().num("revision"); n != first.num("revision")+1 {
		t.Errorf("revision %d", n)
	}
	if a := mia.put(at, obj{"content": under(0, 80), "revision": first.num("revision")}).is(409, "REVISION_CONFLICT"); a.num("server_revision") != first.num("revision")+1 {
		t.Errorf("got %s", a.Raw)
	}
	mia.put(at, obj{"content": "plain text", "revision": 0}).is(400, "INVALID_REQUEST")
	mia.put(at, obj{"content": under(4, 80), "revision": 0}).is(409, "EPOCH_STALE")
	mia.put(at, obj{"content": under(0, 80), "revision": -1}).is(400, "INVALID_REQUEST")
	if got := mia.get(at).good(); got.str("content") != second {
		t.Error("another text than the last one that was saved")
	}

	// The text before the first change was kept. One that is put back does not
	// push out the one it replaces.
	list := mia.get(documents + doc + "/versions").good()
	if list.len("versions") != 1 {
		t.Fatalf("got %s", list.Raw)
	}
	version := mia.get(fmt.Sprint(documents, doc, "/versions/", list.num("versions", 0, "id"))).good().str("content")
	if version != first.str("content") {
		t.Error("the version is not the first text")
	}
	mia.put(at, obj{"content": version, "revision": first.num("revision") + 1, "restored": true}).good()
	if n := mia.get(documents + doc + "/versions").good().len("versions"); n != 2 {
		t.Errorf("%d versions", n)
	}
	mia.get(documents+doc+"/versions/none").is(404, "NOT_FOUND")
	mia.get(documents+doc+"/versions/1000000").is(404, "NOT_FOUND")

	activity := string(mia.get("/api/workspace/activity").good().Raw)
	for _, action := range []string{"created", "starred", "moved", "status_changed", "restored"} {
		if !strings.Contains(activity, `"`+action+`"`) {
			t.Errorf("%s is not in %s", action, activity)
		}
	}
	// Documents and their versions count like files.
	w.exec(`UPDATE spaces SET quota_bytes = used_bytes + 5 WHERE owner_id = $1`, mia.id)
	create(nil).is(409, "QUOTA_EXCEEDED")
	mia.put(at, obj{"content": under(0, 900), "revision": first.num("revision") + 2}).is(409, "QUOTA_EXCEEDED")
	mia.put(at, obj{"content": under(0, 10), "revision": first.num("revision") + 2}).good() // smaller is always possible
	w.exec(`UPDATE spaces SET quota_bytes = NULL WHERE owner_id = $1`, mia.id)
	w.h.Room = func(int64) bool { return false }
	create(nil).is(507, "DISK_FULL")
	w.h.Room = nil

	mia.delete(documents + other).good()
	mia.get(documents+other+"/content").is(404, "NOT_FOUND")
	if a := mia.get("/api/workspace/activity?limit=1").good(); a.str("activity", 0, "action") != "deleted" || a.str("activity", 0, "kind") != "spreadsheet" {
		t.Errorf("got %s", a.Raw)
	}
}

func TestSharingDocuments(t *testing.T) {
	w := newWorld(t)
	w.owner()
	mia, tom, eve := w.person(company.Member, "mia"), w.person(company.Member, "tom"), w.person(company.Member, "eve")
	doc := mia.document("document")
	at := documents + doc

	// Keys come first.
	mia.post(at+"/grants", sharedWith(tom, 1)).is(404, "NOT_FOUND")
	for _, p := range []*person{mia, tom, eve} {
		p.identity()
	}
	for _, bad := range []obj{
		{"recipient_id": uuid.Nil}, {"role": 0}, {"role": 3}, {"ephemeral_pub": base64Of(91)}, {"ephemeral_pub": publicKeyOf(ecdh.P384())}, {"ephemeral_pub": publicKeyOf(ecdh.X25519())},
		{"wrapped_cek": sealed("k2.")}, {"wrapped_cek": base64Of(32)}, {"signature": ""}, {"signature": base64Of(63)},
	} {
		mia.post(at+"/grants", sharedWith(tom, 1, bad)).is(400, "INVALID_REQUEST")
	}
	mia.post(at+"/grants", sharedWith(mia, 1)).is(400, "SELF_SHARE")
	mia.post(at+"/grants", sharedWith(tom, 1, obj{"epoch": 1})).is(409, "EPOCH_STALE")
	mias, toms := mia.listen(), tom.listen()
	mia.post(at+"/grants", sharedWith(tom, 1)).good()
	mia.post(at+"/grants", sharedWith(tom, 1)).is(409, "ALREADY_SHARED")
	if m := toms.next("share.granted"); m["document_id"] != doc || m["role"] != 1.0 || m["actor_id"] != mia.id.String() {
		t.Errorf("got %v", m)
	}
	mias.next("access.changed")
	if tom.notices("document.shared") != 1 {
		t.Error("tom was not told")
	}

	// It is offered, not pushed: nothing is handed out before tom accepts.
	offer := tom.get("/api/workspace/shared").good()
	if offer.len("shared") != 1 || offer.str("shared", 0, "owner_email") != mia.email || offer.at("shared", 0, "grant", "accepted_at") != nil {
		t.Errorf("got %s", offer.Raw)
	}
	tom.get(at+"/content").is(404, "NOT_FOUND")
	eve.post("/api/workspace/shared/"+doc+"/accept", nil).is(404, "NOT_FOUND")
	tom.post("/api/workspace/shared/"+doc+"/accept", nil).good()
	mias.next("access.changed")
	tom.get(at + "/content").good()

	// A viewer reads, an editor writes, and the rest stays with the owner.
	save := func() obj { return obj{"content": under(0, 40), "revision": 0} }
	tom.put(at+"/content", save()).is(403, "READ_ONLY")
	tom.put(at, obj{"title_enc": under(0, 4)}).is(403, "READ_ONLY")
	mia.put(at+"/grants/"+tom.id.String(), sharedWith(tom, 2, obj{"signature": ""})).is(400, "INVALID_REQUEST")
	mia.put(at+"/grants/"+tom.id.String(), sharedWith(eve, 2)).good() // the address counts, not the body
	if m := toms.next("share.role_changed"); m["role"] != 2.0 {
		t.Errorf("got %v", m)
	}
	w.exec(`UPDATE spaces SET quota_bytes = 1 WHERE owner_id = $1`, mia.id) // the owner's room counts
	tom.put(at+"/content", obj{"content": under(0, 500), "revision": 0}).is(409, "QUOTA_EXCEEDED")
	w.exec(`UPDATE spaces SET quota_bytes = NULL WHERE owner_id = $1`, mia.id)
	tom.put(at+"/content", save()).good()
	if m := mias.next("document.updated"); m["actor_id"] != tom.id.String() || m["revision"] == nil {
		t.Errorf("got %v", m)
	}
	tom.put(at, obj{"title_enc": under(0, 4)}).good()
	mias.next("document.renamed")
	for _, try := range []*answer{
		tom.post(at+"/grants", sharedWith(eve, 1)), tom.get(at + "/grants"), tom.put(at+"/grants/"+tom.id.String(), sharedWith(tom, 2)),
		tom.get(at + "/versions"), tom.get(at + "/history"), tom.delete(at), tom.patch(at+"/star", obj{"starred": true}), tom.patch(at+"/meta", obj{"status": "final"}),
		tom.get(at + "/invitations"), tom.post(at+"/rotate", rotation(1, 1)),
	} {
		try.is(404, "NOT_FOUND")
	}
	grants := mia.get(at + "/grants").good()
	if grants.len("grants") != 1 || grants.str("grants", 0, "recipient_email") != tom.email || grants.num("grants", 0, "role") != 2 {
		t.Errorf("got %s", grants.Raw)
	}
	if strings.Contains(string(grants.Raw), "wrapped_cek") {
		t.Error("somebody else's sealed key is handed out")
	}

	// Taken out: from the next request on, whatever the page still holds.
	mia.delete(at + "/grants/" + tom.id.String()).good()
	toms.next("share.revoked")
	tom.get(at+"/content").is(404, "NOT_FOUND")
	tom.put(at+"/content", save()).is(404, "NOT_FOUND")
	mia.delete(at+"/grants/"+tom.id.String()).is(404, "NOT_FOUND")

	// Somebody can leave by themselves, and take nobody else out.
	mia.give(doc, eve, 2)
	mia.give(doc, tom, 1)
	eve.delete(at+"/grants/"+tom.id.String()).is(404, "NOT_FOUND")
	mias.not("never")
	eve.delete(at + "/grants/" + eve.id.String()).good()
	mias.next("access.changed")
	eve.get(at+"/content").is(404, "NOT_FOUND")

	var events []string
	history := mia.get(at + "/history").good()
	for i := range history.len("events") {
		events = append(events, history.str("events", i, "event"))
	}
	slices.Reverse(events)
	if got, want := strings.Join(events, " "), "shared accepted role_changed revoked shared accepted shared accepted revoked"; got != want {
		t.Errorf("the history says %s, want %s", got, want)
	}

	// Who does not want to hear of shares does not.
	tom.put("/api/auth/notifications", obj{"login_alerts": true, "share_alerts": false, "storage_alerts": true}).good()
	before := tom.notices("document.shared")
	mia.post(documents+mia.document("presentation")+"/grants", sharedWith(tom, 1)).good()
	if n := tom.notices("document.shared"); n != before {
		t.Errorf("%d notices, before %d", n, before)
	}

	mia.delete(at).good()
	toms.next("share.revoked")
	tom.get(at+"/content").is(404, "NOT_FOUND")
}

// rotation is a document under a new key, for these people.
func rotation(epoch, revision int, grants ...obj) obj {
	if grants == nil {
		grants = []obj{}
	}
	return obj{"epoch": epoch, "revision": revision, "wrapped_cek": under(epoch, 32), "title_enc": under(epoch, 5), "content": under(epoch, 60), "grants": grants}
}

func TestDocumentsGetNewKeys(t *testing.T) {
	w := newWorld(t)
	w.owner()
	mia, tom, eve := w.person(company.Member, "mia"), w.person(company.Member, "tom"), w.person(company.Member, "eve")
	for _, p := range []*person{mia, tom, eve} {
		p.identity()
	}
	doc := mia.document("document")
	at := documents + doc
	mia.give(doc, tom, 2)
	mia.give(doc, eve, 1)
	revision := mia.get(at + "/content").good().num("revision")
	next := func(change obj, grants ...obj) *answer {
		body := rotation(1, revision, grants...)
		for k, v := range change {
			body[k] = v
		}
		return mia.post(at+"/rotate", body)
	}
	for _, bad := range []obj{{"epoch": 0}, {"epoch": -1}, {"title_enc": under(0, 5)}, {"content": under(0, 60)}, {"content": "text"}, {"wrapped_cek": under(0, 32)}} {
		next(bad, sharedWith(tom, 2)).is(400, "INVALID_REQUEST")
	}
	next(nil, sharedWith(tom, 2), sharedWith(tom, 2)).is(400, "INVALID_REQUEST")
	next(nil, sharedWith(mia, 2)).is(400, "INVALID_REQUEST")
	next(nil, sharedWith(tom, 2, obj{"wrapped_cek": under(1, 32)})).is(400, "INVALID_REQUEST")
	many := make([]obj, 201)
	for i := range many {
		many[i] = sharedWith(&person{id: uuid.New()}, 1)
	}
	next(nil, many...).is(400, "INVALID_REQUEST")
	next(nil, sharedWith(&person{id: uuid.New()}, 1)).is(409, "ROTATION_NEW_RECIPIENT")
	next(nil, sharedWith(eve, 2)).is(409, "ROTATION_NEW_RECIPIENT") // no way to change a role unseen

	// tom saved while mia's browser encrypted: his edits are not lost.
	saved := tom.put(at+"/content", obj{"content": under(0, 70), "revision": revision}).good().num("revision")
	if a := next(nil, sharedWith(tom, 2)).is(409, "REVISION_CONFLICT"); a.num("server_revision") != saved {
		t.Errorf("got %s", a.Raw)
	}
	revision = saved
	toms, eves := tom.listen(), eve.listen()
	tags := under(0, 9)
	mia.patch(at+"/meta", obj{"tags_enc": tags}).good()
	done := next(nil, sharedWith(tom, 2)).good()
	// Tags are under mia's own key, which stays the same.
	if got := mia.get("/api/workspace/documents").good().str("documents", 0, "tags_enc"); got != tags {
		t.Errorf("the tags are %q now", got)
	}
	mia.patch(at+"/meta", obj{"tags_enc": under(0, 9)}).good()
	// A role sealed under the key from before would lock tom out.
	mia.put(at+"/grants/"+tom.id.String(), sharedWith(tom, 1)).is(409, "EPOCH_STALE")
	if m := toms.next("document.rekeyed"); m["epoch"] != 1.0 || int(m["revision"].(float64)) != done.num("revision") {
		t.Errorf("got %v", m)
	}
	eves.next("share.revoked")
	eve.get(at+"/content").is(404, "NOT_FOUND")
	tom.get(at + "/content").good()

	// Whatever is sealed under the old key is refused from now on.
	tom.put(at+"/content", obj{"content": under(0, 70), "revision": 0}).is(409, "EPOCH_STALE")
	tom.put(at, obj{"title_enc": under(0, 7)}).is(409, "EPOCH_STALE")
	mia.post(at+"/grants", sharedWith(eve, 1, obj{"epoch": 0})).is(409, "EPOCH_STALE")
	next(nil).is(409, "EPOCH_STALE")
	tom.put(at+"/content", obj{"content": under(1, 70), "revision": done.num("revision")}).good()
	mia.post(at+"/grants", sharedWith(eve, 1, obj{"epoch": 1})).good()
}

func TestInvitationsToDocuments(t *testing.T) {
	w := newWorld(t)
	w.owner()
	mia, tom, eve := w.person(company.Member, "mia"), w.person(company.Member, "tom"), w.person(company.Member, "eve")
	mia.identity()
	doc := mia.document("document")
	at := documents + doc + "/invitations"
	invite := func(p *person, address string, change ...obj) *answer {
		body := sharedWith(p, 2, obj{"id": uuid.NewString(), "email": address, "epoch": 0, "recipient_pub": p256()})
		for _, m := range change {
			for k, v := range m {
				body[k] = v
			}
		}
		return p.post(at, body)
	}
	for _, bad := range []obj{{"id": ""}, {"recipient_pub": base64Of(91)}, {"wrapped_cek": ""}, {"role": 7}} {
		invite(mia, tom.email, bad).is(400, "INVALID_REQUEST")
	}
	invite(mia, "tom").is(400, "EMAIL_INVALID")
	invite(mia, strings.ToUpper(mia.email)).is(400, "SELF_SHARE")
	invite(mia, tom.email, obj{"epoch": 1}).is(409, "EPOCH_STALE")
	invite(tom, eve.email).is(404, "NOT_FOUND")
	sent := invite(mia, " "+strings.ToUpper(tom.email)).good()
	link := "/api/invitations/" + sent.str("id")
	if until, err := time.Parse(time.RFC3339, sent.str("expires_at")); err != nil || time.Until(until) > 7*24*time.Hour || time.Until(until) < 7*24*time.Hour-time.Minute {
		t.Errorf("until %v, %v", until, err)
	}

	// Without an account it says what it is, and hands out no key.
	stranger := w.browser()
	shown := stranger.get(link).good()
	if shown.str("status") != "usable" || shown.str("email") != tom.email || shown.str("kind") != "document" {
		t.Errorf("got %s", shown.Raw)
	}
	for _, secret := range []string{"wrapped", "ephemeral", "signature", "title", "pub"} {
		if strings.Contains(string(shown.Raw), secret) {
			t.Errorf("it tells %s: %s", secret, shown.Raw)
		}
	}
	stranger.get(link+"/material").is(401, "SIGNED_OUT")
	stranger.get("/api/invitations/"+uuid.NewString()).is(404, "NOT_FOUND")
	stranger.get("/api/invitations/x").is(404, "NOT_FOUND")

	// It is for the account with that address.
	eve.get(link+"/material").is(403, "INVITE_WRONG_ACCOUNT")
	eve.post(link+"/claim", sharedWith(eve, 2)).is(403, "INVITE_WRONG_ACCOUNT")
	sealedFor := tom.get(link + "/material").good()
	if sealedFor.str("wrapped_cek") == "" || sealedFor.str("inviter_public_sig") == "" || sealedFor.num("role") != 2 {
		t.Errorf("got %s", sealedFor.Raw)
	}
	tom.post(link+"/claim", sharedWith(tom, 1, obj{"signature": ""})).is(400, "INVALID_REQUEST")
	mias := mia.listen()
	tom.identity()
	if a := tom.post(link+"/claim", sharedWith(tom, 1)).good(); a.str("document_id") != doc {
		t.Errorf("got %s", a.Raw)
	}
	mias.next("access.changed")
	tom.put(documents+doc+"/content", obj{"content": under(0, 9), "revision": 0}).good() // an editor, as invited
	if g := tom.get("/api/workspace/shared").good(); g.str("shared", 0, "grant", "sender_id") != tom.id.String() || g.str("shared", 0, "owner_id") != mia.id.String() {
		t.Errorf("who signed the key: %s", g.Raw)
	}

	// Once.
	tom.post(link+"/claim", sharedWith(tom, 1)).is(410, "INVITE_UNUSABLE")
	tom.get(link+"/material").is(410, "INVITE_UNUSABLE")
	if s := stranger.get(link).good().str("status"); s != "claimed" {
		t.Errorf("status %s", s)
	}
	again := invite(mia, tom.email).good().str("id")
	if a := tom.post("/api/invitations/"+again+"/claim", sharedWith(tom, 1)).is(409, "ALREADY_HAVE_ACCESS"); a.str("document_id") != doc {
		t.Errorf("got %s", a.Raw)
	}

	// Withdrawn, too old, or from somebody whose account is closed.
	eves := invite(mia, eve.email).good().str("id")
	tom.delete(at+"/"+eves).is(404, "NOT_FOUND")
	mia.delete(at + "/" + eves).good()
	eve.get("/api/invitations/"+eves+"/material").is(410, "INVITE_UNUSABLE")
	eves = invite(mia, eve.email).good().str("id")
	w.exec(`UPDATE workspace_invitations SET expires_at = now() - interval '1 second' WHERE id = $1`, eves)
	eve.post("/api/invitations/"+eves+"/claim", sharedWith(eve, 2)).is(410, "INVITE_UNUSABLE")
	eves = invite(mia, eve.email).good().str("id")
	w.exec(`UPDATE users SET status = 'suspended' WHERE id = $1`, mia.id)
	eve.get("/api/invitations/"+eves+"/material").is(410, "INVITE_UNUSABLE")
	w.exec(`UPDATE users SET status = 'active' WHERE id = $1`, mia.id)
	eve.get("/api/invitations/" + eves + "/material").good()

	open := one[int](w, `SELECT count(*) FROM workspace_invitations WHERE document_id = $1 AND claimed_at IS NULL AND revoked_at IS NULL AND expires_at > now()`, doc)
	for i := range 25 - open {
		invite(mia, fmt.Sprint("person", i, "@example.com")).good()
	}
	invite(mia, "one.more@example.com").is(409, "TOO_MANY_INVITES")
	if n := mia.get(at).good().len("invitations"); n < 25 {
		t.Errorf("%d invitations", n)
	}
}

func TestKeysForSharing(t *testing.T) {
	w := newWorld(t)
	w.owner()
	mia, tom, eve := w.person(company.Member, "mia"), w.person(company.Member, "tom"), w.person(company.Member, "eve")
	mia.get("/api/identity/keys").is(404, "NO_IDENTITY")
	keys := func() obj {
		return obj{"public_kem": p256(), "public_sig": p256(), "wrapped_private": under(0, 300)}
	}
	for name, bad := range map[string]string{"public_kem": base64Of(91), "public_sig": publicKeyOf(ecdh.P521()), "wrapped_private": "-----BEGIN PRIVATE KEY-----"} {
		k := keys()
		k[name] = bad
		mia.post("/api/identity/keys", k).is(400, "INVALID_REQUEST")
	}
	first := mia.post("/api/identity/keys", keys()).good()
	second := mia.elsewhere()
	second.signIn().good()
	if a := second.post("/api/identity/keys", keys()).good(); a.str("public_kem") != first.str("public_kem") || a.str("wrapped_private") != first.str("wrapped_private") {
		t.Error("another tab replaced the keys")
	}
	tom.identity()

	// Looking somebody up: nobody, suspended and "no keys yet" are one answer.
	find := func(q string) *answer { return mia.get("/api/identity/lookup?" + q) }
	if a := find("email=" + strings.ToUpper(tom.email)).good(); a.str("user_id") != tom.id.String() || strings.Contains(string(a.Raw), "private") {
		t.Errorf("got %s", a.Raw)
	}
	if a := find("account_id=" + tom.id.String()).good(); a.str("email") != tom.email {
		t.Errorf("got %s", a.Raw)
	}
	none := string(find("email=nobody@example.com").is(404, "NO_RECIPIENT").Raw)
	if a := find("email="+eve.email).is(404, "NO_RECIPIENT"); string(a.Raw) != none {
		t.Errorf("got %s", a.Raw)
	}
	w.exec(`UPDATE users SET status = 'suspended' WHERE id = $1`, tom.id)
	if a := find("account_id="+tom.id.String()).is(404, "NO_RECIPIENT"); string(a.Raw) != none {
		t.Errorf("got %s", a.Raw)
	}
	find("email="+mia.email).is(400, "SELF_SHARE")
	for _, q := range []string{"", "email=", "account_id=7", "email=a@example.com&account_id=" + tom.id.String()} {
		find(q).is(400, "INVALID_REQUEST")
	}

	// What mia noted about tom's keys is hers.
	pin := "/api/identity/pins/" + tom.id.String()
	pins := func(p *person) *answer { return p.get("/api/identity/pins").good() }
	if a := pins(mia); a.len("pins") != 0 {
		t.Errorf("got %s", a.Raw)
	}
	mia.put(pin, obj{"pinned_enc": p256()}).is(400, "INVALID_REQUEST")
	mia.put(pin, obj{"pinned_enc": under(0, 60)}).good()
	noted := under(0, 61)
	mia.put(pin, obj{"pinned_enc": noted}).good()
	if a := pins(mia); a.len("pins") != 1 || a.str("pins", 0, "person_id") != tom.id.String() || a.str("pins", 0, "pinned_enc") != noted {
		t.Errorf("got %s", a.Raw)
	}
	if a := pins(eve); a.len("pins") != 0 {
		t.Errorf("eve sees %s", a.Raw)
	}
	mia.put("/api/identity/pins/"+uuid.NewString(), obj{"pinned_enc": noted}).is(404, "NOT_FOUND")
}

// Whether a document exists is no answer to somebody who may not see it.
func TestForeignDocuments(t *testing.T) {
	w := newWorld(t, withOffice(nil))
	owner := w.owner()
	mia, tom, eve := w.person(company.Member, "mia"), w.person(company.Member, "tom"), w.person(company.Member, "eve")
	admin := w.person(company.Admin, "ada")
	for _, p := range []*person{mia, tom, eve, admin, owner} {
		p.identity()
	}
	private, office := mia.document("document"), mia.document("document")
	mia.give(private, tom, 2)
	mia.post(documents+private+"/invitations", sharedWith(mia, 1, obj{"id": uuid.NewString(), "email": "x@example.com", "epoch": 0, "recipient_pub": p256()})).good()
	invitation := mia.get(documents+private+"/invitations").good().str("invitations", 0, "id")
	mia.put(documents+private+"/content", obj{"content": under(0, 30), "revision": 1}).good()
	version := fmt.Sprint(mia.get(documents+private+"/versions").good().num("versions", 0, "id"))
	mia.convert(office, "docx", "PK\x03\x04 one").good()
	folder := uuid.NewString()
	mia.post("/api/workspace/folders", obj{"id": folder, "name_enc": under(0, 5)}).good()

	type try struct {
		method, path string
		body         any
	}
	save := obj{"content": under(0, 20), "revision": 0}
	toms := tom.id.String()
	tries := []try{
		{"PUT", "", obj{"title_enc": under(0, 3)}}, {"DELETE", "", nil}, {"PATCH", "/star", obj{"starred": true}}, {"PATCH", "/meta", obj{"status": "final"}},
		{"GET", "/content", nil}, {"PUT", "/content", save}, {"GET", "/versions", nil}, {"GET", "/versions/" + version, nil},
		{"GET", "/grants", nil}, {"POST", "/grants", sharedWith(tom, 1)}, {"PUT", "/grants/" + toms, sharedWith(tom, 1)}, {"DELETE", "/grants/" + toms, nil},
		{"POST", "/rotate", rotation(1, 1)}, {"GET", "/history", nil}, {"GET", "/invitations", nil}, {"DELETE", "/invitations/" + invitation, nil},
		{"GET", "/collab", nil}, {"GET", "/collab/content", nil}, {"POST", "/collab/convert?format=docx&revision=1", "PK\x03\x04"}, {"POST", "/collab/session", obj{}},
		{"POST", "/collab/close", obj{}}, {"POST", "/collab/return", save},
	}
	for _, p := range []*person{eve, admin, owner} {
		none := uuid.NewString()
		for _, x := range tries {
			want := string(p.do(x.method, documents+none+x.path, x.body).is(404, "NOT_FOUND").Raw)
			for _, doc := range []string{private, office} {
				if a := p.do(x.method, documents+doc+x.path, x.body); a.Status != 404 || string(a.Raw) != want {
					t.Errorf("%s: %s %s: %d %s", p.email, x.method, x.path, a.Status, a.Raw)
				}
			}
		}
		p.post(documents+private+"/invitations", sharedWith(p, 1, obj{"id": uuid.NewString(), "email": "y@example.com", "epoch": 0, "recipient_pub": p256()})).is(404, "NOT_FOUND")
		p.post("/api/workspace/shared/"+private+"/accept", nil).is(404, "NOT_FOUND")
		p.put("/api/workspace/folders/"+folder, obj{"name_enc": under(0, 5)}).is(404, "NOT_FOUND")
		p.delete("/api/workspace/folders/"+folder).is(404, "NOT_FOUND")
		mine := p.document("document")
		p.patch(documents+mine+"/meta", obj{"set_folder": true, "folder_id": folder}).is(409, "BAD_PLACE")
		if a := p.get("/api/workspace/documents").good(); a.len("documents") != 1 || a.len("folders") != 0 {
			t.Errorf("%s sees %s", p.email, a.Raw)
		}
		if a := p.get("/api/workspace/shared").good(); a.len("shared") != 0 {
			t.Errorf("%s sees %s", p.email, a.Raw)
		}
		if a := p.get("/api/workspace/keys").good(); a.len("keys") != 1 {
			t.Errorf("%s sees %s", p.email, a.Raw)
		}
	}
	if a := mia.get(documents + private + "/content").good(); a.str("content") == save["content"] {
		t.Error("somebody else's text was saved")
	}
}

// Another server process hears of changes through the database: whoever is
// signed out or suspended loses the live connection there too.
func TestLiveConnectionsFollowTheDatabase(t *testing.T) {
	w := newWorld(t)
	owner := w.owner()
	h, r := w.process(testConfig())
	watched(w, h)
	mia, tom := w.person(company.Member, "mia"), w.person(company.Member, "tom")
	there := func(p *person) *ears {
		at := *p.browser
		at.r = r
		return (&person{browser: &at, id: p.id}).listen()
	}
	mias, toms := there(mia), there(tom)
	owner.reauth().good()
	owner.post("/api/admin/people/"+mia.id.String()+"/suspend", obj{"reason": "away"}).good()
	select {
	case <-mias.over:
	case <-time.After(10 * time.Second):
		t.Error("a suspended person's connection stays open")
	}
	select {
	case <-toms.over:
		t.Error("tom's connection was closed as well")
	default:
	}
	tom.post("/api/auth/logout", nil).good()
	select {
	case <-toms.over:
	case <-time.After(10 * time.Second):
		t.Error("the connection of somebody who signed out stays open")
	}
}
