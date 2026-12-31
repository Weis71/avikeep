package main

import (
	"context"
	"fmt"
	"io"
	"net/http"
	"strings"
	"time"

	"avikeep/internal/config"
	"avikeep/internal/db"
	"avikeep/internal/secalert"
	"avikeep/internal/servicestatus"
	"avikeep/internal/storage"
)

// statusChecks lists what the status page checks, in the order it shows them.
// Each is a real request, with a time after which it counts as failed and one
// after which it counts as slow.
func statusChecks(cfg *config.Config, database *db.DB, files storage.Store) []servicestatus.Check {
	checks := []servicestatus.Check{
		{ID: "database", Timeout: 3 * time.Second, SlowAfter: 750 * time.Millisecond, Probe: func(ctx context.Context) error { return database.Pool.Ping(ctx) }},
		// Writes something small, reads it back and removes it.
		{ID: "storage", Timeout: 8 * time.Second, SlowAfter: 2500 * time.Millisecond, Probe: files.Check},
	}
	if !cfg.OnlyOffice.Enabled() {
		return checks
	}
	url := strings.TrimRight(cfg.OnlyOffice.InternalURL, "/") + "/healthcheck"
	return append(checks, servicestatus.Check{ID: "office", Timeout: 5 * time.Second, SlowAfter: 3 * time.Second, Probe: func(ctx context.Context) error {
		req, err := http.NewRequestWithContext(ctx, http.MethodGet, url, nil)
		if err != nil {
			return err
		}
		res, err := http.DefaultClient.Do(req)
		if err != nil {
			return err
		}
		defer res.Body.Close()
		body, _ := io.ReadAll(io.LimitReader(res.Body, 64))
		if res.StatusCode != http.StatusOK || strings.TrimSpace(string(body)) != "true" {
			return fmt.Errorf("the office server answered %d %q", res.StatusCode, body)
		}
		return nil
	}})
}

// recorder writes every round of checks down for the status page, and lets
// somebody know when something stays away.
type recorder struct {
	*db.DB
	components *secalert.Components
}

func (b *base) recorder(raise secalert.Raise) recorder {
	return recorder{b.db, &secalert.Components{Raise: raise, Over: func(ctx context.Context) error { return b.db.CloseAlerts(ctx, secalert.ComponentDown) }}}
}

func (r recorder) RecordHealthSamples(ctx context.Context, round []db.HealthSample) error {
	r.components.Look(ctx, time.Now(), round)
	return r.DB.RecordHealthSamples(ctx, round)
}
