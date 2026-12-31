package db

import (
	"context"
	"encoding/json"
	"time"

	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"
)

// Alert is something administrators should look at. The browser writes the
// sentence from the category and the metadata, in the reader's language.
type Alert struct {
	ID            uuid.UUID       `json:"id"`
	Severity      string          `json:"severity"` // low, medium, high, critical
	Category      string          `json:"category"`
	IP            *string         `json:"ip,omitempty"`
	UserID        *uuid.UUID      `json:"user_id,omitempty"`
	UserEmail     *string         `json:"user_email,omitempty"`
	Count         int             `json:"count"`
	Metadata      json.RawMessage `json:"metadata"`
	FirstSeen     time.Time       `json:"first_seen"`
	LastSeen      time.Time       `json:"last_seen"`
	ResolvedAt    *time.Time      `json:"resolved_at,omitempty"`
	ResolvedEmail *string         `json:"resolved_by,omitempty"`
}

// AlertEvent is one detection.
type AlertEvent struct {
	Severity string
	Category string
	IP       string // empty: about the server itself
	UserID   uuid.UUID
	Metadata map[string]any
}

const severityRank = `array_position(ARRAY['low', 'medium', 'high', 'critical'], `

// RaiseAlert records a detection. While an alert for the same category and
// address is open it grows instead of a second one appearing, and never
// becomes less severe by itself. isNew says that this is a new alert, or that
// it became more severe: a reason to tell somebody.
func (d *DB) RaiseAlert(ctx context.Context, ev AlertEvent) (isNew bool, err error) {
	if ev.Metadata == nil {
		ev.Metadata = map[string]any{}
	}
	meta, err := json.Marshal(ev.Metadata)
	if err != nil {
		return false, err
	}
	err = d.tx(ctx, func(tx pgx.Tx) error {
		var before *string
		if err := tx.QueryRow(ctx, `
			SELECT (SELECT severity FROM security_alerts WHERE category = $1 AND ip IS NOT DISTINCT FROM $2 AND resolved_at IS NULL FOR UPDATE)`,
			ev.Category, addr(ev.IP)).Scan(&before); err != nil {
			return err
		}
		var now string
		if err := tx.QueryRow(ctx, `
			INSERT INTO security_alerts AS a (severity, category, ip, related_user_id, metadata) VALUES ($1, $2, $3, $4, $5)
			ON CONFLICT (category, ip) WHERE resolved_at IS NULL DO UPDATE
			   SET occurrence_count = a.occurrence_count + 1, last_seen = now(), metadata = EXCLUDED.metadata,
			       severity = CASE WHEN `+severityRank+`EXCLUDED.severity) > `+severityRank+`a.severity) THEN EXCLUDED.severity ELSE a.severity END
			RETURNING severity`, ev.Severity, ev.Category, addr(ev.IP), nullID(ev.UserID), meta).Scan(&now); err != nil {
			return err
		}
		isNew = before == nil || *before != now
		return nil
	})
	return isNew, err
}

// AlertFilter narrows the list. Empty fields do not filter.
type AlertFilter struct {
	Severity string
	Category string
	Open     bool // only what nobody dealt with yet
}

// ListAlerts returns alerts, the latest seen first, and how many match.
func (d *DB) ListAlerts(ctx context.Context, f AlertFilter, limit, offset int) (list []Alert, total int, err error) {
	const where = ` WHERE ($1 = '' OR a.severity = $1) AND ($2 = '' OR a.category = $2) AND (NOT $3 OR a.resolved_at IS NULL)`
	if err := d.Pool.QueryRow(ctx, `SELECT count(*) FROM security_alerts a`+where, f.Severity, f.Category, f.Open).Scan(&total); err != nil {
		return nil, 0, err
	}
	list, err = many[Alert](ctx, d.Pool, `
		SELECT a.id, a.severity, a.category, host(a.ip), a.related_user_id, u.email, a.occurrence_count, a.metadata, a.first_seen, a.last_seen, a.resolved_at, r.email
		  FROM security_alerts a LEFT JOIN users u ON u.id = a.related_user_id LEFT JOIN users r ON r.id = a.resolved_by`+where+`
		 ORDER BY a.last_seen DESC, a.id LIMIT $4 OFFSET $5`, f.Severity, f.Category, f.Open, limit, offset)
	return list, total, err
}

// ResolveAlert marks an alert as dealt with. The next detection starts a new
// one.
func (d *DB) ResolveAlert(ctx context.Context, who Actor, id uuid.UUID) error {
	return d.tx(ctx, func(tx pgx.Tx) error {
		var category string
		if err := tx.QueryRow(ctx, `
			UPDATE security_alerts SET resolved_at = now(), resolved_by = $2 WHERE id = $1 AND resolved_at IS NULL RETURNING category`, id, nullID(who.ID)).Scan(&category); err != nil {
			return notFound(err)
		}
		return d.record(ctx, tx, who, Event{Action: "alert.resolved", TargetType: "alert", TargetID: id.String(), TargetLabel: category})
	})
}

// CloseAlerts ends the open alerts of a category that is about the server
// itself, when what it reported is over.
func (d *DB) CloseAlerts(ctx context.Context, category string) error {
	_, err := d.Pool.Exec(ctx, `UPDATE security_alerts SET resolved_at = now() WHERE category = $1 AND ip IS NULL AND resolved_at IS NULL`, category)
	return err
}

// OpenAlerts counts open alerts by severity.
func (d *DB) OpenAlerts(ctx context.Context) (map[string]int, error) {
	return tally(ctx, d.Pool, `SELECT severity, count(*) FROM security_alerts WHERE resolved_at IS NULL GROUP BY severity`)
}

// tally reads pairs of a name and a number.
func tally(ctx context.Context, q querier, sql string, args ...any) (map[string]int, error) {
	rows, err := q.Query(ctx, sql, args...)
	if err != nil {
		return nil, err
	}
	out := map[string]int{}
	var name string
	var n int
	_, err = pgx.ForEachRow(rows, []any{&name, &n}, func() error { out[name] = n; return nil })
	return out, err
}

// BusyAddresses returns the addresses that the audit log names at least min
// times within the last window with this action. What happened before an
// administrator closed the alert of this category does not count again.
func (d *DB) BusyAddresses(ctx context.Context, action, category string, window time.Duration, min int) (map[string]int, error) {
	return tally(ctx, d.Pool, `
		SELECT l.ip, count(*) FROM audit_log l
		 WHERE l.action = $1 AND l.at > now() - make_interval(secs => $3) AND l.ip <> ''
		   AND l.at > COALESCE((SELECT max(a.resolved_at) FROM security_alerts a WHERE a.category = $2 AND host(a.ip) = l.ip), '-infinity')
		 GROUP BY l.ip HAVING count(*) >= $4`, action, category, seconds(window), min)
}
