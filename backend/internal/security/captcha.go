package security

import (
	"context"
	"encoding/json"
	"net/http"
	"net/url"
	"strings"
	"time"
)

// captchaClient bounds the question to the captcha service, so that a slow or
// unreachable one cannot hold up signing in for long.
var captchaClient = &http.Client{Timeout: 5 * time.Second}

// VerifyCaptcha asks the captcha service whether a token is good. Cloudflare
// Turnstile, hCaptcha and reCAPTCHA all answer this same question the same way.
// Anything but a clear yes is a no.
func VerifyCaptcha(ctx context.Context, verifyURL, secret, token, remoteIP string) bool {
	token = strings.TrimSpace(token)
	if secret == "" || token == "" {
		return false
	}
	form := url.Values{"secret": {secret}, "response": {token}, "remoteip": {remoteIP}}
	req, err := http.NewRequestWithContext(ctx, http.MethodPost, verifyURL, strings.NewReader(form.Encode()))
	if err != nil {
		return false
	}
	req.Header.Set("Content-Type", "application/x-www-form-urlencoded")
	resp, err := captchaClient.Do(req)
	if err != nil {
		return false
	}
	defer resp.Body.Close()
	var out struct {
		Success bool `json:"success"`
	}
	return json.NewDecoder(http.MaxBytesReader(nil, resp.Body, 64<<10)).Decode(&out) == nil && out.Success
}
