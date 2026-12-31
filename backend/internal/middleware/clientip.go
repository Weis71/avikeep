package middleware

import (
	"fmt"
	"net/netip"
	"strings"

	"github.com/gin-gonic/gin"
)

// ─── Client address ──────────────────────────────────────────────────────────
//
// c.ClientIP() decides rate limits, sign-in lockouts, the company's list of
// allowed networks and what the audit log records, so it must not be something
// a client can choose. The rules:
//
//   - X-Forwarded-For / X-Real-IP are read ONLY when the request's direct
//     peer is a configured trusted proxy (TRUSTED_PROXIES). From any other
//     peer the headers are ignored and the peer's own address is the client.
//   - X-Forwarded-For is walked from the right (the entry the nearest proxy
//     added) leftwards, skipping trusted proxies; the first untrusted entry
//     is the client. Entries a client wrote itself sit to the LEFT of that
//     and are never reached. A malformed entry stops the walk and the peer
//     address is used instead.
//   - No platform header (CF-Connecting-IP, True-Client-IP, ...) is trusted
//     directly: any peer could send one. How the visitor's address travels
//     through the bundled Caddy and nginx is explained in
//     frontend/nginx.conf, and for other setups in docs/administration.md,
//     "Visitors' addresses and proxies".
//   - A trusted range covering every address (0.0.0.0/0, ::/0) is refused:
//     it would make the forwarded headers authoritative for anyone.
//
// This is gin's own algorithm (gin.Engine.ClientIP), configured explicitly
// here so a change of gin defaults cannot silently change it.

// ConfigureClientIP applies those rules to the engine.
func ConfigureClientIP(r *gin.Engine, trustedProxies []string) error {
	for _, p := range trustedProxies {
		if coversEverything(p) {
			return fmt.Errorf("trusted proxy %q covers every address, which would let any client choose its own IP; list your proxies' addresses instead", p)
		}
	}
	r.ForwardedByClientIP = true
	r.RemoteIPHeaders = []string{"X-Forwarded-For", "X-Real-IP"}
	r.TrustedPlatform = ""
	return r.SetTrustedProxies(trustedProxies)
}

func coversEverything(entry string) bool {
	entry = strings.TrimSpace(entry)
	if prefix, err := netip.ParsePrefix(entry); err == nil {
		return prefix.Bits() == 0
	}
	return false
}
