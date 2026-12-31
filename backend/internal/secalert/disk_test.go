package secalert_test

import (
	"context"
	"errors"
	"fmt"
	"testing"
	"time"

	"avikeep/internal/db"
	"avikeep/internal/secalert"
	"avikeep/internal/storage"
)

func TestDisk(t *testing.T) {
	const g = 1 << 30
	files, backups := storage.Space{Total: 100 * g, Free: 50 * g}, storage.Space{Total: 1000 * g, Free: 500 * g}
	known, over, broken := true, 0, false
	var said []string
	d := &secalert.Disk{
		Places: []secalert.DiskPlace{
			{Name: "files", Space: func() (storage.Space, bool) { return files, true }},
			{Name: "backups", Space: func() (storage.Space, bool) { return backups, known }},
		},
		Raise: func(_ context.Context, ev db.AlertEvent) {
			said = append(said, fmt.Sprint(ev.Severity, " ", ev.Metadata["place"], " ", ev.Metadata["free_bytes"].(uint64)/g))
			if ev.Category != secalert.DiskSpace {
				t.Errorf("category %s", ev.Category)
			}
		},
		Over: func(context.Context) error {
			if broken {
				return errors.New("no database")
			}
			over++
			return nil
		},
	}
	now := time.Now()
	look := func(what string, after time.Duration, wantOver int, want ...string) {
		t.Helper()
		said, now = nil, now.Add(after)
		d.Look(context.Background(), now)
		if fmt.Sprint(said) != fmt.Sprint(want) || over != wantOver {
			t.Errorf("%s: said %v, closed %d times; want %v and %d", what, said, over, want, wantOver)
		}
	}
	// An alert from before the last start may be open.
	look("enough room", time.Minute, 1)
	look("still", time.Minute, 1)
	files.Free = 14 * g
	look("less", time.Minute, 1, "medium files 14")
	look("a minute later", time.Minute, 1)
	files.Free = 9 * g
	look("even less", time.Minute, 1, "high files 9")
	backups.Free = 4 * g
	look("the other disk is worse", time.Minute, 1, "critical backups 4")
	backups.Free = 6 * g
	look("a little better", time.Minute, 1)
	look("hours later", 6*time.Hour, 1, "high backups 6")
	files.Free, backups.Free = 40*g, 17*g
	look("better, but not much", time.Minute, 1)
	backups.Free = 20 * g
	broken = true
	look("the alert cannot be closed", time.Minute, 1)
	broken = false
	look("tried again", time.Minute, 2)
	known, backups.Free = false, 0
	look("nobody knows", time.Minute, 2)
	files.Free = 1 * g
	look("full at once", time.Minute, 2, "critical files 1")
}
