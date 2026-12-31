package middleware

import (
	"context"
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"
	"time"

	"github.com/gin-gonic/gin"

	"avikeep/internal/company"
	"avikeep/internal/db"
	"avikeep/internal/dbtest"
)

func ptr[T any](v T) *T { return &v }

func TestTheGate(t *testing.T) {
	now := time.Now()
	ready := func(role company.Role) db.Signed {
		return db.Signed{Role: role, Status: db.Active, HasRecoveryKey: true, TOTPEnabled: true, LastActivity: now}
	}
	const ip = "203.0.113.9"
	for _, c := range []struct {
		name  string
		role  company.Role
		set   func(*db.Signed)
		code  string // for a route that needs everything
		still Step   // the last step from which routes still work
	}{
		{"nothing missing", company.Member, func(s *db.Signed) {}, "", Ready},
		{"suspended", company.Member, func(s *db.Signed) { s.Status = db.Suspended }, "ACCOUNT_DISABLED", -1},
		{"an owner, suspended", company.Owner, func(s *db.Signed) { s.Status = db.Suspended }, "ACCOUNT_DISABLED", -1},

		{"idle without a rule", company.Member, func(s *db.Signed) { s.LastActivity = now.Add(-13 * 24 * time.Hour) }, "", Ready},
		{"idle past the company's limit", company.Member, func(s *db.Signed) {
			s.LastActivity, s.Company.Policy.SessionIdleMinutes = now.Add(-31*time.Minute), ptr(30)
		}, "SESSION_TIMEOUT", -1},
		{"idle within it", company.Member, func(s *db.Signed) {
			s.LastActivity, s.Company.Policy.SessionIdleMinutes = now.Add(-29*time.Minute), ptr(30)
		}, "", Ready},
		{"an administrator idle for 21 minutes", company.Admin, func(s *db.Signed) { s.LastActivity = now.Add(-21 * time.Minute) }, "SESSION_TIMEOUT", -1},
		{"an auditor idle for 21 minutes", company.Auditor, func(s *db.Signed) { s.LastActivity = now.Add(-21 * time.Minute) }, "SESSION_TIMEOUT", -1},
		{"a longer company limit does not stretch that", company.Owner, func(s *db.Signed) {
			s.LastActivity, s.Company.Policy.SessionIdleMinutes = now.Add(-21*time.Minute), ptr(60)
		}, "SESSION_TIMEOUT", -1},
		{"a shorter one applies", company.Owner, func(s *db.Signed) {
			s.LastActivity, s.Company.Policy.SessionIdleMinutes = now.Add(-6*time.Minute), ptr(5)
		}, "SESSION_TIMEOUT", -1},

		{"maintenance", company.Member, func(s *db.Signed) { s.Company.Maintenance = true }, "MAINTENANCE_MODE", Always},
		{"maintenance, an administrator", company.Admin, func(s *db.Signed) { s.Company.Maintenance = true }, "", Ready},
		{"another network", company.Member, func(s *db.Signed) { s.Company.Policy.IPAllowlist = []string{"198.51.100.0/24"} }, "NETWORK_BLOCKED", Always},
		{"another network, an owner", company.Owner, func(s *db.Signed) { s.Company.Policy.IPAllowlist = []string{"198.51.100.0/24"} }, "NETWORK_BLOCKED", Always},
		{"an allowed network", company.Member, func(s *db.Signed) { s.Company.Policy.IPAllowlist = []string{"203.0.113.0/24"} }, "", Ready},

		{"first password", company.Member, func(s *db.Signed) { s.MustChangePassword, s.HasRecoveryKey, s.TOTPEnabled = true, false, false }, "OWN_PASSWORD_REQUIRED", OwnPassword},
		{"no recovery key", company.Member, func(s *db.Signed) { s.HasRecoveryKey = false }, "RECOVERY_KEY_REQUIRED", RecoveryKey},
		{"no second factor, none asked", company.Member, func(s *db.Signed) { s.TOTPEnabled = false }, "", Ready},
		{"no second factor, the company asks", company.Member, func(s *db.Signed) { s.TOTPEnabled, s.Company.Policy.Require2FA = false, true }, "TWO_FACTOR_REQUIRED", SecondFactor},
		{"no second factor, an administrator", company.Admin, func(s *db.Signed) { s.TOTPEnabled = false }, "TWO_FACTOR_REQUIRED", SecondFactor},
		{"no second factor, an auditor", company.Auditor, func(s *db.Signed) { s.TOTPEnabled = false }, "TWO_FACTOR_REQUIRED", SecondFactor},
		{"signed in with a passkey instead", company.Admin, func(s *db.Signed) { s.TOTPEnabled, s.SecondFactor = false, true }, "", Ready},
	} {
		t.Run(c.name, func(t *testing.T) {
			s := ready(c.role)
			c.set(&s)
			code := ""
			if r := Refuse(&s, ip, now, Ready); r != nil {
				code = r.Code
				if r.Over != (c.still == -1) {
					t.Errorf("over %v", r.Over)
				}
			}
			if code != c.code {
				t.Errorf("a route that needs everything: %q, want %q", code, c.code)
			}
			for from := Always; from <= Ready; from++ {
				if got, want := Refuse(&s, ip, now, from) == nil, from <= c.still; got != want {
					t.Errorf("a route usable from step %d: open %v, want %v", from, got, want)
				}
			}
		})
	}
}

// site is the middleware in front of a few routes, on a real database.
type site struct {
	t *testing.T
	d *db.DB
	a *Access
	r *gin.Engine
}

func newSite(t *testing.T, secure bool) *site {
	s := &site{t: t, d: dbtest.New(t)}
	s.a = NewAccess(s.d, secure, func(string) string { return "Oslo, Norway" })
	s.r = engine()
	ok := func(c *gin.Context) { c.JSON(http.StatusOK, gin.H{"user": UserID(c)}) }
	s.r.GET("/me", s.a.Session(Always), ok)
	s.r.GET("/files", s.a.Session(Ready), ok)
	s.r.POST("/files", s.a.Session(Ready), ok)
	s.r.GET("/people", s.a.Session(Ready), s.a.Need(company.ViewPeople), ok)
	s.r.POST("/risky", s.a.Session(Ready), s.a.Fresh(), ok)
	return s
}

// signIn starts a session of somebody who has done everything the app asks for,
// and returns its cookies.
func (s *site) signIn(u db.Actor) []*http.Cookie {
	s.t.Helper()
	s.exec(`UPDATE users SET recovery_verifier = repeat('a', 64), recovery_wrapped_master_key = 'r1.x', recovery_key_set_at = now() WHERE id = $1`, u.ID)
	token, hash := NewToken()
	if _, err := s.d.StartSession(context.Background(), db.Actor{ID: u.ID, Email: u.Email, IP: "203.0.113.9"}, hash, db.Proven{How: "password", SecondFactor: true}); err != nil {
		s.t.Fatal(err)
	}
	w := httptest.NewRecorder()
	c, _ := gin.CreateTestContext(w)
	c.Request = httptest.NewRequest(http.MethodPost, "/", nil)
	s.a.SignIn(c, token)
	return w.Result().Cookies()
}

type answer struct {
	Status  int
	Code    string
	Cookies []*http.Cookie
}

func (s *site) ask(method, path string, cookies []*http.Cookie, headers ...string) answer {
	s.t.Helper()
	req := httptest.NewRequest(method, path, nil)
	req.RemoteAddr = "203.0.113.9:4000"
	for _, c := range cookies {
		req.AddCookie(c)
	}
	for i := 0; i+1 < len(headers); i += 2 {
		req.Header.Set(headers[i], headers[i+1])
	}
	w := ask(s.r, req)
	var body struct{ Code string }
	_ = json.Unmarshal(w.Body.Bytes(), &body)
	return answer{w.Code, body.Code, w.Result().Cookies()}
}

func (s *site) want(got answer, status int, code string) {
	s.t.Helper()
	if got.Status != status || got.Code != code {
		s.t.Errorf("got %d %q, want %d %q", got.Status, got.Code, status, code)
	}
}

func (s *site) exec(sql string, args ...any) {
	s.t.Helper()
	if _, err := s.d.Pool.Exec(context.Background(), sql, args...); err != nil {
		s.t.Fatal(err)
	}
}

func (s *site) entries(action string) (n int) {
	s.t.Helper()
	if err := s.d.Pool.QueryRow(context.Background(), `SELECT count(*) FROM audit_log WHERE action = $1`, action).Scan(&n); err != nil {
		s.t.Fatal(err)
	}
	return n
}

func TestSessionCookies(t *testing.T) {
	for _, secure := range []bool{true, false} {
		s := newSite(t, secure)
		owner := dbtest.Owner(t, s.d)
		cookies := s.signIn(owner)
		if len(cookies) != 2 {
			t.Fatalf("%d cookies", len(cookies))
		}
		session, csrf := cookies[0], cookies[1]
		name := "avikeep_session"
		if secure {
			name = "__Host-avikeep_session"
		}
		if session.Name != name || !session.HttpOnly || session.Secure != secure || session.SameSite != http.SameSiteStrictMode || session.Domain != "" || session.Path != "/" {
			t.Errorf("the session cookie: %+v", session)
		}
		if csrf.HttpOnly || csrf.Secure != secure || csrf.SameSite != http.SameSiteStrictMode || csrf.Value == session.Value || strings.Contains(session.Value, csrf.Value) {
			t.Errorf("the csrf cookie: %+v", csrf)
		}
		// Neither value is in the database.
		var found bool
		if err := s.d.Pool.QueryRow(context.Background(), `SELECT EXISTS (SELECT 1 FROM sessions s WHERE s::text LIKE '%' || $1 || '%' OR s::text LIKE '%' || $2 || '%')`,
			session.Value, csrf.Value).Scan(&found); err != nil || found {
			t.Errorf("a token is readable in the database (%v)", err)
		}

		s.want(s.ask("GET", "/files", cookies), 200, "")
		s.want(s.ask("GET", "/files", nil), 401, "SIGNED_OUT")
		if got := s.ask("GET", "/files", nil); len(got.Cookies) != 0 {
			t.Errorf("cookies for somebody who has none: %v", got.Cookies)
		}
		// An unknown token: the browser is told to forget it.
		wrong := *session
		wrong.Value = "A" + session.Value[1:]
		if wrong.Value == session.Value {
			wrong.Value = "B" + session.Value[1:]
		}
		got := s.ask("GET", "/files", []*http.Cookie{&wrong})
		s.want(got, 401, "SIGNED_OUT")
		if len(got.Cookies) != 2 || got.Cookies[0].MaxAge != -1 {
			t.Errorf("the cookie was not taken away: %v", got.Cookies)
		}
		// A session that ended does not work any more, at once.
		s.exec(`DELETE FROM sessions`)
		s.want(s.ask("GET", "/files", cookies), 401, "SIGNED_OUT")
	}
}

func TestChangesNeedTheSessionsOwnToken(t *testing.T) {
	s := newSite(t, false)
	owner := dbtest.Owner(t, s.d)
	mine, other := s.signIn(owner), s.signIn(owner)
	s.want(s.ask("POST", "/files", mine, "X-CSRF-Token", mine[1].Value), 200, "")
	s.want(s.ask("POST", "/files", mine), 403, "CSRF_FAILED")
	s.want(s.ask("POST", "/files", mine, "X-CSRF-Token", ""), 403, "CSRF_FAILED")
	s.want(s.ask("POST", "/files", mine, "X-CSRF-Token", "guess"), 403, "CSRF_FAILED")
	// The token of another session of the same person, even with that
	// session's cookie planted beside it.
	s.want(s.ask("POST", "/files", mine, "X-CSRF-Token", other[1].Value), 403, "CSRF_FAILED")
	s.want(s.ask("POST", "/files", []*http.Cookie{mine[0], other[1]}, "X-CSRF-Token", other[1].Value), 403, "CSRF_FAILED")
}

func TestOtherPeoplesPagesDoNotExist(t *testing.T) {
	s := newSite(t, false)
	owner := dbtest.Owner(t, s.d)
	member := dbtest.Person(t, s.d, owner, company.Member, "mia")
	auditor := dbtest.Person(t, s.d, owner, company.Auditor, "ann")
	s.want(s.ask("GET", "/people", s.signIn(owner)), 200, "")
	s.want(s.ask("GET", "/people", s.signIn(auditor)), 200, "")
	mia := s.signIn(member)
	s.want(s.ask("GET", "/files", mia), 200, "")
	for range 5 {
		s.want(s.ask("GET", "/people", mia), 404, "NOT_FOUND")
	}
	// Recorded once, not five times.
	if n := s.entries("access.denied"); n != 1 {
		t.Errorf("%d entries", n)
	}
	var who, place, details string
	if err := s.d.Pool.QueryRow(context.Background(), `SELECT actor_email, location, details FROM audit_log WHERE action = 'access.denied'`).Scan(&who, &place, &details); err != nil {
		t.Fatal(err)
	}
	if who != member.Email || place != "Oslo, Norway" || !strings.Contains(details, "people.view") || !strings.Contains(details, "/people") {
		t.Errorf("recorded: %s, %s, %s", who, place, details)
	}
}

func TestAnIdleSessionEnds(t *testing.T) {
	s := newSite(t, false)
	owner := dbtest.Owner(t, s.d)
	s.exec(`DELETE FROM sessions`) // the one dbtest opened
	cookies := s.signIn(owner)
	idle := func(minutes int) {
		s.exec(`UPDATE sessions SET last_activity_at = now() - make_interval(mins => $1)`, minutes)
	}
	last := func() (ago time.Duration) {
		if err := s.d.Pool.QueryRow(context.Background(), `SELECT now() - last_activity_at FROM sessions`).Scan(&ago); err != nil {
			t.Fatal(err)
		}
		return ago
	}
	// Using the app keeps it open; the app looking for news does not.
	idle(15)
	s.want(s.ask("GET", "/files", cookies, BackgroundHeader, "1"), 200, "")
	if ago := last(); ago < 14*time.Minute {
		t.Errorf("a background request counted as use (%v ago)", ago)
	}
	s.want(s.ask("GET", "/files", cookies), 200, "")
	if ago := last(); ago > time.Minute {
		t.Errorf("a request did not count as use (%v ago)", ago)
	}
	// Even the route that is always open says that it is over.
	idle(21)
	got := s.ask("GET", "/me", cookies)
	s.want(got, 401, "SESSION_TIMEOUT")
	if len(got.Cookies) != 2 || got.Cookies[0].MaxAge != -1 {
		t.Errorf("the cookie was not taken away: %v", got.Cookies)
	}
	s.want(s.ask("GET", "/me", cookies), 401, "SIGNED_OUT")
	if n := s.entries("session.timed_out"); n != 1 {
		t.Errorf("%d entries", n)
	}
}

func TestABlockedNetworkIsRecordedOnce(t *testing.T) {
	s := newSite(t, false)
	owner := dbtest.Owner(t, s.d)
	cookies := s.signIn(owner)
	s.exec(`UPDATE company SET ip_allowlist = '{198.51.100.0/24}'`)
	for range 3 {
		s.want(s.ask("GET", "/files", cookies), 403, "NETWORK_BLOCKED")
	}
	s.want(s.ask("GET", "/me", cookies), 200, "") // so that the app can say why
	if n := s.entries("access.denied"); n != 1 {
		t.Errorf("%d entries", n)
	}
	s.exec(`UPDATE company SET ip_allowlist = '{}'`)
	s.want(s.ask("GET", "/files", cookies), 200, "")
}

func TestFreshProof(t *testing.T) {
	s := newSite(t, false)
	owner := dbtest.Owner(t, s.d)
	cookies := s.signIn(owner)
	risky := func() answer { return s.ask("POST", "/risky", cookies, "X-CSRF-Token", cookies[1].Value) }
	s.want(risky(), 200, "") // just signed in
	s.exec(`UPDATE sessions SET reauthenticated_at = now() - interval '11 minutes'`)
	s.want(risky(), 403, "REAUTH_REQUIRED")
	s.exec(`UPDATE sessions SET reauthenticated_at = NULL`)
	s.want(risky(), 403, "REAUTH_REQUIRED")
}

// When the database is away, nobody gets in and nobody is signed out.
func TestNoAnswerWithoutTheDatabase(t *testing.T) {
	s := newSite(t, false)
	cookies := s.signIn(dbtest.Owner(t, s.d))
	s.d.Close()
	got := s.ask("GET", "/files", cookies)
	s.want(got, 503, "UNAVAILABLE")
	if len(got.Cookies) != 0 {
		t.Errorf("signed out: %v", got.Cookies)
	}
}
