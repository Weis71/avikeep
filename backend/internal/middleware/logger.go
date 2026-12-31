package middleware

import (
	"log"
	"net/http"
	"strings"
	"time"

	"github.com/gin-gonic/gin"
)

// Logger writes one line per request: method, path, answer, duration, address.
// Never the query string (search words are in there) and never a header. Probes that
// only say "alive" are left out unless they fail.
func Logger() gin.HandlerFunc {
	return func(c *gin.Context) {
		start := time.Now()
		c.Next()
		status := c.Writer.Status()
		if status < http.StatusBadRequest && c.Request.URL.Path == "/api/health" {
			return
		}
		log.Printf("%s %s %d %s %s", c.Request.Method, printable(c.Request.URL.Path), status, time.Since(start).Round(100*time.Microsecond), c.ClientIP())
	}
}

// printable keeps a path from a stranger on one line of the log.
func printable(path string) string {
	const longest = 300
	if len(path) > longest {
		path = path[:longest] + "..."
	}
	return strings.Map(func(r rune) rune {
		if r < 0x20 || r == 0x7f || (r >= 0x80 && r < 0xa0) || r == '\u2028' || r == '\u2029' {
			return '?'
		}
		return r
	}, path)
}
