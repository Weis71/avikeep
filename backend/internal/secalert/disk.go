package secalert

import (
	"context"
	"log"
	"math"
	"slices"
	"time"

	"avikeep/internal/db"
	"avikeep/internal/storage"
)

// Disk watches the room on the disks this server writes to. When one is full,
// uploads stop first; if it goes on, the database does.
type Disk struct {
	// Places are the folders to look at.
	Places []DiskPlace
	Raise  Raise
	// Over closes the alert.
	Over func(context.Context) error

	told   string // the severity somebody was told last, "" when all is well
	toldAt time.Time
	calm   bool // the alert is closed
}

// DiskPlace is a folder on a disk.
type DiskPlace struct {
	// Name is "files" or "backups". The browser has words for both.
	Name string
	// Space says how much room there is, if anybody can tell.
	Space func() (storage.Space, bool)
}

var severities = []string{"", "low", "medium", "high", "critical"}

func worse(a, b string) bool { return slices.Index(severities, a) > slices.Index(severities, b) }

// Look is called every minute.
func (d *Disk) Look(ctx context.Context, now time.Time) {
	var worst, name string
	var room storage.Space
	left := math.Inf(1) // how many times the reserve is free
	enough := true
	for _, p := range d.Places {
		s, ok := p.Space()
		if !ok {
			continue
		}
		if n := float64(s.Free) / float64(s.Reserve()); n < left {
			worst, name, room, left = s.Shortage(), p.Name, s, n
		}
		// The alert ends a good way behind the point where it began. Otherwise it
		// would come and go with every file.
		enough = enough && s.Free >= 4*s.Reserve()
	}
	switch {
	case worse(worst, d.told), worst != "" && now.Sub(d.toldAt) >= 6*time.Hour:
		d.Raise(ctx, db.AlertEvent{Severity: worst, Category: DiskSpace,
			Metadata: map[string]any{"place": name, "free_bytes": room.Free, "total_bytes": room.Total}})
		d.told, d.toldAt, d.calm = worst, now, false
	case worst == "" && enough && !d.calm:
		if err := d.Over(ctx); err != nil {
			log.Printf("[alerts] could not close the alert about the disk: %v", err)
			return
		}
		d.told, d.calm = "", true
	}
}
