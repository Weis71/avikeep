package backup

import (
	"context"
	"errors"
	"fmt"
	"io"
	"log"
	"maps"
	"math/rand/v2"
	"slices"
	"sync"
	"time"

	"github.com/google/uuid"

	"avikeep/internal/blob"
	"avikeep/internal/db"
	"avikeep/internal/secalert"
	"avikeep/internal/storage"
)

// Who starts a backup.
const (
	BySchedule      = "schedule"
	ByAdministrator = "administrator"
	ByCommand       = "command"
)

// Service makes the backups of a server.
type Service struct {
	db      *db.DB
	blobs   *blob.Store
	open    func() (storage.Store, error)
	address string // of the database
	version string
	raise   func(context.Context, db.AlertEvent)
	now     func() time.Time // the tests let days go by
	samples int

	background context.Context
	stop       context.CancelFunc
	running    sync.WaitGroup

	healing sync.Mutex

	mu   sync.Mutex
	told time.Time // when somebody was last told that the last backup is too old
}

// Options is what a Service needs.
type Options struct {
	DB    *db.DB
	Blobs *blob.Store
	// Place opens the place where backups are kept. It is opened for every run:
	// a disk may have been plugged in, or mounted over its folder, since.
	Place func() (storage.Store, error)
	// Database is the address of the database, for PostgreSQL's programs.
	Database string
	Version  string
	// Raise tells the administrators; it may be nil.
	Raise func(context.Context, db.AlertEvent)
}

// New returns a Service. Close it before the database.
func New(o Options) *Service {
	s := &Service{db: o.DB, blobs: o.Blobs, open: o.Place, address: o.Database, version: o.Version, raise: o.Raise, now: time.Now, samples: samples}
	if s.raise == nil {
		s.raise = func(context.Context, db.AlertEvent) {}
	}
	s.background, s.stop = context.WithCancel(context.Background())
	return s
}

// Close stops a backup that is being made and waits until it has stopped. The
// next one begins where it left off.
func (s *Service) Close() {
	s.stop()
	s.running.Wait()
}

// Failure is why no backup was made. The reason is one word, for which the
// browser has a sentence in every language.
type Failure struct {
	Reason string
	Err    error
}

func (f *Failure) Error() string { return f.Err.Error() }
func (f *Failure) Unwrap() error { return f.Err }

// Reasons.
const (
	badPlace    = "place"       // the place for backups cannot be used
	otherPlace  = "other_place" // it is not where the earlier backups are
	noSpace     = "no_space"    // there is not enough room
	badDatabase = "database"    // the database could not be copied
	badStorage  = "storage"     // the server's own files could not be read
	notRight    = "check"       // what was read back is not what was written
	interrupted = "interrupted" // the server stopped
	other       = "error"
)

func fail(reason string, err error) error {
	if err == nil {
		return nil
	}
	return &Failure{reason, err}
}

// writing explains an error of the place.
func writing(err error) error {
	switch f := (*Failure)(nil); {
	case err == nil || errors.As(err, &f):
		return err
	case errors.Is(err, storage.ErrFull):
		return fail(noSpace, errors.New("there is not enough room at the place for backups"))
	}
	return fail(badPlace, err)
}

func reasonOf(err error) string {
	if f := (*Failure)(nil); errors.As(err, &f) {
		return f.Reason
	}
	return other
}

// Run makes a backup now. who asked for it, or nobody did. With anew, a place
// without the earlier backups is taken as the new one; otherwise it is a sign
// that a disk is not mounted.
func (s *Service) Run(ctx context.Context, who db.Actor, by string, anew bool) error {
	j, err := s.begin(ctx, who, by, anew)
	if err != nil {
		return err
	}
	return j.run(ctx)
}

// Start is Run in the background. It fails at once when a backup is being made.
func (s *Service) Start(ctx context.Context, who db.Actor, by string, anew bool) error {
	j, err := s.begin(ctx, who, by, anew)
	if err != nil {
		return err
	}
	s.running.Go(func() { _ = j.run(s.background) })
	return nil
}

func (s *Service) begin(ctx context.Context, who db.Actor, by string, anew bool) (*job, error) {
	lock, err := s.db.LockBackups(ctx)
	if err != nil {
		return nil, err
	}
	now := s.now()
	j := &job{Service: s, lock: lock, name: newName(now), at: now, by: by, anew: anew}
	if j.id, err = s.db.StartServerBackup(ctx, who, by, j.name, anew); err != nil {
		lock.Release()
		return nil, err
	}
	return j, nil
}

func (j *job) run(ctx context.Context) error {
	defer j.lock.Release()
	watched, unwatch := context.WithCancel(ctx)
	go j.report(watched)
	err := j.make(ctx)
	unwatch()

	// How it ended is written down even when the server is being stopped.
	after, cancel := context.WithTimeout(context.WithoutCancel(ctx), 30*time.Second)
	defer cancel()
	reason, problem := "", ""
	switch {
	case err != nil && ctx.Err() != nil:
		reason = interrupted
	case err != nil:
		reason, problem = reasonOf(err), err.Error()
	case j.untidy != nil:
		problem = j.untidy.Error()
	}
	n := j.numbers()
	if perr := j.db.BackupProgress(after, j.id, n); perr != nil {
		log.Printf("[backup] could not note the numbers of %s: %v", j.name, perr)
	}
	if ferr := j.db.FinishServerBackup(after, j.id, reason, problem); ferr != nil {
		log.Printf("[backup] could not note how %s ended: %v", j.name, ferr)
	}
	took := j.now().Sub(j.at).Round(time.Second)
	if err != nil {
		log.Printf("[backup] %s was not made (%s, after %s): %v", j.name, reason, took, err)
		if j.by == BySchedule && reason != interrupted {
			j.failedAgain(after, reason)
		}
		return err
	}
	log.Printf("[backup] %s: %d MiB of database, %d files with %d MiB, of them %d new with %d MiB, in %s",
		j.name, n.DatabaseBytes>>20, n.Blobs, n.BlobBytes>>20, n.NewBlobs, n.NewBytes>>20, took)
	if problem != "" {
		log.Printf("[backup] it is complete, but tidying up failed: %s", problem)
	}
	if len(j.damaged) > 0 { // it was new, so no earlier backup has it
		lost := slices.Collect(maps.Keys(j.damaged))
		j.tellDamage(after, "backup", lost, lost)
	}
	if len(j.renewed) > 0 {
		j.raise(after, db.AlertEvent{Severity: "high", Category: secalert.BackupDamaged,
			Metadata: map[string]any{"number": len(j.renewed), "files": j.names(after, j.renewed)}})
	}
	if err := j.db.CloseAlerts(after, secalert.BackupFailed); err != nil {
		log.Printf("[backup] could not close the alert: %v", err)
	}
	return nil
}

// failedAgain tells the administrators when a scheduled backup failed twice in
// a row: the first time may be a network that was away for a minute.
func (s *Service) failedAgain(ctx context.Context, reason string) {
	runs, err := s.db.ListServerBackups(ctx, 2)
	if err != nil || len(runs) < 2 || runs[1].State != "failed" {
		return
	}
	s.raise(ctx, db.AlertEvent{Severity: "high", Category: secalert.BackupFailed, Metadata: map[string]any{"reason": reason}})
}

// Tick is called every minute. It starts the scheduled backup when its turn has
// come, and tells the administrators when the last good one is too old.
func (s *Service) Tick(ctx context.Context, now time.Time) error {
	set, err := s.db.GetSettings(ctx)
	if err != nil || !set.BackupsOn {
		return err
	}
	h, err := s.db.GetBackupHealth(ctx, lastTurn(now.UTC(), set.BackupHour))
	if err != nil || h.Since == nil {
		return err // without an account there is nothing to keep
	}
	last := *h.Since
	if h.LastGood != nil && h.LastGood.After(last) {
		last = *h.LastGood
	}
	if severity := overdue(now, last); severity != "" && s.mayTell(now) {
		days := int(now.Sub(last).Hours() / 24)
		s.raise(ctx, db.AlertEvent{Severity: severity, Category: secalert.BackupFailed, Metadata: map[string]any{"reason": "overdue", "days": days}})
	}
	runs := make([]run, len(h.Runs))
	for i, r := range h.Runs {
		runs[i] = run{started: r.StartedAt, failed: r.State == "failed"}
		if r.FinishedAt != nil {
			runs[i].ended = *r.FinishedAt
		}
	}
	if !due(now, set.BackupHour, runs) {
		return nil
	}
	if err := s.Start(ctx, db.Actor{}, BySchedule, false); !errors.Is(err, db.ErrBackupRunning) {
		return err
	}
	return nil
}

// mayTell lets the same news through a few times a day only.
func (s *Service) mayTell(now time.Time) bool {
	s.mu.Lock()
	defer s.mu.Unlock()
	if now.Sub(s.told) < 6*time.Hour {
		return false
	}
	s.told = now
	return true
}

// ── The key ─────────────────────────────────────────────────────────────────

// Keys returns every key the server has, the one in use first. The first one is
// made when it is needed.
func (s *Service) Keys(ctx context.Context) ([]Key, []db.BackupKey, error) {
	for {
		rows, err := s.db.BackupKeys(ctx)
		if err != nil {
			return nil, nil, err
		}
		if len(rows) == 0 {
			k := NewKey()
			if err := s.db.AddBackupKey(ctx, db.Actor{}, k.Mark(), k.Code(), true); err != nil {
				return nil, nil, err
			}
			continue
		}
		keys := make([]Key, len(rows))
		for i, r := range rows {
			if keys[i], err = ParseKey(r.Code); err != nil {
				return nil, nil, fmt.Errorf("the stored backup key %s: %w", r.Mark, err)
			}
		}
		return keys, rows, nil
	}
}

// ChangeKey puts a new key in use, for the backups from now on. Earlier ones
// still need the key they were made with.
func (s *Service) ChangeKey(ctx context.Context, who db.Actor) (Key, error) {
	k := NewKey()
	return k, s.db.AddBackupKey(ctx, who, k.Mark(), k.Code(), false)
}

// ── The place, for people ───────────────────────────────────────────────────

// PlaceInfo describes where backups go.
type PlaceInfo struct {
	Name string         `json:"name"`
	Path string         `json:"path"` // of a folder on this server
	Disk *storage.Space `json:"disk"`
	// SameDisk: the backups are on the disk they are to protect from.
	SameDisk bool `json:"same_disk"`
	// Problem is empty when the place can be used.
	Problem string `json:"problem"`
}

// Place looks at the place, without writing anything.
func (s *Service) Place() PlaceInfo {
	p, err := s.open()
	if err != nil {
		return PlaceInfo{Problem: err.Error()}
	}
	defer closePlace(p)
	info := PlaceInfo{Name: p.Name(), SameDisk: storage.SameDisk(p, s.blobs.Objects())}
	if d, ok := p.(*storage.Disk); ok {
		info.Name, info.Path = "", d.Path()
	}
	if d, ok := p.(storage.Spacer); ok {
		if room, err := d.Space(); err == nil {
			info.Disk = &room
		}
	}
	return info
}

func closePlace(p storage.Store) {
	if c, ok := p.(io.Closer); ok {
		_ = c.Close()
	}
}

// pick returns at most n of the entries, chosen at random.
func pick(entries []entry, n int) []uuid.UUID {
	out := make([]uuid.UUID, 0, n)
	for _, i := range rand.Perm(len(entries)) {
		if len(out) == n {
			break
		}
		out = append(out, entries[i].id)
	}
	return out
}
