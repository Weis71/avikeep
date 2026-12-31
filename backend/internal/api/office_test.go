package api_test

import (
	"encoding/json"
	"fmt"
	"io"
	"net/http"
	"net/http/httptest"
	"net/url"
	"path"
	"strings"
	"sync"
	"testing"
	"time"

	"github.com/golang-jwt/jwt/v5"
	"github.com/google/uuid"

	"avikeep/internal/company"
	"avikeep/internal/config"
)

const (
	officeSecret = "the secret both servers know, 0123456789"
	docx         = "PK\x03\x04 " // how every one begins
	// The editor saves a while after the last writer left. Until then it says
	// that nobody is there.
	officeDelay = 100 * time.Millisecond
)

// ── A stand-in for the Office editor ────────────────────────────────────────

// officeServer does what the Document Server does: it fetches a document when
// somebody opens it, follows commands, and tells us by callbacks who is there
// and what was written.
type officeServer struct {
	url string
	w   *world

	mu       sync.Mutex
	open     map[string]*officeSession // by document key
	files    map[string]string         // what it saved, by path
	commands []string
	answers  map[int]int // the last answer to a callback with this status
	noFile   string      // sent in the place of every saved file
}

type officeSession struct {
	key, format, callback string
	text                  string
	changed, handed       bool // since the beginning; everything until now
	pages                 []*officePage
	kept                  bool // the last save was not taken
}

// officePage is the editor in somebody's browser.
type officePage struct {
	o       *officeServer
	s       *officeSession
	user    string
	writes  bool
	started *answer
	stays   bool // it was changed, and does not leave when it is asked to
}

func newOfficeServer(t *testing.T) *officeServer {
	o := &officeServer{open: map[string]*officeSession{}, files: map[string]string{}, answers: map[int]int{}}
	srv := httptest.NewServer(o)
	t.Cleanup(srv.Close)
	o.url = srv.URL
	return o
}

// withOffice switches the editor on; without a server there nobody answers.
func withOffice(o *officeServer) func(*config.Config) {
	return func(cfg *config.Config) {
		cfg.OnlyOffice = config.OnlyOffice{JWTSecret: officeSecret, InternalURL: "http://127.0.0.1:1", CallbackBase: "http://avikeep-backend:8080", PublicPath: "/onlyoffice"}
		if o != nil {
			cfg.OnlyOffice.InternalURL = o.url
		}
	}
}

func newOfficeWorld(t *testing.T) (*world, *officeServer) {
	o := newOfficeServer(t)
	o.w = newWorld(t, withOffice(o))
	return o.w, o
}

func (o *officeServer) locked(f func()) { o.mu.Lock(); defer o.mu.Unlock(); f() }

// ServeHTTP is what our server asks of it.
func (o *officeServer) ServeHTTP(w http.ResponseWriter, r *http.Request) {
	if strings.HasPrefix(r.URL.Path, "/cache/") {
		o.mu.Lock()
		file, ok := o.files[r.URL.Path]
		if o.noFile != "" {
			file = o.noFile
		}
		o.mu.Unlock()
		if !ok {
			http.NotFound(w, r)
			return
		}
		w.Header().Set("Content-Length", fmt.Sprint(len(file)))
		_, _ = io.WriteString(w, file)
		return
	}
	var cmd struct {
		C, Key, Token string
		Users         []string
	}
	_ = json.NewDecoder(r.Body).Decode(&cmd)
	if _, err := jwt.Parse(cmd.Token, func(*jwt.Token) (any, error) { return []byte(officeSecret), nil }); err != nil || r.URL.Path != "/coauthoring/CommandService.ashx" {
		_, _ = io.WriteString(w, `{"error":6}`)
		return
	}
	var s *officeSession
	var leaving []*officePage
	result := 0
	o.locked(func() {
		o.commands = append(o.commands, cmd.C)
		s = o.open[cmd.Key]
		if s == nil {
			return
		}
		switch cmd.C {
		case "drop":
			for _, p := range s.pages {
				for _, id := range cmd.Users {
					if p.user == id && !p.stays {
						leaving = append(leaving, p)
					}
				}
			}
		case "forcesave":
			if !s.changed || s.handed {
				result = 4
			}
		}
	})
	switch {
	case s == nil && cmd.C == "info":
		result = 1
	case s == nil && cmd.C == "forcesave":
		result = 4
	case s == nil:
	case cmd.C == "info":
		o.tell(s)
	case cmd.C == "forcesave" && result == 0:
		go o.save(s, 6)
	default:
		go func() {
			for _, p := range leaving {
				p.leave()
			}
		}()
	}
	_ = json.NewEncoder(w).Encode(obj{"key": cmd.Key, "error": result})
}

// call sends a callback and returns the answer.
func (o *officeServer) call(to string, status int, key, file string, users []string) int {
	body := jwt.MapClaims{"key": key, "status": status}
	if file != "" {
		body["url"] = "http://avikeep.test/onlyoffice" + file + "?md5=x&expires=1"
	}
	if users != nil {
		body["users"] = users
	}
	token, _ := jwt.NewWithClaims(jwt.SigningMethodHS256, body).SignedString([]byte(officeSecret))
	body["token"] = token
	a := o.ask("POST", to, body)
	n := a.num("error")
	o.locked(func() { o.answers[status] = n })
	return n
}

// ask sends a request from the private network.
func (o *officeServer) ask(method, to string, body any) *answer {
	at, _ := url.Parse(to)
	b := &browser{world: o.w, r: o.w.r, jar: noCookies{}, ip: "172.18.0.5", header: http.Header{"Sec-Fetch-Site": nil}}
	return b.do(method, at.RequestURI(), body)
}

type noCookies struct{}

func (noCookies) SetCookies(*url.URL, []*http.Cookie) {}
func (noCookies) Cookies(*url.URL) []*http.Cookie     { return nil }

func (o *officeServer) writers(s *officeSession) (users []string) {
	users = []string{}
	o.locked(func() {
		for _, p := range s.pages {
			if p.writes {
				users = append(users, p.user)
			}
		}
	})
	return users
}

// tell says who is there, or that nobody is and nothing was changed.
func (o *officeServer) tell(s *officeSession) int {
	users := o.writers(s)
	if len(users) == 0 && !s.changed {
		return o.call(s.callback, 4, s.key, "", nil)
	}
	return o.call(s.callback, 1, s.key, "", users)
}

func (o *officeServer) save(s *officeSession, status int) int {
	file := path.Join("/cache/files/data", s.key, uuid.NewString()+"."+s.format)
	o.locked(func() { o.files[file], s.handed = s.text, true })
	return o.call(s.callback, status, s.key, file, o.writers(s))
}

// office opens the editor on a document.
func (p *person) office(o *officeServer, document string) *officePage {
	p.Helper()
	a := p.post(documents+document+"/collab/session", obj{"language": "de"}).good()
	page := o.enter(a)
	if page == nil {
		p.Fatalf("the editor did not get the document: %s", a.Raw)
	}
	return page
}

// enter starts the editor with what our server gave the page. Like the real one
// it goes only by what is signed.
func (o *officeServer) enter(a *answer) *officePage {
	var c struct {
		jwt.RegisteredClaims
		Document struct {
			Key, URL, FileType string
			Permissions        struct{ Edit bool }
		}
		EditorConfig struct {
			Mode, CallbackURL string
			User              struct{ ID string }
		}
	}
	if _, err := jwt.ParseWithClaims(a.str("token"), &c, func(*jwt.Token) (any, error) { return []byte(officeSecret), nil }); err != nil {
		return nil
	}
	o.mu.Lock()
	s := o.open[c.Document.Key]
	o.mu.Unlock()
	if s == nil {
		got := o.ask("GET", c.Document.URL, nil)
		if got.Status != 200 || got.Cut {
			return nil
		}
		s = &officeSession{key: c.Document.Key, format: c.Document.FileType, callback: c.EditorConfig.CallbackURL, text: string(got.Raw)}
		o.locked(func() { o.open[s.key] = s })
	}
	p := &officePage{o: o, s: s, user: c.EditorConfig.User.ID, writes: c.Document.Permissions.Edit && c.EditorConfig.Mode == "edit", started: a}
	o.locked(func() { s.pages = append(s.pages, p) })
	if p.writes {
		o.tell(s)
	}
	return p
}

func (p *officePage) write(text string) {
	p.o.locked(func() { p.s.text, p.s.changed, p.s.handed = p.s.text+text, true, false })
}

func (p *officePage) here() (yes bool) {
	p.o.locked(func() {
		for _, x := range p.s.pages {
			yes = yes || x == p
		}
	})
	return yes
}

// leave closes the page. The last writer leaving ends the session.
func (p *officePage) leave() {
	if !p.here() {
		return
	}
	o, s, last := p.o, p.s, true
	o.locked(func() {
		var stay []*officePage
		for _, x := range s.pages {
			if x != p {
				stay = append(stay, x)
				last = last && !x.writes
			}
		}
		s.pages = stay
	})
	switch {
	case !p.writes:
	case last && s.changed:
		time.Sleep(officeDelay)
		taken := o.save(s, 2) == 0
		o.locked(func() {
			if taken {
				delete(o.open, s.key)
			} else {
				s.kept = true
			}
		})
	default:
		o.tell(s)
	}
}

func (o *officeServer) answer(status int) (n int) {
	o.locked(func() {
		n = -1
		if a, ok := o.answers[status]; ok {
			n = a
		}
	})
	return n
}

// ── What people do ──────────────────────────────────────────────────────────

func (p *person) convert(document, format, content string) *answer {
	p.Helper()
	revision := p.get(documents + document + "/content").num("revision")
	return p.post(fmt.Sprint(documents, document, "/collab/convert?format=", format, "&revision=", revision), content)
}

func (p *person) officeText(document string) string {
	p.Helper()
	return string(p.get(documents + document + "/collab/content").good().Raw)
}

func (p *person) officeKey(document string) string {
	p.Helper()
	return p.get(documents + document + "/collab").good().str("key")
}

// soon waits for something the server does by itself.
func (w *world) soon(what string, ok func() bool) {
	w.Helper()
	for end := time.Now().Add(10 * time.Second); !ok(); time.Sleep(10 * time.Millisecond) {
		if time.Now().After(end) {
			w.Fatalf("waited 10 seconds: %s", what)
		}
	}
}

func TestOfficeDocuments(t *testing.T) {
	w, o := newOfficeWorld(t)
	w.owner()
	mia, tom, eve := w.person(company.Member, "mia"), w.person(company.Member, "tom"), w.person(company.Member, "eve")
	for _, p := range []*person{mia, tom, eve} {
		p.identity()
	}
	if mia.get("/api/auth/me").good().at("company", "office_editor") != true {
		t.Error("the browser is not told that there is an editor")
	}
	doc := mia.document("document")
	at := documents + doc
	mia.give(doc, tom, 2)
	mia.give(doc, eve, 1)
	for _, p := range []*person{mia, tom, eve} {
		p.get(at+"/collab").is(409, "NOT_COLLABORATIVE")
		p.post(at+"/collab/session", obj{}).is(409, "NOT_COLLABORATIVE")
	}

	// Converting is the owner's decision, and drops nobody's edits.
	tom.convert(doc, "docx", docx+"x").is(404, "NOT_FOUND")
	mia.convert(doc, "xlsx", docx+"x").is(400, "INVALID_REQUEST")
	mia.convert(doc, "", docx+"x").is(400, "INVALID_REQUEST")
	mia.convert(doc, "docx", "").is(400, "INVALID_REQUEST")
	mia.convert(doc, "docx", "<html>502 Bad Gateway</html>").is(400, "INVALID_REQUEST")
	mia.convert(mia.document("spreadsheet"), "csv", docx+"x").is(400, "INVALID_REQUEST")
	mia.convert(mia.document("spreadsheet"), "csv", "a;b\x00c").is(400, "INVALID_REQUEST")
	mia.convert(mia.document("spreadsheet"), "csv", "a;b\n1;2").good()
	mia.post(at+"/collab/convert?format=docx", docx+"x").is(400, "INVALID_REQUEST")
	mia.post(at+"/collab/convert?format=docx&revision=99", docx+"x").is(409, "REVISION_CONFLICT")
	w.h.Room = func(int64) bool { return false }
	mia.convert(doc, "docx", docx+"x").is(507, "DISK_FULL")
	w.h.Room = nil
	w.exec(`UPDATE spaces SET quota_bytes = used_bytes + 5 WHERE owner_id = $1`, mia.id)
	mia.convert(doc, "docx", docx+strings.Repeat("x", 500)).is(409, "QUOTA_EXCEEDED")
	w.exec(`UPDATE spaces SET quota_bytes = NULL WHERE owner_id = $1`, mia.id)
	if n := one[int](w, `SELECT count(*) FROM blobs b WHERE NOT EXISTS (SELECT 1 FROM blob_uses u WHERE u.blob_id = b.id)`); n != 0 {
		t.Errorf("%d files nobody uses are left", n)
	}
	toms := tom.listen()
	mia.convert(doc, "docx", docx+"one").good()
	toms.next("document.mode_changed")
	mia.convert(doc, "docx", docx+"two").is(409, "ALREADY_COLLABORATIVE")
	tom.put(at+"/content", obj{"content": under(0, 9), "revision": 0}).is(409, "ALREADY_COLLABORATIVE")
	if w.audited("document.converted", "target_id = '"+doc+"'", "actor_email = 'mia@example.com'") != 1 {
		t.Error("it is not in the audit log")
	}

	// What each of them starts the editor with.
	miasPage, tomsPage, evesPage := mia.office(o, doc), tom.office(o, doc), eve.office(o, doc)
	for _, x := range []struct {
		p       *officePage
		who     *person
		mode    string
		writes  bool
		isOwner bool
	}{{miasPage, mia, "edit", true, true}, {tomsPage, tom, "edit", true, false}, {evesPage, eve, "view", false, false}} {
		a := x.p.started
		config := func(p ...any) any { return a.at(append([]any{"config"}, p...)...) }
		if config("editorConfig", "mode") != x.mode || config("document", "permissions", "edit") != x.writes || config("document", "permissions", "review") != x.writes ||
			config("editorConfig", "user", "id") != x.who.id.String() || a.at("can_write") != x.writes || a.at("is_owner") != x.isOwner || x.p.writes != x.writes {
			t.Errorf("%s: %s", x.who.email, a.Raw)
		}
		if config("documentType") != "word" || config("document", "fileType") != "docx" || config("editorConfig", "lang") != "de" || config("editorConfig", "coEditing", "change") != false ||
			config("document", "title") != "Document-"+doc[:8]+".docx" || a.str("api_path") != "/onlyoffice/web-apps/apps/api/documents/api.js" {
			t.Errorf("%s: %s", x.who.email, a.Raw)
		}
		// A document must not run a program in the browser of whoever opens it.
		if own := func(p string) any { return config("editorConfig", "customization", p) }; own("macros") != false || own("plugins") != false || own("macrosMode") != "disable" {
			t.Errorf("%s may run macros or plugins: %s", x.who.email, a.Raw)
		}
	}
	if miasPage.s != tomsPage.s || miasPage.s != evesPage.s || miasPage.s.text != docx+"one" {
		t.Error("they do not see the same document")
	}
	if a := mia.post(at+"/collab/session", obj{"language": "en&x=1"}).good(); a.at("config", "editorConfig", "lang") != "en" {
		t.Errorf("got %s", a.Raw)
	}

	// Saving while people go on writing: the session keeps its key.
	key := mia.officeKey(doc)
	tomsPage.write(" two")
	if o.save(tomsPage.s, 6) != 0 {
		t.Error("the save was refused")
	}
	if m := toms.next("document.updated"); m["revision"] != 1.0 {
		t.Errorf("got %v", m)
	}
	if got := eve.officeText(doc); got != docx+"one two" || mia.officeKey(doc) != key {
		t.Errorf("got %q", got)
	}
	if a := mia.get(at + "/collab/content").good(); a.Header.Get("X-Document-Revision") != "1" || !strings.HasPrefix(a.Header.Get("Content-Disposition"), "attachment") {
		t.Errorf("got %v", a.Header)
	}

	// The last writer leaves: what they wrote is stored, and the next session
	// gets a key of its own.
	miasPage.write(" three")
	tomsPage.leave()
	if mia.officeKey(doc) != key {
		t.Error("the session ended while mia was writing")
	}
	miasPage.leave()
	toms.next("document.collab_session_ended")
	if got := mia.officeText(doc); got != docx+"one two three" || mia.officeKey(doc) == key {
		t.Errorf("got %q", got)
	}
	if one[string](w, `SELECT last_editor_id::text FROM workspace_collab_content WHERE document_id = $1`, doc) != mia.id.String() {
		t.Error("the last editor is not mia")
	}

	// Nothing written: nothing changes.
	key = mia.officeKey(doc)
	tom.office(o, doc).leave()
	if o.answer(4) != 0 || mia.officeKey(doc) != key {
		t.Error("the key changed although nothing was written")
	}

	// mia's storage is full: the document can be read, and its editor says why
	// it cannot be written in.
	w.exec(`UPDATE spaces SET quota_bytes = 1 WHERE owner_id = $1`, mia.id)
	full := tom.office(o, doc)
	if full.writes || full.started.at("storage_full") != true || full.started.at("can_write") != true {
		t.Errorf("got %s", full.started.Raw)
	}

	// A document in the editor is deleted: nobody stays in there.
	w.exec(`UPDATE spaces SET quota_bytes = NULL WHERE owner_id = $1`, mia.id)
	tomsPage = tom.office(o, doc)
	mia.delete(at).good()
	w.soon("the page leaves", func() bool { return !tomsPage.here() })
}

func TestOfficeCallbacks(t *testing.T) {
	w, o := newOfficeWorld(t)
	w.owner()
	mia := w.person(company.Member, "mia")
	doc := mia.document("document")
	mia.convert(doc, "docx", docx+"mine").good()
	key := mia.officeKey(doc)
	page := mia.office(o, doc)
	page.write(" and more")
	const callback = "/internal/onlyoffice/callback"
	unchanged := func(what string) {
		t.Helper()
		if got := mia.officeText(doc); got != docx+"mine" {
			t.Fatalf("%s: the document is %q", what, got)
		}
	}

	// Anybody can write JSON. Only what is signed counts.
	sign := func(secret string, method jwt.SigningMethod, claims jwt.MapClaims) string {
		var with any = []byte(secret)
		if method == jwt.SigningMethodNone {
			with = jwt.UnsafeAllowNoneSignatureType
		}
		s, err := jwt.NewWithClaims(method, claims).SignedString(with)
		w.ok(err)
		return s
	}
	o.locked(func() {
		o.files["/cache/good"], o.files["/cache/page"], o.files["/cache/empty"] = docx+"forged", "<html>502</html>", ""
		o.files["/welcome/"] = docx + "welcome"
	})
	good := jwt.MapClaims{"key": key, "status": 2, "url": "http://x/cache/good"}
	body := func(token string) obj {
		return obj{"key": key, "status": 2, "url": "http://x/cache/good", "token": token}
	}
	for what, token := range map[string]string{
		"unsigned": "", "signed by somebody else": sign("another secret", jwt.SigningMethodHS256, good), "signed with nothing": sign("", jwt.SigningMethodNone, good),
	} {
		if a := o.ask("POST", callback, body(token)); a.Status != 403 || a.num("error") != 1 {
			t.Errorf("%s: %d %s", what, a.Status, a.Raw)
		}
	}
	unchanged("not signed")
	unknown := string(w.browser().post("/internal/none", obj{}).is(404, "NOT_FOUND").Raw)
	if a := w.browser().post(callback, body(sign(officeSecret, jwt.SigningMethodHS256, good))); a.Status != 404 || string(a.Raw) != unknown {
		t.Errorf("from outside: %d %s, want %s", a.Status, a.Raw, unknown)
	}
	unchanged("from outside")

	// Signed, but not a document: the editor keeps what it has.
	for what, url := range map[string]string{
		"another server's address": "http://169.254.169.254/latest/meta-data", "its welcome page": "http://x/welcome/", "a way around": "http://x/cache/../welcome/",
		"an error page": "http://x/cache/page", "an empty file": "http://x/cache/empty", "a missing file": "http://x/cache/missing", "no address": "",
	} {
		token := sign(officeSecret, jwt.SigningMethodHS256, jwt.MapClaims{"key": key, "status": 6, "url": url})
		if a := o.ask("POST", callback, body(token)).good(); a.num("error") != 1 {
			t.Errorf("%s: %s", what, a.Raw)
		}
		unchanged(what)
	}
	if mia.get(documents+doc+"/collab").good().at("unsaved") != true {
		t.Error("a failed save is not noted")
	}
	for _, status := range []int{3, 7, 5, 0} {
		if o.call(callback, status, key, "/cache/good", nil) != 1 {
			t.Errorf("status %d was taken", status)
		}
	}
	unchanged("failed saves")

	// A server without room keeps nothing half. The next save has everything.
	full := true
	w.h.Room = func(int64) bool { return !full }
	if o.save(page.s, 6) != 1 {
		t.Error("saved without room")
	}
	unchanged("no room")
	full = false
	if o.save(page.s, 6) != 0 {
		t.Error("the next save was refused")
	}
	if a := mia.get(documents + doc + "/collab").good(); a.at("unsaved") != false || mia.officeText(doc) != docx+"mine and more" {
		t.Errorf("got %s", a.Raw)
	}
	if n := one[int](w, `SELECT count(*) FROM blobs b WHERE NOT EXISTS (SELECT 1 FROM blob_uses u WHERE u.blob_id = b.id)`); n != 0 {
		t.Errorf("%d files nobody uses are left", n)
	}

	// A key we do not know, or no more: what is saved under it is left out, and
	// the editor is not told to keep it. Whoever is in there is asked to leave.
	for _, status := range []int{2, 6, 4, 3} {
		if o.call(callback, status, "another key", "/cache/good", nil) != 0 {
			t.Errorf("status %d for an unknown key", status)
		}
	}
	o.locked(func() { o.commands = nil })
	if o.call(callback, 1, "another key", "", []string{mia.id.String()}) != 1 {
		t.Error("an unknown session goes on")
	}
	if len(o.commands) != 1 || o.commands[0] != "drop" {
		t.Errorf("asked %v", o.commands)
	}
}

func TestOfficeDownloads(t *testing.T) {
	w, o := newOfficeWorld(t)
	owner := w.owner()
	mia, tom := w.person(company.Member, "mia"), w.person(company.Member, "tom")
	mia.identity()
	tom.identity()
	doc := mia.document("document")
	mia.give(doc, tom, 1)
	text := docx + strings.Repeat("0123456789", 30_000)
	mia.convert(doc, "docx", text).good()
	address := func(p *person) string {
		t.Helper()
		return p.post(documents+doc+"/collab/session", obj{}).good().str("config", "document", "url")
	}
	toms := address(tom)
	if a := o.ask("GET", toms, nil).good(); string(a.Raw) != text || a.Header.Get("Content-Length") != say(len(text)) {
		t.Errorf("%d bytes, %v", len(a.Raw), a.Header)
	}
	at, _ := url.Parse(toms)
	w.browser().get(at.RequestURI()).is(404, "NOT_FOUND")
	for _, bad := range []string{"", "x", at.Query().Get("ticket")[1:]} {
		o.ask("GET", "/internal/onlyoffice/download?ticket="+url.QueryEscape(bad), nil).is(404, "NOT_FOUND")
	}

	// It is good for the person as long as they may read the document.
	mias := address(mia)
	mia.delete(documents + doc + "/grants/" + tom.id.String()).good()
	o.ask("GET", toms, nil).is(404, "NOT_FOUND")
	o.ask("GET", mias, nil).good()
	page := mia.office(o, doc)
	page.write(" more")
	page.leave()
	o.ask("GET", mias, nil).is(404, "NOT_FOUND") // of a session that is over
	mias = address(mia)
	owner.reauth().good()
	owner.post("/api/admin/people/"+mia.id.String()+"/suspend", obj{}).good()
	o.ask("GET", mias, nil).is(404, "NOT_FOUND")
	owner.post("/api/admin/people/"+mia.id.String()+"/reactivate", nil).good()
	mia.signIn().good()

	// Half a document must not look like one, nor a damaged one like a whole.
	mias = address(mia)
	w.damage(one[uuid.UUID](w, `SELECT blob_id FROM workspace_collab_content WHERE document_id = $1`, doc), 200_000)
	if a := o.ask("GET", mias, nil); !a.Cut || len(a.Raw) >= len(text) {
		t.Errorf("%d, %d bytes", a.Status, len(a.Raw))
	}
	w.soon("the alert", func() bool {
		return one[int](w, `SELECT count(*) FROM security_alerts WHERE category = 'storage_damaged'`) == 1
	})
}

// Whoever should not be in the editor any more is out within moments, and what
// the others wrote is kept.
func TestLosingAccessClosesTheEditor(t *testing.T) {
	type people struct {
		w                         *world
		o                         *officeServer
		owner, mia, tom, eve      *person
		doc, key                  string
		miasPage, tomsPage, eves  *officePage
		tomsBrowser, evesElsehere *person
	}
	for name, x := range map[string]struct {
		do func(p *people)
		// goes on: the others notice nothing. Otherwise a new session begins.
		goesOn bool
		left   func(p *people) *officePage // must be gone afterwards
	}{
		"a writer is taken out": {func(p *people) { p.mia.delete(documents + p.doc + "/grants/" + p.tom.id.String()).good() }, true,
			func(p *people) *officePage { return p.tomsPage }},
		"a writer may only read now": {func(p *people) {
			p.mia.put(documents+p.doc+"/grants/"+p.tom.id.String(), sharedWith(p.tom, 1)).good()
		}, true, func(p *people) *officePage { return p.tomsPage }},
		"a writer whose page was changed is taken out": {func(p *people) {
			p.tomsPage.stays = true
			p.mia.delete(documents + p.doc + "/grants/" + p.tom.id.String()).good()
		}, false, nil},
		"a writer is suspended": {func(p *people) {
			p.owner.reauth().good()
			p.owner.post("/api/admin/people/"+p.tom.id.String()+"/suspend", obj{}).good()
		}, true, func(p *people) *officePage { return p.tomsPage }},
		"a writer signs out": {func(p *people) { p.tom.post("/api/auth/logout", nil).good() }, true, func(p *people) *officePage { return p.tomsPage }},
		"a writer did nothing for long": {func(p *people) {
			p.w.policy(func(r *company.Policy) { m := 30; r.SessionIdleMinutes = &m })
			p.w.exec(`UPDATE sessions SET last_activity_at = now() - interval '31 minutes' WHERE user_id = $1`, p.tom.id)
			p.w.exec(`SELECT pg_notify('avikeep_access', '*')`)
		}, true, func(p *people) *officePage { return p.tomsPage }},
		"a reader is taken out": {func(p *people) { p.mia.delete(documents + p.doc + "/grants/" + p.eve.id.String()).good() }, false,
			func(p *people) *officePage { return p.eves }},
		"a reader's session is ended from elsewhere": {func(p *people) {
			p.eves.stays = true
			at := p.eve.elsewhere()
			at.signIn().good()
			at.reauth().good()
			at.delete("/api/auth/sessions").good()
		}, false, nil},
		"a reader did nothing for long": {func(p *people) {
			p.w.policy(func(r *company.Policy) { m := 30; r.SessionIdleMinutes = &m })
			p.w.exec(`UPDATE sessions SET last_activity_at = now() - interval '31 minutes' WHERE user_id = $1`, p.eve.id)
			p.w.exec(`SELECT pg_notify('avikeep_access', '*')`)
		}, true, func(p *people) *officePage { return p.eves }},
		"a new key leaves the reader out": {func(p *people) {
			p.mia.post(documents+p.doc+"/rotate", obj{}).is(400, "INVALID_REQUEST")
			p.w.exec(`DELETE FROM workspace_document_grants WHERE document_id = $1 AND recipient_id = $2`, p.doc, p.eve.id)
			p.w.exec(`SELECT pg_notify('avikeep_access', '*')`)
		}, false, func(p *people) *officePage { return p.eves }},
	} {
		t.Run(name, func(t *testing.T) {
			w, o := newOfficeWorld(t)
			p := &people{w: w, o: o, owner: w.owner(), mia: w.person(company.Member, "mia"), tom: w.person(company.Member, "tom"), eve: w.person(company.Member, "eve")}
			for _, who := range []*person{p.mia, p.tom, p.eve} {
				who.identity()
			}
			p.doc = p.mia.document("document")
			p.mia.give(p.doc, p.tom, 2)
			p.mia.give(p.doc, p.eve, 1)
			p.mia.convert(p.doc, "docx", docx+"one").good()
			p.miasPage, p.tomsPage, p.eves = p.mia.office(o, p.doc), p.tom.office(o, p.doc), p.eve.office(o, p.doc)
			p.key = p.mia.officeKey(p.doc)
			watched(w, w.h)
			hears := p.mia.listen()
			p.miasPage.write(" two")
			x.do(p)
			if x.left != nil {
				w.soon("the page leaves", func() bool { return !x.left(p).here() })
			}
			if !x.goesOn {
				w.soon("the session ends", func() bool { return p.mia.officeKey(p.doc) != p.key })
				hears.next("document.collab_session_ended")
				if got := p.mia.officeText(p.doc); got != docx+"one two" {
					t.Errorf("mia's edits: %q", got)
				}
				// Whatever is written in the old one leads nowhere.
				p.tomsPage.write(" secretly")
				if o.save(p.tomsPage.s, 6) != 0 || p.mia.officeText(p.doc) != docx+"one two" {
					t.Error("the old session still saves")
				}
				again := p.mia.office(o, p.doc)
				again.write(" three")
				again.leave()
				if got := p.mia.officeText(p.doc); got != docx+"one two three" {
					t.Errorf("got %q", got)
				}
				return
			}
			time.Sleep(700 * time.Millisecond) // longer than a page has to leave
			if p.mia.officeKey(p.doc) != p.key || !p.miasPage.here() {
				t.Error("mia was interrupted")
			}
			hears.not("document.collab_session_ended")
			p.tomsPage.leave() // if tom is still there
			p.miasPage.write(" three")
			p.miasPage.leave()
			if got := p.mia.officeText(p.doc); got != docx+"one two three" {
				t.Errorf("got %q", got)
			}
		})
	}
}

func TestTakingADocumentBack(t *testing.T) {
	w, o := newOfficeWorld(t)
	w.owner()
	mia, tom := w.person(company.Member, "mia"), w.person(company.Member, "tom")
	mia.identity()
	tom.identity()
	doc := mia.document("document")
	at := documents + doc + "/collab"
	mia.give(doc, tom, 2)
	mia.post(at+"/close", obj{}).is(409, "NOT_COLLABORATIVE")
	mia.post(at+"/return", obj{"content": under(0, 50)}).is(409, "NOT_COLLABORATIVE")
	mia.convert(doc, "docx", docx+"one").good()
	tom.post(at+"/close", obj{}).is(404, "NOT_FOUND")
	tom.post(at+"/return", obj{"content": under(0, 50)}).is(404, "NOT_FOUND")

	// Everybody has to leave, and everything they wrote is here before mia's
	// browser encrypts it.
	page, mine := tom.office(o, doc), mia.office(o, doc)
	page.write(" two")
	mine.write(" three")
	closed := mia.post(at+"/close", obj{}).good()
	if closed.at("complete") != true || page.here() || mine.here() || mia.officeText(doc) != docx+"one two three" {
		t.Errorf("got %s, %q", closed.Raw, mia.officeText(doc))
	}

	// Until it is done nobody gets in: tom's page waits.
	opened := make(chan *answer)
	go func() { opened <- tom.post(at+"/session", obj{}) }()
	revision := closed.num("revision")
	back := func(change obj) *answer {
		body := obj{"content": under(0, 50), "revision": revision}
		for k, v := range change {
			body[k] = v
		}
		return mia.post(at+"/return", body)
	}
	back(obj{"content": "plain text"}).is(400, "INVALID_REQUEST")
	back(obj{"content": under(1, 50)}).is(409, "EPOCH_STALE")
	if a := back(obj{"revision": 0}).is(409, "REVISION_CONFLICT"); a.num("server_revision") != revision {
		t.Errorf("got %s", a.Raw)
	}
	select {
	case a := <-opened:
		t.Errorf("tom got in: %s", a.Raw)
	default:
	}
	text := under(0, 55)
	saved := back(obj{"content": text}).good().num("revision")
	if a := <-opened; a.Status != 409 {
		t.Errorf("tom: %d %s", a.Status, a.Raw)
	}
	if a := tom.get(documents + doc + "/content").good(); a.str("content") != text || a.num("revision") != saved {
		t.Errorf("got %s", a.Raw)
	}
	mia.get(at).is(409, "NOT_COLLABORATIVE")
	if n := one[int](w, `SELECT count(*) FROM blobs`) - one[int](w, `SELECT count(*) FROM avatars`); n != 0 {
		t.Errorf("%d readable files are left", n)
	}
	if w.audited("document.returned", "target_id = '"+doc+"'") != 1 {
		t.Error("it is not in the audit log")
	}

	// Nobody has it open: that is quick, also without closing first.
	mia.convert(doc, "docx", docx+"four").good()
	back(obj{"revision": 0}).good()
}

// When the editor does not hand over what was written, the owner decides, and
// knows it.
func TestTakingBackWhatIsNotHandedOver(t *testing.T) {
	t.Run("somebody stays", func(t *testing.T) {
		w, o := newOfficeWorld(t)
		w.owner()
		mia, tom := w.person(company.Member, "mia"), w.person(company.Member, "tom")
		mia.identity()
		tom.identity()
		doc := mia.document("document")
		at := documents + doc + "/collab"
		mia.give(doc, tom, 2)
		mia.convert(doc, "docx", docx+"one").good()
		key := mia.officeKey(doc)
		page := tom.office(o, doc)
		page.stays = true
		page.write(" two")
		if a := mia.post(at+"/close", obj{}).good(); a.at("complete") != false {
			t.Errorf("got %s", a.Raw)
		}
		if mia.officeKey(doc) != key || !page.here() {
			t.Error("the session ended although mia was not asked")
		}
		tom.office(o, doc).leave() // it is open again
		mia.post(at+"/return", obj{"content": under(0, 50), "revision": 1}).is(409, "OFFICE_NOT_SAVED")
		page.write(" three")
		a := mia.post(at+"/close", obj{"lose_open_edits": true}).good()
		if a.at("complete") != false || mia.officeKey(doc) == key {
			t.Errorf("got %s", a.Raw)
		}
		// What could be had is there. What comes now is too late.
		if got := mia.officeText(doc); got != docx+"one two three" {
			t.Errorf("got %q", got)
		}
		page.write(" four")
		if o.save(page.s, 2) != 0 || mia.officeText(doc) != docx+"one two three" {
			t.Error("the old session still saves")
		}
		mia.post(at+"/return", obj{"content": under(0, 50), "revision": a.num("revision")}).good()
	})
	t.Run("a save failed", func(t *testing.T) {
		w, o := newOfficeWorld(t)
		w.owner()
		mia := w.person(company.Member, "mia")
		doc := mia.document("document")
		at := documents + doc + "/collab"
		mia.convert(doc, "docx", docx+"one").good()
		w.h.Room = func(int64) bool { return false }
		page := mia.office(o, doc)
		page.write(" two")
		page.leave()
		if !page.s.kept {
			t.Fatal("the save worked")
		}
		w.h.Room = nil
		if a := mia.post(at+"/close", obj{}).good(); a.at("complete") != false {
			t.Errorf("got %s", a.Raw)
		}
		// Opening it again brings the text back, and then it can be stored.
		page = mia.office(o, doc)
		if page.s.text != docx+"one two" {
			t.Errorf("got %q", page.s.text)
		}
		if a := mia.post(at+"/close", obj{}).good(); a.at("complete") != true || mia.officeText(doc) != docx+"one two" {
			t.Errorf("got %s", a.Raw)
		}
	})
	t.Run("the editor is gone", func(t *testing.T) {
		w, o := newOfficeWorld(t)
		w.owner()
		mia := w.person(company.Member, "mia")
		doc, unopened := mia.document("document"), mia.document("document")
		mia.convert(doc, "docx", docx+"one").good()
		mia.convert(unopened, "docx", docx+"one").good()
		mia.office(o, doc).write(" two")

		// The same accounts and documents, on a server without the editor.
		h, r := w.process(testConfig())
		_ = h
		mia.r = r
		if mia.get("/api/auth/me").good().at("company", "office_editor") != false {
			t.Error("the browser is told that there is an editor")
		}
		mia.post(documents+doc+"/collab/session", obj{}).is(503, "COLLAB_DISABLED")
		mia.post(documents+mia.document("document")+"/collab/convert?format=docx&revision=1", docx).is(503, "COLLAB_DISABLED")
		for _, path := range []string{"/internal/onlyoffice/download", "/internal/onlyoffice/callback"} {
			inside := w.browser()
			inside.r, inside.ip = r, "172.18.0.5"
			inside.get(path).is(404, "NOT_FOUND")
			inside.post(path, obj{}).is(404, "NOT_FOUND")
		}
		if mia.officeText(unopened) != docx+"one" {
			t.Error("the document cannot be read any more")
		}
		mia.post(documents+unopened+"/collab/return", obj{"content": under(0, 50), "revision": 0}).good()
		mia.post(documents+doc+"/collab/return", obj{"content": under(0, 50), "revision": 0}).is(409, "OFFICE_NOT_SAVED")
		mia.post(documents+doc+"/collab/return", obj{"content": under(0, 50), "revision": 0, "lose_open_edits": true}).good()
	})
}
