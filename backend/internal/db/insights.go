package db

import (
	"context"
	"time"

	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"
)

// staleDays is how long a file goes unchanged before it counts as old.
const staleDays = 180

// Insights is what a space is filled with.
type Insights struct {
	Quota           *int64         `json:"quota"` // null: no limit
	Used            int64          `json:"used"`
	Reserved        int64          `json:"reserved"`
	FileCount       int            `json:"file_count"`
	FolderCount     int            `json:"folder_count"`
	Categories      []CategoryStat `json:"categories"`
	LargestFiles    []InsightsFile `json:"largest_files"`
	Growth          []GrowthPoint  `json:"growth"`
	DuplicateGroups int            `json:"duplicate_groups"`
	DuplicateExtra  int            `json:"duplicate_extra_copies"`
	DuplicateBytes  int64          `json:"duplicate_reclaimable"`
	StaleCount      int            `json:"stale_count"`
	StaleSize       int64          `json:"stale_size"`
	TrashCount      int            `json:"trash_count"`
	TrashSize       int64          `json:"trash_size"`
	VersionCount    int            `json:"version_count"`
	VersionSize     int64          `json:"version_size"`
	// What else counts in a personal space: folder backups, Workspace
	// documents with their versions, and saved AI conversations.
	BackupSize       int64 `json:"backup_size"`
	DocumentSize     int64 `json:"document_size"`
	ConversationSize int64 `json:"conversation_size"`
}

// CategoryStat counts one kind of files.
type CategoryStat struct {
	Category string `json:"category"`
	Count    int    `json:"count"`
	Size     int64  `json:"size_bytes"`
}

// InsightsFile is one of the largest files.
type InsightsFile struct {
	ID        uuid.UUID `json:"id"`
	Name      string    `json:"name"`
	Mime      string    `json:"mime_type"`
	Size      int64     `json:"size_bytes"`
	CreatedAt time.Time `json:"created_at"`
}

// GrowthPoint is how much was added on one day.
type GrowthPoint struct {
	Date  string `json:"date"`
	Bytes int64  `json:"bytes"`
}

const fileCategory = `CASE
	WHEN starts_with(mime, 'image/') THEN 'images'
	WHEN starts_with(mime, 'video/') THEN 'videos'
	WHEN starts_with(mime, 'audio/') THEN 'audio'
	WHEN mime IN ('application/pdf', 'application/rtf', 'text/plain', 'text/csv', 'application/msword', 'application/vnd.ms-excel', 'application/vnd.ms-powerpoint')
	  OR starts_with(mime, 'application/vnd.openxmlformats-officedocument.') OR starts_with(mime, 'application/vnd.oasis.opendocument.') THEN 'documents'
	WHEN mime IN ('application/zip', 'application/x-zip-compressed', 'application/x-rar-compressed', 'application/vnd.rar', 'application/x-7z-compressed',
	              'application/x-tar', 'application/gzip', 'application/x-bzip2') THEN 'archives'
	WHEN mime IN ('application/json', 'application/javascript', 'text/javascript', 'text/html', 'text/css', 'text/markdown', 'application/xml', 'text/xml')
	  OR starts_with(mime, 'text/x-') THEN 'code'
	ELSE 'other' END`

// GetInsights describes a space the person may open. A query that fails is
// an error, never a zero.
func (d *DB) GetInsights(ctx context.Context, who Actor, space uuid.UUID) (*Insights, error) {
	in := &Insights{}
	err := pgx.BeginTxFunc(ctx, d.Pool, pgx.TxOptions{IsoLevel: pgx.RepeatableRead, AccessMode: pgx.ReadOnly}, func(tx pgx.Tx) error {
		s, err := getSpace(ctx, tx, who, space, false)
		if err != nil {
			return err
		}
		if err := s.need(RoleView); err != nil {
			return err
		}
		in.Quota, in.Used, in.Reserved = s.QuotaBytes, s.UsedBytes, s.Reserved
		const live = ` FROM items WHERE space_id = $1 AND trash_id IS NULL AND kind = 'file'`
		if in.Categories, err = many[CategoryStat](ctx, tx, `
			SELECT `+fileCategory+`, count(*), COALESCE(sum(size_bytes), 0)::bigint`+live+`
			 GROUP BY 1 ORDER BY array_position(ARRAY['images', 'videos', 'audio', 'documents', 'archives', 'code', 'other'], `+fileCategory+`)`, space); err != nil {
			return err
		}
		for _, c := range in.Categories {
			in.FileCount += c.Count
		}
		if in.LargestFiles, err = many[InsightsFile](ctx, tx, `SELECT id, name, mime, size_bytes, created_at`+live+` ORDER BY size_bytes DESC, id LIMIT 8`, space); err != nil {
			return err
		}
		days, err := perDay(ctx, tx, 30, `SELECT created_at::date, sum(size_bytes) FROM items WHERE space_id = $2 AND trash_id IS NULL AND kind = 'file' AND created_at >= CURRENT_DATE - $1::int GROUP BY 1`, space)
		if err != nil {
			return err
		}
		for _, day := range days {
			in.Growth = append(in.Growth, GrowthPoint{day.Date, day.Value})
		}
		// Files with the same name and the same size are very likely the
		// same: a hint for cleaning up, not a claim.
		return tx.QueryRow(ctx, `
			SELECT (SELECT count(*) FROM items WHERE space_id = $1 AND trash_id IS NULL AND kind = 'folder'),
			       dup.groups, dup.extra, dup.bytes, stale.n, stale.bytes, bin.n, bin.bytes, old.n, old.bytes,
			       (SELECT COALESCE(sum(p.size_bytes), 0)::bigint FROM backup_packs p WHERE p.user_id = $3),
			       (SELECT COALESCE(sum((SELECT c.size_bytes FROM workspace_document_content c WHERE c.document_id = doc.id)
			                          + (SELECT COALESCE(sum(v.size_bytes), 0) FROM workspace_document_versions v WHERE v.document_id = doc.id)
			                          + (SELECT COALESCE(sum(o.size_bytes), 0) FROM workspace_collab_content o WHERE o.document_id = doc.id)), 0)::bigint
			          FROM workspace_documents doc WHERE doc.user_id = $3),
			       (SELECT COALESCE(sum(a.size_bytes), 0)::bigint FROM ai_conversations a WHERE a.user_id = $3)
			  FROM (SELECT count(*) AS groups, COALESCE(sum(c - 1), 0)::bigint AS extra, COALESCE(sum((c - 1) * size_bytes), 0)::bigint AS bytes
			          FROM (SELECT count(*) AS c, size_bytes`+live+` AND size_bytes > 0 GROUP BY lower(name), size_bytes HAVING count(*) > 1) g) dup,
			       (SELECT count(*) AS n, COALESCE(sum(size_bytes), 0)::bigint AS bytes`+live+` AND updated_at < now() - make_interval(days => $2)) stale,
			       (SELECT count(*) AS n, COALESCE(sum(size_bytes), 0)::bigint AS bytes FROM items WHERE space_id = $1 AND trash_id IS NOT NULL AND kind = 'file') bin,
			       (SELECT count(*) AS n, COALESCE(sum(size_bytes), 0)::bigint AS bytes FROM file_versions WHERE space_id = $1) old`,
			space, staleDays, s.OwnerID).
			Scan(&in.FolderCount, &in.DuplicateGroups, &in.DuplicateExtra, &in.DuplicateBytes, &in.StaleCount, &in.StaleSize, &in.TrashCount, &in.TrashSize,
				&in.VersionCount, &in.VersionSize, &in.BackupSize, &in.DocumentSize, &in.ConversationSize)
	})
	if err != nil {
		return nil, err
	}
	return in, nil
}

// IndexEntry is an item in the list of a whole space.
type IndexEntry struct {
	ID        uuid.UUID  `json:"id"`
	ParentID  *uuid.UUID `json:"parent_id,omitempty"`
	Kind      string     `json:"kind"`
	Name      string     `json:"name"`
	Mime      string     `json:"mime,omitempty"`
	Size      int64      `json:"size"`
	Starred   bool       `json:"starred"`
	Shared    bool       `json:"shared"` // with somebody, or by a public link
	CreatedAt time.Time  `json:"created_at"`
	UpdatedAt time.Time  `json:"updated_at"`
}

// GetIndex lists a whole space at once, so a browser can show or sort all of
// it without a request per folder: the folders first, then the files changed
// last. truncated: there are more than limit.
func (d *DB) GetIndex(ctx context.Context, who Actor, space uuid.UUID, limit int) (list []IndexEntry, truncated bool, err error) {
	if _, err := d.GetSpace(ctx, who, space); err != nil {
		return nil, false, err
	}
	list, err = many[IndexEntry](ctx, d.Pool, `
		SELECT i.id, i.parent_id, i.kind, i.name, i.mime, i.size_bytes, EXISTS (SELECT 1 FROM stars t WHERE t.item_id = i.id AND t.user_id = $2),
		       `+itemShared+` OR `+itemLinked+`, i.created_at, i.updated_at
		  FROM items i WHERE i.space_id = $1 AND i.trash_id IS NULL ORDER BY i.kind = 'file', i.updated_at DESC, i.id LIMIT $3`, space, who.ID, limit+1)
	if len(list) > limit {
		return list[:limit], true, err
	}
	return list, false, err
}
