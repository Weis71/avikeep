package live

import (
	"context"
	"encoding/json"
	"errors"
	"net/http"
	"net/http/httptest"
	"strings"
	"sync"
	"testing"
	"time"

	"github.com/google/uuid"
	"github.com/gorilla/websocket"
)

// server is a hub behind a real HTTP server. Refused sessions are in no.
type server struct {
	t      *testing.T
	hub    *Hub
	url    string
	stop   context.CancelFunc
	looked chan [2]int

	mu   sync.Mutex
	no   map[uuid.UUID]bool
	fail error
}

func newServer(t *testing.T) *server {
	s := &server{t: t, no: map[uuid.UUID]bool{}, looked: make(chan [2]int, 100)}
	s.hub = NewHub(func(_ context.Context, conns []Conn) ([]bool, error) {
		s.mu.Lock()
		defer s.mu.Unlock()
		out := make([]bool, len(conns))
		for i, c := range conns {
			out[i] = !s.no[c.Session]
		}
		return out, s.fail
	})
	s.hub.checked = func(looked, refused int) { s.looked <- [2]int{looked, refused} }
	ctx, stop := context.WithCancel(context.Background())
	s.stop = stop
	done := make(chan struct{})
	go func() { s.hub.Run(ctx); close(done) }()
	srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		s.hub.Serve(w, r, Conn{User: uuid.MustParse(r.URL.Query().Get("u")), Session: uuid.MustParse(r.URL.Query().Get("s"))})
	}))
	t.Cleanup(func() { stop(); <-done; srv.Close() })
	s.url = "ws" + strings.TrimPrefix(srv.URL, "http")
	return s
}

func (s *server) refuse(sessions ...uuid.UUID) {
	s.mu.Lock()
	defer s.mu.Unlock()
	for _, id := range sessions {
		s.no[id] = true
	}
}

// open connects and waits until the hub knows the connection.
func (s *server) open(user, session uuid.UUID) *websocket.Conn {
	s.t.Helper()
	before := s.hub.Connections()
	ws, _, err := websocket.DefaultDialer.Dial(s.url+"?u="+user.String()+"&s="+session.String(), nil)
	if err != nil {
		s.t.Fatal(err)
	}
	s.t.Cleanup(func() { ws.Close() })
	s.until(func() bool { return s.hub.Connections() > before || before >= perUser })
	return ws
}

func (s *server) until(ok func() bool) {
	s.t.Helper()
	for end := time.Now().Add(5 * time.Second); !ok(); time.Sleep(time.Millisecond) {
		if time.Now().After(end) {
			s.t.Fatal("waited 5 seconds for nothing")
		}
	}
}

// next reads one message, or the close code.
func next(t *testing.T, ws *websocket.Conn) (Message, int) {
	t.Helper()
	_ = ws.SetReadDeadline(time.Now().Add(5 * time.Second))
	_, raw, err := ws.ReadMessage()
	if err != nil {
		var closed *websocket.CloseError
		if errors.As(err, &closed) {
			return Message{}, closed.Code
		}
		t.Fatalf("no message and no close code: %v", err)
	}
	var m Message
	if err := json.Unmarshal(raw, &m); err != nil {
		t.Fatal(err)
	}
	return m, 0
}

func TestMessagesReachEveryTabOfOnePersonOnly(t *testing.T) {
	s := newServer(t)
	mia, tom := uuid.New(), uuid.New()
	a, b := s.open(mia, uuid.New()), s.open(mia, uuid.New())
	other := s.open(tom, uuid.New())

	s.hub.Send(mia, "notification", nil)
	s.hub.Send(tom, "workspace", map[string]string{"kind": "share.granted"})
	for _, ws := range []*websocket.Conn{a, b} {
		if m, _ := next(t, ws); m.Type != "notification" || m.Timestamp == 0 {
			t.Fatalf("got %+v", m)
		}
	}
	// The first thing Tom hears is his own message.
	m, _ := next(t, other)
	if m.Type != "workspace" {
		t.Fatalf("got %+v", m)
	}
}

// Whatever a browser sends goes nowhere: not to others, not back.
func TestBrowsersCannotSpeakToEachOther(t *testing.T) {
	s := newServer(t)
	mia, tom := uuid.New(), uuid.New()
	a, b := s.open(mia, uuid.New()), s.open(tom, uuid.New())
	for _, raw := range []string{
		`{"type":"chat","room_id":"x","payload":"hello"}`,
		`{"type":"call_offer","to":"` + tom.String() + `","payload":{}}`,
		`{"type":"notification"}`, `not json`,
	} {
		if err := a.WriteMessage(websocket.TextMessage, []byte(raw)); err != nil {
			t.Fatal(err)
		}
	}
	s.hub.Send(tom, "real", nil)
	if m, _ := next(t, b); m.Type != "real" {
		t.Fatalf("Tom heard %+v", m)
	}
	// Too much at once ends the connection.
	if err := a.WriteMessage(websocket.TextMessage, make([]byte, 4096)); err != nil {
		t.Fatal(err)
	}
	s.until(func() bool { return s.hub.Connections() == 1 })
}

func TestWithdrawnAccessClosesTheConnection(t *testing.T) {
	s := newServer(t)
	mia, tom, ann := uuid.New(), uuid.New(), uuid.New()
	mia1, mia2, tom1, ann1 := uuid.New(), uuid.New(), uuid.New(), uuid.New()
	a, b, c, d := s.open(mia, mia1), s.open(mia, mia2), s.open(tom, tom1), s.open(ann, ann1)

	// One session of Mia ended.
	s.refuse(mia1)
	s.hub.Changed("s:" + mia1.String())
	if _, code := next(t, a); code != CloseRefused {
		t.Fatalf("close code %d", code)
	}
	if got := <-s.looked; got != [2]int{1, 1} {
		t.Fatalf("looked at and refused %v, want only that session", got)
	}
	// Everything about Tom changed, and he may stay.
	s.hub.Changed("u:" + tom.String())
	if got := <-s.looked; got != [2]int{1, 0} {
		t.Fatalf("looked at and refused %v", got)
	}
	// A change that is about everybody.
	s.refuse(mia2)
	s.hub.Changed("*")
	if _, code := next(t, b); code != CloseRefused {
		t.Fatalf("close code %d", code)
	}
	<-s.looked
	s.until(func() bool { return s.hub.Connections() == 2 }) // both of Mia's are off the list
	// When nobody can say, nothing is closed.
	s.refuse(tom1, ann1)
	s.mu.Lock()
	s.fail = errors.New("database away")
	s.mu.Unlock()
	s.hub.Changed("*")
	if got := <-s.looked; got != [2]int{2, 0} {
		t.Fatalf("looked at and refused %v", got)
	}
	s.hub.Send(tom, "still here", nil)
	if m, _ := next(t, c); m.Type != "still here" {
		t.Fatalf("got %+v", m)
	}
	// The server stops.
	s.stop()
	if _, code := next(t, d); code != websocket.CloseServiceRestart {
		t.Fatalf("close code %d", code)
	}
}

func TestOnePersonCannotHoldEveryConnection(t *testing.T) {
	s := newServer(t)
	mia := uuid.New()
	first := s.open(mia, uuid.New())
	for range perUser {
		s.open(mia, uuid.New())
	}
	if _, code := next(t, first); code != websocket.ClosePolicyViolation {
		t.Fatalf("close code %d", code)
	}
	s.until(func() bool { return s.hub.Connections() == perUser })
}

// A flood of changes is merged into full checks and never blocks the sender.
func TestManyChangesAreMerged(t *testing.T) {
	s := newServer(t)
	mia, session := uuid.New(), uuid.New()
	ws := s.open(mia, session)
	for range 5000 {
		s.hub.Changed("u:" + uuid.NewString())
	}
	s.refuse(session)
	s.hub.Changed("s:" + session.String())
	if _, code := next(t, ws); code != CloseRefused {
		t.Fatalf("close code %d", code)
	}
}
