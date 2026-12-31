package db

// Workspace documents. A private document is encrypted in the browser: the
// title and the body are sealed under the document's own key, and that key
// under its owner's. Tags are the owner's own and never leave them, so they are
// sealed under the owner's key directly. The server knows the kind, the filing
// and the dates. (A document whose owner switched it to Office mode is readable by
// the server; that part is in onlyoffice.go.)
//
// Sharing seals the document's key to another account's public key and signs
// it. Taking somebody out is made real by rotating the key: a new epoch, with
// everything encrypted again.

import (
	"context"
	"errors"
	"time"

	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"
)

var (
	// ErrGrantExists: the document is shared with that person already.
	ErrGrantExists = errors.New("shared with this person already")
	// ErrStaleKey: the document's key was rotated meanwhile.
	ErrStaleKey = errors.New("the document's key has changed")
	// ErrNewRecipient: a rotation named somebody who had no access before, or
	// with another role than before.
	ErrNewRecipient = errors.New("a rotation only keeps or removes people")
	// ErrInvitationUsed: the invitation was used, withdrawn or has expired.
	ErrInvitationUsed = errors.New("the invitation is no longer valid")
	// ErrInvitationOther: the invitation is for another address.
	ErrInvitationOther = errors.New("the invitation is for somebody else")
	// ErrHasAccess: the person can open the document already.
	ErrHasAccess = errors.New("there is access already")
)

// Roles of a document share.
const (
	DocumentViewer = 1
	DocumentEditor = 2
)

// MostDocumentShares is with how many people a document can be shared. A new
// key for the document has to be sealed for each of them at once.
const MostDocumentShares = 200

// What $1 may do with the document that the query calls doc. Every query that
// opens or changes one uses these, so there is one rule.
const (
	ownsDocument    = `doc.user_id = $1`
	canReadDocument = `(doc.user_id = $1 OR EXISTS (SELECT 1 FROM workspace_document_grants g
		WHERE g.document_id = doc.id AND g.recipient_id = $1 AND g.accepted_at IS NOT NULL))`
	canWriteDocument = `(doc.user_id = $1 OR EXISTS (SELECT 1 FROM workspace_document_grants g
		WHERE g.document_id = doc.id AND g.recipient_id = $1 AND g.role = 2 AND g.accepted_at IS NOT NULL))`
)

// lockedDocument is a document as it is while its row is locked.
type lockedDocument struct {
	Owner    uuid.UUID
	Mode     string
	Epoch    int16 // of its newest key
	Revision int64
}

// takeDocument takes a document's turn. Whatever changes it, its key or who may
// open it does this first, so these things happen one after the other.
func takeDocument(ctx context.Context, tx pgx.Tx, id uuid.UUID) error {
	_, err := tx.Exec(ctx, `SELECT 1 FROM workspace_documents WHERE id = $1 FOR UPDATE`, id)
	return err
}

// lockDocument takes a document's turn and returns it if the person may do what
// may says. The turn comes before that question, so somebody who is being taken
// out at this moment does not slip through.
func lockDocument(ctx context.Context, tx pgx.Tx, user, id uuid.UUID, may string) (*lockedDocument, error) {
	if err := takeDocument(ctx, tx, id); err != nil {
		return nil, err
	}
	l := &lockedDocument{}
	err := tx.QueryRow(ctx, `
		SELECT doc.user_id, doc.edit_mode, (SELECT COALESCE(max(k.epoch), 0) FROM workspace_document_keys k WHERE k.document_id = doc.id), c.revision
		  FROM workspace_documents doc JOIN workspace_document_content c ON c.document_id = doc.id
		 WHERE doc.id = $2 AND `+may, user, id).Scan(&l.Owner, &l.Mode, &l.Epoch, &l.Revision)
	if errors.Is(err, pgx.ErrNoRows) && may == canWriteDocument {
		readable := false // no secret for somebody who can read it
		if err := tx.QueryRow(ctx, `SELECT EXISTS (SELECT 1 FROM workspace_documents doc WHERE doc.id = $2 AND `+canReadDocument+`)`, user, id).Scan(&readable); err != nil {
			return nil, err
		}
		if readable {
			return nil, ErrReadOnly
		}
	}
	return l, notFound(err)
}

// ── The library ─────────────────────────────────────────────────────────────

// WorkspaceDocument is a document in its owner's library, without the body.
type WorkspaceDocument struct {
	ID           uuid.UUID  `json:"id"`
	UserID       uuid.UUID  `json:"-"`
	Kind         string     `json:"kind"`
	TitleEnc     string     `json:"title_enc"`
	Starred      bool       `json:"starred"`
	SizeBytes    int64      `json:"size_bytes"`
	FolderID     *uuid.UUID `json:"folder_id,omitempty"`
	Status       string     `json:"status"`
	TagsEnc      *string    `json:"tags_enc,omitempty"`
	OpenedAt     *time.Time `json:"opened_at,omitempty"`
	CreatedAt    time.Time  `json:"created_at"`
	UpdatedAt    time.Time  `json:"updated_at"`
	KeyRotatedAt *time.Time `json:"key_rotated_at,omitempty"`
	EditMode     string     `json:"edit_mode"` // e2ee or collaborative
	ShareCount   int        `json:"share_count"`
}

const documentCols = `doc.id, doc.user_id, doc.kind, doc.title_enc, doc.starred, doc.size_bytes, doc.folder_id, doc.status, doc.tags_enc,
	doc.opened_at, doc.created_at, doc.updated_at, doc.key_rotated_at, doc.edit_mode,
	(SELECT count(*) FROM workspace_document_grants g WHERE g.document_id = doc.id)`

// ListDocuments returns a person's documents.
func (d *DB) ListDocuments(ctx context.Context, user uuid.UUID) ([]WorkspaceDocument, error) {
	return many[WorkspaceDocument](ctx, d.Pool, `SELECT `+documentCols+` FROM workspace_documents doc WHERE doc.user_id = $1 ORDER BY doc.updated_at DESC`, user)
}

// NewDocument is a document as the browser made it. It chose the id, which
// the encryption is bound to.
type NewDocument struct {
	ID         uuid.UUID
	Kind       string
	TitleEnc   string
	Content    string
	FolderID   *uuid.UUID
	WrappedKey string
	Alg        int16
}

// CreateDocument stores a document with its body and key. ErrTooMany: the
// person has most documents.
func (d *DB) CreateDocument(ctx context.Context, user uuid.UUID, n NewDocument, most int) (*WorkspaceDocument, error) {
	var doc *WorkspaceDocument
	err := d.tx(ctx, func(tx pgx.Tx) error {
		if err := ownDocumentFolder(ctx, tx, user, n.FolderID); err != nil {
			return err
		}
		return withinQuota(ctx, tx, user, func() error {
			var have int
			if err := tx.QueryRow(ctx, `SELECT count(*) FROM workspace_documents WHERE user_id = $1`, user).Scan(&have); err != nil {
				return err
			}
			if have >= most {
				return ErrTooMany
			}
			if _, err := tx.Exec(ctx, `INSERT INTO workspace_documents (id, user_id, kind, title_enc, size_bytes, folder_id, opened_at) VALUES ($1, $2, $3, $4, $5, $6, now())`,
				n.ID, user, n.Kind, n.TitleEnc, int64(len(n.Content)), n.FolderID); err != nil {
				return err
			}
			if _, err := tx.Exec(ctx, `INSERT INTO workspace_document_content (document_id, user_id, content) VALUES ($1, $2, $3)`, n.ID, user, n.Content); err != nil {
				return err
			}
			if _, err := tx.Exec(ctx, `INSERT INTO workspace_document_keys (document_id, epoch, alg, wrapped_cek) VALUES ($1, 0, $2, $3)`, n.ID, n.Alg, n.WrappedKey); err != nil {
				return err
			}
			var err error
			doc, err = single[WorkspaceDocument](ctx, tx, `SELECT `+documentCols+` FROM workspace_documents doc WHERE doc.id = $1`, n.ID)
			return err
		})
	})
	if violates(err, "") {
		err = ErrIDTaken
	}
	return doc, err
}

func ownDocumentFolder(ctx context.Context, q querier, user uuid.UUID, folder *uuid.UUID) error {
	if folder == nil {
		return nil
	}
	var ok bool
	if err := q.QueryRow(ctx, `SELECT EXISTS (SELECT 1 FROM workspace_folders WHERE id = $2 AND user_id = $1)`, user, *folder).Scan(&ok); err != nil {
		return err
	}
	if !ok {
		return ErrBadPlace
	}
	return nil
}

// DocumentFiling is how a document is filed by its owner. Nil fields stay as
// they are.
type DocumentFiling struct {
	Folder  **uuid.UUID
	Status  *string
	TagsEnc *string
	Starred *bool
}

// FileDocument changes the filing. It is not an edit, so the date stays.
func (d *DB) FileDocument(ctx context.Context, user, id uuid.UUID, f DocumentFiling) error {
	return d.tx(ctx, func(tx pgx.Tx) error {
		if _, err := lockDocument(ctx, tx, user, id, ownsDocument); err != nil {
			return err
		}
		var folder *uuid.UUID
		if f.Folder != nil {
			folder = *f.Folder
			if err := ownDocumentFolder(ctx, tx, user, folder); err != nil {
				return err
			}
		}
		_, err := tx.Exec(ctx, `
			UPDATE workspace_documents SET folder_id = CASE WHEN $2 THEN $3 ELSE folder_id END, status = COALESCE($4, status),
			       tags_enc = COALESCE($5, tags_enc), starred = COALESCE($6, starred)
			 WHERE id = $1`, id, f.Folder != nil, folder, f.Status, f.TagsEnc, f.Starred)
		return err
	})
}

// RenameDocument replaces the encrypted title; an editor may. epoch is the key
// it is sealed under (see DocumentSave).
func (d *DB) RenameDocument(ctx context.Context, user, id uuid.UUID, titleEnc string, epoch int16) error {
	return d.tx(ctx, func(tx pgx.Tx) error {
		doc, err := lockDocument(ctx, tx, user, id, canWriteDocument)
		if err != nil {
			return err
		}
		if epoch != doc.Epoch {
			return ErrStaleKey
		}
		_, err = tx.Exec(ctx, `UPDATE workspace_documents SET title_enc = $2, updated_at = now() WHERE id = $1`, id, titleEnc)
		return err
	})
}

// DocumentOpened puts a document among the owner's recent ones.
func (d *DB) DocumentOpened(ctx context.Context, user, id uuid.UUID) error {
	_, err := d.Pool.Exec(ctx, `UPDATE workspace_documents SET opened_at = now() WHERE id = $2 AND user_id = $1`, user, id)
	return err
}

// DeleteDocument deletes a document with its body, versions, keys and shares,
// and says what kind it was.
func (d *DB) DeleteDocument(ctx context.Context, user, id uuid.UUID) (kind string, err error) {
	err = notFound(d.Pool.QueryRow(ctx, `DELETE FROM workspace_documents WHERE id = $2 AND user_id = $1 RETURNING kind`, user, id).Scan(&kind))
	return kind, err
}

// WorkspaceFolder is a folder of the library.
type WorkspaceFolder struct {
	ID        uuid.UUID `json:"id"`
	NameEnc   string    `json:"name_enc"`
	Color     string    `json:"color"`
	CreatedAt time.Time `json:"created_at"`
}

const documentFolderCols = `id, name_enc, color, created_at`

// ListDocumentFolders returns a person's folders.
func (d *DB) ListDocumentFolders(ctx context.Context, user uuid.UUID) ([]WorkspaceFolder, error) {
	return many[WorkspaceFolder](ctx, d.Pool, `SELECT `+documentFolderCols+` FROM workspace_folders WHERE user_id = $1 ORDER BY created_at`, user)
}

// CreateDocumentFolder stores a folder under the id the browser chose, unless
// the person has most folders.
func (d *DB) CreateDocumentFolder(ctx context.Context, user, id uuid.UUID, nameEnc, color string, most int) (*WorkspaceFolder, error) {
	f, err := single[WorkspaceFolder](ctx, d.Pool, `
		INSERT INTO workspace_folders (id, user_id, name_enc, color)
		SELECT $1, $2, $3, $4 WHERE (SELECT count(*) FROM workspace_folders WHERE user_id = $2) < $5 RETURNING `+documentFolderCols, id, user, nameEnc, color, most)
	switch {
	case violates(err, ""):
		err = ErrIDTaken
	case errors.Is(err, ErrNotFound):
		err = ErrTooMany
	}
	return f, err
}

// ChangeDocumentFolder replaces a folder's name and colour.
func (d *DB) ChangeDocumentFolder(ctx context.Context, user, id uuid.UUID, nameEnc, color string) error {
	return one(d.Pool.Exec(ctx, `UPDATE workspace_folders SET name_enc = $3, color = $4, updated_at = now() WHERE id = $2 AND user_id = $1`, user, id, nameEnc, color))
}

// DeleteDocumentFolder removes a folder; its documents stay.
func (d *DB) DeleteDocumentFolder(ctx context.Context, user, id uuid.UUID) error {
	return one(d.Pool.Exec(ctx, `DELETE FROM workspace_folders WHERE id = $2 AND user_id = $1`, user, id))
}

// WorkspaceActivity is a line of the person's own activity.
type WorkspaceActivity struct {
	ID         int64      `json:"id"`
	DocumentID *uuid.UUID `json:"document_id,omitempty"`
	Kind       *string    `json:"kind,omitempty"`
	Action     string     `json:"action"`
	CreatedAt  time.Time  `json:"created_at"`
}

// AddDocumentActivity notes something the person did in the Workspace. kind may
// be left out while the document exists.
func (d *DB) AddDocumentActivity(ctx context.Context, user, document uuid.UUID, kind, action string) error {
	_, err := d.Pool.Exec(ctx, `
		INSERT INTO workspace_activity (user_id, document_id, kind, action)
		VALUES ($1, $2, COALESCE(NULLIF($3, ''), (SELECT kind FROM workspace_documents WHERE id = $2)), $4)`, user, document, kind, action)
	return err
}

// ListDocumentActivity returns the latest activity.
func (d *DB) ListDocumentActivity(ctx context.Context, user uuid.UUID, limit int) ([]WorkspaceActivity, error) {
	return many[WorkspaceActivity](ctx, d.Pool, `SELECT id, document_id, kind, action, created_at FROM workspace_activity WHERE user_id = $1 ORDER BY created_at DESC, id DESC LIMIT $2`, user, limit)
}

// ── The body ────────────────────────────────────────────────────────────────

// DocumentContent is a document's encrypted body.
type DocumentContent struct {
	Content  string `json:"content"`
	Revision int64  `json:"revision"`
}

// GetDocumentContent returns the body to everybody who may read it.
func (d *DB) GetDocumentContent(ctx context.Context, user, id uuid.UUID) (*DocumentContent, error) {
	return single[DocumentContent](ctx, d.Pool, `
		SELECT c.content, c.revision FROM workspace_document_content c JOIN workspace_documents doc ON doc.id = c.document_id
		 WHERE c.document_id = $2 AND `+canReadDocument, user, id)
}

const versionsPerDocument = 15

// DocumentSave is a new body for a document.
type DocumentSave struct {
	Content string
	// Epoch is the key it is sealed under. When the document has a newer one,
	// the others could not open the result: ErrStaleKey.
	Epoch int16
	// Expected is the revision the browser had. When the document moved on
	// meanwhile the answer is ErrRevisionConflict and the current one. 0 saves
	// regardless.
	Expected int64
	// KeepEvery: when the newest kept version is older than this, the body that
	// was there becomes a version first.
	KeepEvery time.Duration
}

// SaveDocument replaces the body. It counts in the owner's storage, whoever
// saves.
func (d *DB) SaveDocument(ctx context.Context, user, id uuid.UUID, s DocumentSave) (revision int64, err error) {
	err = d.tx(ctx, func(tx pgx.Tx) error {
		doc, err := lockDocument(ctx, tx, user, id, canWriteDocument)
		if err != nil {
			return err
		}
		revision = doc.Revision
		switch {
		case doc.Mode != "e2ee":
			// A page that still shows the private editor: what it saves here
			// nobody would ever see.
			return ErrAlreadyCollaborative
		case s.Epoch != doc.Epoch:
			return ErrStaleKey
		case s.Expected > 0 && s.Expected != doc.Revision:
			return ErrRevisionConflict
		}
		return withinQuota(ctx, tx, doc.Owner, func() error {
			revision, err = putDocumentContent(ctx, tx, id, s)
			return err
		})
	})
	return revision, err
}

// putDocumentContent stores a body, and the one before as a version.
func putDocumentContent(ctx context.Context, tx pgx.Tx, id uuid.UUID, s DocumentSave) (revision int64, err error) {
	if _, err := tx.Exec(ctx, `
		INSERT INTO workspace_document_versions (document_id, user_id, revision, content)
		SELECT document_id, user_id, revision, content FROM workspace_document_content
		 WHERE document_id = $1 AND NOT EXISTS (SELECT 1 FROM workspace_document_versions v
		       WHERE v.document_id = $1 AND v.created_at > now() - make_interval(secs => $2))`, id, seconds(s.KeepEvery)); err != nil {
		return 0, err
	}
	if _, err := tx.Exec(ctx, `
		DELETE FROM workspace_document_versions WHERE id IN (
			SELECT id FROM workspace_document_versions WHERE document_id = $1 ORDER BY created_at DESC, id DESC OFFSET $2)`, id, versionsPerDocument); err != nil {
		return 0, err
	}
	if err := tx.QueryRow(ctx, `UPDATE workspace_document_content SET content = $2, revision = revision + 1, updated_at = now() WHERE document_id = $1 RETURNING revision`,
		id, s.Content).Scan(&revision); err != nil {
		return 0, err
	}
	_, err = tx.Exec(ctx, `UPDATE workspace_documents SET size_bytes = $2, updated_at = now() WHERE id = $1`, id, int64(len(s.Content)))
	return revision, err
}

// DocumentVersion is an earlier body.
type DocumentVersion struct {
	ID        int64     `json:"id"`
	Revision  int64     `json:"revision"`
	SizeBytes int64     `json:"size_bytes"`
	CreatedAt time.Time `json:"created_at"`
}

// ListDocumentVersions returns the kept versions to the owner.
func (d *DB) ListDocumentVersions(ctx context.Context, user, id uuid.UUID) ([]DocumentVersion, error) {
	if err := d.checkOwnsDocument(ctx, user, id); err != nil {
		return nil, err
	}
	return many[DocumentVersion](ctx, d.Pool, `
		SELECT id, revision, size_bytes, created_at FROM workspace_document_versions WHERE document_id = $1 ORDER BY created_at DESC, id DESC`, id)
}

// GetDocumentVersion returns the body of a version to the owner.
func (d *DB) GetDocumentVersion(ctx context.Context, user, id uuid.UUID, version int64) (content string, err error) {
	err = notFound(d.Pool.QueryRow(ctx, `
		SELECT v.content FROM workspace_document_versions v JOIN workspace_documents doc ON doc.id = v.document_id
		 WHERE v.id = $3 AND v.document_id = $2 AND doc.user_id = $1`, user, id, version).Scan(&content))
	return content, err
}

// ── Keys ────────────────────────────────────────────────────────────────────

// DocumentKey is a document's key, sealed for its owner.
type DocumentKey struct {
	DocumentID uuid.UUID `json:"document_id"`
	Epoch      int16     `json:"epoch"`
	Alg        int16     `json:"alg"`
	WrappedKey string    `json:"wrapped_cek"`
}

// ListDocumentKeys returns every key of a person's documents.
func (d *DB) ListDocumentKeys(ctx context.Context, user uuid.UUID) ([]DocumentKey, error) {
	return many[DocumentKey](ctx, d.Pool, `
		SELECT k.document_id, k.epoch, k.alg, k.wrapped_cek FROM workspace_document_keys k JOIN workspace_documents doc ON doc.id = k.document_id
		 WHERE doc.user_id = $1 ORDER BY k.document_id, k.epoch`, user)
}

// IdentityKeys are the key pairs others seal document keys to and check
// signatures with. The private halves are sealed in the browser.
type IdentityKeys struct {
	Alg            int16     `json:"alg"`
	PublicKEM      string    `json:"public_kem"`
	PublicSig      string    `json:"public_sig"`
	WrappedPrivate string    `json:"wrapped_private"`
	CreatedAt      time.Time `json:"created_at"`
}

// GetIdentityKeys returns a person's own keys.
func (d *DB) GetIdentityKeys(ctx context.Context, user uuid.UUID) (*IdentityKeys, error) {
	return single[IdentityKeys](ctx, d.Pool, `SELECT alg, public_kem, public_sig, wrapped_private, created_at FROM user_identity_keys WHERE user_id = $1`, user)
}

// EnsureIdentityKeys stores a person's first keys and returns the ones that
// count: with two tabs doing this at once, one of them learns that the other
// was faster. Keys are never replaced here, because everything shared with
// the person is sealed to them.
func (d *DB) EnsureIdentityKeys(ctx context.Context, user uuid.UUID, k IdentityKeys) (*IdentityKeys, error) {
	if _, err := d.Pool.Exec(ctx, `
		INSERT INTO user_identity_keys (user_id, alg, public_kem, public_sig, wrapped_private) VALUES ($1, $2, $3, $4, $5)
		ON CONFLICT (user_id) DO NOTHING`, user, k.Alg, k.PublicKEM, k.PublicSig, k.WrappedPrivate); err != nil {
		return nil, err
	}
	return d.GetIdentityKeys(ctx, user)
}

// PublicIdentity is what one person may learn about another.
type PublicIdentity struct {
	UserID    uuid.UUID `json:"user_id"`
	Email     string    `json:"email"`
	FullName  string    `json:"full_name"`
	Alg       int16     `json:"alg"`
	PublicKEM string    `json:"public_kem"`
	PublicSig string    `json:"public_sig"`
}

// FindIdentity looks a person up by address or, when user is given, by id.
// Somebody without keys yet looks like nobody.
func (d *DB) FindIdentity(ctx context.Context, email string, user uuid.UUID) (*PublicIdentity, error) {
	return single[PublicIdentity](ctx, d.Pool, `
		SELECT u.id, u.email, u.full_name, k.alg, k.public_kem, k.public_sig FROM users u JOIN user_identity_keys k ON k.user_id = u.id
		 WHERE u.status = 'active' AND (u.id = $2 OR ($2::uuid IS NULL AND u.email = lower($1)))`, email, nullID(user))
}

// KeyPin is what a person noted about another's keys, sealed for themselves.
type KeyPin struct {
	PersonID uuid.UUID `json:"person_id"`
	Pinned   string    `json:"pinned_enc"`
}

// ListKeyPins returns all of a person's notes.
func (d *DB) ListKeyPins(ctx context.Context, owner uuid.UUID) ([]KeyPin, error) {
	return many[KeyPin](ctx, d.Pool, `SELECT subject_id, pinned_enc FROM user_key_pins WHERE owner_id = $1 ORDER BY subject_id`, owner)
}

// PutKeyPin stores one.
func (d *DB) PutKeyPin(ctx context.Context, owner, subject uuid.UUID, pin string) error {
	_, err := d.Pool.Exec(ctx, `
		INSERT INTO user_key_pins (owner_id, subject_id, pinned_enc) VALUES ($1, $2, $3)
		ON CONFLICT (owner_id, subject_id) DO UPDATE SET pinned_enc = EXCLUDED.pinned_enc, updated_at = now()`, owner, subject, pin)
	if violates(err, "user_key_pins_subject_id_fkey") {
		return ErrNotFound
	}
	return err
}

// ── Shares ──────────────────────────────────────────────────────────────────

// SharedKey is a document key sealed and signed for one person.
type SharedKey struct {
	RecipientID  uuid.UUID `json:"recipient_id"`
	Role         int16     `json:"role"`
	EphemeralPub string    `json:"ephemeral_pub"`
	WrappedKey   string    `json:"wrapped_cek"`
	Signature    string    `json:"signature"`
}

// accessEvent adds a line to a document's sharing history. It keeps the address
// of the person it is about, so it can still be read when their account is gone.
func accessEvent(ctx context.Context, tx pgx.Tx, document, actor uuid.UUID, subject *uuid.UUID, label *string, event string, role, epoch *int16) error {
	_, err := tx.Exec(ctx, `
		INSERT INTO workspace_access_events (document_id, actor_id, subject_id, subject_label, event, role, epoch)
		VALUES ($1, $2, $3, COALESCE($4, (SELECT email FROM users WHERE id = $3)), $5, $6, $7)`,
		document, actor, subject, label, event, role, epoch)
	return err
}

// ShareDocument gives somebody access, once they accept. The key has to be
// sealed for the document's current epoch, and for keys that somebody has.
func (d *DB) ShareDocument(ctx context.Context, user, id uuid.UUID, epoch, alg int16, k SharedKey) error {
	return d.tx(ctx, func(tx pgx.Tx) error {
		doc, err := lockDocument(ctx, tx, user, id, ownsDocument)
		if err != nil {
			return err
		}
		if epoch != doc.Epoch {
			return ErrStaleKey
		}
		if err := roomForShare(ctx, tx, id); err != nil {
			return err
		}
		tag, err := tx.Exec(ctx, `
			INSERT INTO workspace_document_grants (document_id, epoch, role, alg, recipient_id, sender_id, ephemeral_pub, wrapped_cek, signature)
			SELECT $1, $2, $3, $4, u.id, $6, $7, $8, $9
			  FROM users u JOIN user_identity_keys k ON k.user_id = u.id
			 WHERE u.id = $5 AND u.status = 'active'`, id, epoch, k.Role, alg, k.RecipientID, user, k.EphemeralPub, k.WrappedKey, k.Signature)
		if err := one(tag, err); err != nil {
			if violates(err, "") {
				return ErrGrantExists
			}
			return err
		}
		return accessEvent(ctx, tx, id, user, &k.RecipientID, nil, "shared", &k.Role, &epoch)
	})
}

func roomForShare(ctx context.Context, tx pgx.Tx, document uuid.UUID) error {
	var n int
	if err := tx.QueryRow(ctx, `SELECT count(*) FROM workspace_document_grants WHERE document_id = $1`, document).Scan(&n); err != nil {
		return err
	}
	if n >= MostDocumentShares {
		return ErrTooMany
	}
	return nil
}

// ChangeDocumentShare gives somebody another role. The role is part of what
// is signed, so this takes a newly sealed key.
func (d *DB) ChangeDocumentShare(ctx context.Context, user, id uuid.UUID, epoch, alg int16, k SharedKey) error {
	return d.tx(ctx, func(tx pgx.Tx) error {
		doc, err := lockDocument(ctx, tx, user, id, ownsDocument)
		if err != nil {
			return err
		}
		if epoch != doc.Epoch {
			return ErrStaleKey
		}
		if err := one(tx.Exec(ctx, `
			UPDATE workspace_document_grants SET role = $3, alg = $4, ephemeral_pub = $5, wrapped_cek = $6, signature = $7
			 WHERE document_id = $1 AND recipient_id = $2 AND epoch = $8`, id, k.RecipientID, k.Role, alg, k.EphemeralPub, k.WrappedKey, k.Signature, doc.Epoch)); err != nil {
			return err
		}
		return accessEvent(ctx, tx, id, user, &k.RecipientID, nil, "role_changed", &k.Role, &doc.Epoch)
	})
}

// EndDocumentShare takes somebody's access away; people may end their own.
func (d *DB) EndDocumentShare(ctx context.Context, actor, id, recipient uuid.UUID) error {
	return d.tx(ctx, func(tx pgx.Tx) error {
		if err := takeDocument(ctx, tx, id); err != nil {
			return err
		}
		if err := one(tx.Exec(ctx, `
			DELETE FROM workspace_document_grants g WHERE g.document_id = $2 AND g.recipient_id = $3
			   AND ($1 = g.recipient_id OR EXISTS (SELECT 1 FROM workspace_documents WHERE id = g.document_id AND user_id = $1))`, actor, id, recipient)); err != nil {
			return err
		}
		return accessEvent(ctx, tx, id, actor, &recipient, nil, "revoked", nil, nil)
	})
}

// AcceptDocumentShare accepts what somebody shared.
func (d *DB) AcceptDocumentShare(ctx context.Context, user, id uuid.UUID) error {
	return d.tx(ctx, func(tx pgx.Tx) error {
		if err := takeDocument(ctx, tx, id); err != nil {
			return err
		}
		var before *time.Time
		if err := tx.QueryRow(ctx, `SELECT accepted_at FROM workspace_document_grants WHERE document_id = $2 AND recipient_id = $1`, user, id).Scan(&before); err != nil {
			return notFound(err)
		}
		if before != nil {
			return nil
		}
		if _, err := tx.Exec(ctx, `UPDATE workspace_document_grants SET accepted_at = now() WHERE document_id = $2 AND recipient_id = $1`, user, id); err != nil {
			return err
		}
		return accessEvent(ctx, tx, id, user, &user, nil, "accepted", nil, nil)
	})
}

// DocumentShare is a line of the owner's list of people.
type DocumentShare struct {
	RecipientID    uuid.UUID  `json:"recipient_id"`
	RecipientEmail string     `json:"recipient_email"`
	RecipientName  string     `json:"recipient_name"`
	Role           int16      `json:"role"`
	Epoch          int16      `json:"epoch"`
	AcceptedAt     *time.Time `json:"accepted_at,omitempty"`
	CreatedAt      time.Time  `json:"created_at"`
}

func (d *DB) checkOwnsDocument(ctx context.Context, user, id uuid.UUID) error {
	var ok bool
	if err := d.Pool.QueryRow(ctx, `SELECT EXISTS (SELECT 1 FROM workspace_documents WHERE id = $2 AND user_id = $1)`, user, id).Scan(&ok); err != nil {
		return err
	}
	if !ok {
		return ErrNotFound
	}
	return nil
}

// ListDocumentShares tells the owner who has access.
func (d *DB) ListDocumentShares(ctx context.Context, user, id uuid.UUID) ([]DocumentShare, error) {
	if err := d.checkOwnsDocument(ctx, user, id); err != nil {
		return nil, err
	}
	return many[DocumentShare](ctx, d.Pool, `
		SELECT g.recipient_id, u.email, u.full_name, g.role, g.epoch, g.accepted_at, g.created_at
		  FROM workspace_document_grants g JOIN users u ON u.id = g.recipient_id WHERE g.document_id = $1 ORDER BY g.created_at`, id)
}

// DocumentGrant is a share with the sealed key, as its recipient gets it.
type DocumentGrant struct {
	DocumentID    uuid.UUID  `json:"document_id"`
	Epoch         int16      `json:"epoch"`
	PrincipalType int16      `json:"principal_type"`
	Role          int16      `json:"role"`
	Alg           int16      `json:"alg"`
	RecipientID   uuid.UUID  `json:"recipient_id"`
	SenderID      uuid.UUID  `json:"sender_id"`
	EphemeralPub  string     `json:"ephemeral_pub"`
	WrappedKey    string     `json:"wrapped_cek"`
	Signature     string     `json:"signature"`
	AcceptedAt    *time.Time `json:"accepted_at,omitempty"`
	CreatedAt     time.Time  `json:"created_at"`
}

// SharedDocument is a document of somebody else that a person can open. The
// sender is whoever sealed and signed its key for them, with the public keys to
// check that: the owner, or the person themselves when they came by an
// invitation (ClaimInvitation).
type SharedDocument struct {
	Grant      DocumentGrant `json:"grant"`
	Kind       string        `json:"kind"`
	TitleEnc   string        `json:"title_enc"`
	SizeBytes  int64         `json:"size_bytes"`
	UpdatedAt  time.Time     `json:"updated_at"`
	OwnerID    uuid.UUID     `json:"owner_id"`
	OwnerEmail string        `json:"owner_email"`
	OwnerName  string        `json:"owner_name"`
	SenderKEM  string        `json:"sender_public_kem"`
	SenderSig  string        `json:"sender_public_sig"`
	EditMode   string        `json:"edit_mode"`
}

// ListDocumentsSharedWith returns what others shared with a person, accepted
// or not.
func (d *DB) ListDocumentsSharedWith(ctx context.Context, user uuid.UUID) ([]SharedDocument, error) {
	rows, err := d.Pool.Query(ctx, `
		SELECT g.document_id, g.epoch, g.principal_type, g.role, g.alg, g.recipient_id, g.sender_id, g.ephemeral_pub, g.wrapped_cek,
		       g.signature, g.accepted_at, g.created_at, doc.kind, doc.title_enc, doc.size_bytes, doc.updated_at,
		       o.id, o.email, o.full_name, k.public_kem, k.public_sig, doc.edit_mode
		  FROM workspace_document_grants g JOIN workspace_documents doc ON doc.id = g.document_id
		  JOIN users o ON o.id = doc.user_id JOIN user_identity_keys k ON k.user_id = g.sender_id
		 WHERE g.recipient_id = $1 ORDER BY g.created_at DESC`, user)
	if err != nil {
		return nil, err
	}
	return pgx.CollectRows(rows, func(row pgx.CollectableRow) (SharedDocument, error) {
		var s SharedDocument
		g := &s.Grant
		err := row.Scan(&g.DocumentID, &g.Epoch, &g.PrincipalType, &g.Role, &g.Alg, &g.RecipientID, &g.SenderID, &g.EphemeralPub, &g.WrappedKey,
			&g.Signature, &g.AcceptedAt, &g.CreatedAt, &s.Kind, &s.TitleEnc, &s.SizeBytes, &s.UpdatedAt,
			&s.OwnerID, &s.OwnerEmail, &s.OwnerName, &s.SenderKEM, &s.SenderSig, &s.EditMode)
		return s, err
	})
}

// DocumentRotation is a document encrypted again under a new key, which only
// the people in Shares get. Revision is that of the text it was made from: when
// somebody saved after it, their edits would be lost, so the answer is
// ErrRevisionConflict and the revision now.
type DocumentRotation struct {
	Epoch      int16
	Revision   int64
	Alg        int16
	WrappedKey string
	TitleEnc   string
	Content    string
	Shares     []SharedKey
}

// RotateDocumentKey starts a new epoch. Everything happens at once or not at
// all; the revision moves too, so an editor that still has the old key cannot
// save over it. Invitations nobody used carry the old key and are withdrawn.
// Earlier versions stay under the old key: only the owner can fetch them.
func (d *DB) RotateDocumentKey(ctx context.Context, user, id uuid.UUID, r DocumentRotation) (revision int64, err error) {
	err = d.tx(ctx, func(tx pgx.Tx) error {
		doc, err := lockDocument(ctx, tx, user, id, ownsDocument)
		if err != nil {
			return err
		}
		if r.Epoch != doc.Epoch+1 {
			return ErrStaleKey
		}
		if r.Revision != doc.Revision {
			revision = doc.Revision
			return ErrRevisionConflict
		}
		type before struct {
			Recipient  uuid.UUID
			Role       int16
			AcceptedAt *time.Time
			Invitation *uuid.UUID
		}
		had, err := many[before](ctx, tx, `SELECT recipient_id, role, accepted_at, from_invitation FROM workspace_document_grants WHERE document_id = $1`, id)
		if err != nil {
			return err
		}
		known := map[uuid.UUID]before{}
		for _, b := range had {
			known[b.Recipient] = b
		}
		for _, s := range r.Shares {
			if b, ok := known[s.RecipientID]; !ok || b.Role != s.Role {
				return ErrNewRecipient
			}
		}
		if _, err := tx.Exec(ctx, `INSERT INTO workspace_document_keys (document_id, epoch, alg, wrapped_cek) VALUES ($1, $2, $3, $4)`, id, r.Epoch, r.Alg, r.WrappedKey); err != nil {
			return err
		}
		if _, err := tx.Exec(ctx, `
			UPDATE workspace_documents SET title_enc = $2, size_bytes = CASE WHEN edit_mode = 'e2ee' THEN $3 ELSE size_bytes END,
			       key_rotated_at = now(), updated_at = now()
			 WHERE id = $1`, id, r.TitleEnc, int64(len(r.Content))); err != nil {
			return err
		}
		if _, err := tx.Exec(ctx, `DELETE FROM workspace_document_grants WHERE document_id = $1`, id); err != nil {
			return err
		}
		for _, s := range r.Shares {
			b := known[s.RecipientID]
			if _, err := tx.Exec(ctx, `
				INSERT INTO workspace_document_grants (document_id, epoch, role, alg, recipient_id, sender_id, ephemeral_pub, wrapped_cek, signature, accepted_at, from_invitation)
				VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11)`, id, r.Epoch, s.Role, r.Alg, s.RecipientID, user, s.EphemeralPub, s.WrappedKey, s.Signature, b.AcceptedAt, b.Invitation); err != nil {
				return err
			}
		}
		if _, err := tx.Exec(ctx, `UPDATE workspace_invitations SET revoked_at = now() WHERE document_id = $1 AND claimed_at IS NULL AND revoked_at IS NULL`, id); err != nil {
			return err
		}
		if err := accessEvent(ctx, tx, id, user, nil, nil, "key_rotated", nil, &r.Epoch); err != nil {
			return err
		}
		// The same body under another key is as large as before, so this also
		// works when the storage is full.
		return withinQuota(ctx, tx, user, func() error {
			return tx.QueryRow(ctx, `UPDATE workspace_document_content SET content = $2, revision = revision + 1, updated_at = now() WHERE document_id = $1 RETURNING revision`,
				id, r.Content).Scan(&revision)
		})
	})
	return revision, err
}

// DocumentOwner says whose document it is.
func (d *DB) DocumentOwner(ctx context.Context, id uuid.UUID) (owner uuid.UUID, err error) {
	err = notFound(d.Pool.QueryRow(ctx, `SELECT user_id FROM workspace_documents WHERE id = $1`, id).Scan(&owner))
	return owner, err
}

// DocumentAudience lists everybody who should hear that a document changed:
// the owner and whoever it is shared with, accepted or not.
func (d *DB) DocumentAudience(ctx context.Context, id uuid.UUID) ([]uuid.UUID, error) {
	return column[uuid.UUID](ctx, d.Pool, `
		SELECT user_id FROM workspace_documents WHERE id = $1 UNION SELECT recipient_id FROM workspace_document_grants WHERE document_id = $1`, id)
}

// AccessEvent is a line of a document's sharing history.
type AccessEvent struct {
	ID           int64      `json:"id"`
	Event        string     `json:"event"`
	ActorID      *uuid.UUID `json:"actor_id,omitempty"`
	SubjectID    *uuid.UUID `json:"subject_id,omitempty"`
	SubjectLabel *string    `json:"subject_label,omitempty"`
	Role         *int16     `json:"role,omitempty"`
	Epoch        *int16     `json:"epoch,omitempty"`
	CreatedAt    time.Time  `json:"created_at"`
}

// ListAccessEvents returns that history to the owner, the latest first.
func (d *DB) ListAccessEvents(ctx context.Context, user, id uuid.UUID, limit int) ([]AccessEvent, error) {
	if err := d.checkOwnsDocument(ctx, user, id); err != nil {
		return nil, err
	}
	return many[AccessEvent](ctx, d.Pool, `
		SELECT id, event, actor_id, subject_id, subject_label, role, epoch, created_at FROM workspace_access_events
		 WHERE document_id = $1 ORDER BY created_at DESC, id DESC LIMIT $2`, id, limit)
}

// ── Invitations ─────────────────────────────────────────────────────────────

// Invitation shares a document with somebody who has no keys yet: its key is
// sealed to a one-time key pair whose private half is in the link.
type Invitation struct {
	ID           uuid.UUID `json:"id"`
	DocumentID   uuid.UUID `json:"document_id"`
	Epoch        int16     `json:"epoch"`
	Role         int16     `json:"role"`
	Alg          int16     `json:"alg"`
	InviterID    uuid.UUID `json:"inviter_id"`
	Email        string    `json:"email"`
	RecipientPub string    `json:"recipient_pub"`
	EphemeralPub string    `json:"ephemeral_pub"`
	WrappedKey   string    `json:"wrapped_cek"`
	Signature    string    `json:"signature"`
	ExpiresAt    time.Time `json:"expires_at"`
}

// ErrTooManyInvitations: a document has its most open invitations.
var ErrTooManyInvitations = errors.New("too many open invitations")

// InviteToDocument stores an invitation, unless the document has most open
// ones already.
func (d *DB) InviteToDocument(ctx context.Context, user uuid.UUID, i Invitation, most int) error {
	return d.tx(ctx, func(tx pgx.Tx) error {
		doc, err := lockDocument(ctx, tx, user, i.DocumentID, ownsDocument)
		if err != nil {
			return err
		}
		if i.Epoch != doc.Epoch {
			return ErrStaleKey
		}
		var open int
		if err := tx.QueryRow(ctx, `SELECT count(*) FROM workspace_invitations WHERE document_id = $1 AND claimed_at IS NULL AND revoked_at IS NULL AND expires_at > now()`, i.DocumentID).Scan(&open); err != nil {
			return err
		}
		if open >= most {
			return ErrTooManyInvitations
		}
		if _, err := tx.Exec(ctx, `
			INSERT INTO workspace_invitations (id, document_id, epoch, role, alg, inviter_id, email, recipient_pub, ephemeral_pub, wrapped_cek, signature, expires_at)
			VALUES ($1, $2, $3, $4, $5, $6, lower($7), $8, $9, $10, $11, $12)`,
			i.ID, i.DocumentID, i.Epoch, i.Role, i.Alg, user, i.Email, i.RecipientPub, i.EphemeralPub, i.WrappedKey, i.Signature, i.ExpiresAt); err != nil {
			if violates(err, "") {
				return ErrIDTaken
			}
			return err
		}
		return accessEvent(ctx, tx, i.DocumentID, user, nil, &i.Email, "invited", &i.Role, &i.Epoch)
	})
}

// InvitationView is an invitation in the owner's list.
type InvitationView struct {
	ID        uuid.UUID  `json:"id"`
	Email     string     `json:"email"`
	Role      int16      `json:"role"`
	Epoch     int16      `json:"epoch"`
	ExpiresAt time.Time  `json:"expires_at"`
	ClaimedAt *time.Time `json:"claimed_at,omitempty"`
	RevokedAt *time.Time `json:"revoked_at,omitempty"`
	CreatedAt time.Time  `json:"created_at"`
}

// ListInvitations returns a document's invitations to its owner.
func (d *DB) ListInvitations(ctx context.Context, user, document uuid.UUID) ([]InvitationView, error) {
	if err := d.checkOwnsDocument(ctx, user, document); err != nil {
		return nil, err
	}
	return many[InvitationView](ctx, d.Pool, `
		SELECT id, email, role, epoch, expires_at, claimed_at, revoked_at, created_at FROM workspace_invitations WHERE document_id = $1 ORDER BY created_at DESC`, document)
}

// WithdrawInvitation ends an invitation nobody used yet.
func (d *DB) WithdrawInvitation(ctx context.Context, user, document, id uuid.UUID) error {
	return d.tx(ctx, func(tx pgx.Tx) error {
		if _, err := lockDocument(ctx, tx, user, document, ownsDocument); err != nil {
			return err
		}
		var email string
		if err := tx.QueryRow(ctx, `
			UPDATE workspace_invitations SET revoked_at = now() WHERE id = $2 AND document_id = $1 AND claimed_at IS NULL AND revoked_at IS NULL RETURNING email`,
			document, id).Scan(&email); err != nil {
			return notFound(err)
		}
		return accessEvent(ctx, tx, document, user, nil, &email, "invite_revoked", nil, nil)
	})
}

// InvitationPreview is what somebody holding the link sees before signing in.
type InvitationPreview struct {
	ID          uuid.UUID `json:"id"`
	InviterName string    `json:"inviter_name"`
	Kind        string    `json:"kind"`
	Role        int16     `json:"role"`
	Email       string    `json:"email"`
	ExpiresAt   time.Time `json:"expires_at"`
	Status      string    `json:"status"` // usable, expired, claimed or revoked
}

// GetInvitationPreview returns it. It holds no key.
func (d *DB) GetInvitationPreview(ctx context.Context, id uuid.UUID) (*InvitationPreview, error) {
	return single[InvitationPreview](ctx, d.Pool, `
		SELECT i.id, u.full_name, doc.kind, i.role, i.email, i.expires_at,
		       CASE WHEN i.claimed_at IS NOT NULL THEN 'claimed' WHEN i.revoked_at IS NOT NULL OR u.status <> 'active' THEN 'revoked' WHEN i.expires_at <= now() THEN 'expired' ELSE 'usable' END
		  FROM workspace_invitations i JOIN users u ON u.id = i.inviter_id JOIN workspace_documents doc ON doc.id = i.document_id WHERE i.id = $1`, id)
}

// InvitationMaterial is an invitation with its sealed key and the inviter's
// public keys, for the person it is addressed to.
type InvitationMaterial struct {
	Invitation
	InviterPublicSig string `json:"inviter_public_sig"`
	InviterPublicKEM string `json:"inviter_public_kem"`
	InviterName      string `json:"inviter_name"`
	InviterEmail     string `json:"inviter_email"`
}

// openInvitation returns an invitation this person can use. While the account of
// whoever wrote it is suspended nobody can: it may not have been them.
func openInvitation(ctx context.Context, q querier, id, user uuid.UUID, lock string) (*Invitation, error) {
	i := &Invitation{}
	var usable, theirs bool
	err := q.QueryRow(ctx, `
		SELECT i.id, i.document_id, i.epoch, i.role, i.alg, i.inviter_id, i.email, i.recipient_pub, i.ephemeral_pub, i.wrapped_cek, i.signature, i.expires_at,
		       i.claimed_at IS NULL AND i.revoked_at IS NULL AND i.expires_at > now() AND (SELECT status FROM users WHERE id = i.inviter_id) = 'active',
		       i.email = (SELECT email FROM users WHERE id = $2)
		  FROM workspace_invitations i WHERE i.id = $1`+lock, id, user).
		Scan(&i.ID, &i.DocumentID, &i.Epoch, &i.Role, &i.Alg, &i.InviterID, &i.Email, &i.RecipientPub, &i.EphemeralPub, &i.WrappedKey, &i.Signature, &i.ExpiresAt, &usable, &theirs)
	switch {
	case err != nil:
		return nil, notFound(err)
	case !usable:
		return nil, ErrInvitationUsed
	case !theirs:
		return nil, ErrInvitationOther
	}
	return i, nil
}

// GetInvitation returns an invitation to the person it is for.
func (d *DB) GetInvitation(ctx context.Context, id, user uuid.UUID) (*InvitationMaterial, error) {
	i, err := openInvitation(ctx, d.Pool, id, user, "")
	if err != nil {
		return nil, err
	}
	m := &InvitationMaterial{Invitation: *i}
	return m, notFound(d.Pool.QueryRow(ctx, `
		SELECT k.public_sig, k.public_kem, u.full_name, u.email FROM users u JOIN user_identity_keys k ON k.user_id = u.id WHERE u.id = $1`, i.InviterID).
		Scan(&m.InviterPublicSig, &m.InviterPublicKEM, &m.InviterName, &m.InviterEmail))
}

// ClaimInvitation uses an invitation up. The person's browser checked the
// inviter's signature, took the document's key out of the invitation and sealed
// it for the person's own keys, so that no link opens the document any more. It
// signed that itself: the sender of this share is the person who has it.
func (d *DB) ClaimInvitation(ctx context.Context, user, id uuid.UUID, k SharedKey) (document uuid.UUID, err error) {
	err = d.tx(ctx, func(tx pgx.Tx) error {
		if err := tx.QueryRow(ctx, `SELECT document_id FROM workspace_invitations WHERE id = $1`, id).Scan(&document); err != nil {
			return notFound(err)
		}
		if err := takeDocument(ctx, tx, document); err != nil {
			return err
		}
		i, err := openInvitation(ctx, tx, id, user, ` FOR UPDATE OF i`)
		if err != nil {
			return err
		}
		var has bool
		if err := tx.QueryRow(ctx, `
			SELECT EXISTS (SELECT 1 FROM workspace_document_grants WHERE document_id = $1 AND recipient_id = $2)
			    OR EXISTS (SELECT 1 FROM workspace_documents WHERE id = $1 AND user_id = $2)`, document, user).Scan(&has); err != nil {
			return err
		}
		if has {
			return ErrHasAccess
		}
		if err := roomForShare(ctx, tx, document); err != nil {
			return err
		}
		if _, err := tx.Exec(ctx, `
			INSERT INTO workspace_document_grants (document_id, epoch, role, alg, recipient_id, sender_id, ephemeral_pub, wrapped_cek, signature, accepted_at, from_invitation)
			VALUES ($1, $2, $3, $4, $5, $5, $6, $7, $8, now(), $9)`,
			document, i.Epoch, i.Role, i.Alg, user, k.EphemeralPub, k.WrappedKey, k.Signature, id); err != nil {
			return err
		}
		if _, err := tx.Exec(ctx, `UPDATE workspace_invitations SET claimed_at = now(), claimed_by = $2 WHERE id = $1`, id, user); err != nil {
			return err
		}
		return accessEvent(ctx, tx, document, user, &user, &i.Email, "invite_claimed", &i.Role, &i.Epoch)
	})
	return document, err
}

// TidyWorkspace removes what nobody looks at any more: activity older than a
// year, and invitations that ended a month ago. What happened to a document
// stays in its history. The Office service itself ends a connection after 30
// days, so nobody has had an editor open for longer.
func (d *DB) TidyWorkspace(ctx context.Context) error {
	for _, sql := range []string{
		`DELETE FROM workspace_activity WHERE created_at < now() - interval '1 year'`,
		`DELETE FROM workspace_invitations WHERE LEAST(claimed_at, revoked_at, expires_at) < now() - interval '30 days'`,
		`DELETE FROM workspace_office_editors WHERE opened_at < now() - interval '31 days'`,
	} {
		if _, err := d.Pool.Exec(ctx, sql); err != nil {
			return err
		}
	}
	return nil
}
