package secalert_test

import (
	"context"
	"errors"
	"fmt"
	"testing"
	"time"

	"avikeep/internal/db"
	"avikeep/internal/secalert"
	"avikeep/internal/servicestatus"
)

func TestComponents(t *testing.T) {
	var said []string
	over, broken := 0, false
	c := &secalert.Components{
		Raise: func(_ context.Context, ev db.AlertEvent) {
			said = append(said, fmt.Sprint(ev.Severity, " ", ev.Metadata["components"]))
			if ev.Category != secalert.ComponentDown {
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
	round := func(what, database, storage, office string, wantOver int, want ...string) {
		t.Helper()
		said, now = nil, now.Add(5*time.Minute)
		c.Look(context.Background(), now, []db.HealthSample{{Component: "database", Status: database}, {Component: "storage", Status: storage}, {Component: "office", Status: office}})
		if fmt.Sprint(said) != fmt.Sprint(want) || over != wantOver {
			t.Errorf("%s: said %v, closed %d times; want %v and %d", what, said, over, want, wantOver)
		}
	}
	const good, slow, out = servicestatus.Operational, servicestatus.Degraded, servicestatus.Outage
	round("after a start, an old alert may be open", good, good, good, 1)
	round("all is well", good, good, slow, 1)
	round("away for a moment", good, good, out, 1)
	round("and back", good, good, good, 1)
	round("away", good, good, out, 1)
	round("still away", good, good, out, 1, "high [office]")
	round("nobody is told twice", good, out, out, 1)
	round("something else as well", good, out, out, 1, "critical [office storage]")
	round("one is back", good, good, out, 1, "high [office]")
	broken = true
	round("all are back, but the database", good, good, good, 1)
	broken = false
	round("now it can be said", good, good, good, 2)
	round("once is enough", good, good, good, 2)

	round("away", good, out, good, 2)
	round("still away", good, out, good, 2, "critical [storage]")
	now = now.Add(6 * time.Hour)
	round("a reminder", good, out, good, 2, "critical [storage]")
}
