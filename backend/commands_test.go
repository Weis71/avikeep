package main

import (
	"bytes"
	"math/rand/v2"
	"os"
	"path/filepath"
	"regexp"
	"slices"
	"strings"
	"testing"
	"time"

	"avikeep/internal/blob"
	"avikeep/internal/company"
	"avikeep/internal/db"
	"avikeep/internal/dbtest"
	"avikeep/internal/keyring"
	"avikeep/internal/secalert"
	"avikeep/internal/storage"
)

// answer is what a command left behind.
type answer struct {
	*machine
	code     int
	out, err string
}

func (m *machine) typed(input string, args ...string) *answer {
	m.Helper()
	m.here()
	listen(m.T)
	var out, err bytes.Buffer
	code := runCommand(m.Context(), args, console{strings.NewReader(input), &out, &err})
	return &answer{m, code, out.String(), err.String()}
}

func (m *machine) run(args ...string) *answer { m.Helper(); return m.typed("", args...) }

// is checks the exit code and that the answer says all of this, on either of
// the two outputs.
func (a *answer) is(code int, says ...string) *answer {
	a.Helper()
	if a.code != code {
		a.Fatalf("exit code %d, want %d\n%s%s", a.code, code, a.out, a.err)
	}
	for _, s := range says {
		if !strings.Contains(a.out+a.err, s) {
			a.Errorf("the answer does not say %q:\n%s%s", s, a.out, a.err)
		}
	}
	return a
}

// company is a machine whose server is set up. The server itself is stopped.
func newCompany(t *testing.T) (*machine, *base) {
	t.Helper()
	m := newMachine(t)
	r := m.start()
	r.setUp()
	r.stop()
	return m, m.look()
}

// look opens the data of a machine to see what is there.
func (m *machine) look() *base {
	m.Helper()
	b, _ := m.parts()
	return b
}

func (b *base) person(t *testing.T, address string) (*db.User, db.Actor) {
	t.Helper()
	u, err := b.db.GetUserByEmail(t.Context(), address)
	if err != nil {
		t.Fatal(err)
	}
	return u, db.Actor{ID: u.ID, Email: u.Email, Role: string(u.Role)}
}

func (b *base) upload(t *testing.T, name, content string) (*db.Item, blob.Info) {
	t.Helper()
	_, olive := b.person(t, "olive@example.com")
	home, err := b.db.PersonalSpace(t.Context(), olive.ID)
	if err != nil {
		t.Fatal(err)
	}
	it := dbtest.Upload(t, b.db, b.blobs, olive, home.ID, nil, name, content)
	var x blob.Info
	if err := b.db.Pool.QueryRow(t.Context(), `SELECT b.id, b.key_sealed, b.size_bytes FROM items i JOIN blobs b ON b.id = i.blob_id WHERE i.id = $1`, it.ID).
		Scan(&x.ID, &x.KeySealed, &x.Size); err != nil {
		t.Fatal(err)
	}
	return it, x
}

func (b *base) count(t *testing.T, sql string, args ...any) (n int) {
	t.Helper()
	if err := b.db.Pool.QueryRow(t.Context(), `SELECT count(*) FROM `+sql, args...).Scan(&n); err != nil {
		t.Fatal(err)
	}
	return n
}

// byOperator checks that the audit log has an action done with a command.
func (b *base) byOperator(t *testing.T, action string, n int) {
	t.Helper()
	if got := b.count(t, `audit_log WHERE action = $1 AND actor_role = 'operator' AND actor_id IS NULL`, action); got != n {
		t.Errorf("%s is in the audit log %d times, want %d", action, got, n)
	}
}

func noise(n int) string {
	b := make([]byte, n)
	r := rand.NewPCG(1, uint64(n))
	for i := range b {
		b[i] = byte(r.Uint64())
	}
	return string(b)
}

func TestHelp(t *testing.T) {
	m := newMachine(t)
	m.settings = map[string]string{"SERVER_KEYS": "this is no key", "DB_HOST": "nowhere"} // none of it is needed
	help := m.run("help").is(0, "check-storage [--repair] [--remove-unused]")
	for _, c := range commands {
		if !strings.Contains(help.out, "  "+c.name) || c.about == "" || c.run == nil {
			t.Errorf("%s is missing in the help", c.name)
		}
	}
	if a := m.run("--help").is(0); a.out != help.out || a.err != "" {
		t.Error("--help says something else")
	}
	if a := m.run("make-me-rich").is(2); a.err != help.out || a.out != "" {
		t.Errorf("a command nobody knows: %s", a.out)
	}
	m.run("version").is(0, "AVIkeep "+version+"\n")
	if !regexp.MustCompile(`^\d+\.\d+\.\d+(-[0-9a-z.]+)?$`).MatchString(version) {
		t.Errorf("the version is %q", version)
	}
	a := m.run("new-key").is(0, "SERVER_KEYS")
	if ring, err := keyring.Parse(strings.TrimSpace(a.out)); err != nil || len(ring.IDs()) != 1 || !regexp.MustCompile(`^k\d{8}-[0-9a-z]{4}$`).MatchString(ring.ActiveID()) {
		t.Errorf("a new key: %v", err)
	}
	if b := m.run("new-key"); b.out == a.out {
		t.Error("two new keys are the same")
	}
	for _, args := range [][]string{
		{"add-owner"}, {"add-owner", "olive@example.com"}, {"reset-2fa"}, {"reset-2fa", "a@example.com", "b@example.com"},
		{"backup", "now"}, {"backup", "--new"}, {"backups", "x"}, {"check-backup", "x", "y"}, {"backup-key", "--old"},
		{"restore", "x", "y"}, {"restore", "--force"}, {"check-storage", "--repair", "--all"}, {"new-key", "x"}, {"rotate-keys", "-f"},
	} {
		if a := m.run(args...).is(2, "usage: avikeep "+args[0]); a.out != "" {
			t.Errorf("%v: %s", args, a.out)
		}
	}
}

func TestAddOwner(t *testing.T) {
	m := newMachine(t)
	m.run("add-owner", "ben@example.com", "Ben").is(1, "SERVER_KEYS is not set") // a command makes no keys
	m.settings["SERVER_KEYS"] = keyring.Generate(keyring.NewID())
	m.run("add-owner", "ben@example.com", "Ben").is(1, "the database does not fit this version yet; start the server first")
	r := m.start()
	m.run("add-owner", "ben@example.com", "Ben").is(1, "this server has no account yet; make the first one on its setup page")
	r.setUp()
	b := m.look()

	for _, args := range [][]string{{"ben", "Ben"}, {"Ben <ben@example.com>", "Ben"}, {"olive@example.com", "Olive"}, {"OLIVE@example.com", "Olive"}, {"ben@example.com", " "}, {"ben@example.com", strings.Repeat("x", 101)}} {
		if a := m.run(append([]string{"add-owner"}, args...)...).is(1, "It did not work: "); a.out != "" {
			t.Errorf("%v: %s", args, a.out)
		}
	}
	if n := b.count(t, `users`); n != 1 {
		t.Fatalf("there are %d accounts", n)
	}
	a := m.run("add-owner", " Ben@Example.com", "Ben", "Baker").is(0, "Made an owner account for ben@example.com.")
	first := regexp.MustCompile(`shown only now: ([0-9A-Z]{5}(-[0-9A-Z]{5}){3})\n`).FindStringSubmatch(a.out)
	if first == nil {
		t.Fatalf("no password: %s", a.out)
	}
	u, _ := b.person(t, "ben@example.com")
	if u.FullName != "Ben Baker" || u.Role != company.Owner || !u.MustChangePassword || u.PasswordExpiresAt == nil ||
		time.Until(*u.PasswordExpiresAt).Round(time.Hour) != 7*24*time.Hour || !strings.Contains(a.out, "until "+u.PasswordExpiresAt.UTC().Format("2006-01-02 15:04")+" UTC") {
		t.Errorf("the account: %+v\n%s", u, a.out)
	}
	b.byOperator(t, "person.created", 1)
	v := r.visitor()
	v.signIn("ben@example.com", "0"+first[1][1:]+"x", 401)
	// Typed from a piece of paper.
	if me := v.signIn("ben@example.com", " "+strings.ToLower(strings.ReplaceAll(first[1], "-", " ")), 200); me["step"] != "password" {
		t.Errorf("signed in: %v", me["step"])
	}
}

func TestResetTwoFactor(t *testing.T) {
	m, b := newCompany(t)
	m.run("reset-2fa", "nobody@example.com").is(1, "no account has that address")
	m.run("reset-2fa", "olive@example.com").is(1, "neither two-factor nor a passkey")
	u, olive := b.person(t, "olive@example.com")
	_, err := b.db.Pool.Exec(t.Context(), `UPDATE users SET totp_enabled = true, totp_secret = $2 WHERE id = $1`, u.ID,
		b.db.Ring.Seal(keyring.Secrets, []byte("JBSWY3DPEHPK3PXP"), "totp", u.ID.String()))
	m.ok(err)
	dbtest.SignIn(t, b.db, u)
	a := m.run("reset-2fa", "Olive@example.com").is(0, "Two-factor is off for olive@example.com. Their passkeys were removed and every device was signed out.")
	if strings.Contains(a.err, "could not") {
		t.Error(a.err)
	}
	if u, _ := b.person(t, "olive@example.com"); u.TOTPEnabled {
		t.Error("two-factor is still on")
	}
	if n := b.count(t, `sessions WHERE user_id = $1`, olive.ID); n != 0 {
		t.Errorf("%d devices are still signed in", n)
	}
	if n := b.count(t, `notifications WHERE user_id = $1 AND kind = 'account.two_factor_reset' AND data->>'by' = 'server'`, olive.ID); n != 1 {
		t.Errorf("told %d times", n)
	}
	b.byOperator(t, "2fa.removed", 1)
	m.run("reset-2fa", "olive@example.com").is(1, "neither two-factor nor a passkey")
}

func TestRotateKeys(t *testing.T) {
	m, b := newCompany(t)
	b.upload(t, "report.txt", "Wages of the year")
	path := filepath.Join(m.dir, "keys", "server.keys")
	old, err := os.ReadFile(path)
	m.ok(err)
	oldID := b.db.Ring.ActiveID()
	made := strings.TrimSpace(m.run("new-key").is(0).out)
	m.ok(os.WriteFile(path, []byte(made+",\n"+string(old)), 0o600))
	m.run("rotate-keys").is(1, "the server has not been started with the key")
	m.start().stop()
	m.run("rotate-keys").is(0, "You can take "+oldID+" out of SERVER_KEYS")
	b.byOperator(t, "server.keys_rotated", 1)
	if n := b.count(t, `blobs WHERE key_sealed LIKE 's1.' || $1 || '.%'`, oldID); n != 0 {
		t.Errorf("%d files are still sealed with the old key", n)
	}

	m.ok(os.WriteFile(path, []byte(made), 0o600))
	r := m.start()
	r.visitor().signIn("olive@example.com", ownersPassword, 200)
	r.stop()
	m.run("check-storage").is(0, "Read 1 files (17 bytes): 0 are damaged or missing.")
	if a := m.run("rotate-keys").is(0); strings.Contains(a.out, "take") {
		t.Errorf("with one key: %s", a.out)
	}
	m.ok(os.WriteFile(path, old, 0o600))
	m.run("rotate-keys").is(1, "SERVER_KEYS does not fit this server's data")
}

func TestCheckStorage(t *testing.T) {
	needPrograms(t)
	m, b := newCompany(t)
	m.run("check-storage").is(0, "Read 0 files (0 bytes): 0 are damaged or missing.", "Nothing is stored that does not belong to anything.")
	_, report := b.upload(t, "report.txt", "Wages of the year")
	b.upload(t, "film.bin", noise(9<<20))
	m.run("backup").is(0)
	_, late := b.upload(t, "late.txt", "In no backup")

	at := func(x blob.Info) string {
		return filepath.Join(m.dir, "files", filepath.FromSlash(blob.ObjectName(x.ID, 0)))
	}
	m.ok(os.WriteFile(at(report), []byte("something else"), 0o600))
	m.ok(os.Remove(at(late)))
	stray := b.blobs.New(5)
	m.ok(b.blobs.PutChunk(t.Context(), stray, 0, strings.NewReader("stray")))
	m.ok(os.Chtimes(at(stray), time.Now(), time.Now().Add(-48*time.Hour)))

	a := m.run("check-storage").is(3, "Read 3 files", "2 are damaged or missing.", "1 stored files (", "--remove-unused removes them",
		"2 files are damaged; --repair looks for them in the backups:", "  file report.txt (olive@example.com)", "  file late.txt (olive@example.com)")
	if strings.Contains(a.out+a.err, "film.bin") {
		t.Errorf("a file that is all right: %s", a.err)
	}
	m.run("check-storage", "--repair", "--remove-unused").is(3, "1 of them were brought back from the backups.", "Removed 1 stored files",
		"1 files are lost: the backups do not have them either.\n  file late.txt (olive@example.com)")
	m.run("check-storage").is(3, "1 are damaged or missing.", "Nothing is stored that does not belong to anything.")
	if n := b.count(t, `security_alerts WHERE category = $1 AND severity = 'critical'`, secalert.StorageDamaged); n != 1 {
		t.Errorf("Administration has %d alerts", n)
	}
	if _, err := b.blobs.Open(t.Context(), report); err != nil {
		t.Errorf("the repaired file: %v", err)
	}
}

var backupName = regexp.MustCompile(`\b\d{8}T\d{6}Z-[0-9A-Z]{4}\b`)
var backupCode = regexp.MustCompile(`\bBACK(-[0-9A-Z]{4}){7}\b`)

// From one machine to another, with nothing but the folder with the backups and
// the key.
func TestBackupAndRestore(t *testing.T) {
	needPrograms(t)
	m, b := newCompany(t)
	b.upload(t, "report.txt", "Wages of the year")
	_, film := b.upload(t, "film.bin", noise(9<<20))
	_, olive := b.person(t, "olive@example.com")
	dbtest.Person(t, b.db, olive, company.Member, "Mia")

	m.run("backups").is(1, "this server has not made a backup yet")
	if n := b.count(t, `backup_keys`); n != 0 {
		t.Error("looking made a key")
	}
	first := backupName.FindString(m.run("backup").is(0, "2 files (9.0 MiB, of them new 9.0 MiB)").out)
	b.byOperator(t, "server.backup_started", 1)
	if n := b.count(t, `audit_log WHERE action = 'server.backup_made' AND details::jsonb->>'by' = 'command'`); n != 1 {
		t.Errorf("the backup is in the audit log %d times", n)
	}
	second := backupName.FindString(m.run("backup").is(0, "of them new 0 bytes").out)
	if first == "" || second == "" || first == second {
		t.Fatalf("the names: %q, %q", first, second)
	}
	if list := m.run("backups").is(0, "Example Ltd").out; !slices.Equal(backupName.FindAllString(list, -1), []string{second, first}) {
		t.Errorf("the list:\n%s", list)
	}
	m.run("check-backup").is(0, second+", made on", "The database and all 2 files (9.0 MiB) are complete and unchanged.")
	m.run("check-backup", strings.ToLower(first)).is(0, first+", made on")
	m.run("check-backup", "20200101T000000Z-AAAA").is(1, "there is no backup with the name")
	key := m.run("backup-key").is(0, "Keep it somewhere else than on this server")
	code := backupCode.FindString(key.out)
	b.byOperator(t, "server.backup_key_shown", 1)
	if n := b.count(t, `notifications WHERE user_id = $1 AND kind = 'server.backup_key_shown' AND data->>'by' = 'server'`, olive.ID); n != 1 {
		t.Errorf("the owner was told %d times", n)
	}
	b.upload(t, "after.txt", "Not in the backup")

	// Another machine: it has other server keys, and gets the backups.
	n := newMachine(t)
	n.settings["BACKUP_PATH"] = m.settings["BACKUP_PATH"]
	n.run("add-owner", "a@example.com", "A").is(1)
	n.typed("BACK-WRONG\n", "backups").is(1, "The backup key (BACK-…): ", "this is not a backup key: look for a typing mistake")
	n.run("backups").is(1, "this is not a backup key")
	if list := n.typed(code+"\n", "backups").is(0, "Example Ltd"); backupName.FindString(list.out) != second {
		t.Errorf("the list on the other machine:\n%s", list.out)
	}
	n.typed(strings.ToLower(strings.ReplaceAll(code, "-", " "))+"\n", "check-backup").is(0, "The database and all 2 files")
	other := m.run("backup-key", "--new").is(0, "Earlier keys, for the backups that were made with them:", code)
	if made := backupCode.FindString(other.out); made == code || made == "" {
		t.Errorf("the new key is %q", made)
	} else {
		n.typed(made+"\n", "restore").is(1, "this key opens none of the backups there; they need the key ")
	}
	r := n.start()
	n.typed(code+"\n", "restore").is(1, "the server is still running; stop it first")
	r.stop()

	secret := filepath.Join(t.TempDir(), "key")
	n.ok(os.WriteFile(secret, []byte(code+"\n"), 0o600))
	n.settings["BACKUP_KEY_FILE"] = secret
	n.run("restore").is(0, "Restoring "+second+": Example Ltd, 2 people, 2 files, as it was on ", "Restored 2 people and 2 files (9.0 MiB).", "Start the server now.")
	n.run("restore").is(1, "this server has accounts already")
	n.settings["BACKUP_KEY_FILE"] = ""
	os.Unsetenv("BACKUP_KEY_FILE")

	r = n.start()
	v := r.visitor()
	if me := v.signIn("olive@example.com", ownersPassword, 200); me["company"].(map[string]any)["name"] != "Example Ltd" {
		t.Errorf("signed in on the other machine: %v", me)
	}
	r.stop()
	n.run("check-storage").is(0, "Read 2 files (9.0 MiB): 0 are damaged or missing.")
	c := n.look()
	if n := c.count(t, `audit_log WHERE action = 'server.restored'`); n != 1 {
		t.Errorf("the restore is in the audit log %d times", n)
	}
	if n := c.count(t, `items WHERE name = 'after.txt'`); n != 0 {
		t.Error("the restored server has a file from after the backup")
	}

	// Two servers at one place: nobody has to guess which one is restored.
	n.run("backup").is(0)
	o := newMachine(t)
	o.settings["BACKUP_PATH"] = m.settings["BACKUP_PATH"]
	o.typed(code+"\n", "restore").is(1, "several servers have backups there; say which one you mean by its name")

	// A backup that has lost a file is restored without it, and that is said.
	place, err := storage.OpenDisk(m.settings["BACKUP_PATH"])
	o.ok(err)
	lost := []string{}
	o.ok(place.List(t.Context(), "", func(name string, _ int64) error {
		if strings.Contains(name, film.ID.String()) {
			lost = append(lost, name)
		}
		return nil
	}))
	if len(lost) != 4 { // two pieces for each of the two servers
		t.Fatalf("the film is at %v", lost)
	}
	for _, name := range lost {
		o.ok(place.Delete(t.Context(), name))
	}
	o.typed(code+"\n", "check-backup", first).is(3, "1 of 2 files in this backup are damaged.")
	o.typed(code+"\n", "restore", first).is(3, "Restored 2 people and 2 files", "1 files could not be restored", "  file film.bin (olive@example.com)")
	o.run("check-storage").is(3, "1 are damaged or missing.")
}
