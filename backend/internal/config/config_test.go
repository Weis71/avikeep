package config

import (
	"encoding/base64"
	"os"
	"path/filepath"
	"regexp"
	"strings"
	"testing"

	"github.com/jackc/pgx/v5/pgxpool"

	"avikeep/internal/keyring"
)

// production is a server for people, set up as SELF-HOSTING.md says.
func production() map[string]string {
	return map[string]string{
		"APP_ENV":         "production",
		"SERVER_KEYS":     keyring.Generate("k1"),
		"DB_PASSWORD":     strings.Repeat("b", 24),
		"COOKIE_SECURE":   "true",
		"APP_URL":         "https://cloud.example.org",
		"FRONTEND_ORIGIN": "https://cloud.example.org",
	}
}

// use sets exactly these settings: everything the server knows about is empty
// otherwise, whatever the shell running the tests has.
func use(t *testing.T, env map[string]string) {
	t.Helper()
	source, err := os.ReadFile("config.go")
	if err != nil {
		t.Fatal(err)
	}
	// A name in one piece, or the end of one: S3_BUCKET is s3+"BUCKET".
	for _, m := range regexp.MustCompile(`(\w+ ?\+ ?)?"([A-Z][A-Z0-9_]+)"`).FindAllStringSubmatch(string(source), -1) {
		keys := []string{m[2]}
		if m[1] != "" {
			keys = []string{"S3_" + m[2], "BACKUP_S3_" + m[2]}
		}
		for _, key := range keys {
			t.Setenv(key, "")
			t.Setenv(key+"_FILE", "")
		}
	}
	for k, v := range env {
		t.Setenv(k, v)
	}
}

func refuses(t *testing.T, env map[string]string, names string) {
	t.Helper()
	use(t, env)
	_, err := Load()
	if err == nil {
		t.Fatalf("these settings were accepted; they must be refused because of %s", names)
	}
	if !strings.Contains(err.Error(), names) {
		t.Fatalf("the refusal must name %s: %v", names, err)
	}
}

func accepts(t *testing.T, env map[string]string) *Config {
	t.Helper()
	use(t, env)
	c, err := Load()
	if err != nil {
		t.Fatalf("these settings must be accepted: %v", err)
	}
	return c
}

func TestProductionRefusesWhatProtectsNobody(t *testing.T) {
	accepts(t, production())
	for name, c := range map[string]struct{ key, value, names string }{
		"no server key":               {"SERVER_KEYS", "", "SERVER_KEYS"},
		"the example password":        {"DB_PASSWORD", "avikeep_secret", "DB_PASSWORD"},
		"no database password":        {"DB_PASSWORD", "", "DB_PASSWORD"},
		"a short database password":   {"DB_PASSWORD", "short", "DB_PASSWORD"},
		"cookies over http":           {"COOKIE_SECURE", "false", "COOKIE_SECURE"},
		"the app over http":           {"FRONTEND_ORIGIN", "http://cloud.example.org", "FRONTEND_ORIGIN"},
		"the app on localhost":        {"FRONTEND_ORIGIN", "https://localhost", "FRONTEND_ORIGIN"},
		"the app on a local name":     {"FRONTEND_ORIGIN", "https://avikeep.localhost", "FRONTEND_ORIGIN"},
		"a path in the address":       {"FRONTEND_ORIGIN", "https://cloud.example.org/files", "FRONTEND_ORIGIN"},
		"passkeys for another name":   {"WEBAUTHN_RP_ID", "localhost", "WEBAUTHN_RP_ID"},
		"a captcha without a secret":  {"CAPTCHA_DISABLED", "false", "CAPTCHA_SECRET"},
		"a captcha without site key":  {"CAPTCHA_SECRET", "turnstile-secret", "CAPTCHA_SITE_KEY"},
		"mail without a sender":       {"EMAIL_API_KEY", "re_test", "MAIL_FROM_ADDRESS"},
		"smtp without a sender":       {"SMTP_HOST", "mail.example.org", "MAIL_FROM_ADDRESS"},
		"an unknown storage":          {"STORAGE_PROVIDER", "ftp", "STORAGE_PROVIDER"},
		"object storage half set up":  {"STORAGE_PROVIDER", "s3", "S3_BUCKET"},
		"backups half set up":         {"BACKUP_PROVIDER", "s3", "BACKUP_S3_BUCKET"},
		"backups among the files":     {"BACKUP_PATH", "./data/storage/backups", "backups"},
		"files among the backups":     {"BACKUP_PATH", "./data", "backups"},
		"one folder for both":         {"BACKUP_PATH", "data/../data/storage/", "backups"},
		"migrations switched off":     {"DB_MIGRATE", "off", "DB_MIGRATE"},
		"a number that is not one":    {"MAX_UPLOAD_SIZE", "10GB", "MAX_UPLOAD_SIZE"},
		"a word that is not a yes":    {"COOKIE_SECURE", "yes please", "COOKIE_SECURE"},
		"two places for the key ring": {"SERVER_KEYS_FILE", "/run/secrets/keys", "SERVER_KEYS_FILE"},
	} {
		t.Run(name, func(t *testing.T) {
			env := production()
			env[c.key] = c.value
			refuses(t, env, c.names)
		})
	}
	env := production()
	env["SMTP_HOST"], env["SMTP_SECURITY"], env["SMTP_PASSWORD"], env["MAIL_FROM_ADDRESS"] = "mail.example.org", "none", "secret", "cloud@example.org"
	refuses(t, env, "SMTP_SECURITY")
}

// A server for this computer only is opened at http://localhost, and at
// nothing else. The rest of what protects a server stays as it is.
func TestOnThisComputerOnly(t *testing.T) {
	local := func(change ...string) map[string]string {
		env := production()
		env["AVIKEEP_HTTPS_MODE"], env["COOKIE_SECURE"] = "local", "false"
		env["APP_URL"], env["FRONTEND_ORIGIN"] = "http://localhost:8420", "http://localhost:8420"
		for i := 0; i < len(change); i += 2 {
			env[change[i]] = change[i+1]
		}
		return env
	}
	if c := accepts(t, local()); !c.Production() || !c.OnThisComputerOnly() || c.CookieSecure || c.WebAuthnRPID != "localhost" {
		t.Fatalf("production %v, this computer only %v, secure cookies %v, passkeys for %q", c.Production(), c.OnThisComputerOnly(), c.CookieSecure, c.WebAuthnRPID)
	}
	refuses(t, local("FRONTEND_ORIGIN", "http://cloud.example.org"), "FRONTEND_ORIGIN")
	refuses(t, local("FRONTEND_ORIGIN", "http://192.168.1.20:8420"), "FRONTEND_ORIGIN")
	refuses(t, local("FRONTEND_ORIGIN", "https://cloud.example.org"), "FRONTEND_ORIGIN")
	refuses(t, local("COOKIE_SECURE", "true"), "COOKIE_SECURE")
	refuses(t, local("WEBAUTHN_RP_ID", "cloud.example.org"), "WEBAUTHN_RP_ID")
	refuses(t, local("SERVER_KEYS", ""), "SERVER_KEYS")
	refuses(t, local("DB_PASSWORD", "avikeep_secret"), "DB_PASSWORD")
	// Without the mode, localhost and plain HTTP stay refused.
	refuses(t, local("AVIKEEP_HTTPS_MODE", ""), "FRONTEND_ORIGIN")
	refuses(t, local("AVIKEEP_HTTPS_MODE", "behind-proxy"), "COOKIE_SECURE")
}

// The files and their backups may share a bucket, but not a folder in it.
func TestPlacesForBackups(t *testing.T) {
	bucket := func(env map[string]string, s3, prefix string) {
		for key, v := range map[string]string{"ENDPOINT": "https://s3.example.org", "ACCESS_KEY_ID": "id", "SECRET_ACCESS_KEY": "secret", "BUCKET": "company", "PREFIX": prefix} {
			env[s3+key] = v
		}
	}
	env := production()
	env["STORAGE_PROVIDER"], env["BACKUP_PROVIDER"] = "r2", "s3"
	bucket(env, "S3_", "files")
	bucket(env, "BACKUP_S3_", "files-backup")
	if c := accepts(t, env); c.Storage.Provider != "s3" || c.Storage.Prefix != "files" || c.Backup.Bucket != "company" || c.Backup.Prefix != "files-backup" || c.Backup.SecretKey != "secret" {
		t.Fatalf("the two buckets: %+v, %+v", c.Storage, c.Backup)
	}
	for _, prefix := range []string{"files", "/files/", "files/backup", ""} {
		bucket(env, "BACKUP_S3_", prefix)
		refuses(t, env, "backups")
	}
	env["BACKUP_S3_BUCKET"] = "another"
	accepts(t, env)
	// Without any setting: a folder of its own.
	if c := accepts(t, nil); c.Backup.Provider != "local" || c.Backup.Path != "./data/backups" {
		t.Fatalf("the usual place: %+v", c.Backup)
	}
}

// Everything wrong is said at once, not one restart at a time.
func TestAllProblemsAreNamedTogether(t *testing.T) {
	use(t, map[string]string{"APP_ENV": "production"})
	_, err := Load()
	if err == nil {
		t.Fatal("an empty production setup was accepted")
	}
	for _, name := range []string{"SERVER_KEYS", "DB_PASSWORD", "COOKIE_SECURE", "FRONTEND_ORIGIN"} {
		if !strings.Contains(err.Error(), name) {
			t.Errorf("%s is not named: %v", name, err)
		}
	}
}

func TestDevelopmentStartsWithoutSettings(t *testing.T) {
	c := accepts(t, nil)
	if c.Production() || !c.GenerateServerKeys || filepath.Base(c.ServerKeysPath) != "server.keys" {
		t.Fatalf("development: production %v, generate %v, path %q", c.Production(), c.GenerateServerKeys, c.ServerKeysPath)
	}
	if c.WebAuthnRPID != "localhost" || len(c.WebAuthnRPOrigins) != 1 || c.WebAuthnRPOrigins[0] != c.FrontendOrigin {
		t.Fatalf("passkeys: %q %v", c.WebAuthnRPID, c.WebAuthnRPOrigins)
	}
	// Production never makes a key of its own: a lost volume would then look
	// like a new server, with every stored file unreadable.
	if accepts(t, production()).GenerateServerKeys {
		t.Fatal("production would generate a server key")
	}
}

func TestSecretsFromFiles(t *testing.T) {
	path := filepath.Join(t.TempDir(), "db")
	if err := os.WriteFile(path, []byte("p@ss/word:with?odd#characters&more\n"), 0o600); err != nil {
		t.Fatal(err)
	}
	env := production()
	delete(env, "DB_PASSWORD")
	env["DB_PASSWORD_FILE"] = path
	c := accepts(t, env)
	if c.DBPassword != "p@ss/word:with?odd#characters&more" {
		t.Fatal("the password was not read from its file")
	}
	// And it survives the trip into the connection string.
	parsed, err := pgxpool.ParseConfig(c.DBConnString())
	if err != nil {
		t.Fatal(err)
	}
	if parsed.ConnConfig.Password != c.DBPassword || parsed.ConnConfig.Host != "localhost" || parsed.ConnConfig.Database != "avikeep" {
		t.Fatalf("the connection string changed the password, host or database (%q, %q)", parsed.ConnConfig.Host, parsed.ConnConfig.Database)
	}

	env["DB_PASSWORD"] = strings.Repeat("x", 20)
	refuses(t, env, "DB_PASSWORD_FILE")
	delete(env, "DB_PASSWORD")
	env["DB_PASSWORD_FILE"] = path + ".missing"
	refuses(t, env, "DB_PASSWORD_FILE")
}

// No error or log line shows a secret.
func TestErrorsDoNotShowSecrets(t *testing.T) {
	secret := base64.StdEncoding.EncodeToString([]byte("do-not-show-me-anywhere-please!!"))
	use(t, map[string]string{"APP_ENV": "production", "DB_PASSWORD": "short-" + secret[:4], "SERVER_KEYS": "k1:" + secret,
		"SMTP_HOST": "mail.example.org", "SMTP_PASSWORD": secret, "SMTP_SECURITY": "none"})
	_, err := Load()
	if err == nil || strings.Contains(err.Error(), secret[:12]) || strings.Contains(err.Error(), "short-") {
		t.Fatalf("a secret is in the message, or nothing was refused: %v", err)
	}
}

func TestPasskeyNameFollowsTheAddress(t *testing.T) {
	c := accepts(t, production())
	if c.WebAuthnRPID != "cloud.example.org" || c.WebAuthnRPOrigins[0] != "https://cloud.example.org" {
		t.Fatalf("passkeys: %q %v", c.WebAuthnRPID, c.WebAuthnRPOrigins)
	}
	// A parent domain is allowed (one passkey for several servers).
	env := production()
	env["WEBAUTHN_RP_ID"] = "example.org"
	accepts(t, env)
}

func TestCaptchaNeedsBothKeys(t *testing.T) {
	for _, c := range []struct {
		secret, site string
		widget       bool
	}{{"", "", false}, {"secret", "", false}, {"", "site", false}, {"secret", " site ", true}} {
		cfg := accepts(t, map[string]string{"CAPTCHA_SECRET": c.secret, "CAPTCHA_SITE_KEY": c.site})
		if cfg.TurnstileWidget() != c.widget || (c.widget && cfg.CaptchaSiteKey != "site") {
			t.Fatalf("secret %q, site key %q: widget %v", c.secret, c.site, cfg.TurnstileWidget())
		}
	}
	env := production()
	env["CAPTCHA_SECRET"], env["CAPTCHA_SITE_KEY"] = "secret", "site"
	if !accepts(t, env).TurnstileWidget() {
		t.Fatal("both keys are set, the widget must show")
	}
}

// Developer tools export ANTHROPIC_BASE_URL in shells, and docker compose
// prefers the shell to .env: the key and every shared document would go there.
func TestAnthropicBaseURLIgnoresTheGenericVariable(t *testing.T) {
	c := accepts(t, map[string]string{"ANTHROPIC_BASE_URL": "http://leaked.example"})
	if c.AnthropicBaseURL != "" {
		t.Fatalf("ANTHROPIC_BASE_URL was used: %q", c.AnthropicBaseURL)
	}
	c = accepts(t, map[string]string{"AVIKEEP_ANTHROPIC_BASE_URL": "http://gateway.internal"})
	if c.AnthropicBaseURL != "http://gateway.internal" {
		t.Fatalf("AVIKEEP_ANTHROPIC_BASE_URL was not used: %q", c.AnthropicBaseURL)
	}
}

func TestDefaultsOfTheAIWorkspace(t *testing.T) {
	c := accepts(t, nil)
	if c.XWorkModel != "claude-haiku-5-5" || c.XWorkEffort != "medium" || c.XWorkMaxTokens != 32000 {
		t.Fatalf("xwork: %q %q %d", c.XWorkModel, c.XWorkEffort, c.XWorkMaxTokens)
	}
	if c.AnthropicModels != "" || c.GeminiModels != "gemini-3.5-flash-lite" || c.AIMaxConcurrentTurns != 2 || c.AIDailyTurns != 300 {
		t.Fatalf("picker: %q %q %d %d", c.AnthropicModels, c.GeminiModels, c.AIMaxConcurrentTurns, c.AIDailyTurns)
	}
}

func TestTrustedProxies(t *testing.T) {
	if got := accepts(t, map[string]string{"TRUSTED_PROXIES": "none"}).TrustedProxies; got == nil || len(got) != 0 {
		t.Fatalf("none: %v", got)
	}
	if got := accepts(t, map[string]string{"TRUSTED_PROXIES": " 10.0.0.1, ,192.0.2.0/24 "}).TrustedProxies; len(got) != 2 || got[1] != "192.0.2.0/24" {
		t.Fatalf("list: %v", got)
	}
}
