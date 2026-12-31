package onlyoffice

import (
	"compress/gzip"
	"context"
	"encoding/json"
	"errors"
	"io"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"
	"time"

	"github.com/golang-jwt/jwt/v5"
)

const secret = "the-shared-secret-of-this-test"

// A callback replaces a document, so only what is signed counts.
func TestVerifyCallback(t *testing.T) {
	token := func(method jwt.SigningMethod, key any, until time.Duration) string {
		s, err := jwt.NewWithClaims(method, callbackClaims{Key: "k", Status: StatusSaveReady, URL: "http://x/cache/a", Users: []string{"u"},
			RegisteredClaims: claims(until)}).SignedString(key)
		if err != nil {
			t.Fatal(err)
		}
		return s
	}
	got, err := VerifyCallback(token(jwt.SigningMethodHS256, []byte(secret), time.Minute), secret)
	if err != nil || got.Key != "k" || got.Status != StatusSaveReady || got.URL != "http://x/cache/a" || len(got.Users) != 1 {
		t.Errorf("got %+v, %v", got, err)
	}
	for what, raw := range map[string]string{
		"nothing":          "",
		"no signature":     token(jwt.SigningMethodNone, jwt.UnsafeAllowNoneSignatureType, time.Minute),
		"another secret":   token(jwt.SigningMethodHS256, []byte("another"), time.Minute),
		"an old one":       token(jwt.SigningMethodHS256, []byte(secret), -time.Minute),
		"something else":   "a.b.c",
		"a changed letter": strings.Replace(token(jwt.SigningMethodHS256, []byte(secret), time.Minute), ".", ".A", 1),
	} {
		if got, err := VerifyCallback(raw, secret); err == nil {
			t.Errorf("%s was accepted: %+v", what, got)
		}
	}
	if _, err := VerifyCallback(token(jwt.SigningMethodHS256, []byte{}, time.Minute), ""); !errors.Is(err, errNoSecret) {
		t.Errorf("without a secret: %v", err)
	}
	if _, err := SignConfig(Config{}, "", time.Minute); !errors.Is(err, errNoSecret) {
		t.Errorf("signing without a secret: %v", err)
	}
}

// The address in a callback says which document, never which server.
func TestFetchURL(t *testing.T) {
	c := NewClient("http://office:80/", secret)
	for raw, want := range map[string]string{
		"https://app.example.com/onlyoffice/cache/files/data/abc/output.docx/output.docx?md5=x&expires=1": "http://office:80/cache/files/data/abc/output.docx/output.docx?md5=x&expires=1",
		"http://anything/cache/files/data/abc/output.xlsx":                                                "http://office:80/cache/files/data/abc/output.xlsx",
		"http://user:pass@anything:99/cache/files/a%20b%2Bc.docx?md5=a%2Fb":                               "http://office:80/cache/files/a%20b%2Bc.docx?md5=a%2Fb",
	} {
		if got, err := c.FetchURL(raw); err != nil || got != want {
			t.Errorf("%s:\ngot  %s, %v\nwant %s", raw, got, err, want)
		}
	}
	for _, raw := range []string{
		"http://169.254.169.254/latest/meta-data/", "http://postgres:5432/", "http://anything/", "http://anything", "http://anything/onlyoffice",
		"http://anything/welcome/", "http://anything/../cache/files/x", "http://anything/cache/../welcome/", "http://anything/cache/%2e%2e/welcome/",
		"http://anything/onlyoffice/cache/files/../../coauthoring/", "http://anything/cache//x", "http://anything/cachefiles",
		"file:///etc/passwd", "gopher://x/cache/", "//evil.example/cache/x", "/cache/x", "", "http://[bad/cache/x",
	} {
		if got, err := c.FetchURL(raw); err == nil {
			t.Errorf("%s was accepted as %s", raw, got)
		}
	}
	if _, err := NewClient("", secret).FetchURL("http://a/cache/x"); err == nil {
		t.Error("accepted without an internal address")
	}
}

func TestFetch(t *testing.T) {
	elsewhere := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, _ *http.Request) { _, _ = io.WriteString(w, "secret") }))
	defer elsewhere.Close()
	s := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		switch r.URL.Path {
		case "/cache/good":
			_, _ = io.WriteString(w, "12345")
		case "/cache/moved":
			http.Redirect(w, r, elsewhere.URL, http.StatusFound)
		case "/cache/table":
			if strings.Contains(r.Header.Get("Accept-Encoding"), "gzip") {
				w.Header().Set("Content-Encoding", "gzip")
				z := gzip.NewWriter(w)
				_, _ = io.WriteString(z, "a;b")
				_ = z.Close()
				return
			}
			_, _ = io.WriteString(w, "a;b")
		case "/cache/empty":
		case "/cache/endless": // it does not say how much there is
			w.(http.Flusher).Flush()
			_, _ = io.WriteString(w, "12345")
		case "/cache/broken":
			w.Header().Set("Content-Length", "100")
			_, _ = io.WriteString(w, "12345")
		default:
			w.WriteHeader(http.StatusNotFound)
		}
	}))
	defer s.Close()
	c := NewClient(s.URL, secret)
	fetch := func(path string, most int64) (string, error) {
		content, size, err := c.Fetch(context.Background(), "http://x"+path, most)
		if err != nil {
			return "", err
		}
		defer content.Close()
		raw, err := io.ReadAll(content)
		if err == nil && int64(len(raw)) != size {
			t.Errorf("%s: %d bytes, and it said %d", path, len(raw), size)
		}
		return string(raw), err
	}
	if got, err := fetch("/onlyoffice/cache/good", 5); err != nil || got != "12345" {
		t.Errorf("got %q, %v", got, err)
	}
	if got, err := fetch("/cache/table", 5); err != nil || got != "a;b" {
		t.Errorf("got %q, %v", got, err)
	}
	for _, path := range []string{"moved", "missing", "empty", "endless", "broken"} {
		if got, err := fetch("/cache/"+path, 100); err == nil {
			t.Errorf("%s: got %q", path, got)
		}
	}
	if _, err := fetch("/cache/good", 4); err == nil {
		t.Error("a document that is too large was accepted")
	}
}

func TestCommands(t *testing.T) {
	answer := `{"error":0}`
	var asked command
	s := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if r.URL.Path != "/coauthoring/CommandService.ashx" {
			t.Errorf("asked %s", r.URL)
		}
		asked = command{}
		if err := json.NewDecoder(r.Body).Decode(&asked); err != nil {
			t.Error(err)
		}
		var c commandClaims
		if _, err := jwt.ParseWithClaims(asked.Token, &c, func(*jwt.Token) (any, error) { return []byte(secret), nil }); err != nil || c.C != asked.C || c.Key != asked.Key {
			t.Errorf("signed %+v, %v", c, err)
		}
		_, _ = io.WriteString(w, answer)
	}))
	defer s.Close()
	c, ctx := NewClient(s.URL, secret), context.Background()
	if err := c.Drop(ctx, "key", []string{"a", "b"}); err != nil || asked.C != "drop" || asked.Key != "key" || len(asked.Users) != 2 {
		t.Errorf("asked %+v, %v", asked, err)
	}
	if err := c.Report(ctx, "key"); err != nil || asked.C != "info" || asked.Key != "key" {
		t.Errorf("asked %+v, %v", asked, err)
	}
	// It says 200 even when it refuses.
	for text, want := range map[string][2]bool{`{"error":1}`: {true, true}, `{"error":4}`: {false, true}, `{"error":6}`: {false, false}, `<html>`: {false, false}} {
		answer = text
		err := c.ForceSave(ctx, "key")
		if err == nil || NotOpen(err) != want[0] || NothingToSave(err) != want[1] {
			t.Errorf("%s: %v", text, err)
		}
	}
	s.Close()
	if err := c.ForceSave(ctx, "key"); err == nil || NothingToSave(err) {
		t.Errorf("with nobody there: %v", err)
	}
}
