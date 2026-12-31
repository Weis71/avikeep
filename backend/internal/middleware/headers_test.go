package middleware

import (
	"bytes"
	"io"
	"log"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"

	"github.com/gin-gonic/gin"
)

func engine(use ...gin.HandlerFunc) *gin.Engine {
	gin.SetMode(gin.TestMode)
	r := gin.New()
	r.Use(use...)
	return r
}

func ask(r http.Handler, req *http.Request) *httptest.ResponseRecorder {
	w := httptest.NewRecorder()
	r.ServeHTTP(w, req)
	return w
}

func TestOtherWebsitesCannotSendRequests(t *testing.T) {
	sites, err := NewSites("https://cloud.example.org", "http://avikeep.localhost:8090")
	if err != nil {
		t.Fatal(err)
	}
	r := engine()
	r.GET("/x", sites.OwnOnly(), func(c *gin.Context) { c.Status(http.StatusOK) })
	r.POST("/x", sites.OwnOnly(), func(c *gin.Context) { c.Status(http.StatusOK) })
	r.GET("/ws", sites.OwnSocket(), func(c *gin.Context) { c.Status(http.StatusOK) })
	for _, c := range []struct {
		name, method, path string
		headers            map[string]string
		want               int
	}{
		{"the app itself", "POST", "/x", map[string]string{"Sec-Fetch-Site": "same-origin"}, 200},
		{"a form on another site", "POST", "/x", map[string]string{"Sec-Fetch-Site": "cross-site", "Content-Type": "text/plain"}, 403},
		{"another host of the same domain", "POST", "/x", map[string]string{"Sec-Fetch-Site": "same-site", "Origin": "https://other.example.org"}, 403},
		{"reading", "GET", "/x", map[string]string{"Sec-Fetch-Site": "cross-site"}, 200},
		{"an old browser, own host", "POST", "/x", map[string]string{"Origin": "http://example.com"}, 200},
		{"an old browser behind a proxy that drops the port", "POST", "/x", map[string]string{"Origin": "http://avikeep.localhost:8090"}, 200},
		{"an old browser, another site", "POST", "/x", map[string]string{"Origin": "https://evil.example"}, 403},
		{"an old browser, a sandboxed page", "POST", "/x", map[string]string{"Origin": "null"}, 403},
		{"no browser", "POST", "/x", nil, 200},
		{"the app's own socket", "GET", "/ws", map[string]string{"Sec-Fetch-Site": "same-origin", "Origin": "https://cloud.example.org"}, 200},
		{"another site's socket", "GET", "/ws", map[string]string{"Sec-Fetch-Site": "cross-site", "Origin": "https://evil.example"}, 403},
		{"another site's socket, old browser", "GET", "/ws", map[string]string{"Origin": "https://evil.example"}, 403},
		{"another port of the same host", "GET", "/ws", map[string]string{"Sec-Fetch-Site": "same-site", "Origin": "http://example.com:9999"}, 403},
	} {
		req := httptest.NewRequest(c.method, c.path, nil) // Host: example.com
		for k, v := range c.headers {
			req.Header.Set(k, v)
		}
		if got := ask(r, req).Code; got != c.want {
			t.Errorf("%s: %d, want %d", c.name, got, c.want)
		}
	}
	if _, err := NewSites("https://cloud.example.org/path"); err == nil {
		t.Error("an address with a path was accepted as trusted")
	}
}

func TestAnswersCannotActAsPages(t *testing.T) {
	r := engine(SecurityHeaders(true))
	r.GET("/api/x", func(c *gin.Context) { c.String(http.StatusOK, "<script>alert(1)</script>") })
	h := ask(r, httptest.NewRequest(http.MethodGet, "/api/x", nil)).Header()
	for name, want := range map[string]string{
		"Content-Security-Policy":      "default-src 'none'; frame-ancestors 'none'; base-uri 'none'; form-action 'none'",
		"X-Content-Type-Options":       "nosniff",
		"X-Frame-Options":              "DENY",
		"Referrer-Policy":              "no-referrer",
		"Cross-Origin-Resource-Policy": "same-origin",
		"Strict-Transport-Security":    "max-age=63072000",
		"Cache-Control":                "no-store",
	} {
		if got := h.Get(name); got != want {
			t.Errorf("%s: %q, want %q", name, got, want)
		}
	}
	r = engine(SecurityHeaders(false))
	r.GET("/api/x", func(c *gin.Context) {})
	if got := ask(r, httptest.NewRequest(http.MethodGet, "/api/x", nil)).Header().Get("Strict-Transport-Security"); got != "" {
		t.Errorf("HSTS in development: %q", got)
	}
}

func TestTheLogHasNoSecretsAndOneLinePerRequest(t *testing.T) {
	var out bytes.Buffer
	log.SetOutput(&out)
	t.Cleanup(func() { log.SetOutput(io.Discard) })
	r := engine(Logger())
	r.GET("/api/search", func(c *gin.Context) {})
	r.GET("/api/health", func(c *gin.Context) {})

	req := httptest.NewRequest(http.MethodGet, "/api/search?q=salaries&token=abc123", nil)
	req.Header.Set("Cookie", "avikeep_session=abc123")
	ask(r, req)
	ask(r, httptest.NewRequest(http.MethodGet, "/api/health", nil))
	ask(r, httptest.NewRequest(http.MethodGet, "/api/x%0a2026/12/23%20POST%20/api/auth/login%20200", nil))
	text := out.String()
	if strings.Contains(text, "salaries") || strings.Contains(text, "abc123") || strings.Contains(text, "/api/health") {
		t.Errorf("the log says too much:\n%s", text)
	}
	if n := strings.Count(text, "\n"); n != 2 {
		t.Errorf("%d lines for two requests:\n%s", n, text)
	}
}
