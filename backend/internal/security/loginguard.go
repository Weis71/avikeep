// Package security provides protective controls for the authentication
// layer: failed-login tracking, conditional-captcha triggering,
// suspicious-activity alerting, and temporary lockouts.
//
// The counts are kept in the database, so failures add up over every server
// process and survive a restart.
package security

import (
	"context"
	"strings"
	"time"

	"avikeep/internal/ratelimit"
)

const (
	// CaptchaThreshold is the consecutive-failure count after which further
	// attempts need a solved captcha, where the server has a captcha service.
	CaptchaThreshold = 3
	// AlertThreshold is the consecutive-failure count on a *valid* account that
	// triggers a one-off "suspicious activity" email.
	AlertThreshold = 5
	// LockThreshold is the consecutive-failure count that ends a streak in a
	// lock.
	LockThreshold = 10
	// LockDuration is how long a lock holds.
	LockDuration = 15 * time.Minute
	// CounterTTL is how long a streak survives without new failures before it
	// is effectively reset (and then removed).
	CounterTTL = 30 * time.Minute
	// KnownFor is how long an address counts as one the person uses.
	KnownFor = 30 * 24 * time.Hour
)

// Counter is one streak of failures.
type Counter struct {
	Failures    int
	LockedUntil time.Time // zero when never locked in this streak
	LastSeen    time.Time
	Alerted     bool // ensures the AlertThreshold email fires only once per streak
}

// At returns the streak as it stands at now: once its lock has elapsed, or
// after CounterTTL without a failure, it starts on a clean slate.
func (c Counter) At(now time.Time) Counter {
	switch {
	case !c.LockedUntil.IsZero() && now.After(c.LockedUntil):
		return Counter{}
	case !c.LastSeen.IsZero() && now.Sub(c.LastSeen) > CounterTTL:
		return Counter{}
	}
	return c
}

// Locked reports whether now falls inside the streak's lock window.
func (c Counter) Locked(now time.Time) bool {
	return !c.LockedUntil.IsZero() && now.Before(c.LockedUntil)
}

// withFailure is the streak after one more failed attempt at now.
func (c Counter) withFailure(now time.Time) Counter {
	c.Failures++
	c.LastSeen = now
	if c.Failures >= LockThreshold {
		c.LockedUntil = now.Add(LockDuration)
	}
	return c
}

// Streaks are the failures that say something about one attempt. Each failure
// counts in all three.
type Streaks struct {
	Address Counter // from this address, whoever was tried
	Account Counter // at this account, from wherever
	Pair    Counter // at this account from this address
}

// Status says how the next attempt stands.
type Status struct {
	Failures       int           // the longest streak that counts here
	RequireCaptcha bool          // true once failures >= CaptchaThreshold
	Blocked        bool          // true while inside an active lock window
	RetryAfter     time.Duration // remaining lock time when Blocked
}

// statusAt judges the next attempt at now. known: the person has signed in from
// this address before (LoginGuard).
func statusAt(now time.Time, s Streaks, known bool) Status {
	address, account, pair := s.Address.At(now), s.Account.At(now), s.Pair.At(now)
	failures, locks := max(address.Failures, account.Failures), []Counter{address, account}
	if known {
		failures, locks = max(pair.Failures, account.Failures), []Counter{pair}
	}
	st := Status{Failures: failures, RequireCaptcha: failures >= CaptchaThreshold}
	for _, c := range locks {
		if c.Locked(now) {
			st.Blocked = true
			st.RetryAfter = max(st.RetryAfter, c.LockedUntil.Sub(now))
		}
	}
	return st
}

// failureAt counts one failed attempt. shouldAlert is true exactly once per
// streak of an account, at AlertThreshold.
func failureAt(now time.Time, s Streaks) (after Streaks, shouldAlert bool) {
	after = Streaks{
		Address: s.Address.At(now).withFailure(now),
		Account: s.Account.At(now).withFailure(now),
		Pair:    s.Pair.At(now).withFailure(now),
	}
	if after.Account.Failures >= AlertThreshold && !after.Account.Alerted {
		after.Account.Alerted = true
		shouldAlert = true
	}
	return after, shouldAlert
}

// SuspiciousEntry is one currently-elevated identifier, as reported by
// Snapshot: what the alerts in Administration are made of.
type SuspiciousEntry struct {
	Key         string    `json:"key"`  // the IP or (lowercased) email itself
	Kind        string    `json:"kind"` // "ip" | "email"
	Failures    int       `json:"failures"`
	Locked      bool      `json:"locked"`
	LockedUntil time.Time `json:"locked_until,omitzero"` // only while it is locked
}

// elevatedAt reports c as a SuspiciousEntry when, at now, it is at or above
// the captcha threshold or locked.
func elevatedAt(now time.Time, kind, key string, c Counter) (SuspiciousEntry, bool) {
	c = c.At(now)
	locked := c.Locked(now)
	if c.Failures < CaptchaThreshold && !locked {
		return SuspiciousEntry{}, false
	}
	e := SuspiciousEntry{Key: key, Kind: kind, Failures: c.Failures, Locked: locked}
	if locked {
		e.LockedUntil = c.LockedUntil
	}
	return e, true
}

// KeyedCounter is a stored streak with its identifier.
type KeyedCounter struct {
	Kind string // "ip" | "email"
	Key  string
	Counter
}

// CounterStore keeps the streaks where every server process sees them (db.DB).
// now is always the store's clock, so processes with different clocks still
// agree on when a lock ends.
type CounterStore interface {
	// LoginStreaks returns what is stored about an address and an account
	// (zero for nothing), and the store's clock.
	LoginStreaks(ctx context.Context, ip, email string) (now time.Time, s Streaks, err error)
	// ModifyLoginStreaks passes the streaks to fn and stores what it returns,
	// holding them against every other change meanwhile, so that concurrent
	// attempts in any number of processes all count. A streak with no failures
	// is removed.
	ModifyLoginStreaks(ctx context.Context, ip, email string, fn func(now time.Time, s Streaks) Streaks) error
	// DeleteLoginStreaks removes all three.
	DeleteLoginStreaks(ctx context.Context, ip, email string) error
	// ElevatedLoginCounters returns the streaks of addresses and of accounts
	// with at least minFailures failures or a lock that has not ended, and the
	// store's clock.
	ElevatedLoginCounters(ctx context.Context, minFailures int) (now time.Time, counters []KeyedCounter, err error)
	// SignedInFrom reports whether the person with this address signed in
	// from ip (as ratelimit.ClientKey writes it) within the given time.
	SignedInFrom(ctx context.Context, email, ip string, within time.Duration) (bool, error)
}

// LoginGuard slows down guessing. Ten failures from one address lock it for
// fifteen minutes, whoever it tries, and ten failures at one account lock that
// one from everywhere.
//
// Where a person signed in lately, neither holds for them: otherwise anybody who
// knows an email address could keep its owner out for good, and one colleague
// with a wrong password a whole office behind one address. There the streak at
// this account from this address counts, and it still ends after ten. Somebody
// else's sign-in from the same address does not end it, so a colleague cannot
// go on guessing by signing in themselves now and then.
//
// An error means that the state could not be read or written. Callers refuse
// the attempt then (Status) or carry on (the others); it never means "no
// failures".
type LoginGuard struct {
	store CounterStore
}

// NewLoginGuard returns a guard over store.
func NewLoginGuard(store CounterStore) *LoginGuard { return &LoginGuard{store: store} }

// Status reports how the next attempt stands. It does not record one.
func (g *LoginGuard) Status(ctx context.Context, ip, email string) (Status, error) {
	ip, email = ratelimit.ClientKey(ip), strings.ToLower(email)
	now, streaks, err := g.store.LoginStreaks(ctx, ip, email)
	if err != nil {
		return Status{}, err
	}
	st := statusAt(now, streaks, false)
	if st.Failures < CaptchaThreshold {
		return st, nil // nobody has to be known for that
	}
	known, err := g.store.SignedInFrom(ctx, email, ip, KnownFor)
	if err != nil {
		return Status{}, err
	}
	return statusAt(now, streaks, known), nil
}

// RecordFailure counts one failed attempt. It returns the account's failures
// and whether to send its owner the one warning of this streak.
func (g *LoginGuard) RecordFailure(ctx context.Context, ip, email string) (int, bool, error) {
	var failures int
	var shouldAlert bool
	err := g.store.ModifyLoginStreaks(ctx, ratelimit.ClientKey(ip), strings.ToLower(email), func(now time.Time, s Streaks) Streaks {
		s, shouldAlert = failureAt(now, s)
		failures = s.Account.Failures
		return s
	})
	if err != nil {
		return 0, false, err
	}
	return failures, shouldAlert, nil
}

// Reset forgets the failures after a successful sign-in: somebody who only
// mistyped starts over.
func (g *LoginGuard) Reset(ctx context.Context, ip, email string) error {
	return g.store.DeleteLoginStreaks(ctx, ratelimit.ClientKey(ip), strings.ToLower(email))
}

// Snapshot lists every address and account at or above the captcha threshold,
// for the alerts in Administration (internal/secalert).
func (g *LoginGuard) Snapshot(ctx context.Context) ([]SuspiciousEntry, error) {
	now, counters, err := g.store.ElevatedLoginCounters(ctx, CaptchaThreshold)
	if err != nil {
		return nil, err
	}
	var out []SuspiciousEntry
	for _, k := range counters {
		if e, ok := elevatedAt(now, k.Kind, k.Key, k.Counter); ok {
			out = append(out, e)
		}
	}
	return out, nil
}
