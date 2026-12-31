package middleware

import (
	"context"
	"io"
	"net/http"
	"sync"
	"time"

	"github.com/gin-gonic/gin"
	"github.com/google/uuid"
)

// ── How much a request may send ─────────────────────────────────────────────
//
// nginx passes bodies of any size on, so this is all that stands between a
// request and the server's memory. Every route takes UsualBody, those without a
// session included. The few that take more say so in the route table (api):
//
//   - Streamed: content, written to the disk as it comes in.
//   - Memory.Whole: JSON, which has to be read as a whole before it means
//     anything. How much all of these requests may take together is limited, and
//     how much of it one person may take.
//
// Every body also has to arrive at a speed that nobody with a working
// connection falls below, so nobody can hold on to connections for nothing.

const (
	// UsualBody is what a route takes that says nothing else.
	UsualBody = 64 << 10

	slowest  = 16 << 10         // bytes a second, on average
	answerIn = 10 * time.Minute // what an answer may take after its request arrived
)

// Variables for the tests: how long a body may take besides, and how long a
// request waits for memory that others use.
var (
	headStart = 30 * time.Second
	patience  = 30 * time.Second
)

// body limits the size and the time of one request's body. Both count from the
// first read, so a route can still raise the limit before.
type body struct {
	io.ReadCloser
	c       *gin.Context
	most    int64
	started bool
}

// LimitBodies gives every route the usual limit.
func LimitBodies() gin.HandlerFunc {
	return func(c *gin.Context) {
		if c.Request.Body != nil && c.Request.Body != http.NoBody {
			c.Request.Body = &body{ReadCloser: c.Request.Body, c: c, most: UsualBody}
		}
		c.Next()
	}
}

func (b *body) Read(p []byte) (int, error) {
	conn := http.NewResponseController(b.c.Writer)
	if !b.started {
		b.started = true
		size := b.c.Request.ContentLength
		if size < 0 || size > b.most {
			size = b.most
		}
		b.ReadCloser = http.MaxBytesReader(b.c.Writer, b.ReadCloser, b.most)
		_ = conn.SetReadDeadline(time.Now().Add(headStart + time.Duration(size/slowest)*time.Second))
	}
	n, err := b.ReadCloser.Read(p)
	if err != nil {
		// Complete, or nothing more comes. The time for the answer counts from
		// here: the server's own limit counts from the request's first line.
		_ = conn.SetReadDeadline(time.Time{})
		_ = conn.SetWriteDeadline(time.Now().Add(answerIn))
	}
	return n, err
}

// raise lets a route take more than the usual, or answers and returns false.
// It returns how much is coming, at most.
func raise(c *gin.Context, most int64) (size int64, ok bool) {
	b, limited := c.Request.Body.(*body)
	if !limited {
		return 0, true // there is none
	}
	if c.Request.ContentLength > most {
		c.AbortWithStatusJSON(http.StatusRequestEntityTooLarge, gin.H{"error": "the request is too large", "code": "TOO_LARGE", "most": most})
		return 0, false
	}
	b.most = most
	if size = c.Request.ContentLength; size < 0 {
		size = most
	}
	return size, true
}

// Streamed is for routes that write what they get to the disk.
func Streamed(most int64) gin.HandlerFunc {
	return func(c *gin.Context) {
		if _, ok := raise(c, most); ok {
			c.Next()
		}
	}
}

// Memory is what requests may take together that have to be read as a whole.
type Memory struct {
	each int64 // for one person

	mu     sync.Mutex
	free   int64
	taken  map[uuid.UUID]int64
	change chan struct{} // closed when something was given back
}

func NewMemory(total, each int64) *Memory {
	return &Memory{each: each, free: total, taken: map[uuid.UUID]int64{}, change: make(chan struct{})}
}

// take waits until there is room, and says whether there was.
func (m *Memory) take(ctx context.Context, who uuid.UUID, n int64) bool {
	ctx, stop := context.WithTimeout(ctx, patience)
	defer stop()
	for {
		m.mu.Lock()
		if m.free >= n && m.taken[who]+n <= m.each {
			m.free -= n
			m.taken[who] += n
			m.mu.Unlock()
			return true
		}
		change := m.change
		m.mu.Unlock()
		select {
		case <-change:
		case <-ctx.Done():
			return false
		}
	}
}

func (m *Memory) give(who uuid.UUID, n int64) {
	m.mu.Lock()
	defer m.mu.Unlock()
	m.free += n
	if m.taken[who] -= n; m.taken[who] <= 0 {
		delete(m.taken, who)
	}
	close(m.change)
	m.change = make(chan struct{})
}

// Whole is for routes, behind Session, that read what they get as a whole.
func (m *Memory) Whole(most int64) gin.HandlerFunc {
	return func(c *gin.Context) {
		size, ok := raise(c, most)
		if !ok {
			return
		}
		if size > UsualBody {
			who := UserID(c)
			if !m.take(c.Request.Context(), who, size) {
				c.Header("Retry-After", "30")
				c.AbortWithStatusJSON(http.StatusServiceUnavailable, gin.H{"error": "the server is busy with other large requests, try again in a moment", "code": "BUSY"})
				return
			}
			defer m.give(who, size)
		}
		c.Next()
	}
}
