// Package ratelimit decides whether one more request fits a named limit.
//
// The algorithm is GCRA, the generic cell rate algorithm. Each (limit, key)
// pair keeps a single timestamp, its theoretical arrival time (TAT). With the
// emission interval T = 1/Rate, a request arriving at now is allowed when
//
//	max(TAT, now) + T - now <= Burst*T
//
// and TAT then becomes max(TAT, now) + T. That admits Burst requests at once
// and one more every T after that: the same as a token bucket holding Burst
// tokens refilled at Rate per second, which is what each backend used to keep
// in memory. The difference is that the whole state
// is one timestamp, so a store every backend shares can decide and update it
// in a single atomic statement (db.RateLimitStore), on one clock.
package ratelimit

import (
	"context"
	"errors"
	"fmt"
	"net/netip"
	"sync"
	"time"
)

// Rule is one named limit. Every route that uses the same Rule.Name draws
// from the same budget, so names must be unique per limit.
type Rule struct {
	Name  string
	Rate  float64 // requests per second, on average
	Burst int     // requests allowed at once
}

// Validate reports a rule no limiter can enforce.
func (r Rule) Validate() error {
	switch {
	case r.Name == "":
		return errors.New("rate limit without a name")
	case !(r.Rate > 0) || r.Rate > 1e6:
		return fmt.Errorf("rate limit %q: rate %v is not in (0, 1e6]", r.Name, r.Rate)
	case r.Burst < 1:
		return fmt.Errorf("rate limit %q: burst %d is below 1", r.Name, r.Burst)
	}
	return nil
}

// Interval is the emission interval T: the time one request costs.
func (r Rule) Interval() time.Duration {
	return time.Duration(float64(time.Second) / r.Rate)
}

// Tolerance is Burst*T: how far ahead of now TAT may run.
func (r Rule) Tolerance() time.Duration {
	return time.Duration(r.Burst) * r.Interval()
}

// ClientKey is what a limit per client address is counted under: the address,
// or its /64 network for IPv6. One household or server usually has a whole /64,
// so counting single IPv6 addresses would give one person 2^64 budgets.
func ClientKey(ip string) string {
	addr, err := netip.ParseAddr(ip)
	if err != nil {
		return ip
	}
	addr = addr.Unmap()
	if addr.Is4() {
		return addr.String()
	}
	prefix, err := addr.WithZone("").Prefix(64)
	if err != nil {
		return ip
	}
	return prefix.String()
}

// Decision is the answer for one request.
type Decision struct {
	Allowed bool
	// RetryAfter, for a refused request, is how long until a request with the
	// same key would be allowed, if nothing else is taken meanwhile.
	RetryAfter time.Duration
}

// Store decides requests against state it keeps per (rule name, key). Take
// counts the request when it allows it. A store error is not a decision:
// callers must not treat it as an allowance.
type Store interface {
	Take(ctx context.Context, rule Rule, key string) (Decision, error)
}

// Decide is GCRA for one request at now against tat, the stored theoretical
// arrival time (zero for none). It returns the decision and the TAT to store
// when the request is allowed. A Store keeps the state; this is the rule.
func Decide(rule Rule, tat, now time.Time) (Decision, time.Time) {
	t, tol := rule.Interval(), rule.Tolerance()
	start := tat
	if start.Before(now) {
		start = now
	}
	next := start.Add(t)
	if next.Sub(now) <= tol {
		return Decision{Allowed: true}, next
	}
	// Refused, so tat > now: a request is allowed again once
	// tat + T - now <= tol.
	return Decision{RetryAfter: tat.Add(t).Add(-tol).Sub(now)}, tat
}

// Memory is a Store inside one process: enough for limits against floods, not
// for limits on guessing, since each process would count on its own and a
// restart would forget. It is also the reference the shared store is tested
// against.
type Memory struct {
	mu    sync.Mutex
	tats  map[memoryKey]time.Time
	takes int
	// Now is the clock; tests may replace it before the first Take.
	Now func() time.Time
}

type memoryKey struct{ name, key string }

// NewMemory returns an empty in-process store on the system clock.
func NewMemory() *Memory {
	return &Memory{tats: make(map[memoryKey]time.Time), Now: time.Now}
}

// Take implements Store.
func (m *Memory) Take(_ context.Context, rule Rule, key string) (Decision, error) {
	if err := rule.Validate(); err != nil {
		return Decision{}, err
	}
	m.mu.Lock()
	defer m.mu.Unlock()
	now := m.Now()
	k := memoryKey{rule.Name, key}
	d, tat := Decide(rule, m.tats[k], now)
	if d.Allowed {
		m.tats[k] = tat
	}
	// Entries whose TAT has passed decide nothing; drop them now and then so
	// the map cannot grow without bound.
	if m.takes++; m.takes%4096 == 0 {
		for k, tat := range m.tats {
			if tat.Before(now) {
				delete(m.tats, k)
			}
		}
	}
	return d, nil
}
