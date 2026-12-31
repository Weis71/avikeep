package api_test

import (
	"bytes"
	"context"
	"crypto/rand"
	"crypto/sha256"
	"encoding/base64"
	"encoding/hex"
	"encoding/json"
	"errors"
	"flag"
	"fmt"
	"io"
	"log"
	"net/http"
	"net/http/cookiejar"
	"net/http/httptest"
	"os"
	"strings"
	"sync"
	"testing"
	"time"

	"github.com/gin-gonic/gin"
	"github.com/google/uuid"
	"github.com/pquerna/otp/totp"

	"avikeep/internal/ai/gateway"
	"avikeep/internal/api"
	"avikeep/internal/auth"
	"avikeep/internal/backup"
	"avikeep/internal/blob"
	"avikeep/internal/company"
	"avikeep/internal/config"
	"avikeep/internal/db"
	"avikeep/internal/dbtest"
	"avikeep/internal/email"
	"avikeep/internal/monitor"
	"avikeep/internal/passkeys"
	"avikeep/internal/security"
	"avikeep/internal/servicestatus"
	"avikeep/internal/setup"
	"avikeep/internal/storage"
)

// These tests talk to the real routes over a real database, the way a browser
// does: cookies, CSRF token, client address and all. Every test has a server
// of its own.

const site = "https://avikeep.test"

const recheck = 40 * time.Millisecond // how often a running transfer is checked here

func TestMain(m *testing.M) {
	flag.Parse()
	gin.SetMode(gin.TestMode)
	api.RecheckEvery(recheck)
	api.OfficePace(3*time.Second, 300*time.Millisecond, 6*time.Second, 20*time.Millisecond)
	if !testing.Verbose() {
		log.SetOutput(io.Discard)
	}
	os.Exit(m.Run())
}

type world struct {
	*testing.T
	ctx     context.Context
	d       *db.DB
	blobs   *blob.Store
	backups string // the folder for backups
	h       *api.Handler
	r       http.Handler
	code    string // for setting the server up
	mail    *mailbox

	mu   sync.Mutex
	next int // the last client address given out
}

// mailbox keeps what the server sent.
type mailbox struct {
	mu  sync.Mutex
	all []email.Message
}

func (m *mailbox) add(x email.Message) {
	m.mu.Lock()
	m.all = append(m.all, x)
	m.mu.Unlock()
}

// wait returns the first message to this address whose subject has this text.
func (m *mailbox) find(to, subject string) *email.Message {
	m.mu.Lock()
	defer m.mu.Unlock()
	for i := len(m.all) - 1; i >= 0; i-- {
		if m.all[i].To == to && strings.Contains(m.all[i].Subject, subject) {
			return &m.all[i]
		}
	}
	return nil
}

// got waits for a message: notices are sent in the background.
func (w *world) got(to, subject string) email.Message {
	w.Helper()
	for range 100 {
		if m := w.mail.find(to, subject); m != nil {
			return *m
		}
		time.Sleep(20 * time.Millisecond)
	}
	w.Fatalf("no mail %q to %s", subject, to)
	return email.Message{}
}

func testConfig(change ...func(*config.Config)) *config.Config {
	cfg := &config.Config{
		Env: "production", AppURL: site, FrontendOrigin: site, CookieSecure: true,
		MaxUploadSize: 1 << 30, RateLimitRPS: 1000, RateLimitBurst: 1000,
		WebAuthnRPID: "avikeep.test", WebAuthnRPDisplayName: "AVIkeep", WebAuthnRPOrigins: []string{site},
	}
	for _, f := range change {
		f(cfg)
	}
	return cfg
}

// newWorld starts a server without accounts.
// newWorld is a server without the limits on requests: tests ask more often than
// people do. limited brings them back.
func newWorld(t *testing.T, change ...func(*config.Config)) *world {
	t.Parallel()
	w := &world{T: t, ctx: context.Background(), d: dbtest.New(t), mail: &mailbox{}, backups: t.TempDir()}
	w.exec(`CREATE FUNCTION forget() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN
		DELETE FROM rate_limit_buckets WHERE namespace = NEW.namespace AND key = NEW.key; RETURN NULL; END $$`)
	w.exec(`CREATE TRIGGER unlimited AFTER INSERT OR UPDATE ON rate_limit_buckets FOR EACH ROW
		WHEN (NEW.namespace NOT IN ('email_change.address', 'email_change.account', 'passkey.challenge', 'link.password')) -- no limits on requests
		EXECUTE FUNCTION forget()`)
	w.blobs = dbtest.Blobs(t, w.d)
	w.h, w.r = w.process(testConfig(change...))
	return w
}

// process starts another server process on the same database.
func (w *world) process(cfg *config.Config) (*api.Handler, http.Handler) {
	w.Helper()
	keys, err := passkeys.New(cfg)
	if !errors.Is(err, passkeys.ErrNeedsHostName) {
		w.ok(err)
	}
	if w.code == "" {
		w.code = setup.NewCode()
	}
	gate := &setup.Gate{}
	gate.Open(w.code)
	h := &api.Handler{
		Config: cfg, DB: w.d, Blobs: w.blobs, Mail: email.To(w.mail.add), Guard: security.NewLoginGuard(w.d),
		Where: func(string) string { return "Test City" }, PlacesFile: true, Passkeys: keys, Setup: gate,
		Status: servicestatus.New([]servicestatus.Check{{ID: "database", Timeout: time.Second, Probe: w.d.Pool.Ping}}, w.d, time.Hour, time.Second),
		Load:   monitor.NewSampler(w.TempDir()), Requests: monitor.NewRequestTracker(), Models: gateway.NewHolder(),
	}
	h.Backups = backup.New(backup.Options{DB: w.d, Blobs: w.blobs, Database: w.d.Pool.Config().ConnString(), Raise: h.Raise,
		Place: func() (storage.Store, error) { return storage.OpenDisk(w.backups) }})
	w.Cleanup(h.Backups.Close)
	r, err := h.Routes()
	w.ok(err)
	return h, r
}

func (w *world) limited() {
	w.Helper()
	w.exec(`DROP TRIGGER unlimited ON rate_limit_buckets`)
}

func (w *world) ok(err error) {
	w.Helper()
	if err != nil {
		w.Fatal(err)
	}
}

func (w *world) exec(sql string, args ...any) {
	w.Helper()
	if _, err := w.d.Pool.Exec(w.ctx, sql, args...); err != nil {
		w.Fatalf("%s: %v", sql, err)
	}
}

// one reads a single value from the database.
func one[T any](w *world, sql string, args ...any) (v T) {
	w.Helper()
	if err := w.d.Pool.QueryRow(w.ctx, sql, args...).Scan(&v); err != nil {
		w.Fatalf("%s: %v", sql, err)
	}
	return v
}

// audited counts entries of the audit log.
func (w *world) audited(action string, where ...string) int {
	w.Helper()
	sql := `SELECT count(*) FROM audit_log WHERE action = $1`
	for _, cond := range where {
		sql += " AND " + cond
	}
	return one[int](w, sql, action)
}

func (w *world) policy(change func(*company.Policy)) {
	w.Helper()
	rules, err := w.d.GetCompany(w.ctx)
	w.ok(err)
	change(&rules.Policy)
	w.ok(rules.Policy.Normalize())
	owner := one[uuid.UUID](w, `SELECT id FROM users WHERE role = 'owner' ORDER BY created_at LIMIT 1`)
	_, err = w.d.UpdatePolicy(w.ctx, db.Actor{ID: owner, Role: string(company.Owner)}, rules.Policy)
	w.ok(err)
}

// ── A browser ───────────────────────────────────────────────────────────────

type browser struct {
	*world
	r      http.Handler
	jar    http.CookieJar
	ip     string
	agent  string
	header http.Header // sent with every request
}

// browser opens a new one, at an address of its own.
func (w *world) browser() *browser {
	jar, _ := cookiejar.New(nil)
	w.mu.Lock()
	w.next++
	ip := fmt.Sprintf("198.51.%d.%d", w.next/250, 1+w.next%250)
	w.mu.Unlock()
	return &browser{world: w, r: w.r, jar: jar, ip: ip, agent: "Browser of " + ip, header: http.Header{}}
}

type answer struct {
	*world
	what   string
	Status int
	Header http.Header
	Raw    []byte
	JSON   map[string]any
	// Cut: the server closed the connection before the answer was complete.
	Cut bool
}

func (b *browser) request(method, path string, body any) *http.Request {
	b.Helper()
	var rd io.Reader
	switch v := body.(type) {
	case nil:
	case []byte:
		rd = bytes.NewReader(v)
	case string:
		rd = strings.NewReader(v)
	default:
		raw, err := json.Marshal(body)
		b.ok(err)
		rd = bytes.NewReader(raw)
	}
	req := httptest.NewRequest(method, site+path, rd)
	req.RemoteAddr = b.ip + ":40000"
	req.Header.Set("User-Agent", b.agent)
	req.Header.Set("Sec-Fetch-Site", "same-origin")
	for _, c := range b.jar.Cookies(req.URL) {
		req.AddCookie(c)
		if c.Name == "avikeep_csrf" {
			req.Header.Set("X-CSRF-Token", c.Value)
		}
	}
	for name, v := range b.header {
		req.Header[name] = v
	}
	return req
}

func (b *browser) do(method, path string, body any) *answer {
	b.Helper()
	return b.send(b.request(method, path, body))
}

func (b *browser) send(req *http.Request) *answer {
	b.Helper()
	return b.sendTo(req, nil)
}

// halfway calls then as soon as this much of the answer is out, and waits for
// the server to notice what then did.
type halfway struct {
	*httptest.ResponseRecorder
	after int
	then  func()
}

func (h *halfway) Write(p []byte) (int, error) {
	n, err := h.ResponseRecorder.Write(p)
	if h.then != nil && h.Body.Len() >= h.after {
		then := h.then
		h.then = nil
		then()
		time.Sleep(3 * recheck)
	}
	return n, err
}

func (b *browser) sendTo(req *http.Request, half *halfway) (a *answer) {
	b.Helper()
	if half == nil {
		half = &halfway{}
	}
	half.ResponseRecorder = httptest.NewRecorder()
	rec := half.ResponseRecorder
	a = &answer{world: b.world, what: req.Method + " " + req.URL.Path}
	func() {
		defer func() {
			if r := recover(); r == http.ErrAbortHandler {
				a.Cut = true
			} else if r != nil {
				panic(r)
			}
		}()
		b.r.ServeHTTP(half, req)
	}()
	b.jar.SetCookies(req.URL, rec.Result().Cookies())
	a.Status, a.Header, a.Raw = rec.Code, rec.Header(), rec.Body.Bytes()
	_ = json.Unmarshal(a.Raw, &a.JSON)
	return a
}

func (b *browser) get(path string) *answer             { b.Helper(); return b.do("GET", path, nil) }
func (b *browser) post(path string, body any) *answer  { b.Helper(); return b.do("POST", path, body) }
func (b *browser) put(path string, body any) *answer   { b.Helper(); return b.do("PUT", path, body) }
func (b *browser) patch(path string, body any) *answer { b.Helper(); return b.do("PATCH", path, body) }
func (b *browser) delete(path string) *answer          { b.Helper(); return b.do("DELETE", path, nil) }

// good ends the test unless the request worked.
func (a *answer) good() *answer {
	a.Helper()
	if a.Status < 200 || a.Status > 299 {
		a.Fatalf("%s: %d %s", a.what, a.Status, a.Raw)
	}
	return a
}

// is ends the test unless the request was refused like this.
func (a *answer) is(status int, code string) *answer {
	a.Helper()
	if a.Status != status || a.JSON["code"] != code {
		a.Fatalf("%s: %d %s, want %d %s", a.what, a.Status, a.Raw, status, code)
	}
	return a
}

// at follows field names into the answer; a number picks from a list.
func (a *answer) at(path ...any) any {
	a.Helper()
	var v any = a.JSON
	for _, p := range path {
		switch p := p.(type) {
		case string:
			m, _ := v.(map[string]any)
			v = m[p]
		case int:
			l, _ := v.([]any)
			if p >= len(l) {
				a.Fatalf("%s: no %v in %s", a.what, path, a.Raw)
			}
			v = l[p]
		}
	}
	return v
}

func (a *answer) str(path ...any) string { a.Helper(); s, _ := a.at(path...).(string); return s }
func (a *answer) num(path ...any) int    { a.Helper(); f, _ := a.at(path...).(float64); return int(f) }
func (a *answer) len(path ...any) int    { a.Helper(); l, _ := a.at(path...).([]any); return len(l) }

type obj = map[string]any

// ── People ──────────────────────────────────────────────────────────────────

// person is somebody with a browser, who knows what only they know.
type person struct {
	*browser
	id       uuid.UUID
	email    string
	password string
	totp     string // the authenticator's secret, or ""
	keyCheck string
	proof    string // derived from their recovery key, or ""
	codes    []string
}

// derive stands for what the browser does with a password (PBKDF2 and HKDF):
// the server only sees that the same password gives the same key.
func derive(password, salt string) string {
	sum := sha256.Sum256([]byte(password + "|" + salt))
	return hex.EncodeToString(sum[:])
}

func sealed(prefix string) string {
	b := make([]byte, 60)
	_, _ = rand.Read(b)
	return prefix + base64.StdEncoding.EncodeToString(b)
}

func passwordOf(password string) obj {
	salt := dbtest.Hex(32)
	return obj{"sign_in_key": derive(password, salt), "salt": salt, "iterations": 600000}
}

// stored is what the server keeps of a password.
func (w *world) stored(password string) db.Password {
	w.Helper()
	salt := dbtest.Hex(32)
	hash, err := auth.HashKey(w.ctx, derive(password, salt))
	w.ok(err)
	return db.Password{Hash: hash, Salt: salt, Iterations: 600000}
}

func verifierOf(proof string) string {
	raw, _ := hex.DecodeString(proof)
	sum := sha256.Sum256(raw)
	return hex.EncodeToString(sum[:])
}

// totpCode is the authenticator's current code. The server takes each code
// once; the test does not wait half a minute for the next one.
func (p *person) totpCode() string {
	p.Helper()
	p.exec(`UPDATE users SET totp_last_step = 0 WHERE id = $1`, p.id)
	return p.sameCode(0)
}

func (w *world) codeOf(secret string, steps int) string {
	w.Helper()
	code, err := totp.GenerateCode(secret, time.Now().Add(time.Duration(steps)*30*time.Second))
	w.ok(err)
	return code
}

func (p *person) sameCode(steps int) string { p.Helper(); return p.codeOf(p.totp, steps) }

// key is the sign-in key for the password, as prelogin says to make it.
func (b *browser) key(address, password string) string {
	b.Helper()
	a := b.post("/api/auth/prelogin", obj{"email": address}).good()
	return derive(password, a.str("salt"))
}

// signIn signs the person in with their browser.
func (p *person) signIn() *answer {
	p.Helper()
	req := obj{"email": p.email, "sign_in_key": p.key(p.email, p.password)}
	if p.totp != "" {
		req["code"] = p.totpCode()
	}
	return p.post("/api/auth/login", req)
}

// elsewhere is the same person at another computer.
func (p *person) elsewhere() *person {
	c := *p
	c.browser = p.world.browser()
	return &c
}

// owner sets the server up like the person who installed it.
func (w *world) owner() *person {
	w.Helper()
	p := &person{browser: w.browser(), email: "olive@example.com", password: "correct horse battery", keyCheck: dbtest.Hex(32)}
	p.post("/api/setup/owner", obj{"code": w.code, "company_name": "Example Ltd", "full_name": "Olive Owner", "email": p.email,
		"password": passwordOf(p.password), "wrapped_key": sealed("k2."), "key_check": p.keyCheck}).good()
	p.id = uuid.MustParse(p.signIn().good().str("user", "id"))
	p.saveRecoveryKey()
	p.addTwoFactor()
	return p
}

// withFirstPassword makes an account the way an administrator does. The person
// has not signed in yet.
func (w *world) withFirstPassword(role company.Role, name string) *person {
	w.Helper()
	p := &person{browser: w.browser(), email: name + "@example.com", password: "first password of " + name, keyCheck: dbtest.Hex(32)}
	owner := one[uuid.UUID](w, `SELECT id FROM users WHERE role = 'owner' ORDER BY created_at LIMIT 1`)
	u, err := w.d.CreatePerson(w.ctx, db.Actor{ID: owner, Role: string(company.Owner)}, db.NewPerson{Email: p.email, FullName: strings.ToUpper(name[:1]) + name[1:] + " Example",
		Role: role, Password: w.stored(p.password), PasswordTTL: time.Hour})
	w.ok(err)
	p.id = u.ID
	return p
}

// person makes an account and goes through everything the app asks a new person
// to do. They are signed in afterwards.
func (w *world) person(role company.Role, name string) *person {
	w.Helper()
	p := w.withFirstPassword(role, name)
	p.signIn().good()
	p.ownPassword("own password of "+name, false).good()
	p.saveRecoveryKey()
	if role.Elevated() {
		p.addTwoFactor()
	}
	return p
}

// ownPassword replaces the first password.
func (p *person) ownPassword(password string, startOver bool) *answer {
	p.Helper()
	salt := p.post("/api/auth/prelogin", obj{"email": p.email}).good().str("salt")
	a := p.post("/api/auth/first-password", obj{"password": passwordOf(password), "same_key": derive(password, salt),
		"wrapped_key": sealed("k2."), "key_check": p.keyCheck, "start_over": startOver})
	if a.Status < 300 {
		p.password = password
	}
	return a
}

func (p *person) saveRecoveryKey() {
	p.Helper()
	proof := dbtest.Hex(32)
	p.post("/api/auth/recovery-key", obj{"recovery_verifier": verifierOf(proof), "recovery_wrapped_key": sealed("r1."), "key_check": p.keyCheck}).good()
	p.proof = proof
}

func (p *person) addTwoFactor() {
	p.Helper()
	secret := p.post("/api/auth/two-factor/setup", nil).good().str("secret")
	a := p.post("/api/auth/two-factor/enable", obj{"code": p.codeOf(secret, 0)}).good()
	p.totp, p.codes = secret, nil
	for i := range a.len("backup_codes") {
		p.codes = append(p.codes, a.str("backup_codes", i))
	}
}

// reauth shows again that it is them.
func (p *person) reauth() *answer {
	p.Helper()
	req := obj{"sign_in_key": p.key(p.email, p.password)}
	if p.totp != "" {
		req["code"] = p.totpCode()
	}
	return p.post("/api/auth/reauth", req)
}

// stale makes the session look as if the last proof was long ago.
func (p *person) stale() {
	p.Helper()
	p.exec(`UPDATE sessions SET reauthenticated_at = now() - interval '11 minutes' WHERE user_id = $1`, p.id)
}

func (p *person) sessions() int {
	p.Helper()
	return one[int](p.world, `SELECT count(*) FROM sessions WHERE user_id = $1`, p.id)
}

// notices counts the person's notifications of a kind.
func (p *person) notices(kind string) int {
	p.Helper()
	return one[int](p.world, `SELECT count(*) FROM notifications WHERE user_id = $1 AND kind = $2`, p.id, kind)
}

func (w *world) actor(p *person) db.Actor {
	return db.Actor{ID: p.id, Email: p.email, Role: one[string](w, `SELECT role FROM users WHERE id = $1`, p.id), IP: p.ip, UserAgent: p.agent}
}
