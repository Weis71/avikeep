package backup

import (
	"context"
	"errors"
	"io"
	"os"
	"path/filepath"
	"regexp"
	"slices"
	"strings"
	"testing"
	"testing/fstest"

	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"

	"avikeep/internal/blob"
	"avikeep/internal/company"
	"avikeep/internal/db"
	"avikeep/internal/dbtest"
	"avikeep/internal/keyring"
	"avikeep/internal/storage"
	"avikeep/migrations"
)

// newKeys returns the keys of another server.
func newKeys(t *testing.T) *keyring.Ring {
	t.Helper()
	ring, err := keyring.Parse(keyring.Generate(keyring.NewID()))
	if err != nil {
		t.Fatal(err)
	}
	return ring
}

// command connects the way the restore command does.
func (w *server) command(address string, ring *keyring.Ring) *db.DB {
	w.Helper()
	d, err := db.Connect(w.ctx, address+map[bool]string{true: "&", false: "?"}[strings.Contains(address, "?")]+"application_name=avikeep-command", ring)
	w.ok(err)
	w.Cleanup(d.Close)
	return d
}

// target is a new, empty server.
func (w *server) target() Target {
	w.Helper()
	address := dbtest.Empty(w)
	return Target{DB: w.command(address, newKeys(w.T)), Database: address, Objects: openPlace(w.T), Migrations: migrations.FS, Say: w.Logf}
}

// find returns the newest backup at the place.
func (w *server) find() (storage.Store, Backup) {
	w.Helper()
	place, err := w.open()
	w.ok(err)
	found, err := Find(w.ctx, place, w.keys()...)
	w.ok(err)
	id, err := w.d.ServerID(w.ctx)
	w.ok(err)
	found = slices.DeleteFunc(found, func(b Backup) bool { return b.Server != id })
	if len(found) == 0 || found[0].Manifest == nil {
		w.Fatalf("no backup was found: %+v", found)
	}
	return place, found[0]
}

func (w *server) restore(t Target) *Result {
	w.Helper()
	place, b := w.find()
	res, err := Restore(w.ctx, place, b, t)
	w.ok(err)
	return res
}

func read(t *testing.T, d *db.DB, s storage.Store, b blob.Info) string {
	t.Helper()
	r, err := blob.NewStore(s, d.Ring).Open(context.Background(), b)
	if err != nil {
		return "error: " + err.Error()
	}
	defer r.Close()
	text, err := io.ReadAll(r)
	if err != nil {
		return "error: " + err.Error()
	}
	return string(text)
}

var sealedValue = regexp.MustCompile(`"s1\.[^"]*"`)

// rows returns every row of every table as text. Values the server sealed are
// left out: they are sealed again for the other server.
func rows(t *testing.T, d *db.DB) map[string][]string {
	t.Helper()
	ctx := context.Background()
	names, err := d.Pool.Query(ctx, `SELECT relname FROM pg_class WHERE relnamespace = 'public'::regnamespace AND relkind = 'r' ORDER BY 1`)
	if err != nil {
		t.Fatal(err)
	}
	tables, err := pgx.CollectRows(names, pgx.RowTo[string])
	if err != nil {
		t.Fatal(err)
	}
	out := map[string][]string{}
	for _, table := range tables {
		list, err := d.Pool.Query(ctx, `SELECT to_jsonb(t)::text FROM `+pgx.Identifier{table}.Sanitize()+` t`)
		if err != nil {
			t.Fatal(err)
		}
		if out[table], err = pgx.CollectRows(list, pgx.RowTo[string]); err != nil {
			t.Fatal(err)
		}
		for i, row := range out[table] {
			out[table][i] = sealedValue.ReplaceAllString(row, `"sealed"`)
		}
		slices.Sort(out[table])
	}
	return out
}

func TestRestore(t *testing.T) {
	w := newServer(t)
	mara := dbtest.Person(t, w.d, w.owner, company.Member, "mara")
	w.upload("report.txt", "Wages of the year")
	film := noise(9 << 20)
	w.upload("film.bin", film)
	w.upload("empty.txt", "")
	old := w.upload("plan.txt", "the first plan")
	if _, err := dbtest.TryUpload(w.d, w.blobs, w.owner, db.NewUpload{Space: w.personal(w.owner), Name: "plan.txt", Mime: "text/plain", Conflict: db.NewVersion}, "the second plan"); err != nil {
		t.Fatal(err)
	}
	dbtest.Upload(t, w.d, w.blobs, mara, w.personal(mara), nil, "notes.txt", "Mara's notes")
	if _, err := w.d.TrashItems(w.ctx, w.owner, []uuid.UUID{old.ID}); err != nil {
		t.Fatal(err)
	}
	before := rows(t, w.d)
	made := w.run()
	// What happens after the backup is not in it.
	w.upload("later.txt", "too late")

	to := w.target()
	res := w.restore(to)
	if res.People != 2 || res.Files != 5 || res.Blobs != 6 || len(res.Missing) != 0 || !res.Audit.OK || res.Audit.Checked < 5 {
		t.Fatalf("restored: %+v", res)
	}

	// Every row is there again.
	after := rows(t, to.DB)
	if len(after) != len(before) {
		t.Errorf("%d tables, want %d", len(after), len(before))
	}
	changed := []string{}
	for table, want := range before {
		if !slices.Equal(after[table], want) {
			changed = append(changed, table)
		}
	}
	slices.Sort(changed)
	// Nobody is signed in, there is a new entry in the audit log, the server
	// has an id and keys of its own.
	if want := []string{"audit_head", "audit_log", "backup_keys", "server_keys", "sessions", "settings"}; !slices.Equal(changed, want) {
		t.Errorf("tables that differ: %v, want %v", changed, want)
	}
	if len(after["sessions"]) != 0 || len(before["sessions"]) != 2 {
		t.Errorf("%d sessions, before %d", len(after["sessions"]), len(before["sessions"]))
	}
	if n := len(before["audit_log"]); len(after["audit_log"]) < n+1 {
		t.Errorf("%d entries in the audit log, before %d", len(after["audit_log"]), n)
	}
	for _, row := range before["audit_log"] {
		if !slices.Contains(after["audit_log"], row) {
			t.Errorf("not in the audit log any more: %s", row)
		}
	}
	entries, err := to.DB.ListAudit(w.ctx, db.AuditFilter{Actions: []string{"server.restored"}}, 5)
	if err != nil || len(entries) != 1 || entries[0].TargetID != made.Snapshot {
		t.Errorf("the restore in the audit log: %+v, %v", entries, err)
	}
	used, err := to.DB.ServerKeysInUse(w.ctx)
	if err != nil || !slices.Equal(used, to.DB.Ring.IDs()) {
		t.Errorf("sealed with %v, %v", used, err)
	}

	// Every file can be read, with the keys of the new server alone.
	contents := map[string]int{}
	w.ok(to.DB.EachBlob(w.ctx, func(b blob.Info) error { contents[read(t, to.DB, to.Objects, b)]++; return nil }))
	for _, want := range []string{"Wages of the year", film, "", "the first plan", "the second plan", "Mara's notes"} {
		if contents[want] != 1 {
			t.Errorf("%.20q is there %d times", want, contents[want])
		}
	}
	if len(contents) != 6 {
		t.Errorf("%d different contents", len(contents))
	}

	// It is a server like any other now: it starts, and makes backups of its
	// own next to the old ones, which stay as they are.
	if name, err := to.DB.UnfinishedRestore(w.ctx); err != nil || name != "" {
		t.Errorf("unfinished: %q, %v", name, err)
	}
	w.ok(to.DB.AdoptServerKeys(w.ctx))
	again := &server{T: t, ctx: w.ctx, d: to.DB, files: to.Objects.(*storage.Disk), blobs: blob.NewStore(to.Objects, to.DB.Ring), place: w.place, now: w.now.AddDate(0, 0, 1)}
	again.s = again.service(to.Database)
	if again.home() == w.home() {
		t.Fatal("both servers keep their backups in one folder")
	}
	if again.keys()[0] != w.keys()[0] {
		t.Error("the backup key is another one, and nobody was told")
	}
	if row := again.run(); row.NewBlobs != 6 {
		t.Errorf("the first backup of the restored server: %+v", row)
	}
	w.now = w.now.AddDate(0, 0, 1)
	w.run()
	place, err := w.open()
	w.ok(err)
	if found, err := Find(w.ctx, place, w.keys()...); err != nil || len(found) != 3 {
		t.Errorf("backups of both servers: %+v, %v", found, err)
	}
	// And it can be restored in turn.
	third := w.target()
	if res := again.restore(third); res.Blobs != 6 || !res.Audit.OK {
		t.Errorf("restored a second time: %+v", res)
	}
}

func TestRestoreRefuses(t *testing.T) {
	w := newServer(t)
	w.upload("report.txt", "Wages of the year")
	w.run()
	place, b := w.find()
	refused := func(name string, to Target, b Backup, want error, text string) {
		t.Helper()
		_, err := Restore(w.ctx, place, b, to)
		if err == nil || want != nil && !errors.Is(err, want) || !strings.Contains(err.Error(), text) {
			t.Errorf("%s: %v", name, err)
		}
	}

	// A server with accounts.
	used := dbtest.New(t)
	address := used.Pool.Config().ConnString()
	dbtest.Owner(t, used)
	before := rows(t, used)
	to := w.target()
	to.DB, to.Database = w.command(address, used.Ring), address
	refused("while the server runs", to, b, db.ErrServerRunning, "")
	used.Pool.Close()
	refused("over other accounts", to, b, db.ErrServerInUse, "")
	if after := rows(t, to.DB); !slices.Equal(after["users"], before["users"]) || !slices.Equal(after["audit_log"], before["audit_log"]) {
		t.Error("the accounts that were there are not as before")
	}

	// Without the key.
	other, err := Find(w.ctx, place, NewKey())
	w.ok(err)
	refused("with another key", w.target(), other[0], ErrWrongKey, w.keys()[0].Mark())

	// A key of this server has the name of one in the backup.
	to = w.target()
	to.DB = w.command(to.Database, dbtest.Ring(t))
	refused("two keys with one name", to, b, keyring.ErrSameName, "give yours another name")

	// Made by a newer version.
	to = w.target()
	to.Migrations = fstest.MapFS{"001_other.sql": &fstest.MapFile{Data: []byte("SELECT 1")}}
	refused("a newer version", to, b, nil, "newer version")

	// No room for the files.
	to = w.target()
	to.Objects = small{to.Objects}
	refused("a small disk", to, b, storage.ErrFull, "")

	// A damaged dump: the database stays as it was.
	to = w.target()
	if _, err := db.Migrate(w.ctx, to.DB.Pool, migrations.FS, db.MigrateAuto); err != nil {
		t.Fatal(err)
	}
	empty := rows(t, to.DB)
	piece := filepath.Join(w.home(), "snapshots", b.Name, "database", "0")
	good, err := os.ReadFile(piece)
	w.ok(err)
	damageFile(t, piece)
	refused("a damaged dump", to, b, ErrChanged, "nothing was changed")
	w.ok(os.Remove(piece))
	refused("without the dump", to, b, ErrChanged, "nothing was changed")
	if after := rows(t, to.DB); len(after) != len(empty) || !slices.Equal(after["settings"], empty["settings"]) {
		t.Error("a restore that failed changed the database")
	}
	w.ok(os.WriteFile(piece, good, 0o600))
	// The dump is right, but the database cannot be reached.
	broken := to
	broken.Database = "postgres://nobody:wrong@127.0.0.1:1/nothing"
	refused("no database", broken, b, nil, "psql")
	if res, err := Restore(w.ctx, place, b, to); err != nil || res.Blobs != 1 {
		t.Errorf("afterwards: %+v, %v", res, err)
	}
}

type small struct{ storage.Store }

func (small) Space() (storage.Space, error) {
	return storage.Space{Total: 10 << 30, Free: 512 << 20}, nil
}

// A restore that was interrupted can be run again, and the server does not
// start in between.
func TestRestoreAgain(t *testing.T) {
	w := newServer(t)
	w.upload("report.txt", "Wages of the year")
	w.upload("film.bin", noise(9<<20))
	lost := w.upload("lost.txt", "the place loses this")
	w.run()
	w.ok(os.Remove(w.at(lost, 0)))

	to := w.target()
	place, b := w.find()
	disk := to.Objects
	n := 0
	to.Objects = odd{disk, func(name string, content []byte) ([]byte, error) {
		if n++; n > 1 {
			return nil, errors.New("input/output error")
		}
		return content, nil
	}}
	if _, err := Restore(w.ctx, place, b, to); err == nil || !strings.Contains(err.Error(), "input/output error") {
		t.Fatalf("with a broken disk: %v", err)
	}
	if name, err := to.DB.UnfinishedRestore(w.ctx); err != nil || name != b.Name {
		t.Fatalf("unfinished: %q, %v", name, err)
	}
	// What arrived is not copied again.
	to.Objects = odd{disk, func(name string, content []byte) ([]byte, error) { n++; return content, nil }}
	have, err := inventory(w.ctx, disk)
	w.ok(err)
	arrived := 0
	for _, h := range have {
		arrived += int(h.pieces)
	}
	n = 0
	res, err := Restore(w.ctx, place, b, to)
	w.ok(err)
	if res.Blobs != 2 || n < 3-arrived || n > 3 {
		t.Errorf("the second try: %+v, %d of %d pieces were there, %d copied", res, arrived, 3, n)
	}
	// What the backup does not have is named.
	if len(res.Missing) != 1 || res.Missing[0].Name != "lost.txt" || res.Missing[0].Where != "owner@example.com" {
		t.Errorf("missing: %+v", res.Missing)
	}
	var details string
	w.ok(to.DB.Pool.QueryRow(w.ctx, `SELECT details FROM audit_log WHERE action = 'server.restored'`).Scan(&details))
	if !strings.Contains(details, `"missing":1`) {
		t.Errorf("the audit log says %s", details)
	}
	if _, err := Restore(w.ctx, place, b, to); !errors.Is(err, db.ErrServerInUse) {
		t.Errorf("a third time: %v", err)
	}
}

func TestFindBackups(t *testing.T) {
	w := newServer(t)
	place := openPlace(t)
	if found, err := Find(w.ctx, place, NewKey()); err != nil || len(found) != 0 {
		t.Errorf("an empty place: %+v, %v", found, err)
	}
	w.upload("report.txt", "Wages of the year")
	w.run()
	s, b := w.find()
	if b.Manifest.People != 1 || b.Manifest.Files != 1 || b.Manifest.Blobs != 1 || b.Manifest.Postgres == "" || b.Manifest.Migration == "" || !b.Manifest.MadeAt.Equal(w.now) {
		t.Errorf("the manifest: %+v", b.Manifest)
	}
	// Moved into the folder of another server, or under another name, it is
	// none any more.
	id, err := w.d.ServerID(w.ctx)
	w.ok(err)
	other := strings.Replace(b.Name, "-", "-", 1)[:len(b.Name)-1] + map[bool]string{true: "1", false: "0"}[strings.HasSuffix(b.Name, "0")]
	w.ok(os.Rename(filepath.Join(w.place, id.String(), "snapshots", b.Name), filepath.Join(w.place, id.String(), "snapshots", other)))
	if found, err := Find(w.ctx, s, w.keys()...); err != nil || len(found) != 1 || !errors.Is(found[0].Problem, ErrChanged) {
		t.Errorf("under another name: %+v, %v", found, err)
	}
}
