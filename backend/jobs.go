package main

import (
	"context"
	"fmt"
	"io"
	"log"
	"runtime/debug"
	"sync/atomic"
	"time"

	"avikeep/internal/api"
	"avikeep/internal/db"
	"avikeep/internal/geoip"
	"avikeep/internal/secalert"
	"avikeep/internal/security"
	"avikeep/internal/storage"
)

// job is something the server does by itself, again and again. Every one of
// them can be interrupted at any moment, and missing one changes nothing about
// what is allowed: that is decided when it is asked for.
type job struct {
	name  string
	first time.Duration // after the start
	every time.Duration // after the last one ended
	most  time.Duration // how long one may take
	do    func(context.Context) error
}

// repeat does it until ctx ends. A failure is written down, and the next turn
// is the next try.
func (j job) repeat(ctx context.Context) {
	timer := time.NewTimer(j.first)
	defer timer.Stop()
	for {
		select {
		case <-ctx.Done():
			return
		case <-timer.C:
		}
		if err := j.once(ctx); err != nil && ctx.Err() == nil {
			log.Printf("[jobs] %s: %v", j.name, err)
		}
		timer.Reset(j.every)
	}
}

func (j job) once(ctx context.Context) (err error) {
	ctx, cancel := context.WithTimeout(ctx, j.most)
	defer cancel()
	defer func() {
		if p := recover(); p != nil { // one broken job must not end the server
			err = fmt.Errorf("it panicked: %v\n%s", p, debug.Stack())
		}
	}()
	return j.do(ctx)
}

func (b *base) jobs(h *api.Handler, where *places) []job {
	const minute, hour, day = time.Minute, time.Hour, 24 * time.Hour
	d := b.db
	disks := b.disks(h.Raise)
	return []job{
		{"reading the settings", 0, minute, minute, func(ctx context.Context) error {
			s, err := d.GetSettings(ctx)
			if err == nil {
				where.set(*s)
			}
			return err
		}},
		{"looking for attacks", 30 * time.Second, 30 * time.Second, minute, func(ctx context.Context) error {
			secalert.Run(ctx, d, h.Guard, h.Raise)
			return nil
		}},
		{"watching the disks", 5 * time.Second, minute, minute, func(ctx context.Context) error {
			disks.Look(ctx, time.Now())
			return nil
		}},
		{"making backups", minute, minute, minute, func(ctx context.Context) error {
			return h.Backups.Tick(ctx, time.Now())
		}},
		{"forgetting old limits", minute, minute, minute, func(ctx context.Context) error {
			_, _, err := d.PruneLimitState(ctx, security.CounterTTL)
			return err
		}},

		{"ending sessions", minute, 10 * minute, minute, func(ctx context.Context) error {
			_, err := d.DeleteExpiredSessions(ctx)
			return err
		}},
		{"tidying up Vaults", 2 * minute, 10 * minute, minute, d.DeleteVaultLeftovers},
		{"asking for new keys of confidential spaces", 2 * minute, 2 * minute, minute, h.TellRenewals},
		{"tidying up documents", 3 * minute, hour, 5 * minute, d.TidyWorkspace},
		{"forgetting unconfirmed addresses", 3 * minute, hour, minute, func(ctx context.Context) error {
			_, err := d.DeleteExpiredEmailChanges(ctx)
			return err
		}},

		// What nobody needs any more leaves in three steps: out of the database,
		// into a queue, and off the disk.
		{"emptying the trash", 2 * minute, 10 * minute, hour, func(ctx context.Context) error {
			const some = 200
			for {
				if n, err := d.PurgeOldTrash(ctx, some); err != nil || n < some {
					return err
				}
			}
		}},
		{"ending abandoned uploads", 4 * minute, hour, 10 * minute, func(ctx context.Context) error {
			_, err := d.DeleteIdleUploads(ctx, day)
			return err
		}},
		{"removing abandoned backup packs", 5 * minute, hour, 10 * minute, func(ctx context.Context) error {
			freed, err := d.DeleteAbandonedBackupPacks(ctx, api.BackupPacksKept)
			if freed > 0 {
				log.Printf("[jobs] folder backups that were never finished gave back %d MiB", freed>>20)
			}
			return err
		}},
		{"looking for content without an owner", 6 * minute, hour, 10 * minute, func(ctx context.Context) error {
			_, err := d.DeleteUnusedBlobs(ctx, day)
			return err
		}},
		{"removing deleted content", minute, minute, hour, func(ctx context.Context) error {
			const some = 100
			for {
				done, failed, err := d.RemoveDeletedBlobs(ctx, some, func(x db.BlobDeletion) error { return b.blobs.Delete(ctx, x.ID, x.Chunks) })
				if failed > 0 {
					log.Printf("[jobs] %d deleted files could not be removed from the storage; tried again later", failed)
				}
				if err != nil || done+failed < some {
					return err
				}
			}
		}},

		{"checking the audit log", 10 * minute, day, 3 * hour, func(ctx context.Context) error {
			h.CheckAuditLog(ctx)
			return nil
		}},
		{"forgetting old audit entries", 15 * minute, day, hour, func(ctx context.Context) error {
			n, err := d.PruneAudit(ctx)
			if n > 0 {
				log.Printf("[audit] %d entries were older than the company keeps them", n)
			}
			if err != nil {
				return err
			}
			return d.TidyVaultSpaces(ctx)
		}},
		{"checking the used space", 20 * minute, day, hour, func(ctx context.Context) error {
			wrong, err := d.CheckUsage(ctx)
			if wrong > 0 {
				log.Printf("[jobs] the used space of %d spaces was wrong and is right again; please report this", wrong)
			}
			return err
		}},
		{"checking stored files", 30 * minute, day, 12 * hour, func(ctx context.Context) error {
			return h.Backups.CheckSome(ctx, time.Now())
		}},
	}
}

// disks watches the room for files and for backups, and on the disk of the
// server itself, where the database usually is.
func (b *base) disks(raise secalert.Raise) *secalert.Disk {
	room := func(s storage.Store) (storage.Space, bool) {
		if disk, ok := s.(storage.Spacer); ok {
			if r, err := disk.Space(); err == nil {
				return r, true
			}
		}
		return storage.Space{}, false
	}
	w := &secalert.Disk{Raise: raise, Over: func(ctx context.Context) error { return b.db.CloseAlerts(ctx, secalert.DiskSpace) }}
	w.Places = []secalert.DiskPlace{
		{Name: "files", Space: func() (storage.Space, bool) { return room(b.objects) }},
		{Name: "server", Space: func() (storage.Space, bool) {
			r, err := storage.RoomAt("/")
			return r, err == nil
		}},
	}
	if b.cfg.Backup.Provider == "local" {
		w.Places = append(w.Places, secalert.DiskPlace{Name: "backups", Space: func() (storage.Space, bool) {
			p, err := b.place() // opened every time: it may have been mounted since
			if err != nil {
				return storage.Space{}, false
			}
			if c, ok := p.(io.Closer); ok {
				defer c.Close()
			}
			return room(p)
		}})
	}
	return w
}

// places says roughly where an address is, while the company wants to know.
type places struct {
	file *geoip.Resolver
	on   atomic.Bool
}

func newPlaces(path string) *places { return &places{file: geoip.Open(path)} }

func (p *places) of(ip string) string {
	if !p.on.Load() {
		return ""
	}
	where, _ := p.file.Lookup(ip)
	return where
}

func (p *places) set(s db.Settings) { p.on.Store(s.Geolocation) }
func (p *places) close()            { p.file.Close() }
