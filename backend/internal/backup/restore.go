package backup

import (
	"cmp"
	"context"
	"errors"
	"fmt"
	"io/fs"
	"slices"
	"strings"
	"sync"
	"time"

	"github.com/google/uuid"

	"avikeep/internal/audit"
	"avikeep/internal/blob"
	"avikeep/internal/db"
	"avikeep/internal/keyring"
	"avikeep/internal/storage"
)

// Backup is a backup as a restore finds it.
type Backup struct {
	Server uuid.UUID
	Name   string
	Mark   string // which key it needs
	// Manifest is nil when none of the given keys opens it; Problem says why.
	Manifest *Manifest
	Problem  error

	box *box
}

// Find lists the backups of every server at a place, the newest first.
func Find(ctx context.Context, place storage.Store, keys ...Key) ([]Backup, error) {
	var servers []uuid.UUID
	if err := place.List(ctx, serversDir, func(name string, _ int64) error {
		if id, err := uuid.Parse(strings.TrimSuffix(strings.TrimPrefix(name, serversDir), ".json")); err == nil {
			servers = append(servers, id)
		}
		return nil
	}); err != nil {
		return nil, err
	}
	var out []Backup
	for _, id := range servers {
		home := storage.Under(place, id.String())
		names, _, err := snapshots(ctx, home)
		if err != nil {
			return nil, err
		}
		for _, name := range names {
			b := Backup{Server: id, Name: name}
			if sealed, err := fetch(ctx, home, snapshotsDir+name+"/"+manifestName); err == nil {
				b.Mark, _ = markOf(sealed)
			}
			b.Manifest, b.box, b.Problem = readManifest(ctx, home, id, name, keys)
			out = append(out, b)
		}
	}
	slices.SortFunc(out, func(a, b Backup) int { return cmp.Or(b.madeAt().Compare(a.madeAt()), strings.Compare(b.Name, a.Name)) })
	return out, nil
}

// madeAt is when a backup was made. Of one that cannot be opened, only its name
// tells, to the second.
func (b Backup) madeAt() time.Time {
	if b.Manifest != nil {
		return b.Manifest.MadeAt
	}
	t, _ := timeOf(b.Name)
	return t
}

// Target is an empty server that a backup is restored onto.
type Target struct {
	// DB is connected with the keys of this server. They stay its keys: what
	// the backup contains is sealed again for them.
	DB       *db.DB
	Database string        // its address, for PostgreSQL's programs
	Objects  storage.Store // where this server stores files
	// Migrations bring an older backup to the structure of this version.
	Migrations fs.FS
	// Say tells what is being done.
	Say func(format string, args ...any)
}

// Result is what came back.
type Result struct {
	People, Files int
	Blobs         int64
	Bytes         int64
	// Missing is content the backup does not have in good order.
	Missing []db.BlobUse
	// Audit is the check of the restored audit log.
	Audit audit.Report
}

// Restore puts a backup in the place of an empty server. It can be interrupted
// and run again; until it has finished, the server does not start.
func Restore(ctx context.Context, place storage.Store, b Backup, t Target) (*Result, error) {
	if b.Manifest == nil {
		return nil, b.Problem
	}
	m := b.Manifest
	if _, err := fs.Stat(t.Migrations, m.Migration+".sql"); err != nil {
		return nil, fmt.Errorf("this backup was made by a newer version of AVIkeep (%s): install that version or a later one, and try again", m.Version)
	}
	if err := t.DB.MayRestore(ctx); err != nil {
		return nil, err
	}
	theirs, err := keyring.Parse(m.ServerKeys)
	if err != nil {
		return nil, fmt.Errorf("the server keys in the backup: %w", err)
	}
	both, err := t.DB.Ring.Join(theirs)
	if errors.Is(err, keyring.ErrSameName) {
		return nil, fmt.Errorf("a key in this server's SERVER_KEYS has the same name as one in the backup, but is another key (%w); give yours another name, the part before the colon, and try again", err)
	}
	if err != nil {
		return nil, err
	}

	home := storage.Under(place, b.Server.String())
	t.Say("Looking at what is there …")
	here, err := inventory(ctx, t.Objects)
	if err != nil {
		return nil, fmt.Errorf("the place for files: %w", err)
	}
	have := int64(0)
	for _, h := range here {
		have += h.bytes
	}
	if !storage.HasRoom(t.Objects, m.Bytes-have) {
		return nil, fmt.Errorf("%w: the files of this backup take %d MiB", storage.ErrFull, m.Bytes>>20+1)
	}

	t.Say("Restoring the database (%d MiB) …", m.Database.Bytes>>20+1)
	dump := newReader(ctx, storage.Under(home, snapshotsDir+b.Name), b.box, databasePart, m.Database)
	mark := fmt.Sprintf(`INSERT INTO public.settings (key, value) VALUES ('%s', '%s') ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value;`, db.RestoreMark, b.Name)
	if err := load(ctx, t.Database, dump, mark); err != nil {
		return nil, fmt.Errorf("the database was not restored, nothing was changed: %w", err)
	}
	t.DB.Pool.Reset() // connections that remember the old tables
	if _, err := db.Migrate(ctx, t.DB.Pool, t.Migrations, db.MigrateAuto); err != nil {
		return nil, err
	}
	d := &db.DB{Pool: t.DB.Pool, Ring: both}
	if err := d.AdoptServerKeys(ctx); err != nil {
		return nil, err
	}
	if err := d.ForgetTheOldServer(ctx); err != nil {
		return nil, err
	}

	res := &Result{People: m.People, Files: m.Files}
	missing, err := t.files(ctx, d, blob.NewStore(home, both), blob.NewStore(storage.KeepReserve(t.Objects), both), here, res)
	if err != nil {
		return nil, err
	}
	if len(missing) > 0 {
		if res.Missing, err = d.BlobUses(ctx, missing); err != nil {
			return nil, err
		}
	}

	t.Say("Sealing everything with this server's own keys …")
	if err := d.RotateServerKeys(ctx, func(string, int) {}); err != nil {
		return nil, err
	}
	used, err := d.ServerKeysInUse(ctx)
	if err != nil {
		return nil, err
	}
	for _, id := range used {
		if !slices.Contains(t.DB.Ring.IDs(), id) {
			return nil, fmt.Errorf("something is still sealed with the old key %q", id)
		}
	}
	if _, err := d.CheckUsage(ctx); err != nil {
		return nil, err
	}
	// A dump has no statistics, and without them the first queries are slow.
	if _, err := d.Pool.Exec(ctx, `ANALYZE`); err != nil {
		return nil, err
	}
	if err := d.FinishRestore(ctx, b.Name, m.MadeAt, len(missing)); err != nil {
		return nil, err
	}
	// From here on only this server's keys are needed, so they do the last check.
	if res.Audit, err = t.DB.VerifyAudit(ctx); err != nil {
		return nil, err
	}
	return res, nil
}

// files brings the content to this server. What is there already, from an
// interrupted restore or because only the database was lost, is looked at and
// left alone if it is right.
func (t Target) files(ctx context.Context, d *db.DB, from, to *blob.Store, here map[uuid.UUID]held, res *Result) (missing []uuid.UUID, err error) {
	var all []blob.Info
	if err := d.EachBlob(ctx, func(b blob.Info) error { all = append(all, b); return nil }); err != nil {
		return nil, err
	}
	t.Say("Restoring %d files …", len(all))
	var mu sync.Mutex
	last := time.Now()
	err = parallel(ctx, all, func(ctx context.Context, b blob.Info) error {
		if !here[b.ID].whole(b.Size) || look(ctx, to, b) != nil {
			err := transfer(ctx, from, to, b)
			if d := (damage{}); errors.As(err, &d) {
				mu.Lock()
				missing = append(missing, b.ID)
				mu.Unlock()
				return nil
			}
			if err != nil {
				return err
			}
		}
		mu.Lock()
		defer mu.Unlock()
		res.Blobs++
		res.Bytes += b.Size
		if time.Since(last) > 10*time.Second {
			last = time.Now()
			t.Say("  %d of %d", res.Blobs, len(all))
		}
		return nil
	})
	return missing, err
}
