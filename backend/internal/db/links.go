package db

import (
	"context"
	"crypto/sha256"
	"errors"
	"time"

	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"

	"avikeep/internal/blob"
	"avikeep/internal/company"
	"avikeep/internal/keyring"
)

// States of a public link.
const (
	LinkPending  = "pending"
	LinkActive   = "active"
	LinkRejected = "rejected"
)

var (
	// ErrLinksOff: the company allows no public links.
	ErrLinksOff = errors.New("public links are switched off")
	// ErrLinkPassword: the company wants a password on every public link.
	ErrLinkPassword = errors.New("public links need a password")
	// ErrLinkTooLong: the link would live longer than the company allows.
	ErrLinkTooLong = errors.New("the link would last longer than allowed")
)

// Link is a public address of a file or folder.
type Link struct {
	ID           uuid.UUID
	ItemID       uuid.UUID
	ItemName     string
	ItemKind     string
	SpaceID      uuid.UUID
	MakerID      uuid.UUID
	Maker        string
	MakerEmail   string
	Label        string
	MayDownload  bool
	HasPassword  bool
	ExpiresAt    *time.Time // the link's own date or the company's limit, whichever is earlier
	MaxDownloads *int
	Downloads    int
	State        string
	DecisionNote string
	CreatedAt    time.Time
	LastUsedAt   *time.Time
	// Problem says why an active link does not open at the moment: "expired",
	// "used_up", "trashed", "maker", "needs_password", "links_off", or "".
	Problem string
}

// linkSQL lists links with why they would not open. A link opens only while
// its maker could still make it: an account that is active and manages the
// item in its own right, under the company's rules of today.
const linkSQL = `SELECT l.id, l.item_id, i.name, i.kind, i.space_id, l.created_by, u.full_name, u.email, l.label, l.may_download, l.password_hash IS NOT NULL,
	LEAST(l.expires_at, l.created_at + make_interval(days => c.link_max_days)), l.max_downloads, l.downloads, l.state, l.decision_note, l.created_at, l.last_used_at,
	CASE WHEN c.public_links = 'disabled' THEN 'links_off'
	     WHEN i.trash_id IS NOT NULL THEN 'trashed'
	     WHEN LEAST(l.expires_at, l.created_at + make_interval(days => c.link_max_days)) <= now() THEN 'expired'
	     WHEN l.max_downloads <= l.downloads THEN 'used_up'
	     WHEN u.status <> 'active' OR own_role(l.created_by, i.space_id, i.ancestors || i.id) < 3 THEN 'maker'
	     WHEN c.link_password_required AND l.password_hash IS NULL THEN 'needs_password'
	     ELSE '' END
	FROM links l JOIN items i ON i.id = l.item_id JOIN users u ON u.id = l.created_by CROSS JOIN company c `

func scanLink(row pgx.CollectableRow) (Link, error) {
	var l Link
	err := row.Scan(&l.ID, &l.ItemID, &l.ItemName, &l.ItemKind, &l.SpaceID, &l.MakerID, &l.Maker, &l.MakerEmail, &l.Label, &l.MayDownload, &l.HasPassword,
		&l.ExpiresAt, &l.MaxDownloads, &l.Downloads, &l.State, &l.DecisionNote, &l.CreatedAt, &l.LastUsedAt, &l.Problem)
	return l, err
}

func (l *Link) event(action string, details map[string]any) Event {
	return Event{Action: action, TargetType: "link", TargetID: l.ID.String(), TargetLabel: l.ItemName, SpaceID: l.SpaceID, Details: details}
}

func getLink(ctx context.Context, q querier, id uuid.UUID) (*Link, error) {
	rows, err := q.Query(ctx, linkSQL+`WHERE l.id = $1`, id)
	if err != nil {
		return nil, err
	}
	l, err := pgx.CollectExactlyOneRow(rows, scanLink)
	return &l, notFound(err)
}

// LinkSettings are what a link's maker decides. PasswordHash is argon2id, nil
// for none.
type LinkSettings struct {
	Label        string
	MayDownload  bool
	PasswordHash *string
	ExpiresAt    *time.Time
	MaxDownloads *int
}

// allowed checks settings against the company's rules.
func (n LinkSettings) allowed(p company.Policy, hasPassword bool, since time.Time) error {
	switch {
	case p.PublicLinks == company.LinksDisabled:
		return ErrLinksOff
	case p.LinkPasswordRequired && !hasPassword:
		return ErrLinkPassword
	case p.LinkMaxDays != nil && (n.ExpiresAt == nil || n.ExpiresAt.After(since.Add(time.Duration(*p.LinkMaxDays)*24*time.Hour+time.Minute))):
		return ErrLinkTooLong
	}
	return nil
}

// CreateLink makes a public link. token is what its address contains; it is
// kept as a hash, and sealed so its maker can copy the address again. Where
// the company wants to approve links, it opens only after that.
func (d *DB) CreateLink(ctx context.Context, who Actor, item uuid.UUID, token string, n LinkSettings) (*Link, error) {
	var out *Link
	err := d.tx(ctx, func(tx pgx.Tx) error {
		_, it, err := d.target(ctx, tx, who, GrantTarget{Item: &item}, RoleManage, "", true)
		if err != nil {
			return err
		}
		if it.Own < RoleManage {
			return ErrNotAllowed // a visit is for looking, not for publishing
		}
		c, err := getCompany(ctx, tx)
		if err != nil {
			return err
		}
		if err := n.allowed(c.Policy, n.PasswordHash != nil, time.Now()); err != nil {
			return err
		}
		state := LinkActive
		if c.Policy.PublicLinks == company.LinksApproval && !company.Role(who.Role).Can(company.ManageLinks) {
			state = LinkPending
		}
		id := uuid.New()
		sum := sha256.Sum256([]byte(token))
		if _, err := tx.Exec(ctx, `
			INSERT INTO links (id, item_id, created_by, token_hash, token_sealed, label, may_download, password_hash, expires_at, max_downloads, state)
			VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11)`, id, item, who.ID, sum[:],
			d.Ring.Seal(keyring.Secrets, []byte(token), bindLink(id.String())...), n.Label, n.MayDownload, n.PasswordHash, n.ExpiresAt, n.MaxDownloads, state); err != nil {
			return err
		}
		if out, err = getLink(ctx, tx, id); err != nil {
			return err
		}
		return d.record(ctx, tx, who, out.event("link.created", map[string]any{"item": item, "state": state, "password": n.PasswordHash != nil,
			"expires": n.ExpiresAt, "download": n.MayDownload, "max_downloads": n.MaxDownloads}))
	})
	return out, err
}

// LinkFilter narrows a list of links.
type LinkFilter struct {
	Maker  uuid.UUID
	Item   uuid.UUID
	State  string
	Search string
}

// ListLinks returns links, the latest first. The caller decides which ones a
// person may see: their own, or all of them for administrators.
func (d *DB) ListLinks(ctx context.Context, f LinkFilter, limit, offset int) ([]Link, error) {
	rows, err := d.Pool.Query(ctx, linkSQL+`
		WHERE ($1::uuid IS NULL OR l.created_by = $1) AND ($2::uuid IS NULL OR l.item_id = $2) AND ($3 = '' OR l.state = $3)
		  AND ($4 = '' OR strpos(lower(i.name), lower($4)) > 0 OR strpos(u.email, lower($4)) > 0 OR strpos(lower(u.full_name), lower($4)) > 0)
		ORDER BY l.created_at DESC, l.id LIMIT $5 OFFSET $6`, nullID(f.Maker), nullID(f.Item), f.State, f.Search, limit, offset)
	if err != nil {
		return nil, err
	}
	return pgx.CollectRows(rows, scanLink)
}

// ItemLinks returns the links of an item: all of them to somebody who manages
// it, otherwise the person's own.
func (d *DB) ItemLinks(ctx context.Context, who Actor, item uuid.UUID) ([]Link, error) {
	it, err := getItem(ctx, d.Pool, who, item, RoleView)
	if err != nil {
		return nil, err
	}
	f := LinkFilter{Item: item}
	if it.Role() < RoleManage {
		f.Maker = who.ID
	}
	return d.ListLinks(ctx, f, 200, 0)
}

// LinkToken returns the token of a link to its maker, to copy its address.
func (d *DB) LinkToken(ctx context.Context, who Actor, id uuid.UUID) (string, error) {
	var sealed string
	if err := d.Pool.QueryRow(ctx, `SELECT token_sealed FROM links WHERE id = $1 AND created_by = $2`, id, who.ID).Scan(&sealed); err != nil {
		return "", notFound(err)
	}
	token, err := d.Ring.Open(keyring.Secrets, sealed, bindLink(id.String())...)
	return string(token), err
}

// ChangeLink replaces the settings of the person's own link. keepPassword
// leaves the password as it is. A link the company has to approve waits for
// that again when it is opened wider.
func (d *DB) ChangeLink(ctx context.Context, who Actor, id uuid.UUID, n LinkSettings, keepPassword bool) (*Link, error) {
	var out *Link
	err := d.tx(ctx, func(tx pgx.Tx) error {
		if _, err := tx.Exec(ctx, `SELECT 1 FROM links WHERE id = $1 FOR UPDATE`, id); err != nil {
			return err
		}
		l, err := getLink(ctx, tx, id)
		if err != nil {
			return err
		}
		if l.MakerID != who.ID {
			return ErrNotFound
		}
		c, err := getCompany(ctx, tx)
		if err != nil {
			return err
		}
		if err := n.allowed(c.Policy, n.PasswordHash != nil || (keepPassword && l.HasPassword), l.CreatedAt); err != nil {
			return err
		}
		state := l.State
		wider := (n.MayDownload && !l.MayDownload) || (l.HasPassword && !keepPassword && n.PasswordHash == nil) ||
			(l.ExpiresAt != nil && (n.ExpiresAt == nil || n.ExpiresAt.After(l.ExpiresAt.Add(time.Minute)))) ||
			(l.MaxDownloads != nil && (n.MaxDownloads == nil || *n.MaxDownloads > *l.MaxDownloads))
		if wider && state == LinkActive && c.Policy.PublicLinks == company.LinksApproval && !company.Role(who.Role).Can(company.ManageLinks) {
			state = LinkPending
		}
		if _, err := tx.Exec(ctx, `
			UPDATE links SET label = $2, may_download = $3, password_hash = CASE WHEN $4 THEN password_hash ELSE $5 END, expires_at = $6, max_downloads = $7, state = $8
			 WHERE id = $1`, id, n.Label, n.MayDownload, keepPassword, n.PasswordHash, n.ExpiresAt, n.MaxDownloads, state); err != nil {
			return err
		}
		if out, err = getLink(ctx, tx, id); err != nil {
			return err
		}
		return d.record(ctx, tx, who, out.event("link.changed", map[string]any{"state": state, "password": out.HasPassword, "expires": n.ExpiresAt, "download": n.MayDownload}))
	})
	return out, err
}

// DeleteLink ends a link: of the person themselves, of an item they manage,
// or any for administrators of links.
func (d *DB) DeleteLink(ctx context.Context, who Actor, id uuid.UUID) error {
	return d.tx(ctx, func(tx pgx.Tx) error {
		l, err := getLink(ctx, tx, id)
		if err != nil {
			return err
		}
		if l.MakerID != who.ID && !company.Role(who.Role).Can(company.ManageLinks) {
			if _, err := getItem(ctx, tx, who, l.ItemID, RoleManage); err != nil {
				return ErrNotFound
			}
		}
		if err := one(tx.Exec(ctx, `DELETE FROM links WHERE id = $1`, id)); err != nil {
			return err
		}
		return d.record(ctx, tx, who, l.event("link.removed", map[string]any{"item": l.ItemID, "maker": l.MakerEmail}))
	})
}

// DecideLink approves or refuses a link that waits. Nobody decides about
// their own.
func (d *DB) DecideLink(ctx context.Context, who Actor, id uuid.UUID, approve bool, note string) (*Link, error) {
	var l *Link
	err := d.tx(ctx, func(tx pgx.Tx) error {
		if _, err := tx.Exec(ctx, `SELECT 1 FROM links WHERE id = $1 FOR UPDATE`, id); err != nil {
			return err
		}
		var err error
		if l, err = getLink(ctx, tx, id); err != nil {
			return err
		}
		if l.State != LinkPending {
			return ErrNotFound
		}
		if l.MakerID == who.ID {
			return ErrNotAllowed
		}
		state, action := LinkRejected, "link.rejected"
		if approve {
			state, action = LinkActive, "link.approved"
		}
		if _, err := tx.Exec(ctx, `UPDATE links SET state = $2, decision_note = $3, decided_by = $4, decided_at = now() WHERE id = $1`, id, state, note, who.ID); err != nil {
			return err
		}
		l.State, l.DecisionNote = state, note
		return d.record(ctx, tx, who, l.event(action, map[string]any{"maker": l.MakerEmail, "note": note}))
	})
	return l, err
}

// ── The public side ─────────────────────────────────────────────────────────

// PublicLink is a link somebody opened by its address.
type PublicLink struct {
	Link
	PasswordHash string
}

// ErrLinkClosed: the link exists but does not open.
var ErrLinkClosed = errors.New("the link does not open")

// OpenLink finds a link by its token. It returns ErrNotFound for an unknown
// token and ErrLinkClosed for a link that does not open now.
func (d *DB) OpenLink(ctx context.Context, token string) (*PublicLink, error) {
	sum := sha256.Sum256([]byte(token))
	return d.publicLink(ctx, `l.token_hash = $1`, sum[:])
}

// ReopenLink does the same for a link that was opened before, by its id.
func (d *DB) ReopenLink(ctx context.Context, id uuid.UUID) (*PublicLink, error) {
	return d.publicLink(ctx, `l.id = $1`, id)
}

func (d *DB) publicLink(ctx context.Context, where string, arg any) (*PublicLink, error) {
	rows, err := d.Pool.Query(ctx, linkSQL+`WHERE `+where, arg)
	if err != nil {
		return nil, err
	}
	l, err := pgx.CollectExactlyOneRow(rows, scanLink)
	if err != nil {
		return nil, notFound(err)
	}
	p := &PublicLink{Link: l}
	if l.State != LinkActive || l.Problem != "" {
		return p, ErrLinkClosed
	}
	err = notFound(d.Pool.QueryRow(ctx, `SELECT COALESCE(password_hash, '') FROM links WHERE id = $1`, l.ID).Scan(&p.PasswordHash))
	return p, err
}

// PublicItem is what a visitor of a link sees of an item.
type PublicItem struct {
	ID       uuid.UUID
	ParentID *uuid.UUID
	Kind     string
	Name     string
	Mime     string
	Size     int64
	Updated  time.Time
	Blob     blob.Info
}

const publicItemSQL = `SELECT i.id, i.parent_id, i.kind, i.name, i.mime, i.size_bytes, i.updated_at,
	COALESCE(b.id, '00000000-0000-0000-0000-000000000000'), COALESCE(b.key_sealed, ''), COALESCE(b.size_bytes, 0)
	FROM items i LEFT JOIN blobs b ON b.id = i.blob_id
	WHERE i.trash_id IS NULL AND (i.id = $1 OR i.ancestors @> ARRAY[$1::uuid]) `

func scanPublicItem(row pgx.CollectableRow) (PublicItem, error) {
	var p PublicItem
	err := row.Scan(&p.ID, &p.ParentID, &p.Kind, &p.Name, &p.Mime, &p.Size, &p.Updated, &p.Blob.ID, &p.Blob.KeySealed, &p.Blob.Size)
	return p, err
}

// LinkItem returns the link's item or one below it.
func (d *DB) LinkItem(ctx context.Context, l *PublicLink, id uuid.UUID) (*PublicItem, error) {
	rows, err := d.Pool.Query(ctx, publicItemSQL+`AND i.id = $2`, l.ItemID, id)
	if err != nil {
		return nil, err
	}
	p, err := pgx.CollectExactlyOneRow(rows, scanPublicItem)
	return &p, notFound(err)
}

// LinkChildren lists a folder of the link.
func (d *DB) LinkChildren(ctx context.Context, l *PublicLink, folder uuid.UUID, limit, offset int) ([]PublicItem, error) {
	rows, err := d.Pool.Query(ctx, publicItemSQL+`AND i.parent_id = $2 ORDER BY (i.kind = 'file'), lower(i.name), i.id LIMIT $3 OFFSET $4`, l.ItemID, folder, limit, offset)
	if err != nil {
		return nil, err
	}
	return pgx.CollectRows(rows, scanPublicItem)
}

// LinkBelow returns everything in a folder of the link, for an archive.
func (d *DB) LinkBelow(ctx context.Context, l *PublicLink, folder uuid.UUID, limit int) ([]BelowItem, error) {
	if _, err := d.LinkItem(ctx, l, folder); err != nil {
		return nil, err
	}
	return below(ctx, d.Pool, folder, limit)
}

// Kinds of link events.
const (
	LinkOpened        = "open"
	LinkViewed        = "view"
	LinkDownloaded    = "download"
	LinkWrongPassword = "wrong_password"
)

// LinkUsed records what a visitor did. A download counts against the link's
// limit, and is refused with ErrLinkClosed when the limit is reached: counting
// and checking is one statement, so two visitors cannot share the last one.
func (d *DB) LinkUsed(ctx context.Context, who Actor, l *PublicLink, kind string, item *PublicItem) error {
	return d.tx(ctx, func(tx pgx.Tx) error {
		if kind == LinkDownloaded {
			tag, err := tx.Exec(ctx, `UPDATE links SET downloads = downloads + 1, last_used_at = now() WHERE id = $1 AND (max_downloads IS NULL OR downloads < max_downloads)`, l.ID)
			if err != nil {
				return err
			}
			if tag.RowsAffected() == 0 {
				return ErrLinkClosed
			}
		} else if kind != LinkWrongPassword {
			if _, err := tx.Exec(ctx, `UPDATE links SET last_used_at = now() WHERE id = $1`, l.ID); err != nil {
				return err
			}
		}
		var itemID *uuid.UUID
		details := map[string]any{"maker": l.MakerEmail}
		if item != nil {
			itemID = &item.ID
			details["item"], details["name"] = item.ID, item.Name
		}
		if _, err := tx.Exec(ctx, `INSERT INTO link_events (link_id, kind, item_id, ip, user_agent, location) VALUES ($1, $2, $3, $4, $5, $6)`,
			l.ID, kind, itemID, addr(who.IP), clip(who.UserAgent, 300), who.Location); err != nil {
			return err
		}
		ev := l.event("link."+kind, details)
		if kind == LinkWrongPassword {
			ev.Result = Failure
		}
		return d.record(ctx, tx, who, ev)
	})
}

// LinkEvent is a line of a link's history.
type LinkEvent struct {
	Kind      string
	Item      string
	IP        string
	UserAgent string
	Location  string
	CreatedAt time.Time
}

// LinkHistory returns what happened with a link, to its maker or to somebody
// who manages the item.
func (d *DB) LinkHistory(ctx context.Context, who Actor, id uuid.UUID, limit int) (*Link, []LinkEvent, error) {
	l, err := getLink(ctx, d.Pool, id)
	if err != nil {
		return nil, nil, err
	}
	if l.MakerID != who.ID && !company.Role(who.Role).Can(company.ViewLinks) {
		if _, err := getItem(ctx, d.Pool, who, l.ItemID, RoleManage); err != nil {
			return nil, nil, ErrNotFound
		}
	}
	rows, err := d.Pool.Query(ctx, `
		SELECT e.kind, COALESCE(i.name, ''), COALESCE(host(e.ip), ''), e.user_agent, e.location, e.created_at
		  FROM link_events e LEFT JOIN items i ON i.id = e.item_id WHERE e.link_id = $1 ORDER BY e.created_at DESC LIMIT $2`, id, limit)
	if err != nil {
		return nil, nil, err
	}
	list, err := pgx.CollectRows(rows, pgx.RowToStructByPos[LinkEvent])
	return l, list, err
}

// CountPendingLinks counts links that wait for a decision.
func (d *DB) CountPendingLinks(ctx context.Context) (n int, err error) {
	err = d.Pool.QueryRow(ctx, `SELECT count(*) FROM links WHERE state = 'pending'`).Scan(&n)
	return n, err
}
