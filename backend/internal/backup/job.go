package backup

import (
	"bytes"
	"context"
	"encoding/binary"
	"encoding/json"
	"errors"
	"fmt"
	"log"
	"slices"
	"strings"
	"sync"
	"time"

	"github.com/google/uuid"

	"avikeep/internal/blob"
	"avikeep/internal/db"
	"avikeep/internal/storage"
)

const (
	// copiers is how many files are copied at the same time.
	copiers = 4
	// samples is how many files of a new backup are read back, chosen at random:
	// enough to notice a place that does not keep what it is given.
	samples = 50
	// unusedFor is how long content stays at the place after no backup needs it.
	unusedFor = 12 * time.Hour
	// unfinishedFor is how long the pieces of an interrupted backup stay.
	unfinishedFor = 48 * time.Hour
)

// job makes one backup.
type job struct {
	*Service
	lock *db.BackupLock
	id   uuid.UUID // of its row
	name string
	at   time.Time
	by   string
	anew bool

	server uuid.UUID
	keys   []Key         // the one in use first
	home   storage.Store // this server's folder at the place
	mine   storage.Store // this backup's folder in it
	box    *box

	content []entry            // everything that belongs into the backup
	have    map[uuid.UUID]held // what the place has
	damaged map[uuid.UUID]bool // what the server cannot read itself
	renewed []uuid.UUID        // what the place had damaged, copied again

	untidy error // the backup is made, but tidying up failed

	mu sync.Mutex
	n  db.BackupNumbers
}

func (j *job) numbers() db.BackupNumbers {
	j.mu.Lock()
	defer j.mu.Unlock()
	return j.n
}

func (j *job) count(add func(*db.BackupNumbers)) {
	j.mu.Lock()
	add(&j.n)
	j.mu.Unlock()
}

// report shows in Administration how far the backup is.
func (j *job) report(ctx context.Context) {
	tick := time.NewTicker(5 * time.Second)
	defer tick.Stop()
	for {
		select {
		case <-ctx.Done():
			return
		case <-tick.C:
			_ = j.db.BackupProgress(ctx, j.id, j.numbers())
		}
	}
}

func (j *job) make(ctx context.Context) error {
	var err error
	if j.server, err = j.db.ServerID(ctx); err != nil {
		return err
	}
	if j.keys, _, err = j.Keys(ctx); err != nil {
		return err
	}
	place, err := j.open()
	if err != nil {
		return fail(badPlace, err)
	}
	defer closePlace(place)
	place = storage.KeepReserve(place)
	if err := place.Check(ctx); err != nil {
		return writing(err)
	}
	j.home = storage.Under(place, j.server.String())
	j.mine = storage.Under(j.home, snapshotsDir+j.name)
	j.box = j.keys[0].box(j.server, j.name)

	if err := j.samePlace(ctx); err != nil {
		return err
	}
	if err := j.introduce(ctx, place); err != nil {
		return writing(err)
	}
	if j.have, err = inventory(ctx, j.home); err != nil {
		return fail(badPlace, err)
	}
	if err := j.write(ctx); err != nil {
		// Its files stay, for the next run; the rest is of no use to anybody.
		clean, cancel := context.WithTimeout(context.WithoutCancel(ctx), 20*time.Second)
		defer cancel()
		_ = removeSnapshot(clean, j.home, j.name)
		return err
	}
	j.untidy = j.tidy(ctx)
	return nil
}

// samePlace makes sure that this is where the earlier backups are. Otherwise a
// disk that is not mounted would go unnoticed: its folder is there, empty, and
// everything would be copied into it, onto the wrong disk.
func (j *job) samePlace(ctx context.Context) error {
	should, err := j.db.KeptServerBackups(ctx)
	if err != nil || len(should) == 0 || j.anew {
		return err
	}
	there, _, err := snapshots(ctx, j.home)
	if err != nil {
		return fail(badPlace, err)
	}
	if !slices.ContainsFunc(should, func(name string) bool { return slices.Contains(there, name) }) {
		return fail(otherPlace, errors.New("none of the earlier backups is at this place: is its disk mounted?"))
	}
	return nil
}

// introduce leaves a note for people, and the server's name for a restore.
func (j *job) introduce(ctx context.Context, place storage.Store) error {
	for name, text := range map[string]string{
		readmeName:                               readme,
		serversDir + j.server.String() + ".json": fmt.Sprintf("{\"server\": %q}\n", j.server),
	} {
		if size, err := place.Size(ctx, name); err == nil && size == int64(len(text)) {
			continue
		} else if err != nil && !errors.Is(err, storage.ErrNotFound) {
			return err
		}
		if err := place.Put(ctx, name, strings.NewReader(text), int64(len(text))); err != nil {
			return err
		}
	}
	return nil
}

func (j *job) write(ctx context.Context) error {
	m := Manifest{Format: format, Server: j.server, Name: j.name, Version: j.version, ServerKeys: j.db.Ring.Export()}
	var fresh []blob.Info
	if err := j.db.AtOneMoment(ctx, func(now *db.Moment) error {
		m.MadeAt = j.now().UTC()
		about, err := now.Info(ctx)
		if err != nil {
			return fail(badDatabase, err)
		}
		m.Company, m.People, m.Files, m.Migration, m.Postgres = about.Company, about.People, about.Files, about.Migration, about.Postgres
		if m.Database, err = j.dump(ctx, now.Snapshot); err != nil {
			return err
		}
		return fail(badDatabase, now.EachContent(ctx, func(b blob.Info) error {
			j.content = append(j.content, entry{b.ID, b.Size})
			if !j.have[b.ID].whole(b.Size) {
				fresh = append(fresh, b)
			}
			return nil
		}))
	}); err != nil {
		if f := (*Failure)(nil); !errors.As(err, &f) {
			err = fail(badDatabase, err)
		}
		return err
	}
	if err := j.copy(ctx, fresh); err != nil {
		return err
	}
	if err := j.complete(ctx); err != nil {
		return err
	}
	list := newWriter(ctx, j.mine, j.box, contentPart, nil)
	if err := writeEntries(list, j.content); err != nil {
		return writing(err)
	}
	if err := list.Close(); err != nil {
		return writing(err)
	}
	m.Content = list.done
	n := j.numbers()
	m.Blobs, m.Bytes, m.Damaged = n.Blobs, n.BlobBytes, n.Damaged

	// What counts is what can be read back.
	if err := j.readBack(ctx, m); err != nil {
		return err
	}
	// Without the lock, files may have been removed before they were copied.
	if err := j.lock.Held(ctx); err != nil {
		return fail(badDatabase, err)
	}
	plain, err := json.Marshal(m)
	if err != nil {
		return err
	}
	sealed := j.box.seal(manifestName, 0, true, plain)
	if err := j.mine.Put(ctx, manifestName, bytes.NewReader(sealed), int64(len(sealed))); err != nil {
		return writing(err)
	}
	if back, _, err := readManifest(ctx, j.home, j.server, j.name, j.keys[:1]); err != nil || back.Database != m.Database || back.Content != m.Content {
		return fail(notRight, fmt.Errorf("the manifest is not what was written: %w", errors.Join(err, ErrChanged)))
	}
	return nil
}

func (j *job) dump(ctx context.Context, snapshot string) (Part, error) {
	w := newWriter(ctx, j.mine, j.box, databasePart, func(total int64) {
		j.count(func(n *db.BackupNumbers) { n.DatabaseBytes = total })
	})
	var stored error // why storing it failed, if that is what failed
	err := dump(ctx, j.address, snapshot, writeFunc(func(p []byte) (int, error) {
		n, err := w.Write(p)
		if err != nil {
			stored = err
		}
		return n, err
	}))
	if stored != nil {
		return Part{}, writing(stored)
	}
	if err != nil {
		return Part{}, fail(badDatabase, err)
	}
	if err := w.Close(); err != nil {
		return Part{}, writing(err)
	}
	return w.done, nil
}

type writeFunc func([]byte) (int, error)

func (f writeFunc) Write(p []byte) (int, error) { return f(p) }

// copy brings new content to the place.
func (j *job) copy(ctx context.Context, fresh []blob.Info) error {
	need := int64(0)
	for _, b := range fresh {
		need += blob.StoredBytes(b.Size)
	}
	if !storage.HasRoom(j.home, need) {
		return fail(noSpace, fmt.Errorf("there is not enough room at the place for backups: %d MiB are needed", need>>20+1))
	}
	to := blob.NewStore(j.home, j.db.Ring)
	j.damaged = map[uuid.UUID]bool{}
	return parallel(ctx, fresh, func(ctx context.Context, b blob.Info) error {
		err := transfer(ctx, j.blobs, to, b)
		if d := (damage{}); errors.As(err, &d) {
			log.Printf("[backup] left out, the server cannot read it itself: %v", d)
			j.count(func(n *db.BackupNumbers) { n.Damaged++; j.damaged[b.ID] = true })
			return nil
		}
		if u := (unread{}); errors.As(err, &u) {
			return fail(badStorage, u)
		}
		if err != nil {
			return writing(err)
		}
		j.count(func(n *db.BackupNumbers) { n.NewBlobs++; n.NewBytes += blob.StoredBytes(b.Size) })
		return nil
	})
}

// parallel calls do for every blob, a few at a time, and stops at the first
// error.
func parallel(ctx context.Context, blobs []blob.Info, do func(context.Context, blob.Info) error) error {
	ctx, stop := context.WithCancelCause(ctx)
	defer stop(nil)
	todo := make(chan blob.Info)
	var all sync.WaitGroup
	for range copiers {
		all.Go(func() {
			for b := range todo {
				if ctx.Err() == nil {
					if err := do(ctx, b); err != nil {
						stop(err)
					}
				}
			}
		})
	}
	for _, b := range blobs {
		if ctx.Err() != nil {
			break
		}
		todo <- b
	}
	close(todo)
	all.Wait()
	return context.Cause(ctx)
}

// complete looks whether the place has everything now. What the server could
// not read itself is left out.
func (j *job) complete(ctx context.Context) (err error) {
	if j.have, err = inventory(ctx, j.home); err != nil {
		return fail(badPlace, err)
	}
	j.content = slices.DeleteFunc(j.content, func(e entry) bool { return j.damaged[e.id] })
	bytes := int64(0)
	for _, e := range j.content {
		if !j.have[e.id].whole(e.size) {
			return fail(notRight, fmt.Errorf("%w: blob %s is not complete at the place", ErrChanged, e.id))
		}
		bytes += blob.StoredBytes(e.size)
	}
	j.count(func(n *db.BackupNumbers) { n.Blobs, n.BlobBytes = int64(len(j.content)), bytes })
	return nil
}

func (j *job) readBack(ctx context.Context, m Manifest) error {
	if err := check(ctx, newReader(ctx, j.mine, j.box, databasePart, m.Database)); err != nil {
		return fail(notRight, err)
	}
	if err := newReader(ctx, j.mine, j.box, contentPart, m.Content).drain(); err != nil {
		return fail(notRight, err)
	}
	return j.readContent(ctx)
}

// readContent looks at some of the files at the place: a few at random, and on a
// disk also another part of them every day, so that everything is read once a
// month. A disk may lose what was right when it was written; an object store
// looks after its content itself.
func (j *job) readContent(ctx context.Context) error {
	ids := pick(j.content, j.samples)
	if _, ok := j.home.(storage.Spacer); ok {
		for _, e := range j.content {
			if itsTurn(e.id, j.at) {
				ids = append(ids, e.id)
			}
		}
	}
	chosen, err := j.db.GetBlobs(ctx, ids)
	if err != nil {
		return err
	}
	there := blob.NewStore(j.home, j.db.Ring)
	var mu sync.Mutex
	return parallel(ctx, chosen, func(ctx context.Context, b blob.Info) error {
		err := look(ctx, there, b)
		if !errors.As(err, new(damage)) {
			return fail(badPlace, err)
		}
		// The server still has the file, so the backup can be made right.
		log.Printf("[backup] damaged at the place, copied again: %v", err)
		if err := removeBlob(ctx, j.home, b.ID, j.have[b.ID]); err != nil {
			return writing(err)
		}
		if err = transfer(ctx, j.blobs, there, b); err == nil {
			err = look(ctx, there, b)
		}
		if err != nil {
			// The next run begins with it.
			_ = removeBlob(ctx, j.home, b.ID, j.have[b.ID])
			return fail(notRight, fmt.Errorf("the place does not keep a file as it is: %w", err))
		}
		mu.Lock()
		j.renewed = append(j.renewed, b.ID)
		mu.Unlock()
		return nil
	})
}

// ── Tidying up ──────────────────────────────────────────────────────────────

// tidy removes the backups whose time is over, and then the content no backup
// needs any more.
func (j *job) tidy(ctx context.Context) error {
	set, err := j.db.GetSettings(ctx)
	if err != nil {
		return err
	}
	all, unfinished, err := snapshots(ctx, j.home)
	if err != nil {
		return err
	}
	times := make([]time.Time, len(all))
	for i, name := range all {
		times[i], _ = timeOf(name)
	}
	var kept []string
	for i, stays := range keep(times, set.BackupDaily, set.BackupWeekly, set.BackupMonthly) {
		if stays {
			kept = append(kept, all[i])
		} else if err := removeSnapshot(ctx, j.home, all[i]); err != nil {
			return err
		}
	}
	for _, name := range unfinished {
		if t, _ := timeOf(name); j.at.Sub(t) > unfinishedFor {
			if err := removeSnapshot(ctx, j.home, name); err != nil {
				return err
			}
		}
	}
	if err := j.db.ServerBackupsLeft(ctx, kept); err != nil {
		return err
	}
	return j.sweep(ctx, kept)
}

// sweep removes content that none of the kept backups needs. It goes only when
// the run before found the same, some time ago: should two servers ever share
// one folder (a copy of a whole machine), neither takes away what the other has
// just copied and not yet listed.
func (j *job) sweep(ctx context.Context, kept []string) error {
	idle := map[uuid.UUID]held{}
	needed := make(map[uuid.UUID]bool, len(j.content))
	for _, e := range j.content {
		needed[e.id] = true
	}
	for id, h := range j.have {
		if !needed[id] {
			idle[id] = h
		}
	}
	for _, name := range kept {
		if name == j.name || len(idle) == 0 {
			continue
		}
		m, b, err := readManifest(ctx, j.home, j.server, name, j.keys)
		if err != nil {
			// Nobody knows what it needs, so everything stays.
			return fmt.Errorf("reading what %s needs: %w", name, err)
		}
		r := newReader(ctx, storage.Under(j.home, snapshotsDir+name), b, contentPart, m.Content)
		if err := eachEntry(r, func(e entry) error { delete(idle, e.id); return nil }); err != nil {
			return fmt.Errorf("reading what %s needs: %w", name, err)
		}
	}
	before, noted, err := j.unused(ctx)
	if err != nil {
		return err
	}
	if j.at.Sub(noted) < unusedFor {
		return nil
	}
	for _, id := range before {
		if h, ok := idle[id]; ok {
			if err := removeBlob(ctx, j.home, id, h); err != nil {
				return err
			}
			delete(idle, id)
		}
	}
	return j.noteUnused(ctx, idle)
}

// mostUnused is how many ids fit into the list; the rest waits for its turn.
const mostUnused = (pieceSize - 8) / 16

// unused reads the list the last run left, and when that was.
func (j *job) unused(ctx context.Context) (ids []uuid.UUID, noted time.Time, err error) {
	if _, err := j.home.Size(ctx, unusedName); errors.Is(err, storage.ErrNotFound) {
		return nil, time.Time{}, nil
	}
	sealed, err := fetch(ctx, j.home, unusedName)
	if err != nil {
		return nil, noted, err
	}
	for _, k := range j.keys {
		plain, err := k.box(j.server, "").open(unusedName, 0, true, sealed)
		if errors.Is(err, ErrWrongKey) {
			continue
		}
		if err != nil || len(plain) < 8 {
			break
		}
		noted = time.Unix(int64(binary.BigEndian.Uint64(plain)), 0)
		for rest := plain[8:]; len(rest) >= 16; rest = rest[16:] {
			ids = append(ids, uuid.UUID(rest[:16]))
		}
		return ids, noted, nil
	}
	return nil, time.Time{}, nil // not readable: it is written anew, and nothing is removed this time
}

func (j *job) noteUnused(ctx context.Context, idle map[uuid.UUID]held) error {
	if len(idle) == 0 {
		return j.home.Delete(ctx, unusedName)
	}
	plain := binary.BigEndian.AppendUint64(nil, uint64(j.at.Unix()))
	for id := range idle {
		if len(plain) == 8+16*mostUnused {
			break
		}
		plain = append(plain, id[:]...)
	}
	sealed := j.keys[0].box(j.server, "").seal(unusedName, 0, true, plain)
	return j.home.Put(ctx, unusedName, bytes.NewReader(sealed), int64(len(sealed)))
}
