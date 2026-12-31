package db

import (
	"context"
	"errors"

	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"

	"avikeep/internal/blob"
)

// Documents their owner moved to the Office editor. The server can read
// these: their content is a stored file like any other, sealed under the
// server's key. Who may open or change one is decided by the same two
// conditions as for private documents (canReadDocument, canWriteDocument):
// the Office editor changes where the content lives, not who may reach it.

var (
	// ErrNotCollaborative: the document is still end-to-end encrypted.
	ErrNotCollaborative = errors.New("the document is not in Office mode")
	// ErrAlreadyCollaborative: the document is in Office mode.
	ErrAlreadyCollaborative = errors.New("the document is in Office mode")
	// ErrSessionOver: the editing session a save belongs to has ended.
	ErrSessionOver = errors.New("the editing session is over")
)

// CollabSession is everything needed to open the Office editor, read in one
// query so the permission and what it permits belong together. There is no
// title in it: titles stay encrypted.
type CollabSession struct {
	DocumentID uuid.UUID
	Kind       string
	Content    blob.Info
	Format     string
	DocKey     string
	Revision   int64
	CanWrite   bool // an editor's right; see Full
	IsOwner    bool
	// Full: the owner's storage is. What the Office editor saves is taken
	// whatever its size, because refusing it would lose somebody's work, so
	// nobody may begin to write when there is no room.
	Full bool
}

// GetCollabSession returns ErrNotFound when the person may not read the
// document at all, and ErrNotCollaborative when it was not converted.
func (d *DB) GetCollabSession(ctx context.Context, user, document uuid.UUID) (*CollabSession, error) {
	return collabSession(ctx, d.Pool, user, document)
}

func collabSession(ctx context.Context, q querier, user, document uuid.UUID) (*CollabSession, error) {
	s := &CollabSession{DocumentID: document}
	var ready bool
	err := q.QueryRow(ctx, `
		SELECT doc.kind, doc.edit_mode = 'collaborative' AND c.document_id IS NOT NULL,
		       COALESCE(b.id, '00000000-0000-0000-0000-000000000000'), COALESCE(b.key_sealed, ''), COALESCE(b.size_bytes, 0), COALESCE(c.format, ''), COALESCE(c.doc_key, ''), COALESCE(c.revision, 0),
		       `+canWriteDocument+`, doc.user_id = $1, COALESCE(s.used_bytes + s.reserved_bytes >= s.quota_bytes, false)
		  FROM workspace_documents doc
		  LEFT JOIN workspace_collab_content c ON c.document_id = doc.id
		  LEFT JOIN blobs b ON b.id = c.blob_id
		  LEFT JOIN spaces s ON s.owner_id = doc.user_id
		 WHERE doc.id = $2 AND `+canReadDocument, user, document).
		Scan(&s.Kind, &ready, &s.Content.ID, &s.Content.KeySealed, &s.Content.Size, &s.Format, &s.DocKey, &s.Revision, &s.CanWrite, &s.IsOwner, &s.Full)
	if err != nil {
		return nil, notFound(err)
	}
	if !ready {
		return nil, ErrNotCollaborative
	}
	return s, nil
}

// GetOwnDocumentMode returns kind and mode of a document its owner is about
// to convert; for anybody else it does not exist.
func (d *DB) GetOwnDocumentMode(ctx context.Context, owner, document uuid.UUID) (kind, mode string, err error) {
	err = notFound(d.Pool.QueryRow(ctx, `SELECT kind, edit_mode FROM workspace_documents WHERE id = $2 AND user_id = $1`, owner, document).Scan(&kind, &mode))
	return kind, mode, err
}

// What the Office service last said about an editing session.
const (
	// OfficeClosed: nobody writes, and there is nothing that we do not have.
	OfficeClosed = "closed"
	// OfficeOpen: somebody writes, or what they wrote is still to come.
	OfficeOpen = "open"
	// OfficeUnsaved: something that was written could not be handed over or
	// stored. The service keeps it, for whoever opens the document with the same
	// key again. So the key has to stay until it is stored after all.
	OfficeUnsaved = "unsaved"
)

// CollabContent is a document as the Office service knows it.
type CollabContent struct {
	DocumentID uuid.UUID
	Format     string
	DocKey     string
	Revision   int64
	Session    string // OfficeClosed, OfficeOpen or OfficeUnsaved
	// Awaited: the service has not said its last word yet. Somebody can write at
	// this moment, or has just left: it saves some time after the last one did.
	Awaited bool
}

func (d *DB) collabContent(ctx context.Context, where string, arg any) (*CollabContent, error) {
	c := &CollabContent{}
	err := d.Pool.QueryRow(ctx, `
		SELECT c.document_id, c.format, c.doc_key, c.revision, c.session,
		       EXISTS (SELECT 1 FROM workspace_office_editors e
		                WHERE e.document_id = c.document_id AND e.can_write AND (e.left_at IS NULL OR e.left_at > COALESCE(c.over_at, '-infinity')))
		  FROM workspace_collab_content c WHERE `+where, arg).
		Scan(&c.DocumentID, &c.Format, &c.DocKey, &c.Revision, &c.Session, &c.Awaited)
	return c, notFound(err)
}

// GetCollabByDocKey finds the document of an editing session. The key is all
// the Office service knows, so it has to be unguessable.
func (d *DB) GetCollabByDocKey(ctx context.Context, docKey string) (*CollabContent, error) {
	return d.collabContent(ctx, `c.doc_key = $1`, docKey)
}

// GetCollabContent returns the state of a document in Office mode.
func (d *DB) GetCollabContent(ctx context.Context, document uuid.UUID) (*CollabContent, error) {
	return d.collabContent(ctx, `c.document_id = $1`, document)
}

// Conversion moves a document to Office mode.
type Conversion struct {
	Content blob.Info // what its owner's browser decrypted and sent
	Format  string
	DocKey  string
	// Revision is the private document it was made from. When that moved on
	// meanwhile, converting would drop somebody's edits: ErrRevisionConflict.
	Revision int64
}

// ConvertToCollaborative makes a document readable by the server. Only its
// owner can. The encrypted original stays, so a document that was converted but
// never edited can go back unchanged.
func (d *DB) ConvertToCollaborative(ctx context.Context, who Actor, document uuid.UUID, n Conversion) error {
	return d.tx(ctx, func(tx pgx.Tx) error {
		doc, err := lockDocument(ctx, tx, who.ID, document, ownsDocument)
		switch {
		case err != nil:
			return err
		case doc.Mode != "e2ee":
			return ErrAlreadyCollaborative
		case doc.Revision != n.Revision:
			return ErrRevisionConflict
		}
		var kind string
		if err := tx.QueryRow(ctx, `
			UPDATE workspace_documents SET edit_mode = 'collaborative', converted_at = now(), converted_by = $2, size_bytes = $3, updated_at = now()
			 WHERE id = $1 RETURNING kind`, document, who.ID, n.Content.Size).Scan(&kind); err != nil {
			return err
		}
		if err := d.record(ctx, tx, who, Event{Action: "document.converted", TargetType: "document", TargetID: document.String(), Details: map[string]any{"kind": kind, "format": n.Format}}); err != nil {
			return err
		}
		return withinQuota(ctx, tx, who.ID, func() error {
			_, err := tx.Exec(ctx, `
				INSERT INTO workspace_collab_content (document_id, user_id, blob_id, size_bytes, format, doc_key, last_editor_id) VALUES ($1, $2, $3, $4, $5, $6, $2)`,
				document, who.ID, n.Content.ID, n.Content.Size, n.Format, n.DocKey)
			return err
		})
	})
}

// CollabSave is a file the Office service hands over.
type CollabSave struct {
	Document uuid.UUID
	DocKey   string // of the session it comes from
	Content  blob.Info
	Editor   *uuid.UUID
	// NextKey is set when the session is over: it is the key of the next one,
	// which has to download the document afresh. While a session runs its key
	// has to stay, because the service addresses it by that.
	NextKey string
}

// SaveCollab puts what the Office service saved in place of the document's
// content. A session that was ended has no say any more: ErrSessionOver.
func (d *DB) SaveCollab(ctx context.Context, s CollabSave) (revision int64, err error) {
	err = d.tx(ctx, func(tx pgx.Tx) error {
		// The document before its content, like every other change of both.
		tag, err := tx.Exec(ctx, `
			UPDATE workspace_documents SET size_bytes = $2, updated_at = now() WHERE id = $1 AND edit_mode = 'collaborative'`, s.Document, s.Content.Size)
		if err != nil {
			return err
		}
		if tag.RowsAffected() == 0 {
			return ErrSessionOver
		}
		err = tx.QueryRow(ctx, `
			UPDATE workspace_collab_content
			   SET blob_id = $3, size_bytes = $4, revision = revision + 1, doc_key = COALESCE(NULLIF($5, ''), doc_key), updated_at = now(),
			       session = CASE WHEN $5 = '' THEN 'open' ELSE 'closed' END,
			       over_at = CASE WHEN $5 = '' THEN over_at END,
			       last_editor_id = COALESCE((SELECT id FROM users WHERE id = $6), last_editor_id)
			 WHERE document_id = $1 AND doc_key = $2 RETURNING revision`, s.Document, s.DocKey, s.Content.ID, s.Content.Size, s.NextKey, s.Editor).Scan(&revision)
		if errors.Is(err, pgx.ErrNoRows) {
			return ErrSessionOver
		}
		if err == nil && s.NextKey != "" {
			_, err = tx.Exec(ctx, `DELETE FROM workspace_office_editors WHERE document_id = $1`, s.Document)
		}
		return err
	})
	return revision, err
}

// EndCollabSession gives a document the key of its next session without
// touching the content. Whatever the Office service still sends for the old
// one is refused from now on. ended is false when that session was over already.
func (d *DB) EndCollabSession(ctx context.Context, document uuid.UUID, docKey, nextKey string) (ended bool, err error) {
	err = d.tx(ctx, func(tx pgx.Tx) error {
		tag, err := tx.Exec(ctx, `
			UPDATE workspace_collab_content SET doc_key = $3, session = 'closed', over_at = NULL, updated_at = now() WHERE document_id = $1 AND doc_key = $2`, document, docKey, nextKey)
		if err != nil || tag.RowsAffected() == 0 {
			return err
		}
		ended = true
		_, err = tx.Exec(ctx, `DELETE FROM workspace_office_editors WHERE document_id = $1`, document)
		return err
	})
	return ended, err
}

// ReturnToE2EE takes a document back to end-to-end encryption, with the body
// its owner's browser encrypted from the Office file. The readable content is
// deleted with its row. revision is that of the file: when somebody saved after
// it, their edits would be lost, so the answer is ErrRevisionConflict.
func (d *DB) ReturnToE2EE(ctx context.Context, who Actor, document uuid.UUID, revision int64, s DocumentSave) (saved int64, err error) {
	err = d.tx(ctx, func(tx pgx.Tx) error {
		doc, err := lockDocument(ctx, tx, who.ID, document, ownsDocument)
		switch {
		case err != nil:
			return err
		case doc.Mode != "collaborative":
			return ErrNotCollaborative
		case s.Epoch != doc.Epoch:
			return ErrStaleKey
		}
		var now int64
		if err := tx.QueryRow(ctx, `SELECT revision FROM workspace_collab_content WHERE document_id = $1`, document).Scan(&now); err != nil {
			return err
		}
		if now != revision {
			return ErrRevisionConflict
		}
		if _, err := tx.Exec(ctx, `UPDATE workspace_documents SET edit_mode = 'e2ee', converted_at = NULL, converted_by = NULL WHERE id = $1`, document); err != nil {
			return err
		}
		if err := d.record(ctx, tx, who, Event{Action: "document.returned", TargetType: "document", TargetID: document.String()}); err != nil {
			return err
		}
		return withinQuota(ctx, tx, who.ID, func() error {
			if _, err := tx.Exec(ctx, `DELETE FROM workspace_collab_content WHERE document_id = $1`, document); err != nil {
				return err
			}
			saved, err = putDocumentContent(ctx, tx, document, s)
			return err
		})
	})
	return saved, err
}

// ── Who has the editor open ─────────────────────────────────────────────────
//
// The Office service lets in whoever comes with a configuration we signed, and
// never asks again. So we note who that was, and end the editing session when
// one of them could not open the document any more (api.guardOffice).

// OpenOffice returns what the editor needs and notes that this person has it
// open, in this session.
func (d *DB) OpenOffice(ctx context.Context, who Actor, document uuid.UUID) (*CollabSession, error) {
	var s *CollabSession
	err := d.tx(ctx, func(tx pgx.Tx) error {
		// The editing session cannot end between the two steps below. If it
		// did, nobody would know about this editor.
		if _, err := tx.Exec(ctx, `SELECT 1 FROM workspace_collab_content WHERE document_id = $1 FOR SHARE`, document); err != nil {
			return err
		}
		var err error
		if s, err = collabSession(ctx, tx, who.ID, document); err != nil {
			return err
		}
		_, err = tx.Exec(ctx, `
			INSERT INTO workspace_office_editors (document_id, user_id, session_id, ip, can_write) VALUES ($1, $2, $3, $4, $5)
			ON CONFLICT (document_id, user_id, session_id, can_write) DO UPDATE SET ip = EXCLUDED.ip, opened_at = now(), left_at = NULL`,
			document, who.ID, who.SessionID, who.IP, s.CanWrite && !s.Full)
		return err
	})
	return s, err
}

// OfficeSession takes the Office service's word for an editing session: whether
// it is open, and who can write in it at this moment. It says so whenever
// somebody comes or goes. (Of those who only read it knows, but says, nothing.)
// It names people, not our sessions: somebody who is there is taken to be so
// where they opened the editor last.
//
// What could not be saved stays unsaved, whoever comes and goes. ErrNotFound: we
// ended that session.
func (d *DB) OfficeSession(ctx context.Context, docKey, session string, now []uuid.UUID) error {
	return d.tx(ctx, func(tx pgx.Tx) error {
		var document uuid.UUID
		err := tx.QueryRow(ctx, `
			UPDATE workspace_collab_content
			   SET session = CASE session WHEN 'unsaved' THEN session ELSE $2 END, over_at = CASE $2 WHEN 'closed' THEN now() ELSE over_at END
			 WHERE doc_key = $1 RETURNING document_id`, docKey, session).Scan(&document)
		if err != nil {
			return notFound(err)
		}
		_, err = tx.Exec(ctx, `
			WITH writers AS (
			    SELECT user_id, session_id, opened_at = max(opened_at) OVER (PARTITION BY user_id) AS latest FROM workspace_office_editors WHERE document_id = $1 AND can_write)
			UPDATE workspace_office_editors e
			   SET left_at = CASE WHEN e.user_id <> ALL (COALESCE($2::uuid[], '{}')) THEN COALESCE(e.left_at, now()) WHEN w.latest THEN NULL ELSE e.left_at END
			  FROM writers w WHERE e.document_id = $1 AND e.user_id = w.user_id AND e.session_id = w.session_id AND e.can_write`, document, now)
		return err
	})
}

// OfficeNotSaved notes that something written in an editing session is not
// stored here. The next save that works has everything. With over, this was the
// last one: nobody writes any more, and no other comes unless somebody opens the
// document again.
func (d *DB) OfficeNotSaved(ctx context.Context, docKey string, over bool) error {
	return d.tx(ctx, func(tx pgx.Tx) error {
		var document uuid.UUID
		err := tx.QueryRow(ctx, `
			UPDATE workspace_collab_content SET session = 'unsaved', over_at = CASE WHEN $2 THEN now() ELSE over_at END
			 WHERE doc_key = $1 RETURNING document_id`, docKey, over).Scan(&document)
		if errors.Is(err, pgx.ErrNoRows) {
			return nil // ended meanwhile
		}
		if err != nil || !over {
			return err
		}
		_, err = tx.Exec(ctx, `UPDATE workspace_office_editors SET left_at = COALESCE(left_at, now()) WHERE document_id = $1 AND can_write`, document)
		return err
	})
}

// LeaveOffice notes that somebody who could only read closed the editor, by the
// word of their page. That counts only halfway: see OfficeEditor.Left.
func (d *DB) LeaveOffice(ctx context.Context, document, user, session uuid.UUID) error {
	_, err := d.Pool.Exec(ctx, `
		UPDATE workspace_office_editors SET left_at = COALESCE(left_at, now())
		 WHERE document_id = $1 AND user_id = $2 AND session_id = $3 AND NOT can_write`, document, user, session)
	return err
}

// OfficeEditor is somebody who may have the Office editor open on a document.
type OfficeEditor struct {
	Document uuid.UUID
	DocKey   string
	User     uuid.UUID
	Session  uuid.UUID
	IP       string
	CanWrite bool
	// Left: their page says it closed the editor. A page can be changed to say
	// that and stay, so this excuses a session that ended meanwhile, but not
	// somebody who lost their access.
	Left bool
	// May: their account is active and they can still open the document the way
	// they did.
	May bool
}

// ListOfficeEditors returns them all. Whoever could write and has left, by the
// word of the Office service, is not among them.
func (d *DB) ListOfficeEditors(ctx context.Context) ([]OfficeEditor, error) {
	return many[OfficeEditor](ctx, d.Pool, `
		SELECT e.document_id, c.doc_key, e.user_id, e.session_id, e.ip, e.can_write, e.left_at IS NOT NULL,
		       EXISTS (SELECT 1 FROM users u WHERE u.id = e.user_id AND u.status = 'active')
		       AND (doc.user_id = e.user_id OR EXISTS (SELECT 1 FROM workspace_document_grants g
		           WHERE g.document_id = doc.id AND g.recipient_id = e.user_id AND g.accepted_at IS NOT NULL AND (g.role = 2 OR NOT e.can_write)))
		  FROM workspace_office_editors e JOIN workspace_collab_content c ON c.document_id = e.document_id JOIN workspace_documents doc ON doc.id = e.document_id
		 WHERE e.left_at IS NULL OR NOT e.can_write`)
}

// OfficePeople returns everybody who opened a document's editor since the
// editing session began.
func (d *DB) OfficePeople(ctx context.Context, document uuid.UUID) ([]uuid.UUID, error) {
	return column[uuid.UUID](ctx, d.Pool, `SELECT DISTINCT user_id FROM workspace_office_editors WHERE document_id = $1`, document)
}
