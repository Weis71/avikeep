package main

import (
	"bufio"
	"context"
	"crypto/rand"
	"encoding/hex"
	"errors"
	"fmt"
	"io"
	"log"
	"os"
	"slices"
	"strings"
	"text/tabwriter"
	"time"

	"github.com/google/uuid"

	"avikeep/internal/api"
	"avikeep/internal/auth"
	"avikeep/internal/backup"
	"avikeep/internal/codes"
	"avikeep/internal/company"
	"avikeep/internal/config"
	"avikeep/internal/db"
	"avikeep/internal/keyring"
	"avikeep/internal/storage"
	"avikeep/migrations"
)

// The commands are for whoever runs the server. Using one takes access to the
// machine, which already means control of everything this server can read. None
// of them opens what is encrypted in browsers, because the server cannot.

// command is one of them.
type command struct {
	name  string
	args  string
	about string
	run   func(ctx context.Context, c console, args []string) error
}

var commands []command

func init() { // not a plain value: help lists them, and is one of them
	commands = []command{
		{"add-owner", "<address> <name>", "one more owner, for a server whose owners cannot sign in any more", addOwner},
		{"reset-2fa", "<address>", "two-factor off for somebody who lost their phone and their backup codes", resetTwoFactor},
		{"backup", "[--new-place]", "make a backup now", makeBackup},
		{"backups", "", "list the backups at the place for backups", listBackups},
		{"check-backup", "[<name>]", "read a whole backup, the newest if none is named", checkBackup},
		{"backup-key", "[--new]", "show the key that opens the backups, or make a new one", backupKey},
		{"restore", "[<name>]", "bring a backup to this server, which has to be new and stopped", restore},
		{"check-storage", "[--repair] [--remove-unused]", "read every stored file and look whether it is complete", checkStorage},
		{"new-key", "", "make an entry for SERVER_KEYS", newKey},
		{"rotate-keys", "", "seal everything again with the first key in SERVER_KEYS", rotateKeys},
		{"version", "", "say which version this is", func(_ context.Context, c console, _ []string) error {
			c.say("AVIkeep %s", version)
			return nil
		}},
		{"help", "", "show this list", func(_ context.Context, c console, _ []string) error {
			help(c.out)
			return nil
		}},
	}
}

func help(w io.Writer) {
	fmt.Fprint(w, "Without a command this program is the AVIkeep server. The commands are for\nwhoever runs it; in the folder with the compose file:\n\n  docker compose exec backend ./avikeep <command>\n\n")
	t := tabwriter.NewWriter(w, 0, 0, 3, ' ', 0)
	for _, c := range commands {
		fmt.Fprintf(t, "  %s\t%s\n", strings.TrimSpace(c.name+" "+c.args), c.about)
	}
	_ = t.Flush()
	fmt.Fprint(w, "\nThe exit code is 0 when all is well, 1 when it did not work, 2 when the\ncommand is not known, and 3 when it worked but found something wrong.\nSELF-HOSTING.md explains each of them.\n")
}

// console is where a command reads and writes.
type console struct {
	in       io.Reader
	out, err io.Writer
}

func (c console) say(format string, args ...any) { fmt.Fprintf(c.out, format+"\n", args...) }

// progress is not part of the answer.
func (c console) progress(format string, args ...any) { fmt.Fprintf(c.err, format+"\n", args...) }

// wrong is an answer that needs attention. The command did its work.
type wrong string

func (w wrong) Error() string { return string(w) }

var errUsage = errors.New("usage")

// runCommand runs one command and returns the exit code.
func runCommand(ctx context.Context, args []string, c console) int {
	i := slices.IndexFunc(commands, func(k command) bool {
		return k.name == args[0] || k.name == "help" && slices.Contains([]string{"-h", "--help"}, args[0])
	})
	if i < 0 {
		help(c.err)
		return 2
	}
	switch err := commands[i].run(ctx, c, args[1:]); {
	case err == nil:
		return 0
	case errors.Is(err, errUsage):
		c.progress("usage: avikeep %s %s", commands[i].name, commands[i].args)
		return 2
	case errors.As(err, new(wrong)):
		c.progress("%v", err)
		return 3
	default:
		c.progress("It did not work: %v", err)
		return 1
	}
}

// options splits what follows a command into words and flags. A flag nobody
// knows is a mistake, never something to pass over.
func options(args []string, most int, known ...string) (words []string, on map[string]bool, err error) {
	on = map[string]bool{}
	for _, a := range args {
		switch {
		case !strings.HasPrefix(a, "-"):
			words = append(words, a)
		case slices.Contains(known, a):
			on[a] = true
		default:
			return nil, nil, errUsage
		}
	}
	if len(words) > most {
		return nil, nil, errUsage
	}
	return words, on, nil
}

// ── Opening ─────────────────────────────────────────────────────────────────

// commandName is how the connections of the commands are called in the
// database: a restore wants to see that the server itself is stopped.
const commandName = db.AppName + "-command"

// openServer opens a server that is set up, for a command.
func openServer(ctx context.Context) (*base, error) {
	cfg, err := config.Load()
	if err != nil {
		return nil, err
	}
	b, err := open(ctx, cfg, commandName, false)
	if err != nil {
		return nil, err
	}
	if err := b.usable(ctx); err != nil {
		b.db.Close()
		return nil, err
	}
	return b, nil
}

func (b *base) usable(ctx context.Context) error {
	if _, err := db.Migrate(ctx, b.db.Pool, migrations.FS, db.MigrateCheck); errors.Is(err, db.ErrPendingMigrations) {
		return errors.New("the database does not fit this version yet; start the server first, it takes care of that")
	} else if err != nil {
		return err
	}
	if name, err := b.db.UnfinishedRestore(ctx); err != nil {
		return err
	} else if name != "" {
		return fmt.Errorf("the backup %s has not been restored completely; finish that first: avikeep restore", name)
	}
	if err := b.db.CheckServerKeys(ctx); err != nil {
		return err
	}
	if used, err := b.db.HasAnyUser(ctx); err != nil {
		return err
	} else if !used {
		return errors.New("this server has no account yet; make the first one on its setup page, with the code from the server's log")
	}
	return nil
}

// record keeps an alert for the next look at Administration. The person at the
// command reads the same in its answer.
func (b *base) record(ctx context.Context, ev db.AlertEvent) {
	if _, err := b.db.RaiseAlert(ctx, ev); err != nil {
		log.Printf("[alerts] could not be stored for Administration: %v", err)
	}
}

// ── People ──────────────────────────────────────────────────────────────────

// addOwner makes an account when nobody is left who could. What belongs to the
// others stays closed to it.
func addOwner(ctx context.Context, c console, args []string) error {
	if len(args) < 2 {
		return errUsage
	}
	address := db.NormalizeEmail(args[0])
	name, err := company.CleanName(strings.Join(args[1:], " "), 100)
	switch {
	case !db.ValidEmail(address):
		return fmt.Errorf("%q is not an email address", args[0])
	case err != nil:
		return fmt.Errorf("the name %w", err)
	}
	b, err := openServer(ctx)
	if err != nil {
		return err
	}
	defer b.db.Close()

	// What an administrator's browser does otherwise: the password is derived
	// here, and only what comes out of it is stored.
	first := codes.New(4, 5)
	salt := make([]byte, 32)
	_, _ = rand.Read(salt) // stops the program if there is no randomness
	p := db.Password{Salt: hex.EncodeToString(salt), Iterations: auth.Rounds}
	key, err := auth.SignInKey(first, p.Salt, p.Iterations)
	if err != nil {
		return err
	}
	if p.Hash, err = auth.HashKey(ctx, key); err != nil {
		return err
	}
	u, err := b.db.CreatePerson(ctx, db.Operator, db.NewPerson{Email: address, FullName: name, Role: company.Owner, Password: p, PasswordTTL: api.FirstPasswordFor})
	if err != nil {
		return err
	}
	c.say("Made an owner account for %s.", u.Email)
	c.say("First password, shown only now: %s", first)
	c.say("It works until %s UTC. Whoever signs in with it chooses their own and sets up two-factor.", u.PasswordExpiresAt.UTC().Format("2006-01-02 15:04"))
	return nil
}

func resetTwoFactor(ctx context.Context, c console, args []string) error {
	if len(args) != 1 {
		return errUsage
	}
	b, err := openServer(ctx)
	if err != nil {
		return err
	}
	defer b.db.Close()
	in, err := b.db.GetSignIn(ctx, args[0])
	if errors.Is(err, db.ErrNotFound) {
		return errors.New("no account has that address")
	}
	if err != nil {
		return err
	}
	if !in.TOTPEnabled && !in.HasPasskey {
		return errors.New("that account has neither two-factor nor a passkey")
	}
	if err := b.db.RemoveSecondFactor(ctx, db.Operator, in.ID); err != nil {
		return err
	}
	if err := b.db.CreateNotification(ctx, in.ID, "account.two_factor_reset", map[string]any{"by": "server"}); err != nil {
		c.progress("It worked, but the note for the account could not be stored: %v", err)
	}
	c.say("Two-factor is off for %s. Their passkeys were removed and every device was signed out.", in.Email)
	c.say("They can now sign in with their password and set two-factor up again.")
	return nil
}

// ── Backups ─────────────────────────────────────────────────────────────────

func makeBackup(ctx context.Context, c console, args []string) error {
	_, on, err := options(args, 0, "--new-place")
	if err != nil {
		return err
	}
	b, err := openServer(ctx)
	if err != nil {
		return err
	}
	defer b.db.Close()
	s := b.backups(b.record)
	defer s.Close()
	if err := s.Run(ctx, db.Operator, backup.ByCommand, on["--new-place"]); err != nil {
		return err
	}
	made, err := b.db.ListServerBackups(ctx, 1)
	if err != nil || len(made) == 0 {
		return errors.Join(errors.New("the backup was made, but its entry cannot be read"), err)
	}
	m := made[0]
	c.say("Made the backup %s: the database (%s) and %d files (%s, of them new %s).", m.Snapshot, size(m.DatabaseBytes), m.Blobs, size(m.BlobBytes), size(m.NewBytes))
	if m.Damaged > 0 {
		return wrong(fmt.Sprintf("%d files are missing in it, because the server cannot read them itself. Run: avikeep check-storage --repair", m.Damaged))
	}
	return nil
}

// atPlace opens the place for backups and lists what is there. The key is the
// server's own; a server without one, a new one, asks for it.
func (b *base) atPlace(ctx context.Context, c console) (storage.Store, []backup.Backup, error) {
	place, err := b.place()
	if err != nil {
		return nil, nil, fmt.Errorf("the place for backups: %w", err)
	}
	keys, err := b.keys(ctx, c)
	if err != nil {
		return nil, nil, err
	}
	all, err := backup.Find(ctx, place, keys...)
	if err != nil {
		return nil, nil, fmt.Errorf("the place for backups: %w", err)
	}
	if len(all) == 0 {
		return nil, nil, fmt.Errorf("there is no backup at %s", placeName(b.cfg.Backup))
	}
	return place, all, nil
}

func placeName(s config.Storage) string {
	if s.Provider == "local" {
		return s.Path
	}
	return strings.TrimSuffix("the bucket "+s.Bucket+"/"+s.Prefix, "/")
}

func (b *base) keys(ctx context.Context, c console) ([]backup.Key, error) {
	typed, err := givenKey()
	if err != nil {
		return nil, err
	}
	if typed == "" && b.usable(ctx) == nil {
		rows, err := b.db.BackupKeys(ctx) // looking must not make the first one
		if err != nil {
			return nil, err
		}
		if len(rows) == 0 {
			return nil, errors.New("this server has not made a backup yet; to look at those of another one, put their key into BACKUP_KEY")
		}
		keys := make([]backup.Key, len(rows))
		for i, r := range rows {
			if keys[i], err = backup.ParseKey(r.Code); err != nil {
				return nil, fmt.Errorf("the stored backup key %s: %w", r.Mark, err)
			}
		}
		return keys, nil
	}
	if typed == "" {
		fmt.Fprint(c.err, "The backup key (BACK-…): ")
		if typed, err = bufio.NewReader(io.LimitReader(c.in, 1000)).ReadString('\n'); err != nil && !errors.Is(err, io.EOF) {
			return nil, err
		}
	}
	k, err := backup.ParseKey(typed)
	return []backup.Key{k}, err
}

// givenKey reads BACKUP_KEY, or the file that BACKUP_KEY_FILE names. Both are
// for scripts; people are asked.
func givenKey() (string, error) {
	if k := strings.TrimSpace(os.Getenv("BACKUP_KEY")); k != "" {
		return k, nil
	}
	path := os.Getenv("BACKUP_KEY_FILE")
	if path == "" {
		return "", nil
	}
	raw, err := os.ReadFile(path)
	return strings.TrimSpace(string(raw)), err
}

func listBackups(ctx context.Context, c console, args []string) error {
	if _, _, err := options(args, 0); err != nil {
		return err
	}
	b, err := openAny(ctx)
	if err != nil {
		return err
	}
	defer b.db.Close()
	_, all, err := b.atPlace(ctx, c)
	if err != nil {
		return err
	}
	c.table(all)
	return nil
}

// openAny opens a server in whatever state it is: a new one can look at the
// backups too.
func openAny(ctx context.Context) (*base, error) {
	cfg, err := config.Load()
	if err != nil {
		return nil, err
	}
	return open(ctx, cfg, commandName, cfg.GenerateServerKeys)
}

func (c console) table(all []backup.Backup) {
	t := tabwriter.NewWriter(c.out, 0, 0, 3, ' ', 0)
	fmt.Fprintln(t, "NAME\tMADE (UTC)\tCOMPANY\tPEOPLE\tFILES\tSIZE\tSERVER")
	for _, x := range all {
		if m := x.Manifest; m != nil {
			files := fmt.Sprint(m.Files)
			if m.Damaged > 0 {
				files += fmt.Sprintf(" (%d missing)", m.Damaged)
			}
			fmt.Fprintf(t, "%s\t%s\t%s\t%d\t%s\t%s\t%s\n", x.Name, m.MadeAt.UTC().Format("2006-01-02 15:04"), m.Company, m.People, files, size(m.Bytes+m.Database.Bytes), x.Server)
		} else if errors.Is(x.Problem, backup.ErrWrongKey) {
			fmt.Fprintf(t, "%s\tneeds the backup key %s\t\t\t\t\t%s\n", x.Name, x.Mark, x.Server)
		} else {
			fmt.Fprintf(t, "%s\tcannot be read: %v\t\t\t\t\t%s\n", x.Name, x.Problem, x.Server)
		}
	}
	_ = t.Flush()
}

// choose returns the backup with a name, or the newest one of the server. Where
// several servers keep their backups, somebody has to say which one is meant.
func choose(all []backup.Backup, name string, server uuid.UUID) (backup.Backup, error) {
	if name != "" {
		i := slices.IndexFunc(all, func(x backup.Backup) bool { return strings.EqualFold(x.Name, name) })
		if i < 0 {
			return backup.Backup{}, fmt.Errorf("there is no backup with the name %s; avikeep backups lists them", name)
		}
		return all[i], all[i].Problem
	}
	var opened []backup.Backup
	marks := []string{}
	for _, x := range all {
		switch {
		case server != uuid.Nil && x.Server != server:
		case x.Manifest != nil:
			opened = append(opened, x)
		case x.Mark != "" && !slices.Contains(marks, x.Mark):
			marks = append(marks, x.Mark)
		}
	}
	if len(opened) == 0 {
		return backup.Backup{}, fmt.Errorf("this key opens none of the backups there; they need the key %s", strings.Join(marks, " or "))
	}
	if slices.ContainsFunc(opened, func(x backup.Backup) bool { return x.Server != opened[0].Server }) {
		return backup.Backup{}, errors.New("several servers have backups there; say which one you mean by its name (avikeep backups lists them)")
	}
	return opened[0], nil
}

func checkBackup(ctx context.Context, c console, args []string) error {
	words, _, err := options(args, 1)
	if err != nil {
		return err
	}
	b, err := openAny(ctx)
	if err != nil {
		return err
	}
	defer b.db.Close()
	place, all, err := b.atPlace(ctx, c)
	if err != nil {
		return err
	}
	own := uuid.Nil
	if b.usable(ctx) == nil {
		if own, err = b.db.ServerID(ctx); err != nil {
			return err
		}
	}
	x, err := choose(all, strings.Join(words, ""), own)
	if err != nil {
		return err
	}
	c.say("%s, made on %s UTC", x.Name, x.Manifest.MadeAt.UTC().Format("2006-01-02 15:04"))
	v, err := backup.Verify(ctx, place, x, c.progress)
	if err != nil {
		return err
	}
	if len(v.Damaged) > 0 {
		names := []string{}
		if uses, err := b.db.BlobUses(ctx, v.Damaged); own != uuid.Nil && err == nil {
			for _, u := range uses {
				names = append(names, "\n  "+backup.NameOf(u))
			}
		}
		return wrong(fmt.Sprintf("%d of %d files in this backup are damaged. If this server still has them, the next backup copies them again.%s", len(v.Damaged), v.Blobs, strings.Join(names, "")))
	}
	c.say("The database and all %d files (%s) are complete and unchanged.", v.Blobs, size(v.Bytes))
	if x.Manifest.Damaged > 0 {
		return wrong(fmt.Sprintf("%d files are not in it, because the server could not read them when it was made.", x.Manifest.Damaged))
	}
	return nil
}

// backupKey shows the key. Everybody who may use this command can read
// everything the backups contain anyway; the owners are told all the same.
func backupKey(ctx context.Context, c console, args []string) error {
	_, on, err := options(args, 0, "--new")
	if err != nil {
		return err
	}
	b, err := openServer(ctx)
	if err != nil {
		return err
	}
	defer b.db.Close()
	s := b.backups(b.record)
	kind := "server.backup_key_shown"
	if on["--new"] {
		kind = "server.backup_key_made"
		if _, err := s.ChangeKey(ctx, db.Operator); err != nil {
			return err
		}
	}
	keys, rows, err := s.Keys(ctx)
	if err != nil {
		return err
	}
	if err := b.db.Record(ctx, db.Operator, db.Event{Action: "server.backup_key_shown", TargetType: "backup_key", TargetID: keys[0].Mark()}); err != nil {
		return err
	}
	b.tellOwners(ctx, c, kind)
	c.say("The backup key: %s", keys[0].Code())
	c.say("Keep it somewhere else than on this server. On the day you need it, the server is gone,")
	c.say("and without this key nobody can open the backups.")
	if len(keys) > 1 {
		c.say("")
		c.say("Earlier keys, for the backups that were made with them:")
		for i, k := range keys[1:] {
			c.say("  %s   until %s", k.Code(), rows[i+1].Retired.UTC().Format("2006-01-02"))
		}
	}
	return nil
}

func (b *base) tellOwners(ctx context.Context, c console, kind string) {
	staff, err := b.db.Administrators(ctx)
	for _, u := range staff {
		if u.Role == company.Owner {
			err = errors.Join(err, b.db.CreateNotification(ctx, u.ID, kind, map[string]any{"by": "server"}))
		}
	}
	if err != nil {
		c.progress("The owners could not be told: %v", err)
	}
}

func restore(ctx context.Context, c console, args []string) error {
	words, _, err := options(args, 1)
	if err != nil {
		return err
	}
	b, err := openAny(ctx)
	if err != nil {
		return err
	}
	defer b.db.Close()
	if err := b.db.MayRestore(ctx); err != nil {
		return err
	}
	place, all, err := b.atPlace(ctx, c)
	if err != nil {
		return err
	}
	name := strings.Join(words, "")
	if name == "" { // one that was interrupted goes on
		if name, err = b.db.UnfinishedRestore(ctx); err != nil {
			return err
		}
	}
	x, err := choose(all, name, uuid.Nil)
	if err != nil {
		return err
	}
	m := x.Manifest
	c.say("Restoring %s: %s, %d people, %d files, as it was on %s UTC.", x.Name, m.Company, m.People, m.Files, m.MadeAt.UTC().Format("2006-01-02 15:04"))
	r, err := backup.Restore(ctx, place, x, backup.Target{DB: b.db, Database: b.cfg.DBConnString(), Objects: b.objects, Migrations: migrations.FS, Say: c.progress})
	if err != nil {
		return err
	}
	c.say("Restored %d people and %d files (%s).", r.People, r.Files, size(r.Bytes))
	c.say("Start the server now. Everybody signs in with the password they had on that day.")
	c.say("Vaults will tell their owners that the contents are older than what they saw last. That is true, and expected.")
	problems := []string{}
	if len(r.Missing) > 0 {
		problems = append(problems, fmt.Sprintf("%d files could not be restored, because the backup does not have them in good order:", len(r.Missing)))
		for _, u := range r.Missing {
			problems = append(problems, "  "+backup.NameOf(u))
		}
	}
	if !r.Audit.OK {
		problems = append(problems, fmt.Sprintf("The restored audit log is not intact: %s (entry %d).", r.Audit.Reason, r.Audit.At))
	}
	if len(problems) > 0 {
		return wrong(strings.Join(problems, "\n"))
	}
	return nil
}

// ── Files ───────────────────────────────────────────────────────────────────

func checkStorage(ctx context.Context, c console, args []string) error {
	_, on, err := options(args, 0, "--repair", "--remove-unused")
	if err != nil {
		return err
	}
	b, err := openServer(ctx)
	if err != nil {
		return err
	}
	defer b.db.Close()
	s := b.backups(b.record)
	defer s.Close()

	last := time.Now()
	r, err := s.CheckContent(ctx, func(uuid.UUID) bool { return true }, on["--repair"], func(done, all int) {
		if time.Since(last) > 10*time.Second {
			last = time.Now()
			c.progress("  %d of %d files", done, all)
		}
	})
	if r == nil {
		return err
	}
	c.say("Read %d files (%s): %d are damaged or missing.", r.Blobs, size(r.Bytes), len(r.Damaged))
	if n := len(r.Damaged) - len(r.Lost); n > 0 {
		c.say("%d of them were brought back from the backups.", n)
	}
	if err != nil {
		return fmt.Errorf("the repair stopped: %w", err)
	}

	u, err := s.FindUnused(ctx, on["--remove-unused"])
	switch {
	case err != nil:
		return err
	case u.Blobs == 0:
		c.say("Nothing is stored that does not belong to anything.")
	case on["--remove-unused"]:
		c.say("Removed %d stored files (%s) that belonged to nothing.", u.Blobs, size(u.Bytes))
	default:
		c.say("%d stored files (%s) belong to nothing; --remove-unused removes them.", u.Blobs, size(u.Bytes))
	}

	if len(r.Lost) == 0 {
		return nil
	}
	uses, err := b.db.BlobUses(ctx, r.Lost)
	if err != nil {
		return err
	}
	text := fmt.Sprintf("%d files are lost: the backups do not have them either.", len(r.Lost))
	if !on["--repair"] {
		text = fmt.Sprintf("%d files are damaged; --repair looks for them in the backups:", len(r.Lost))
	}
	for _, u := range uses {
		text += "\n  " + backup.NameOf(u)
	}
	return wrong(text)
}

// ── The server's keys ───────────────────────────────────────────────────────

func newKey(_ context.Context, c console, args []string) error {
	if _, _, err := options(args, 0); err != nil {
		return err
	}
	c.say("%s", keyring.Generate(keyring.NewID()))
	c.progress("Put it in front of the others in SERVER_KEYS, with a comma after it, and restart the server. Then run: avikeep rotate-keys")
	return nil
}

func rotateKeys(ctx context.Context, c console, args []string) error {
	if _, _, err := options(args, 0); err != nil {
		return err
	}
	b, err := openServer(ctx)
	if err != nil {
		return err
	}
	defer b.db.Close()
	active := b.db.Ring.ActiveID()
	if err := b.db.RotateServerKeys(ctx, func(table string, done int) { c.progress("  %s: %d", table, done) }); err != nil {
		return err
	}
	used, err := b.db.ServerKeysInUse(ctx)
	if err != nil {
		return err
	}
	if others := slices.DeleteFunc(used, func(id string) bool { return id == active }); len(others) > 0 {
		return fmt.Errorf("something is still sealed with %s; run it again", strings.Join(others, ", "))
	}
	if err := b.db.Record(ctx, db.Operator, db.Event{Action: "server.keys_rotated", TargetType: "server_key", TargetID: active}); err != nil {
		return err
	}
	c.say("Everything is sealed with the key %q now.", active)
	if others := slices.DeleteFunc(b.db.Ring.IDs(), func(id string) bool { return id == active }); len(others) > 0 {
		c.say("You can take %s out of SERVER_KEYS and restart the server.", strings.Join(others, ", "))
	}
	return nil
}

// size is a number of bytes for people.
func size(n int64) string {
	units := []string{"bytes", "KiB", "MiB", "GiB", "TiB"}
	f, i := float64(n), 0
	for f >= 1024 && i < len(units)-1 {
		f, i = f/1024, i+1
	}
	if i == 0 {
		return fmt.Sprintf("%d %s", n, units[0])
	}
	return fmt.Sprintf("%.1f %s", f, units[i])
}
