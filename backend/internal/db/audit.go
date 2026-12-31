package db

import (
	"context"
	"encoding/json"
	"fmt"
	"slices"
	"strings"
	"time"
	"unicode/utf8"

	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"

	"avikeep/internal/audit"
	"avikeep/internal/company"
	"avikeep/internal/keyring"
)

// Actor is who does something, as the request shows it. The zero value is
// the server itself.
type Actor struct {
	ID        uuid.UUID
	Email     string
	Role      string
	SessionID uuid.UUID
	IP        string
	Location  string
	UserAgent string
}

// Operator is whoever runs the server, using one of its commands.
var Operator = Actor{Role: string(company.Operator)}

// How an event ended; empty means success.
const (
	Failure = audit.Failure
	Denied  = audit.Denied
)

// Event is something worth recording.
type Event struct {
	Action      string
	Result      string
	TargetType  string
	TargetID    string
	TargetLabel string
	SpaceID     uuid.UUID
	VisitID     uuid.UUID
	Details     map[string]any
}

// Record writes an entry that belongs to no change in the database: a file
// that was opened, a sign-in that was refused.
func (d *DB) Record(ctx context.Context, who Actor, ev Event) error {
	return d.tx(ctx, func(tx pgx.Tx) error { return d.record(ctx, tx, who, ev) })
}

// record writes an entry together with the change it describes. It has to be
// the last thing a transaction does: the log is written by one transaction
// at a time, and the others wait until it ends.
func (d *DB) record(ctx context.Context, tx pgx.Tx, who Actor, ev Event) error {
	return d.recordAt(ctx, tx, who, ev, time.Now())
}

func (d *DB) recordAt(ctx context.Context, tx pgx.Tx, who Actor, ev Event, at time.Time) error {
	details := "{}"
	if len(ev.Details) > 0 {
		b, err := json.Marshal(ev.Details)
		if err != nil {
			return fmt.Errorf("audit details of %s: %w", ev.Action, err)
		}
		details = string(b)
	}
	if ev.Result == "" {
		ev.Result = audit.Success
	}
	head, err := auditHead(ctx, tx, true)
	if err != nil {
		return err
	}
	e := audit.Entry{
		At: at, ActorID: idText(who.ID), ActorEmail: clip(who.Email, 254), ActorRole: who.Role,
		Action: ev.Action, Result: ev.Result, TargetType: ev.TargetType, TargetID: clip(ev.TargetID, 100), TargetLabel: clip(ev.TargetLabel, 300),
		SpaceID: idText(ev.SpaceID), VisitID: idText(ev.VisitID), IP: clip(who.IP, 64), Location: clip(who.Location, 120),
		UserAgent: clip(who.UserAgent, 300), Details: details,
	}
	keyID, key := d.Ring.SigningKey(keyring.Audit)
	head = audit.Append(head, &e, keyID, key)
	if _, err := tx.Exec(ctx, `
		INSERT INTO audit_log (seq, at, actor_id, actor_email, actor_role, action, result, target_type, target_id, target_label,
		                       space_id, visit_id, ip, location, user_agent, details, prev_hash, hash, key_id, signature)
		VALUES ($1, $2, nullif($3, '')::uuid, $4, $5, $6, $7, $8, $9, $10, nullif($11, '')::uuid, nullif($12, '')::uuid, $13, $14, $15, $16, $17, $18, $19, $20)`,
		e.Seq, e.At, e.ActorID, e.ActorEmail, e.ActorRole, e.Action, e.Result, e.TargetType, e.TargetID, e.TargetLabel,
		e.SpaceID, e.VisitID, e.IP, e.Location, e.UserAgent, e.Details, e.PrevHash, e.Hash, e.KeyID, e.Signature); err != nil {
		return err
	}
	return saveAuditHead(ctx, tx, head)
}

func auditHead(ctx context.Context, q querier, lock bool) (audit.Head, error) {
	sql := `SELECT first_seq, first_prev, last_seq, last_hash, key_id, signature FROM audit_head`
	if lock {
		sql += ` FOR UPDATE`
	}
	var h audit.Head
	err := q.QueryRow(ctx, sql).Scan(&h.FirstSeq, &h.FirstPrev, &h.LastSeq, &h.LastHash, &h.KeyID, &h.Signature)
	return h, err
}

func saveAuditHead(ctx context.Context, tx pgx.Tx, h audit.Head) error {
	_, err := tx.Exec(ctx, `UPDATE audit_head SET first_seq = $1, first_prev = $2, last_seq = $3, last_hash = $4, key_id = $5, signature = $6`,
		h.FirstSeq, h.FirstPrev, h.LastSeq, h.LastHash, h.KeyID, h.Signature)
	return err
}

func idText(id uuid.UUID) string {
	if id == uuid.Nil {
		return ""
	}
	return id.String()
}

// clip cuts s to at most n characters and drops what the database cannot
// store.
func clip(s string, n int) string {
	s = strings.ReplaceAll(strings.ToValidUTF8(s, "\uFFFD"), "\x00", "")
	if utf8.RuneCountInString(s) <= n {
		return s
	}
	return string([]rune(s)[:n])
}

const auditCols = `seq, at, COALESCE(actor_id::text, ''), actor_email, actor_role, action, result, target_type, target_id, target_label,
	COALESCE(space_id::text, ''), COALESCE(visit_id::text, ''), ip, location, user_agent, details, prev_hash, hash, key_id, signature`

func scanAudit(row pgx.CollectableRow) (audit.Entry, error) {
	var e audit.Entry
	err := row.Scan(&e.Seq, &e.At, &e.ActorID, &e.ActorEmail, &e.ActorRole, &e.Action, &e.Result, &e.TargetType, &e.TargetID, &e.TargetLabel,
		&e.SpaceID, &e.VisitID, &e.IP, &e.Location, &e.UserAgent, &e.Details, &e.PrevHash, &e.Hash, &e.KeyID, &e.Signature)
	return e, err
}

// AuditFilter narrows the audit log. Empty fields do not filter.
type AuditFilter struct {
	ActorID uuid.UUID
	// AboutUser: entries where this person is the actor or the target.
	AboutUser uuid.UUID
	SpaceID   uuid.UUID
	VisitID   uuid.UUID
	TargetID  string
	Actions   []string // exact names, or groups like "file."
	Result    string
	Search    string // in the actor's address, the target's name and the IP
	From, To  time.Time
	Before    int64 // only entries before this number
}

func (d *DB) auditWhere(ctx context.Context, f AuditFilter) (string, []any, error) {
	cond := []string{"TRUE"}
	var args []any
	add := func(sql string, arg any) {
		args = append(args, arg)
		cond = append(cond, strings.ReplaceAll(sql, "?", fmt.Sprintf("$%d", len(args))))
	}
	if f.ActorID != uuid.Nil {
		add(`actor_id = ?`, f.ActorID)
	}
	if f.AboutUser != uuid.Nil {
		add(`(actor_id = ?::uuid OR target_id = ?::uuid::text)`, f.AboutUser)
	}
	if f.SpaceID != uuid.Nil {
		add(`space_id = ?`, f.SpaceID)
	}
	if f.VisitID != uuid.Nil {
		add(`visit_id = ?`, f.VisitID)
	}
	if f.TargetID != "" {
		add(`target_id = ?`, f.TargetID)
	}
	if len(f.Actions) > 0 {
		// Groups become the names there are, which the index on them can find.
		known, err := d.AuditActions(ctx)
		if err != nil {
			return "", nil, err
		}
		add(`action = ANY (?)`, slices.DeleteFunc(known, func(name string) bool {
			return !slices.ContainsFunc(f.Actions, func(a string) bool { return a == name || (strings.HasSuffix(a, ".") && strings.HasPrefix(name, a)) })
		}))
	}
	if f.Result != "" {
		add(`result = ?`, f.Result)
	}
	if f.Search != "" {
		add(`(strpos(lower(actor_email), lower(?)) > 0 OR strpos(lower(target_label), lower(?)) > 0 OR ip = ?)`, f.Search)
	}
	if !f.From.IsZero() {
		add(`at >= ?`, f.From)
	}
	if !f.To.IsZero() {
		add(`at < ?`, f.To)
	}
	if f.Before > 0 {
		add(`seq < ?`, f.Before)
	}
	return strings.Join(cond, " AND "), args, nil
}

// ListAudit returns the newest entries that match, the newest first.
func (d *DB) ListAudit(ctx context.Context, f AuditFilter, limit int) ([]audit.Entry, error) {
	where, args, err := d.auditWhere(ctx, f)
	if err != nil {
		return nil, err
	}
	rows, err := d.Pool.Query(ctx, fmt.Sprintf(`SELECT %s FROM audit_log WHERE %s ORDER BY seq DESC LIMIT %d`, auditCols, where, limit), args...)
	if err != nil {
		return nil, err
	}
	return pgx.CollectRows(rows, scanAudit)
}

// AuditActions lists the action names that occur, for the filter.
func (d *DB) AuditActions(ctx context.Context) ([]string, error) {
	// A loose index scan: the log is long, the names are few.
	rows, err := d.Pool.Query(ctx, `
		WITH RECURSIVE a AS (
			(SELECT action FROM audit_log ORDER BY action LIMIT 1)
			UNION ALL
			SELECT (SELECT l.action FROM audit_log l WHERE l.action > a.action ORDER BY l.action LIMIT 1) FROM a WHERE a.action IS NOT NULL
		) SELECT action FROM a WHERE action IS NOT NULL`)
	if err != nil {
		return nil, err
	}
	return pgx.CollectRows(rows, pgx.RowTo[string])
}

// ExportAudit hands every matching entry to each, the oldest first.
func (d *DB) ExportAudit(ctx context.Context, f AuditFilter, each func(audit.Entry) error) error {
	where, args, err := d.auditWhere(ctx, f)
	if err != nil {
		return err
	}
	return d.streamAudit(ctx, d.Pool, `SELECT `+auditCols+` FROM audit_log WHERE `+where+` ORDER BY seq`, args, each)
}

func (d *DB) streamAudit(ctx context.Context, q querier, sql string, args []any, each func(audit.Entry) error) error {
	rows, err := q.Query(ctx, sql, args...)
	if err != nil {
		return err
	}
	defer rows.Close()
	for rows.Next() {
		e, err := scanAudit(rows)
		if err != nil {
			return err
		}
		if err := each(e); err != nil {
			return err
		}
	}
	return rows.Err()
}

// AuditProof is what somebody needs to check an export without this server.
type AuditProof struct {
	Head       audit.Head        `json:"head"`
	PublicKeys map[string][]byte `json:"public_keys"`
}

// GetAuditProof returns the head and the public keys.
func (d *DB) GetAuditProof(ctx context.Context) (*AuditProof, error) {
	head, err := auditHead(ctx, d.Pool, false)
	if err != nil {
		return nil, err
	}
	keys, err := d.auditKeys(ctx, d.Pool)
	if err != nil {
		return nil, err
	}
	p := &AuditProof{Head: head, PublicKeys: map[string][]byte{}}
	for id, k := range keys {
		p.PublicKeys[id] = k
	}
	return p, nil
}

// VerifyAudit checks the whole log.
func (d *DB) VerifyAudit(ctx context.Context) (rep audit.Report, err error) {
	// One snapshot, so entries written meanwhile do not look like additions.
	err = pgx.BeginTxFunc(ctx, d.Pool, pgx.TxOptions{IsoLevel: pgx.RepeatableRead, AccessMode: pgx.ReadOnly}, func(tx pgx.Tx) error {
		rep, err = d.verifyAudit(ctx, tx)
		return err
	})
	return rep, err
}

func (d *DB) verifyAudit(ctx context.Context, tx pgx.Tx) (audit.Report, error) {
	head, err := auditHead(ctx, tx, false)
	if err != nil {
		return audit.Report{}, err
	}
	keys, err := d.auditKeys(ctx, tx)
	if err != nil {
		return audit.Report{}, err
	}
	v := audit.NewVerifier(head, keys)
	err = d.streamAudit(ctx, tx, `SELECT `+auditCols+` FROM audit_log ORDER BY seq`, nil, func(e audit.Entry) error { return v.Add(&e) })
	if err != nil && err != audit.ErrStop {
		return audit.Report{}, err
	}
	return v.Finish(), nil
}

// PruneAudit removes entries older than the company's retention time and
// records that it did. The hash of the last removed entry stays in the
// signed head, so the rest still verifies.
func (d *DB) PruneAudit(ctx context.Context) (int64, error) {
	var removed int64
	err := d.tx(ctx, func(tx pgx.Tx) error {
		head, err := auditHead(ctx, tx, true)
		if err != nil {
			return err
		}
		var last int64
		var hash string
		err = tx.QueryRow(ctx, `
			SELECT l.seq, l.hash FROM audit_log l, company c
			 WHERE c.audit_keep_days IS NOT NULL AND l.at < now() - make_interval(days => c.audit_keep_days)
			 ORDER BY l.seq DESC LIMIT 1`).Scan(&last, &hash)
		if err == pgx.ErrNoRows {
			return nil
		}
		if err != nil {
			return err
		}
		if _, err := tx.Exec(ctx, `SET LOCAL avikeep.audit_retention = 'on'`); err != nil {
			return err
		}
		tag, err := tx.Exec(ctx, `DELETE FROM audit_log WHERE seq <= $1`, last)
		if err != nil {
			return err
		}
		removed = tag.RowsAffected()
		if _, err := tx.Exec(ctx, `SET LOCAL avikeep.audit_retention = 'off'`); err != nil {
			return err
		}
		head.FirstSeq, head.FirstPrev = last+1, hash
		keyID, key := d.Ring.SigningKey(keyring.Audit)
		audit.SignHead(&head, keyID, key)
		if err := saveAuditHead(ctx, tx, head); err != nil {
			return err
		}
		return d.record(ctx, tx, Actor{}, Event{Action: "audit.pruned", Details: map[string]any{"entries": removed, "last_seq": last, "last_hash": hash}})
	})
	return removed, err
}
