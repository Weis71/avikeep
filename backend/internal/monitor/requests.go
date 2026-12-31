package monitor

import (
	"sort"
	"sync"
	"sync/atomic"
	"time"

	"github.com/gin-gonic/gin"
)

// RequestTracker measures live HTTP traffic through the API: request rate,
// status-class mix, latency (avg / p95 / max), in-flight gauge, and the
// busiest route templates. It keeps one bucket per second in a fixed ring —
// no unbounded growth, no external metrics dependency — mirroring how the
// Sampler above treats /proc: cheap, in-memory, good enough to power a live
// dashboard for a single-container deployment.
//
// Buckets are keyed by absolute unix second; a slot is lazily reset when a
// new second hashes onto it, so stale data can never bleed into a window.

const (
	ringSeconds       = 300 // 5 minutes of per-second buckets
	maxLatencySamples = 200 // per-bucket cap for the p95 reservoir
	maxTrackedPaths   = 96  // route templates are low-cardinality; hard cap anyway
)

type secondBucket struct {
	sec      int64
	count    int
	c2xx     int
	c3xx     int
	c4xx     int
	c5xx     int
	latSumMs float64
	latMaxMs float64
	lats     []float64
}

type pathStat struct {
	Count    int64   `json:"count"`
	ErrCount int64   `json:"errors"`
	LatSumMs float64 `json:"-"`
}

// PathSummary is one row of the "top endpoints" table.
type PathSummary struct {
	Path   string  `json:"path"`
	Count  int64   `json:"count"`
	Errors int64   `json:"errors"`
	AvgMs  float64 `json:"avg_ms"`
}

// RPSPoint is one second of the request-rate series.
type RPSPoint struct {
	T      int64 `json:"t"` // unix seconds
	Count  int   `json:"count"`
	Errors int   `json:"errors"` // 4xx + 5xx
}

// RequestStats is the aggregate the metrics endpoint returns.
type RequestStats struct {
	WindowSeconds  int     `json:"window_seconds"`
	Total          int     `json:"total"`
	RPS            float64 `json:"rps"`
	Status2xx      int     `json:"status_2xx"`
	Status3xx      int     `json:"status_3xx"`
	Status4xx      int     `json:"status_4xx"`
	Status5xx      int     `json:"status_5xx"`
	ErrorRatePct   float64 `json:"error_rate_pct"`
	AvgLatencyMs   float64 `json:"avg_latency_ms"`
	P95LatencyMs   float64 `json:"p95_latency_ms"`
	MaxLatencyMs   float64 `json:"max_latency_ms"`
	InFlight       int64   `json:"in_flight"`
	TotalSinceBoot int64   `json:"total_since_boot"`

	Series   []RPSPoint    `json:"series"`
	TopPaths []PathSummary `json:"top_paths"`
}

type RequestTracker struct {
	mu       sync.Mutex
	buckets  [ringSeconds]secondBucket
	paths    map[string]*pathStat
	inFlight atomic.Int64
	totalAll atomic.Int64
}

func NewRequestTracker() *RequestTracker {
	return &RequestTracker{paths: make(map[string]*pathStat)}
}

// Middleware is mounted once on the root router, ahead of route matching.
func (t *RequestTracker) Middleware() gin.HandlerFunc {
	return func(c *gin.Context) {
		start := time.Now()
		t.inFlight.Add(1)
		c.Next()
		t.inFlight.Add(-1)

		status := c.Writer.Status()
		// A live connection lasts as long as the app is open: no answer time.
		if status < 300 && c.IsWebsocket() {
			return
		}
		latMs := float64(time.Since(start).Microseconds()) / 1000.0
		// Route template (e.g. /api/files/:id) keeps cardinality tiny; raw
		// unmatched paths (404 scans, bots) collapse into one bucket instead
		// of letting an attacker grow the map with garbage URLs.
		path := c.FullPath()
		if path == "" {
			path = "(unmatched)"
		}
		t.record(time.Now().Unix(), status, latMs, path)
	}
}

func (t *RequestTracker) record(sec int64, status int, latMs float64, path string) {
	t.totalAll.Add(1)
	t.mu.Lock()
	defer t.mu.Unlock()

	b := &t.buckets[sec%ringSeconds]
	if b.sec != sec {
		*b = secondBucket{sec: sec, lats: b.lats[:0]}
	}
	b.count++
	switch {
	case status >= 500:
		b.c5xx++
	case status >= 400:
		b.c4xx++
	case status >= 300:
		b.c3xx++
	default:
		b.c2xx++
	}
	b.latSumMs += latMs
	if latMs > b.latMaxMs {
		b.latMaxMs = latMs
	}
	if len(b.lats) < maxLatencySamples {
		b.lats = append(b.lats, latMs)
	}

	ps := t.paths[path]
	if ps == nil {
		if len(t.paths) >= maxTrackedPaths {
			return
		}
		ps = &pathStat{}
		t.paths[path] = ps
	}
	ps.Count++
	ps.LatSumMs += latMs
	if status >= 400 {
		ps.ErrCount++
	}
}

// Stats aggregates the last windowSec seconds (clamped to the ring size).
func (t *RequestTracker) Stats(windowSec int) RequestStats {
	if windowSec <= 0 || windowSec > ringSeconds {
		windowSec = 60
	}
	now := time.Now().Unix()
	out := RequestStats{
		WindowSeconds:  windowSec,
		InFlight:       t.inFlight.Load(),
		TotalSinceBoot: t.totalAll.Load(),
		Series:         make([]RPSPoint, 0, windowSec),
	}

	var latSum, latMax float64
	var lats []float64

	t.mu.Lock()
	// Exclude the current (still-filling) second from the series so the last
	// chart point doesn't always dip; include it in the totals regardless.
	for sec := now - int64(windowSec); sec <= now; sec++ {
		b := &t.buckets[sec%ringSeconds]
		point := RPSPoint{T: sec}
		if b.sec == sec {
			point.Count = b.count
			point.Errors = b.c4xx + b.c5xx
			out.Total += b.count
			out.Status2xx += b.c2xx
			out.Status3xx += b.c3xx
			out.Status4xx += b.c4xx
			out.Status5xx += b.c5xx
			latSum += b.latSumMs
			if b.latMaxMs > latMax {
				latMax = b.latMaxMs
			}
			lats = append(lats, b.lats...)
		}
		if sec != now {
			out.Series = append(out.Series, point)
		}
	}
	topPaths := make([]PathSummary, 0, len(t.paths))
	for p, ps := range t.paths {
		avg := 0.0
		if ps.Count > 0 {
			avg = ps.LatSumMs / float64(ps.Count)
		}
		topPaths = append(topPaths, PathSummary{Path: p, Count: ps.Count, Errors: ps.ErrCount, AvgMs: avg})
	}
	t.mu.Unlock()

	out.RPS = float64(out.Total) / float64(windowSec)
	if out.Total > 0 {
		out.ErrorRatePct = float64(out.Status4xx+out.Status5xx) / float64(out.Total) * 100
		out.AvgLatencyMs = latSum / float64(out.Total)
	}
	out.MaxLatencyMs = latMax
	if len(lats) > 0 {
		sort.Float64s(lats)
		idx := int(float64(len(lats))*0.95) - 1
		if idx < 0 {
			idx = 0
		}
		out.P95LatencyMs = lats[idx]
	}

	sort.Slice(topPaths, func(i, j int) bool { return topPaths[i].Count > topPaths[j].Count })
	if len(topPaths) > 8 {
		topPaths = topPaths[:8]
	}
	out.TopPaths = topPaths
	return out
}
