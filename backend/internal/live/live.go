// Package live tells open browser tabs that something changed.
//
// It is one way: the server speaks, the browser listens. What arrives from a
// browser is thrown away. A message says that something changed and never what:
// the browser then asks for it through the ordinary API, where its rights are
// checked. So a message that reaches the wrong person can cost a request, but
// can never show them anything.
//
// A connection is checked when it is opened, and again whenever access changes
// anywhere (Changed) and once a minute (Run). A session that ended, an account
// that was suspended or a network that is no longer allowed closes it.
package live

import (
	"context"
	"encoding/json"
	"log"
	"net/http"
	"strings"
	"sync"
	"time"

	"github.com/google/uuid"
	"github.com/gorilla/websocket"
)

const (
	writeWait  = 10 * time.Second
	pongWait   = 60 * time.Second
	pingEvery  = pongWait * 9 / 10
	checkEvery = time.Minute
	// queued is how many messages wait for a slow browser before it is
	// disconnected. It connects again and looks at everything anew.
	queued = 64
	// perUser is how many connections one person has at most: one per tab.
	// The oldest makes room.
	perUser = 40
	// CloseRefused is the close code when access was withdrawn.
	CloseRefused = 4403
)

// Conn is who a connection belongs to.
type Conn struct {
	User    uuid.UUID
	Session uuid.UUID
	IP      string
}

// Check decides for each connection whether it may stay open. An error closes
// nothing; the next check tries again.
type Check func(ctx context.Context, conns []Conn) ([]bool, error)

// Message is what a browser receives.
type Message struct {
	Type      string `json:"type"`
	Payload   any    `json:"payload,omitempty"`
	Timestamp int64  `json:"timestamp"`
}

// Hub holds the open connections of this server process.
type Hub struct {
	check   Check
	changes chan string

	mu     sync.RWMutex
	users  map[uuid.UUID][]*client // the oldest first
	closed bool

	// checked, for tests, hears about each finished check.
	checked func(looked, refused int)
}

type client struct {
	Conn
	hub  *Hub
	ws   *websocket.Conn
	out  chan []byte
	once sync.Once
	gone chan struct{}
}

// NewHub makes a hub; Run keeps its connections checked.
func NewHub(check Check) *Hub {
	return &Hub{check: check, changes: make(chan string, 256), users: map[uuid.UUID][]*client{}}
}

var upgrader = websocket.Upgrader{
	ReadBufferSize:  512,
	WriteBufferSize: 1024,
	// The caller has checked where the request comes from (middleware.Sites).
	CheckOrigin: func(*http.Request) bool { return true },
}

// Serve turns the request into a connection. The caller has checked the
// session and that the request comes from this site.
func (h *Hub) Serve(w http.ResponseWriter, r *http.Request, who Conn) {
	ws, err := upgrader.Upgrade(w, r, nil)
	if err != nil {
		return // Upgrade has answered
	}
	c := &client{Conn: who, hub: h, ws: ws, out: make(chan []byte, queued), gone: make(chan struct{})}

	h.mu.Lock()
	if h.closed {
		h.mu.Unlock()
		c.close(websocket.CloseServiceRestart, "")
		return
	}
	mine := append(h.users[who.User], c)
	var oldest *client
	if len(mine) > perUser {
		oldest, mine = mine[0], mine[1:]
	}
	h.users[who.User] = mine
	h.mu.Unlock()
	if oldest != nil {
		oldest.close(websocket.ClosePolicyViolation, "too many connections")
	}

	go c.write()
	c.read()
}

// Send tells every open tab of a person that something of the given type
// happened. It never waits for a browser.
func (h *Hub) Send(user uuid.UUID, kind string, payload any) {
	h.mu.RLock()
	mine := h.users[user]
	h.mu.RUnlock()
	if len(mine) == 0 {
		return
	}
	raw, err := json.Marshal(Message{Type: kind, Payload: payload, Timestamp: time.Now().Unix()})
	if err != nil {
		log.Printf("[live] could not write a %s message: %v", kind, err)
		return
	}
	for _, c := range mine {
		select {
		case c.out <- raw:
		default:
			c.close(websocket.CloseTryAgainLater, "too slow")
		}
	}
}

// Changed says that access changed: "u:<person>", "s:<session>[,<session>...]"
// or "*" for everybody (db.ListenAccessChanges). It never waits: with a full
// queue everything is checked instead.
func (h *Hub) Changed(what string) {
	select {
	case h.changes <- what:
	default:
		select {
		case <-h.changes: // make room; "*" covers what is dropped
		default:
		}
		select {
		case h.changes <- "*":
		default:
		}
	}
}

// Run checks connections until ctx ends, then closes them all.
func (h *Hub) Run(ctx context.Context) {
	every := time.NewTicker(checkEvery)
	defer every.Stop()
	for {
		f := filter{}
		select {
		case <-ctx.Done():
			h.close()
			return
		case <-every.C:
			f.all = true
		case what := <-h.changes:
			f.add(what)
		}
		// Whatever is queued by now goes into the same check.
		for more := true; more; {
			select {
			case what := <-h.changes:
				f.add(what)
			default:
				more = false
			}
		}
		h.recheck(ctx, f)
	}
}

type filter struct {
	all bool
	ids map[string]bool
}

func (f *filter) add(what string) {
	kind, rest, _ := strings.Cut(what, ":")
	if (kind != "u" && kind != "s") || rest == "" {
		f.all = true
		return
	}
	if f.ids == nil {
		f.ids = map[string]bool{}
	}
	for _, id := range strings.Split(rest, ",") {
		f.ids[kind+id] = true
	}
}

func (f *filter) matches(c *client) bool {
	return f.all || f.ids["u"+c.User.String()] || f.ids["s"+c.Session.String()]
}

func (h *Hub) recheck(ctx context.Context, f filter) {
	h.mu.RLock()
	var all []*client
	for _, mine := range h.users {
		for _, c := range mine {
			if f.matches(c) {
				all = append(all, c)
			}
		}
	}
	h.mu.RUnlock()

	refused := 0
	const batch = 500
	for start := 0; start < len(all); start += batch {
		part := all[start:min(start+batch, len(all))]
		conns := make([]Conn, len(part))
		for i, c := range part {
			conns[i] = c.Conn
		}
		asked, cancel := context.WithTimeout(ctx, 15*time.Second)
		may, err := h.check(asked, conns)
		cancel()
		if err != nil || len(may) != len(part) {
			if ctx.Err() == nil {
				log.Printf("[live] could not check %d connections, trying again later: %v", len(part), err)
			}
			continue
		}
		for i, c := range part {
			if !may[i] {
				refused++
				c.close(CloseRefused, "access changed")
			}
		}
	}
	if h.checked != nil {
		h.checked(len(all), refused)
	}
}

func (h *Hub) remove(c *client) {
	h.mu.Lock()
	defer h.mu.Unlock()
	mine := h.users[c.User]
	for i, other := range mine {
		if other == c {
			// A new slice: Send may be walking over the old one.
			mine = append(append([]*client{}, mine[:i]...), mine[i+1:]...)
			break
		}
	}
	if len(mine) == 0 {
		delete(h.users, c.User)
	} else {
		h.users[c.User] = mine
	}
}

func (h *Hub) close() {
	h.mu.Lock()
	h.closed = true
	var all []*client
	for _, mine := range h.users {
		all = append(all, mine...)
	}
	h.mu.Unlock()
	for _, c := range all {
		c.close(websocket.CloseServiceRestart, "")
	}
}

// Connections is how many are open.
func (h *Hub) Connections() (n int) {
	h.mu.RLock()
	defer h.mu.RUnlock()
	for _, mine := range h.users {
		n += len(mine)
	}
	return n
}

// close says why and ends the connection. Closing twice is fine.
func (c *client) close(code int, why string) {
	c.once.Do(func() {
		close(c.gone)
		_ = c.ws.WriteControl(websocket.CloseMessage, websocket.FormatCloseMessage(code, why), time.Now().Add(time.Second))
		_ = c.ws.Close()
	})
}

// read notices when the browser goes away. What it says is ignored.
func (c *client) read() {
	defer func() {
		c.hub.remove(c)
		c.close(websocket.CloseNormalClosure, "")
	}()
	c.ws.SetReadLimit(1024)
	_ = c.ws.SetReadDeadline(time.Now().Add(pongWait))
	c.ws.SetPongHandler(func(string) error { return c.ws.SetReadDeadline(time.Now().Add(pongWait)) })
	for {
		if _, _, err := c.ws.NextReader(); err != nil {
			return
		}
	}
}

func (c *client) write() {
	ping := time.NewTicker(pingEvery)
	defer ping.Stop()
	defer c.close(websocket.CloseNormalClosure, "")
	for {
		select {
		case <-c.gone:
			return
		case raw := <-c.out:
			_ = c.ws.SetWriteDeadline(time.Now().Add(writeWait))
			if err := c.ws.WriteMessage(websocket.TextMessage, raw); err != nil {
				return
			}
		case <-ping.C:
			if err := c.ws.WriteControl(websocket.PingMessage, nil, time.Now().Add(writeWait)); err != nil {
				return
			}
		}
	}
}
