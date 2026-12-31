package main

import (
	"bytes"
	"context"
	"encoding/base64"
	"encoding/json"
	"fmt"
	"io"
	"log"
	"net"
	"net/http"
	"net/http/cookiejar"
	"net/http/httptest"
	"net/url"
	"os"
	"os/exec"
	"path/filepath"
	"regexp"
	"strings"
	"sync"
	"testing"
	"time"

	"github.com/jackc/pgx/v5/pgxpool"

	"avikeep/internal/auth"
	"avikeep/internal/codes"
	"avikeep/internal/config"
	"avikeep/internal/db"
	"avikeep/internal/dbtest"
)

// These tests start the whole server the way main does, on an empty database
// and an empty disk, and speak HTTP with it. The settings come from the
// environment, so none of them runs beside another.

// machine is a computer that runs a server.
type machine struct {
	*testing.T
	dir      string
	database string
	settings map[string]string
}

func newMachine(t *testing.T) *machine {
	t.Helper()
	m := &machine{T: t, dir: t.TempDir(), database: dbtest.Empty(t)}
	at, err := url.Parse(m.database)
	m.ok(err)
	password, _ := at.User.Password()
	m.settings = map[string]string{
		"APP_ENV": "development", "APP_PORT": "0", "APP_URL": "http://localhost:5173", "FRONTEND_ORIGIN": "http://localhost:5173",
		"DB_HOST": at.Hostname(), "DB_PORT": at.Port(), "DB_USER": at.User.Username(), "DB_PASSWORD": password,
		"DB_NAME": strings.TrimPrefix(at.Path, "/"), "DB_SSLMODE": "disable",
		"LOCAL_STORAGE_PATH": filepath.Join(m.dir, "files"), "BACKUP_PATH": filepath.Join(m.dir, "backups"), "KEYS_DIR": filepath.Join(m.dir, "keys"),
	}
	return m
}

func (m *machine) ok(err error) {
	m.Helper()
	if err != nil {
		m.Fatal(err)
	}
}

// here makes the settings of this machine the ones in the environment.
func (m *machine) here() {
	m.Helper()
	for name, v := range m.settings {
		m.Setenv(name, v)
	}
}

// written is what the log says. Tests and servers write to it side by side.
type written struct {
	mu sync.Mutex
	b  bytes.Buffer
}

func (w *written) Write(p []byte) (int, error) {
	w.mu.Lock()
	defer w.mu.Unlock()
	return w.b.Write(p)
}

func (w *written) String() string {
	w.mu.Lock()
	defer w.mu.Unlock()
	return w.b.String()
}

func listen(t *testing.T) *written {
	w := &written{}
	log.SetOutput(w)
	t.Cleanup(func() { log.SetOutput(os.Stderr) })
	return w
}

// running is a server that was started.
type running struct {
	*machine
	log     *written
	site    string
	cancel  context.CancelFunc
	ended   chan error
	stopped bool
}

// boot starts the server and waits until it listens, or returns why it did not.
func (m *machine) boot(change ...func(*config.Config)) (*running, error) {
	m.Helper()
	m.here()
	r := &running{machine: m, log: listen(m.T), ended: make(chan error, 1)}
	cfg, err := config.Load()
	m.ok(err)
	for _, f := range change {
		f(cfg)
	}
	ctx, cancel := context.WithCancel(context.Background())
	r.cancel = cancel
	ready := make(chan net.Addr, 1)
	go func() { r.ended <- serve(ctx, cfg, func(a net.Addr) { ready <- a }) }()
	select {
	case a := <-ready:
		r.site = fmt.Sprintf("http://localhost:%d", a.(*net.TCPAddr).Port)
	case err := <-r.ended:
		cancel()
		return r, err
	case <-time.After(30 * time.Second):
		cancel()
		m.Fatalf("the server did not start:\n%s", r.log)
	}
	m.Cleanup(func() {
		if !r.stopped {
			r.stop()
		}
	})
	return r, nil
}

func (m *machine) start(change ...func(*config.Config)) *running {
	m.Helper()
	r, err := m.boot(change...)
	if err != nil {
		m.Fatalf("the server did not start: %v\n%s", err, r.log)
	}
	return r
}

// stop ends the server like Docker does, and returns how long that took.
func (r *running) stop() time.Duration {
	r.Helper()
	r.stopped = true
	began := time.Now()
	r.cancel()
	select {
	case err := <-r.ended:
		if err != nil {
			r.Errorf("stopping: %v", err)
		}
	case <-time.After(30 * time.Second):
		r.Fatalf("the server does not stop:\n%s", r.log)
	}
	return time.Since(began)
}

var setupCode = regexp.MustCompile(`Setup code: ([0-9A-Z]{5}(?:-[0-9A-Z]{5}){3})`) // as e2e/test-stack.mjs reads it

func (r *running) code() string {
	r.Helper()
	found := setupCode.FindStringSubmatch(r.log.String())
	if found == nil {
		r.Fatalf("no setup code in the log:\n%s", r.log)
	}
	return found[1]
}

// visitor is a browser.
type visitor struct {
	*running
	http.Client
}

func (r *running) visitor() *visitor {
	jar, err := cookiejar.New(nil)
	r.ok(err)
	return &visitor{running: r, Client: http.Client{Jar: jar, Timeout: 20 * time.Second}}
}

func (v *visitor) ask(method, path string, body any, want int) map[string]any {
	v.Helper()
	raw, err := json.Marshal(body)
	v.ok(err)
	req, err := http.NewRequest(method, v.site+path, bytes.NewReader(raw))
	v.ok(err)
	req.Header.Set("Sec-Fetch-Site", "same-origin")
	for _, c := range v.Jar.Cookies(req.URL) {
		if strings.HasSuffix(c.Name, "avikeep_csrf") {
			req.Header.Set("X-CSRF-Token", c.Value)
		}
	}
	res, err := v.Do(req)
	v.ok(err)
	defer res.Body.Close()
	raw, err = io.ReadAll(res.Body)
	v.ok(err)
	if res.StatusCode != want {
		v.Fatalf("%s %s: %d %s, want %d", method, path, res.StatusCode, raw, want)
	}
	out := map[string]any{}
	_ = json.Unmarshal(raw, &out)
	return out
}

const ownersPassword = "correct horse battery"

// setUp makes the first account on the setup page.
func (r *running) setUp() {
	r.Helper()
	salt := dbtest.Hex(32)
	key, err := auth.SignInKey(ownersPassword, salt, auth.Rounds)
	r.ok(err)
	r.visitor().ask("POST", "/api/setup/owner", map[string]any{
		"code": r.code(), "company_name": "Example Ltd", "full_name": "Olive Owner", "email": "olive@example.com",
		"password":    map[string]any{"sign_in_key": key, "salt": salt, "iterations": auth.Rounds},
		"wrapped_key": "k2." + base64.StdEncoding.EncodeToString(make([]byte, 60)), "key_check": dbtest.Hex(32),
	}, 201)
}

// signIn is what the sign-in page does.
func (v *visitor) signIn(address, password string, want int) map[string]any {
	v.Helper()
	p := v.ask("POST", "/api/auth/prelogin", map[string]any{"email": address}, 200)
	key, err := auth.SignInKey(password, p["salt"].(string), int(p["iterations"].(float64)))
	v.ok(err)
	return v.ask("POST", "/api/auth/login", map[string]any{"email": address, "sign_in_key": key}, want)
}

func TestServer(t *testing.T) {
	m := newMachine(t)
	r := m.start()
	v := r.visitor()
	v.ask("GET", "/api/health", nil, 200)
	if s := v.ask("GET", "/api/system/status", nil, 200); s["setup_required"] != true || s["passkeys"] != true {
		t.Errorf("a new server: %v", s)
	}
	for _, line := range []string{"[migrate] the database was brought to 002_last_active", "[keys] made a server key", "[server] AVIkeep " + version + " is ready", "Open http://localhost:5173/setup"} {
		if !strings.Contains(r.log.String(), line) {
			t.Errorf("the log does not say %q:\n%s", line, r.log)
		}
	}
	first := r.code()
	v.ask("POST", "/api/setup/owner", map[string]any{"code": codes.New(4, 5)}, 403)
	if took := r.stop(); took > 5*time.Second {
		t.Errorf("stopping took %s", took)
	}
	if !strings.HasSuffix(r.log.String(), "[server] stopped\n") {
		t.Errorf("the end of the log:\n%s", r.log)
	}

	// Every start makes another code, until there is somebody.
	r = m.start()
	if r.code() == first {
		t.Error("the setup code is the same after a restart")
	}
	r.setUp()
	v = r.visitor()
	v.signIn("olive@example.com", "another password", 401)
	if me := v.signIn("olive@example.com", ownersPassword, 200); me["step"] != "recovery_key" {
		t.Errorf("signed in: %v", me)
	}
	if s := v.ask("GET", "/api/system/status", nil, 200); s["setup_required"] != false || s["company"] != "Example Ltd" {
		t.Errorf("a server that is set up: %v", s)
	}
	r.stop()

	r = m.start()
	if s := r.log.String(); !strings.Contains(s, "[setup] this server is set up (it has accounts); the setup page is closed\n") || strings.Contains(s, "Setup code: ") ||
		strings.Contains(s, "made a server key") || !strings.Contains(s, "[migrate] the database is up to date") {
		t.Errorf("the third start:\n%s", s)
	}
	v.running = r // the same browser, still signed in
	if me := v.ask("GET", "/api/auth/me", nil, 200); me["user"].(map[string]any)["email"] != "olive@example.com" {
		t.Errorf("after the restart: %v", me)
	}
	r.stop()
}

func (m *machine) refuses(why string) {
	m.Helper()
	r, err := m.boot()
	if err == nil || !strings.Contains(err.Error(), why) {
		m.Errorf("starting: %v, want something about %q\n%s", err, why, r.log)
	}
}

// What must not run does not run, and says why.
func TestServerRefuses(t *testing.T) {
	m := newMachine(t)
	r := m.start()
	r.setUp()
	r.stop()

	key := filepath.Join(m.dir, "keys", "server.keys")
	m.ok(os.Rename(key, key+".away"))
	m.refuses("SERVER_KEYS does not fit this server's data") // a new key was made: the old one is missing
	m.ok(os.Rename(key+".away", key))

	d, err := pgxpool.New(context.Background(), m.database)
	m.ok(err)
	defer d.Close()
	set := func(sql string, args ...any) {
		t.Helper()
		_, err := d.Exec(context.Background(), sql, args...)
		m.ok(err)
	}
	set(`INSERT INTO settings (key, value) VALUES ($1, '20261224T020003Z-7KQ2')`, db.RestoreMark)
	m.refuses("the backup 20261224T020003Z-7KQ2 has not been restored completely")
	set(`DELETE FROM settings WHERE key = $1`, db.RestoreMark)

	set(`INSERT INTO schema_migrations (version, checksum) VALUES ('999_later', 'x')`)
	m.refuses("newer version (999_later)")
	set(`DELETE FROM schema_migrations WHERE version = '999_later'`)

	files := filepath.Join(m.dir, "files")
	m.ok(os.Rename(files, files+".away"))
	m.ok(os.WriteFile(files, nil, 0o600))
	m.refuses("the place for files")
	m.ok(os.Remove(files))
	m.ok(os.Rename(files+".away", files))

	busy, err := net.Listen("tcp", ":0")
	m.ok(err)
	defer busy.Close()
	m.settings["APP_PORT"] = fmt.Sprint(busy.Addr().(*net.TCPAddr).Port)
	m.refuses("address already in use")
	m.settings["APP_PORT"] = "0"
	m.start().stop()
}

// Connections that stay open, and requests that never end, do not keep the
// server from stopping.
func TestServerStops(t *testing.T) {
	defer func(before time.Duration) { patience = before }(patience)
	patience = time.Second
	m := newMachine(t)
	r := m.start()
	idle, err := net.Dial("tcp", strings.TrimPrefix(r.site, "http://"))
	m.ok(err)
	defer idle.Close()
	slow, err := net.Dial("tcp", strings.TrimPrefix(r.site, "http://"))
	m.ok(err)
	defer slow.Close()
	fmt.Fprintf(slow, "POST /api/auth/prelogin HTTP/1.1\r\nHost: localhost\r\nSec-Fetch-Site: same-origin\r\nContent-Type: application/json\r\nContent-Length: 1000\r\n\r\n{")
	time.Sleep(100 * time.Millisecond) // the request has to arrive
	if took := r.stop(); took < patience || took > 5*time.Second {
		t.Errorf("stopping took %s", took)
	}
	if !strings.Contains(r.log.String(), "were cut off") {
		t.Errorf("the log:\n%s", r.log)
	}
}

// parts are those of a server that is set up, without its background work.
func (m *machine) parts() (*base, *places) {
	m.Helper()
	m.here()
	listen(m.T)
	cfg, err := config.Load()
	m.ok(err)
	b, err := open(m.Context(), cfg, db.AppName, true)
	m.ok(err)
	m.Cleanup(b.db.Close)
	m.ok(b.prepare(m.Context()))
	return b, newPlaces("")
}

func needPrograms(t *testing.T) {
	t.Helper()
	if _, err := exec.LookPath("pg_dump"); err != nil {
		if os.Getenv("CI") != "" {
			t.Fatal(err)
		}
		t.Skip(err)
	}
}

func TestJobs(t *testing.T) {
	needPrograms(t)
	m := newMachine(t)
	b, where := m.parts()
	gate, err := b.setUp(t.Context())
	m.ok(err)
	h, err := b.handler(gate, where)
	m.ok(err)
	who := dbtest.Owner(t, b.db)
	_, err = h.Routes() // sets up what some of the jobs need
	m.ok(err)

	jobs := b.jobs(h, where)
	names := map[string]bool{}
	for _, j := range jobs {
		if names[j.name] || j.name == "" || j.every <= 0 || j.most <= 0 {
			t.Errorf("%+v", j)
		}
		names[j.name] = true
		if err := j.once(t.Context()); err != nil {
			t.Errorf("%s: %v", j.name, err)
		}
	}
	// One of them starts the first backup as soon as there is somebody.
	var made []db.ServerBackup
	for range 200 {
		if made, err = b.db.ListServerBackups(t.Context(), 5); err != nil || len(made) == 1 && made[0].State != "running" {
			break
		}
		time.Sleep(50 * time.Millisecond)
	}
	if err != nil || len(made) != 1 || made[0].State != "done" {
		t.Errorf("the first backup: %+v, %v", made, err)
	}
	h.Backups.Close()
	if where.of("10.0.0.7") != "Local" {
		t.Error("the setting for places was not read")
	}
	s, err := b.db.GetSettings(t.Context())
	m.ok(err)
	s.Geolocation = false
	m.ok(b.db.UpdateSettings(t.Context(), who, *s))
	m.ok(jobs[0].once(t.Context()))
	if where.of("10.0.0.7") != "" {
		t.Error("the setting for places was not read again")
	}
}

func TestJobIsRepeated(t *testing.T) {
	said := listen(t)
	ctx, cancel := context.WithCancel(t.Context())
	turns := 0
	job{name: "breaking", every: time.Millisecond, most: 20 * time.Millisecond, do: func(ctx context.Context) error {
		switch turns++; turns {
		case 1:
			panic("broken")
		case 2:
			<-ctx.Done() // takes too long
			return ctx.Err()
		case 3:
			return io.ErrUnexpectedEOF
		case 5:
			cancel()
			return ctx.Err()
		}
		return nil
	}}.repeat(ctx)
	if turns != 5 {
		t.Errorf("%d turns", turns)
	}
	for _, line := range []string{"[jobs] breaking: it panicked: broken\n", "[jobs] breaking: context deadline exceeded\n", "[jobs] breaking: unexpected EOF\n"} {
		if !strings.Contains(said.String(), line) {
			t.Errorf("the log does not say %q:\n%s", line, said)
		}
	}
	if strings.Contains(said.String(), "canceled") {
		t.Errorf("a stop is no failure:\n%s", said)
	}
}

func TestDisks(t *testing.T) {
	m := newMachine(t)
	b, _ := m.parts()
	names := []string{}
	for _, p := range b.disks(nil).Places {
		names = append(names, p.Name)
		if room, ok := p.Space(); !ok || room.Total == 0 || room.Free == 0 || room.Free > room.Total {
			t.Errorf("%s: %+v, %v", p.Name, room, ok)
		}
	}
	if fmt.Sprint(names) != "[files server backups]" {
		t.Errorf("the places: %v", names)
	}
	b.cfg.Backup = config.Storage{Provider: "s3"}
	if n := len(b.disks(nil).Places); n != 2 {
		t.Errorf("with backups in a bucket, %d disks are watched", n)
	}
}

func TestStatusChecks(t *testing.T) {
	m := newMachine(t)
	b, _ := m.parts()
	answer := "true"
	office := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if r.URL.Path != "/healthcheck" {
			http.NotFound(w, r)
			return
		}
		fmt.Fprint(w, answer)
	}))
	defer office.Close()
	b.cfg.OnlyOffice = config.OnlyOffice{JWTSecret: "secret", InternalURL: office.URL + "/", CallbackBase: "http://backend"}
	checks := statusChecks(b.cfg, b.db, b.objects)
	probe := func(want ...string) {
		t.Helper()
		bad := []string{}
		for _, c := range checks {
			if err := c.Probe(t.Context()); err != nil {
				bad = append(bad, c.ID)
			}
		}
		if len(checks) != 3 || fmt.Sprint(bad) != fmt.Sprint(want) {
			t.Errorf("not answering: %v, want %v", bad, want)
		}
	}
	probe()
	answer = "false"
	probe("office")
	m.ok(os.RemoveAll(filepath.Join(m.dir, "files")))
	office.Close()
	probe("storage", "office")
	b.db.Close()
	probe("database", "storage", "office")
	b.cfg.OnlyOffice = config.OnlyOffice{}
	if n := len(statusChecks(b.cfg, b.db, b.objects)); n != 2 {
		t.Errorf("without an editor there are %d checks", n)
	}
}
