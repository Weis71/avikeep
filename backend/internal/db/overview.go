package db

import (
	"context"
	"time"

	"github.com/google/uuid"
)

// Overview is what administrators see first: how many people, how much is
// stored, what waits for them.
type Overview struct {
	Owners        int   `json:"owners"`
	Admins        int   `json:"admins"`
	Auditors      int   `json:"auditors"`
	Members       int   `json:"members"`
	Suspended     int   `json:"suspended"`
	WithoutTOTP   int   `json:"without_2fa"`
	ActiveToday   int   `json:"active_today"`
	Sessions      int   `json:"sessions"`
	Files         int64 `json:"files"`
	FilesBytes    int64 `json:"files_bytes"`
	VersionsBytes int64 `json:"versions_bytes"`
	TrashBytes    int64 `json:"trash_bytes"`
	BackupsBytes  int64 `json:"backups_bytes"`
	// All that administrators learn about confidential spaces.
	Confidential      int   `json:"confidential_spaces"`
	ConfidentialBytes int64 `json:"confidential_bytes"`
	StoredBytes       int64 `json:"stored_bytes"` // everything the server keeps for them, counted once
	TeamFolders       int   `json:"team_folders"`
	LinksOpen         int   `json:"links_open"`
	LinksPending      int   `json:"links_pending"`
	VisitsOpen        int   `json:"visits_open"`
	AlertsOpen        int   `json:"alerts_open"`
}

// GetOverview counts all of it.
func (d *DB) GetOverview(ctx context.Context) (*Overview, error) {
	return single[Overview](ctx, d.Pool, `
		SELECT (SELECT count(*) FROM users WHERE role = 'owner' AND status = 'active'),
		       (SELECT count(*) FROM users WHERE role = 'admin' AND status = 'active'),
		       (SELECT count(*) FROM users WHERE role = 'auditor' AND status = 'active'),
		       (SELECT count(*) FROM users WHERE role = 'member' AND status = 'active'),
		       (SELECT count(*) FROM users WHERE status = 'suspended'),
		       (SELECT count(*) FROM users WHERE status = 'active' AND NOT totp_enabled),
		       (SELECT count(DISTINCT user_id) FROM sessions WHERE last_activity_at > now() - interval '24 hours'),
		       (SELECT count(*) FROM sessions WHERE expires_at > now()),
		       (SELECT count(*) FROM items WHERE kind = 'file' AND trash_id IS NULL),
		       (SELECT COALESCE(sum(size_bytes), 0)::bigint FROM items WHERE trash_id IS NULL),
		       (SELECT COALESCE(sum(size_bytes), 0)::bigint FROM file_versions),
		       (SELECT COALESCE(sum(size_bytes), 0)::bigint FROM items WHERE trash_id IS NOT NULL),
		       (SELECT COALESCE(sum(size_bytes), 0)::bigint FROM backup_packs),
		       (SELECT count(*) FROM vault_spaces),
		       (SELECT COALESCE(sum(used_bytes), 0)::bigint FROM vault_spaces),
		       (SELECT COALESCE(sum(size_bytes), 0)::bigint FROM blobs),
		       (SELECT count(*) FROM spaces WHERE kind = 'team'),
		       (SELECT count(*) FROM links WHERE state = 'active' AND (expires_at IS NULL OR expires_at > now())),
		       (SELECT count(*) FROM links WHERE state = 'pending'),
		       (SELECT count(*) FROM admin_visits WHERE ended_at IS NULL AND expires_at > now()),
		       (SELECT count(*) FROM security_alerts WHERE resolved_at IS NULL)`)
}

// Day is a number for one calendar day (UTC).
type Day struct {
	Date  string `json:"date"`
	Value int64  `json:"value"`
}

// perDay runs a query for (day date, n) and fills the days without a row.
func perDay(ctx context.Context, q querier, days int, sql string, args ...any) ([]Day, error) {
	return many[Day](ctx, q, `
		SELECT to_char(d, 'YYYY-MM-DD'), COALESCE(x.n, 0)::bigint
		  FROM generate_series(CURRENT_DATE - ($1::int - 1), CURRENT_DATE, interval '1 day') d
		  LEFT JOIN (`+sql+`) x (day, n) ON x.day = d::date ORDER BY d`, append([]any{days}, args...)...)
}

// Trends are the numbers of the last days for the charts.
type Trends struct {
	SignIns    []Day `json:"sign_ins"`
	Failed     []Day `json:"failed_sign_ins"`
	AddedBytes []Day `json:"added_bytes"`
}

// GetTrends returns one number per day for the last days.
func (d *DB) GetTrends(ctx context.Context, days int) (*Trends, error) {
	t := &Trends{}
	var err error
	signIns := `SELECT at::date, count(*) FROM audit_log WHERE at >= CURRENT_DATE - $1::int AND action = ANY ($2) GROUP BY 1`
	if t.SignIns, err = perDay(ctx, d.Pool, days, signIns, []string{"signin.success"}); err != nil {
		return nil, err
	}
	if t.Failed, err = perDay(ctx, d.Pool, days, signIns, failedSignIns); err != nil {
		return nil, err
	}
	t.AddedBytes, err = perDay(ctx, d.Pool, days, `SELECT created_at::date, sum(size_bytes) FROM items WHERE kind = 'file' AND created_at >= CURRENT_DATE - $1::int GROUP BY 1`)
	return t, err
}

// failedSignIns are the ways a sign-in ends without a session.
var failedSignIns = []string{"signin.failed", "signin.blocked"}

// SecurityOverview is the last 24 hours as the audit log tells them.
type SecurityOverview struct {
	Hours         []SignInHour   `json:"hours"`
	Addresses     []BusyAddress  `json:"addresses"`
	Actions       map[string]int `json:"actions"` // how often some actions happened
	OpenAlerts    map[string]int `json:"open_alerts"`
	SessionsAlive int            `json:"sessions"`
}

// SignInHour counts one hour's sign-ins.
type SignInHour struct {
	Hour    time.Time `json:"hour"`
	Success int       `json:"success"`
	Failed  int       `json:"failed"`
}

// BusyAddress is an address many failed sign-ins came from.
type BusyAddress struct {
	IP       string    `json:"ip"`
	Count    int       `json:"count"`
	LastSeen time.Time `json:"last_seen"`
	Location string    `json:"location"`
}

// GetSecurityOverview reads it.
func (d *DB) GetSecurityOverview(ctx context.Context) (*SecurityOverview, error) {
	o := &SecurityOverview{}
	var err error
	if o.Hours, err = many[SignInHour](ctx, d.Pool, `
		SELECT h, count(l.seq) FILTER (WHERE l.action = 'signin.success'), count(l.seq) FILTER (WHERE l.action = ANY ($1))
		  FROM generate_series(date_trunc('hour', now()) - interval '23 hours', date_trunc('hour', now()), interval '1 hour') h
		  LEFT JOIN audit_log l ON l.at >= h AND l.at < h + interval '1 hour' AND (l.action = 'signin.success' OR l.action = ANY ($1))
		 GROUP BY h ORDER BY h`, failedSignIns); err != nil {
		return nil, err
	}
	if o.Addresses, err = many[BusyAddress](ctx, d.Pool, `
		SELECT ip, count(*), max(at), COALESCE((array_agg(location ORDER BY seq DESC) FILTER (WHERE location <> ''))[1], '')
		  FROM audit_log WHERE at > now() - interval '24 hours' AND action = ANY ($1) AND ip <> ''
		 GROUP BY ip ORDER BY count(*) DESC, max(at) DESC LIMIT 10`, failedSignIns); err != nil {
		return nil, err
	}
	if o.Actions, err = tally(ctx, d.Pool, `
		SELECT action, count(*) FROM audit_log WHERE at > now() - interval '24 hours'
		   AND action IN ('signin.success', 'signin.failed', 'signin.blocked', 'access.denied', 'request.limited', 'confirm.failed', 'vault.unlock_failed', 'visit.started')
		 GROUP BY action`); err != nil {
		return nil, err
	}
	if o.OpenAlerts, err = d.OpenAlerts(ctx); err != nil {
		return nil, err
	}
	o.SessionsAlive, err = d.CountSessions(ctx)
	return o, err
}

// DatabaseSize is what the database takes on the disk.
func (d *DB) DatabaseSize(ctx context.Context) (n int64, err error) {
	err = d.Pool.QueryRow(ctx, `SELECT pg_database_size(current_database())`).Scan(&n)
	return n, err
}

// CountSessions counts open sign-ins.
func (d *DB) CountSessions(ctx context.Context) (n int, err error) {
	err = d.Pool.QueryRow(ctx, `SELECT count(*) FROM sessions WHERE expires_at > now()`).Scan(&n)
	return n, err
}

// ── One person's sign-ins ───────────────────────────────────────────────────

// Sign-ins that succeeded are the person's own acts; ones that failed only
// name the account they were aimed at.
const signInsOf = ` FROM audit_log WHERE ((actor_id = $1 AND action = 'signin.success')
	OR (target_id = $1::uuid::text AND action IN ('signin.failed', 'signin.blocked')))`

// SignInEntry is one sign-in, or an attempt at one.
type SignInEntry struct {
	At        time.Time
	Action    string
	Details   string
	IP        string
	Location  string
	UserAgent string
}

// SignInHistory returns a person's sign-ins, the latest first, and their
// number.
func (d *DB) SignInHistory(ctx context.Context, user uuid.UUID, limit, offset int) (list []SignInEntry, total int, err error) {
	if err := d.Pool.QueryRow(ctx, `SELECT count(*)`+signInsOf, user).Scan(&total); err != nil {
		return nil, 0, err
	}
	list, err = many[SignInEntry](ctx, d.Pool, `SELECT at, action, details, ip, location, user_agent`+signInsOf+` ORDER BY seq DESC LIMIT $2 OFFSET $3`, user, limit, offset)
	return list, total, err
}

// SignInPlace is an address a person signed in from.
type SignInPlace struct {
	IP        string
	FirstSeen time.Time
	LastSeen  time.Time
	Count     int
	Last      string // what happened last: an action
	Location  string
	UserAgent string
}

// SignInPlaces groups them by address, the latest first.
func (d *DB) SignInPlaces(ctx context.Context, user uuid.UUID) ([]SignInPlace, error) {
	return many[SignInPlace](ctx, d.Pool, `
		SELECT ip, min(at), max(at), count(*), (array_agg(action ORDER BY seq DESC))[1],
		       COALESCE((array_agg(location ORDER BY seq DESC) FILTER (WHERE location <> ''))[1], ''), (array_agg(user_agent ORDER BY seq DESC))[1]`+
		signInsOf+` AND ip <> '' GROUP BY ip ORDER BY max(at) DESC LIMIT 200`, user)
}
