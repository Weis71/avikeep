package middleware

import (
	"net/http"
	"net/http/httptest"
	"testing"

	"github.com/gin-gonic/gin"

	"avikeep/internal/company"
)

// The default TRUSTED_PROXIES (config.defaultTrustedProxies): loopback and
// private ranges, i.e. the nginx container on the Docker network.
var defaultProxies = []string{"127.0.0.1/32", "::1/128", "10.0.0.0/8", "172.16.0.0/12", "192.168.0.0/16", "fc00::/7"}

func clientIPOf(t *testing.T, proxies []string, peer string, headers map[string]string) string {
	t.Helper()
	gin.SetMode(gin.TestMode)
	r := gin.New()
	if err := ConfigureClientIP(r, proxies); err != nil {
		t.Fatalf("configure: %v", err)
	}
	var got string
	r.GET("/ip", func(c *gin.Context) { got = c.ClientIP() })
	req := httptest.NewRequest(http.MethodGet, "/ip", nil)
	req.RemoteAddr = peer
	for k, v := range headers {
		req.Header.Set(k, v)
	}
	r.ServeHTTP(httptest.NewRecorder(), req)
	return got
}

func TestClientIPResolution(t *testing.T) {
	cases := []struct {
		name    string
		proxies []string
		peer    string
		headers map[string]string
		want    string
	}{
		{"direct connection, no headers", defaultProxies, "198.51.100.7:5000", nil, "198.51.100.7"},
		{"direct connection with a forged X-Forwarded-For", defaultProxies, "198.51.100.7:5000",
			map[string]string{"X-Forwarded-For": "203.0.113.50"}, "198.51.100.7"},
		{"direct connection with a forged X-Real-IP", defaultProxies, "198.51.100.7:5000",
			map[string]string{"X-Real-IP": "203.0.113.50"}, "198.51.100.7"},
		{"direct connection with a forged CF-Connecting-IP", defaultProxies, "198.51.100.7:5000",
			map[string]string{"CF-Connecting-IP": "203.0.113.50"}, "198.51.100.7"},
		{"trusted proxy (nginx container) forwards the client", defaultProxies, "172.18.0.4:41000",
			map[string]string{"X-Forwarded-For": "203.0.113.50"}, "203.0.113.50"},
		// A proxy that APPENDS (proxy_add_x_forwarded_for) behind a client that
		// sent its own header: the forged entry is to the left and never read.
		{"appending proxy: client-written entries are ignored", defaultProxies, "172.18.0.4:41000",
			map[string]string{"X-Forwarded-For": "1.2.3.4, 203.0.113.50"}, "203.0.113.50"},
		// WHY nginx.conf sends the connecting address alone when it is opened
		// directly (its port 8080): a browser that reaches nginx through the
		// Docker gateway (172.x, trusted) gets that gateway appended, and the
		// walk skips it straight to whatever the client wrote.
		{"an appended chain through a trusted gateway exposes the client's own entry", defaultProxies, "172.18.0.4:41000",
			map[string]string{"X-Forwarded-For": "1.2.3.4, 172.19.0.1"}, "1.2.3.4"},
		{"the same request through an overwriting proxy", defaultProxies, "172.18.0.4:41000",
			map[string]string{"X-Forwarded-For": "172.19.0.1"}, "172.19.0.1"},
		{"chain through an internal hop", defaultProxies, "127.0.0.1:41000",
			map[string]string{"X-Forwarded-For": "203.0.113.50, 10.0.0.3"}, "203.0.113.50"},
		{"malformed entry: the peer is used", defaultProxies, "172.18.0.4:41000",
			map[string]string{"X-Forwarded-For": "not-an-ip"}, "172.18.0.4"},
		{"malformed X-Forwarded-For, X-Real-IP from the proxy", defaultProxies, "172.18.0.4:41000",
			map[string]string{"X-Forwarded-For": "garbage", "X-Real-IP": "203.0.113.50"}, "203.0.113.50"},
		{"CF-Connecting-IP from a trusted peer is still not read", defaultProxies, "172.18.0.4:41000",
			map[string]string{"CF-Connecting-IP": "203.0.113.50"}, "172.18.0.4"},
		{"IPv6 client through a trusted IPv6 proxy", defaultProxies, "[::1]:41000",
			map[string]string{"X-Forwarded-For": "2001:db8::7"}, "2001:db8::7"},
		{"IPv6 direct connection with a forged header", defaultProxies, "[2001:db8::9]:41000",
			map[string]string{"X-Forwarded-For": "203.0.113.50"}, "2001:db8::9"},
		{"no trusted proxies: headers never read", []string{}, "127.0.0.1:41000",
			map[string]string{"X-Forwarded-For": "203.0.113.50"}, "127.0.0.1"},
		{"only the configured edge is trusted", []string{"192.0.2.10/32"}, "192.0.2.10:443",
			map[string]string{"X-Forwarded-For": "203.0.113.50"}, "203.0.113.50"},
		{"a private peer that is not the configured edge", []string{"192.0.2.10/32"}, "172.18.0.4:443",
			map[string]string{"X-Forwarded-For": "203.0.113.50"}, "172.18.0.4"},
	}
	for _, tc := range cases {
		t.Run(tc.name, func(t *testing.T) {
			if got := clientIPOf(t, tc.proxies, tc.peer, tc.headers); got != tc.want {
				t.Fatalf("ClientIP = %q, want %q", got, tc.want)
			}
		})
	}
}

func TestConfigureClientIPRefusesTrustEverything(t *testing.T) {
	for _, bad := range [][]string{{"0.0.0.0/0"}, {"::/0"}, {"10.0.0.0/8", " 0.0.0.0/0 "}, {"not-a-cidr"}} {
		if err := ConfigureClientIP(gin.New(), bad); err == nil {
			t.Errorf("accepted %v", bad)
		}
	}
}

// The company's list of networks sees what ClientIP resolved, including an
// IPv4 client that reaches an IPv6 listener as an IPv4-mapped address.
func TestNetworkListOnResolvedAddresses(t *testing.T) {
	policy := company.Policy{IPAllowlist: []string{"203.0.113.0/24", "2001:db8:1::/48"}}
	for ip, want := range map[string]bool{
		"203.0.113.50":        true,
		"::ffff:203.0.113.50": true,
		"2001:db8:1::5":       true,
		"198.51.100.7":        false,
		"2001:db8:2::5":       false,
		"":                    false,
		"garbage":             false,
	} {
		if got := policy.AllowsIP(ip); got != want {
			t.Errorf("AllowsIP(%q) = %v, want %v", ip, got, want)
		}
	}
	// A forged header from a direct connection never reaches the list.
	ip := clientIPOf(t, defaultProxies, "198.51.100.7:5000", map[string]string{"X-Forwarded-For": "203.0.113.50"})
	if policy.AllowsIP(ip) {
		t.Fatalf("the forged address %q got in", ip)
	}
}
