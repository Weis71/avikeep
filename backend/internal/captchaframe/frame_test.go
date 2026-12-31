package captchaframe

import (
	"net/http"
	"net/http/httptest"
	"regexp"
	"strings"
	"testing"

	"avikeep/internal/middleware"

	"github.com/gin-gonic/gin"
)

// router mounts the frame the way main.go does, behind the API's real
// security headers, plus an ordinary API route to compare with.
func router(f *Frame) *gin.Engine {
	gin.SetMode(gin.TestMode)
	r := gin.New()
	r.Use(middleware.SecurityHeaders(false))
	r.GET("/api/captcha/frame", f.Page)
	r.GET("/api/captcha/frame.js", f.Script)
	r.GET("/api/other", func(c *gin.Context) { c.JSON(http.StatusOK, gin.H{"ok": true}) })
	return r
}

func get(t *testing.T, r *gin.Engine, path string) *httptest.ResponseRecorder {
	t.Helper()
	w := httptest.NewRecorder()
	r.ServeHTTP(w, httptest.NewRequest(http.MethodGet, path, nil))
	return w
}

func TestNotServedWithoutASiteKey(t *testing.T) {
	r := router(New("  "))
	for _, path := range []string{"/api/captcha/frame", "/api/captcha/frame.js"} {
		if w := get(t, r, path); w.Code != http.StatusNotFound {
			t.Fatalf("%s: status %d, want 404 when no real captcha is configured", path, w.Code)
		}
	}
}

func TestPageHasItsOwnPolicyAndMayOnlyBeFramedHere(t *testing.T) {
	w := get(t, router(New("1x00000000000000000000AA")), "/api/captcha/frame?theme=dark&size=normal&lang=fr")
	if w.Code != http.StatusOK {
		t.Fatalf("status %d", w.Code)
	}
	if got := w.Header().Values("Content-Security-Policy"); len(got) != 1 || got[0] != Policy {
		t.Fatalf("Content-Security-Policy = %q, want exactly the frame policy", got)
	}
	if got := w.Header().Get("X-Frame-Options"); got != "SAMEORIGIN" {
		t.Fatalf("X-Frame-Options = %q, want SAMEORIGIN", got)
	}
	if got := w.Header().Get("Content-Type"); !strings.HasPrefix(got, "text/html") {
		t.Fatalf("Content-Type = %q", got)
	}
	// The other headers of the API still apply.
	if got := w.Header().Get("X-Content-Type-Options"); got != "nosniff" {
		t.Fatalf("X-Content-Type-Options = %q, want nosniff", got)
	}

	body := w.Body.String()
	if !strings.Contains(body, `data-sitekey="1x00000000000000000000AA"`) {
		t.Fatalf("site key missing from the page:\n%s", body)
	}
	if !strings.Contains(body, `<html lang="fr">`) {
		t.Fatalf("language not applied:\n%s", body)
	}
	// Every script is a file; the policy allows no inline script.
	scripts := regexp.MustCompile(`<script[^>]*>`).FindAllString(body, -1)
	if len(scripts) != 1 || scripts[0] != `<script src="`+ScriptPath+`">` {
		t.Fatalf("scripts = %q, want only %s", scripts, ScriptPath)
	}
}

func TestOtherAPIResponsesKeepTheStrictPolicy(t *testing.T) {
	w := get(t, router(New("1x00000000000000000000AA")), "/api/other")
	if csp := w.Header().Get("Content-Security-Policy"); strings.Contains(csp, "challenges.cloudflare.com") || !strings.Contains(csp, "frame-ancestors 'none'") {
		t.Fatalf("an ordinary API response got the frame's policy: %q", csp)
	}
	if got := w.Header().Get("X-Frame-Options"); got != "DENY" {
		t.Fatalf("X-Frame-Options = %q, want DENY", got)
	}
}

func TestSiteKeyAndLanguageCannotInjectMarkup(t *testing.T) {
	w := get(t, router(New(`k"><script>alert(1)</script>`)), `/api/captcha/frame?lang=%22%3E%3Cscript%3E`)
	body := w.Body.String()
	if strings.Contains(body, "<script>alert") || strings.Count(body, "<script") != 1 {
		t.Fatalf("markup got through:\n%s", body)
	}
	if !strings.Contains(body, `<html lang="en">`) {
		t.Fatalf("an unknown language must fall back to en:\n%s", body)
	}
}

func TestLanguages(t *testing.T) {
	r := router(New("key"))
	for lang, want := range map[string]string{"pt-br": "pt-br", "tr": "tr", "pt": "en", "": "en", "EN": "en"} {
		body := get(t, r, "/api/captcha/frame?lang="+lang).Body.String()
		if !strings.Contains(body, `<html lang="`+want+`">`) {
			t.Fatalf("lang=%q: want %q in\n%s", lang, want, body)
		}
	}
}

func TestScript(t *testing.T) {
	w := get(t, router(New("key")), "/api/captcha/frame.js")
	if w.Code != http.StatusOK {
		t.Fatalf("status %d", w.Code)
	}
	if got := w.Header().Get("Content-Type"); !strings.HasPrefix(got, "text/javascript") {
		t.Fatalf("Content-Type = %q", got)
	}
	js := w.Body.String()
	if js != string(frameScript) || len(js) == 0 {
		t.Fatal("frame.js is not the embedded script")
	}
	// The token only ever goes to this origin, and only the parent on this
	// origin is listened to.
	if !strings.Contains(js, "window.parent.postMessage(message, window.location.origin)") || strings.Contains(js, "'*'") {
		t.Fatal("frame.js must post to its own origin only")
	}
	if !strings.Contains(js, "event.origin !== window.location.origin || event.source !== window.parent") {
		t.Fatal("frame.js must check where a message comes from")
	}
	if !strings.Contains(js, "https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit&onload=avikeepTurnstileLoaded") {
		t.Fatal("frame.js must load Turnstile with explicit rendering")
	}
}

func TestPolicyAllowsOnlyCloudflareFromOutside(t *testing.T) {
	for _, bad := range []string{"'unsafe-eval'", "*", "data:", "blob:", "http:"} {
		for _, directive := range strings.Split(Policy, ";") {
			for _, source := range strings.Fields(directive)[1:] {
				if source == bad {
					t.Fatalf("policy directive %q allows %s", strings.TrimSpace(directive), bad)
				}
			}
		}
	}
	for _, directive := range strings.Split(Policy, ";") {
		fields := strings.Fields(directive)
		for _, source := range fields[1:] {
			if strings.HasPrefix(source, "https://") && source != "https://challenges.cloudflare.com" {
				t.Fatalf("policy allows an outside origin other than Cloudflare's challenge origin: %s", source)
			}
		}
		if fields[0] == "script-src" && strings.Contains(directive, "'unsafe-inline'") {
			t.Fatal("script-src must not allow inline scripts")
		}
	}
	if !strings.Contains(Policy, "frame-ancestors 'self'") {
		t.Fatal("only this origin may frame the page")
	}
}
