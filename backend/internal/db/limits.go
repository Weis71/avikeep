package db

import (
	"context"
	"fmt"
	"hash/fnv"
	"time"

	"github.com/google/uuid"

	"avikeep/internal/ratelimit"
	"avikeep/internal/security"
)

// Limits every server process shares: request rate limits and the sign-in
// lockout. Each decision is made by the database, on the
// database's clock, so processes whose clocks differ still agree.

// RateLimitStore is the shared ratelimit.Store: rows of rate_limit_buckets.
func (d *DB) RateLimitStore() ratelimit.Store { return pgRateLimits{d} }

type pgRateLimits struct{ d *DB }

// takeRateLimitSQL is GCRA (see package ratelimit) in one statement. The
// upsert either inserts the first request of a window or updates the row
// under its lock, and the WHERE is evaluated against that locked, latest
// version, so concurrent requests on any number of backends are counted one
// at a time and none is lost. A refused request writes nothing.
//
// The second column is how far the stored tat runs ahead of now, read from
// the statement's snapshot. It only sets Retry-After on a refusal; when a
// concurrent request moved tat further meanwhile, it errs on the early side.
//
// $3 is the emission interval and $4 the tolerance, in microseconds.
const takeRateLimitSQL = `
WITH taken AS (
    INSERT INTO rate_limit_buckets AS b (namespace, key, tat)
    VALUES ($1, $2, now() + $3::bigint * interval '1 microsecond')
    ON CONFLICT (namespace, key) DO UPDATE
       SET tat = GREATEST(b.tat, now()) + $3::bigint * interval '1 microsecond'
     WHERE GREATEST(b.tat, now()) + $3::bigint * interval '1 microsecond'
           <= now() + $4::bigint * interval '1 microsecond'
    RETURNING 1
)
SELECT EXISTS (SELECT 1 FROM taken),
       COALESCE((SELECT (EXTRACT(EPOCH FROM (r.tat - now())) * 1000000)::bigint
                   FROM rate_limit_buckets r
                  WHERE r.namespace = $1 AND r.key = $2), 0)`

// Take implements ratelimit.Store.
func (s pgRateLimits) Take(ctx context.Context, rule ratelimit.Rule, key string) (ratelimit.Decision, error) {
	if err := rule.Validate(); err != nil {
		return ratelimit.Decision{}, err
	}
	t := rule.Interval().Microseconds()
	if t < 1 {
		t = 1 // the database counts in microseconds
	}
	tol := t * int64(rule.Burst)
	var allowed bool
	var aheadUS int64
	if err := s.d.Pool.QueryRow(ctx, takeRateLimitSQL, rule.Name, key, t, tol).Scan(&allowed, &aheadUS); err != nil {
		return ratelimit.Decision{}, fmt.Errorf("rate limit %s: %w", rule.Name, err)
	}
	if allowed {
		return ratelimit.Decision{Allowed: true}, nil
	}
	retry := time.Duration(aheadUS+t-tol) * time.Microsecond
	if retry <= 0 {
		retry = time.Duration(t) * time.Microsecond
	}
	return ratelimit.Decision{RetryAfter: retry}, nil
}

// PruneLimitState deletes rows that no longer affect any decision: rate-limit
// windows that ended over a minute ago, and sign-in streaks whose lock is over
// or that saw no failure for staleAfter. Every backend runs it; two at once
// are harmless. A streak being updated is locked, and is re-read before it
// would be deleted.
func (d *DB) PruneLimitState(ctx context.Context, staleAfter time.Duration) (windows, streaks int64, err error) {
	tag, err := d.Pool.Exec(ctx, `DELETE FROM rate_limit_buckets WHERE tat < now() - interval '1 minute'`)
	if err != nil {
		return 0, 0, err
	}
	windows = tag.RowsAffected()
	tag, err = d.Pool.Exec(ctx,
		`DELETE FROM login_failures
		  WHERE last_seen < now() - $1::bigint * interval '1 microsecond'
		     OR locked_until < now()`, staleAfter.Microseconds())
	if err != nil {
		return windows, 0, err
	}
	return windows, tag.RowsAffected(), nil
}

// ── Sign-in failure streaks (security.CounterStore) ─────────────────────────

const (
	kindIP    = "ip"
	kindEmail = "email"
	kindPair  = "pair"
)

// pairKey names an account and an address together. No address has a space.
func pairKey(ip, email string) string { return email + " " + ip }

// loginStreaksSQL reads the three streaks of an attempt, present or not, and
// the database clock.
const loginStreaksSQL = `
WITH c AS MATERIALIZED (SELECT clock_timestamp() AS now)
SELECT c.now, k.kind, f.failures, f.locked_until, f.last_seen, f.alerted
  FROM c
 CROSS JOIN (VALUES ('ip', $1::text), ('email', $2::text), ('pair', $3::text)) AS k(kind, key)
  LEFT JOIN login_failures f ON f.kind = k.kind AND f.key = k.key`

func readLoginStreaks(ctx context.Context, q querier, ip, email string) (now time.Time, s security.Streaks, err error) {
	rows, err := q.Query(ctx, loginStreaksSQL, ip, email, pairKey(ip, email))
	if err != nil {
		return now, s, err
	}
	defer rows.Close()
	for rows.Next() {
		var kind string
		var failures *int32
		var lockedUntil, lastSeen *time.Time
		var alerted *bool
		if err := rows.Scan(&now, &kind, &failures, &lockedUntil, &lastSeen, &alerted); err != nil {
			return now, s, err
		}
		var c security.Counter
		if failures != nil {
			c.Failures = int(*failures)
			if lockedUntil != nil {
				c.LockedUntil = *lockedUntil
			}
			if lastSeen != nil {
				c.LastSeen = *lastSeen
			}
			c.Alerted = alerted != nil && *alerted
		}
		switch kind {
		case kindIP:
			s.Address = c
		case kindEmail:
			s.Account = c
		default:
			s.Pair = c
		}
	}
	return now, s, rows.Err()
}

// LoginStreaks implements security.CounterStore.
func (d *DB) LoginStreaks(ctx context.Context, ip, email string) (time.Time, security.Streaks, error) {
	return readLoginStreaks(ctx, d.Pool, ip, email)
}

// loginLockClass keeps the advisory locks of sign-in streaks apart from every
// other advisory lock: the two-key form has its own key space.
const loginLockClass int32 = 0x4c47 // "LG"

func loginLockKey(kind, key string) int32 {
	h := fnv.New32a()
	h.Write([]byte(kind))
	h.Write([]byte{0})
	h.Write([]byte(key))
	return int32(h.Sum32())
}

// ModifyLoginStreaks implements security.CounterStore. The address and the
// account are held for the whole transaction, and with them the pair they are,
// by advisory locks taken in ascending key order, the same order in every
// transaction, so concurrent attempts wait for each other rather than deadlock.
// A hash collision only makes two unrelated attempts wait for each other.
func (d *DB) ModifyLoginStreaks(ctx context.Context, ip, email string, fn func(now time.Time, s security.Streaks) security.Streaks) error {
	tx, err := d.Pool.Begin(ctx)
	if err != nil {
		return err
	}
	defer tx.Rollback(ctx)

	a, b := loginLockKey(kindIP, ip), loginLockKey(kindEmail, email)
	if a > b {
		a, b = b, a
	}
	for _, k := range []int32{a, b} {
		if _, err := tx.Exec(ctx, `SELECT pg_advisory_xact_lock($1::int, $2::int)`, loginLockClass, k); err != nil {
			return err
		}
		if a == b {
			break
		}
	}
	now, streaks, err := readLoginStreaks(ctx, tx, ip, email)
	if err != nil {
		return err
	}
	streaks = fn(now, streaks)
	for _, row := range []struct {
		kind, key string
		c         security.Counter
	}{{kindIP, ip, streaks.Address}, {kindEmail, email, streaks.Account}, {kindPair, pairKey(ip, email), streaks.Pair}} {
		if row.c.Failures <= 0 {
			if _, err := tx.Exec(ctx, `DELETE FROM login_failures WHERE kind = $1 AND key = $2`, row.kind, row.key); err != nil {
				return err
			}
			continue
		}
		var lockedUntil *time.Time
		if !row.c.LockedUntil.IsZero() {
			lockedUntil = &row.c.LockedUntil
		}
		if _, err := tx.Exec(ctx, `
			INSERT INTO login_failures (kind, key, failures, locked_until, last_seen, alerted)
			VALUES ($1, $2, $3, $4, $5, $6)
			ON CONFLICT (kind, key) DO UPDATE
			   SET failures = EXCLUDED.failures, locked_until = EXCLUDED.locked_until,
			       last_seen = EXCLUDED.last_seen, alerted = EXCLUDED.alerted`,
			row.kind, row.key, row.c.Failures, lockedUntil, row.c.LastSeen, row.c.Alerted); err != nil {
			return err
		}
	}
	return tx.Commit(ctx)
}

// DeleteLoginStreaks implements security.CounterStore.
func (d *DB) DeleteLoginStreaks(ctx context.Context, ip, email string) error {
	_, err := d.Pool.Exec(ctx,
		`DELETE FROM login_failures WHERE (kind, key) IN (('ip', $1), ('email', $2), ('pair', $3))`, ip, email, pairKey(ip, email))
	return err
}

// ElevatedLoginCounters implements security.CounterStore. A pair is left out:
// its failures count at its account too.
func (d *DB) ElevatedLoginCounters(ctx context.Context, minFailures int) (time.Time, []security.KeyedCounter, error) {
	rows, err := d.Pool.Query(ctx, `
		WITH c AS MATERIALIZED (SELECT clock_timestamp() AS now)
		SELECT c.now, f.kind, f.key, f.failures, f.locked_until, f.last_seen, f.alerted
		  FROM login_failures f, c
		 WHERE f.kind <> 'pair' AND (f.failures >= $1 OR f.locked_until > c.now)`, minFailures)
	if err != nil {
		return time.Time{}, nil, err
	}
	defer rows.Close()
	var now time.Time
	var out []security.KeyedCounter
	for rows.Next() {
		var k security.KeyedCounter
		var failures int32
		var lockedUntil *time.Time
		if err := rows.Scan(&now, &k.Kind, &k.Key, &failures, &lockedUntil, &k.LastSeen, &k.Alerted); err != nil {
			return time.Time{}, nil, err
		}
		k.Failures = int(failures)
		if lockedUntil != nil {
			k.LockedUntil = *lockedUntil
		}
		out = append(out, k)
	}
	if err := rows.Err(); err != nil {
		return time.Time{}, nil, err
	}
	if now.IsZero() {
		// No rows: the caller still needs the database clock.
		if err := d.Pool.QueryRow(ctx, `SELECT clock_timestamp()`).Scan(&now); err != nil {
			return time.Time{}, nil, err
		}
	}
	return now, out, nil
}

// SignedInFrom implements security.CounterStore: sign-ins are read from the
// audit log. ip is a ratelimit.ClientKey.
func (d *DB) SignedInFrom(ctx context.Context, email, ip string, within time.Duration) (bool, error) {
	seen, err := column[string](ctx, d.Pool, `
		SELECT DISTINCT a.ip FROM audit_log a JOIN users u ON u.id = a.actor_id
		 WHERE u.email = $1 AND a.action = 'signin.success' AND a.at > now() - $2::interval`,
		NormalizeEmail(email), within)
	if err != nil {
		return false, err
	}
	for _, s := range seen {
		if ratelimit.ClientKey(s) == ip {
			return true, nil
		}
	}
	return false, nil
}

// KnownDevice reports whether the person signed in before at all, and whether
// they did from this address or with this browser.
func (d *DB) KnownDevice(ctx context.Context, user uuid.UUID, ip, userAgent string) (before, known bool, err error) {
	err = d.Pool.QueryRow(ctx, `
		SELECT count(*) > 0, COALESCE(bool_or(ip = $2 OR user_agent = $3), false)
		  FROM audit_log WHERE actor_id = $1 AND action = 'signin.success'`, user, ip, clip(userAgent, 300)).Scan(&before, &known)
	return before, known, err
}

// PreloginSecret is a random value that belongs to this database. The made-up
// answers about addresses without an account are computed from it, so they
// stay the same for as long as the database lives.
func (d *DB) PreloginSecret(ctx context.Context) (secret string, err error) {
	err = d.Pool.QueryRow(ctx, `SELECT value FROM settings WHERE key = 'prelogin_secret'`).Scan(&secret)
	return secret, err
}
