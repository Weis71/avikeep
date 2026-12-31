package ratelimit

import (
	"context"
	"math"
	"math/rand"
	"sync"
	"sync/atomic"
	"testing"
	"time"

	"golang.org/x/time/rate"
)

var t0 = time.Date(2026, 12, 7, 12, 0, 0, 0, time.UTC)

// clock is a Memory store on a clock the test moves.
func clocked() (*Memory, *time.Time) {
	m := NewMemory()
	now := t0
	m.Now = func() time.Time { return now }
	return m, &now
}

func take(t *testing.T, m *Memory, r Rule, key string) Decision {
	t.Helper()
	d, err := m.Take(context.Background(), r, key)
	if err != nil {
		t.Fatalf("Take: %v", err)
	}
	return d
}

func TestBurstThenOnePerInterval(t *testing.T) {
	m, now := clocked()
	r := Rule{Name: "x", Rate: 1, Burst: 3}
	for i := 0; i < 3; i++ {
		if d := take(t, m, r, "a"); !d.Allowed {
			t.Fatalf("request %d of the burst refused", i+1)
		}
	}
	d := take(t, m, r, "a")
	if d.Allowed {
		t.Fatal("request past the burst allowed")
	}
	if d.RetryAfter != time.Second {
		t.Fatalf("RetryAfter = %v, want 1s", d.RetryAfter)
	}
	// Just before the retry time: still refused, and a refusal costs nothing.
	*now = t0.Add(time.Second - time.Millisecond)
	if d := take(t, m, r, "a"); d.Allowed || d.RetryAfter != time.Millisecond {
		t.Fatalf("at 999ms: %+v, want refused with 1ms left", d)
	}
	*now = t0.Add(time.Second)
	if d := take(t, m, r, "a"); !d.Allowed {
		t.Fatal("refused once the interval passed")
	}
	if d := take(t, m, r, "a"); d.Allowed {
		t.Fatal("two requests allowed for one interval")
	}
	// A long quiet spell refills the burst, and no more than the burst.
	*now = t0.Add(time.Hour)
	allowed := 0
	for i := 0; i < 10; i++ {
		if take(t, m, r, "a").Allowed {
			allowed++
		}
	}
	if allowed != 3 {
		t.Fatalf("after an hour idle: %d allowed at once, want the burst of 3", allowed)
	}
}

func TestFractionalRate(t *testing.T) {
	// main.go's slowest limiter: 0.15 per second, burst 6.
	m, now := clocked()
	r := Rule{Name: "vault.pin", Rate: 0.15, Burst: 6}
	for i := 0; i < 6; i++ {
		if !take(t, m, r, "a").Allowed {
			t.Fatalf("request %d of the burst refused", i+1)
		}
	}
	d := take(t, m, r, "a")
	if d.Allowed {
		t.Fatal("7th request allowed")
	}
	if want := r.Interval(); d.RetryAfter != want {
		t.Fatalf("RetryAfter = %v, want one interval (%v)", d.RetryAfter, want)
	}
	*now = t0.Add(d.RetryAfter)
	if !take(t, m, r, "a").Allowed {
		t.Fatal("refused at the announced retry time")
	}
}

func TestNamesAndKeysAreSeparateBudgets(t *testing.T) {
	m, _ := clocked()
	a := Rule{Name: "a", Rate: 1, Burst: 1}
	b := Rule{Name: "b", Rate: 1, Burst: 1}
	if !take(t, m, a, "k").Allowed || take(t, m, a, "k").Allowed {
		t.Fatal("rule a, key k: want one allowed, then refused")
	}
	if !take(t, m, a, "other").Allowed {
		t.Fatal("another key of the same rule was refused")
	}
	if !take(t, m, b, "k").Allowed {
		t.Fatal("the same key under another rule was refused")
	}
}

func TestValidate(t *testing.T) {
	for _, r := range []Rule{
		{Name: "", Rate: 1, Burst: 1},
		{Name: "x", Rate: 0, Burst: 1},
		{Name: "x", Rate: -1, Burst: 1},
		{Name: "x", Rate: math.NaN(), Burst: 1},
		{Name: "x", Rate: math.Inf(1), Burst: 1},
		{Name: "x", Rate: 1, Burst: 0},
	} {
		if r.Validate() == nil {
			t.Errorf("%+v accepted", r)
		}
		if _, err := NewMemory().Take(context.Background(), r, "k"); err == nil {
			t.Errorf("Take with %+v did not fail", r)
		}
	}
	if err := (Rule{Name: "x", Rate: 0.15, Burst: 6}).Validate(); err != nil {
		t.Errorf("valid rule refused: %v", err)
	}
}

// The limits did not change when they moved out of memory: for every rule in
// main.go's shape, GCRA makes the same decision as the token bucket each
// backend used before (golang.org/x/time/rate), request by request.
func TestSameDecisionsAsTheTokenBucketItReplaces(t *testing.T) {
	rules := []Rule{
		{Name: "global", Rate: 5, Burst: 10},
		{Name: "auth.register", Rate: 1, Burst: 5},
		{Name: "content", Rate: 30, Burst: 120},
		{Name: "vault.pin", Rate: 0.15, Burst: 6},
		{Name: "org.export", Rate: 0.2, Burst: 3},
	}
	rng := rand.New(rand.NewSource(7))
	for _, r := range rules {
		bucket := rate.NewLimiter(rate.Limit(r.Rate), r.Burst)
		var tat time.Time
		now := t0
		allowed, mismatches := 0, 0
		for i := 0; i < 20000; i++ {
			// Mostly rapid requests (under a third of an interval apart) with
			// pauses of up to four intervals: on average about 1.4 times the
			// rate, so every rule's burst runs out, refills and runs out
			// again. Nanosecond resolution, so no arrival sits exactly on a
			// boundary where float rounding in the old bucket could decide.
			gap := time.Duration(rng.Int63n(int64(r.Interval()) / 3))
			if rng.Intn(10) < 3 {
				gap = time.Duration(rng.Int63n(int64(r.Interval()) * 4))
			}
			now = now.Add(gap)
			d, next := Decide(r, tat, now)
			if d.Allowed {
				tat = next
				allowed++
			}
			if d.Allowed != bucket.AllowN(now, 1) {
				mismatches++
			}
		}
		if mismatches != 0 {
			t.Errorf("%s: %d of 20000 decisions differ from the token bucket", r.Name, mismatches)
		}
		if allowed < 1000 || allowed > 19000 {
			t.Errorf("%s: %d of 20000 allowed; the sequence does not exercise the limit", r.Name, allowed)
		}
	}
}

func TestMemoryIsAtomicUnderConcurrency(t *testing.T) {
	m, _ := clocked() // a frozen clock: nothing refills
	r := Rule{Name: "x", Rate: 1, Burst: 25}
	var allowed atomic.Int64
	var wg sync.WaitGroup
	for g := 0; g < 50; g++ {
		wg.Add(1)
		go func() {
			defer wg.Done()
			for i := 0; i < 20; i++ {
				if d, _ := m.Take(context.Background(), r, "k"); d.Allowed {
					allowed.Add(1)
				}
			}
		}()
	}
	wg.Wait()
	if allowed.Load() != 25 {
		t.Fatalf("%d of 1000 concurrent requests allowed, want exactly the burst of 25", allowed.Load())
	}
}

func TestClientKey(t *testing.T) {
	for ip, want := range map[string]string{
		"203.0.113.7":         "203.0.113.7",
		"::ffff:203.0.113.7":  "203.0.113.7",
		"2001:db8:1:2:3::9":   "2001:db8:1:2::/64",
		"2001:db8:1:2:ffff::": "2001:db8:1:2::/64",
		"2001:db8:1:3::9":     "2001:db8:1:3::/64",
		"fe80::1%eth0":        "fe80::/64",
		"":                    "",
		"garbage":             "garbage",
	} {
		if got := ClientKey(ip); got != want {
			t.Errorf("ClientKey(%q) = %q, want %q", ip, got, want)
		}
	}
}
