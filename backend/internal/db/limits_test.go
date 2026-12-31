package db_test

import (
	"fmt"
	"slices"
	"strings"
	"sync"
	"sync/atomic"
	"testing"
	"time"

	"github.com/google/uuid"

	"avikeep/internal/db"
	"avikeep/internal/ratelimit"
	"avikeep/internal/security"
)

// Several server processes on one database: each has its own store and guard
// and they share only the database.

func TestRateLimitIsSharedAndAtomic(t *testing.T) {
	w := newWorld(t)
	rule := ratelimit.Rule{Name: "race", Rate: 0.001, Burst: 20} // nothing refills meanwhile
	var allowed, refused atomic.Int64
	var wg sync.WaitGroup
	for range 12 {
		store := w.d.RateLimitStore()
		wg.Go(func() {
			for range 25 {
				d, err := store.Take(w.ctx, rule, "198.51.100.30")
				switch {
				case err != nil:
					t.Error(err)
				case d.Allowed:
					allowed.Add(1)
				default:
					refused.Add(1)
				}
			}
		})
	}
	wg.Wait()
	if allowed.Load() != 20 || refused.Load() != 280 {
		t.Errorf("%d allowed, %d refused; want 20 and 280", allowed.Load(), refused.Load())
	}
	// Other addresses and other limits have budgets of their own.
	for name, key := range map[string]string{"race": "198.51.100.31", "other": "198.51.100.30"} {
		if d, err := w.d.RateLimitStore().Take(w.ctx, ratelimit.Rule{Name: name, Rate: 0.001, Burst: 20}, key); err != nil || !d.Allowed {
			t.Errorf("%s for %s: %+v, %v", name, key, d, err)
		}
	}
}

func TestRateLimitRefills(t *testing.T) {
	w := newWorld(t)
	rule := ratelimit.Rule{Name: "refill", Rate: 1, Burst: 2}
	take := func() ratelimit.Decision {
		t.Helper()
		d, err := w.d.RateLimitStore().Take(w.ctx, rule, "k")
		w.ok(err)
		return d
	}
	if !take().Allowed || !take().Allowed {
		t.Fatal("the burst was refused")
	}
	if d := take(); d.Allowed || d.RetryAfter <= 0 || d.RetryAfter > time.Second {
		t.Fatalf("got %+v", d)
	}
	w.exec(`UPDATE rate_limit_buckets SET tat = tat - interval '1500 milliseconds'`) // as if that had passed
	if !take().Allowed {
		t.Error("refused after more than one interval")
	}
	if take().Allowed {
		t.Error("two requests for one and a half intervals")
	}
}

func TestSignInFailuresAreShared(t *testing.T) {
	w := newWorld(t)
	guards := []*security.LoginGuard{security.NewLoginGuard(w.d), security.NewLoginGuard(w.d)}
	const n = 40
	var alerts atomic.Int64
	var wg sync.WaitGroup
	for i := range n {
		wg.Go(func() { // four addresses, ten failures each, one account
			_, alert, err := guards[i%2].RecordFailure(w.ctx, fmt.Sprintf("203.0.113.%d", i%4), "Mia@Example.com")
			if err != nil {
				t.Error(err)
			}
			if alert {
				alerts.Add(1)
			}
		})
	}
	wg.Wait()
	if alerts.Load() != 1 {
		t.Errorf("%d warnings, want one", alerts.Load())
	}
	st, err := guards[0].Status(w.ctx, "192.0.2.1", "mia@example.com")
	w.ok(err)
	if st.Failures != n || !st.Blocked {
		t.Errorf("the account from another address: %+v", st)
	}
	st, err = guards[1].Status(w.ctx, "203.0.113.2", "tom@example.com")
	w.ok(err)
	if st.Failures != n/4 || !st.Blocked {
		t.Errorf("the address for another account: %+v", st)
	}
	snap, err := guards[1].Snapshot(w.ctx)
	w.ok(err)
	if len(snap) != 5 {
		t.Errorf("%d entries, want the account and four addresses", len(snap))
	}
	w.ok(guards[0].Reset(w.ctx, "203.0.113.2", "mia@example.com"))
	st, err = guards[1].Status(w.ctx, "203.0.113.2", "mia@example.com")
	w.ok(err)
	if st.Failures != 0 || st.Blocked {
		t.Errorf("after a sign-in: %+v", st)
	}
}

// The lock of an account does not hold where its owner signs in from, and what
// others do there is not held against them.
func TestKnownAddressesAreNotLockedOut(t *testing.T) {
	w := newWorld(t)
	mia := w.member("mia")
	at := func(ip string, age time.Duration) {
		w.ok(db.RecordAt(w.ctx, w.d, db.Actor{ID: mia.ID, Email: mia.Email, IP: ip}, db.Event{Action: "signin.success"}, time.Now().Add(-age)))
	}
	at("192.0.2.9", 40*24*time.Hour) // too long ago
	at("192.0.2.44", 29*24*time.Hour)
	at("2001:db8:5:5::77", time.Hour)
	guard := security.NewLoginGuard(w.d)
	for i := range security.LockThreshold {
		_, _, err := guard.RecordFailure(w.ctx, fmt.Sprintf("203.0.113.%d", i), "Mia@example.com")
		w.ok(err)
	}
	for ip, blocked := range map[string]bool{
		"192.0.2.44": false, "2001:db8:5:5:ffff::1": false, // the same home network
		"192.0.2.9": true, "192.0.2.45": true, "2001:db8:5:6::77": true,
	} {
		st, err := guard.Status(w.ctx, ip, "mia@example.com")
		w.ok(err)
		if st.Blocked != blocked {
			t.Errorf("from %s: blocked %v, want %v", ip, st.Blocked, blocked)
		}
	}

	blocked := func(who string) bool {
		t.Helper()
		st, err := guard.Status(w.ctx, "192.0.2.44", who)
		w.ok(err)
		return st.Blocked
	}
	for range security.LockThreshold {
		_, _, err := guard.RecordFailure(w.ctx, "192.0.2.44", "tom@example.com")
		w.ok(err)
	}
	if blocked("mia@example.com") || !blocked("tom@example.com") {
		t.Error("ten wrong passwords of a colleague: who is locked out is wrong")
	}
	for range security.LockThreshold {
		_, _, err := guard.RecordFailure(w.ctx, "192.0.2.44", "mia@example.com")
		w.ok(err)
	}
	if !blocked("mia@example.com") {
		t.Error("ten tries at a known person's account from their own address do not end")
	}
	w.ok(guard.Reset(w.ctx, "192.0.2.44", "tom@example.com"))
	if !blocked("mia@example.com") {
		t.Error("a colleague's sign-in gave ten more tries")
	}
}

func TestPruningKeepsWhatStillCounts(t *testing.T) {
	w := newWorld(t)
	for _, key := range []string{"old", "new"} {
		_, err := w.d.RateLimitStore().Take(w.ctx, ratelimit.Rule{Name: "prune", Rate: 1, Burst: 1}, key)
		w.ok(err)
	}
	w.exec(`UPDATE rate_limit_buckets SET tat = now() - interval '2 minutes' WHERE key = 'old'`)
	guard := security.NewLoginGuard(w.d)
	for _, who := range []string{"stale", "fresh"} {
		_, _, err := guard.RecordFailure(w.ctx, who+"-ip", who+"@example.com")
		w.ok(err)
	}
	w.exec(`UPDATE login_failures SET last_seen = now() - interval '31 minutes' WHERE key LIKE 'stale%'`)
	windows, streaks, err := w.d.PruneLimitState(w.ctx, security.CounterTTL)
	w.ok(err)
	if windows != 1 || streaks != 3 {
		t.Errorf("pruned %d windows and %d streaks", windows, streaks)
	}
	left := value[[]string](w, `SELECT array_agg(key ORDER BY key) FROM (SELECT key FROM rate_limit_buckets UNION ALL SELECT key FROM login_failures) x`)
	if !slices.Equal(left, []string{"fresh-ip", "fresh@example.com", "fresh@example.com fresh-ip", "new"}) {
		t.Errorf("left: %v", left)
	}
}

func TestAIQuotaAndConversations(t *testing.T) {
	w := newWorld(t)
	mia, tom := w.member("mia"), w.member("tom")
	var allowed atomic.Int64
	var wg sync.WaitGroup
	for range 20 {
		wg.Go(func() {
			_, ok, err := w.d.TryIncrementAITurns(w.ctx, mia.ID, 5)
			if err != nil {
				t.Error(err)
			}
			if ok {
				allowed.Add(1)
			}
		})
	}
	wg.Wait()
	if allowed.Load() != 5 {
		t.Errorf("%d allowed of 5", allowed.Load())
	}
	if n, err := w.d.AITurnsToday(w.ctx, mia.ID); err != nil || n != 5 {
		t.Errorf("%d turns, %v", n, err)
	}
	if n, err := w.d.AITurnsToday(w.ctx, tom.ID); err != nil || n != 0 {
		t.Errorf("%d for somebody else, %v", n, err)
	}
	w.ok(w.d.AddAITokens(w.ctx, mia.ID, 10, 20))
	w.ok(w.d.RecordAIModelUsage(w.ctx, mia.ID, "m", "xwork", 10, 20, 5, false))
	w.ok(w.d.RecordAIModelUsage(w.ctx, tom.ID, "m", "xwork", 1, 2, 0, true))
	if u, err := w.d.AIModelUsageSince(w.ctx, time.Now().AddDate(0, 0, -1)); err != nil || len(u) != 1 || u[0].Turns != 2 || u[0].FailedTurns != 1 || u[0].OutputTokens != 22 {
		t.Errorf("got %+v, %v", u, err)
	}

	id := uuid.New()
	save := func(who db.Actor, body string, expect int) (int, error) {
		return w.d.SaveAIConversation(w.ctx, id, who.ID, "2.title", body, expect, 1)
	}
	rev, err := save(mia, "one", 0)
	w.ok(err)
	if _, err := save(tom, "x", 0); err != db.ErrNotFound {
		t.Errorf("somebody else's id: %v", err)
	}
	if _, err := save(tom, "x", rev); err != db.ErrNotFound {
		t.Errorf("somebody else's conversation: %v", err)
	}
	if now, err := save(mia, "late", 0); err != db.ErrRevisionConflict || now != rev {
		t.Errorf("made twice: %d, %v", now, err)
	}
	rev2, err := save(mia, "two!", rev)
	w.ok(err)
	if now, err := save(mia, "stale", rev); err != db.ErrRevisionConflict || now != rev2 {
		t.Errorf("a stale save: %d, %v", now, err)
	}
	w.ok(w.d.PatchAIConversation(w.ctx, id, mia.ID, ptr("2.longer title"), ptr(true)))
	c, err := w.d.GetAIConversation(w.ctx, id, mia.ID)
	w.ok(err)
	if c.BodyEnc != "two!" || !c.Pinned || c.Revision != rev2 || c.SizeBytes != int64(len("2.longer title"+"two!")) {
		t.Errorf("got %+v", c)
	}
	w.fails(db.ErrNotFound, w.d.PatchAIConversation(w.ctx, id, tom.ID, nil, ptr(false)))
	w.fails(db.ErrNotFound, w.d.DeleteAIConversation(w.ctx, id, tom.ID))

	// They take space of the person's own storage, and only so many fit.
	counted := func(want int64) {
		t.Helper()
		if used := w.used(mia); used != want {
			t.Errorf("uses %d bytes, want %d", used, want)
		}
		if in, err := w.d.GetInsights(w.ctx, mia, w.personal(mia)); err != nil || in.ConversationSize != want {
			t.Errorf("shown as %+v, %v", in, err)
		}
		w.consistent()
	}
	counted(c.SizeBytes)
	another := uuid.New()
	if _, err := w.d.SaveAIConversation(w.ctx, another, mia.ID, "2.title", "one too many", 0, 1); err != db.ErrTooMany {
		t.Errorf("more than fit: %v", err)
	}
	w.exec(`UPDATE spaces SET quota_bytes = $2 WHERE owner_id = $1`, mia.ID, c.SizeBytes+10)
	if _, err := save(mia, strings.Repeat("x", 100), rev2); err != db.ErrQuota {
		t.Errorf("larger than there is room: %v", err)
	}
	if _, err := w.d.SaveAIConversation(w.ctx, another, mia.ID, "2.title", "another one", 0, 2); err != db.ErrQuota {
		t.Errorf("a new one without room: %v", err)
	}
	counted(c.SizeBytes)
	_, err = save(mia, "x", rev2)
	w.ok(err)
	counted(int64(len("2.title" + "x")))
	w.ok(w.d.DeleteAIConversation(w.ctx, id, mia.ID))
	counted(0)
}
