package api

import (
	"bufio"
	"bytes"
	"context"
	"errors"
	"fmt"
	"io"
	"log"
	"net/http"
	"regexp"
	"slices"
	"strconv"
	"strings"
	"sync"
	"time"

	"github.com/gin-gonic/gin"
	"github.com/google/uuid"

	"avikeep/internal/blob"
	"avikeep/internal/db"
	"avikeep/internal/live"
	"avikeep/internal/middleware"
	"avikeep/internal/onlyoffice"
	"avikeep/internal/ticket"
)

// ─── Workspace: the Office editor ───────────────────────────────────────────
//
// The owner of a document can move it to the Office editor (ONLYOFFICE), where
// several people write at the same time. From then on this server can read it,
// which the owner is told before; its title stays encrypted. The owner can take
// it back.
//
// The editor is a program of its own. A page starts it with a configuration we
// signed, which says whose document it is and whether that person may write.
// It fetches the document from us, and hands back what was written: now and
// then, and when the last writer leaves. That is where an editing session ends,
// and the next one gets another key.
//
// The editor never asks again whether somebody may still be there. So we note
// who opened it (db.OpenOffice), and when one of them could not open it any
// more, end the session: what was written is stored, and whoever may goes on in
// a new one (guardOffice).

const (
	officeFileMost = 100 << 20        // bytes
	officeStart    = 5 * time.Minute  // to start the editor with a configuration
	officeKept     = 2 * time.Minute  // nobody opens a document its owner is taking back
	officeFetch    = 5 * time.Minute  // to store what was written
	officeCheck    = time.Minute      // how often the guard looks without a reason
	officeTicket   = "office.content" // what the editor fetches a document with
)

// How long things may take; the tests are less patient.
var (
	officeSaves  = 25 * time.Second // the editor to hand over what was written
	officeLeaves = 5 * time.Second  // a page to leave when it is asked to
	officeWaits  = 40 * time.Second // a page for a session that is being closed
	officeLooks  = 300 * time.Millisecond
)

// officeFormats are the kinds of document with the editor's name for them and
// the files it may have.
var officeFormats = map[string]struct {
	editor  string
	formats []string
}{
	"document":     {"word", []string{"docx"}},
	"spreadsheet":  {"cell", []string{"xlsx", "csv"}},
	"presentation": {"slide", []string{"pptx"}},
}

// office is what the routes of the editor share.
type office struct {
	client *onlyoffice.Client // nil: this server has no Office editor
	asked  chan struct{}      // the guard should look now

	mu     sync.Mutex
	closed map[uuid.UUID]*closing
}

// closing keeps a document's editor closed.
type closing struct {
	until time.Time
	done  chan struct{} // nil: the session has ended, only nobody may open it yet
}

func newOffice(client *onlyoffice.Client) *office {
	return &office{client: client, asked: make(chan struct{}, 1), closed: map[uuid.UUID]*closing{}}
}

// look has the guard look at who has the editor open.
func (o *office) look() {
	select {
	case o.asked <- struct{}{}:
	default: // it is about to
	}
}

// take keeps a document's editor closed until free is called, and for keep after
// that. One at a time does this for a document.
func (o *office) take(ctx context.Context, document uuid.UUID) (free func(keep time.Duration), err error) {
	for {
		o.mu.Lock()
		for id, old := range o.closed {
			if old.done == nil && time.Now().After(old.until) {
				delete(o.closed, id)
			}
		}
		now := o.closed[document]
		if now == nil || now.done == nil {
			mine := &closing{done: make(chan struct{})}
			o.closed[document] = mine
			o.mu.Unlock()
			return func(keep time.Duration) {
				o.mu.Lock()
				defer o.mu.Unlock()
				if keep > 0 {
					o.closed[document] = &closing{until: time.Now().Add(keep)}
				} else {
					delete(o.closed, document)
				}
				close(mine.done)
			}, nil
		}
		o.mu.Unlock()
		select {
		case <-now.done:
		case <-ctx.Done():
			return nil, ctx.Err()
		}
	}
}

// isClosed reports whether a document's editor is kept closed.
func (o *office) isClosed(document uuid.UUID) bool {
	o.mu.Lock()
	defer o.mu.Unlock()
	now := o.closed[document]
	if now != nil && now.done == nil && time.Now().After(now.until) {
		delete(o.closed, document)
		now = nil
	}
	return now != nil
}

// waitOpen waits until the editor may be opened, for a while.
func (o *office) waitOpen(ctx context.Context, document uuid.UUID) bool {
	for until := time.Now().Add(officeWaits); o.isClosed(document); {
		if time.Now().After(until) || pause(ctx, officeLooks) != nil {
			return false
		}
	}
	return true
}

func pause(ctx context.Context, d time.Duration) error {
	t := time.NewTimer(d)
	defer t.Stop()
	select {
	case <-t.C:
		return nil
	case <-ctx.Done():
		return ctx.Err()
	}
}

// needOffice answers on a server without the editor.
func (h *Handler) needOffice(c *gin.Context) {
	if h.office.client == nil {
		refuse(c, http.StatusServiceUnavailable, "COLLAB_DISABLED", "this server has no Office editor")
	}
}

// officeFile looks at the beginning of a file and refuses what is not one of
// this format. An error page in the place of somebody's document would be
// opened, and saved, as if it were theirs.
func officeFile(format string, in *bufio.Reader) error {
	start, err := in.Peek(512)
	if err != nil && err != io.EOF {
		return err
	}
	archive := bytes.HasPrefix(start, []byte("PK\x03\x04")) // docx, xlsx and pptx are ZIP archives
	if len(start) == 0 || (format == "csv") == archive || (format == "csv" && bytes.IndexByte(start, 0) >= 0) {
		return errNotOffice
	}
	return nil
}

var errNotOffice = errors.New("the content is not a file of this format")

// ── To the editor and back ──────────────────────────────────────────────────

// convertDocument — POST /api/workspace/documents/:id/collab/convert?format=
// &revision=, the body is the file its owner's browser made of the text with
// that revision.
func (h *Handler) convertDocument(c *gin.Context) {
	id, ok := pathID(c, "id")
	if !ok {
		return
	}
	who, format := h.access.Actor(c), c.Query("format")
	kind, mode, err := h.DB.GetOwnDocumentMode(c, who.ID, id)
	if err == nil && mode != "e2ee" {
		err = db.ErrAlreadyCollaborative
	}
	if err != nil {
		h.fail(c, "converting a document", err)
		return
	}
	revision, err := strconv.ParseInt(c.Query("revision"), 10, 64)
	if err != nil || !slices.Contains(officeFormats[kind].formats, format) {
		invalid(c, "a format this kind of document can have, and the revision it was made from, are needed")
		return
	}
	size := c.Request.ContentLength
	switch {
	case size <= 0:
		invalid(c, "there is no content")
		return
	case !h.roomOnDisk(c, size):
		return
	}
	in := bufio.NewReader(c.Request.Body)
	if err := officeFile(format, in); err != nil {
		if !contentProblem(c, err) {
			invalid(c, "the content is not a file of this format")
		}
		return
	}
	_, err = h.store(c, in, size, func(b blob.Info) error {
		return h.DB.ConvertToCollaborative(c, who, id, db.Conversion{Content: b, Format: format, DocKey: onlyoffice.NewDocKey(), Revision: revision})
	})
	if err != nil {
		if !contentProblem(c, err) {
			h.fail(c, "converting a document", err)
		}
		return
	}
	h.did(c, id, kind, "converted")
	h.tellAudience(c, workspaceNews{Kind: "document.mode_changed", Document: id, Actor: who.ID})
	done(c)
}

// officeState — GET /api/workspace/documents/:id/collab: which session is on. A
// page whose editor has another key is in one that has ended.
func (h *Handler) officeState(c *gin.Context) {
	id, ok := pathID(c, "id")
	if !ok {
		return
	}
	s, err := h.DB.GetCollabSession(c, middleware.UserID(c), id)
	if err != nil {
		h.fail(c, "loading the state of a document", err)
		return
	}
	now, err := h.DB.GetCollabContent(c, id)
	if err != nil {
		h.fail(c, "loading the state of a document", err)
		return
	}
	// unsaved: some of the last edits are only in the editor, for whoever opens
	// it next.
	c.JSON(http.StatusOK, gin.H{"key": s.DocKey, "revision": s.Revision, "format": s.Format, "size_bytes": s.Content.Size, "unsaved": now.Session == db.OfficeUnsaved})
}

// officeContent — GET /api/workspace/documents/:id/collab/content: the file as
// it was stored last, for everybody who can open it. It also works on a server
// that has no editor any more.
func (h *Handler) officeContent(c *gin.Context) {
	id, ok := pathID(c, "id")
	if !ok {
		return
	}
	s, err := h.DB.GetCollabSession(c, middleware.UserID(c), id)
	if err != nil {
		h.fail(c, "loading a document", err)
		return
	}
	here := h.stillMine(c)
	c.Header("X-Document-Revision", strconv.FormatInt(s.Revision, 10))
	h.deliver(c, delivery{what: "document " + id.String(), name: officeTitle(s), mime: "application/octet-stream", content: s.Content, save: true, pace: h.pace(c),
		still: func(ctx context.Context) (bool, error) {
			if yes, err := here(ctx); !yes || err != nil {
				return false, err
			}
			_, err := h.DB.GetCollabSession(ctx, middleware.UserID(c), id)
			if errors.Is(err, db.ErrNotFound) || errors.Is(err, db.ErrNotCollaborative) {
				return false, nil
			}
			return err == nil, err
		}})
}

// closeDocument — POST /api/workspace/documents/:id/collab/close: the first step
// of taking a document back. Everybody has to leave the editor, what they wrote
// is stored, and for two minutes nobody can open it, so that the owner's
// browser can encrypt it. complete is false when the editor did not hand
// everything over. Then nothing has changed and the owner has to decide: asking
// again with lose_open_edits ends it in any case.
func (h *Handler) closeDocument(c *gin.Context) {
	id, ok := pathID(c, "id")
	if !ok {
		return
	}
	var req struct {
		Lose bool `json:"lose_open_edits"`
	}
	if !read(c, &req) {
		return
	}
	if _, mode, err := h.DB.GetOwnDocumentMode(c, middleware.UserID(c), id); err != nil {
		h.fail(c, "closing a document", err)
		return
	} else if mode == "e2ee" {
		h.fail(c, "closing a document", db.ErrNotCollaborative)
		return
	}
	complete, err := h.closeOffice(c, id, req.Lose, officeKept)
	if err != nil {
		h.fail(c, "closing a document", err)
		return
	}
	now, err := h.DB.GetCollabContent(c, id)
	if err != nil {
		h.fail(c, "closing a document", err)
		return
	}
	c.JSON(http.StatusOK, gin.H{"complete": complete, "revision": now.Revision, "format": now.Format})
}

// returnDocument — POST /api/workspace/documents/:id/collab/return: the last
// step. content is the text again, encrypted, made from the file with that
// revision. The readable file is deleted.
func (h *Handler) returnDocument(c *gin.Context) {
	id, ok := pathID(c, "id")
	if !ok {
		return
	}
	var req struct {
		Content  string `json:"content"`
		Revision int64  `json:"revision"`
		Lose     bool   `json:"lose_open_edits"`
	}
	if !read(c, &req) || !h.textFits(c, req.Content) {
		return
	}
	epoch, ok := envelope(req.Content, documentTextMost)
	if !ok {
		invalid(c, "a text, encrypted in the browser, is needed")
		return
	}
	who := h.access.Actor(c)
	if _, mode, err := h.DB.GetOwnDocumentMode(c, who.ID, id); err != nil {
		h.fail(c, "taking a document back", err)
		return
	} else if mode == "e2ee" {
		h.fail(c, "taking a document back", db.ErrNotCollaborative)
		return
	}
	// Two minutes can be over: somebody may have it open again.
	complete, err := h.closeOffice(c, id, req.Lose, officeKept)
	if err != nil {
		h.fail(c, "closing a document", err)
		return
	}
	if !complete && !req.Lose {
		refuse(c, http.StatusConflict, "OFFICE_NOT_SAVED", "the Office editor does not hand over what was written last")
		return
	}
	revision, err := h.DB.ReturnToE2EE(c, who, id, req.Revision, db.DocumentSave{Content: req.Content, Epoch: epoch})
	if errors.Is(err, db.ErrRevisionConflict) {
		now, err := h.DB.GetCollabContent(c, id)
		if err != nil {
			h.fail(c, "taking a document back", err)
			return
		}
		movedOn(c, now.Revision)
		return
	}
	if err != nil {
		h.fail(c, "taking a document back", err)
		return
	}
	h.did(c, id, "", "returned")
	h.tellAudience(c, workspaceNews{Kind: "document.mode_changed", Document: id, Revision: revision, Actor: who.ID})
	c.JSON(http.StatusOK, gin.H{"revision": revision})
}

// ── A page opens and closes the editor ──────────────────────────────────────

// openOffice — POST /api/workspace/documents/:id/collab/session: what a page
// starts the editor with. While a session is being closed this waits.
func (h *Handler) openOffice(c *gin.Context) {
	id, ok := pathID(c, "id")
	if !ok {
		return
	}
	var req struct {
		Language string `json:"language"`
	}
	if !read(c, &req) {
		return
	}
	if !officeLanguage.MatchString(req.Language) {
		req.Language = "en"
	}
	who := h.access.Actor(c)
	var s *db.CollabSession
	for {
		if _, err := h.DB.GetCollabSession(c, who.ID, id); err != nil { // before waiting for nothing
			h.fail(c, "opening the Office editor", err)
			return
		}
		if !h.office.waitOpen(c, id) {
			refuse(c, http.StatusConflict, "OFFICE_CLOSING", "the document is being closed, try again in a moment")
			return
		}
		var err error
		if s, err = h.DB.OpenOffice(c, who, id); err != nil {
			h.fail(c, "opening the Office editor", err)
			return
		}
		if !h.office.isClosed(id) {
			break // whoever closes it from now on finds this person
		}
	}
	base := strings.TrimRight(h.Config.OnlyOffice.CallbackBase, "/") + "/internal/onlyoffice/"
	fetch, err := ticket.Issue(h.DB.Ring, officeTicket, officeStart, officeReader{id, s.DocKey, who.ID, who.SessionID, who.IP})
	if err != nil {
		h.fail(c, "opening the Office editor", err)
		return
	}
	write, mode := s.CanWrite && !s.Full, "view"
	if write {
		mode = "edit"
	}
	config := onlyoffice.Config{
		DocumentType: officeFormats[s.Kind].editor,
		Document: onlyoffice.Document{
			FileType: s.Format, Key: s.DocKey, Title: officeTitle(s), URL: base + "download?ticket=" + fetch,
			Permissions: onlyoffice.Permissions{Edit: write, Review: write, Comment: write, Download: true, Print: true, Copy: true},
		},
		EditorConfig: onlyoffice.EditorConfig{
			Mode: mode, Lang: req.Language, CallbackURL: base + "callback",
			CoEditing: onlyoffice.CoEditing{Mode: "fast"}, Customization: onlyoffice.Customization{Forcesave: true, MacrosMode: "disable"},
			User: onlyoffice.User{ID: who.ID.String(), Name: middleware.Signed(c).FullName},
		},
	}
	token, err := onlyoffice.SignConfig(config, h.Config.OnlyOffice.JWTSecret, officeStart)
	if err != nil {
		h.fail(c, "opening the Office editor", err)
		return
	}
	c.JSON(http.StatusOK, gin.H{
		"config": config, "token": token, "api_path": strings.TrimRight(h.Config.OnlyOffice.PublicPath, "/") + "/web-apps/apps/api/documents/api.js",
		"can_write": s.CanWrite, "storage_full": s.Full, "is_owner": s.IsOwner, "revision": s.Revision, "format": s.Format, "document_id": id,
	})
}

var officeLanguage = regexp.MustCompile(`^[a-z]{2}(-[A-Z]{2})?$`)

// officeTitle is the name a file goes by outside of this app. The real title is
// encrypted, and what gets this one has no need for it.
func officeTitle(s *db.CollabSession) string {
	return fmt.Sprintf("%s%s-%s.%s", strings.ToUpper(s.Kind[:1]), s.Kind[1:], s.DocumentID.String()[:8], s.Format)
}

// leaveOffice — DELETE /api/workspace/documents/:id/collab/session: a page says
// that it closed the editor.
func (h *Handler) leaveOffice(c *gin.Context) {
	id, ok := pathID(c, "id")
	if !ok {
		return
	}
	who := h.access.Actor(c)
	if err := h.DB.LeaveOffice(c, id, who.ID, who.SessionID); err != nil {
		h.fail(c, "closing the Office editor", err)
		return
	}
	done(c)
}

// ── What the editor asks of this server ─────────────────────────────────────
//
// These two routes are reached over the private container network only
// (middleware.InternalOnly); our web server does not pass them on.

// officeReader is the person a document is fetched for.
type officeReader struct {
	Document uuid.UUID `json:"d"`
	DocKey   string    `json:"k"`
	User     uuid.UUID `json:"u"`
	Session  uuid.UUID `json:"s"`
	IP       string    `json:"i"`
}

// officeDownload — GET /internal/onlyoffice/download?ticket=. The person has to
// be let in and allowed to read the document now, not only when the ticket was
// written.
func (h *Handler) officeDownload(c *gin.Context) {
	var p officeReader
	if ticket.Open(h.DB.Ring, officeTicket, c.Query("ticket"), &p) != nil {
		h404(c)
		return
	}
	here, err := h.stillWelcome(c, []live.Conn{{User: p.User, Session: p.Session, IP: p.IP}})
	if err != nil {
		h.fail(c, "handing a document to the Office editor", err)
		return
	}
	s, err := h.DB.GetCollabSession(c, p.User, p.Document)
	if !here[0] || (err == nil && s.DocKey != p.DocKey) {
		h404(c)
		return
	}
	if err != nil {
		h.fail(c, "handing a document to the Office editor", err)
		return
	}
	content, err := h.Blobs.Open(c, s.Content)
	if err != nil {
		h.fail(c, "handing a document to the Office editor", err)
		return
	}
	defer content.Close()
	first := make([]byte, 1) // before anything is promised
	if _, err := io.ReadFull(content, first); err != nil {
		if errors.Is(err, blob.ErrDamaged) {
			h.damaged("document "+p.Document.String(), s.Content.ID)
		}
		h.fail(c, "handing a document to the Office editor", err)
		return
	}
	c.Header("Content-Type", "application/octet-stream")
	c.Header("Content-Length", strconv.FormatInt(s.Content.Size, 10))
	if _, err := io.Copy(c.Writer, io.MultiReader(bytes.NewReader(first), content)); err != nil {
		if errors.Is(err, blob.ErrDamaged) {
			h.damaged("document "+p.Document.String(), s.Content.ID)
		}
		panic(http.ErrAbortHandler) // half a document must not look like one
	}
}

// officeCallback — POST /internal/onlyoffice/callback: somebody came or went, or
// something is to be stored. Only what is signed counts. An answer other than 0
// tells the editor that it did not work: it warns the people in it, and keeps
// what it could not hand over.
func (h *Handler) officeCallback(c *gin.Context) {
	var req onlyoffice.Callback
	if !read(c, &req) {
		return
	}
	news, err := onlyoffice.VerifyCallback(req.Token, h.Config.OnlyOffice.JWTSecret)
	if err != nil {
		log.Printf("[office] refused a callback from %s: %v", c.Request.RemoteAddr, err)
		c.AbortWithStatusJSON(http.StatusForbidden, gin.H{"error": 1})
		return
	}
	ctx, cancel := context.WithTimeout(c, officeFetch)
	defer cancel()
	result := 0
	if err := h.officeNews(ctx, news); err != nil {
		log.Printf("[office] callback %d: %v", news.Status, err)
		result = 1
	}
	c.JSON(http.StatusOK, gin.H{"error": result})
}

func (h *Handler) officeNews(ctx context.Context, news *onlyoffice.Callback) error {
	doc, err := h.DB.GetCollabByDocKey(ctx, news.Key)
	if errors.Is(err, db.ErrNotFound) {
		err = db.ErrSessionOver // we ended it, or the document is gone
	}
	if err == nil {
		err = h.officeSaid(ctx, doc, news)
	}
	if !errors.Is(err, db.ErrSessionOver) {
		return err
	}
	if news.Status == onlyoffice.StatusEditing {
		// Somebody is in there all the same.
		if err := h.office.client.Drop(ctx, news.Key, news.Users); err != nil && !onlyoffice.NotOpen(err) {
			log.Printf("[office] could not ask somebody to leave the editor: %v", err)
		}
		return err
	}
	// Too late. That is no error for the editor: it would keep a copy.
	log.Printf("[office] left out what came from an editing session that was over (callback %d)", news.Status)
	return nil
}

func (h *Handler) officeSaid(ctx context.Context, doc *db.CollabContent, news *onlyoffice.Callback) error {
	var writers []uuid.UUID
	for _, s := range news.Users {
		if id, err := uuid.Parse(s); err == nil {
			writers = append(writers, id)
		}
	}
	err := error(nil)
	switch news.Status {
	case onlyoffice.StatusEditing:
		return h.DB.OfficeSession(ctx, news.Key, db.OfficeOpen, writers)
	case onlyoffice.StatusClosedNoChange:
		return h.DB.OfficeSession(ctx, news.Key, db.OfficeClosed, nil)
	case onlyoffice.StatusSaveReady, onlyoffice.StatusForceSaveReady:
		err = h.saveOffice(ctx, doc, news, writers)
	case onlyoffice.StatusSaveCorrupted, onlyoffice.StatusForceCorrupted:
		err = errors.New("the editor could not write the file")
	default:
		return errors.New("that status is unknown")
	}
	if err == nil || errors.Is(err, db.ErrSessionOver) {
		return err
	}
	ctx, cancel := context.WithTimeout(context.WithoutCancel(ctx), 10*time.Second)
	defer cancel()
	over := news.Status == onlyoffice.StatusSaveReady || news.Status == onlyoffice.StatusSaveCorrupted
	if err := h.DB.OfficeNotSaved(ctx, news.Key, over); err != nil {
		log.Printf("[office] could not note that a save failed: %v", err)
	}
	return fmt.Errorf("document %s was not saved: %w", doc.DocumentID, err)
}

// saveOffice stores what was written.
func (h *Handler) saveOffice(ctx context.Context, doc *db.CollabContent, news *onlyoffice.Callback, writers []uuid.UUID) error {
	content, size, err := h.office.client.Fetch(ctx, news.URL, officeFileMost)
	if err != nil {
		return err
	}
	defer content.Close()
	in := bufio.NewReader(content)
	if err := officeFile(doc.Format, in); err != nil {
		return err
	}
	if h.Room != nil && !h.Room(size) {
		return errors.New("there is no room on the disk")
	}
	save := db.CollabSave{Document: doc.DocumentID, DocKey: news.Key}
	if len(writers) > 0 {
		save.Editor = &writers[0] // whoever wrote last
	}
	if news.Status == onlyoffice.StatusSaveReady {
		save.NextKey = onlyoffice.NewDocKey()
	}
	var revision int64
	if _, err := h.store(ctx, in, size, func(b blob.Info) (err error) {
		save.Content = b
		revision, err = h.DB.SaveCollab(ctx, save)
		return err
	}); err != nil {
		return err
	}
	h.tellOffice(ctx, workspaceNews{Kind: "document.updated", Document: doc.DocumentID, Revision: revision})
	if save.NextKey != "" {
		h.tellOffice(ctx, workspaceNews{Kind: "document.collab_session_ended", Document: doc.DocumentID, Revision: revision})
	}
	return nil
}

func (h *Handler) tellOffice(ctx context.Context, news workspaceNews) {
	people, err := h.DB.DocumentAudience(ctx, news.Document)
	if err != nil {
		log.Printf("[office] could not tell anybody about %s: %v", news.Kind, err)
	}
	h.tellPeople(news, people...)
}

// ── Ending an editing session ───────────────────────────────────────────────

// closeOffice ends the editing session of a document. The editor is asked to
// hand over what was written and to send everybody away. complete says that we
// have everything, by its own last word. Asking is all we can do, and a page can
// ignore it: with force the session ends in any case, and what still comes from
// it is refused.
//
// Afterwards nobody can open the document for keep, if the session ended.
func (h *Handler) closeOffice(ctx context.Context, document uuid.UUID, force bool, keep time.Duration) (complete bool, err error) {
	free, err := h.office.take(ctx, document)
	if err != nil {
		return false, err
	}
	ended := false
	defer func() {
		if !ended {
			keep = 0
		}
		free(keep)
	}()
	complete, ended, err = h.closeTaken(ctx, document, force)
	return complete, err
}

// closeTaken does it, for whoever keeps the document closed.
func (h *Handler) closeTaken(ctx context.Context, document uuid.UUID, force bool) (complete, ended bool, err error) {
	now, err := h.DB.GetCollabContent(ctx, document)
	if err != nil {
		return false, false, err
	}
	people, err := h.DB.OfficePeople(ctx, document)
	if err != nil {
		return false, false, err
	}
	if len(people) == 0 && now.Session == db.OfficeClosed {
		return true, true, nil // nobody opened it since the last one ended
	}
	if complete, err = h.handOver(ctx, now, people); err != nil || (!complete && !force) {
		return false, false, err
	}
	err = h.endOffice(ctx, now)
	return complete, err == nil, err
}

// handOver asks for everything that was written and waits for it. The last
// writer leaving is the end of a session: then the editor saves (and the
// document gets the key of the next session), or says that nothing was changed.
func (h *Handler) handOver(ctx context.Context, at *db.CollabContent, people []uuid.UUID) (complete bool, err error) {
	until := time.Now().Add(officeSaves)
	for n := 0; ; n++ {
		known := true
		if n%3 == 0 { // again and again: somebody may have got in only now
			if known, err = h.askOffice(ctx, at.DocKey, people); err != nil {
				log.Printf("[office] could not have document %s handed over: %v", at.DocumentID, err)
			}
		}
		now, err := h.DB.GetCollabContent(ctx, at.DocumentID)
		switch {
		case errors.Is(err, db.ErrNotFound):
			return true, nil // deleted meanwhile
		case err != nil:
			return false, err
		case now.DocKey != at.DocKey, now.Session == db.OfficeClosed:
			return true, nil
		case !known, now.Session == db.OfficeUnsaved && !now.Awaited, time.Now().After(until):
			return false, nil
		}
		if err := pause(ctx, officeLooks); err != nil {
			return false, err
		}
	}
}

// askOffice has the editor save, asks these people to leave, and has it tell us
// how things are, which comes as a callback before this returns. known is false
// when it knows nothing of the session, or cannot be asked.
func (h *Handler) askOffice(ctx context.Context, docKey string, people []uuid.UUID) (known bool, err error) {
	editor := h.office.client
	if editor == nil {
		return false, errors.New("this server has no Office editor any more")
	}
	if err := editor.ForceSave(ctx, docKey); err != nil && !onlyoffice.NothingToSave(err) {
		return false, err
	}
	if err := editor.Drop(ctx, docKey, names(people)); err != nil && !onlyoffice.NotOpen(err) {
		return false, err
	}
	err = editor.Report(ctx, docKey)
	if onlyoffice.NotOpen(err) {
		return false, nil
	}
	return err == nil, err
}

func names(people []uuid.UUID) []string {
	out := make([]string, len(people))
	for i, id := range people {
		out[i] = id.String()
	}
	return out
}

// endOffice gives a document the key of its next session, if the one we know is
// still on.
func (h *Handler) endOffice(ctx context.Context, now *db.CollabContent) error {
	ended, err := h.DB.EndCollabSession(ctx, now.DocumentID, now.DocKey, onlyoffice.NewDocKey())
	if err == nil && ended {
		h.tellOffice(ctx, workspaceNews{Kind: "document.collab_session_ended", Document: now.DocumentID, Revision: now.Revision})
	}
	return err
}

// officePages notes who has a document open, before it is deleted. The function
// it returns asks their editors to leave.
func (h *Handler) officePages(ctx context.Context, document uuid.UUID) (leave func()) {
	nothing := func() {}
	if h.office.client == nil {
		return nothing
	}
	now, err := h.DB.GetCollabContent(ctx, document)
	if err != nil {
		return nothing // most documents are not in Office mode
	}
	people, err := h.DB.OfficePeople(ctx, document)
	if err != nil || len(people) == 0 {
		return nothing
	}
	return func() { h.askToLeave(ctx, now.DocKey, people...) }
}

func (h *Handler) askToLeave(ctx context.Context, docKey string, people ...uuid.UUID) {
	if err := h.office.client.Drop(ctx, docKey, names(people)); err != nil && !onlyoffice.NotOpen(err) {
		log.Printf("[office] could not ask somebody to leave the editor: %v", err)
	}
}

// ── The guard ───────────────────────────────────────────────────────────────

// officeSeat is where somebody has the editor open.
type officeSeat struct {
	Document, User, Session uuid.UUID
	CanWrite                bool
}

// officeGuard watches over who has the editor open.
type officeGuard struct {
	*Handler
	left map[officeSeat]time.Time // who was asked to leave, and when
	ends sync.WaitGroup           // sessions it is ending
}

// guardOffice does that until ctx ends. It looks when somebody's access changed,
// and once a minute for what changes by itself: somebody who does nothing is
// signed out.
func (h *Handler) guardOffice(ctx context.Context) {
	if h.office.client == nil {
		return
	}
	g := &officeGuard{Handler: h, left: map[officeSeat]time.Time{}}
	defer g.ends.Wait()
	for {
		again, err := g.look(ctx)
		if err != nil && ctx.Err() == nil {
			log.Printf("[office] could not check who has the editor open: %v", err)
		}
		wait := officeCheck
		if again {
			wait = officeLeaves / 4
		}
		t := time.NewTimer(wait)
		select {
		case <-ctx.Done():
			t.Stop()
			return
		case <-t.C:
		case <-h.office.asked:
			t.Stop()
		}
	}
}

// look checks everybody once. again is true while it waits for something.
//
// Whoever should not be there is asked to leave, so the others notice nothing.
// Of writers the editor tells us when they left; when it does not, the session
// ends for everybody, and goes on without them. Readers it never mentions. For
// one who lost their access, or whose session was ended, that is a reason to end
// it at once. For one who was only signed out for doing nothing it is not:
// writers would be interrupted every time a reader forgets a page.
func (g *officeGuard) look(ctx context.Context) (again bool, err error) {
	all, err := g.DB.ListOfficeEditors(ctx)
	if err != nil {
		return false, err
	}
	ids := make([]uuid.UUID, len(all))
	for i, e := range all {
		ids[i] = e.Session
	}
	signed, err := g.DB.SignedSessions(ctx, ids)
	if err != nil {
		return false, err
	}
	now, asked, end := time.Now(), map[officeSeat]time.Time{}, map[uuid.UUID]bool{}
	for _, e := range all {
		here, idle := false, false
		if s := signed[e.Session]; s != nil && s.UserID == e.User {
			no := middleware.Refuse(s, e.IP, now, middleware.Ready)
			here, idle = no == nil, no != nil && no.Code == "SESSION_TIMEOUT"
		}
		if e.May && (here || e.Left) {
			continue
		}
		if g.office.isClosed(e.Document) {
			again = true // it is being closed already
			continue
		}
		seat := officeSeat{e.Document, e.User, e.Session, e.CanWrite}
		since, before := g.left[seat]
		switch {
		case !e.CanWrite && e.May && idle:
			g.askToLeave(ctx, e.DocKey, e.User)
			if err := g.DB.LeaveOffice(ctx, e.Document, e.User, e.Session); err != nil {
				return true, err
			}
		case !e.CanWrite, before && now.Sub(since) > officeLeaves:
			end[e.Document] = true
		case before:
			asked[seat], again = since, true
		default:
			g.askToLeave(ctx, e.DocKey, e.User)
			if e.May { // their other pages were sent away with it
				g.tellPeople(workspaceNews{Kind: "document.collab_session_ended", Document: e.Document}, e.User)
			}
			asked[seat], again = now, true
		}
	}
	g.left = asked
	for document := range end {
		free, err := g.office.take(ctx, document)
		if err != nil {
			return true, err
		}
		again = true
		g.ends.Go(func() {
			defer free(0)
			if _, _, err := g.closeTaken(ctx, document, true); err != nil && !errors.Is(err, db.ErrNotFound) && ctx.Err() == nil {
				log.Printf("[office] could not end the editing session of document %s: %v", document, err)
			}
		})
	}
	return again, nil
}
