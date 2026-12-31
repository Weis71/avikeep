package servicestatus

import (
	"context"
	"errors"
	"sync"
	"sync/atomic"
	"testing"
	"time"

	"avikeep/internal/db"
)

type fakeRecorder struct {
	mu      sync.Mutex
	rounds  [][]db.HealthSample
	prunes  int
	pruneTo time.Duration
}

func (f *fakeRecorder) RecordHealthSamples(_ context.Context, s []db.HealthSample) error {
	f.mu.Lock()
	defer f.mu.Unlock()
	f.rounds = append(f.rounds, s)
	return nil
}

func (f *fakeRecorder) PruneHealthSamples(_ context.Context, olderThan time.Duration) (int64, error) {
	f.mu.Lock()
	defer f.mu.Unlock()
	f.prunes++
	f.pruneTo = olderThan
	return 0, nil
}

func check(id string, slowAfter time.Duration, probe func(context.Context) error) Check {
	return Check{ID: id, Timeout: 200 * time.Millisecond, SlowAfter: slowAfter, Probe: probe}
}

func TestProbeStates(t *testing.T) {
	m := New([]Check{
		check("ok", time.Second, func(context.Context) error { return nil }),
		check("slow", 10*time.Millisecond, func(context.Context) error { time.Sleep(40 * time.Millisecond); return nil }),
		check("broken", time.Second, func(context.Context) error { return errors.New("refused") }),
		check("hangs", time.Second, func(ctx context.Context) error { <-ctx.Done(); return ctx.Err() }),
		check("panics", time.Second, func(context.Context) error { panic("boom") }),
	}, &fakeRecorder{}, time.Minute, time.Second)

	got := m.Run(context.Background())
	want := map[string]string{"ok": Operational, "slow": Degraded, "broken": Outage, "hangs": Outage, "panics": Outage}
	if len(got) != len(want) {
		t.Fatalf("got %d results, want %d", len(got), len(want))
	}
	for i, id := range []string{"ok", "slow", "broken", "hangs", "panics"} {
		if got[i].ID != id {
			t.Errorf("result %d is %q, want %q (display order must be kept)", i, got[i].ID, id)
		}
		if got[i].Status != want[id] {
			t.Errorf("%s: status %q, want %q", id, got[i].Status, want[id])
		}
		if got[i].CheckedAt.IsZero() {
			t.Errorf("%s: no check time", id)
		}
	}
	if got[3].LatencyMS < 150 {
		t.Errorf("a probe that hangs should be cut off at its timeout, latency %d ms", got[3].LatencyMS)
	}
}

// One missed answer is not an outage; two in a row are.
func TestOneMissedAnswerIsDegradedNotAnOutage(t *testing.T) {
	var flaky, down, fine atomic.Int32
	m := New([]Check{
		check("flaky", time.Second, func(context.Context) error {
			if flaky.Add(1) == 1 {
				return errors.New("no answer this time")
			}
			return nil
		}),
		check("down", time.Second, func(context.Context) error { down.Add(1); return errors.New("refused") }),
		check("fine", time.Second, func(context.Context) error { fine.Add(1); return nil }),
	}, &fakeRecorder{}, time.Minute, time.Second)

	got := m.Run(context.Background())
	if got[0].Status != Degraded || flaky.Load() != 2 {
		t.Errorf("misses once, then answers: %q after %d tries, want degraded after 2", got[0].Status, flaky.Load())
	}
	if got[1].Status != Outage || down.Load() != 2 {
		t.Errorf("misses twice: %q after %d tries, want outage after 2", got[1].Status, down.Load())
	}
	if got[2].Status != Operational || fine.Load() != 1 {
		t.Errorf("answers: %q after %d tries, want operational after 1", got[2].Status, fine.Load())
	}
}

// A slow miss followed by a quick answer reports the whole wait, so the page
// can say why the component is marked degraded.
func TestTheRetryReportsTheWholeWait(t *testing.T) {
	var n atomic.Int32
	m := New([]Check{check("x", time.Second, func(ctx context.Context) error {
		if n.Add(1) == 1 {
			<-ctx.Done() // the first try runs out of time
			return ctx.Err()
		}
		return nil
	})}, &fakeRecorder{}, time.Minute, time.Second)

	got := m.Run(context.Background())
	if got[0].Status != Degraded || got[0].LatencyMS < 150 {
		t.Errorf("got %q with %d ms, want degraded with the timed-out try counted (≥150 ms)", got[0].Status, got[0].LatencyMS)
	}
}

// While the server shuts down there is no second try.
func TestNoRetryOnceTheRoundIsCancelled(t *testing.T) {
	ctx, cancel := context.WithCancel(context.Background())
	defer cancel()
	var n atomic.Int32
	m := New([]Check{check("x", time.Second, func(context.Context) error {
		n.Add(1)
		cancel()
		return errors.New("refused")
	})}, &fakeRecorder{}, time.Minute, time.Second)

	got := m.Run(ctx)
	if got[0].Status != Outage || n.Load() != 1 {
		t.Errorf("cancelled round: %q after %d tries, want outage after 1", got[0].Status, n.Load())
	}
}

func TestSnapshotReusesAFreshResultAndSharesOneRun(t *testing.T) {
	var calls atomic.Int32
	m := New([]Check{check("database", time.Second, func(context.Context) error {
		calls.Add(1)
		time.Sleep(20 * time.Millisecond)
		return nil
	})}, &fakeRecorder{}, time.Minute, time.Hour)
	clock := time.Date(2026, 12, 8, 12, 0, 0, 0, time.UTC)
	m.now = func() time.Time { return clock }

	var wg sync.WaitGroup
	for i := 0; i < 8; i++ {
		wg.Add(1)
		go func() { defer wg.Done(); m.Snapshot(context.Background()) }()
	}
	wg.Wait()
	if n := calls.Load(); n != 1 {
		t.Fatalf("8 concurrent page views ran the checks %d times, want 1", n)
	}
	m.Snapshot(context.Background())
	if n := calls.Load(); n != 1 {
		t.Fatalf("a fresh result was not reused: %d runs", n)
	}
	clock = clock.Add(2 * time.Hour)
	m.Snapshot(context.Background())
	if n := calls.Load(); n != 2 {
		t.Fatalf("a stale result was not refreshed: %d runs", n)
	}
}

func TestSnapshotIsNotCancelledByTheVisitor(t *testing.T) {
	m := New([]Check{check("database", time.Second, func(ctx context.Context) error { return ctx.Err() })},
		&fakeRecorder{}, time.Minute, time.Minute)
	ctx, cancel := context.WithCancel(context.Background())
	cancel()
	got := m.Snapshot(ctx)
	if got[0].Status != Operational {
		t.Fatalf("a visitor who left turned the cached result into %q", got[0].Status)
	}
}

func TestSnapshotReturnsACopy(t *testing.T) {
	m := New([]Check{check("database", time.Second, func(context.Context) error { return nil })},
		&fakeRecorder{}, time.Minute, time.Hour)
	a := m.Snapshot(context.Background())
	a[0].Status = Outage
	if b := m.Snapshot(context.Background()); b[0].Status != Operational {
		t.Fatal("a caller changed the shared cache")
	}
}

func TestOverall(t *testing.T) {
	core := map[string]bool{"database": true, "storage": true}
	r := func(id, s string) Result { return Result{ID: id, Status: s} }
	cases := []struct {
		name        string
		results     []Result
		maintenance bool
		want        string
	}{
		{"all up", []Result{r("database", Operational), r("storage", Operational), r("office", Operational)}, false, "operational"},
		{"slow storage", []Result{r("database", Operational), r("storage", Degraded)}, false, "degraded"},
		{"office down", []Result{r("database", Operational), r("storage", Operational), r("office", Outage)}, false, "partial_outage"},
		{"office down and database slow", []Result{r("database", Degraded), r("office", Outage)}, false, "partial_outage"},
		{"database down", []Result{r("database", Outage), r("storage", Operational), r("office", Outage)}, false, "major_outage"},
		{"maintenance wins", []Result{r("database", Outage)}, true, "maintenance"},
	}
	for _, c := range cases {
		if got := Overall(c.results, c.maintenance, core); got != c.want {
			t.Errorf("%s: got %q, want %q", c.name, got, c.want)
		}
	}
}

func TestHistoryLaysOutDaysAndExpectedRounds(t *testing.T) {
	now := time.Date(2026, 12, 8, 12, 0, 0, 0, time.UTC)
	first := time.Date(2026, 12, 7, 18, 0, 0, 0, time.UTC)
	samples := []db.HealthDay{
		{Component: "database", Day: time.Date(2026, 12, 7, 0, 0, 0, 0, time.UTC), Total: 70, OK: 68, Degraded: 1, Outage: 1},
		{Component: "database", Day: time.Date(2026, 12, 8, 0, 0, 0, 0, time.UTC), Total: 144, OK: 144},
	}
	h := History([]string{"database", "storage"}, samples, &first, now, 5, 5*time.Minute)

	db5 := h["database"]
	if len(db5) != 5 {
		t.Fatalf("got %d days, want 5", len(db5))
	}
	if db5[0].Date != "2026-12-04" || db5[4].Date != "2026-12-08" {
		t.Fatalf("days run %s..%s, want 2026-12-04..2026-12-08 oldest first", db5[0].Date, db5[4].Date)
	}
	if db5[0].Expected != 0 || db5[2].Expected != 0 {
		t.Errorf("days before monitoring started should expect nothing, got %d and %d", db5[0].Expected, db5[2].Expected)
	}
	// 18:00 to midnight is 6 hours: 72 rounds of five minutes.
	if db5[3].Expected != 72 || db5[3].Checks != 70 || db5[3].Outage != 1 {
		t.Errorf("Dec 7: %+v, want 72 expected, 70 checks, 1 outage", db5[3])
	}
	// Midnight to noon today: 144 rounds.
	if db5[4].Expected != 144 || db5[4].Checks != 144 {
		t.Errorf("Dec 8: %+v, want 144 expected and 144 checks", db5[4])
	}
	if s := h["storage"]; len(s) != 5 || s[4].Checks != 0 || s[4].Expected != 144 {
		t.Errorf("a component with no samples today should show 0 of 144 checks, got %+v", s[4])
	}
	if h0 := History([]string{"database"}, nil, nil, now, 3, 5*time.Minute)["database"]; h0[2].Expected != 0 {
		t.Errorf("with no sample ever recorded, nothing is expected, got %d", h0[2].Expected)
	}
}

func TestUptimeCountsSlowAsUp(t *testing.T) {
	pct, ok := Uptime([]Day{{Checks: 100, OK: 90, Degraded: 8, Outage: 2}, {Checks: 0}})
	if !ok || pct != 98 {
		t.Fatalf("got %v %v, want 98 true", pct, ok)
	}
	if _, ok := Uptime([]Day{{Checks: 0, Expected: 288}}); ok {
		t.Fatal("no recorded checks must not produce an uptime figure")
	}
}

func TestLoopRecordsRoundsAndPrunes(t *testing.T) {
	rec := &fakeRecorder{}
	m := New([]Check{
		check("database", time.Second, func(context.Context) error { return nil }),
		check("storage", time.Second, func(context.Context) error { return errors.New("down") }),
	}, rec, 10*time.Millisecond, time.Hour)
	ctx, cancel := context.WithCancel(context.Background())
	done := make(chan struct{})
	go func() { m.Loop(ctx, time.Millisecond, 95*24*time.Hour); close(done) }()

	deadline := time.Now().Add(2 * time.Second)
	for {
		rec.mu.Lock()
		n := len(rec.rounds)
		rec.mu.Unlock()
		if n >= 2 {
			break
		}
		if time.Now().After(deadline) {
			t.Fatalf("only %d round(s) recorded", n)
		}
		time.Sleep(5 * time.Millisecond)
	}
	cancel()
	select {
	case <-done:
	case <-time.After(2 * time.Second):
		t.Fatal("Loop did not stop when its context ended")
	}

	rec.mu.Lock()
	defer rec.mu.Unlock()
	round := rec.rounds[0]
	if len(round) != 2 || round[0].Component != "database" || round[0].Status != Operational || round[1].Status != Outage {
		t.Fatalf("first round recorded %+v", round)
	}
	if rec.prunes != 1 || rec.pruneTo != 95*24*time.Hour {
		t.Fatalf("pruned %d time(s) to %s, want once to 95 days", rec.prunes, rec.pruneTo)
	}
	// The loop also refreshes what page views see.
	if got := m.Snapshot(context.Background()); got[1].Status != Outage {
		t.Fatalf("Snapshot after a recorded round shows %q", got[1].Status)
	}
}
