package gateway

import (
	"context"
	"io"
	"net/http"
	"net/http/httptest"
	"testing"
	"time"
)

// The server's own model is read into memory at the start, without a question,
// and only when one is set up.
func TestLocalModelIsLoadedInAdvance(t *testing.T) {
	loaded := make(chan string, 10)
	ollama := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		switch r.URL.Path {
		case "/v1/models":
			_, _ = io.WriteString(w, `{"data":[{"id":"small"},{"id":"other"}]}`)
		case "/api/generate":
			b, _ := io.ReadAll(r.Body)
			loaded <- r.Method + " " + string(b)
		default:
			t.Errorf("asked for %s", r.URL.Path)
		}
	}))
	defer ollama.Close()

	r := Build(context.Background(), BuildOptions{LocalBaseURL: ollama.URL + "/", LocalModels: []string{"small"}})
	if m := r.Models(); len(m) != 1 || !m[0].Local {
		t.Errorf("offered: %+v", m)
	}
	select {
	case got := <-loaded:
		if got != `POST {"model":"small"}` {
			t.Errorf("the request: %s", got)
		}
	case <-time.After(10 * time.Second):
		t.Error("the model was not loaded")
	}
	if r := Build(context.Background(), BuildOptions{LocalBaseURL: ollama.URL}); len(r.Models()) != 0 || len(loaded) != 0 {
		t.Error("something is offered or loaded without a model")
	}
}
