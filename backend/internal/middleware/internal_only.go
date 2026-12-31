package middleware

// internal_only.go — a network-layer gate for routes that exist solely for
// container-to-container traffic.
//
// WHAT THIS IS AND IS NOT
// ───────────────────────
// The ONLYOFFICE callback rewrites document content, and the ONLYOFFICE
// download hands out plaintext. Neither has an AVIkeep session behind it; both
// are authenticated by a signed token. That signature is the PRIMARY control
// and this middleware is defence in depth — a second thing that has to be true.
//
// It is honest about its limits. It compares the DIRECT peer address, which is
// unforgeable, against a private-range allowlist. That defeats an attacker
// coming from the public internet. It does NOT defeat an attacker who already
// has code running on the Docker host or inside another container on the same
// network — their peer address is private too. For that threat the JWT is what
// stops them, which is exactly why the JWT is never optional.
//
// Deliberately reads RemoteAddr and NOT ClientIP(): ClientIP() honours
// X-Forwarded-For, which any client can set to whatever it likes. Trusting it
// here would convert this control into a one-header bypass.

import (
	"log"
	"net"
	"net/http"

	"github.com/gin-gonic/gin"
)

// privateNets is the set of addresses a container-network peer can legitimately
// have: loopback, RFC1918, RFC4193 unique-local, and link-local.
var privateNets = func() []*net.IPNet {
	cidrs := []string{
		"127.0.0.0/8", "::1/128",
		"10.0.0.0/8", "172.16.0.0/12", "192.168.0.0/16",
		"fc00::/7", "169.254.0.0/16", "fe80::/10",
	}
	out := make([]*net.IPNet, 0, len(cidrs))
	for _, c := range cidrs {
		if _, n, err := net.ParseCIDR(c); err == nil {
			out = append(out, n)
		}
	}
	return out
}()

func isPrivatePeer(remoteAddr string) bool {
	host, _, err := net.SplitHostPort(remoteAddr)
	if err != nil {
		host = remoteAddr // no port (unlikely, but don't fail open on a parse quirk)
	}
	ip := net.ParseIP(host)
	if ip == nil {
		return false
	}
	for _, n := range privateNets {
		if n.Contains(ip) {
			return true
		}
	}
	return false
}

// InternalOnly rejects any request whose direct peer is not on a private
// network. The answer is the one of an address that does not exist, so an
// outside scanner does not learn that there is something.
func InternalOnly() gin.HandlerFunc {
	return func(c *gin.Context) {
		if !isPrivatePeer(c.Request.RemoteAddr) {
			log.Printf("[InternalOnly] rejected %s %s from non-private peer %s",
				c.Request.Method, c.Request.URL.Path, c.Request.RemoteAddr)
			c.AbortWithStatusJSON(http.StatusNotFound, gin.H{"error": "not found", "code": "NOT_FOUND"})
			return
		}
		c.Next()
	}
}
