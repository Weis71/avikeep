package middleware

import (
	"bytes"
	"log"
	"net/http"
	"net/http/httptest"
	"os"
	"strings"
	"testing"

	"github.com/gin-gonic/gin"
)

func TestRecovery(t *testing.T) {
	var out bytes.Buffer
	log.SetOutput(&out)
	defer log.SetOutput(os.Stderr)

	r := gin.New()
	r.Use(Recovery())
	r.GET("/early", func(*gin.Context) { panic("something broke") })
	r.GET("/late", func(c *gin.Context) {
		c.String(http.StatusOK, "the first half")
		panic("something broke")
	})
	r.GET("/abort", func(*gin.Context) { panic(http.ErrAbortHandler) })

	ask := func(path string) (rec *httptest.ResponseRecorder, cut bool) {
		rec = httptest.NewRecorder()
		req := httptest.NewRequest("GET", path+"?token=in-the-query", nil)
		req.Header.Set("Cookie", "avikeep_session=in-the-cookie")
		req.Header.Set("Authorization", "Bearer in-the-header")
		defer func() {
			if v := recover(); v != nil {
				if cut = v == http.ErrAbortHandler; !cut {
					t.Errorf("%s: passed on %v", path, v)
				}
			}
		}()
		r.ServeHTTP(rec, req)
		return rec, false
	}

	if rec, cut := ask("/early"); cut || rec.Code != 500 || !strings.Contains(rec.Body.String(), "SERVER_ERROR") {
		t.Errorf("before an answer: %d %s, cut %v", rec.Code, rec.Body, cut)
	}
	// An answer that has begun cannot turn into an error message. The
	// connection ends, so that half of it is not taken for all of it.
	if _, cut := ask("/late"); !cut {
		t.Error("in the middle of an answer: the connection stayed open")
	}
	if _, cut := ask("/abort"); !cut {
		t.Error("a handler that gives up: the connection stayed open")
	}
	written := out.String()
	if n := strings.Count(written, "something broke"); n != 2 {
		t.Errorf("%d of 2 failures are in the log", n)
	}
	if strings.Contains(written, "in-the-") {
		t.Errorf("the log holds what signs somebody in:\n%s", written)
	}
}
