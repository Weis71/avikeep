package db

import (
	"context"
	"errors"
	"fmt"
	"path"
	"slices"
	"strings"
	"time"
	"unicode"
	"unicode/utf8"

	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"
	"golang.org/x/text/unicode/norm"

	"avikeep/internal/blob"
)

// Kinds of items.
const (
	Folder = "folder"
	File   = "file"
)

// What to do when a folder already has something with the same name.
const (
	Ask        = "ask"     // refuse with ErrNameTaken
	Rename     = "rename"  // call the new one "Plan (2).pdf"
	NewVersion = "version" // files: the new content becomes the file's next version
	Merge      = "merge"   // folders: use the one that is there
)

const (
	// maxDepth is how deep folders may be nested (a CHECK in 001_init.sql).
	maxDepth = 50
	// maxTree is how many items one move, copy or deletion may touch.
	maxTree = 50_000
)

var (
	// ErrBadName: not a name a file or folder can have.
	ErrBadName = errors.New("not a valid name")
	// ErrBadPlace: a folder cannot be put into itself or below a file.
	ErrBadPlace = errors.New("it cannot be placed there")
	// ErrTooMany: more items than one action may touch, or folders too deep.
	ErrTooMany = errors.New("too many items for one action")
)

// CleanItemName brings a name into the form it is stored in. Characters that
// make a name look like another one, or that no system can store, are refused.
func CleanItemName(raw string) (string, error) {
	name := strings.TrimSpace(norm.NFC.String(raw))
	if name == "" || name == "." || name == ".." || !utf8.ValidString(name) || utf8.RuneCountInString(name) > 255 || len(name) > 1020 {
		return "", ErrBadName
	}
	for _, r := range name {
		if r == '/' || r == '\\' || unicode.IsControl(r) || r == '\u2028' || r == '\u2029' ||
			(r >= '\u202a' && r <= '\u202e') || (r >= '\u2066' && r <= '\u2069') { // reversed text: "gpj.exe"
			return "", ErrBadName
		}
	}
	return name, nil
}

// Item is a folder or a file, as one person sees it.
type Item struct {
	ID            uuid.UUID
	SpaceID       uuid.UUID
	ParentID      *uuid.UUID
	Ancestors     []uuid.UUID
	Kind          string
	Name          string
	Mime          string
	Size          int64
	Version       int
	CreatedBy     *uuid.UUID
	UpdatedBy     *uuid.UUID
	UpdatedByName string
	CreatedAt     time.Time
	UpdatedAt     time.Time
	Starred       bool
	Shared        bool // has grants of its own
	Linked        bool // has a public link
	Access
}

func (it *Item) path() []uuid.UUID { return append(slices.Clone(it.Ancestors), it.ID) }

func (it *Item) event(action string, details map[string]any) Event {
	return Event{Action: action, TargetType: it.Kind, TargetID: it.ID.String(), TargetLabel: it.Name, SpaceID: it.SpaceID, VisitID: it.visitID(), Details: details}
}

const (
	itemShared = `EXISTS (SELECT 1 FROM grants g WHERE g.item_id = i.id)`
	itemLinked = `EXISTS (SELECT 1 FROM links l WHERE l.item_id = i.id AND l.state <> 'rejected' AND (l.expires_at IS NULL OR l.expires_at > now()))`
)

// itemCols: $1 and $2 are the person and their session. %s stands for how the
// person's own role is found, which a list knows in part already.
const itemCols = `i.id, i.space_id, i.parent_id, i.ancestors, i.kind, i.name, i.mime, i.size_bytes, i.version, i.created_by, i.updated_by,
	COALESCE((SELECT u.full_name FROM users u WHERE u.id = i.updated_by), ''), i.created_at, i.updated_at,
	EXISTS (SELECT 1 FROM stars t WHERE t.item_id = i.id AND t.user_id = $1),
	` + itemShared + `, ` + itemLinked

const itemAccess = `, own_role($1, i.space_id, i.ancestors || i.id), open_visit($1, $2, i.space_id)`

func (it *Item) fields() []any {
	return []any{&it.ID, &it.SpaceID, &it.ParentID, &it.Ancestors, &it.Kind, &it.Name, &it.Mime, &it.Size, &it.Version, &it.CreatedBy,
		&it.UpdatedBy, &it.UpdatedByName, &it.CreatedAt, &it.UpdatedAt, &it.Starred, &it.Shared, &it.Linked, &it.Own, &it.Visit}
}

func scanItem(row pgx.CollectableRow) (Item, error) {
	var it Item
	return it, row.Scan(it.fields()...)
}

// getItem returns an item that is not in the trash, if the person has the
// role.
func getItem(ctx context.Context, q querier, who Actor, id uuid.UUID, role int) (*Item, error) {
	it := &Item{}
	if err := q.QueryRow(ctx, `SELECT `+itemCols+itemAccess+` FROM items i WHERE i.id = $3 AND i.trash_id IS NULL`, who.ID, who.SessionID, id).
		Scan(it.fields()...); err != nil {
		return nil, notFound(err)
	}
	return it, it.need(role)
}

// GetItem returns an item the person may see.
func (d *DB) GetItem(ctx context.Context, who Actor, id uuid.UUID) (*Item, error) {
	return getItem(ctx, d.Pool, who, id, RoleView)
}

// place is a folder something is put into, or the top of a space.
type place struct {
	space  *Space
	folder *Item // nil: the top
}

func (p place) parentID() *uuid.UUID {
	if p.folder == nil {
		return nil
	}
	return &p.folder.ID
}

func (p place) access() Access {
	if p.folder == nil {
		return p.space.Access
	}
	return p.folder.Access
}

func (p place) depth() int {
	if p.folder == nil {
		return 0
	}
	return len(p.folder.Ancestors) + 1
}

// getPlace returns a place in a space the caller has locked, if the person
// has the role there.
func getPlace(ctx context.Context, tx pgx.Tx, who Actor, space *Space, parent *uuid.UUID, role int) (place, error) {
	if parent == nil {
		return place{space: space}, space.need(role)
	}
	f, err := getItem(ctx, tx, who, *parent, role)
	if err != nil {
		return place{}, err
	}
	if f.Kind != Folder || f.SpaceID != space.ID {
		return place{}, ErrBadPlace
	}
	return place{space: space, folder: f}, nil
}

// named finds what is called name in a place.
func named(ctx context.Context, q querier, p place, name string) (id uuid.UUID, kind string, err error) {
	err = notFound(q.QueryRow(ctx, `SELECT id, kind FROM items WHERE space_id = $1 AND parent_id IS NOT DISTINCT FROM $2 AND lower(name) = lower($3) AND trash_id IS NULL`,
		p.space.ID, p.parentID(), name).Scan(&id, &kind))
	return id, kind, err
}

// freeName returns name, or "name (2)" and so on when it is taken.
func freeName(ctx context.Context, q querier, p place, name, kind string) (string, error) {
	ext := ""
	if kind == File {
		if ext = path.Ext(name); ext == name || utf8.RuneCountInString(ext) > 16 {
			ext = ""
		}
	}
	stem := strings.TrimSuffix(name, ext)
	rows, err := q.Query(ctx, `SELECT lower(name) FROM items WHERE space_id = $1 AND parent_id IS NOT DISTINCT FROM $2 AND trash_id IS NULL AND starts_with(lower(name), lower($3))`,
		p.space.ID, p.parentID(), string([]rune(stem)[:min(200, utf8.RuneCountInString(stem))]))
	if err != nil {
		return "", err
	}
	list, err := pgx.CollectRows(rows, pgx.RowTo[string])
	if err != nil {
		return "", err
	}
	taken := make(map[string]bool, len(list))
	for _, n := range list {
		taken[n] = true
	}
	// Compared the way the database compares them.
	free := func(candidate string) (bool, error) {
		if len(taken) == 0 {
			return true, nil
		}
		var lower string
		err := q.QueryRow(ctx, `SELECT lower($1)`, candidate).Scan(&lower)
		return !taken[lower], err
	}
	for n := 1; ; n++ {
		candidate := name
		if n > 1 {
			suffix := fmt.Sprintf(" (%d)", n)
			short := []rune(stem)
			if over := len(short) + utf8.RuneCountInString(suffix+ext) - 255; over > 0 {
				short = short[:len(short)-over]
			}
			candidate = string(short) + suffix + ext
		}
		if ok, err := free(candidate); err != nil || ok {
			return candidate, err
		}
	}
}

// settle decides the name something gets in a place.
func settle(ctx context.Context, q querier, p place, name, kind, conflict string) (string, error) {
	if conflict == Rename {
		return freeName(ctx, q, p, name, kind)
	}
	switch _, _, err := named(ctx, q, p, name); {
	case errors.Is(err, ErrNotFound):
		return name, nil
	case err != nil:
		return "", err
	}
	return "", ErrNameTaken
}

// friendly turns the database's own rules into errors the caller knows.
func friendly(err error) error {
	switch {
	case raised(err, "AK002"):
		return ErrBadPlace
	case violates(err, "items_name"):
		return ErrNameTaken
	case violates(err, "items_ancestors_check"):
		return ErrTooMany
	case violates(err, "items_blob_id_fkey"):
		return ErrNotFound // the content was deleted meanwhile
	}
	return err
}

// ── Looking around ──────────────────────────────────────────────────────────

// Crumb is a folder on the way to an item.
type Crumb struct {
	ID   uuid.UUID `json:"id"`
	Name string    `json:"name"`
}

// Listing is a folder, or the top of a space, with what is in it.
type Listing struct {
	Space  *Space
	Folder *Item   // nil: the top of the space
	Crumbs []Crumb // the folders above and the folder itself, as far as the person may see them
	Items  []Item
	More   bool
}

// Sort orders for listings.
var sortOrders = map[string]string{
	"":          "(i.kind = 'file'), lower(i.name), i.id",
	"name":      "(i.kind = 'file'), lower(i.name), i.id",
	"-name":     "(i.kind = 'file'), lower(i.name) DESC, i.id",
	"size":      "(i.kind = 'file'), i.size_bytes, lower(i.name), i.id",
	"-size":     "(i.kind = 'file'), i.size_bytes DESC, lower(i.name), i.id",
	"modified":  "(i.kind = 'file'), i.updated_at, i.id",
	"-modified": "(i.kind = 'file'), i.updated_at DESC, i.id",
}

// List returns a page of a folder (parent) or of the top of a space.
func (d *DB) List(ctx context.Context, who Actor, space uuid.UUID, parent *uuid.UUID, sort string, limit, offset int) (*Listing, error) {
	order, ok := sortOrders[sort]
	if !ok {
		order = sortOrders[""]
	}
	out := &Listing{}
	var err error
	access := Access{}
	if parent != nil {
		if out.Folder, err = getItem(ctx, d.Pool, who, *parent, RoleView); err != nil {
			return nil, err
		}
		if out.Folder.Kind != Folder {
			return nil, ErrBadPlace
		}
		space, access = out.Folder.SpaceID, out.Folder.Access
		if out.Crumbs, err = d.Crumbs(ctx, who, out.Folder); err != nil {
			return nil, err
		}
	}
	if out.Space, err = getSpace(ctx, d.Pool, who, space, false); err != nil {
		return nil, err
	}
	if parent == nil {
		if access = out.Space.Access; access.Role() == 0 {
			return nil, ErrNotFound
		}
	}
	// What somebody may do in a folder they may do with everything in it; only
	// a grant on the item itself can add to that.
	rows, err := d.Pool.Query(ctx, `SELECT `+itemCols+`, GREATEST($5::integer, (SELECT COALESCE(max(g.role), 0)::integer FROM grants g WHERE g.item_id = i.id
			AND (g.everyone OR g.user_id = $1 OR g.group_id IN (SELECT m.group_id FROM group_members m WHERE m.user_id = $1)))),
		(SELECT $2::uuid WHERE false)
		  FROM items i WHERE i.space_id = $3 AND i.parent_id IS NOT DISTINCT FROM $4 AND i.trash_id IS NULL
		 ORDER BY `+order+` LIMIT $6 OFFSET $7`, who.ID, who.SessionID, space, parent, access.Own, limit+1, offset)
	if err != nil {
		return nil, err
	}
	if out.Items, err = pgx.CollectRows(rows, scanItem); err != nil {
		return nil, err
	}
	if len(out.Items) > limit {
		out.Items, out.More = out.Items[:limit], true
	}
	for i := range out.Items {
		out.Items[i].Visit = access.Visit
	}
	return out, nil
}

// Crumbs returns the way to a folder, including itself.
func (d *DB) Crumbs(ctx context.Context, who Actor, it *Item) ([]Crumb, error) {
	rows, err := d.Pool.Query(ctx, `
		SELECT i.id, i.name FROM items i
		 WHERE i.id = ANY ($3) AND (own_role($1, i.space_id, i.ancestors || i.id) > 0 OR open_visit($1, $2, i.space_id) IS NOT NULL)
		 ORDER BY cardinality(i.ancestors)`, who.ID, who.SessionID, it.path())
	if err != nil {
		return nil, err
	}
	return pgx.CollectRows(rows, pgx.RowToStructByPos[Crumb])
}

// reachable are the spaces and items a person gets to: their own space, what
// was granted to them, and spaces opened by a visit.
const reachable = `WITH reach AS MATERIALIZED (
	SELECT s.id AS space_id, NULL::uuid AS item_id FROM spaces s WHERE s.owner_id = $1
	UNION SELECT g.space_id, g.item_id FROM grants g
	       WHERE g.everyone OR g.user_id = $1 OR g.group_id IN (SELECT m.group_id FROM group_members m WHERE m.user_id = $1)
	UNION SELECT v.space_id, NULL FROM admin_visits v WHERE v.admin_id = $1 AND open_visit($1, $2, v.space_id) IS NOT NULL)
`

func (d *DB) items(ctx context.Context, sql string, args ...any) ([]Item, error) {
	rows, err := d.Pool.Query(ctx, sql, args...)
	if err != nil {
		return nil, err
	}
	return pgx.CollectRows(rows, scanItem)
}

// Search finds items by a part of their name, everywhere the person gets to:
// those that begin with it first, then the latest. kind and mimePrefixes
// narrow it when set; without a text it lists all of that kind.
func (d *DB) Search(ctx context.Context, who Actor, text, kind string, mimePrefixes []string, limit, offset int) ([]Item, error) {
	pattern := "%" + strings.NewReplacer(`\`, `\\`, `%`, `\%`, `_`, `\_`).Replace(strings.ToLower(norm.NFC.String(strings.TrimSpace(text)))) + "%"
	return d.items(ctx, reachable+`SELECT `+itemCols+itemAccess+` FROM items i
		 WHERE i.trash_id IS NULL AND ($3 = '%%' OR lower(i.name) LIKE $3)
		   AND EXISTS (SELECT 1 FROM reach r WHERE r.space_id = i.space_id AND (r.item_id IS NULL OR r.item_id = i.id OR r.item_id = ANY (i.ancestors)))
		   AND ($4 = '' OR i.kind = $4) AND (cardinality($5::text[]) = 0 OR EXISTS (SELECT 1 FROM unnest($5::text[]) m WHERE starts_with(i.mime, m)))
		 ORDER BY starts_with(lower(i.name), $6) DESC, i.updated_at DESC, i.id LIMIT $7 OFFSET $8`,
		who.ID, who.SessionID, pattern, kind, append([]string{}, mimePrefixes...), strings.ToLower(strings.TrimSpace(text)), limit, offset)
}

const visible = ` AND (own_role($1, i.space_id, i.ancestors || i.id) > 0 OR open_visit($1, $2, i.space_id) IS NOT NULL)`

// Recent returns the files a person opened or changed last.
func (d *DB) Recent(ctx context.Context, who Actor, limit int) ([]Item, error) {
	return d.items(ctx, `SELECT `+itemCols+itemAccess+` FROM recent_items r JOIN items i ON i.id = r.item_id
		WHERE r.user_id = $1 AND i.trash_id IS NULL`+visible+` ORDER BY r.opened_at DESC LIMIT $3`, who.ID, who.SessionID, limit)
}

// Starred returns what a person marked.
func (d *DB) Starred(ctx context.Context, who Actor, limit int) ([]Item, error) {
	return d.items(ctx, `SELECT `+itemCols+itemAccess+` FROM stars t JOIN items i ON i.id = t.item_id
		WHERE t.user_id = $1 AND i.trash_id IS NULL`+visible+` ORDER BY (i.kind = 'file'), lower(i.name) LIMIT $3`, who.ID, who.SessionID, limit)
}

// SharedWithMe returns what was shared with a person item by item, the
// topmost of each tree.
func (d *DB) SharedWithMe(ctx context.Context, who Actor, limit int) ([]Item, error) {
	return d.items(ctx, `SELECT `+itemCols+itemAccess+` FROM items i
		 WHERE i.trash_id IS NULL
		   AND i.id IN (SELECT g.item_id FROM grants g WHERE g.item_id IS NOT NULL
		                AND (g.everyone OR g.user_id = $1 OR g.group_id IN (SELECT m.group_id FROM group_members m WHERE m.user_id = $1)))
		   AND own_role($1, i.space_id, i.ancestors) = 0
		 ORDER BY (SELECT max(g.created_at) FROM grants g WHERE g.item_id = i.id) DESC LIMIT $3`, who.ID, who.SessionID, limit)
}

// SharedByMe returns what a person shared out of their own space, and what
// they made public links to.
func (d *DB) SharedByMe(ctx context.Context, who Actor, limit int) ([]Item, error) {
	return d.items(ctx, `SELECT `+itemCols+itemAccess+` FROM items i
		 WHERE i.trash_id IS NULL
		   AND i.id IN (SELECT g.item_id FROM grants g JOIN spaces s ON s.id = g.space_id WHERE s.owner_id = $1 AND g.item_id IS NOT NULL
		                UNION SELECT l.item_id FROM links l WHERE l.created_by = $1 AND l.state <> 'rejected')`+visible+`
		 ORDER BY i.updated_at DESC LIMIT $3`, who.ID, who.SessionID, limit)
}

// Whereabouts says where an item lies, for lists across spaces.
type Whereabouts struct {
	Item   uuid.UUID
	Kind   string // of the space
	Space  string // the name of a team folder, or of the person whose space it is
	Mine   bool   // the space of whoever asks
	Folder string // "" at the top, and when they may not see the folder
}

// Whereabouts returns where items lie that the person was just shown.
func (d *DB) Whereabouts(ctx context.Context, who Actor, items []Item) (map[uuid.UUID]Whereabouts, error) {
	ids := make([]uuid.UUID, len(items))
	for i := range items {
		ids[i] = items[i].ID
	}
	rows, err := d.Pool.Query(ctx, `
		SELECT x.id, s.kind, COALESCE(s.name, o.full_name, ''), s.owner_id IS NOT DISTINCT FROM $1,
		       COALESCE((SELECT i.name FROM items i WHERE i.id = x.parent_id`+visible+`), '')
		  FROM items x JOIN spaces s ON s.id = x.space_id LEFT JOIN users o ON o.id = s.owner_id
		 WHERE x.id = ANY ($3)`, who.ID, who.SessionID, ids)
	if err != nil {
		return nil, err
	}
	list, err := pgx.CollectRows(rows, pgx.RowToStructByPos[Whereabouts])
	out := make(map[uuid.UUID]Whereabouts, len(list))
	for _, w := range list {
		out[w.Item] = w
	}
	return out, err
}

// SetStar marks an item for a person, or removes the mark.
func (d *DB) SetStar(ctx context.Context, who Actor, id uuid.UUID, on bool) error {
	if _, err := getItem(ctx, d.Pool, who, id, RoleView); err != nil {
		return err
	}
	sql := `DELETE FROM stars WHERE user_id = $1 AND item_id = $2`
	if on {
		sql = `INSERT INTO stars (user_id, item_id) VALUES ($1, $2) ON CONFLICT DO NOTHING`
	}
	_, err := d.Pool.Exec(ctx, sql, who.ID, id)
	return err
}

func touchRecent(ctx context.Context, q querier, user, item uuid.UUID) error {
	_, err := q.Exec(ctx, `INSERT INTO recent_items (user_id, item_id) VALUES ($1, $2) ON CONFLICT (user_id, item_id) DO UPDATE SET opened_at = now()`, user, item)
	return err
}

// Below returns everything in a folder, folders before what is in them, for a
// download as an archive. It fails with ErrTooMany beyond limit.
func (d *DB) Below(ctx context.Context, who Actor, folder uuid.UUID, limit int) (*Item, []BelowItem, error) {
	it, err := getItem(ctx, d.Pool, who, folder, RoleView)
	if err != nil {
		return nil, nil, err
	}
	list, err := below(ctx, d.Pool, it.ID, limit)
	return it, list, err
}

// BelowItem is an item in a folder with what is needed to read it.
type BelowItem struct {
	ID       uuid.UUID
	ParentID uuid.UUID
	Kind     string
	Name     string
	Updated  time.Time
	Blob     blob.Info // of a file
}

func below(ctx context.Context, q querier, folder uuid.UUID, limit int) ([]BelowItem, error) {
	rows, err := q.Query(ctx, `
		SELECT i.id, i.parent_id, i.kind, i.name, i.updated_at, COALESCE(b.id, '00000000-0000-0000-0000-000000000000'), COALESCE(b.key_sealed, ''), COALESCE(b.size_bytes, 0)
		  FROM items i LEFT JOIN blobs b ON b.id = i.blob_id
		 WHERE i.ancestors @> ARRAY[$1::uuid] AND i.trash_id IS NULL ORDER BY cardinality(i.ancestors), lower(i.name) LIMIT $2`, folder, limit+1)
	if err != nil {
		return nil, err
	}
	out, err := pgx.CollectRows(rows, func(row pgx.CollectableRow) (BelowItem, error) {
		var b BelowItem
		err := row.Scan(&b.ID, &b.ParentID, &b.Kind, &b.Name, &b.Updated, &b.Blob.ID, &b.Blob.KeySealed, &b.Blob.Size)
		return b, err
	})
	if err == nil && len(out) > limit {
		return nil, ErrTooMany
	}
	return out, err
}

// ── Content ─────────────────────────────────────────────────────────────────

// Opened says how content is read, for the audit log.
type Opened string

const (
	Viewed     Opened = "file.viewed"
	Downloaded Opened = "file.downloaded"
)

// openedOnce is how long one entry in the audit log stands for reading the
// same file again: a video is read in hundreds of pieces.
const openedOnce = 5 * time.Minute

// OpenFile returns what is needed to read a file, and records it. The entry
// is written before anything is read, so nobody sees content without one.
func (d *DB) OpenFile(ctx context.Context, who Actor, id uuid.UUID, how Opened) (*Item, blob.Info, error) {
	var b blob.Info
	it, err := getItem(ctx, d.Pool, who, id, RoleView)
	if err != nil {
		return nil, b, err
	}
	if it.Kind != File {
		return nil, b, ErrBadPlace
	}
	if err := d.Pool.QueryRow(ctx, `SELECT b.id, b.key_sealed, b.size_bytes FROM items i JOIN blobs b ON b.id = i.blob_id WHERE i.id = $1`, id).
		Scan(&b.ID, &b.KeySealed, &b.Size); err != nil {
		return nil, b, notFound(err)
	}
	if err := touchRecent(ctx, d.Pool, who.ID, id); err != nil {
		return nil, b, err
	}
	return it, b, d.recordOnce(ctx, who, it.event(string(how), map[string]any{"version": it.Version}), openedOnce)
}

// recordOnce records an event unless the same person did the same to the same
// target, in the same way, a moment ago.
func (d *DB) recordOnce(ctx context.Context, who Actor, ev Event, within time.Duration) error {
	var seen bool
	if err := d.Pool.QueryRow(ctx, `
		SELECT EXISTS (SELECT 1 FROM audit_log WHERE target_id = $1 AND action = $2 AND actor_id IS NOT DISTINCT FROM $3 AND ip = $4
		                  AND visit_id IS NOT DISTINCT FROM $5 AND at > now() - make_interval(secs => $6))`,
		ev.TargetID, ev.Action, nullID(who.ID), who.IP, nullID(ev.VisitID), seconds(within)).Scan(&seen); err != nil || seen {
		return err
	}
	return d.Record(ctx, who, ev)
}

// RecordFolderDownload notes that a whole folder was read.
func (d *DB) RecordFolderDownload(ctx context.Context, who Actor, it *Item, files int, bytes int64) error {
	return d.Record(ctx, who, it.event("folder.downloaded", map[string]any{"files": files, "bytes": bytes}))
}

// Version is an earlier content of a file.
type Version struct {
	ID        uuid.UUID
	Version   int
	Size      int64
	Mime      string
	By        string
	CreatedAt time.Time
}

// ListVersions returns the earlier contents of a file, the latest first.
func (d *DB) ListVersions(ctx context.Context, who Actor, id uuid.UUID) (*Item, []Version, error) {
	it, err := getItem(ctx, d.Pool, who, id, RoleEdit)
	if err != nil {
		return nil, nil, err
	}
	rows, err := d.Pool.Query(ctx, `SELECT v.id, v.version, v.size_bytes, v.mime, COALESCE(u.full_name, ''), v.created_at
		FROM file_versions v LEFT JOIN users u ON u.id = v.created_by WHERE v.item_id = $1 ORDER BY v.version DESC`, id)
	if err != nil {
		return nil, nil, err
	}
	list, err := pgx.CollectRows(rows, pgx.RowToStructByPos[Version])
	return it, list, err
}

// OpenVersion returns what is needed to read an earlier content.
func (d *DB) OpenVersion(ctx context.Context, who Actor, id, version uuid.UUID) (*Item, *Version, blob.Info, error) {
	var b blob.Info
	v := &Version{}
	it, err := getItem(ctx, d.Pool, who, id, RoleEdit)
	if err != nil {
		return nil, nil, b, err
	}
	if err := d.Pool.QueryRow(ctx, `SELECT v.id, v.version, v.size_bytes, v.mime, '', v.created_at, b.id, b.key_sealed, b.size_bytes
		FROM file_versions v JOIN blobs b ON b.id = v.blob_id WHERE v.id = $1 AND v.item_id = $2`, version, id).
		Scan(&v.ID, &v.Version, &v.Size, &v.Mime, &v.By, &v.CreatedAt, &b.ID, &b.KeySealed, &b.Size); err != nil {
		return nil, nil, b, notFound(err)
	}
	return it, v, b, d.recordOnce(ctx, who, it.event(string(Downloaded), map[string]any{"version": v.Version}), openedOnce)
}

// replaceContent puts new content into a file; what was there becomes an
// earlier version, and versions beyond the company's limit go.
func replaceContent(ctx context.Context, tx pgx.Tx, who Actor, id, blobID uuid.UUID, size int64, mime string) error {
	if _, err := tx.Exec(ctx, `
		INSERT INTO file_versions (item_id, space_id, version, blob_id, mime, size_bytes, created_by, created_at)
		SELECT id, space_id, version, blob_id, mime, size_bytes, updated_by, updated_at FROM items WHERE id = $1`, id); err != nil {
		return err
	}
	if _, err := tx.Exec(ctx, `
		UPDATE items SET blob_id = $2, size_bytes = $3, mime = $4, version = version + 1, updated_by = $5, updated_at = now() WHERE id = $1`,
		id, blobID, size, mime, nullID(who.ID)); err != nil {
		return friendly(err)
	}
	_, err := tx.Exec(ctx, `
		DELETE FROM file_versions WHERE id IN (
			SELECT id FROM file_versions WHERE item_id = $1 ORDER BY version DESC OFFSET (SELECT versions_kept FROM company))`, id)
	return err
}

// changeFile runs a change to one file with its space locked.
func (d *DB) changeFile(ctx context.Context, who Actor, id uuid.UUID, role int, change func(pgx.Tx, *Space, *Item) (Event, error)) error {
	return d.tx(ctx, func(tx pgx.Tx) error {
		var space uuid.UUID
		if err := tx.QueryRow(ctx, `SELECT space_id FROM items WHERE id = $1 AND trash_id IS NULL`, id).Scan(&space); err != nil {
			return notFound(err)
		}
		s, err := getSpace(ctx, tx, who, space, true)
		if err != nil {
			return err
		}
		it, err := getItem(ctx, tx, who, id, role)
		if err != nil {
			return err
		}
		if it.SpaceID != space {
			return ErrNotFound // moved away at this moment
		}
		ev, err := change(tx, s, it)
		if err != nil || ev.Action == "" {
			return err
		}
		return d.record(ctx, tx, who, ev)
	})
}

// RestoreVersion makes an earlier content the current one again, as a new
// version, so nothing is lost by it.
func (d *DB) RestoreVersion(ctx context.Context, who Actor, id, version uuid.UUID) error {
	return d.changeFile(ctx, who, id, RoleEdit, func(tx pgx.Tx, s *Space, it *Item) (Event, error) {
		var blobID uuid.UUID
		var size int64
		var mime string
		var n int
		if err := tx.QueryRow(ctx, `SELECT blob_id, size_bytes, mime, version FROM file_versions WHERE id = $1 AND item_id = $2`, version, id).
			Scan(&blobID, &size, &mime, &n); err != nil {
			return Event{}, notFound(err)
		}
		if err := s.room(size); err != nil {
			return Event{}, err
		}
		return it.event("file.version_restored", map[string]any{"version": n}), replaceContent(ctx, tx, who, id, blobID, size, mime)
	})
}

// DeleteVersion deletes an earlier content for good.
func (d *DB) DeleteVersion(ctx context.Context, who Actor, id, version uuid.UUID) error {
	return d.changeFile(ctx, who, id, RoleManage, func(tx pgx.Tx, _ *Space, it *Item) (Event, error) {
		var n int
		err := tx.QueryRow(ctx, `DELETE FROM file_versions WHERE id = $1 AND item_id = $2 RETURNING version`, version, id).Scan(&n)
		return it.event("file.version_deleted", map[string]any{"version": n}), notFound(err)
	})
}

// ── Changing the tree ───────────────────────────────────────────────────────

// CreateFolder makes a folder. With Merge an existing folder of that name is
// used instead.
func (d *DB) CreateFolder(ctx context.Context, who Actor, space uuid.UUID, parent *uuid.UUID, name, conflict string) (*Item, error) {
	name, err := CleanItemName(name)
	if err != nil {
		return nil, err
	}
	var out *Item
	err = d.tx(ctx, func(tx pgx.Tx) error {
		s, err := getSpace(ctx, tx, who, space, true)
		if err != nil {
			return err
		}
		p, err := getPlace(ctx, tx, who, s, parent, RoleEdit)
		if err != nil {
			return err
		}
		if conflict == Merge {
			id, kind, err := named(ctx, tx, p, name)
			if err == nil && kind == Folder {
				out, err = getItem(ctx, tx, who, id, RoleView)
				return err
			}
			if err != nil && !errors.Is(err, ErrNotFound) {
				return err
			}
			conflict = Rename // a file has the name
		}
		if name, err = settle(ctx, tx, p, name, Folder, conflict); err != nil {
			return err
		}
		var id uuid.UUID
		if err := tx.QueryRow(ctx, `INSERT INTO items (space_id, parent_id, kind, name, created_by, updated_by) VALUES ($1, $2, 'folder', $3, $4, $4) RETURNING id`,
			space, parent, name, who.ID).Scan(&id); err != nil {
			return friendly(err)
		}
		if out, err = getItem(ctx, tx, who, id, RoleView); err != nil {
			return err
		}
		return d.record(ctx, tx, who, out.event("folder.created", nil))
	})
	return out, err
}

// RenameItem gives an item another name.
func (d *DB) RenameItem(ctx context.Context, who Actor, id uuid.UUID, name string) error {
	name, err := CleanItemName(name)
	if err != nil {
		return err
	}
	return d.changeFile(ctx, who, id, RoleEdit, func(tx pgx.Tx, _ *Space, it *Item) (Event, error) {
		if it.Name == name {
			return Event{}, nil
		}
		_, err := tx.Exec(ctx, `UPDATE items SET name = $2, updated_by = $3, updated_at = CASE WHEN kind = 'folder' THEN now() ELSE updated_at END WHERE id = $1`, id, name, who.ID)
		old := it.Name
		it.Name = name
		return it.event("item.renamed", map[string]any{"from": old}), friendly(err)
	})
}

// spacesOf returns the spaces the items are in, for locking.
func spacesOf(ctx context.Context, tx pgx.Tx, ids []uuid.UUID) ([]uuid.UUID, error) {
	rows, err := tx.Query(ctx, `SELECT DISTINCT space_id FROM items WHERE id = ANY ($1)`, ids)
	if err != nil {
		return nil, err
	}
	return pgx.CollectRows(rows, pgx.RowTo[uuid.UUID])
}

// takeFrom returns an item somebody may take out of its folder: that changes
// the folder, so a grant on the item alone is not enough.
func takeFrom(ctx context.Context, tx pgx.Tx, who Actor, spaces map[uuid.UUID]*Space, id uuid.UUID) (*Item, error) {
	it, err := getItem(ctx, tx, who, id, RoleEdit)
	if err != nil {
		return nil, err
	}
	s := spaces[it.SpaceID]
	if s == nil {
		return nil, ErrNotFound // it moved to another space at this moment
	}
	if _, err := getPlace(ctx, tx, who, s, it.ParentID, RoleEdit); errors.Is(err, ErrNotFound) {
		return nil, ErrReadOnly
	} else if err != nil {
		return nil, err
	}
	return it, nil
}

// treeSize counts an item and everything below it, with earlier versions.
func treeSize(ctx context.Context, tx pgx.Tx, id uuid.UUID) (items int, bytes, versionBytes int64, depth int, err error) {
	err = tx.QueryRow(ctx, `
		WITH t AS (SELECT id, size_bytes, cardinality(ancestors) AS depth FROM items WHERE id = $1 OR ancestors @> ARRAY[$1::uuid])
		SELECT count(*), COALESCE(sum(size_bytes), 0)::bigint,
		       (SELECT COALESCE(sum(v.size_bytes), 0)::bigint FROM file_versions v WHERE v.item_id IN (SELECT id FROM t)), max(depth) - min(depth) FROM t`, id).
		Scan(&items, &bytes, &versionBytes, &depth)
	if err == nil && items > maxTree {
		err = ErrTooMany
	}
	return
}

// MoveItems puts items somewhere else, all or none. A move to another space
// ends the items' own grants and links: other people decide there.
func (d *DB) MoveItems(ctx context.Context, who Actor, ids []uuid.UUID, space uuid.UUID, parent *uuid.UUID, conflict string) error {
	return d.tx(ctx, func(tx pgx.Tx) error {
		from, err := spacesOf(ctx, tx, ids)
		if err != nil {
			return err
		}
		spaces, err := lockSpaces(ctx, tx, who, append(from, space)...)
		if err != nil {
			return err
		}
		target, err := getPlace(ctx, tx, who, spaces[space], parent, RoleEdit)
		if err != nil {
			return err
		}
		for _, id := range ids {
			it, err := takeFrom(ctx, tx, who, spaces, id)
			if err != nil {
				return err
			}
			if samePlace(it, target) {
				continue
			}
			if target.folder != nil && slices.Contains(target.folder.path(), id) {
				return ErrBadPlace
			}
			_, bytes, versions, depth, err := treeSize(ctx, tx, id)
			if err != nil {
				return err
			}
			if target.depth()+depth > maxDepth {
				return ErrTooMany
			}
			elsewhere := it.SpaceID != space
			if elsewhere {
				if err := spaces[space].room(bytes + versions); err != nil {
					return err
				}
				for _, sql := range []string{
					`DELETE FROM grants WHERE item_id IN (SELECT id FROM items WHERE id = $1 OR ancestors @> ARRAY[$1::uuid])`,
					`DELETE FROM links WHERE item_id IN (SELECT id FROM items WHERE id = $1 OR ancestors @> ARRAY[$1::uuid])`,
				} {
					if _, err := tx.Exec(ctx, sql, id); err != nil {
						return err
					}
				}
			}
			name, err := settle(ctx, tx, target, it.Name, it.Kind, conflict)
			if err != nil {
				return err
			}
			if err := reroot(ctx, tx, it, space, target.parentID(), name, nil); err != nil {
				return err
			}
			if elsewhere {
				spaces[space].UsedBytes += bytes + versions
				spaces[it.SpaceID].UsedBytes -= bytes + versions
			}
			moved := *it
			moved.SpaceID, moved.Name = space, name
			details := map[string]any{"from_folder": it.ParentID, "to_folder": target.parentID()}
			if elsewhere {
				details["from_space"], details["to_space"] = spaces[it.SpaceID].Label(), spaces[space].Label()
				if v := spaces[space].Visit; it.Visit == nil {
					moved.Visit = v
				}
			}
			if err := d.record(ctx, tx, who, moved.event("item.moved", details)); err != nil {
				return err
			}
		}
		return nil
	})
}

func samePlace(it *Item, p place) bool {
	to := p.parentID()
	return it.SpaceID == p.space.ID && ((it.ParentID == nil) == (to == nil)) && (to == nil || *it.ParentID == *to)
}

// reroot gives an item another parent, space, name or place in the trash, and
// carries everything below it along.
func reroot(ctx context.Context, tx pgx.Tx, it *Item, space uuid.UUID, parent *uuid.UUID, name string, trash *uuid.UUID) error {
	// The item first: the database works out its own ancestors. Then all rows
	// below it, whose ancestors still begin with the old ones.
	var above []uuid.UUID
	if parent != nil {
		if err := tx.QueryRow(ctx, `SELECT ancestors || id FROM items WHERE id = $1`, *parent).Scan(&above); err != nil {
			return notFound(err)
		}
	}
	if above == nil {
		above = []uuid.UUID{}
	}
	if _, err := tx.Exec(ctx, `UPDATE items SET parent_id = $2, space_id = $3, name = $4, trash_id = $5 WHERE id = $1`, it.ID, parent, space, name, trash); err != nil {
		return friendly(err)
	}
	_, err := tx.Exec(ctx, `
		UPDATE items SET ancestors = $2::uuid[] || ancestors[$3::integer + 1:], space_id = $4, trash_id = $5
		 WHERE ancestors @> ARRAY[$1::uuid]`, it.ID, above, len(it.Ancestors), space, trash)
	return friendly(err)
}

// CopyItems copies items, all or none. A copy starts with the current
// content, without earlier versions, grants or links.
func (d *DB) CopyItems(ctx context.Context, who Actor, ids []uuid.UUID, space uuid.UUID, parent *uuid.UUID) ([]uuid.UUID, error) {
	var out []uuid.UUID
	err := d.tx(ctx, func(tx pgx.Tx) error {
		out = nil
		s, err := getSpace(ctx, tx, who, space, true)
		if err != nil {
			return err
		}
		target, err := getPlace(ctx, tx, who, s, parent, RoleEdit)
		if err != nil {
			return err
		}
		for _, id := range ids {
			it, err := getItem(ctx, tx, who, id, RoleView)
			if err != nil {
				return err
			}
			n, bytes, _, depth, err := treeSize(ctx, tx, id)
			if err != nil {
				return err
			}
			if target.depth()+depth > maxDepth {
				return ErrTooMany
			}
			if target.folder != nil && slices.Contains(target.folder.path(), id) {
				return ErrBadPlace
			}
			if err := s.room(bytes); err != nil {
				return err
			}
			name, err := freeName(ctx, tx, target, it.Name, it.Kind)
			if err != nil {
				return err
			}
			copied, err := copyTree(ctx, tx, who, it, space, parent, name)
			if err != nil {
				return friendly(err)
			}
			out = append(out, copied)
			s.UsedBytes += bytes
			c := *it
			c.ID, c.SpaceID, c.Name = copied, space, name
			if err := d.record(ctx, tx, who, c.event("item.copied", map[string]any{"from": it.ID, "items": n, "bytes": bytes})); err != nil {
				return err
			}
		}
		return nil
	})
	return out, err
}

// copyTree inserts a copy level by level: a folder has to be there before
// what is in it.
func copyTree(ctx context.Context, tx pgx.Tx, who Actor, it *Item, space uuid.UUID, parent *uuid.UUID, name string) (uuid.UUID, error) {
	if _, err := tx.Exec(ctx, `CREATE TEMP TABLE IF NOT EXISTS copying (old uuid PRIMARY KEY, new uuid NOT NULL, depth integer NOT NULL) ON COMMIT DROP`); err != nil {
		return uuid.Nil, err
	}
	if _, err := tx.Exec(ctx, `TRUNCATE copying`); err != nil {
		return uuid.Nil, err
	}
	if _, err := tx.Exec(ctx, `INSERT INTO copying SELECT id, gen_random_uuid(), cardinality(ancestors) - $2 FROM items WHERE (id = $1 OR ancestors @> ARRAY[$1::uuid]) AND trash_id IS NULL`,
		it.ID, len(it.Ancestors)); err != nil {
		return uuid.Nil, err
	}
	var top uuid.UUID
	if err := tx.QueryRow(ctx, `
		INSERT INTO items (id, space_id, parent_id, kind, name, blob_id, mime, size_bytes, created_by, updated_by)
		SELECT c.new, $2, $3, i.kind, $4, i.blob_id, i.mime, i.size_bytes, $5, $5 FROM copying c JOIN items i ON i.id = c.old WHERE c.old = $1
		RETURNING id`, it.ID, space, parent, name, who.ID).Scan(&top); err != nil {
		return uuid.Nil, err
	}
	for depth := 1; ; depth++ {
		tag, err := tx.Exec(ctx, `
			INSERT INTO items (id, space_id, parent_id, kind, name, blob_id, mime, size_bytes, created_by, updated_by)
			SELECT c.new, $1, p.new, i.kind, i.name, i.blob_id, i.mime, i.size_bytes, $2, $2
			  FROM copying c JOIN items i ON i.id = c.old JOIN copying p ON p.old = i.parent_id WHERE c.depth = $3`, space, who.ID, depth)
		if err != nil {
			return uuid.Nil, err
		}
		if tag.RowsAffected() == 0 {
			return top, nil
		}
	}
}

// ── Trash ───────────────────────────────────────────────────────────────────

// TrashItems puts items into the trash of their space, all or none. It
// returns the entries there, in the order given, for taking the step back.
func (d *DB) TrashItems(ctx context.Context, who Actor, ids []uuid.UUID) (entries []uuid.UUID, err error) {
	err = d.tx(ctx, func(tx pgx.Tx) error {
		from, err := spacesOf(ctx, tx, ids)
		if err != nil {
			return err
		}
		spaces, err := lockSpaces(ctx, tx, who, from...)
		if err != nil {
			return err
		}
		for _, id := range ids {
			it, err := takeFrom(ctx, tx, who, spaces, id)
			if err != nil {
				return err
			}
			n, bytes, versions, _, err := treeSize(ctx, tx, id)
			if err != nil {
				return err
			}
			var trash uuid.UUID
			if err := tx.QueryRow(ctx, `
				INSERT INTO trash (space_id, item_id, original_parent_id, original_ancestors, original_path, deleted_by, item_count, size_bytes)
				VALUES ($1, $2, $3, $4, (SELECT COALESCE(string_agg(a.name, ' / ' ORDER BY cardinality(a.ancestors)), '') FROM items a WHERE a.id = ANY ($4)), $5, $6, $7)
				RETURNING id`, it.SpaceID, id, it.ParentID, it.Ancestors, who.ID, n, bytes+versions).Scan(&trash); err != nil {
				return err
			}
			if err := reroot(ctx, tx, it, it.SpaceID, nil, it.Name, &trash); err != nil {
				return err
			}
			if err := d.record(ctx, tx, who, it.event("item.trashed", map[string]any{"items": n, "bytes": bytes + versions})); err != nil {
				return err
			}
			entries = append(entries, trash)
		}
		return nil
	})
	return entries, err
}

// Trashed is something in the trash.
type Trashed struct {
	ID        uuid.UUID // of the trash entry
	ItemID    uuid.UUID
	SpaceID   uuid.UUID
	Kind      string
	Name      string
	Mime      string
	Path      string // the folders it was in
	Items     int
	Size      int64
	DeletedBy string
	DeletedAt time.Time
	PurgeAt   time.Time
	Access    // in the place it was in
}

const trashCols = `t.id, t.item_id, t.space_id, i.kind, i.name, i.mime, t.original_path, t.item_count, t.size_bytes, COALESCE(u.full_name, ''), t.deleted_at,
	t.deleted_at + make_interval(days => (SELECT trash_days FROM company)), own_role($1, t.space_id, t.original_ancestors), open_visit($1, $2, t.space_id)
	FROM trash t JOIN items i ON i.id = t.item_id LEFT JOIN users u ON u.id = t.deleted_by `

func scanTrashed(row pgx.CollectableRow) (Trashed, error) {
	var t Trashed
	err := row.Scan(&t.ID, &t.ItemID, &t.SpaceID, &t.Kind, &t.Name, &t.Mime, &t.Path, &t.Items, &t.Size, &t.DeletedBy, &t.DeletedAt, &t.PurgeAt, &t.Own, &t.Visit)
	return t, err
}

func (t *Trashed) event(action string) Event {
	return Event{Action: action, TargetType: t.Kind, TargetID: t.ItemID.String(), TargetLabel: t.Name, SpaceID: t.SpaceID, VisitID: t.visitID(),
		Details: map[string]any{"items": t.Items, "bytes": t.Size}}
}

// ListTrash returns what was deleted in a space from places where the person
// may edit.
func (d *DB) ListTrash(ctx context.Context, who Actor, space uuid.UUID, limit, offset int) ([]Trashed, error) {
	rows, err := d.Pool.Query(ctx, `SELECT `+trashCols+`
		WHERE t.space_id = $3 AND (own_role($1, t.space_id, t.original_ancestors) >= 2 OR open_visit($1, $2, t.space_id) IS NOT NULL)
		ORDER BY t.deleted_at DESC, t.id LIMIT $4 OFFSET $5`, who.ID, who.SessionID, space, limit, offset)
	if err != nil {
		return nil, err
	}
	return pgx.CollectRows(rows, scanTrashed)
}

// lockTrash locks the spaces of trash entries and returns the entries the
// person has the role for.
func lockTrash(ctx context.Context, tx pgx.Tx, who Actor, ids []uuid.UUID, role int) (map[uuid.UUID]*Space, []Trashed, error) {
	rows, err := tx.Query(ctx, `SELECT DISTINCT space_id FROM trash WHERE id = ANY ($1)`, ids)
	if err != nil {
		return nil, nil, err
	}
	in, err := pgx.CollectRows(rows, pgx.RowTo[uuid.UUID])
	if err != nil {
		return nil, nil, err
	}
	spaces, err := lockSpaces(ctx, tx, who, in...)
	if err != nil {
		return nil, nil, err
	}
	rows, err = tx.Query(ctx, `SELECT `+trashCols+`WHERE t.id = ANY ($3) ORDER BY t.deleted_at DESC, t.id`, who.ID, who.SessionID, ids)
	if err != nil {
		return nil, nil, err
	}
	list, err := pgx.CollectRows(rows, scanTrashed)
	if err != nil {
		return nil, nil, err
	}
	if len(list) != len(ids) {
		return nil, nil, ErrNotFound
	}
	for _, t := range list {
		// Below edit, the entry is not listed, so it is not there.
		if t.Role() < RoleEdit {
			return nil, nil, ErrNotFound
		}
		if err := t.need(role); err != nil {
			return nil, nil, err
		}
	}
	return spaces, list, nil
}

// ErrFolderGone: the folder something was in no longer exists, and the person
// may not put it at the top of the space instead.
var ErrFolderGone = errors.New("the folder it was in no longer exists")

// RestoreTrash puts things back where they were, or at the top of the space
// when that folder is gone. A name that is taken by now gets a number.
func (d *DB) RestoreTrash(ctx context.Context, who Actor, ids []uuid.UUID) error {
	return d.tx(ctx, func(tx pgx.Tx) error {
		spaces, list, err := lockTrash(ctx, tx, who, ids, RoleEdit)
		if err != nil {
			return err
		}
		for _, t := range list {
			var parent *uuid.UUID
			if err := tx.QueryRow(ctx, `SELECT p.id FROM trash t LEFT JOIN items p ON p.id = t.original_parent_id AND p.trash_id IS NULL AND p.space_id = t.space_id WHERE t.id = $1`, t.ID).
				Scan(&parent); err != nil {
				return err
			}
			s := spaces[t.SpaceID]
			target, err := getPlace(ctx, tx, who, s, parent, RoleEdit)
			if parent == nil && (errors.Is(err, ErrNotFound) || errors.Is(err, ErrReadOnly)) {
				return ErrFolderGone
			}
			if err != nil {
				return err
			}
			name, err := freeName(ctx, tx, target, t.Name, t.Kind)
			if err != nil {
				return err
			}
			it := &Item{ID: t.ItemID, SpaceID: t.SpaceID, Kind: t.Kind}
			if err := restoreTree(ctx, tx, it, t.ID, target, name); err != nil {
				return err
			}
			ev := t.event("item.restored")
			ev.TargetLabel = name
			if err := d.record(ctx, tx, who, ev); err != nil {
				return err
			}
		}
		return nil
	})
}

// restoreTree takes a tree out of the trash. The trash entry goes last, and
// only when nothing belongs to it any more: it would take that along.
func restoreTree(ctx context.Context, tx pgx.Tx, it *Item, trash uuid.UUID, target place, name string) error {
	if err := reroot(ctx, tx, it, it.SpaceID, target.parentID(), name, nil); err != nil {
		return err
	}
	var left int
	if err := tx.QueryRow(ctx, `SELECT count(*) FROM items WHERE trash_id = $1`, trash).Scan(&left); err != nil {
		return err
	}
	if left > 0 {
		return fmt.Errorf("trash entry %s still has %d items after restoring it", trash, left)
	}
	_, err := tx.Exec(ctx, `DELETE FROM trash WHERE id = $1`, trash)
	return err
}

// PurgeTrash deletes things in the trash for good.
func (d *DB) PurgeTrash(ctx context.Context, who Actor, ids []uuid.UUID) error {
	return d.tx(ctx, func(tx pgx.Tx) error {
		_, list, err := lockTrash(ctx, tx, who, ids, RoleManage)
		if err != nil {
			return err
		}
		if _, err := tx.Exec(ctx, `DELETE FROM trash WHERE id = ANY ($1)`, ids); err != nil {
			return err
		}
		for _, t := range list {
			if err := d.record(ctx, tx, who, t.event("item.purged")); err != nil {
				return err
			}
		}
		return nil
	})
}

// EmptyTrash deletes everything in the trash of a space for good.
func (d *DB) EmptyTrash(ctx context.Context, who Actor, space uuid.UUID) (n int64, err error) {
	err = d.tx(ctx, func(tx pgx.Tx) error {
		s, err := getSpace(ctx, tx, who, space, true)
		if err != nil {
			return err
		}
		if err := s.need(RoleManage); err != nil {
			return err
		}
		tag, err := tx.Exec(ctx, `DELETE FROM trash WHERE space_id = $1`, space)
		if n = tag.RowsAffected(); err != nil || n == 0 {
			return err
		}
		return d.record(ctx, tx, who, s.event("trash.emptied", "space", space.String(), s.Label(), map[string]any{"entries": n}))
	})
	return n, err
}

// PurgeOldTrash deletes what has been in the trash for longer than the
// company keeps it, a few at a time.
func (d *DB) PurgeOldTrash(ctx context.Context, limit int) (int, error) {
	done := 0
	for done < limit {
		var id, space uuid.UUID
		err := d.Pool.QueryRow(ctx, `
			SELECT id, space_id FROM trash WHERE deleted_at < now() - make_interval(days => (SELECT trash_days FROM company)) ORDER BY deleted_at LIMIT 1`).Scan(&id, &space)
		if errors.Is(err, pgx.ErrNoRows) {
			return done, nil
		}
		if err != nil {
			return done, err
		}
		if err := d.tx(ctx, func(tx pgx.Tx) error {
			if _, err := getSpace(ctx, tx, Actor{}, space, true); err != nil {
				return err
			}
			rows, err := tx.Query(ctx, `SELECT `+trashCols+`WHERE t.id = $3`, uuid.Nil, uuid.Nil, id)
			if err != nil {
				return err
			}
			t, err := pgx.CollectExactlyOneRow(rows, scanTrashed)
			if errors.Is(err, pgx.ErrNoRows) {
				return nil
			}
			if err != nil {
				return err
			}
			if _, err := tx.Exec(ctx, `DELETE FROM trash WHERE id = $1`, id); err != nil {
				return err
			}
			return d.record(ctx, tx, Actor{}, t.event("item.purged"))
		}); err != nil {
			return done, err
		}
		done++
	}
	return done, nil
}
