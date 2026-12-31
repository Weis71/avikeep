package backup

import (
	"context"
	"errors"
	"log"
	"slices"
	"sync"
	"time"

	"github.com/google/uuid"

	"avikeep/internal/blob"
	"avikeep/internal/db"
	"avikeep/internal/secalert"
	"avikeep/internal/storage"
)

// ContentReport is what a look at the stored files found.
type ContentReport struct {
	Blobs   int
	Bytes   int64
	Damaged []uuid.UUID
	// Lost is what of it is still damaged: no backup has it, or nobody asked for
	// a repair.
	Lost []uuid.UUID
}

// CheckContent reads stored content and looks whether it is complete and
// unchanged. Only blobs that choose accepts are read. What is damaged is
// brought back from the backups when repair is set, and the administrators are
// told about it. Progress may be nil.
func (s *Service) CheckContent(ctx context.Context, choose func(uuid.UUID) bool, repair bool, progress func(done, all int)) (*ContentReport, error) {
	var todo []blob.Info
	if err := s.db.EachBlob(ctx, func(b blob.Info) error {
		if choose(b.ID) {
			todo = append(todo, b)
		}
		return nil
	}); err != nil {
		return nil, err
	}
	r, err := s.inspect(ctx, todo, repair, progress)
	if repair && r != nil && len(r.Damaged) > 0 {
		s.tellDamage(ctx, "check", r.Damaged, r.Lost)
	}
	return r, err
}

func (s *Service) inspect(ctx context.Context, todo []blob.Info, repair bool, progress func(done, all int)) (*ContentReport, error) {
	r := &ContentReport{}
	var mu sync.Mutex
	if err := parallel(ctx, todo, func(ctx context.Context, b blob.Info) error {
		err := look(ctx, s.blobs, b)
		bad := errors.As(err, new(damage))
		if err != nil && !bad {
			return err
		}
		if bad {
			// Deleted while we were reading?
			still, err := s.db.GetBlobs(ctx, []uuid.UUID{b.ID})
			if err != nil {
				return err
			}
			bad = len(still) > 0
		}
		mu.Lock()
		defer mu.Unlock()
		r.Blobs++
		r.Bytes += b.Size
		if bad {
			r.Damaged = append(r.Damaged, b.ID)
		}
		if progress != nil {
			progress(r.Blobs, len(todo))
		}
		return nil
	}); err != nil {
		return nil, err
	}
	r.Lost = r.Damaged
	if repair && len(r.Damaged) > 0 {
		repaired, err := s.repair(ctx, r.Damaged)
		r.Lost = slices.DeleteFunc(slices.Clone(r.Damaged), func(id uuid.UUID) bool { return slices.Contains(repaired, id) })
		return r, err
	}
	return r, nil
}

// repair replaces damaged content with the copy in the backups. That copy is
// checked like everything else, so nothing wrong can come from there.
func (s *Service) repair(ctx context.Context, ids []uuid.UUID) (repaired []uuid.UUID, err error) {
	place, err := s.open()
	if err != nil {
		return nil, err
	}
	defer closePlace(place)
	server, err := s.db.ServerID(ctx)
	if err != nil {
		return nil, err
	}
	blobs, err := s.db.GetBlobs(ctx, ids)
	if err != nil {
		return nil, err
	}
	from := blob.NewStore(storage.Under(place, server.String()), s.db.Ring)
	for _, b := range blobs {
		err := transfer(ctx, from, s.blobs, b)
		if errors.As(err, new(damage)) {
			continue // no backup has it
		}
		if err != nil {
			return repaired, err
		}
		repaired = append(repaired, b.ID)
	}
	return repaired, nil
}

// Heal looks at content that somebody could not read, in the background: it is
// brought back from the backups if they have it, and the administrators are
// told.
func (s *Service) Heal(id uuid.UUID) {
	s.running.Go(func() {
		s.healing.Lock() // one after the other: a broken disk breaks many at once
		defer s.healing.Unlock()
		blobs, err := s.db.GetBlobs(s.background, []uuid.UUID{id})
		if err != nil || len(blobs) == 0 {
			return // the reader has said it in the log
		}
		r, err := s.inspect(s.background, blobs, true, nil)
		if err != nil {
			log.Printf("[content] could not repair blob %s: %v", id, err)
		}
		if r != nil && len(r.Damaged) > 0 {
			s.tellDamage(s.background, "reader", r.Damaged, r.Lost)
		}
	})
}

// CheckSome looks at a part of all content, another one every day, so that
// everything is looked at once a month: a disk that begins to fail is noticed
// while the backups still have what it loses. An object store looks after its
// content itself, so nothing is fetched from one.
func (s *Service) CheckSome(ctx context.Context, day time.Time) error {
	if _, ok := s.blobs.Objects().(storage.Spacer); !ok {
		return nil
	}
	_, err := s.CheckContent(ctx, func(id uuid.UUID) bool { return itsTurn(id, day) }, true, nil)
	return err
}

// itsTurn picks a thirtieth of all content for each day.
func itsTurn(id uuid.UUID, day time.Time) bool {
	const parts = 30
	return int64(id[15]%parts) == day.Unix()/86400%parts
}

// tellDamage tells the administrators which files were damaged, and whether
// they are back.
func (s *Service) tellDamage(ctx context.Context, foundBy string, damaged, lost []uuid.UUID) {
	log.Printf("[content] %d files are damaged, %d of them for good (found by: %s)", len(damaged), len(lost), foundBy)
	severity, about := "high", damaged
	if len(lost) > 0 {
		severity, about = "critical", lost
	}
	s.raise(ctx, db.AlertEvent{Severity: severity, Category: secalert.StorageDamaged,
		Metadata: map[string]any{"found_by": foundBy, "number": len(damaged), "lost": len(lost), "files": s.names(ctx, about)}})
}

// names says for people which files some content belongs to, at most ten.
func (s *Service) names(ctx context.Context, content []uuid.UUID) []string {
	names := []string{}
	uses, err := s.db.BlobUses(ctx, content)
	if err != nil {
		log.Printf("[content] could not find out which files they are: %v", err)
	}
	for _, u := range uses[:min(len(uses), 10)] {
		names = append(names, NameOf(u))
	}
	return names
}

// NameOf describes a file in a few words: "file report.txt (mia@example.com)".
func NameOf(u db.BlobUse) string {
	name := u.What
	if u.Name != "" {
		name += " " + u.Name
	}
	return name + " (" + u.Where + ")"
}

// Unused is what the storage has although no file needs it.
type Unused struct {
	Blobs int
	Bytes int64
}

// FindUnused looks for stored content that belongs to nothing, for example
// because the database was restored to an earlier day. With remove it goes.
func (s *Service) FindUnused(ctx context.Context, remove bool) (u Unused, err error) {
	// On an empty server everything would look unused: its database is about to
	// be restored.
	if used, err := s.db.HasAnyUser(ctx); err != nil || !used {
		return u, errors.Join(err, errors.New("this server has no accounts, so nothing can be said about its files"))
	}
	// What is listed first and unknown to the database afterwards belongs to
	// nothing: content is known before its first byte is stored.
	have, err := inventory(ctx, s.blobs.Objects())
	if err != nil {
		return u, err
	}
	ids := make([]uuid.UUID, 0, len(have))
	for id := range have {
		ids = append(ids, id)
	}
	for len(ids) > 0 {
		some := ids[:min(len(ids), 5000)]
		ids = ids[len(some):]
		unknown, err := s.db.UnknownBlobs(ctx, some)
		if err != nil {
			return u, err
		}
		for _, id := range unknown {
			if remove {
				if err := removeBlob(ctx, s.blobs.Objects(), id, have[id]); err != nil {
					return u, err
				}
			}
			u.Blobs++
			u.Bytes += have[id].bytes
		}
	}
	return u, nil
}
