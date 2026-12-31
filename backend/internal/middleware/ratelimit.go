package middleware

import (
	"context"
	"errors"
	"fmt"
	"log"
	"math"
	"net/http"
	"strconv"
	"sync"
	"sync/atomic"
	"time"

	"github.com/gin-gonic/gin"

	"avikeep/internal/db"
	"avikeep/internal/ratelimit"
)

// RateLimits makes the request limits of one backend process.
//
// A signed-in person is counted as that person, wherever they are; everybody
// else by the address they come from. A whole office often has one address, so
// what one person may do is not what may come from one address.
//
// Limit counts in a ratelimit.Store that every process shares (in production
// db.RateLimitStore, a Postgres table), so that a limit on guessing holds for
// the server as a whole and over a restart. Flood counts in this process's
// memory: it stands in front of every request and has to cost nothing.
//
// Each process also remembers, per limiter and key, how long the store said to
// wait after a refusal, and refuses on its own until then. A flood therefore
// costs the database about one query per emission interval instead of one per
// request. That only ever refuses requests the store would refuse too: its
// state only moves forward.
//
// When the store cannot answer (database down, query timeout), the request is
// refused with 503 and the code RATE_LIMIT_UNAVAILABLE. It is never let
// through unlimited: the limiter exists for the moments something is wrong.
type RateLimits struct {
	store  ratelimit.Store
	memory *ratelimit.Memory
	access *Access // records refusals in the audit log; nil records none

	mu       sync.Mutex
	limiters map[string]*limiter
	janitor  sync.Once
}

// NewRateLimits returns the limiter factory of one process. access, when not
// nil, records a refusal (request.limited) at most every 30 seconds per limiter
// and key.
func NewRateLimits(store ratelimit.Store, access *Access) *RateLimits {
	if store == nil {
		panic("middleware.NewRateLimits: nil store")
	}
	return &RateLimits{store: store, memory: ratelimit.NewMemory(), access: access, limiters: map[string]*limiter{}}
}

// Limit returns the limiter called name: rps requests per second on average,
// burst at once, for each person or, without a session, each address. Every
// route given the returned handler, in every process, draws from the same
// budget; a name can be created only once, so two call sites cannot share a
// budget by accident.
func (l *RateLimits) Limit(name string, rps float64, burst int) gin.HandlerFunc {
	return l.add(&limiter{rule: ratelimit.Rule{Name: name, Rate: rps, Burst: burst}, store: l.store})
}

// Flood is a limiter in front of many routes, counted in memory. skip, when not
// nil, says which requests it leaves alone.
func (l *RateLimits) Flood(name string, rps float64, burst int, skip func(*gin.Context) bool) gin.HandlerFunc {
	return l.add(&limiter{rule: ratelimit.Rule{Name: name, Rate: rps, Burst: burst}, store: l.memory, skip: skip})
}

func (l *RateLimits) add(lim *limiter) gin.HandlerFunc {
	if err := lim.rule.Validate(); err != nil {
		panic("middleware.RateLimits: " + err.Error())
	}
	lim.owner, lim.clients = l, map[string]*clientState{}

	name := lim.rule.Name
	l.mu.Lock()
	if _, dup := l.limiters[name]; dup {
		l.mu.Unlock()
		panic(fmt.Sprintf("middleware.RateLimits: limiter %q created twice; give each limit its own name", name))
	}
	l.limiters[name] = lim
	l.mu.Unlock()
	l.janitor.Do(func() { go l.sweep() })
	return lim.handle
}

// limitedAs is who a request counts for.
func limitedAs(c *gin.Context) string {
	if s := Signed(c); s != nil {
		return "person " + s.UserID.String()
	}
	return ratelimit.ClientKey(c.ClientIP())
}

// storeTimeout bounds one shared-store decision. Past it the request is
// refused (503), not waved through.
const storeTimeout = 3 * time.Second

// rateLimitAuditCooldown is the most often one limiter writes an audit row for
// one key, so a sustained flood cannot also flood the audit table.
const rateLimitAuditCooldown = 30 * time.Second

type limiter struct {
	rule  ratelimit.Rule
	store ratelimit.Store
	skip  func(*gin.Context) bool
	owner *RateLimits

	mu      sync.Mutex
	clients map[string]*clientState // by limitedAs

	lastStoreErrorLog atomic.Int64 // unix nanos
}

type clientState struct {
	refusedUntil time.Time // the store refused them until then
	lastSeen     time.Time
	lastAudited  time.Time
}

func (lim *limiter) handle(c *gin.Context) {
	if lim.skip != nil && lim.skip(c) {
		c.Next()
		return
	}
	key := limitedAs(c)
	now := time.Now()

	lim.mu.Lock()
	st := lim.clients[key]
	if st == nil {
		st = &clientState{}
		lim.clients[key] = st
	}
	st.lastSeen = now
	wait := st.refusedUntil.Sub(now)
	lim.mu.Unlock()
	if wait > 0 {
		lim.refuse(c, key, now, wait)
		return
	}

	ctx, cancel := context.WithTimeout(c.Request.Context(), storeTimeout)
	d, err := lim.store.Take(ctx, lim.rule, key)
	cancel()
	if err != nil {
		if c.Request.Context().Err() != nil {
			// The client went away while we asked; nobody reads the answer.
			c.AbortWithStatus(http.StatusServiceUnavailable)
			return
		}
		lim.logStoreError(err)
		c.Header("Retry-After", "5")
		c.AbortWithStatusJSON(http.StatusServiceUnavailable, gin.H{
			"error": "service temporarily unavailable",
			"code":  "RATE_LIMIT_UNAVAILABLE",
		})
		return
	}
	if !d.Allowed {
		lim.mu.Lock()
		if until := now.Add(d.RetryAfter); until.After(st.refusedUntil) {
			st.refusedUntil = until
		}
		lim.mu.Unlock()
		lim.refuse(c, key, now, d.RetryAfter)
		return
	}
	c.Next()
}

// refuse answers 429 and, at most every rateLimitAuditCooldown per key, records
// it.
func (lim *limiter) refuse(c *gin.Context, key string, now time.Time, wait time.Duration) {
	if access := lim.owner.access; access != nil {
		lim.mu.Lock()
		st := lim.clients[key]
		audit := st != nil && now.Sub(st.lastAudited) > rateLimitAuditCooldown
		if audit {
			st.lastAudited = now
		}
		lim.mu.Unlock()
		if audit {
			who := access.Actor(c)
			details := map[string]any{"limit": lim.rule.Name, "path": c.FullPath()}
			go access.record(who, db.Event{Action: "request.limited", Result: db.Denied, Details: details})
		}
	}
	secs := int(math.Ceil(wait.Seconds()))
	if secs < 1 {
		secs = 1
	}
	c.Header("Retry-After", strconv.Itoa(secs))
	c.AbortWithStatusJSON(http.StatusTooManyRequests, gin.H{"error": "too many requests, wait a moment", "code": "RATE_LIMITED", "retry_after": secs})
}

// logStoreError logs at most one store failure per limiter every 10 seconds:
// an outage refuses every request, and one line per request would bury it.
func (lim *limiter) logStoreError(err error) {
	now := time.Now().UnixNano()
	last := lim.lastStoreErrorLog.Load()
	if now-last < int64(10*time.Second) || !lim.lastStoreErrorLog.CompareAndSwap(last, now) {
		return
	}
	reason := err.Error()
	if errors.Is(err, context.DeadlineExceeded) {
		reason = "no answer within " + storeTimeout.String()
	}
	log.Printf("[RateLimiter] %s: shared rate-limit store unavailable, refusing requests with 503: %s", lim.rule.Name, reason)
}

// sweep forgets keys not seen for five minutes, so the maps of this process
// cannot grow without bound. The shared store prunes itself
// (db.PruneLimitState).
func (l *RateLimits) sweep() {
	ticker := time.NewTicker(time.Minute)
	defer ticker.Stop()
	for range ticker.C {
		l.mu.Lock()
		all := make([]*limiter, 0, len(l.limiters))
		for _, lim := range l.limiters {
			all = append(all, lim)
		}
		l.mu.Unlock()
		now := time.Now()
		for _, lim := range all {
			lim.mu.Lock()
			for key, st := range lim.clients {
				if now.Sub(st.lastSeen) > 5*time.Minute && now.After(st.refusedUntil) {
					delete(lim.clients, key)
				}
			}
			lim.mu.Unlock()
		}
	}
}
