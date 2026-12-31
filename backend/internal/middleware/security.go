package middleware

import (
	"strings"

	"github.com/gin-gonic/gin"
)

// SecurityHeaders are for what this server answers itself: data, never pages.
// The app's pages come from nginx with their own policy (frontend/nginx.conf).
// Should an answer of the API ever be opened as a page, nothing in it may run
// or load. Routes that hand out file content or the captcha frame replace the
// policy with their own.
func SecurityHeaders(production bool) gin.HandlerFunc {
	return func(c *gin.Context) {
		h := c.Writer.Header()
		h.Set("Content-Security-Policy", "default-src 'none'; frame-ancestors 'none'; base-uri 'none'; form-action 'none'")
		h.Set("X-Content-Type-Options", "nosniff")
		h.Set("X-Frame-Options", "DENY")
		h.Set("Referrer-Policy", "no-referrer")
		// Other websites cannot embed anything from here.
		h.Set("Cross-Origin-Resource-Policy", "same-origin")
		if production {
			// No includeSubDomains and no preload: what other hosts of the
			// domain do is not this server's decision.
			h.Set("Strict-Transport-Security", "max-age=63072000")
		}
		if strings.HasPrefix(c.Request.URL.Path, "/api/") {
			h.Set("Cache-Control", "no-store")
		}
		c.Next()
	}
}
