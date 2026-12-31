// Package servicestatus checks the services AVIkeep depends on, records the
// results for the status page's history, and serves a short-lived cached
// snapshot of them.
//
// What it can and cannot say. These checks run inside the backend, so they
// prove the backend can reach its database, object store and office server
// right now. They cannot record anything while the backend itself is down:
// a stopped server leaves a gap in the history, not a red mark. The status
// page says so in plain words instead of presenting gaps as downtime or as
// uptime.
//
// Two paths use the checks:
//   - Loop runs them on a fixed interval and records every round, so the
//     history has a steady cadence that does not depend on traffic.
//   - Snapshot serves page views. It reuses a result younger than the TTL and
//     otherwise runs one round for everyone waiting, so a busy status page
//     cannot turn into a load test of the database and the object store.
//     Snapshot never records: page views must not skew the history.
package servicestatus

import (
	"context"
	"log"
	"sync"
	"time"

	"avikeep/internal/db"
)

// Component states, as stored and as sent to the browser.
const (
	Operational = "operational"
	Degraded    = "degraded"
	Outage      = "outage"
)

// Check is one dependency and how to probe it.
type Check struct {
	// ID is stable: it is stored with every sample and names the component
	// in the browser's translations ("database", "storage", "office").
	ID string
	// Timeout bounds one try; a try that runs out of time is a miss (see
	// probe: two misses in a row are an outage).
	Timeout time.Duration
	// SlowAfter is the latency above which a successful probe is "degraded".
	SlowAfter time.Duration
	// Probe returns nil when the dependency answered correctly.
	Probe func(ctx context.Context) error
}

// Result is one component's state from one round.
type Result struct {
	ID        string    `json:"id"`
	Status    string    `json:"status"`
	LatencyMS int       `json:"latency_ms"`
	CheckedAt time.Time `json:"checked_at"`
}

// Recorder stores rounds of results and drops old ones. *db.DB satisfies it.
type Recorder interface {
	RecordHealthSamples(ctx context.Context, samples []db.HealthSample) error
	PruneHealthSamples(ctx context.Context, olderThan time.Duration) (int64, error)
}

// Monitor runs the checks.
type Monitor struct {
	checks   []Check
	rec      Recorder
	ttl      time.Duration
	interval time.Duration
	now      func() time.Time

	mu       sync.Mutex
	cached   []Result
	cachedAt time.Time
}

// New builds a monitor. interval is how often Loop records a round; ttl is
// how long Snapshot reuses a result.
func New(checks []Check, rec Recorder, interval, ttl time.Duration) *Monitor {
	return &Monitor{checks: checks, rec: rec, interval: interval, ttl: ttl, now: time.Now}
}

// Interval is the recording cadence, which the status page needs to know how
// many checks a full day holds.
func (m *Monitor) Interval() time.Duration { return m.interval }

// IDs lists the components in display order.
func (m *Monitor) IDs() []string {
	ids := make([]string, len(m.checks))
	for i, c := range m.checks {
		ids[i] = c.ID
	}
	return ids
}

// Snapshot returns results no older than the TTL. A stale cache is refreshed
// by exactly one round; callers arriving meanwhile wait for it and share it.
// The round runs detached from the caller's cancellation, so a visitor who
// closes the page cannot leave a cached "outage" behind for everyone else.
func (m *Monitor) Snapshot(ctx context.Context) []Result {
	m.mu.Lock()
	defer m.mu.Unlock()
	if m.cached != nil && m.now().Sub(m.cachedAt) < m.ttl {
		return clone(m.cached)
	}
	res := m.Run(context.WithoutCancel(ctx))
	m.cached, m.cachedAt = res, m.now()
	return clone(res)
}

// Run probes every component concurrently, each under its own timeout, and
// returns the results in display order.
func (m *Monitor) Run(ctx context.Context) []Result {
	out := make([]Result, len(m.checks))
	var wg sync.WaitGroup
	for i, c := range m.checks {
		wg.Add(1)
		go func(i int, c Check) {
			defer wg.Done()
			out[i] = m.probe(ctx, c)
		}(i, c)
	}
	wg.Wait()
	return out
}

// probe asks a dependency and, if it does not answer, asks once more straight
// away. One missed answer is not yet an outage: a pause under load or a
// dropped connection happens, and a status page that turns red for it (and
// paints that whole day red in the history) cries wolf. Seen on 2026-12-08:
// the office server missed one 5-second check right after a restart, on a busy
// machine, and answered in 4 ms before and after. So a dependency that misses
// once and then answers is "degraded", and only two misses in a row are an
// "outage". The cost: a real outage shows one probe later, at most one more
// Timeout. The latency reported is the whole wait, the missed try included.
func (m *Monitor) probe(ctx context.Context, c Check) Result {
	first := m.attempt(ctx, c)
	if first.Status != Outage || ctx.Err() != nil {
		return first // answered, or the round itself is being cancelled
	}
	second := m.attempt(ctx, c)
	second.LatencyMS += first.LatencyMS
	if second.Status != Outage {
		second.Status = Degraded
	}
	return second
}

// attempt is one try under the check's own timeout.
func (m *Monitor) attempt(ctx context.Context, c Check) (r Result) {
	r = Result{ID: c.ID, Status: Outage}
	pctx, cancel := context.WithTimeout(ctx, c.Timeout)
	defer cancel()
	start := m.now()
	defer func() {
		// A probe that panics is a failed probe, not a crashed backend.
		if p := recover(); p != nil {
			log.Printf("[servicestatus] %s probe panicked: %v", c.ID, p)
			r.Status = Outage
		}
		r.CheckedAt = m.now().UTC()
	}()
	err := c.Probe(pctx)
	elapsed := m.now().Sub(start)
	r.LatencyMS = int(elapsed / time.Millisecond)
	switch {
	case err != nil:
		r.Status = Outage
	case c.SlowAfter > 0 && elapsed > c.SlowAfter:
		r.Status = Degraded
	default:
		r.Status = Operational
	}
	return r
}

// Loop records a round every interval until ctx ends, and prunes samples
// older than retention once a day. The first round runs after firstDelay so
// a starting server is not judged by its first seconds.
func (m *Monitor) Loop(ctx context.Context, firstDelay, retention time.Duration) {
	timer := time.NewTimer(firstDelay)
	defer timer.Stop()
	var lastPrune time.Time
	for {
		select {
		case <-ctx.Done():
			return
		case <-timer.C:
		}
		res := m.Run(ctx)
		m.mu.Lock()
		m.cached, m.cachedAt = res, m.now()
		m.mu.Unlock()

		samples := make([]db.HealthSample, len(res))
		for i, r := range res {
			samples[i] = db.HealthSample{Component: r.ID, Status: r.Status, LatencyMS: r.LatencyMS, CheckedAt: r.CheckedAt}
		}
		wctx, cancel := context.WithTimeout(ctx, 10*time.Second)
		if err := m.rec.RecordHealthSamples(wctx, samples); err != nil {
			log.Printf("[servicestatus] recording a round failed: %v", err)
		}
		if m.now().Sub(lastPrune) >= 24*time.Hour {
			if n, err := m.rec.PruneHealthSamples(wctx, retention); err != nil {
				log.Printf("[servicestatus] pruning failed: %v", err)
			} else {
				lastPrune = m.now()
				if n > 0 {
					log.Printf("[servicestatus] pruned %d sample(s) older than %s", n, retention)
				}
			}
		}
		cancel()
		timer.Reset(m.interval)
	}
}

// Overall folds component results into the page-level state:
//
//	maintenance     an operator turned maintenance mode on
//	major_outage    a core component (one most of the app needs) is down
//	partial_outage  a non-core component is down
//	degraded        something is slow
//	operational     everything answered in time
func Overall(results []Result, maintenance bool, core map[string]bool) string {
	if maintenance {
		return "maintenance"
	}
	state := "operational"
	for _, r := range results {
		switch r.Status {
		case Outage:
			if core[r.ID] {
				return "major_outage"
			}
			state = "partial_outage"
		case Degraded:
			if state == "operational" {
				state = "degraded"
			}
		}
	}
	return state
}

// Day is one bar of a component's history.
type Day struct {
	Date     string `json:"date"` // YYYY-MM-DD, UTC
	Checks   int    `json:"checks"`
	OK       int    `json:"ok"`
	Degraded int    `json:"degraded"`
	Outage   int    `json:"outage"`
	// Expected is how many rounds the day could have held once monitoring had
	// started (0 before that). Checks < Expected means the server was not
	// running for part of the day.
	Expected int `json:"expected"`
}

// History lays samples out as `days` consecutive UTC days ending today, per
// component, oldest first. Days before the first sample have Expected 0.
func History(ids []string, samples []db.HealthDay, first *time.Time, now time.Time, days int, interval time.Duration) map[string][]Day {
	now = now.UTC()
	today := time.Date(now.Year(), now.Month(), now.Day(), 0, 0, 0, 0, time.UTC)
	start := today.AddDate(0, 0, -(days - 1))

	type key struct {
		id  string
		day string
	}
	got := map[key]db.HealthDay{}
	for _, s := range samples {
		got[key{s.Component, s.Day.Format("2006-01-02")}] = s
	}

	out := make(map[string][]Day, len(ids))
	for _, id := range ids {
		list := make([]Day, 0, days)
		for i := 0; i < days; i++ {
			d := start.AddDate(0, 0, i)
			label := d.Format("2006-01-02")
			entry := Day{Date: label, Expected: expectedRounds(d, first, now, interval)}
			if s, ok := got[key{id, label}]; ok {
				entry.Checks, entry.OK, entry.Degraded, entry.Outage = s.Total, s.OK, s.Degraded, s.Outage
			}
			list = append(list, entry)
		}
		out[id] = list
	}
	return out
}

// expectedRounds counts the rounds a day could hold between the first sample
// ever recorded and now.
func expectedRounds(day time.Time, first *time.Time, now time.Time, interval time.Duration) int {
	if first == nil || interval <= 0 {
		return 0
	}
	from, to := day, day.Add(24*time.Hour)
	if f := first.UTC(); f.After(from) {
		from = f
	}
	if now.Before(to) {
		to = now
	}
	if !to.After(from) {
		return 0
	}
	span := to.Sub(from)
	n := int(span / interval)
	if span%interval != 0 {
		n++
	}
	return n
}

// Uptime is the share of recorded checks that found the component working
// (operational or degraded: slow is still up) over the given days, as a
// percentage. ok is false when nothing was recorded.
func Uptime(days []Day) (pct float64, ok bool) {
	checks, up := 0, 0
	for _, d := range days {
		checks += d.Checks
		up += d.OK + d.Degraded
	}
	if checks == 0 {
		return 0, false
	}
	return float64(up) * 100 / float64(checks), true
}

func clone(r []Result) []Result {
	out := make([]Result, len(r))
	copy(out, r)
	return out
}
