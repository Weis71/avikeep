// Package captchaframe serves the small page that hosts Cloudflare Turnstile
// for the sign-in page.
//
// Why a page of its own: the app's Content-Security-Policy (nginx, and
// middleware.SecurityHeaders for the API) allows scripts from the app's own
// origin only, and it stays that way. Turnstile is a script from
// challenges.cloudflare.com, so it runs here instead, under a policy that
// allows Cloudflare's challenge origin and nothing else from outside. The
// sign-in page shows this page in a frame (the app's policy already allows
// same-origin frames) and gets one thing back through postMessage: the
// token, which it sends with the next sign-in attempt. The backend checks
// that token with Cloudflare (security.VerifyCaptcha); nothing here decides
// anything.
//
// Both routes answer 404 unless a real captcha is configured, that is
// CAPTCHA_SECRET and CAPTCHA_SITE_KEY together. The sign-in page then keeps
// its presence check, which is what the backend accepts without a secret.
package captchaframe

import (
	_ "embed"
	"html/template"
	"net/http"
	"strings"

	"github.com/gin-gonic/gin"
)

// Policy is the frame page's Content-Security-Policy. Scripts: this origin
// (frame.js) and Cloudflare's challenge origin (Turnstile's api.js, which
// frame.js loads). Frames and connections: Cloudflare's challenge origin
// only, for the widget itself. No form, no base URL, no plugin. Only this
// origin may frame the page.
const Policy = "default-src 'none'; " +
	"script-src 'self' https://challenges.cloudflare.com; " +
	"frame-src https://challenges.cloudflare.com; " +
	"connect-src https://challenges.cloudflare.com; " +
	"style-src 'unsafe-inline'; " +
	"base-uri 'none'; " +
	"form-action 'none'; " +
	"frame-ancestors 'self'"

// ScriptPath is where the page loads frame.js from. The API is served on the
// app's own origin (nginx proxies /api/), so this is the same origin the
// policy's 'self' names.
const ScriptPath = "/api/captcha/frame.js"

//go:embed frame.js
var frameScript []byte

// languages are the sign-in page's languages as Turnstile names them
// (Cloudflare's supported-languages list); anything else renders in "auto".
var languages = map[string]bool{
	"en": true, "fr": true, "es": true, "de": true,
	"it": true, "pt-br": true, "ru": true, "tr": true,
}

var page = template.Must(template.New("frame").Parse(`<!doctype html>
<html lang="{{.Lang}}">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="robots" content="noindex, nofollow">
<title>Turnstile</title>
<style>html,body{margin:0;padding:0;background:transparent;overflow:hidden}#avikeep-turnstile{display:flex;justify-content:center}</style>
</head>
<body>
<div id="avikeep-turnstile" data-sitekey="{{.SiteKey}}"></div>
<script src="{{.Script}}"></script>
</body>
</html>
`))

// Frame serves the page for one site key.
type Frame struct {
	siteKey string
}

// New returns the frame for the configured site key. Pass "" when no real
// captcha is configured (no secret or no site key): both routes then answer
// 404.
func New(siteKey string) *Frame {
	return &Frame{siteKey: strings.TrimSpace(siteKey)}
}

// Page serves the HTML page: GET /api/captcha/frame?theme=&size=&lang=.
// theme, size and lang only style the widget; frame.js reads and checks
// them. The site key comes from the server's configuration, never from the
// request.
func (f *Frame) Page(c *gin.Context) {
	if f == nil || f.siteKey == "" {
		c.JSON(http.StatusNotFound, gin.H{"error": "not found"})
		return
	}
	lang := c.Query("lang")
	if !languages[lang] {
		lang = "en"
	}
	h := c.Writer.Header()
	// Replaces the API's own policy (middleware.SecurityHeaders), which
	// forbids framing and outside scripts; this response is the one place
	// that needs both.
	h.Set("Content-Security-Policy", Policy)
	h.Set("X-Frame-Options", "SAMEORIGIN")
	h.Set("Content-Type", "text/html; charset=utf-8")
	c.Status(http.StatusOK)
	_ = page.Execute(c.Writer, struct{ Lang, SiteKey, Script string }{lang, f.siteKey, ScriptPath})
}

// Script serves frame.js: GET /api/captcha/frame.js.
func (f *Frame) Script(c *gin.Context) {
	if f == nil || f.siteKey == "" {
		c.JSON(http.StatusNotFound, gin.H{"error": "not found"})
		return
	}
	c.Data(http.StatusOK, "text/javascript; charset=utf-8", frameScript)
}
