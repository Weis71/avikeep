package db

import (
	"context"
	"errors"
	"fmt"
	"slices"
	"time"

	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"

	"avikeep/internal/company"
)

// What somebody may do in a space or with an item. Each includes the one
// before.
const (
	RoleView   = 1
	RoleEdit   = 2
	RoleManage = 3
)

// Kinds of spaces.
const (
	Personal = "personal"
	Team     = "team"
)

var (
	// ErrReadOnly: the person may see it, but not do this to it.
	ErrReadOnly = errors.New("not allowed with this access")
	// ErrQuota: the space has no room for it.
	ErrQuota = errors.New("not enough space")
	// ErrNameTaken: there is something with this name already.
	ErrNameTaken = errors.New("the name is taken")
	// ErrConfirm: what was typed to confirm is not the name of the thing.
	ErrConfirm = errors.New("not the name to confirm with")
)

// Access is what somebody may do, and why.
type Access struct {
	Own   int        // in their own right
	Visit *uuid.UUID // an administrator visit that is open in this session
}

// Role is what the person may do altogether.
func (a Access) Role() int {
	if a.Visit != nil {
		return RoleManage
	}
	return a.Own
}

func (a Access) visitID() uuid.UUID {
	if a.Visit == nil {
		return uuid.Nil
	}
	return *a.Visit
}

// need tells apart what a person must not learn about and what they may see
// but not change.
func (a Access) need(role int) error {
	switch {
	case a.Role() == 0:
		return ErrNotFound
	case a.Role() < role:
		return ErrReadOnly
	}
	return nil
}

// Space is a tree of files with a quota.
type Space struct {
	ID          uuid.UUID
	Kind        string
	OwnerID     *uuid.UUID
	OwnerName   string
	OwnerEmail  string
	Name        string // of a team folder
	Description string
	QuotaBytes  *int64
	UsedBytes   int64
	Reserved    int64
	CreatedAt   time.Time
	Access
}

// Label names a space for the audit log.
func (s *Space) Label() string {
	if s.Kind == Personal {
		return s.OwnerEmail
	}
	return s.Name
}

func (s *Space) event(action, targetType, targetID, label string, details map[string]any) Event {
	return Event{Action: action, TargetType: targetType, TargetID: targetID, TargetLabel: label, SpaceID: s.ID, VisitID: s.visitID(), Details: details}
}

// $1 and $2 are always the person and their session.
const spaceCols = `s.id, s.kind, s.owner_id, COALESCE(o.full_name, ''), COALESCE(o.email, ''), COALESCE(s.name, ''), s.description,
	s.quota_bytes, s.used_bytes, s.reserved_bytes, s.created_at, own_role($1, s.id, '{}'), open_visit($1, $2, s.id)`
const spaceFrom = ` FROM spaces s LEFT JOIN users o ON o.id = s.owner_id `

func (s *Space) fields() []any {
	return []any{&s.ID, &s.Kind, &s.OwnerID, &s.OwnerName, &s.OwnerEmail, &s.Name, &s.Description,
		&s.QuotaBytes, &s.UsedBytes, &s.Reserved, &s.CreatedAt, &s.Own, &s.Visit}
}

func scanSpace(row pgx.CollectableRow) (Space, error) {
	var s Space
	return s, row.Scan(s.fields()...)
}

// getSpace reads a space, whatever the person may do with it. With lock it
// holds the row: everything that changes the tree or the usage of a space
// takes its turn there.
func getSpace(ctx context.Context, q querier, who Actor, id uuid.UUID, lock bool) (*Space, error) {
	if lock {
		if _, err := q.Exec(ctx, `SELECT 1 FROM spaces WHERE id = $1 FOR NO KEY UPDATE`, id); err != nil {
			return nil, err
		}
	}
	s := &Space{}
	return s, notFound(q.QueryRow(ctx, `SELECT `+spaceCols+spaceFrom+`WHERE s.id = $3`, who.ID, who.SessionID, id).Scan(s.fields()...))
}

// lockSpaces locks several spaces in the one order everybody uses.
func lockSpaces(ctx context.Context, tx pgx.Tx, who Actor, ids ...uuid.UUID) (map[uuid.UUID]*Space, error) {
	slices.SortFunc(ids, func(a, b uuid.UUID) int { return slices.Compare(a[:], b[:]) })
	out := map[uuid.UUID]*Space{}
	for _, id := range slices.Compact(ids) {
		s, err := getSpace(ctx, tx, who, id, true)
		if err != nil {
			return nil, err
		}
		out[id] = s
	}
	return out, nil
}

// room checks that more bytes fit. The space has to be locked.
func (s *Space) room(more int64) error {
	if s.QuotaBytes != nil && more > 0 && s.UsedBytes+s.Reserved+more > *s.QuotaBytes {
		return ErrQuota
	}
	return nil
}

// GetSpace returns a space the person may open.
func (d *DB) GetSpace(ctx context.Context, who Actor, id uuid.UUID) (*Space, error) {
	s, err := getSpace(ctx, d.Pool, who, id, false)
	if err != nil {
		return nil, err
	}
	return s, s.need(RoleView)
}

// ListSpaces returns the person's own space, the team folders they are in and
// the ones an open visit lets them into.
func (d *DB) ListSpaces(ctx context.Context, who Actor) ([]Space, error) {
	rows, err := d.Pool.Query(ctx, `SELECT * FROM (SELECT `+spaceCols+spaceFrom+`
		 WHERE s.id IN (SELECT id FROM spaces WHERE owner_id = $1
		                UNION SELECT g.space_id FROM grants g WHERE g.item_id IS NULL
		                         AND (g.everyone OR g.user_id = $1 OR g.group_id IN (SELECT m.group_id FROM group_members m WHERE m.user_id = $1))
		                UNION SELECT v.space_id FROM admin_visits v WHERE v.admin_id = $1 AND v.session_id = $2 AND v.ended_at IS NULL))
		 x (id, kind, owner_id, owner_name, owner_email, name, description, quota, used, reserved, created_at, own, visit)
		 WHERE own > 0 OR visit IS NOT NULL ORDER BY kind, lower(name)`, who.ID, who.SessionID)
	if err != nil {
		return nil, err
	}
	return pgx.CollectRows(rows, scanSpace)
}

// PersonalSpace returns the space of a person.
func (d *DB) PersonalSpace(ctx context.Context, user uuid.UUID) (*Space, error) {
	var id uuid.UUID
	if err := d.Pool.QueryRow(ctx, `SELECT id FROM spaces WHERE owner_id = $1`, user).Scan(&id); err != nil {
		return nil, notFound(err)
	}
	return getSpace(ctx, d.Pool, Actor{ID: user}, id, false)
}

// ── Administration of spaces ────────────────────────────────────────────────

// SpaceRow is a line of the list of all spaces.
type SpaceRow struct {
	Space
	Files      int64
	TrashBytes int64
	Members    int // people and groups with access to the whole space
}

// ListAllSpaces is for administrators: every space, without its content.
func (d *DB) ListAllSpaces(ctx context.Context, who Actor, kind, search string, limit, offset int) ([]SpaceRow, int, error) {
	const where = `WHERE ($3 = '' OR s.kind = $3) AND ($4 = '' OR strpos(lower(COALESCE(s.name, o.full_name)), lower($4)) > 0 OR strpos(COALESCE(o.email, ''), lower($4)) > 0)`
	var total int
	if err := d.Pool.QueryRow(ctx, `SELECT count(*)`+spaceFrom+`WHERE $1::uuid IS NOT NULL AND $2::uuid IS NOT NULL AND `+where[6:], who.ID, who.SessionID, kind, search).Scan(&total); err != nil {
		return nil, 0, err
	}
	rows, err := d.Pool.Query(ctx, `SELECT `+spaceCols+`,
		(SELECT count(*) FROM items i WHERE i.space_id = s.id AND i.kind = 'file' AND i.trash_id IS NULL),
		(SELECT COALESCE(sum(t.size_bytes), 0)::bigint FROM trash t WHERE t.space_id = s.id),
		(SELECT count(*) FROM grants g WHERE g.space_id = s.id AND g.item_id IS NULL)`+
		spaceFrom+where+` ORDER BY s.kind DESC, s.used_bytes DESC, s.id LIMIT $5 OFFSET $6`, who.ID, who.SessionID, kind, search, limit, offset)
	if err != nil {
		return nil, 0, err
	}
	out, err := pgx.CollectRows(rows, func(row pgx.CollectableRow) (SpaceRow, error) {
		var r SpaceRow
		return r, row.Scan(append(r.fields(), &r.Files, &r.TrashBytes, &r.Members)...)
	})
	return out, total, err
}

// NewTeamFolder is a team folder an administrator makes.
type NewTeamFolder struct {
	Name        string
	Description string
	Quota       *int64
	Managers    []uuid.UUID
}

// CreateTeamFolder makes a team folder and its first managers.
func (d *DB) CreateTeamFolder(ctx context.Context, who Actor, n NewTeamFolder) (uuid.UUID, error) {
	var id uuid.UUID
	err := d.tx(ctx, func(tx pgx.Tx) error {
		err := tx.QueryRow(ctx, `INSERT INTO spaces (kind, name, description, quota_bytes) VALUES ('team', $1, $2, $3) RETURNING id`,
			n.Name, n.Description, n.Quota).Scan(&id)
		if violates(err, "spaces_team_name") {
			return ErrNameTaken
		}
		if err != nil {
			return err
		}
		if err := addManagers(ctx, tx, who, id, n.Managers); err != nil {
			return err
		}
		return d.record(ctx, tx, who, Event{Action: "space.created", TargetType: "space", TargetID: id.String(), TargetLabel: n.Name, SpaceID: id,
			Details: map[string]any{"quota": n.Quota, "managers": len(n.Managers)}})
	})
	return id, err
}

func addManagers(ctx context.Context, tx pgx.Tx, who Actor, space uuid.UUID, managers []uuid.UUID) error {
	if len(managers) == 0 {
		return nil
	}
	tag, err := tx.Exec(ctx, `
		INSERT INTO grants (space_id, user_id, role, created_by) SELECT $1, u.id, 3, $2 FROM users u WHERE u.id = ANY ($3)
		ON CONFLICT (space_id, item_id, user_id, group_id) DO UPDATE SET role = 3`, space, nullID(who.ID), managers)
	if err != nil {
		return err
	}
	if int(tag.RowsAffected()) != len(managers) {
		return ErrNotFound
	}
	return nil
}

// SpaceChange is what an administrator may change about a space. Nil fields
// stay as they are. Name and Description apply to team folders.
type SpaceChange struct {
	Name        *string
	Description *string
	Quota       **int64
}

// ChangeSpace applies it.
func (d *DB) ChangeSpace(ctx context.Context, who Actor, id uuid.UUID, c SpaceChange) error {
	return d.tx(ctx, func(tx pgx.Tx) error {
		s, err := getSpace(ctx, tx, who, id, true)
		if err != nil {
			return err
		}
		details := map[string]any{}
		if s.Kind == Team && c.Name != nil && *c.Name != s.Name {
			details["name"] = map[string]any{"from": s.Name, "to": *c.Name}
			_, err := tx.Exec(ctx, `UPDATE spaces SET name = $2, updated_at = now() WHERE id = $1`, id, *c.Name)
			if violates(err, "spaces_team_name") {
				return ErrNameTaken
			}
			if err != nil {
				return err
			}
		}
		if s.Kind == Team && c.Description != nil && *c.Description != s.Description {
			details["description"] = *c.Description
			if _, err := tx.Exec(ctx, `UPDATE spaces SET description = $2, updated_at = now() WHERE id = $1`, id, *c.Description); err != nil {
				return err
			}
		}
		if c.Quota != nil {
			details["quota"] = map[string]any{"from": s.QuotaBytes, "to": *c.Quota}
			if _, err := tx.Exec(ctx, `UPDATE spaces SET quota_bytes = $2, updated_at = now() WHERE id = $1`, id, *c.Quota); err != nil {
				return err
			}
		}
		if len(details) == 0 {
			return nil
		}
		return d.record(ctx, tx, who, s.event("space.changed", "space", id.String(), s.Label(), details))
	})
}

// DeleteTeamFolder deletes a team folder with everything in it, at once and
// for good. confirm has to be its name.
func (d *DB) DeleteTeamFolder(ctx context.Context, who Actor, id uuid.UUID, confirm string) error {
	return d.tx(ctx, func(tx pgx.Tx) error {
		s, err := getSpace(ctx, tx, who, id, true)
		if err != nil {
			return err
		}
		if s.Kind != Team {
			return ErrNotAllowed
		}
		if confirm != s.Name {
			return ErrConfirm
		}
		if _, err := tx.Exec(ctx, `DELETE FROM spaces WHERE id = $1`, id); err != nil {
			return err
		}
		return d.record(ctx, tx, who, s.event("space.deleted", "space", id.String(), s.Name, map[string]any{"bytes": s.UsedBytes}))
	})
}

// bequeathSpace turns the space of somebody who leaves into a team folder.
// Their folder backups, documents and AI conversations were encrypted for them
// alone and go with them, before the space does: after that nobody would take
// them off its usage.
func bequeathSpace(ctx context.Context, tx pgx.Tx, who Actor, leaving uuid.UUID, heir Heir) error {
	for _, sql := range []string{`DELETE FROM backup_snapshots WHERE user_id = $1`, `DELETE FROM backup_packs WHERE user_id = $1`, `DELETE FROM workspace_documents WHERE user_id = $1`,
		`DELETE FROM ai_conversations WHERE user_id = $1`} {
		if _, err := tx.Exec(ctx, sql, leaving); err != nil {
			return err
		}
	}
	var id uuid.UUID
	if err := tx.QueryRow(ctx, `SELECT id FROM spaces WHERE owner_id = $1 FOR UPDATE`, leaving).Scan(&id); err != nil {
		return notFound(err)
	}
	_, err := tx.Exec(ctx, `UPDATE spaces SET kind = 'team', owner_id = NULL, name = $2, updated_at = now() WHERE id = $1`, id, heir.TeamFolder)
	if violates(err, "spaces_team_name") {
		return ErrNameTaken
	}
	if err != nil {
		return err
	}
	if heir.Manager == uuid.Nil {
		return nil
	}
	return addManagers(ctx, tx, who, id, []uuid.UUID{heir.Manager})
}

// ── Administrator visits ────────────────────────────────────────────────────

// Visit is an administrator opening a space that is not theirs.
type Visit struct {
	ID        uuid.UUID
	SpaceID   uuid.UUID
	Space     string
	Kind      string
	AdminID   *uuid.UUID
	Admin     string
	Reason    string
	CreatedAt time.Time
	ExpiresAt time.Time
	EndedAt   *time.Time
}

// ErrPersonalClosed: the company does not let administrators open personal
// files.
var ErrPersonalClosed = errors.New("administrators may not open personal files on this server")

// StartVisit opens a space to an administrator, for a while and only in the
// session they use. It returns the visit and, for a personal space, whose it
// is, so that person can be told.
func (d *DB) StartVisit(ctx context.Context, who Actor, space uuid.UUID, reason string, d2 time.Duration) (id uuid.UUID, owner *uuid.UUID, err error) {
	if !company.Role(who.Role).Can(company.OpenFiles) {
		return uuid.Nil, nil, ErrNotAllowed
	}
	err = d.tx(ctx, func(tx pgx.Tx) error {
		s, err := getSpace(ctx, tx, who, space, true)
		if err != nil {
			return err
		}
		if s.OwnerID != nil && *s.OwnerID == who.ID {
			return ErrNotAllowed
		}
		c, err := getCompany(ctx, tx)
		if err != nil {
			return err
		}
		if s.Kind == Personal && !c.Policy.AdminsOpenPersonal {
			return ErrPersonalClosed
		}
		if _, err := tx.Exec(ctx, `UPDATE admin_visits SET ended_at = now() WHERE space_id = $1 AND admin_id = $2 AND ended_at IS NULL`, space, who.ID); err != nil {
			return err
		}
		if err := tx.QueryRow(ctx, `
			INSERT INTO admin_visits (admin_id, session_id, space_id, reason, expires_at)
			VALUES ($1, $2, $3, $4, now() + make_interval(secs => $5)) RETURNING id`, who.ID, who.SessionID, space, reason, seconds(d2)).Scan(&id); err != nil {
			return err
		}
		owner = s.OwnerID
		s.Visit = &id
		return d.record(ctx, tx, who, s.event("visit.started", "space", space.String(), s.Label(), map[string]any{"reason": reason, "minutes": int(d2.Minutes())}))
	})
	return id, owner, err
}

// EndVisit closes a visit of the administrator themselves.
func (d *DB) EndVisit(ctx context.Context, who Actor, id uuid.UUID) error {
	return d.tx(ctx, func(tx pgx.Tx) error {
		var space uuid.UUID
		if err := tx.QueryRow(ctx, `UPDATE admin_visits SET ended_at = now() WHERE id = $1 AND admin_id = $2 AND ended_at IS NULL RETURNING space_id`, id, who.ID).Scan(&space); err != nil {
			return notFound(err)
		}
		s, err := getSpace(ctx, tx, who, space, false)
		if err != nil {
			return err
		}
		s.Visit = &id
		return d.record(ctx, tx, who, s.event("visit.ended", "space", space.String(), s.Label(), nil))
	})
}

// ListVisits returns visits, the latest first: to one space, or to all of
// them when space is uuid.Nil.
func (d *DB) ListVisits(ctx context.Context, space uuid.UUID, limit int) ([]Visit, error) {
	rows, err := d.Pool.Query(ctx, `
		SELECT v.id, v.space_id, COALESCE(s.name, o.email, ''), s.kind, v.admin_id, COALESCE(a.full_name, ''), v.reason, v.created_at, v.expires_at, v.ended_at
		  FROM admin_visits v JOIN spaces s ON s.id = v.space_id LEFT JOIN users o ON o.id = s.owner_id LEFT JOIN users a ON a.id = v.admin_id
		 WHERE $1::uuid IS NULL OR v.space_id = $1 ORDER BY v.created_at DESC LIMIT $2`, nullID(space), limit)
	if err != nil {
		return nil, err
	}
	return pgx.CollectRows(rows, pgx.RowToStructByPos[Visit])
}

// personalUse is what people store outside their files. It counts in their own
// space (count_personal in the migration does the counting).
const personalUse = `SELECT user_id, size_bytes FROM backup_packs
	UNION ALL SELECT user_id, size_bytes FROM workspace_document_content
	UNION ALL SELECT user_id, size_bytes FROM workspace_document_versions
	UNION ALL SELECT user_id, size_bytes FROM workspace_collab_content
	UNION ALL SELECT user_id, size_bytes FROM ai_conversations`

// checkVaultUsage does what CheckUsage does for confidential spaces.
func (d *DB) checkVaultUsage(ctx context.Context) (wrong int, err error) {
	const differs = `SELECT s.id, x.used, x.reserved FROM vault_spaces s CROSS JOIN LATERAL (
		SELECT (SELECT COALESCE(sum(size_bytes), 0) FROM vault_space_contents WHERE space_id = s.id) AS used,
		       (SELECT COALESCE(sum(size_bytes), 0) FROM vault_space_uploads WHERE space_id = s.id) AS reserved) x
		WHERE (s.used_bytes, s.reserved_bytes) IS DISTINCT FROM (x.used, x.reserved)`
	ids, err := column[uuid.UUID](ctx, d.Pool, `SELECT id FROM (`+differs+`) y`)
	if err != nil {
		return 0, err
	}
	for _, id := range ids {
		err := d.tx(ctx, func(tx pgx.Tx) error {
			if _, err := tx.Exec(ctx, `SELECT 1 FROM vault_spaces WHERE id = $1 FOR NO KEY UPDATE`, id); err != nil {
				return err
			}
			_, err := tx.Exec(ctx, `UPDATE vault_spaces s SET used_bytes = y.used, reserved_bytes = y.reserved FROM (`+differs+` AND s.id = $1) y WHERE s.id = y.id`, id)
			return err
		})
		if err != nil {
			return wrong, fmt.Errorf("confidential space %s: %w", id, err)
		}
		wrong++
	}
	return wrong, nil
}

// CheckUsage compares the usage of every space with what is really there and
// corrects it. It returns how many were wrong, which should never happen.
func (d *DB) CheckUsage(ctx context.Context) (wrong int, err error) {
	// One statement sees one moment, and usage changes together with what it
	// counts. Whatever differs is looked at again with its space locked.
	ids, err := column[uuid.UUID](ctx, d.Pool, `
		WITH used (space_id, n) AS (
		       SELECT space_id, sum(n) FROM (
		              SELECT space_id, sum(size_bytes) AS n FROM items GROUP BY 1
		              UNION ALL SELECT space_id, sum(size_bytes) FROM file_versions GROUP BY 1
		              UNION ALL SELECT s.id, sum(p.n) FROM (`+personalUse+`) p (user_id, n) JOIN spaces s ON s.owner_id = p.user_id GROUP BY 1) x GROUP BY 1),
		     reserved (space_id, n) AS (SELECT space_id, sum(reserved_bytes) FROM uploads GROUP BY 1)
		SELECT s.id FROM spaces s LEFT JOIN used u ON u.space_id = s.id LEFT JOIN reserved r ON r.space_id = s.id
		 WHERE (s.used_bytes, s.reserved_bytes) IS DISTINCT FROM (COALESCE(u.n, 0), COALESCE(r.n, 0))`)
	if err != nil {
		return 0, err
	}
	for _, id := range ids {
		corrected := 0
		err := d.tx(ctx, func(tx pgx.Tx) error {
			if _, err := tx.Exec(ctx, `SELECT 1 FROM spaces WHERE id = $1 FOR NO KEY UPDATE`, id); err != nil {
				return err
			}
			tag, err := tx.Exec(ctx, `
				UPDATE spaces s SET used_bytes = x.used, reserved_bytes = x.reserved
				  FROM (SELECT (SELECT COALESCE(sum(size_bytes), 0) FROM items WHERE space_id = $1)
				             + (SELECT COALESCE(sum(size_bytes), 0) FROM file_versions WHERE space_id = $1)
				             + (SELECT COALESCE(sum(p.n), 0) FROM (`+personalUse+`) p (user_id, n) JOIN spaces o ON o.owner_id = p.user_id WHERE o.id = $1) AS used,
				               (SELECT COALESCE(sum(reserved_bytes), 0) FROM uploads WHERE space_id = $1) AS reserved) x
				 WHERE s.id = $1 AND (s.used_bytes, s.reserved_bytes) IS DISTINCT FROM (x.used, x.reserved)`, id)
			corrected = int(tag.RowsAffected())
			return err
		})
		if err != nil {
			return wrong, fmt.Errorf("space %s: %w", id, err)
		}
		wrong += corrected
	}
	confidential, err := d.checkVaultUsage(ctx)
	return wrong + confidential, err
}

// withinQuota makes a change to what a person stores outside their files and
// refuses it afterwards when it grew past their limit. What gets smaller always
// works. It takes the person's turn at their own space, so whatever else the
// change locks has to be locked before.
func withinQuota(ctx context.Context, tx pgx.Tx, user uuid.UUID, change func() error) error {
	const usage = `SELECT quota_bytes, used_bytes, reserved_bytes FROM spaces WHERE owner_id = $1`
	var s Space
	if err := tx.QueryRow(ctx, usage+` FOR NO KEY UPDATE`, user).Scan(&s.QuotaBytes, &s.UsedBytes, &s.Reserved); err != nil {
		return notFound(err)
	}
	if err := change(); err != nil {
		return err
	}
	before := s.UsedBytes
	if err := tx.QueryRow(ctx, usage, user).Scan(&s.QuotaBytes, &s.UsedBytes, &s.Reserved); err != nil {
		return err
	}
	if s.QuotaBytes != nil && s.UsedBytes > before && s.UsedBytes+s.Reserved > *s.QuotaBytes {
		return ErrQuota
	}
	return nil
}
