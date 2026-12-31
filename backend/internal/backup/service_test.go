package backup

import (
	"bytes"
	"context"
	"errors"
	"fmt"
	"io"
	"math/rand/v2"
	"os"
	"os/exec"
	"path/filepath"
	"slices"
	"strings"
	"sync"
	"testing"
	"time"

	"github.com/google/uuid"

	"avikeep/internal/blob"
	"avikeep/internal/db"
	"avikeep/internal/dbtest"
	"avikeep/internal/secalert"
	"avikeep/internal/storage"
)

// server is a small company whose server makes backups.
type server struct {
	*testing.T
	ctx   context.Context
	d     *db.DB
	files *storage.Disk // where it keeps files
	blobs *blob.Store
	place string                            // the folder for backups
	fault func(storage.Store) storage.Store // what is wrong with it
	s     *Service
	now   time.Time
	owner db.Actor

	mu     sync.Mutex
	alerts []db.AlertEvent
}

func needPrograms(t *testing.T) {
	t.Helper()
	for _, program := range []string{"pg_dump", "pg_restore", "psql"} {
		if _, err := exec.LookPath(program); err != nil {
			if os.Getenv("CI") != "" {
				t.Fatal(err)
			}
			t.Skip(err)
		}
	}
}

func newServer(t *testing.T) *server {
	t.Helper()
	needPrograms(t)
	t.Parallel()
	// Its clock starts at noon: what stays depends on the day, and some tests go on for hours.
	w := &server{T: t, ctx: context.Background(), d: dbtest.New(t), files: openPlace(t), place: t.TempDir(), now: lastTurn(time.Now().UTC(), 12)}
	w.blobs = blob.NewStore(w.files, w.d.Ring)
	w.owner = dbtest.Owner(t, w.d)
	w.s = w.service(w.d.Pool.Config().ConnString())
	return w
}

func (w *server) service(address string) *Service {
	s := New(Options{DB: w.d, Blobs: w.blobs, Place: w.open, Database: address, Version: "1.2.3", Raise: func(ctx context.Context, ev db.AlertEvent) {
		w.mu.Lock()
		w.alerts = append(w.alerts, ev)
		w.mu.Unlock()
		_, err := w.d.RaiseAlert(ctx, ev)
		if err != nil {
			w.Error(err)
		}
	}})
	s.now = func() time.Time { return w.now }
	w.Cleanup(s.Close)
	return s
}

func (w *server) open() (storage.Store, error) {
	d, err := storage.OpenDisk(w.place)
	if err != nil || w.fault == nil {
		return d, err
	}
	return w.fault(d), nil
}

func (w *server) ok(err error) {
	w.Helper()
	if err != nil {
		w.Fatal(err)
	}
}

func (w *server) personal(who db.Actor) uuid.UUID {
	w.Helper()
	s, err := w.d.PersonalSpace(w.ctx, who.ID)
	w.ok(err)
	return s.ID
}

func (w *server) upload(name, content string) *db.Item {
	w.Helper()
	return dbtest.Upload(w, w.d, w.blobs, w.owner, w.personal(w.owner), nil, name, content)
}

func (w *server) purge(it *db.Item) {
	w.Helper()
	entries, err := w.d.TrashItems(w.ctx, w.owner, []uuid.UUID{it.ID})
	w.ok(err)
	w.ok(w.d.PurgeTrash(w.ctx, w.owner, entries))
	// The hour that deleted content waits is over.
	w.exec(`UPDATE blob_deletions SET not_before = now()`)
	_, failed, err := w.d.RemoveDeletedBlobs(w.ctx, 100, func(b db.BlobDeletion) error { return w.blobs.Delete(w.ctx, b.ID, b.Chunks) })
	w.ok(err)
	if failed > 0 {
		w.Fatal("deleted content could not be removed")
	}
}

func (w *server) exec(sql string, args ...any) {
	w.Helper()
	if _, err := w.d.Pool.Exec(w.ctx, sql, args...); err != nil {
		w.Fatalf("%s: %v", sql, err)
	}
}

// run makes a backup that has to succeed and returns its row.
func (w *server) run() db.ServerBackup {
	w.Helper()
	w.ok(w.s.Run(w.ctx, db.Actor{}, ByCommand, false))
	return w.last("")
}

// fails makes a backup that has to fail for a reason.
func (w *server) fails(reason string) db.ServerBackup {
	w.Helper()
	err := w.s.Run(w.ctx, db.Actor{}, ByCommand, false)
	if err == nil {
		w.Fatalf("the backup was made, want %s", reason)
	}
	row := w.last(reason)
	// Nothing is left that looks like a backup.
	if all := w.backups(); slices.Contains(all, row.Snapshot) || w.exists("snapshots/"+row.Snapshot) {
		w.Fatalf("the failed backup %s is still there", row.Snapshot)
	}
	return row
}

func (w *server) last(reason string) db.ServerBackup {
	w.Helper()
	rows, err := w.d.ListServerBackups(w.ctx, 1)
	w.ok(err)
	state := "done"
	if reason != "" {
		state = "failed"
	}
	if len(rows) != 1 || rows[0].State != state || rows[0].Reason != reason || rows[0].FinishedAt == nil {
		w.Fatalf("the run ended as %+v, want %s %q", rows, state, reason)
	}
	return rows[0]
}

func (w *server) home() string {
	w.Helper()
	id, err := w.d.ServerID(w.ctx)
	w.ok(err)
	return filepath.Join(w.place, id.String())
}

func (w *server) exists(name string) bool {
	_, err := os.Stat(filepath.Join(w.home(), filepath.FromSlash(name)))
	return err == nil
}

// backups are the names of the complete ones at the place, the newest first.
func (w *server) backups() []string {
	w.Helper()
	d, err := storage.OpenDisk(w.home())
	w.ok(err)
	defer d.Close()
	complete, _, err := snapshots(w.ctx, d)
	w.ok(err)
	return complete
}

func (w *server) keys() []Key {
	w.Helper()
	keys, _, err := w.s.Keys(w.ctx)
	w.ok(err)
	return keys
}

// at is a file of the place that belongs to an item's content.
func (w *server) at(it *db.Item, chunk int) string {
	return filepath.Join(w.home(), filepath.FromSlash(blob.ObjectName(w.blobOf(it), chunk)))
}

func (w *server) blobOf(it *db.Item) (id uuid.UUID) {
	w.Helper()
	w.ok(w.d.Pool.QueryRow(w.ctx, `SELECT blob_id FROM items WHERE id = $1`, it.ID).Scan(&id))
	return id
}

func (w *server) homeStore() storage.Store {
	w.Helper()
	d, err := storage.OpenDisk(w.home())
	w.ok(err)
	w.Cleanup(func() { _ = d.Close() })
	return d
}

func (w *server) infoOf(it *db.Item) blob.Info {
	w.Helper()
	list, err := w.d.GetBlobs(w.ctx, []uuid.UUID{w.blobOf(it)})
	w.ok(err)
	if len(list) != 1 {
		w.Fatalf("%s has no content", it.Name)
	}
	return list[0]
}

func damageFile(t *testing.T, path string) {
	t.Helper()
	b, err := os.ReadFile(path)
	if err != nil {
		t.Fatal(err)
	}
	b[len(b)/2] ^= 1
	if err := os.WriteFile(path, b, 0o600); err != nil {
		t.Fatal(err)
	}
}

// odd is a place that does something else than it is told.
type odd struct {
	storage.Store
	put func(name string, content []byte) ([]byte, error)
}

func (o odd) Put(ctx context.Context, name string, r io.Reader, size int64) error {
	content, err := io.ReadAll(r)
	if err != nil {
		return err
	}
	if content, err = o.put(name, content); err != nil {
		return err
	}
	return o.Store.Put(ctx, name, bytes.NewReader(content), int64(len(content)))
}

func (w *server) placeDoes(put func(name string, content []byte) ([]byte, error)) {
	w.fault = func(s storage.Store) storage.Store { return odd{s, put} }
}

func noise(n int) string {
	b := make([]byte, n)
	r := rand.New(rand.NewPCG(uint64(n), 7))
	for i := range b {
		b[i] = byte(r.Uint32())
	}
	return string(b)
}

func TestBackupCopiesOnlyWhatIsNew(t *testing.T) {
	w := newServer(t)
	report := w.upload("report.txt", "Wages of the year")
	w.upload("film.bin", noise(9<<20)) // two chunks
	w.upload("empty.txt", "")

	first := w.run()
	if first.Blobs != 3 || first.NewBlobs != 3 || first.Damaged != 0 || first.DatabaseBytes == 0 || first.StartedBy != ByCommand || first.Error != "" {
		t.Fatalf("the first backup: %+v", first)
	}
	if want := blob.StoredBytes(17) + blob.StoredBytes(9<<20) + blob.StoredBytes(0); first.BlobBytes != want || first.NewBytes != want {
		t.Errorf("the files take %d, new %d, want %d", first.BlobBytes, first.NewBytes, want)
	}
	// Nobody who opens the folder can read anything.
	names := []string{}
	w.ok(filepath.WalkDir(w.place, func(path string, d os.DirEntry, err error) error {
		if err != nil || d.IsDir() {
			return err
		}
		b, err := os.ReadFile(path)
		names = append(names, filepath.Base(path))
		for _, secret := range []string{"Wages", "report.txt", "owner@example.com", "Example Ltd", w.keys()[0].Code(), w.d.Ring.Export()} {
			if bytes.Contains(b, []byte(secret)) {
				t.Errorf("%s shows %q", path, secret)
			}
		}
		return err
	}))
	if !slices.Contains(names, readmeName) || !slices.Contains(names, manifestName) {
		t.Errorf("at the place: %v", names)
	}

	w.now = w.now.Add(time.Hour)
	if second := w.run(); second.Blobs != 3 || second.NewBlobs != 0 || second.NewBytes != 0 {
		t.Errorf("the second one copied something again: %+v", second)
	}
	w.now = w.now.Add(time.Hour)
	w.upload("later.txt", "something new")
	if third := w.run(); third.Blobs != 4 || third.NewBlobs != 1 {
		t.Errorf("the third one: %+v", third)
	}

	// What went missing at the place is copied again.
	w.now = w.now.Add(time.Hour)
	w.ok(os.Remove(w.at(report, 0)))
	if fourth := w.run(); fourth.NewBlobs != 1 {
		t.Errorf("the fourth one: %+v", fourth)
	}
	if got := w.backups(); len(got) != 4 {
		t.Errorf("everything of the last 24 hours stays: %v", got)
	}
	w.now = w.now.AddDate(0, 0, 1)
	w.run()
	if got := w.backups(); len(got) != 2 { // of the day before, the last one
		t.Errorf("a day later: %v", got)
	}
}

func TestBackupsThatFail(t *testing.T) {
	w := newServer(t)
	report := w.upload("report.txt", "Wages of the year")
	next := func() { w.now = w.now.Add(time.Minute) }

	// The disk of the place is full.
	w.placeDoes(func(name string, b []byte) ([]byte, error) {
		if strings.Contains(name, "/blobs/") {
			return nil, storage.ErrFull
		}
		return b, nil
	})
	w.fails("no_space")
	next()
	w.placeDoes(func(name string, b []byte) ([]byte, error) {
		if strings.Contains(name, "/database/") {
			return nil, storage.ErrFull
		}
		return b, nil
	})
	w.fails("no_space")

	// The place breaks in the middle.
	next()
	w.placeDoes(func(name string, b []byte) ([]byte, error) {
		if strings.HasSuffix(name, "/manifest") {
			return nil, errors.New("input/output error")
		}
		return b, nil
	})
	if row := w.fails("place"); !strings.Contains(row.Error, "input/output error") {
		t.Errorf("said: %q", row.Error)
	}

	// It does not keep what it is given: a bit changes in a file, in the dump,
	// in the list of files, in the manifest.
	for _, where := range []string{"/blobs/", "/database/0", "/content/0", "/manifest"} {
		next()
		w.placeDoes(func(name string, b []byte) ([]byte, error) {
			if strings.Contains(name, where) {
				b[len(b)-20] ^= 1
			}
			return b, nil
		})
		if where == "/blobs/" {
			w.ok(os.Remove(w.at(report, 0)))
		}
		w.fails("check")
		if where == "/blobs/" {
			// The bad copy is gone, so that the next run copies the file again.
			if _, err := os.Stat(w.at(report, 0)); !errors.Is(err, os.ErrNotExist) {
				t.Errorf("a damaged copy is still at the place: %v", err)
			}
		}
	}
	next()
	w.fault = nil
	if row := w.run(); row.Blobs != 1 || row.Damaged != 0 {
		t.Errorf("after the damage: %+v", row)
	}
	if err := look(w.ctx, blob.NewStore(w.homeStore(), w.d.Ring), w.infoOf(report)); err != nil {
		t.Errorf("the file at the place: %v", err)
	}

	// The place is not there.
	next()
	place := w.place
	w.place = filepath.Join(place, readmeName, "not a folder")
	if err := w.s.Run(w.ctx, db.Actor{}, ByCommand, false); err == nil {
		t.Error("a place that is no folder was accepted")
	}
	w.place = place
	w.last("place")

	// The database is not there, for pg_dump.
	next()
	s := w.s
	w.s = w.service("postgres://nobody:wrong@127.0.0.1:1/nothing")
	if row := w.fails("database"); !strings.Contains(row.Error, "pg_dump") || strings.Contains(row.Error, "wrong") {
		t.Errorf("said: %q", row.Error)
	}
	w.s = s

	// Somebody stops the server.
	next()
	w.upload("new.txt", "new")
	ctx, stop := context.WithCancel(w.ctx)
	w.placeDoes(func(name string, b []byte) ([]byte, error) {
		if strings.Contains(name, "/blobs/") {
			stop()
		}
		return b, nil
	})
	if err := w.s.Run(ctx, db.Actor{}, ByCommand, false); err == nil {
		t.Error("a stopped backup was finished")
	}
	w.last("interrupted")
	w.fault = nil

	// Every failure is in the audit log, and what was made before is still good.
	var failed int
	w.ok(w.d.Pool.QueryRow(w.ctx, `SELECT count(*) FROM audit_log WHERE action = 'server.backup_failed' AND result = 'failure'`).Scan(&failed))
	if failed != 10 {
		t.Errorf("%d failures in the audit log", failed)
	}
	if got := w.backups(); len(got) != 1 {
		t.Errorf("at the place: %v", got)
	}
	next()
	w.run()
}

func TestOnlyOneBackupAtATime(t *testing.T) {
	w := newServer(t)
	w.upload("report.txt", "Wages of the year")
	gone := w.upload("gone.txt", "gone")
	var tried bool
	w.placeDoes(func(name string, b []byte) ([]byte, error) {
		if strings.Contains(name, "/blobs/") && !tried {
			tried = true
			if err := w.s.Run(w.ctx, db.Actor{}, ByCommand, false); !errors.Is(err, db.ErrBackupRunning) {
				t.Errorf("a second backup at the same time: %v", err)
			}
			// What is deleted meanwhile stays until it is copied.
			w.exec(`DELETE FROM items WHERE id = $1`, gone.ID)
			w.exec(`UPDATE blob_deletions SET not_before = now()`)
			done, _, err := w.d.RemoveDeletedBlobs(w.ctx, 100, func(db.BlobDeletion) error { t.Error("deleted content was removed"); return nil })
			if err != nil || done != 0 {
				t.Errorf("removed %d, %v", done, err)
			}
			w.ok(w.d.EndInterruptedBackups(w.ctx)) // does not end the one that is running
		}
		return b, nil
	})
	if row := w.run(); row.NewBlobs != 2 || row.Damaged != 0 {
		t.Errorf("the backup: %+v", row)
	}
	// Afterwards it goes.
	done, _, err := w.d.RemoveDeletedBlobs(w.ctx, 100, func(b db.BlobDeletion) error { return w.blobs.Delete(w.ctx, b.ID, b.Chunks) })
	if err != nil || done != 1 {
		t.Errorf("removed %d, %v", done, err)
	}

	// A run that nobody works on any more is over.
	_, err = w.d.StartServerBackup(w.ctx, db.Actor{}, BySchedule, "20260101T000000Z-AAAA", false)
	w.ok(err)
	w.ok(w.d.EndInterruptedBackups(w.ctx))
	w.last("interrupted")
}

func TestAnotherPlace(t *testing.T) {
	w := newServer(t)
	w.upload("report.txt", "Wages of the year")
	w.run()
	old := w.place

	// The disk is not mounted: its folder is there, and empty.
	w.place = t.TempDir()
	w.now = w.now.Add(time.Minute)
	w.fails("other_place")
	if w.exists("blobs") {
		t.Error("files were copied onto the wrong disk")
	}
	// Somebody says that it is right.
	w.now = w.now.Add(time.Minute)
	w.ok(w.s.Run(w.ctx, w.owner, ByAdministrator, true))
	if row := w.last(""); row.NewBlobs != 1 || row.StartedBy != ByAdministrator {
		t.Errorf("the first one at the new place: %+v", row)
	}
	w.now = w.now.Add(time.Minute)
	w.run()
	// Going back is another change of the place.
	w.place = old
	w.now = w.now.Add(time.Minute)
	w.fails("other_place")
}

// What the server has lost itself is left out, said, and brought back from an
// earlier backup.
func TestDamagedFiles(t *testing.T) {
	w := newServer(t)
	report := w.upload("report.txt", "Wages of the year")
	film := w.upload("film.bin", noise(9<<20))
	lost := w.upload("lost.txt", "in no backup")
	w.ok(w.files.Delete(w.ctx, blob.ObjectName(w.blobOf(lost), 0)))
	row := w.run()
	if row.Damaged != 1 || row.Blobs != 2 {
		t.Fatalf("with a lost file: %+v", row)
	}
	if len(w.alerts) != 1 || w.alerts[0].Category != secalert.StorageDamaged || w.alerts[0].Severity != "critical" ||
		fmt.Sprint(w.alerts[0].Metadata) != "map[files:[file lost.txt (owner@example.com)] found_by:backup lost:1 number:1]" {
		t.Errorf("alerts: %+v", w.alerts)
	}

	inFiles := func(it *db.Item, chunk int) string {
		return filepath.Join(w.files.Path(), filepath.FromSlash(blob.ObjectName(w.blobOf(it), chunk)))
	}
	damageFile(t, inFiles(film, 1))
	w.ok(os.Remove(inFiles(report, 0)))
	everything := func(uuid.UUID) bool { return true }
	r, err := w.s.CheckContent(w.ctx, everything, false, nil)
	if err != nil || r.Blobs != 3 || len(r.Damaged) != 3 || len(r.Lost) != 3 {
		t.Fatalf("a look at everything: %+v, %v", r, err)
	}
	seen := 0
	r, err = w.s.CheckContent(w.ctx, everything, true, func(done, all int) { seen = max(seen, done*10+all) })
	if err != nil || len(r.Damaged) != 3 || !slices.Equal(r.Lost, []uuid.UUID{w.blobOf(lost)}) || seen != 33 {
		t.Fatalf("repairing: %+v, %v (%d)", r, err, seen)
	}
	r, err = w.s.CheckContent(w.ctx, everything, false, nil)
	if err != nil || !slices.Equal(r.Damaged, []uuid.UUID{w.blobOf(lost)}) {
		t.Fatalf("afterwards: %+v, %v", r, err)
	}
	uses, err := w.d.BlobUses(w.ctx, r.Damaged)
	if err != nil || len(uses) != 1 || uses[0].Name != "lost.txt" || uses[0].Where != "owner@example.com" || uses[0].What != "file" {
		t.Errorf("what is lost: %+v, %v", uses, err)
	}

	// Every day a thirtieth is looked at, so everything within a month.
	damageFile(t, inFiles(film, 0))
	w.alerts = nil
	for day := range 30 {
		w.ok(w.s.CheckSome(w.ctx, w.now.AddDate(0, 0, day)))
	}
	damaged, gone := 0, 0
	for _, a := range w.alerts {
		damaged += a.Metadata["number"].(int)
		gone += a.Metadata["lost"].(int)
	}
	if damaged != 2 || gone != 1 {
		t.Errorf("a month of checks: %+v", w.alerts)
	}

	// Somebody opens a damaged file: it is back a moment later.
	damageFile(t, inFiles(report, 0))
	w.alerts = nil
	w.s.Heal(w.blobOf(report))
	w.s.Heal(w.blobOf(film)) // is not damaged
	w.s.running.Wait()
	if len(w.alerts) != 1 || w.alerts[0].Severity != "high" || fmt.Sprint(w.alerts[0].Metadata) != "map[files:[file report.txt (owner@example.com)] found_by:reader lost:0 number:1]" {
		t.Errorf("after healing: %+v", w.alerts)
	}
	if err := look(w.ctx, w.blobs, w.infoOf(report)); err != nil {
		t.Errorf("the file is still damaged: %v", err)
	}
}

func TestUnusedContent(t *testing.T) {
	w := newServer(t)
	w.upload("report.txt", "Wages of the year")
	gone := w.upload("gone.txt", "gone")
	w.exec(`DELETE FROM items WHERE id = $1`, gone.ID) // waits in the queue
	stranger := uuid.New()
	for n := range 2 {
		w.ok(w.files.Put(w.ctx, blob.ObjectName(stranger, n), strings.NewReader("12345"), 5))
	}
	for _, remove := range []bool{false, true} {
		u, err := w.s.FindUnused(w.ctx, remove)
		if err != nil || u.Blobs != 1 || u.Bytes != 10 {
			t.Fatalf("found %+v, %v", u, err)
		}
	}
	if u, err := w.s.FindUnused(w.ctx, false); err != nil || u.Blobs != 0 {
		t.Errorf("afterwards %+v, %v", u, err)
	}
	have, err := inventory(w.ctx, w.files)
	if err != nil || len(have) != 2 {
		t.Errorf("left: %v, %v", have, err)
	}
	// Before a restore everything looks unused. Nothing is said, or removed.
	empty := &server{T: t, ctx: w.ctx, d: dbtest.New(t), files: w.files, blobs: w.blobs, place: w.place}
	empty.s = empty.service("postgres://unused")
	if u, err := empty.s.FindUnused(w.ctx, true); err == nil || u.Blobs != 0 {
		t.Errorf("on an empty server: %+v, %v", u, err)
	}
	if have, err := inventory(w.ctx, w.files); err != nil || len(have) != 2 {
		t.Errorf("after that: %v, %v", have, err)
	}
}

// Backups go when their time is over, and content when no backup needs it.
func TestTidyingUp(t *testing.T) {
	w := newServer(t)
	w.ok(w.d.UpdateSettings(w.ctx, w.owner, db.Settings{BackupsOn: true, BackupHour: 2, BackupDaily: 2}))
	first := w.upload("first.txt", "first")
	firstBlob := w.blobOf(first)
	w.upload("kept.txt", "kept")
	has := func(id uuid.UUID) bool { return w.exists(blob.ObjectName(id, 0)) }

	one := w.run()
	w.purge(first)
	// What an interrupted run left behind: one of long ago, one of just now.
	home, err := storage.OpenDisk(w.home())
	w.ok(err)
	defer home.Close()
	older, newer := newName(w.now.Add(-24*time.Hour)), newName(w.now.Add(20*time.Hour))
	for _, name := range []string{older, newer} {
		w.ok(home.Put(w.ctx, snapshotsDir+name+"/database/0", strings.NewReader("x"), 1))
	}

	w.now = w.now.Add(24 * time.Hour)
	two := w.run()
	if got := w.backups(); !slices.Equal(got, []string{two.Snapshot, one.Snapshot}) || !has(firstBlob) {
		t.Fatalf("after two days: %v", got)
	}
	w.now = w.now.Add(24 * time.Hour)
	three := w.run()
	if got := w.backups(); !slices.Equal(got, []string{three.Snapshot, two.Snapshot}) || w.exists("snapshots/"+one.Snapshot) {
		t.Fatalf("after three days: %v", got)
	}
	if w.exists("snapshots/"+older) || !w.exists("snapshots/"+newer) {
		t.Error("leftovers of interrupted runs: the old one has to go, the new one to stay")
	}
	kept, err := w.d.KeptServerBackups(w.ctx)
	if err != nil || !slices.Equal(kept, []string{three.Snapshot, two.Snapshot}) {
		t.Errorf("the database knows of %v, %v", kept, err)
	}
	// Nobody needs the first file any more, but it goes only when that is still
	// so later.
	if !has(firstBlob) {
		t.Error("content went at once")
	}
	w.now = w.now.Add(time.Hour)
	w.run()
	if !has(firstBlob) {
		t.Error("content went after an hour")
	}

	// While a kept backup cannot be read, nothing goes.
	manifest := filepath.Join(w.home(), "snapshots", w.backups()[1], manifestName)
	good, err := os.ReadFile(manifest)
	w.ok(err)
	w.now = w.now.Add(12 * time.Hour)
	damageFile(t, manifest)
	if row := w.run(); !strings.Contains(row.Error, "reading what") || !has(firstBlob) {
		t.Errorf("with a damaged backup: %+v", row)
	}
	w.ok(os.WriteFile(manifest, good, 0o600))
	w.now = w.now.Add(time.Minute)
	if row := w.run(); row.Error != "" || has(firstBlob) || w.exists(unusedName) {
		t.Errorf("content no backup needs is still there: %+v", row)
	}
	if have, err := inventory(w.ctx, home); err != nil || len(have) != 1 {
		t.Errorf("content at the place: %v, %v", have, err)
	}
}

func TestChangingTheKey(t *testing.T) {
	w := newServer(t)
	w.upload("report.txt", "Wages of the year")
	w.run()
	old := w.keys()[0]
	fresh, err := w.s.ChangeKey(w.ctx, w.owner)
	w.ok(err)
	keys, rows, err := w.s.Keys(w.ctx)
	if err != nil || len(keys) != 2 || keys[0] != fresh || keys[1] != old || rows[0].Retired != nil || rows[1].Retired == nil {
		t.Fatalf("the keys: %v, %+v, %v", keys, rows, err)
	}
	w.ok(w.d.BackupKeySaved(w.ctx, w.owner, fresh.Mark()))
	if err := w.d.BackupKeySaved(w.ctx, w.owner, old.Mark()); !errors.Is(err, db.ErrNotFound) {
		t.Errorf("saying that a retired key is saved: %v", err)
	}
	if _, rows, _ = w.s.Keys(w.ctx); rows[0].SavedAt == nil || rows[0].SavedBy != "Olive Owner" || rows[1].SavedAt != nil {
		t.Errorf("who has the key: %+v", rows)
	}
	w.now = w.now.Add(24 * time.Hour)
	w.run()

	place, err := w.open()
	w.ok(err)
	found, err := Find(w.ctx, place, fresh)
	if err != nil || len(found) != 2 || found[0].Manifest == nil || found[0].Mark != fresh.Mark() ||
		found[1].Manifest != nil || !errors.Is(found[1].Problem, ErrWrongKey) || found[1].Mark != old.Mark() {
		t.Fatalf("with the new key: %+v, %v", found, err)
	}
	if found, err = Find(w.ctx, place, old, fresh); err != nil || found[1].Manifest == nil || found[1].Manifest.Company != "Example Ltd" || found[1].Manifest.Version != "1.2.3" {
		t.Errorf("with both keys: %+v, %v", found, err)
	}
	// Both keys are secrets in the database.
	var sealed int
	w.ok(w.d.Pool.QueryRow(w.ctx, `SELECT count(*) FROM backup_keys WHERE key_sealed LIKE 's1.%' AND key_sealed NOT LIKE '%BACK%'`).Scan(&sealed))
	if sealed != 2 {
		t.Errorf("%d sealed keys", sealed)
	}
}

func TestSchedule(t *testing.T) {
	needPrograms(t)
	w := newServer(t)
	w.upload("report.txt", "Wages of the year")
	wait := func() { w.s.running.Wait() }
	count := func() (n int) {
		w.ok(w.d.Pool.QueryRow(w.ctx, `SELECT count(*) FROM server_backups`).Scan(&n))
		return n
	}
	// Off means off.
	set := db.Settings{BackupHour: 2, BackupDaily: 7}
	w.ok(w.d.UpdateSettings(w.ctx, w.owner, set))
	w.ok(w.s.Tick(w.ctx, w.now))
	wait()
	if count() != 0 {
		t.Error("a backup although they are switched off")
	}
	set.BackupsOn = true
	w.ok(w.d.UpdateSettings(w.ctx, w.owner, set))
	w.ok(w.s.Tick(w.ctx, w.now))
	wait()
	if row := w.last(""); row.StartedBy != BySchedule {
		t.Errorf("the first one: %+v", row)
	}
	w.ok(w.s.Tick(w.ctx, w.now.Add(time.Minute)))
	wait()
	if count() != 1 {
		t.Error("a second one on the same day")
	}

	// It fails, once, twice: then somebody is told.
	day := lastTurn(w.now, 2).AddDate(0, 0, 1)
	w.placeDoes(func(string, []byte) ([]byte, error) { return nil, errors.New("gone") })
	fail := func(at time.Time, n int) {
		t.Helper()
		w.now = at
		w.ok(w.s.Tick(w.ctx, at))
		wait()
		w.exec(`UPDATE server_backups SET started_at = $1::timestamptz, finished_at = $1::timestamptz + interval '1 second' WHERE started_at = (SELECT max(started_at) FROM server_backups)`, at)
		if count() != n {
			t.Fatalf("%d runs at %s, want %d", count(), at, n)
		}
	}
	fail(day.Add(time.Minute), 2)
	if len(w.alerts) != 0 {
		t.Errorf("told after one failure: %+v", w.alerts)
	}
	w.ok(w.s.Tick(w.ctx, w.now.Add(10*time.Minute)))
	wait()
	if count() != 2 {
		t.Error("tried again too early")
	}
	fail(w.now.Add(20*time.Minute), 3)
	if len(w.alerts) != 1 || w.alerts[0].Category != secalert.BackupFailed || w.alerts[0].Severity != "high" || w.alerts[0].Metadata["reason"] != "place" {
		t.Fatalf("after two failures: %+v", w.alerts)
	}
	open := func() int { m, err := w.d.OpenAlerts(w.ctx); w.ok(err); return m["high"] + m["critical"] }
	if open() != 1 {
		t.Errorf("%d open alerts", open())
	}

	// No good one for days is said too, a few times a day only.
	w.alerts = nil
	w.exec(`UPDATE server_backups SET started_at = started_at - interval '9 days'`)
	w.exec(`UPDATE users SET created_at = created_at - interval '30 days'`)
	fail(w.now.Add(time.Hour), 4)
	fail(w.now.Add(20*time.Minute), 5)
	overdue := slices.DeleteFunc(slices.Clone(w.alerts), func(a db.AlertEvent) bool { return a.Metadata["reason"] != "overdue" })
	if len(overdue) != 1 || overdue[0].Severity != "critical" || overdue[0].Metadata["days"].(int) < 9 {
		t.Errorf("without a backup for days: %+v", w.alerts)
	}

	// A good one ends the alert.
	w.fault = nil
	w.ok(w.s.Run(w.ctx, db.Actor{}, ByAdministrator, false))
	if open() != 0 {
		t.Errorf("%d open alerts after a good backup", open())
	}

	// A server without an account has nothing to keep.
	empty := &server{T: t, ctx: w.ctx, d: dbtest.New(t), files: w.files, place: t.TempDir(), now: w.now}
	empty.s = empty.service("postgres://unused")
	empty.ok(empty.s.Tick(w.ctx, w.now))
	if rows, err := empty.d.ListServerBackups(w.ctx, 5); err != nil || len(rows) != 0 {
		t.Errorf("an empty server made a backup: %+v, %v", rows, err)
	}
}

func TestPlaceInfo(t *testing.T) {
	w := newServer(t)
	p := w.s.Place()
	if p.Path != w.place || p.Name != "" || p.Disk == nil || p.Disk.Total == 0 || !p.SameDisk || p.Problem != "" {
		t.Errorf("the place: %+v", p)
	}
	w.place = filepath.Join(w.place, "x\x00")
	if p := w.s.Place(); p.Problem == "" {
		t.Errorf("a place that cannot be: %+v", p)
	}
}

// Stopping the server stops a backup in the background, and waits for it.
func TestStoppingTheServer(t *testing.T) {
	w := newServer(t)
	w.upload("report.txt", "Wages of the year")
	begun := make(chan bool, 1)
	w.placeDoes(func(name string, b []byte) ([]byte, error) {
		if strings.Contains(name, "/database/") {
			begun <- true
			<-w.s.background.Done()
		}
		return b, nil
	})
	w.ok(w.s.Start(w.ctx, w.owner, ByAdministrator, false))
	if err := w.s.Start(w.ctx, w.owner, ByAdministrator, false); !errors.Is(err, db.ErrBackupRunning) {
		t.Errorf("a second one: %v", err)
	}
	<-begun
	w.s.Close()
	w.last("interrupted")
}
