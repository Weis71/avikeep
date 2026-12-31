package secalert

import (
	"context"
	"log"
	"slices"
	"time"

	"avikeep/internal/db"
	"avikeep/internal/servicestatus"
)

// Components tells when something this server depends on stays away. It sees
// every round of checks (internal/servicestatus) and speaks up at the second
// one without an answer.
//
// It cannot tell about a database that is away, because that is where the
// alert would be written, and nothing can tell about a server that is down
// except another machine: SELF-HOSTING.md says how to watch /api/health.
type Components struct {
	Raise Raise
	// Over closes the alert.
	Over func(context.Context) error

	missed map[string]int // rounds in a row without an answer
	told   []string       // what somebody was told about last
	toldAt time.Time
	calm   bool // the alert is closed
}

// Look takes the results of a round.
func (c *Components) Look(ctx context.Context, now time.Time, round []db.HealthSample) {
	if c.missed == nil {
		c.missed = map[string]int{}
	}
	away := []string{}
	for _, s := range round {
		if s.Status != servicestatus.Outage {
			c.missed[s.Component] = 0
			continue
		}
		if c.missed[s.Component]++; c.missed[s.Component] >= 2 {
			away = append(away, s.Component)
		}
	}
	slices.Sort(away)
	switch {
	case len(away) > 0:
		if slices.Equal(away, c.told) && now.Sub(c.toldAt) < 6*time.Hour {
			return
		}
		severity := "critical"
		if slices.Equal(away, []string{"office"}) {
			severity = "high" // only documents that several people edit need it
		}
		c.Raise(ctx, db.AlertEvent{Severity: severity, Category: ComponentDown, Metadata: map[string]any{"components": away}})
		c.told, c.toldAt, c.calm = away, now, false
	case !c.calm:
		if err := c.Over(ctx); err != nil {
			log.Printf("[alerts] could not close the alert about what did not answer: %v", err)
			return
		}
		c.told, c.calm = nil, true
	}
}
