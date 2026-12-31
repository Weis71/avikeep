package middleware

import (
	"errors"
	"log"
	"net/http"
	"runtime/debug"

	"github.com/gin-gonic/gin"
)

// Recovery keeps one failing request from ending the server. gin's own version
// writes the request's headers to the log, and with them the cookie somebody
// is signed in with.
//
// A handler that cannot finish an answer it has begun panics with
// http.ErrAbortHandler: the connection is closed, and the browser sees that
// the rest is missing instead of taking half a file for a whole one.
func Recovery() gin.HandlerFunc {
	return func(c *gin.Context) {
		defer func() {
			r := recover()
			if r == nil {
				return
			}
			if err, ok := r.(error); ok && errors.Is(err, http.ErrAbortHandler) {
				panic(http.ErrAbortHandler)
			}
			log.Printf("[panic] %s %s: %v\n%s", c.Request.Method, printable(c.Request.URL.Path), r, debug.Stack())
			if c.Writer.Written() {
				panic(http.ErrAbortHandler)
			}
			c.AbortWithStatusJSON(http.StatusInternalServerError, gin.H{"error": "that did not work, try again", "code": "SERVER_ERROR"})
		}()
		c.Next()
	}
}
