package config

import (
	"net"
	"strings"
)

// checkProduction refuses what is fine on a developer's computer and dangerous
// on a server people use. Each of these would otherwise be a line in a
// checklist, which can be ticked without being true.
func (c *Config) checkProduction(r *reader) {
	if c.ServerKeys == "" && c.ServerKeysPath == "" {
		r.problem("SERVER_KEYS is empty. It protects every stored file and secret; make one with: echo \"k1:$(openssl rand -base64 32)\"")
	}
	if c.DBPassword == exampleDBPassword || len(c.DBPassword) < 16 {
		r.problem("DB_PASSWORD is the example password or shorter than 16 characters")
	}
	origin, err := parseOrigin(c.FrontendOrigin)
	if c.OnThisComputerOnly() {
		// Nothing but this computer's own address: with a real name, passwords'
		// proofs and cookies would travel over a network unencrypted. Safari
		// drops secure cookies on http://localhost, so they are plain ones.
		if err == nil && (origin.Scheme != "http" || origin.Hostname() != "localhost") {
			r.problem("FRONTEND_ORIGIN must be http://localhost:<port> when AVIKEEP_HTTPS_MODE is local, not %s", c.FrontendOrigin)
		}
		if c.CookieSecure {
			r.problem("COOKIE_SECURE must be false when AVIKEEP_HTTPS_MODE is local")
		}
	} else if !c.CookieSecure {
		// Without it the session cookie would also travel over plain HTTP.
		r.problem("COOKIE_SECURE is not true")
	}
	if err == nil {
		host := origin.Hostname()
		if !c.OnThisComputerOnly() && (origin.Scheme != "https" || localName(host)) {
			r.problem("FRONTEND_ORIGIN must be the https address people use, not %s", c.FrontendOrigin)
		}
		// A passkey belongs to the name it was made under. With a wrong one,
		// adding a passkey seems to work and signing in with it never does.
		if net.ParseIP(host) == nil && host != c.WebAuthnRPID && !strings.HasSuffix(host, "."+c.WebAuthnRPID) {
			r.problem("WEBAUTHN_RP_ID is %s, but people open the server as %s: passkeys would never work", c.WebAuthnRPID, host)
		}
	}
	// A captcha was asked for, or half of one was set up. Without one, wrong
	// passwords are held up by the lock after ten of them and the rate limits.
	if c.CaptchaSecret == "" && !r.boolean("CAPTCHA_DISABLED", true) {
		r.problem("CAPTCHA_DISABLED=false asks for a real captcha, but CAPTCHA_SECRET is empty")
	}
	if c.CaptchaSecret != "" && c.CaptchaSiteKey == "" {
		r.problem("CAPTCHA_SECRET is set without CAPTCHA_SITE_KEY, so the sign-in page could not show the check it asks for")
	}
	if c.Mail.SMTPHost != "" && c.Mail.SMTPSecurity == "none" && c.Mail.SMTPPassword != "" {
		r.problem("SMTP_SECURITY=none would send SMTP_PASSWORD unencrypted; use starttls or tls")
	}
}

func localName(host string) bool {
	host = strings.ToLower(host)
	return host == "localhost" || strings.HasSuffix(host, ".localhost")
}
