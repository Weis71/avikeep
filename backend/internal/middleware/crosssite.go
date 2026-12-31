package middleware

import (
	"fmt"
	"net/http"

	"github.com/gin-gonic/gin"
)

// Sites knows which requests other websites started. Browsers say where a
// request comes from (Sec-Fetch-Site, or Origin in old ones); a request
// without either is not from a browser and carries nobody's cookies.
type Sites struct{ rule *http.CrossOriginProtection }

// NewSites: trusted are the addresses people open the app at. The request's
// own host always counts.
func NewSites(trusted ...string) (*Sites, error) {
	rule := http.NewCrossOriginProtection()
	for _, origin := range trusted {
		if err := rule.AddTrustedOrigin(origin); err != nil {
			return nil, fmt.Errorf("trusted origin: %w", err)
		}
	}
	return &Sites{rule: rule}, nil
}

// OwnOnly refuses requests that change something and come from elsewhere.
//
// The session's CSRF token (Access.Session) protects signed-in people. This
// also covers what happens before there is a session: without it, another site
// could post a sign-in form and leave a visitor signed in to a stranger's
// account, where they would then put their own files.
func (s *Sites) OwnOnly() gin.HandlerFunc {
	return func(c *gin.Context) {
		if s.rule.Check(c.Request) != nil {
			refuseSite(c)
			return
		}
		c.Next()
	}
}

// OwnSocket is the same for opening a websocket: that is a GET, but a page of
// another site could open one with the visitor's cookies.
func (s *Sites) OwnSocket() gin.HandlerFunc {
	return func(c *gin.Context) {
		r := c.Request.Clone(c.Request.Context())
		r.Method = http.MethodPost
		if s.rule.Check(r) != nil {
			refuseSite(c)
			return
		}
		c.Next()
	}
}

func refuseSite(c *gin.Context) {
	c.AbortWithStatusJSON(http.StatusForbidden, gin.H{"error": "this request came from another website", "code": "OTHER_SITE"})
}
