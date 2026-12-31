package middleware

import (
	"context"
	"encoding/json"
	"errors"
	"net/http"
	"net/http/httptest"
	"sync/atomic"
	"testing"
	"time"

	"github.com/gin-gonic/gin"
	"github.com/google/uuid"

	"avikeep/internal/db"
	"avikeep/internal/ratelimit"
)

// The limiter's own behaviour, over stores that need no database. The store
// in the database, with several processes, is tested in internal/db.

// instance is one backend's engine with one limiter on GET /x.
func instance(store ratelimit.Store, name string, rps float64, burst int) *gin.Engine {
	gin.SetMode(gin.TestMode)
	limits := NewRateLimits(store, nil)
	r := gin.New()
	r.GET("/x", limits.Limit(name, rps, burst), func(c *gin.Context) { c.String(http.StatusOK, "ok") })
	return r
}

func get(r *gin.Engine, ip string) *httptest.ResponseRecorder {
	req := httptest.NewRequest(http.MethodGet, "/x", nil)
	req.RemoteAddr = ip + ":1234"
	w := httptest.NewRecorder()
	r.ServeHTTP(w, req)
	return w
}

// A budget is one budget however many instances serve it. Each instance used
// to keep its own count, so two instances let through twice the burst.
func TestInstancesShareOneBudget(t *testing.T) {
	store := ratelimit.NewMemory()
	a := instance(store, "x", 0.001, 5) // no refill within the test
	b := instance(store, "x", 0.001, 5)
	allowed := 0
	for i := 0; i < 20; i++ {
		r := a
		if i%2 == 1 {
			r = b
		}
		if get(r, "198.51.100.7").Code == http.StatusOK {
			allowed++
		}
	}
	if allowed != 5 {
		t.Fatalf("%d of 20 requests over two instances allowed, want the burst of 5", allowed)
	}
}

// failingStore cannot answer, like a database that is down.
type failingStore struct{ calls atomic.Int64 }

func (s *failingStore) Take(context.Context, ratelimit.Rule, string) (ratelimit.Decision, error) {
	s.calls.Add(1)
	return ratelimit.Decision{}, errors.New("connection refused")
}

func TestStoreFailureRefusesInsteadOfAllowing(t *testing.T) {
	store := &failingStore{}
	reached := false
	limits := NewRateLimits(store, nil)
	r := gin.New()
	r.GET("/x", limits.Limit("x", 100, 100), func(c *gin.Context) { reached = true })
	for i := 0; i < 3; i++ {
		w := get(r, "198.51.100.8")
		if w.Code != http.StatusServiceUnavailable {
			t.Fatalf("request %d with the store down: %d, want 503", i+1, w.Code)
		}
		var body map[string]any
		_ = json.Unmarshal(w.Body.Bytes(), &body)
		if body["code"] != "RATE_LIMIT_UNAVAILABLE" || w.Header().Get("Retry-After") != "5" {
			t.Fatalf("503 body %v, Retry-After %q", body, w.Header().Get("Retry-After"))
		}
	}
	if reached {
		t.Fatal("a request reached the handler although its limit could not be checked")
	}
	if store.calls.Load() != 3 {
		t.Fatalf("store asked %d times for 3 requests; a failure must not be cached as a decision", store.calls.Load())
	}
}

// countingStore refuses every request with a fixed wait.
type countingStore struct {
	calls atomic.Int64
	wait  time.Duration
}

func (s *countingStore) Take(context.Context, ratelimit.Rule, string) (ratelimit.Decision, error) {
	s.calls.Add(1)
	return ratelimit.Decision{RetryAfter: s.wait}, nil
}

// After the shared store refuses an address, the instance refuses it on its
// own until the announced time: a flood does not become one query per request.
func TestRefusalIsRememberedUntilRetryAfter(t *testing.T) {
	store := &countingStore{wait: time.Hour}
	r := instance(store, "x", 1, 1)
	for i := 0; i < 50; i++ {
		w := get(r, "198.51.100.9")
		if w.Code != http.StatusTooManyRequests {
			t.Fatalf("request %d: %d, want 429", i+1, w.Code)
		}
		if ra := w.Header().Get("Retry-After"); ra != "3600" && ra != "3599" {
			t.Fatalf("Retry-After %q, want about an hour", ra)
		}
	}
	if n := store.calls.Load(); n != 1 {
		t.Fatalf("store asked %d times during one refusal window, want 1", n)
	}
	// Another address is not affected by the first one's refusal.
	get(r, "198.51.100.10")
	if n := store.calls.Load(); n != 2 {
		t.Fatalf("a second address was answered from the first one's refusal (store calls %d)", n)
	}
}

func TestRetryAfterRoundsUp(t *testing.T) {
	r := instance(&countingStore{wait: 1500 * time.Millisecond}, "x", 1, 1)
	if ra := get(r, "198.51.100.11").Header().Get("Retry-After"); ra != "2" {
		t.Fatalf("Retry-After %q for 1.5s, want 2", ra)
	}
	r = instance(&countingStore{wait: time.Millisecond}, "y", 1, 1)
	if ra := get(r, "198.51.100.12").Header().Get("Retry-After"); ra != "1" {
		t.Fatalf("Retry-After %q for 1ms, want 1", ra)
	}
}

// Limits against floods stand in front of everything: they ask no database, and
// hold also when it is down.
func TestFloodsAreCountedInMemory(t *testing.T) {
	store := &failingStore{}
	limits := NewRateLimits(store, nil)
	r := gin.New()
	r.Use(limits.Flood("x", 0.001, 3, func(c *gin.Context) bool { return c.GetHeader("X-Skip") != "" }))
	r.GET("/x", func(c *gin.Context) { c.Status(http.StatusOK) })
	allowed := 0
	for range 10 {
		if get(r, "198.51.100.13").Code == http.StatusOK {
			allowed++
		}
	}
	if allowed != 3 || store.calls.Load() != 0 {
		t.Fatalf("%d of 10 allowed, want 3; store calls %d", allowed, store.calls.Load())
	}
	req := httptest.NewRequest(http.MethodGet, "/x", nil)
	req.RemoteAddr = "198.51.100.13:1234"
	req.Header.Set("X-Skip", "1")
	w := httptest.NewRecorder()
	if r.ServeHTTP(w, req); w.Code != http.StatusOK {
		t.Fatalf("a request that does not count: %d", w.Code)
	}
}

// Somebody signed in is counted as that person, not as their address.
func TestPeopleHaveBudgetsOfTheirOwn(t *testing.T) {
	limits := NewRateLimits(ratelimit.NewMemory(), nil)
	r := gin.New()
	r.Use(func(c *gin.Context) {
		if id, err := uuid.Parse(c.GetHeader("X-Person")); err == nil {
			c.Set(signedKey, &db.Signed{UserID: id})
		}
	})
	r.GET("/x", limits.Limit("x", 0.001, 2), func(c *gin.Context) { c.Status(http.StatusOK) })
	ask := func(person, ip string) int {
		req := httptest.NewRequest(http.MethodGet, "/x", nil)
		req.RemoteAddr = ip + ":1234"
		req.Header.Set("X-Person", person)
		w := httptest.NewRecorder()
		r.ServeHTTP(w, req)
		return w.Code
	}
	mia, tom := uuid.NewString(), uuid.NewString()
	for i, try := range []struct {
		person, ip string
		want       int
	}{
		{mia, "198.51.100.20", 200}, {mia, "198.51.100.21", 200}, {mia, "198.51.100.22", 429},
		{tom, "198.51.100.20", 200}, {tom, "198.51.100.20", 200}, {tom, "198.51.100.20", 429},
		{"", "198.51.100.20", 200}, {"", "198.51.100.20", 200}, {"", "198.51.100.20", 429}, {"", "198.51.100.21", 200},
	} {
		if got := ask(try.person, try.ip); got != try.want {
			t.Errorf("request %d: %d, want %d", i+1, got, try.want)
		}
	}
}

func TestEachNameIsCreatedOnce(t *testing.T) {
	limits := NewRateLimits(ratelimit.NewMemory(), nil)
	limits.Limit("x", 1, 1)
	defer func() {
		if recover() == nil {
			t.Fatal("a second limiter named x was created; two routes would share a budget by accident")
		}
	}()
	limits.Limit("x", 2, 2)
}

func TestALimitNeedsNumbers(t *testing.T) {
	defer func() {
		if recover() == nil {
			t.Fatal("a limiter that allows nothing was created")
		}
	}()
	NewRateLimits(ratelimit.NewMemory(), nil).Limit("x", 0, 0)
}
