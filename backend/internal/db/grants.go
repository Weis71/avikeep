package db

import (
	"context"
	"errors"
	"time"

	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"

	"avikeep/internal/company"
)

// Principal is who access is given to: a person, a group, or everybody in
// the company when both are nil.
type Principal struct {
	UserID  *uuid.UUID
	GroupID *uuid.UUID
}

func (p Principal) everyone() bool { return p.UserID == nil && p.GroupID == nil }

// Grant gives access to a space, or to an item and what is below it.
type Grant struct {
	ID        uuid.UUID
	SpaceID   uuid.UUID
	ItemID    *uuid.UUID
	Principal        // who
	Name      string // of the person or group
	Email     string
	AvatarAt  *time.Time
	Members   int // of the group
	Role      int
	CreatedAt time.Time
	// From names the folder above that the access comes from; nil when it was
	// given right here. "" is the space as a whole.
	From *string
}

// ErrPersonalWhole: a personal space cannot be shared as a whole.
var ErrPersonalWhole = errors.New("a personal space cannot be shared as a whole")

// GrantTarget is what access is given to: an item, or a whole space.
type GrantTarget struct {
	Space uuid.UUID
	Item  *uuid.UUID
}

// target returns the space and the item, if the person has the role there.
// Team folders belong to the company: who gets into one as a whole is also up
// to administrators with the permission office, who do not have to open it.
func (d *DB) target(ctx context.Context, q querier, who Actor, t GrantTarget, role int, office company.Permission, lock bool) (*Space, *Item, error) {
	var it *Item
	if t.Item != nil {
		var err error
		if it, err = getItem(ctx, q, who, *t.Item, RoleView); err != nil {
			return nil, nil, err
		}
		t.Space = it.SpaceID
	}
	s, err := getSpace(ctx, q, who, t.Space, lock)
	if err != nil {
		return nil, nil, err
	}
	if it == nil {
		if s.Kind == Team && company.Role(who.Role).Can(office) {
			return s, nil, nil
		}
		return s, nil, s.need(role)
	}
	if lock { // read again now that nobody can move it
		if it, err = getItem(ctx, q, who, it.ID, role); err != nil {
			return nil, nil, err
		}
		if it.SpaceID != s.ID {
			return nil, nil, ErrNotFound
		}
	}
	return s, it, it.need(role)
}

func targetEvent(s *Space, it *Item, action string, details map[string]any) Event {
	if it != nil {
		return it.event(action, details)
	}
	return s.event(action, "space", s.ID.String(), s.Label(), details)
}

// ListGrants returns who has access to an item or a space, including access
// that comes from the folders above.
func (d *DB) ListGrants(ctx context.Context, who Actor, t GrantTarget) (*Space, []Grant, error) {
	s, it, err := d.target(ctx, d.Pool, who, t, RoleView, company.ViewSpaces, false)
	if err != nil {
		return nil, nil, err
	}
	path := []uuid.UUID{}
	if it != nil {
		path = it.path()
	}
	rows, err := d.Pool.Query(ctx, `
		SELECT g.id, g.space_id, g.item_id, g.user_id, g.group_id, COALESCE(u.full_name, gr.name, ''), COALESCE(u.email, ''),
		       (SELECT a.updated_at FROM avatars a WHERE a.user_id = g.user_id),
		       (SELECT count(*) FROM group_members m WHERE m.group_id = g.group_id), g.role, g.created_at,
		       CASE WHEN g.item_id IS NOT DISTINCT FROM $3 THEN NULL ELSE COALESCE(i.name, '') END
		  FROM grants g LEFT JOIN users u ON u.id = g.user_id LEFT JOIN groups gr ON gr.id = g.group_id LEFT JOIN items i ON i.id = g.item_id
		 WHERE g.space_id = $1 AND (g.item_id IS NULL OR g.item_id = ANY ($2))
		 ORDER BY g.role DESC, g.everyone DESC, lower(COALESCE(gr.name, u.full_name)), g.id`, s.ID, path, t.Item)
	if err != nil {
		return nil, nil, err
	}
	list, err := pgx.CollectRows(rows, func(row pgx.CollectableRow) (Grant, error) {
		var g Grant
		err := row.Scan(&g.ID, &g.SpaceID, &g.ItemID, &g.UserID, &g.GroupID, &g.Name, &g.Email, &g.AvatarAt, &g.Members, &g.Role, &g.CreatedAt, &g.From)
		return g, err
	})
	return s, list, err
}

// principalName names who access is given to, and refuses people who no
// longer exist or cannot sign in.
func principalName(ctx context.Context, q querier, p Principal) (name string, err error) {
	switch {
	case p.UserID != nil:
		err = q.QueryRow(ctx, `SELECT email FROM users WHERE id = $1 AND status = 'active'`, *p.UserID).Scan(&name)
	case p.GroupID != nil:
		err = q.QueryRow(ctx, `SELECT name FROM groups WHERE id = $1`, *p.GroupID).Scan(&name)
	default:
		return "everyone", nil
	}
	return name, notFound(err)
}

// SetGrant gives somebody access, or changes the role they have. It returns
// whether they had none here before. Nobody gives access to themselves, not
// through a group or as one of everybody either: an administrator opens a space
// with a visit, for a reason and for a while.
func (d *DB) SetGrant(ctx context.Context, who Actor, t GrantTarget, p Principal, role int) (added bool, err error) {
	err = d.tx(ctx, func(tx pgx.Tx) error {
		s, it, err := d.target(ctx, tx, who, t, RoleManage, company.ManageSpaces, true)
		if err != nil {
			return err
		}
		if it == nil && s.Kind == Personal {
			return ErrPersonalWhole
		}
		own := s.Own
		if it != nil {
			own = it.Own
		}
		if own < RoleManage && role > own {
			mine, err := includes(ctx, tx, p, who.ID)
			if err != nil {
				return err
			}
			if mine {
				return ErrNotAllowed
			}
		}
		if p.UserID != nil && s.OwnerID != nil && *p.UserID == *s.OwnerID {
			return ErrNotAllowed // it is theirs already
		}
		name, err := principalName(ctx, tx, p)
		if err != nil {
			return err
		}
		var before int
		err = tx.QueryRow(ctx, `SELECT role FROM grants WHERE space_id = $1 AND item_id IS NOT DISTINCT FROM $2 AND user_id IS NOT DISTINCT FROM $3 AND group_id IS NOT DISTINCT FROM $4`,
			s.ID, t.Item, p.UserID, p.GroupID).Scan(&before)
		if added = errors.Is(err, pgx.ErrNoRows); err != nil && !added {
			return err
		}
		if before == role {
			return nil
		}
		if _, err := tx.Exec(ctx, `
			INSERT INTO grants (space_id, item_id, user_id, group_id, everyone, role, created_by) VALUES ($1, $2, $3, $4, $5, $6, $7)
			ON CONFLICT (space_id, item_id, user_id, group_id) DO UPDATE SET role = $6`, s.ID, t.Item, p.UserID, p.GroupID, p.everyone(), role, who.ID); err != nil {
			return err
		}
		action, details := "access.granted", map[string]any{"to": name, "role": role}
		if !added {
			action = "access.changed"
			details["from"] = before
		}
		return d.record(ctx, tx, who, targetEvent(s, it, action, details))
	})
	return added, err
}

// includes reports whether a grant to p reaches the person.
func includes(ctx context.Context, tx pgx.Tx, p Principal, user uuid.UUID) (yes bool, err error) {
	switch {
	case p.UserID != nil:
		return *p.UserID == user, nil
	case p.GroupID != nil:
		err = tx.QueryRow(ctx, `SELECT EXISTS (SELECT 1 FROM group_members WHERE group_id = $1 AND user_id = $2)`, *p.GroupID, user).Scan(&yes)
		return yes, err
	}
	return true, nil
}

// RemoveGrant takes access away. People may always give up their own.
func (d *DB) RemoveGrant(ctx context.Context, who Actor, id uuid.UUID) error {
	return d.tx(ctx, func(tx pgx.Tx) error {
		var t GrantTarget
		var p Principal
		if err := tx.QueryRow(ctx, `SELECT space_id, item_id, user_id, group_id FROM grants WHERE id = $1`, id).Scan(&t.Space, &t.Item, &p.UserID, &p.GroupID); err != nil {
			return notFound(err)
		}
		role := RoleManage
		if p.UserID != nil && *p.UserID == who.ID {
			role = RoleView
		}
		s, it, err := d.target(ctx, tx, who, t, role, company.ManageSpaces, true)
		if err != nil {
			return err
		}
		name := "?"
		if p.UserID != nil {
			err = tx.QueryRow(ctx, `SELECT email FROM users WHERE id = $1`, *p.UserID).Scan(&name)
		} else {
			name, err = principalName(ctx, tx, p)
		}
		if err != nil {
			return err
		}
		if err := one(tx.Exec(ctx, `DELETE FROM grants WHERE id = $1`, id)); err != nil {
			return err
		}
		return d.record(ctx, tx, who, targetEvent(s, it, "access.removed", map[string]any{"to": name}))
	})
}

// PeopleWithAccess returns the people a grant to p reaches, for telling them.
func (d *DB) PeopleWithAccess(ctx context.Context, p Principal, limit int) ([]uuid.UUID, error) {
	rows, err := d.Pool.Query(ctx, `
		SELECT u.id FROM users u WHERE u.status = 'active'
		   AND (($1::uuid IS NULL AND $2::uuid IS NULL) OR u.id = $1 OR u.id IN (SELECT m.user_id FROM group_members m WHERE m.group_id = $2)) LIMIT $3`, p.UserID, p.GroupID, limit)
	if err != nil {
		return nil, err
	}
	return pgx.CollectRows(rows, pgx.RowTo[uuid.UUID])
}

// ── Groups ──────────────────────────────────────────────────────────────────

// Group is a set of people that access can be given to.
type Group struct {
	ID          uuid.UUID
	Name        string
	Description string
	Members     int
	Spaces      int // team folders the group has access to
	CreatedAt   time.Time
}

// ListGroups returns all groups.
func (d *DB) ListGroups(ctx context.Context) ([]Group, error) {
	rows, err := d.Pool.Query(ctx, `
		SELECT g.id, g.name, g.description, (SELECT count(*) FROM group_members m WHERE m.group_id = g.id),
		       (SELECT count(*) FROM grants x WHERE x.group_id = g.id AND x.item_id IS NULL), g.created_at
		  FROM groups g ORDER BY lower(g.name)`)
	if err != nil {
		return nil, err
	}
	return pgx.CollectRows(rows, pgx.RowToStructByPos[Group])
}

func groupEvent(action string, id uuid.UUID, name string, details map[string]any) Event {
	return Event{Action: action, TargetType: "group", TargetID: id.String(), TargetLabel: name, Details: details}
}

// CreateGroup makes a group.
func (d *DB) CreateGroup(ctx context.Context, who Actor, name, description string) (uuid.UUID, error) {
	var id uuid.UUID
	err := d.tx(ctx, func(tx pgx.Tx) error {
		err := tx.QueryRow(ctx, `INSERT INTO groups (name, description) VALUES ($1, $2) RETURNING id`, name, description).Scan(&id)
		if violates(err, "groups_name") {
			return ErrNameTaken
		}
		if err != nil {
			return err
		}
		return d.record(ctx, tx, who, groupEvent("group.created", id, name, nil))
	})
	return id, err
}

// ChangeGroup renames or describes a group.
func (d *DB) ChangeGroup(ctx context.Context, who Actor, id uuid.UUID, name, description string) error {
	return d.tx(ctx, func(tx pgx.Tx) error {
		var old string
		if err := tx.QueryRow(ctx, `SELECT name FROM groups WHERE id = $1 FOR UPDATE`, id).Scan(&old); err != nil {
			return notFound(err)
		}
		_, err := tx.Exec(ctx, `UPDATE groups SET name = $2, description = $3 WHERE id = $1`, id, name, description)
		if violates(err, "groups_name") {
			return ErrNameTaken
		}
		if err != nil {
			return err
		}
		return d.record(ctx, tx, who, groupEvent("group.changed", id, name, map[string]any{"from": old}))
	})
}

// DeleteGroup removes a group; its members lose what it gave them.
func (d *DB) DeleteGroup(ctx context.Context, who Actor, id uuid.UUID) error {
	return d.tx(ctx, func(tx pgx.Tx) error {
		var name string
		var members, grants int
		if err := tx.QueryRow(ctx, `SELECT count(*) FROM group_members WHERE group_id = $1`, id).Scan(&members); err != nil {
			return err
		}
		if err := tx.QueryRow(ctx, `SELECT count(*) FROM grants WHERE group_id = $1`, id).Scan(&grants); err != nil {
			return err
		}
		if err := tx.QueryRow(ctx, `DELETE FROM groups WHERE id = $1 RETURNING name`, id).Scan(&name); err != nil {
			return notFound(err)
		}
		return d.record(ctx, tx, who, groupEvent("group.deleted", id, name, map[string]any{"members": members, "grants": grants}))
	})
}

// GroupsOf returns the groups a person is in.
func (d *DB) GroupsOf(ctx context.Context, user uuid.UUID) ([]Group, error) {
	return many[Group](ctx, d.Pool, `
		SELECT g.id, g.name, g.description, 0, 0, g.created_at FROM groups g JOIN group_members m ON m.group_id = g.id
		 WHERE m.user_id = $1 ORDER BY lower(g.name)`, user)
}

// GroupMembers returns the people in a group.
func (d *DB) GroupMembers(ctx context.Context, id uuid.UUID) ([]DirectoryEntry, error) {
	rows, err := d.Pool.Query(ctx, `
		SELECT u.id, u.full_name, u.email, (SELECT a.updated_at FROM avatars a WHERE a.user_id = u.id)
		  FROM group_members m JOIN users u ON u.id = m.user_id WHERE m.group_id = $1 ORDER BY lower(u.full_name)`, id)
	if err != nil {
		return nil, err
	}
	return pgx.CollectRows(rows, pgx.RowToStructByPos[DirectoryEntry])
}

// SetGroupMember puts somebody into a group, or takes them out.
func (d *DB) SetGroupMember(ctx context.Context, who Actor, group, user uuid.UUID, member bool) error {
	return d.tx(ctx, func(tx pgx.Tx) error {
		var name, email string
		if err := tx.QueryRow(ctx, `SELECT g.name, u.email FROM groups g, users u WHERE g.id = $1 AND u.id = $2`, group, user).Scan(&name, &email); err != nil {
			return notFound(err)
		}
		if member && user == who.ID {
			// Joining a group is giving oneself what the group has.
			var more bool
			if err := tx.QueryRow(ctx, `
				SELECT EXISTS (SELECT 1 FROM grants g LEFT JOIN items i ON i.id = g.item_id
				                WHERE g.group_id = $1 AND own_role($2, g.space_id, COALESCE(i.ancestors || i.id, '{}')) < g.role)`, group, who.ID).Scan(&more); err != nil {
				return err
			}
			if more {
				return ErrNotAllowed
			}
		}
		sql, action := `DELETE FROM group_members WHERE group_id = $1 AND user_id = $2`, "group.member_removed"
		if member {
			sql, action = `INSERT INTO group_members (group_id, user_id) VALUES ($1, $2) ON CONFLICT DO NOTHING`, "group.member_added"
		}
		tag, err := tx.Exec(ctx, sql, group, user)
		if err != nil || tag.RowsAffected() == 0 {
			return err
		}
		return d.record(ctx, tx, who, groupEvent(action, group, name, map[string]any{"person": email, "person_id": user}))
	})
}
