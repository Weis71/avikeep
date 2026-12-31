package middleware

import (
	"bufio"
	"bytes"
	"fmt"
	"io"
	"net"
	"net/http"
	"net/http/httptest"
	"strings"
	"sync"
	"testing"
	"time"

	"github.com/gin-gonic/gin"
	"github.com/google/uuid"

	"avikeep/internal/db"
)

// setFor changes a variable for one test.
func setFor[T any](t *testing.T, v *T, to T) {
	was := *v
	*v = to
	t.Cleanup(func() { *v = was })
}

// readAll answers with how much arrived.
func readAll(c *gin.Context) {
	raw, err := io.ReadAll(c.Request.Body)
	if err != nil {
		c.String(http.StatusRequestEntityTooLarge, "%d, %v", len(raw), err)
		return
	}
	c.String(http.StatusOK, "%d", len(raw))
}

func as(who uuid.UUID) gin.HandlerFunc {
	return func(c *gin.Context) { c.Set(signedKey, &db.Signed{UserID: who}) }
}

// nginx passes bodies of any size on, so this is all that stands between a
// request without an account and the server's memory.
func TestEveryBodyIsLimited(t *testing.T) {
	r := engine(LimitBodies())
	memory := NewMemory(1<<20, 1<<20)
	r.POST("/usual", readAll)
	r.POST("/streamed", Streamed(200<<10), readAll)
	r.POST("/whole", memory.Whole(300<<10), readAll)
	r.GET("/none", Streamed(1), memory.Whole(1), readAll)
	for _, c := range []struct {
		path string
		size int
		want int
	}{
		{"/usual", 0, 200}, {"/usual", UsualBody, 200}, {"/usual", UsualBody + 1, 413}, {"/usual", 5 << 20, 413},
		{"/streamed", 200 << 10, 200}, {"/streamed", 200<<10 + 1, 413},
		{"/whole", 300 << 10, 200}, {"/whole", 300<<10 + 1, 413},
	} {
		for _, declared := range []bool{true, false} {
			for _, kind := range []string{"application/json", "multipart/form-data; boundary=abc", ""} { // no exception for forms
				req := httptest.NewRequest(http.MethodPost, c.path, strings.NewReader(strings.Repeat("a", c.size)))
				req.Header.Set("Content-Type", kind)
				if !declared {
					req.ContentLength = -1
				}
				if w := ask(r, req); w.Code != c.want || w.Code == 200 && w.Body.String() != fmt.Sprint(c.size) {
					t.Errorf("%d bytes of %q to %s (size told: %v): %d %s, want %d", c.size, kind, c.path, declared, w.Code, w.Body, c.want)
				}
			}
		}
	}
	if w := ask(r, httptest.NewRequest(http.MethodGet, "/none", nil)); w.Code != 200 {
		t.Errorf("without a body: %d", w.Code)
	}
	if memory.free != 1<<20 || len(memory.taken) != 0 {
		t.Errorf("%d free, %v taken after everything", memory.free, memory.taken)
	}
}

// What requests hold in memory at the same time is limited, in total and for
// one person. Small requests are not held up by it.
func TestLargeRequestsShareTheMemory(t *testing.T) {
	setFor(t, &patience, 300*time.Millisecond)
	const size = 100 << 10
	memory := NewMemory(3*size, 2*size)
	ann, ben := uuid.New(), uuid.New()
	inside, goOn := make(chan string), make(chan struct{})
	r := engine(LimitBodies(), func(c *gin.Context) {
		as(map[string]uuid.UUID{"ann": ann, "ben": ben}[c.GetHeader("Who")])(c)
	})
	r.POST("/hold", memory.Whole(size), func(c *gin.Context) {
		readAll(c)
		inside <- c.GetHeader("Who")
		<-goOn
	})
	r.POST("/quick", memory.Whole(size), readAll)
	r.POST("/dies", memory.Whole(size), func(*gin.Context) { panic(http.ErrAbortHandler) })
	send := func(who, path string, n int) *httptest.ResponseRecorder {
		req := httptest.NewRequest(http.MethodPost, path, strings.NewReader(strings.Repeat("a", n)))
		req.Header.Set("Who", who)
		return ask(r, req)
	}

	var all sync.WaitGroup
	for range 2 {
		all.Go(func() {
			if w := send("ann", "/hold", size); w.Code != 200 {
				t.Errorf("Ann's request: %d %s", w.Code, w.Body)
			}
		})
		<-inside
	}
	if w := send("ann", "/quick", size); w.Code != 503 || !strings.Contains(w.Body.String(), `"BUSY"`) || w.Header().Get("Retry-After") == "" {
		t.Errorf("more than one person may hold: %d %s", w.Code, w.Body)
	}
	if w := send("ann", "/quick", UsualBody); w.Code != 200 {
		t.Errorf("a small one meanwhile: %d %s", w.Code, w.Body)
	}
	if w := send("ben", "/quick", size); w.Code != 200 {
		t.Errorf("somebody else, with room left: %d %s", w.Code, w.Body)
	}
	all.Go(func() {
		if w := send("ben", "/hold", size); w.Code != 200 {
			t.Errorf("Ben's request: %d %s", w.Code, w.Body)
		}
	})
	<-inside
	if w := send("ben", "/quick", size); w.Code != 503 {
		t.Errorf("more than there is for all: %d %s", w.Code, w.Body)
	}

	// Who waits gets in as soon as somebody is done.
	setFor(t, &patience, 20*time.Second)
	got := make(chan int)
	go func() { got <- send("ben", "/quick", size).Code }()
	select {
	case code := <-got:
		t.Fatalf("did not wait: %d", code)
	case <-time.After(100 * time.Millisecond):
	}
	goOn <- struct{}{}
	if code := <-got; code != 200 {
		t.Errorf("after waiting: %d", code)
	}
	goOn <- struct{}{}
	goOn <- struct{}{}
	all.Wait()

	func() { // what breaks off gives back what it took
		defer func() { _ = recover() }()
		send("ann", "/dies", size)
	}()
	if memory.free != 3*size || len(memory.taken) != 0 {
		t.Errorf("%d free, %v taken after everything", memory.free, memory.taken)
	}
}

// Over a real connection: a body that does not arrive ends the request, and
// once it is there the handler may take its time.
func TestSlowBodies(t *testing.T) {
	setFor(t, &headStart, 300*time.Millisecond)
	type end struct {
		n   int
		err error
	}
	stalled, worked := make(chan end, 1), make(chan error, 1)
	r := engine(LimitBodies())
	r.POST("/stalls", func(c *gin.Context) {
		raw, err := io.ReadAll(c.Request.Body)
		stalled <- end{len(raw), err}
	})
	r.POST("/works", Streamed(1<<20), func(c *gin.Context) {
		if _, err := io.ReadAll(c.Request.Body); err != nil {
			worked <- err
			return
		}
		select { // three times as long as the body was given
		case <-time.After(900 * time.Millisecond):
		case <-c.Request.Context().Done():
		}
		worked <- c.Request.Context().Err()
		c.String(http.StatusOK, "done")
	})
	server := httptest.NewUnstartedServer(r)
	server.Config.WriteTimeout = 500 * time.Millisecond // shorter than the work
	server.Start()
	defer server.Close()

	conn, err := net.Dial("tcp", server.Listener.Addr().String())
	if err != nil {
		t.Fatal(err)
	}
	defer conn.Close()
	fmt.Fprintf(conn, "POST /stalls HTTP/1.1\r\nHost: x\r\nContent-Length: 1000\r\n\r\nonly this")
	select {
	case e := <-stalled:
		if e.err == nil || e.n != len("only this") {
			t.Errorf("%d bytes, %v", e.n, e.err)
		}
	case <-time.After(10 * time.Second):
		t.Fatal("still waiting for the rest")
	}

	// Small enough to be given no more time than the head start.
	res, err := http.Post(server.URL+"/works", "", bytes.NewReader(make([]byte, 1000)))
	if err != nil {
		t.Fatal(err)
	}
	defer res.Body.Close()
	if line, _ := bufio.NewReader(res.Body).ReadString('\n'); line != "done" || res.StatusCode != 200 {
		t.Errorf("%d %q", res.StatusCode, line)
	}
	if err := <-worked; err != nil {
		t.Errorf("the request ended while it was worked on: %v", err)
	}
}
