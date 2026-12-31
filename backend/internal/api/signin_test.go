package api_test

import (
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"strings"
	"sync"
	"testing"

	"avikeep/internal/company"
	"avikeep/internal/config"
)

func TestSettingUpAServer(t *testing.T) {
	w := newWorld(t)
	b := w.browser()
	if a := b.get("/api/system/status").good(); a.at("setup_required") != true {
		t.Fatalf("a fresh server: %s", a.Raw)
	}
	b.get("/api/setup/status").good()

	right := func() obj {
		return obj{"code": w.code, "company_name": " Example   Ltd ", "full_name": "Olive Owner", "email": "Olive@Example.com",
			"password": passwordOf("a password"), "wrapped_key": sealed("k2."), "key_check": strings.Repeat("ab", 32)}
	}
	for name, c := range map[string]struct {
		change       obj
		status       int
		refused      string
		fromTheStart bool
	}{
		"no code":            {obj{"code": ""}, 403, "SETUP_CODE_INVALID", false},
		"another code":       {obj{"code": "00000-00000-00000-00000"}, 403, "SETUP_CODE_INVALID", false},
		"no company":         {obj{"company_name": "  "}, 400, "SETUP_INVALID_COMPANY", false},
		"no name":            {obj{"full_name": ""}, 400, "SETUP_INVALID_NAME", false},
		"no address":         {obj{"email": "olive"}, 400, "SETUP_INVALID_EMAIL", false},
		"a name and address": {obj{"email": "Olive <olive@example.com>"}, 400, "SETUP_INVALID_EMAIL", false},
		"no key":             {obj{"wrapped_key": ""}, 400, "KEY_REQUIRED", false},
		"a weak derivation":  {obj{"password": obj{"sign_in_key": strings.Repeat("a", 64), "salt": strings.Repeat("b", 64), "iterations": 1000}}, 400, "PASSWORD_FORMAT", false},
		"the password as it is": {obj{"password": obj{"sign_in_key": "a password", "salt": strings.Repeat("b", 64), "iterations": 600000}},
			400, "PASSWORD_FORMAT", false},
	} {
		req := right()
		for k, v := range c.change {
			req[k] = v
		}
		b := w.browser() // an address of its own: five attempts are allowed
		if a := b.post("/api/setup/owner", req); a.Status != c.status || a.JSON["code"] != c.refused {
			t.Errorf("%s: %d %s", name, a.Status, a.Raw)
		}
	}
	if n := one[int](w, `SELECT count(*) FROM users`); n != 0 {
		t.Fatalf("%d accounts after refused attempts", n)
	}
	if n := w.audited("server.setup_refused"); n != 2 {
		t.Errorf("%d refused codes in the log, want 2", n)
	}

	// Two people press the button at the same moment.
	results := make(chan int, 2)
	for range 2 {
		b := w.browser()
		req := b.request("POST", "/api/setup/owner", right())
		go func() { results <- b.send(req).Status }()
	}
	if a, b := <-results, <-results; a+b != 201+404 {
		t.Errorf("two at once: %d and %d", a, b)
	}
	if name := one[string](w, `SELECT name FROM company`); name != "Example Ltd" {
		t.Errorf("the company is called %q", name)
	}

	// Closed, like a route that was never there; also for another process that
	// still has its code.
	b.get("/api/setup/status").is(404, "NOT_FOUND")
	b.post("/api/setup/owner", right()).is(404, "NOT_FOUND")
	b.get("/api/no/such/route").is(404, "NOT_FOUND")
	_, b.r = w.process(testConfig())
	b.post("/api/setup/owner", right()).is(404, "NOT_FOUND")
}

func TestSigningIn(t *testing.T) {
	w := newWorld(t)
	owner := w.owner()
	mia := w.person(company.Member, "mia")

	me := mia.get("/api/auth/me").good()
	if me.str("user", "email") != "mia@example.com" || me.str("step") != "" || me.str("company", "name") != "Example Ltd" ||
		me.len("permissions") != 0 || me.str("storage", "space_id") == "" || me.str("key_check") != mia.keyCheck {
		t.Errorf("who is signed in: %s", me.Raw)
	}
	if a := owner.get("/api/auth/me").good(); a.len("permissions") != 18 {
		t.Errorf("the owner's permissions: %s", a.Raw)
	}

	// The answer of the sign-in is the same, with the sealed account key.
	again := mia.elsewhere()
	if a := again.signIn().good(); !strings.HasPrefix(a.str("wrapped_key"), "k2.") || a.str("user", "id") != mia.id.String() {
		t.Errorf("signing in: %s", a.Raw)
	}
	w.got("mia@example.com", "New sign-in") // another browser at another address

	// What does not match never says which part.
	wrong := w.browser()
	for name, req := range map[string]obj{
		"another password": {"email": mia.email, "sign_in_key": derive("not it", "x")},
		"unknown address":  {"email": "nobody@example.com", "sign_in_key": derive("not it", "x")},
	} {
		if a := wrong.post("/api/auth/login", req); a.Status != 401 || a.JSON["code"] != "INVALID_CREDENTIALS" {
			t.Errorf("%s: %d %s", name, a.Status, a.Raw)
		}
	}
	if n := w.audited("signin.failed", "actor_id IS NULL", "target_id = '"+mia.id.String()+"'"); n != 1 {
		t.Errorf("%d failed sign-ins on Mia's account, want 1", n)
	}

	// Prelogin gives nothing away: a stable salt for every address.
	known := wrong.post("/api/auth/prelogin", obj{"email": " MIA@example.com "}).good()
	first := wrong.post("/api/auth/prelogin", obj{"email": "nobody@example.com"}).good()
	_, wrong.r = w.process(testConfig())
	second := wrong.post("/api/auth/prelogin", obj{"email": "Nobody@example.com"}).good()
	other := wrong.post("/api/auth/prelogin", obj{"email": "nobody2@example.com"}).good()
	if first.str("salt") != second.str("salt") || first.str("salt") == other.str("salt") || len(first.str("salt")) != len(known.str("salt")) ||
		first.num("iterations") != known.num("iterations") || len(first.JSON) != len(known.JSON) {
		t.Errorf("prelogin: %s, %s, %s, %s", known.Raw, first.Raw, second.Raw, other.Raw)
	}

	// Signing out ends the session on the server, not only the cookie.
	stolen := *again.browser
	keep := again.request("GET", "/api/auth/me", nil)
	again.post("/api/auth/logout", nil).good()
	again.get("/api/auth/me").is(401, "SIGNED_OUT")
	stolen.send(keep).is(401, "SIGNED_OUT")
}

func TestOnlyThisSiteCanAct(t *testing.T) {
	w := newWorld(t)
	owner := w.owner()

	// Another website posts the sign-in form: the visitor would be signed in
	// to a stranger's account.
	b := w.browser()
	req := b.request("POST", "/api/auth/login", obj{"email": owner.email, "sign_in_key": derive("x", "y")})
	req.Header.Set("Sec-Fetch-Site", "cross-site")
	b.send(req).is(403, "OTHER_SITE")
	req = b.request("POST", "/api/auth/login", obj{"email": owner.email, "sign_in_key": derive("x", "y")})
	req.Header.Del("Sec-Fetch-Site")
	req.Header.Set("Origin", "https://evil.example")
	b.send(req).is(403, "OTHER_SITE")

	// A signed-in request without its token.
	req = owner.request("PUT", "/api/auth/name", obj{"full_name": "Someone"})
	req.Header.Del("X-CSRF-Token")
	owner.send(req).is(403, "CSRF_FAILED")
	owner.put("/api/auth/name", obj{"full_name": "  Olive   O. "}).good()
	if a := owner.get("/api/auth/me").good(); a.str("user", "full_name") != "Olive O." {
		t.Errorf("the name: %s", a.Raw)
	}
	// Opening the live connection from another website.
	req = owner.request("GET", "/api/ws", nil)
	req.Header.Set("Sec-Fetch-Site", "cross-site")
	owner.send(req).is(403, "OTHER_SITE")

	// The cookies: the session is out of reach of scripts, both are bound to
	// this host.
	rec := owner.signInCookies()
	if s := rec["__Host-avikeep_session"]; s == nil || !s.HttpOnly || !s.Secure || s.SameSite != http.SameSiteLaxMode && s.SameSite != http.SameSiteStrictMode {
		t.Errorf("the session cookie: %+v", s)
	}
}

func (p *person) signInCookies() map[string]*http.Cookie {
	p.Helper()
	req := obj{"email": p.email, "sign_in_key": p.key(p.email, p.password), "code": p.totpCode()}
	a := p.post("/api/auth/login", req).good()
	out := map[string]*http.Cookie{}
	for _, c := range (&http.Response{Header: a.Header}).Cookies() {
		out[c.Name] = c
	}
	return out
}

func TestTheSignInLock(t *testing.T) {
	w := newWorld(t)
	w.owner()
	mia := w.person(company.Member, "mia")
	_, second := w.process(testConfig())

	// Ten wrong passwords, from two addresses over two server processes.
	guess, partner := w.browser(), w.browser()
	partner.r = second
	bad := obj{"email": mia.email, "sign_in_key": derive("guess", "x")}
	for i := 1; i <= 10; i++ {
		from := guess
		if i%2 == 0 {
			from = partner
		}
		a := from.post("/api/auth/login", bad)
		if i == 10 {
			a.is(429, "ACCOUNT_LOCKED")
			break
		}
		a.is(401, "INVALID_CREDENTIALS")
		if a.at("captcha") != nil { // there is no captcha service here
			t.Errorf("attempt %d: %s", i, a.Raw)
		}
	}
	if m := w.got(mia.email, "Failed sign-ins"); !strings.Contains(m.Text, "5 times") {
		t.Errorf("the warning: %s", m.Text)
	}
	// The right password does not help the guesser, here or from elsewhere.
	guess.post("/api/auth/login", obj{"email": mia.email, "sign_in_key": guess.key(mia.email, mia.password)}).is(429, "ACCOUNT_LOCKED")
	for range 3 {
		w.browser().post("/api/auth/login", obj{"email": mia.email, "sign_in_key": derive("guess", "x")}).is(429, "ACCOUNT_LOCKED")
	}
	if n := w.audited("signin.blocked", "actor_email = 'mia@example.com'"); n != 4 {
		t.Errorf("%d blocked attempts in the log, want 4: one a minute from each address", n)
	}
	// Mia still gets in from where she always signs in.
	mia.post("/api/auth/login", obj{"email": mia.email, "sign_in_key": mia.key(mia.email, mia.password)}).good()
	// Everybody else waits until the lock ends.
	w.exec(`UPDATE login_failures SET locked_until = now() - interval '1 second' WHERE locked_until IS NOT NULL`)
	away := mia.elsewhere()
	away.post("/api/auth/login", obj{"email": mia.email, "sign_in_key": away.key(mia.email, mia.password)}).good()

	// Without the database nobody gets in, and nothing breaks.
	w.d.Close()
	b := w.browser()
	b.post("/api/auth/login", bad).is(503, "RATE_LIMIT_UNAVAILABLE")
}

func TestTheCaptcha(t *testing.T) {
	// The captcha service: a token is good once.
	var mu sync.Mutex
	good := map[string]bool{"solved-1": true, "solved-2": true}
	service := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		mu.Lock()
		defer mu.Unlock()
		token := r.FormValue("response")
		yes := good[token] && r.FormValue("secret") == "the-secret" && r.FormValue("remoteip") != ""
		delete(good, token)
		_ = json.NewEncoder(w).Encode(map[string]any{"success": yes})
	}))
	defer service.Close()
	w := newWorld(t, func(c *config.Config) {
		c.CaptchaSecret, c.CaptchaSiteKey, c.CaptchaVerifyURL = "the-secret", "the-site", service.URL
	})
	w.owner()
	mia := w.person(company.Member, "mia")
	b := w.browser()
	if a := b.get("/api/system/status").good(); a.str("captcha") != "turnstile" {
		t.Errorf("the sign-in page is not told: %s", a.Raw)
	}
	try := func(key, token string) *answer {
		return b.post("/api/auth/login", obj{"email": mia.email, "sign_in_key": key, "captcha_token": token})
	}
	wrong, right := derive("guess", "x"), b.key(mia.email, mia.password)
	for i := 1; i <= 3; i++ {
		a := try(wrong, "")
		a.is(401, "INVALID_CREDENTIALS")
		if (i == 3) != (a.at("captcha") == true) {
			t.Errorf("attempt %d: %s", i, a.Raw)
		}
	}
	// From now on nothing is compared without a solved one, not even the right
	// password, and nobody learns that it was right.
	try(right, "").is(401, "REQUIRE_CAPTCHA")
	try(right, "made up").is(401, "REQUIRE_CAPTCHA")
	try(wrong, "solved-1").is(401, "INVALID_CREDENTIALS")
	try(right, "solved-1").is(401, "REQUIRE_CAPTCHA") // each one is good once
	try(right, "solved-2").good()

	// The service cannot be reached: that is no yes.
	service.Close()
	b = w.browser()
	for range 3 {
		b.post("/api/auth/login", obj{"email": "somebody@example.com", "sign_in_key": wrong}).is(401, "INVALID_CREDENTIALS")
	}
	b.post("/api/auth/login", obj{"email": "somebody@example.com", "sign_in_key": wrong, "captcha_token": "solved-2"}).is(401, "REQUIRE_CAPTCHA")
}

func TestSignInIsRefusedWhenFailuresCannotBeCounted(t *testing.T) {
	w := newWorld(t)
	owner := w.owner()
	w.exec(`ALTER TABLE login_failures RENAME TO gone`)
	a := owner.signIn()
	a.is(503, "LOGIN_UNAVAILABLE")
	if a.Header.Get("Retry-After") == "" {
		t.Error("no Retry-After")
	}
}

// One person has a budget wherever they are, and an address a larger one, since
// many people can have the same.
func TestRequestLimits(t *testing.T) {
	w := newWorld(t)
	w.owner()
	mia, tom := w.person(company.Member, "mia"), w.person(company.Member, "tom")
	_, slow := w.process(testConfig(func(c *config.Config) { c.RateLimitRPS, c.RateLimitBurst = 0.01, 5 }))
	mia.r, tom.r = slow, slow
	tom.ip = mia.ip
	stranger := w.browser()
	stranger.r, stranger.ip = slow, mia.ip

	refused := func(get func(string) *answer, path string, times int) (n int) {
		t.Helper()
		for range times {
			if a := get(path); a.Status == 429 {
				a.is(429, "RATE_LIMITED")
				if a.Header.Get("Retry-After") == "" {
					t.Error("no Retry-After")
				}
				n++
			}
		}
		return n
	}
	same(t, "Mia's requests refused", refused(mia.get, "/api/auth/me", 8), 3)
	mia.ip = w.browser().ip
	same(t, "from another address", refused(mia.get, "/api/auth/me", 2), 2)
	same(t, "a colleague at the first address", refused(tom.get, "/api/auth/me", 5), 0)
	// 13 requests came from that address so far, of a hundred.
	same(t, "somebody who is not signed in", refused(stranger.get, "/api/system/status", 87), 0)
	same(t, "after a hundred from one address", refused(stranger.get, "/api/system/status", 3), 3)
	elsewhere := w.browser()
	elsewhere.r = slow
	elsewhere.get("/api/system/status").good()

	w.soon("the refusals in the log", func() bool {
		return w.audited("request.limited", "details::jsonb->>'limit' = 'person'") == 1 && w.audited("request.limited", "details::jsonb->>'limit' = 'address'") == 1
	})
}

func TestTheCompanysRulesHoldAtSignIn(t *testing.T) {
	w := newWorld(t)
	owner := w.owner()
	mia := w.person(company.Member, "mia")

	// Networks: nobody comes in from elsewhere, and open sessions stop.
	w.policy(func(p *company.Policy) { p.IPAllowlist = []string{owner.ip} })
	mia.signIn().is(403, "NETWORK_BLOCKED")
	mia.get("/api/notifications").is(403, "NETWORK_BLOCKED")
	if a := mia.get("/api/auth/me").good(); a.str("blocked") != "NETWORK_BLOCKED" { // the app can say why
		t.Errorf("blocked: %s", a.Raw)
	}
	owner.signIn().good()
	if n := w.audited("signin.failed", "details::jsonb->>'reason' = 'network_blocked'"); n != 1 {
		t.Errorf("%d refusals in the log", n)
	}
	w.policy(func(p *company.Policy) { p.IPAllowlist = nil })
	mia.signIn().good()

	// A second factor for everybody: the app asks for it, nothing else opens.
	w.policy(func(p *company.Policy) { p.Require2FA = true })
	if a := mia.get("/api/auth/me").good(); a.str("step") != "two_factor" {
		t.Errorf("the step: %s", a.Raw)
	}
	mia.get("/api/notifications").is(403, "TWO_FACTOR_REQUIRED")
	mia.addTwoFactor()
	mia.get("/api/notifications").good()

	// Maintenance: administrators work on, everybody else waits.
	w.ok(w.d.SetMaintenance(w.ctx, w.actor(owner), true, "back at noon"))
	if a := mia.elsewhere().signIn().is(503, "MAINTENANCE_MODE"); a.str("note") != "back at noon" {
		t.Errorf("the note: %s", a.Raw)
	}
	mia.get("/api/notifications").is(503, "MAINTENANCE_MODE")
	owner.get("/api/notifications").good()
	w.ok(w.d.SetMaintenance(w.ctx, w.actor(owner), false, ""))

	// Suspended: sessions end at once, and the reason is only for somebody who
	// has the password.
	w.ok(w.d.SuspendPerson(w.ctx, w.actor(owner), mia.id, "left the company"))
	mia.get("/api/auth/me").is(401, "SIGNED_OUT")
	if a := mia.signIn().is(403, "ACCOUNT_DISABLED"); a.str("reason") != "left the company" {
		t.Errorf("the reason: %s", a.Raw)
	}
	b := mia.browser
	if a := b.post("/api/auth/login", obj{"email": mia.email, "sign_in_key": derive("no", "x")}); a.JSON["reason"] != nil {
		t.Errorf("a wrong password learns about the account: %s", a.Raw)
	}
}

func TestSessions(t *testing.T) {
	w := newWorld(t)
	w.owner()
	mia := w.person(company.Member, "mia")
	phone, laptop := mia.elsewhere(), mia.elsewhere()
	phone.signIn().good()
	laptop.signIn().good()

	a := mia.get("/api/auth/sessions").good()
	if a.len("sessions") != 3 {
		t.Fatalf("sessions: %s", a.Raw)
	}
	current, other := 0, ""
	for i := range 3 {
		if a.at("sessions", i, "current") == true {
			current++
		} else if a.str("sessions", i, "ip") == phone.ip {
			other = a.str("sessions", i, "id")
		}
		if a.str("sessions", i, "location") != "Test City" {
			t.Errorf("no place: %s", a.Raw)
		}
	}
	if current != 1 {
		t.Errorf("%d current sessions", current)
	}
	mia.delete("/api/auth/sessions/" + other).good()
	phone.get("/api/auth/me").is(401, "SIGNED_OUT")
	mia.delete("/api/auth/sessions/"+other).is(404, "NOT_FOUND")

	// Not somebody else's.
	tom := w.person(company.Member, "tom")
	tom.delete("/api/auth/sessions/" + tom.get("/api/auth/me").good().str("session_id")).good()
	theirs := mia.get("/api/auth/me").good().str("session_id")
	tom.signIn().good()
	tom.delete("/api/auth/sessions/"+theirs).is(404, "NOT_FOUND")

	mia.delete("/api/auth/sessions").good()
	laptop.get("/api/auth/me").is(401, "SIGNED_OUT")
	mia.get("/api/auth/me").good()

	// The history shows the sign-ins and the failed attempts.
	w.browser().post("/api/auth/login", obj{"email": mia.email, "sign_in_key": derive("no", "x")}).is(401, "INVALID_CREDENTIALS")
	h := mia.get("/api/auth/sign-ins?limit=2").good()
	if h.len("history") != 2 || h.str("history", 0, "action") != "signin.failed" || h.num("total") != 4 || h.len("places") != 4 {
		t.Errorf("the history: %s", h.Raw)
	}

	// Left open and forgotten.
	w.policy(func(p *company.Policy) { p.SessionIdleMinutes = ptr(5) })
	w.exec(`UPDATE sessions SET last_activity_at = now() - interval '6 minutes' WHERE user_id = $1`, mia.id)
	mia.get("/api/auth/me").is(401, "SESSION_TIMEOUT")
	mia.get("/api/auth/me").is(401, "SIGNED_OUT")
	if n := w.audited("session.timed_out"); n != 1 {
		t.Errorf("%d timeouts in the log", n)
	}
}

func ptr[T any](v T) *T { return &v }
