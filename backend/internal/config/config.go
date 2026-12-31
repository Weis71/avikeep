// Package config reads the server's settings from the environment.
//
// A setting that cannot be read stops the server and names itself; nothing is
// guessed or silently replaced by a default. In production the settings that
// decide whether the server is protected are checked as well (production.go),
// so an unsafe server does not start.
//
// Every secret can come from a file instead: set NAME_FILE to its path
// (Docker secrets) and leave NAME empty.
package config

import (
	"fmt"
	"log"
	"net"
	"net/url"
	"os"
	"path/filepath"
	"strconv"
	"strings"
)

// Config is everything the server is told from outside. What the company
// decides (policies, quotas, two-factor for everybody) is in the database and
// set in Administration instead.
type Config struct {
	// Env is "production", or anything else for development.
	Env  string
	Port string
	// AppURL is the address in messages and links; FrontendOrigin is the
	// origin the browser loads the app from (scheme, host and port).
	AppURL         string
	FrontendOrigin string
	// CookieSecure: cookies travel over HTTPS only. Required in production,
	// except for a server for this computer only.
	CookieSecure bool
	// HTTPSMode is how install.sh was told to reach people: letsencrypt,
	// local-ca, behind-proxy or local; empty when set up in another way.
	HTTPSMode string
	// TrustedProxies are the peers whose X-Forwarded-For is believed
	// (middleware.ConfigureClientIP). Empty: nobody's.
	TrustedProxies []string

	// ServerKeys is the server's key ring (internal/keyring), read from
	// SERVER_KEYS, or from the file ServerKeysPath. GenerateServerKeys: a
	// missing file is made on the first start (development only).
	ServerKeys         string
	ServerKeysPath     string
	GenerateServerKeys bool

	DBHost     string
	DBPort     string
	DBUser     string
	DBPassword string
	DBName     string
	DBSSLMode  string
	// DBMigrate: "auto" applies missing migrations at the start, "check" only
	// refuses to start without them.
	DBMigrate string

	Storage Storage
	// Backup is where the server's own backups go (internal/backup). When they
	// are made, and how many are kept, is set in Administration.
	Backup Storage
	// MaxUploadSize is the largest file.
	MaxUploadSize int64

	// What one signed-in person may ask for in a second, and at once. From one
	// address may come twenty times as much: a whole office can have one.
	RateLimitRPS   float64
	RateLimitBurst int

	Mail Mail

	// Turnstile's two keys (internal/captchaframe). Without both, nobody is
	// asked to prove that they are no robot.
	CaptchaSecret    string
	CaptchaSiteKey   string
	CaptchaVerifyURL string

	// GeoIPDBPath is an optional local MaxMind database (internal/geoip). The
	// server never asks anybody else where an address is.
	GeoIPDBPath string

	WebAuthnRPID          string
	WebAuthnRPDisplayName string
	WebAuthnRPOrigins     []string

	OnlyOffice OnlyOffice

	AI
}

// Storage says where encrypted content is kept.
type Storage struct {
	// Provider is "local" (a folder of this machine) or "s3" (any
	// S3-compatible store; "r2" is another name for it).
	Provider       string
	Path           string
	Endpoint       string
	Region         string
	AccessKeyID    string
	SecretKey      string
	Bucket         string
	Prefix         string
	ForcePathStyle bool
}

// Mail says how messages reach people: over SMTP, through Resend, or, with
// neither, not at all (they are written to the server's log).
type Mail struct {
	FromAddress string
	FromName    string

	SMTPHost     string
	SMTPPort     int
	SMTPUsername string
	SMTPPassword string
	// SMTPSecurity is "starttls" (usual on port 587), "tls" (port 465) or
	// "none" (a relay on the same machine or network).
	SMTPSecurity string

	ResendAPIKey string
}

// OnlyOffice is the optional editor for working on Office files together. The
// documents it opens are readable by this server, so it stays off until a
// secret is set.
type OnlyOffice struct {
	JWTSecret string
	// InternalURL is where this server reaches the editor, CallbackBase where
	// the editor reaches this server: both on the private container network.
	InternalURL  string
	CallbackBase string
	// PublicPath is the path under which nginx passes the browser to it.
	PublicPath string
}

// Enabled reports whether everything the editor needs is set.
func (o OnlyOffice) Enabled() bool {
	return o.JWTSecret != "" && o.InternalURL != "" && o.CallbackBase != ""
}

// AI holds the settings of the AI workspace (internal/ai). Keys stay on the
// server. A provider without its key is not offered; model lists are
// comma-separated and checked against the provider's own list at the start.
type AI struct {
	GeminiAPIKey string
	GeminiModels string

	// OllamaBaseURL and AILocalModels: models that run on this server.
	OllamaBaseURL string
	AILocalModels string

	AnthropicAPIKey string
	AnthropicModels string
	// AnthropicBaseURL is read from AVIKEEP_ANTHROPIC_BASE_URL, deliberately
	// not ANTHROPIC_BASE_URL: developer tools set that one in shells, docker
	// compose prefers shell variables to .env, and the key and every shared
	// document would then go to whatever it names.
	AnthropicBaseURL string
	// XWork is the workspace agent. It runs on Anthropic's API only.
	XWorkModel     string
	XWorkEffort    string
	XWorkMaxTokens int64
	OpenAIAPIKey   string
	OpenAIModels   string
	OpenAIBaseURL  string
	// AIDailyTurns is how many turns a person has per day on other companies'
	// models (0 = no limit), AIMaxConcurrentTurns how many at the same time.
	AIDailyTurns         int
	AIMaxConcurrentTurns int
}

// Production reports whether this is a server for people.
func (c *Config) Production() bool { return c.Env == "production" }

// OnThisComputerOnly reports whether the server was installed for the computer
// it runs on and nobody else (HTTPS mode "local"). Then it is opened at
// http://localhost, which never leaves the computer; browsers treat it like
// HTTPS. Every other plain address is still refused (production.go).
func (c *Config) OnThisComputerOnly() bool { return c.HTTPSMode == "local" }

// TurnstileWidget reports whether the sign-in page shows Cloudflare's check:
// a site key to get a token with, and a secret to verify it with.
func (c *Config) TurnstileWidget() bool { return c.CaptchaSecret != "" && c.CaptchaSiteKey != "" }

// DBConnString is the address of the database. Name and password may contain
// any character.
func (c *Config) DBConnString() string {
	u := url.URL{
		Scheme:   "postgres",
		User:     url.UserPassword(c.DBUser, c.DBPassword),
		Host:     net.JoinHostPort(c.DBHost, c.DBPort),
		Path:     "/" + c.DBName,
		RawQuery: url.Values{"sslmode": {c.DBSSLMode}}.Encode(),
	}
	return u.String()
}

// The defaults that ship in .env.example. They are public, so they protect
// nothing: production refuses them.
const (
	exampleDBPassword = "avikeep_secret"
	turnstileVerify   = "https://challenges.cloudflare.com/turnstile/v0/siteverify"
	// Loopback and private networks: in the bundled setup the server's direct
	// peer is always the nginx container, which sets the header itself.
	privateProxies = "127.0.0.1/32,::1/128,10.0.0.0/8,172.16.0.0/12,192.168.0.0/16,fc00::/7"
)

// Load reads and checks the settings.
func Load() (*Config, error) {
	r := &reader{}

	c := &Config{
		Env:            r.text("APP_ENV", "development"),
		Port:           r.text("APP_PORT", "8080"),
		AppURL:         strings.TrimRight(r.text("APP_URL", "http://localhost:8080"), "/"),
		FrontendOrigin: strings.TrimRight(r.text("FRONTEND_ORIGIN", "http://localhost:5173"), "/"),
		CookieSecure:   r.boolean("COOKIE_SECURE", false),
		HTTPSMode:      r.text("AVIKEEP_HTTPS_MODE", ""),
		TrustedProxies: proxies(r.text("TRUSTED_PROXIES", privateProxies)),

		DBHost:     r.text("DB_HOST", "localhost"),
		DBPort:     r.text("DB_PORT", "5432"),
		DBUser:     r.text("DB_USER", "avikeep"),
		DBPassword: r.secret("DB_PASSWORD"),
		DBName:     r.text("DB_NAME", "avikeep"),
		DBSSLMode:  r.oneOf("DB_SSLMODE", "disable", "allow", "prefer", "require", "verify-ca", "verify-full"),
		DBMigrate:  r.oneOf("DB_MIGRATE", "auto", "check"),

		Storage:       r.storage("STORAGE_PROVIDER", "LOCAL_STORAGE_PATH", "./data/storage", "S3_"),
		Backup:        r.storage("BACKUP_PROVIDER", "BACKUP_PATH", "./data/backups", "BACKUP_S3_"),
		MaxUploadSize: r.integer("MAX_UPLOAD_SIZE", 10<<30, 1<<20, 1<<44),

		// The app's first screen sends about 15 requests in one second.
		RateLimitRPS:   r.number("RATE_LIMIT_RPS", 10, 0.1, 10000),
		RateLimitBurst: int(r.integer("RATE_LIMIT_BURST", 40, 1, 100000)),

		Mail: Mail{
			FromAddress:  r.text("MAIL_FROM_ADDRESS", ""),
			FromName:     r.text("MAIL_FROM_NAME", "AVIkeep"),
			SMTPHost:     r.text("SMTP_HOST", ""),
			SMTPPort:     int(r.integer("SMTP_PORT", 587, 1, 65535)),
			SMTPUsername: r.text("SMTP_USERNAME", ""),
			SMTPPassword: r.secret("SMTP_PASSWORD"),
			SMTPSecurity: r.oneOf("SMTP_SECURITY", "starttls", "tls", "none"),
			ResendAPIKey: r.secret("EMAIL_API_KEY"),
		},

		CaptchaSecret:    r.secret("CAPTCHA_SECRET"),
		CaptchaSiteKey:   r.text("CAPTCHA_SITE_KEY", ""),
		CaptchaVerifyURL: r.text("CAPTCHA_VERIFY_URL", turnstileVerify),

		GeoIPDBPath: r.text("GEOIP_DB_PATH", "./data/GeoLite2-City.mmdb"),

		WebAuthnRPDisplayName: r.text("WEBAUTHN_RP_DISPLAY_NAME", "AVIkeep"),

		OnlyOffice: OnlyOffice{
			JWTSecret:    r.secret("ONLYOFFICE_JWT_SECRET"),
			InternalURL:  r.text("ONLYOFFICE_INTERNAL_URL", "http://avikeep-onlyoffice"),
			CallbackBase: r.text("ONLYOFFICE_CALLBACK_BASE", "http://avikeep-backend:8080"),
			PublicPath:   r.text("ONLYOFFICE_PUBLIC_PATH", "/onlyoffice"),
		},

		AI: AI{
			GeminiAPIKey:     r.secret("GEMINI_API_KEY"),
			GeminiModels:     r.text("GEMINI_MODELS", "gemini-3.5-flash-lite"),
			OllamaBaseURL:    r.text("OLLAMA_BASE_URL", ""),
			AILocalModels:    r.text("AI_LOCAL_MODELS", ""),
			AnthropicAPIKey:  r.secret("ANTHROPIC_API_KEY"),
			AnthropicModels:  r.text("ANTHROPIC_MODELS", ""),
			AnthropicBaseURL: r.text("AVIKEEP_ANTHROPIC_BASE_URL", ""),
			XWorkModel:       r.text("XWORK_MODEL", "claude-haiku-5-5"),
			XWorkEffort:      r.oneOf("XWORK_EFFORT", "medium", "low", "high"),
			// Room for thinking plus a long document in one turn.
			XWorkMaxTokens: r.integer("XWORK_MAX_TOKENS", 32000, 1024, 128000),
			OpenAIAPIKey:   r.secret("OPENAI_API_KEY"),
			OpenAIModels:   r.text("OPENAI_MODELS", "gpt-5,gpt-5-mini"),
			OpenAIBaseURL:  r.text("OPENAI_BASE_URL", "https://api.openai.com/v1"),
			// A task of the agent takes several turns.
			AIDailyTurns:         int(r.integer("AI_DAILY_TURNS", 300, 0, 1_000_000)),
			AIMaxConcurrentTurns: int(r.integer("AI_MAX_CONCURRENT_TURNS", 2, 1, 100)),
		},
	}

	if c.DBPassword == "" {
		c.DBPassword = exampleDBPassword
	}

	// The key ring: SERVER_KEYS, or the file SERVER_KEYS_FILE names. Without
	// either, a development server makes one in KEYS_DIR.
	c.ServerKeys = r.text("SERVER_KEYS", "")
	c.ServerKeysPath = r.text("SERVER_KEYS_FILE", "")
	if c.ServerKeys != "" && c.ServerKeysPath != "" {
		r.problem("SERVER_KEYS and SERVER_KEYS_FILE are both set; use one of them")
	}
	if c.ServerKeys == "" && c.ServerKeysPath == "" && !c.Production() {
		c.ServerKeysPath = filepath.Join(r.text("KEYS_DIR", "./data/keys"), "server.keys")
		c.GenerateServerKeys = true
	}

	// The app's own address: the check of where a request comes from, and
	// passkeys, compare against it byte by byte.
	origin, err := parseOrigin(c.FrontendOrigin)
	if err != nil {
		r.problem("FRONTEND_ORIGIN: %v", err)
	}
	if _, err := parseOrigin(c.AppURL); err != nil {
		r.problem("APP_URL: %v", err)
	}
	host := ""
	if origin != nil {
		host = origin.Hostname()
	}
	c.WebAuthnRPID = r.text("WEBAUTHN_RP_ID", host)
	c.WebAuthnRPOrigins = list(r.text("WEBAUTHN_RP_ORIGINS", c.FrontendOrigin))

	// A backup that lies among the files it is a copy of would be lost with
	// them, and be cleaned away as something that does not belong there.
	if within(c.Backup, c.Storage) || within(c.Storage, c.Backup) {
		r.problem("the backups and the files need places of their own: neither may be inside the other")
	}

	if c.Mail.SMTPHost != "" && c.Mail.ResendAPIKey != "" {
		r.problem("SMTP_HOST and EMAIL_API_KEY are both set; mail goes one way")
	}
	if (c.Mail.SMTPHost != "" || c.Mail.ResendAPIKey != "") && c.Mail.FromAddress == "" {
		r.problem("mail is set up without MAIL_FROM_ADDRESS (the address messages come from)")
	}

	if c.Production() {
		c.checkProduction(r)
	}
	if err := r.err(c.Production()); err != nil {
		return nil, err
	}
	c.warnAboutCaptcha()
	return c, nil
}

// warnAboutCaptcha says when only half of the captcha is set up. Production
// refuses the first case (production.go).
func (c *Config) warnAboutCaptcha() {
	switch {
	case c.CaptchaSecret != "" && c.CaptchaSiteKey == "":
		log.Printf("[config] CAPTCHA_SECRET is set without CAPTCHA_SITE_KEY: the sign-in page cannot show the check, so there is none.")
	case c.CaptchaSecret == "" && c.CaptchaSiteKey != "":
		log.Printf("[config] CAPTCHA_SITE_KEY is set without CAPTCHA_SECRET, so it is not used.")
	case c.CaptchaSecret != "" && !strings.Contains(c.CaptchaVerifyURL, "/turnstile/"):
		log.Printf("[config] The sign-in page shows Cloudflare Turnstile, but CAPTCHA_VERIFY_URL is not a Turnstile address, so its answers will not verify.")
	}
}

// parseOrigin reads scheme, host and port; anything more is a mistake.
func parseOrigin(raw string) (*url.URL, error) {
	u, err := url.Parse(raw)
	if err != nil {
		return nil, fmt.Errorf("%q is not an address", raw)
	}
	if (u.Scheme != "http" && u.Scheme != "https") || u.Host == "" {
		return nil, fmt.Errorf("%q must look like https://cloud.example.org", raw)
	}
	if u.Path != "" || u.RawQuery != "" || u.Fragment != "" || u.User != nil {
		return nil, fmt.Errorf("%q must be the scheme and the host only, for example https://cloud.example.org", raw)
	}
	return u, nil
}

// proxies reads TRUSTED_PROXIES; "none" trusts nobody.
func proxies(raw string) []string {
	if strings.EqualFold(strings.TrimSpace(raw), "none") {
		return []string{}
	}
	return list(raw)
}

func list(raw string) []string {
	out := []string{}
	for _, part := range strings.Split(raw, ",") {
		if part = strings.TrimSpace(part); part != "" {
			out = append(out, part)
		}
	}
	return out
}

// reader reads environment variables and collects what is wrong with them, so
// all of it is said at once.
type reader struct {
	problems []string
}

func (r *reader) problem(format string, args ...any) {
	r.problems = append(r.problems, fmt.Sprintf(format, args...))
}

func (r *reader) err(production bool) error {
	if len(r.problems) == 0 {
		return nil
	}
	where := "Fix them in the environment, then start again"
	if production {
		where = "Fix them in the server's .env, then start again; SELF-HOSTING.md explains each one"
	}
	return fmt.Errorf("refusing to start with these settings:\n  - %s\n%s", strings.Join(r.problems, "\n  - "), where)
}

func (r *reader) text(key, fallback string) string {
	if v := strings.TrimSpace(os.Getenv(key)); v != "" {
		return v
	}
	return fallback
}

// secret reads KEY, or the file KEY_FILE names. The value is never logged.
func (r *reader) secret(key string) string {
	value, path := os.Getenv(key), r.text(key+"_FILE", "")
	switch {
	case path == "":
		return strings.TrimSpace(value)
	case strings.TrimSpace(value) != "":
		r.problem("%s and %s_FILE are both set; use one of them", key, key)
		return ""
	}
	raw, err := os.ReadFile(path)
	if err != nil {
		r.problem("%s_FILE: %v", key, err)
		return ""
	}
	v := strings.TrimSpace(string(raw))
	if v == "" {
		r.problem("%s_FILE: %s is empty", key, path)
	}
	return v
}

func (r *reader) boolean(key string, fallback bool) bool {
	raw := r.text(key, "")
	if raw == "" {
		return fallback
	}
	v, err := strconv.ParseBool(strings.ToLower(raw))
	if err != nil {
		r.problem("%s=%q: use true or false", key, raw)
	}
	return v
}

func (r *reader) integer(key string, fallback, least, most int64) int64 {
	raw := r.text(key, "")
	if raw == "" {
		return fallback
	}
	v, err := strconv.ParseInt(raw, 10, 64)
	if err != nil || v < least || v > most {
		r.problem("%s=%q: use a whole number from %d to %d", key, raw, least, most)
		return fallback
	}
	return v
}

func (r *reader) number(key string, fallback, least, most float64) float64 {
	raw := r.text(key, "")
	if raw == "" {
		return fallback
	}
	v, err := strconv.ParseFloat(raw, 64)
	if err != nil || !(v >= least && v <= most) {
		r.problem("%s=%q: use a number from %g to %g", key, raw, least, most)
		return fallback
	}
	return v
}

// storage reads one place for content: a folder, or a bucket whose settings
// begin with s3.
func (r *reader) storage(provider, path, usual, s3 string) Storage {
	s := Storage{Provider: r.oneOf(provider, "local", "s3", "r2")}
	if s.Provider == "local" {
		s.Path = r.text(path, usual)
		return s
	}
	s.Provider = "s3"
	s.Endpoint = r.text(s3+"ENDPOINT", "")
	s.Region = r.text(s3+"REGION", "auto")
	s.AccessKeyID = r.secret(s3 + "ACCESS_KEY_ID")
	s.SecretKey = r.secret(s3 + "SECRET_ACCESS_KEY")
	s.Bucket = r.text(s3+"BUCKET", "")
	s.Prefix = r.text(s3+"PREFIX", "")
	s.ForcePathStyle = r.boolean(s3+"FORCE_PATH_STYLE", false)
	if s.Endpoint == "" || s.AccessKeyID == "" || s.SecretKey == "" || s.Bucket == "" {
		r.problem("%s=s3 needs %[2]sENDPOINT, %[2]sACCESS_KEY_ID, %[2]sSECRET_ACCESS_KEY and %[2]sBUCKET", provider, s3)
	}
	return s
}

// within reports whether a lies inside b.
func within(a, b Storage) bool {
	if a.Provider != b.Provider {
		return false
	}
	if a.Provider == "s3" {
		return a.Endpoint == b.Endpoint && a.Bucket == b.Bucket && strings.HasPrefix(slashed(a.Prefix), slashed(b.Prefix))
	}
	inner, err1 := filepath.Abs(a.Path)
	outer, err2 := filepath.Abs(b.Path)
	if err1 != nil || err2 != nil {
		return false
	}
	rel, err := filepath.Rel(outer, inner)
	return err == nil && rel != ".." && !strings.HasPrefix(rel, ".."+string(filepath.Separator))
}

func slashed(prefix string) string {
	if prefix = strings.Trim(prefix, "/"); prefix == "" {
		return ""
	}
	return prefix + "/"
}

// oneOf reads one of a few words; the first is the default.
func (r *reader) oneOf(key string, words ...string) string {
	raw := strings.ToLower(r.text(key, words[0]))
	for _, w := range words {
		if raw == w {
			return w
		}
	}
	r.problem("%s=%q: use one of %s", key, raw, strings.Join(words, ", "))
	return words[0]
}
