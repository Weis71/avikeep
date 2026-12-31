package security

import (
	"context"
	"errors"
	"fmt"
	"sync"
	"testing"
	"time"
)

var t0 = time.Date(2026, 12, 7, 12, 0, 0, 0, time.UTC)

// fakeStore is a CounterStore on a clock the test moves. It is what the
// database does, minus the database: the guard's own logic is under test here
// (internal/db/limits_test.go runs it against Postgres).
type fakeStore struct {
	mu    sync.Mutex
	now   time.Time
	rows  map[[2]string]Counter
	known map[string]string // account → an address its owner uses
	fail  error
}

func (s *fakeStore) SignedInFrom(_ context.Context, email, ip string, _ time.Duration) (bool, error) {
	return s.known[email] == ip && ip != "", s.fail
}

func newFakeStore() *fakeStore {
	return &fakeStore{now: t0, rows: map[[2]string]Counter{}}
}

// streakKeys are where the streaks of an attempt stand.
func streakKeys(ip, email string) (address, account, pair [2]string) {
	return [2]string{"ip", ip}, [2]string{"email", email}, [2]string{"pair", email + " " + ip}
}

func (s *fakeStore) read(ip, email string) Streaks {
	address, account, pair := streakKeys(ip, email)
	return Streaks{Address: s.rows[address], Account: s.rows[account], Pair: s.rows[pair]}
}

func (s *fakeStore) LoginStreaks(_ context.Context, ip, email string) (time.Time, Streaks, error) {
	s.mu.Lock()
	defer s.mu.Unlock()
	if s.fail != nil {
		return time.Time{}, Streaks{}, s.fail
	}
	return s.now, s.read(ip, email), nil
}

func (s *fakeStore) ModifyLoginStreaks(_ context.Context, ip, email string, fn func(time.Time, Streaks) Streaks) error {
	s.mu.Lock()
	defer s.mu.Unlock()
	if s.fail != nil {
		return s.fail
	}
	after := fn(s.now, s.read(ip, email))
	address, account, pair := streakKeys(ip, email)
	for k, c := range map[[2]string]Counter{address: after.Address, account: after.Account, pair: after.Pair} {
		if c.Failures <= 0 {
			delete(s.rows, k)
		} else {
			s.rows[k] = c
		}
	}
	return nil
}

func (s *fakeStore) DeleteLoginStreaks(_ context.Context, ip, email string) error {
	s.mu.Lock()
	defer s.mu.Unlock()
	if s.fail != nil {
		return s.fail
	}
	address, account, pair := streakKeys(ip, email)
	for _, k := range [][2]string{address, account, pair} {
		delete(s.rows, k)
	}
	return nil
}

func (s *fakeStore) ElevatedLoginCounters(_ context.Context, minFailures int) (time.Time, []KeyedCounter, error) {
	s.mu.Lock()
	defer s.mu.Unlock()
	if s.fail != nil {
		return time.Time{}, nil, s.fail
	}
	var out []KeyedCounter
	for k, c := range s.rows {
		if k[0] != "pair" && (c.Failures >= minFailures || c.Locked(s.now)) {
			out = append(out, KeyedCounter{Kind: k[0], Key: k[1], Counter: c})
		}
	}
	return s.now, out, nil
}

func status(t *testing.T, g *LoginGuard, ip, email string) Status {
	t.Helper()
	st, err := g.Status(context.Background(), ip, email)
	if err != nil {
		t.Fatalf("Status: %v", err)
	}
	return st
}

func fail(t *testing.T, g *LoginGuard, ip, email string) (int, bool) {
	t.Helper()
	n, alert, err := g.RecordFailure(context.Background(), ip, email)
	if err != nil {
		t.Fatalf("RecordFailure: %v", err)
	}
	return n, alert
}

func TestCaptchaAlertAndLockThresholds(t *testing.T) {
	s := newFakeStore()
	g := NewLoginGuard(s)
	alerts := 0
	for i := 1; i <= LockThreshold; i++ {
		n, alert := fail(t, g, "198.51.100.1", "Victim@Example.com")
		if n != i {
			t.Fatalf("failure %d: email count %d", i, n)
		}
		if alert {
			alerts++
			if i != AlertThreshold {
				t.Fatalf("alert at failure %d, want %d", i, AlertThreshold)
			}
		}
		st := status(t, g, "198.51.100.1", "victim@example.com")
		if st.Failures != i || st.RequireCaptcha != (i >= CaptchaThreshold) || st.Blocked != (i >= LockThreshold) {
			t.Fatalf("after %d failures: %+v", i, st)
		}
	}
	if alerts != 1 {
		t.Fatalf("%d alerts in one streak, want 1", alerts)
	}
	st := status(t, g, "198.51.100.1", "victim@example.com")
	if st.RetryAfter != LockDuration {
		t.Fatalf("RetryAfter %v, want %v", st.RetryAfter, LockDuration)
	}

	// The lock holds until it ends, then the identifier starts over: no
	// captcha, no lock, and a new streak may alert again.
	s.now = t0.Add(LockDuration - time.Nanosecond)
	if st := status(t, g, "198.51.100.1", "victim@example.com"); !st.Blocked || st.RetryAfter != time.Nanosecond {
		t.Fatalf("1ns before the lock ends: %+v", st)
	}
	s.now = t0.Add(LockDuration + time.Nanosecond)
	if st := status(t, g, "198.51.100.1", "victim@example.com"); st.Blocked || st.RequireCaptcha || st.Failures != 0 {
		t.Fatalf("after the lock ended: %+v", st)
	}
	alerts = 0
	for i := 1; i <= AlertThreshold; i++ {
		if _, alert := fail(t, g, "198.51.100.1", "victim@example.com"); alert {
			alerts++
		}
	}
	if alerts != 1 {
		t.Fatalf("new streak: %d alerts, want 1", alerts)
	}
}

func TestQuietStreakStartsOver(t *testing.T) {
	s := newFakeStore()
	g := NewLoginGuard(s)
	for i := 0; i < CaptchaThreshold; i++ {
		fail(t, g, "198.51.100.2", "a@example.com")
	}
	s.now = t0.Add(CounterTTL)
	if st := status(t, g, "198.51.100.2", "a@example.com"); !st.RequireCaptcha {
		t.Fatalf("at exactly the TTL the streak still counts: %+v", st)
	}
	s.now = t0.Add(CounterTTL + time.Nanosecond)
	if st := status(t, g, "198.51.100.2", "a@example.com"); st.Failures != 0 {
		t.Fatalf("after the TTL: %+v", st)
	}
	if n, _ := fail(t, g, "198.51.100.2", "a@example.com"); n != 1 {
		t.Fatalf("first failure after the TTL counted as %d", n)
	}
}

func TestIPAndEmailAreTrackedIndependently(t *testing.T) {
	s := newFakeStore()
	g := NewLoginGuard(s)
	// One email from ten addresses: the email locks, a fresh address does not
	// get around it, and the addresses themselves stay usable for others.
	for i := 0; i < LockThreshold; i++ {
		fail(t, g, fmt.Sprintf("203.0.113.%d", i+1), "target@example.com")
	}
	if st := status(t, g, "203.0.113.200", "target@example.com"); !st.Blocked {
		t.Fatalf("email lock bypassed from a new address: %+v", st)
	}
	if st := status(t, g, "203.0.113.1", "someone-else@example.com"); st.Blocked || st.Failures != 1 {
		t.Fatalf("address with one failure: %+v", st)
	}
	// One address against ten emails: the address locks for every email.
	for i := 0; i < LockThreshold; i++ {
		fail(t, g, "192.0.2.9", fmt.Sprintf("user%d@example.com", i))
	}
	if st := status(t, g, "192.0.2.9", "fresh@example.com"); !st.Blocked {
		t.Fatalf("address lock bypassed with a new email: %+v", st)
	}
}

func TestResetAndSnapshot(t *testing.T) {
	s := newFakeStore()
	g := NewLoginGuard(s)
	for i := 0; i < LockThreshold; i++ {
		fail(t, g, "192.0.2.1", "locked@example.com")
	}
	for i := 0; i < CaptchaThreshold; i++ {
		fail(t, g, "192.0.2.2", "warm@example.com")
	}
	fail(t, g, "192.0.2.3", "cold@example.com")

	snap, err := g.Snapshot(context.Background())
	if err != nil {
		t.Fatal(err)
	}
	got := map[string]SuspiciousEntry{}
	for _, e := range snap {
		got[e.Kind+" "+e.Key] = e
	}
	if len(got) != 4 {
		t.Fatalf("snapshot %v, want the locked and the captcha-level pairs only", snap)
	}
	if e := got["ip 192.0.2.1"]; !e.Locked || e.Failures != LockThreshold || !e.LockedUntil.Equal(t0.Add(LockDuration)) {
		t.Fatalf("locked ip entry %+v", e)
	}
	if e := got["email warm@example.com"]; e.Locked || e.Failures != CaptchaThreshold {
		t.Fatalf("captcha-level email entry %+v", e)
	}

	if err := g.Reset(context.Background(), "192.0.2.1", "LOCKED@example.com"); err != nil {
		t.Fatal(err)
	}
	if st := status(t, g, "192.0.2.1", "locked@example.com"); st.Blocked || st.Failures != 0 {
		t.Fatalf("after Reset: %+v", st)
	}

	// Streaks that no longer count are not reported, even before cleanup
	// removes them.
	s.now = t0.Add(CounterTTL + time.Second)
	if snap, _ := g.Snapshot(context.Background()); len(snap) != 0 {
		t.Fatalf("stale streaks reported: %v", snap)
	}
}

func TestStoreErrorsAreReturnedNotHidden(t *testing.T) {
	s := newFakeStore()
	s.fail = errors.New("connection refused")
	g := NewLoginGuard(s)
	ctx := context.Background()
	if _, err := g.Status(ctx, "192.0.2.1", "a@example.com"); err == nil {
		t.Error("Status hid a store error")
	}
	if _, _, err := g.RecordFailure(ctx, "192.0.2.1", "a@example.com"); err == nil {
		t.Error("RecordFailure hid a store error")
	}
	if err := g.Reset(ctx, "192.0.2.1", "a@example.com"); err == nil {
		t.Error("Reset hid a store error")
	}
	if _, err := g.Snapshot(ctx); err == nil {
		t.Error("Snapshot hid a store error")
	}
}

// Anybody who knows an address can make ten wrong guesses. Its owner still gets
// in from where they usually are, with a streak of their own.
func TestAStrangerCannotLockThePersonOut(t *testing.T) {
	s := newFakeStore()
	s.known = map[string]string{"mia@example.com": "192.0.2.44"}
	g := NewLoginGuard(s)
	for i := 0; i < LockThreshold+5; i++ {
		fail(t, g, fmt.Sprintf("203.0.113.%d", i+1), "Mia@example.com")
	}
	if st := status(t, g, "198.51.100.1", "mia@example.com"); !st.Blocked {
		t.Fatalf("an unknown address after %d failures: %+v", LockThreshold+5, st)
	}
	st := status(t, g, "192.0.2.44", "Mia@example.com")
	if st.Blocked || !st.RequireCaptcha {
		t.Fatalf("the person's own address: %+v, want open with a captcha", st)
	}
	// The address is no way around the limit: this account has ten tries from
	// there too.
	for i := 0; i < LockThreshold; i++ {
		fail(t, g, "192.0.2.44", "mia@example.com")
	}
	if st := status(t, g, "192.0.2.44", "mia@example.com"); !st.Blocked || st.RetryAfter != LockDuration {
		t.Fatalf("after %d failures from the known address: %+v", LockThreshold, st)
	}
}

// An office has one address. What one person there does wrong is not held
// against the others, and they are no help to somebody who guesses.
func TestOneColleagueCannotLockTheOfficeOut(t *testing.T) {
	const office = "192.0.2.44"
	s := newFakeStore()
	s.known = map[string]string{"mia@example.com": office, "tom@example.com": office}
	g := NewLoginGuard(s)
	for i := 0; i < LockThreshold; i++ {
		fail(t, g, office, "tom@example.com")
	}
	if st := status(t, g, office, "tom@example.com"); !st.Blocked {
		t.Fatalf("Tom after %d failures: %+v", LockThreshold, st)
	}
	if st := status(t, g, office, "Mia@example.com"); st.Blocked || st.RequireCaptcha || st.Failures != 0 {
		t.Fatalf("Mia, who did nothing: %+v", st)
	}
	// Who never signed in there is judged by the address.
	if st := status(t, g, office, "new@example.com"); !st.Blocked {
		t.Fatalf("a stranger at that address: %+v", st)
	}
	// Mia signs in. That does not give anybody ten more tries at Tom's account.
	if err := g.Reset(context.Background(), office, "mia@example.com"); err != nil {
		t.Fatal(err)
	}
	if st := status(t, g, office, "tom@example.com"); !st.Blocked {
		t.Fatalf("Tom's account after somebody else signed in: %+v", st)
	}
	s.now = t0.Add(LockDuration + time.Nanosecond)
	if st := status(t, g, office, "tom@example.com"); st.Blocked || st.Failures != 0 {
		t.Fatalf("Tom's account after the lock: %+v", st)
	}
}

// One household has a whole IPv6 network, so it is counted as one.
func TestIPv6NetworksShareAStreak(t *testing.T) {
	g := NewLoginGuard(newFakeStore())
	for i := 0; i < LockThreshold; i++ {
		fail(t, g, fmt.Sprintf("2001:db8:7:7::%x", i+1), fmt.Sprintf("user%d@example.com", i))
	}
	if st := status(t, g, "2001:db8:7:7:1234::1", "fresh@example.com"); !st.Blocked {
		t.Fatalf("another address of the same network: %+v", st)
	}
	if st := status(t, g, "2001:db8:7:8::1", "fresh@example.com"); st.Blocked {
		t.Fatalf("another network: %+v", st)
	}
}
