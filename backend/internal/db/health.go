package db

// The service health samples the status page draws its history from.

import (
	"context"
	"time"
)

// HealthSample is one component's result from one round of checks.
type HealthSample struct {
	Component string
	Status    string
	LatencyMS int
	CheckedAt time.Time
}

// RecordHealthSamples stores one round of checks in a single statement.
func (d *DB) RecordHealthSamples(ctx context.Context, samples []HealthSample) error {
	if len(samples) == 0 {
		return nil
	}
	components := make([]string, len(samples))
	statuses := make([]string, len(samples))
	latencies := make([]int32, len(samples))
	times := make([]time.Time, len(samples))
	for i, s := range samples {
		components[i], statuses[i], latencies[i], times[i] = s.Component, s.Status, int32(s.LatencyMS), s.CheckedAt
	}
	_, err := d.Pool.Exec(ctx, `
		INSERT INTO service_health_samples (component, status, latency_ms, checked_at)
		SELECT * FROM unnest($1::text[], $2::text[], $3::int[], $4::timestamptz[])`,
		components, statuses, latencies, times)
	return err
}

// HealthDay is one component's checks on one UTC day.
type HealthDay struct {
	Component string
	Day       time.Time // midnight UTC
	Total     int
	OK        int
	Degraded  int
	Outage    int
}

// HealthHistory returns per-day counts since the given time, and the time of
// the first sample ever recorded (nil before the first check has run), which
// is where "no data" ends and measured days begin.
func (d *DB) HealthHistory(ctx context.Context, since time.Time) ([]HealthDay, *time.Time, error) {
	var first *time.Time
	if err := d.Pool.QueryRow(ctx, `SELECT MIN(checked_at) FROM service_health_samples`).Scan(&first); err != nil {
		return nil, nil, err
	}
	rows, err := d.Pool.Query(ctx, `
		SELECT component,
		       date_trunc('day', checked_at AT TIME ZONE 'UTC') AS day,
		       COUNT(*),
		       COUNT(*) FILTER (WHERE status = 'operational'),
		       COUNT(*) FILTER (WHERE status = 'degraded'),
		       COUNT(*) FILTER (WHERE status = 'outage')
		  FROM service_health_samples
		 WHERE checked_at >= $1
		 GROUP BY component, day
		 ORDER BY component, day`, since)
	if err != nil {
		return nil, nil, err
	}
	defer rows.Close()
	var days []HealthDay
	for rows.Next() {
		var h HealthDay
		if err := rows.Scan(&h.Component, &h.Day, &h.Total, &h.OK, &h.Degraded, &h.Outage); err != nil {
			return nil, nil, err
		}
		h.Day = time.Date(h.Day.Year(), h.Day.Month(), h.Day.Day(), 0, 0, 0, 0, time.UTC)
		days = append(days, h)
	}
	return days, first, rows.Err()
}

// PruneHealthSamples deletes samples older than the retention window.
func (d *DB) PruneHealthSamples(ctx context.Context, olderThan time.Duration) (int64, error) {
	tag, err := d.Pool.Exec(ctx,
		`DELETE FROM service_health_samples WHERE checked_at < NOW() - ($1::float8 * INTERVAL '1 second')`,
		olderThan.Seconds())
	if err != nil {
		return 0, err
	}
	return tag.RowsAffected(), nil
}
