package db_test

import (
	"slices"
	"strings"
	"sync"
	"testing"
	"time"

	"github.com/google/uuid"

	"avikeep/internal/db"
	"avikeep/internal/dbtest"
)

func TestDocumentsAreTheirOwners(t *testing.T) {
	w := newWorld(t)
	mia, tom, eve := w.member("mia"), w.member("tom"), w.member("eve")
	for _, who := range []db.Actor{mia, tom, eve} {
		w.identity(who)
	}
	doc := w.document(mia, "document")
	_, err := w.d.CreateDocument(w.ctx, tom.ID, db.NewDocument{ID: doc, Kind: "document"}, 100)
	w.fails(db.ErrIDTaken, err)
	_, err = w.d.CreateDocument(w.ctx, mia.ID, db.NewDocument{ID: uuid.New(), Kind: "document"}, 1)
	w.fails(db.ErrTooMany, err)
	may := func(who db.Actor, read, write bool) {
		t.Helper()
		_, err := w.d.GetDocumentContent(w.ctx, who.ID, doc)
		if (err == nil) != read {
			t.Errorf("%s reads: %v", who.Email, err)
		}
		_, err = w.d.SaveDocument(w.ctx, who.ID, doc, db.DocumentSave{Content: "2.changed", KeepEvery: time.Hour})
		if (err == nil) != write {
			t.Errorf("%s writes: %v", who.Email, err)
		}
		if err := w.d.RenameDocument(w.ctx, who.ID, doc, "2.name", 0); (err == nil) != write {
			t.Errorf("%s renames: %v", who.Email, err)
		}
	}
	may(mia, true, true)
	may(tom, false, false)
	may(w.owner, false, false) // an administrator is like everybody else here
	w.ok(w.d.ShareDocument(w.ctx, mia.ID, doc, 0, 1, sharedKey(tom, db.DocumentViewer)))
	w.fails(db.ErrGrantExists, w.d.ShareDocument(w.ctx, mia.ID, doc, 0, 1, sharedKey(tom, db.DocumentEditor)))
	w.fails(db.ErrStaleKey, w.d.ShareDocument(w.ctx, mia.ID, doc, 1, 1, sharedKey(eve, db.DocumentEditor)))
	w.fails(db.ErrNotFound, w.d.ShareDocument(w.ctx, tom.ID, doc, 0, 1, sharedKey(eve, db.DocumentEditor)))
	w.fails(db.ErrNotFound, w.d.ShareDocument(w.ctx, mia.ID, doc, 0, 1, sharedKey(db.Actor{ID: uuid.New()}, db.DocumentEditor)))
	may(tom, false, false) // not accepted yet
	w.ok(w.d.AcceptDocumentShare(w.ctx, tom.ID, doc))
	w.ok(w.d.AcceptDocumentShare(w.ctx, tom.ID, doc))
	may(tom, true, false)
	w.fails(db.ErrStaleKey, w.d.ChangeDocumentShare(w.ctx, mia.ID, doc, 1, 1, sharedKey(tom, db.DocumentEditor)))
	w.ok(w.d.ChangeDocumentShare(w.ctx, mia.ID, doc, 0, 1, sharedKey(tom, db.DocumentEditor)))
	may(tom, true, true)
	// An editor changes the text and nothing else.
	for what, err := range map[string]error{
		"delete": second(w.d.DeleteDocument(w.ctx, tom.ID, doc)),
		"file":   w.d.FileDocument(w.ctx, tom.ID, doc, db.DocumentFiling{Starred: ptr(true)}),
		"share":  w.d.ChangeDocumentShare(w.ctx, tom.ID, doc, 0, 1, sharedKey(tom, db.DocumentEditor)),
		"versions": func() error {
			_, err := w.d.ListDocumentVersions(w.ctx, tom.ID, doc)
			return err
		}(),
		"history": func() error {
			_, err := w.d.ListAccessEvents(w.ctx, tom.ID, doc, 5)
			return err
		}(),
		"shares": func() error {
			_, err := w.d.ListDocumentShares(w.ctx, tom.ID, doc)
			return err
		}(),
		"end somebody's access": w.d.EndDocumentShare(w.ctx, eve.ID, doc, tom.ID),
	} {
		if err != db.ErrNotFound {
			t.Errorf("%s: %v", what, err)
		}
	}
	if list, err := w.d.ListDocumentsSharedWith(w.ctx, tom.ID); err != nil || len(list) != 1 || list[0].OwnerEmail != mia.Email || list[0].Grant.Role != db.DocumentEditor || list[0].SenderSig != "sig-"+mia.Email {
		t.Errorf("got %+v, %v", list, err)
	}
	if who, err := w.d.DocumentAudience(w.ctx, doc); err != nil || len(who) != 2 {
		t.Errorf("audience %v, %v", who, err)
	}
	if list, err := w.d.ListDocuments(w.ctx, mia.ID); err != nil || len(list) != 1 || list[0].ShareCount != 1 {
		t.Errorf("got %+v, %v", list, err)
	}
	w.ok(w.d.EndDocumentShare(w.ctx, tom.ID, doc, tom.ID)) // leaving
	may(tom, false, false)
	events, err := w.d.ListAccessEvents(w.ctx, mia.ID, doc, 10)
	w.ok(err)
	got := ""
	for _, e := range events {
		got += e.Event + " "
	}
	if got != "revoked role_changed accepted shared " {
		t.Errorf("history: %s", got)
	}
	// Folders are the owner's own too.
	folder := uuid.New()
	_, err = w.d.CreateDocumentFolder(w.ctx, eve.ID, folder, "2.f", "blue", 1)
	w.ok(err)
	_, err = w.d.CreateDocumentFolder(w.ctx, mia.ID, folder, "2.f", "blue", 1)
	w.fails(db.ErrIDTaken, err)
	_, err = w.d.CreateDocumentFolder(w.ctx, eve.ID, uuid.New(), "2.f", "blue", 1)
	w.fails(db.ErrTooMany, err)
	w.fails(db.ErrBadPlace, w.d.FileDocument(w.ctx, mia.ID, doc, db.DocumentFiling{Folder: ptr(&folder)}))
	w.fails(db.ErrNotFound, w.d.DeleteDocumentFolder(w.ctx, mia.ID, folder))
	w.fails(db.ErrNotFound, w.d.ChangeDocumentFolder(w.ctx, mia.ID, folder, "x", "red"))
	w.consistent()
}

func TestSavingDocuments(t *testing.T) {
	w := newWorld(t)
	mia := w.member("mia")
	doc := w.document(mia, "document")
	save := func(content string, expected int64, keep time.Duration) (int64, error) {
		return w.d.SaveDocument(w.ctx, mia.ID, doc, db.DocumentSave{Content: content, Expected: expected, KeepEvery: keep})
	}
	rev, err := save("two", 1, time.Hour)
	w.ok(err)
	if rev != 2 {
		t.Errorf("revision %d", rev)
	}
	if rev, err = save("three", 1, time.Hour); err != db.ErrRevisionConflict || rev != 2 {
		t.Errorf("a stale save: %d, %v", rev, err)
	}
	_, err = save("three", 2, time.Hour)
	w.ok(err)
	if v, err := w.d.ListDocumentVersions(w.ctx, mia.ID, doc); err != nil || len(v) != 1 || v[0].Revision != 1 {
		t.Errorf("one version an hour: %+v, %v", v, err)
	}
	for range 20 {
		_, err := save("more", 0, 0)
		w.ok(err)
	}
	v, err := w.d.ListDocumentVersions(w.ctx, mia.ID, doc)
	w.ok(err)
	if len(v) != 15 {
		t.Errorf("%d versions kept", len(v))
	}
	if content, err := w.d.GetDocumentVersion(w.ctx, mia.ID, doc, v[0].ID); err != nil || content != "more" {
		t.Errorf("got %q, %v", content, err)
	}
	// Two tabs save the same revision at once: one is told.
	_, err = save("base", 0, time.Hour)
	w.ok(err)
	c, err := w.d.GetDocumentContent(w.ctx, mia.ID, doc)
	w.ok(err)
	var wg sync.WaitGroup
	errs := [4]error{}
	for i := range errs {
		wg.Go(func() { _, errs[i] = save(text(i), c.Revision, time.Hour) })
	}
	wg.Wait()
	good := 0
	for _, err := range errs {
		if err == nil {
			good++
		}
	}
	if good != 1 {
		t.Errorf("%d saves of one revision went through", good)
	}
	w.consistent()
}

// What a person writes in the Workspace takes their storage: the body, the
// versions that are kept and the file of the Office mode.
func TestDocumentsTakeStorage(t *testing.T) {
	w := newWorld(t)
	mia, tom := w.member("mia"), w.member("tom")
	w.identity(mia)
	w.identity(tom)
	before := w.used(mia)
	doc := w.document(mia, "document") // 9 bytes
	is := func(what string, want int64) {
		t.Helper()
		if got := w.used(mia) - before; got != want {
			t.Errorf("%s: %d bytes used, want %d", what, got, want)
		}
		if in, err := w.d.GetInsights(w.ctx, mia, w.personal(mia)); err != nil || in.DocumentSize != want {
			t.Errorf("%s: the insights say %+v, %v", what, in, err)
		}
		w.consistent()
	}
	is("a new document", 9)
	save := func(who db.Actor, content string, keep time.Duration) error {
		_, err := w.d.SaveDocument(w.ctx, who.ID, doc, db.DocumentSave{Content: content, KeepEvery: keep})
		return err
	}
	w.ok(save(mia, "0123456789", 0)) // the first one is kept
	is("saved", 19)
	w.ok(w.d.ShareDocument(w.ctx, mia.ID, doc, 0, 1, sharedKey(tom, db.DocumentEditor)))
	w.ok(w.d.AcceptDocumentShare(w.ctx, tom.ID, doc))
	toms := w.used(tom)
	w.ok(save(tom, "0123456789012345", 0))
	is("saved by somebody else", 35)
	if w.used(tom) != toms {
		t.Error("an editor pays for the owner's document")
	}

	// No room for more, and nothing half done.
	w.exec(`UPDATE spaces SET quota_bytes = used_bytes + 5 WHERE owner_id = $1`, mia.ID)
	w.fails(db.ErrQuota, save(tom, "0123456789012345", 0))
	_, err := w.d.CreateDocument(w.ctx, mia.ID, db.NewDocument{ID: uuid.New(), Kind: "document", TitleEnc: "t", Content: "123456", WrappedKey: "k", Alg: 1}, 100)
	w.fails(db.ErrQuota, err)
	c, err := w.d.GetDocumentContent(w.ctx, mia.ID, doc)
	w.ok(err)
	big := w.content("more than five bytes")
	w.fails(db.ErrQuota, w.d.ConvertToCollaborative(w.ctx, mia, doc, db.Conversion{Content: big, Format: "docx", DocKey: "k", Revision: c.Revision}))
	w.ok(w.d.DropBlob(w.ctx, big.ID))
	is("refused", 35)
	// The same document under another key needs no more, so that works.
	_, err = w.d.RotateDocumentKey(w.ctx, mia.ID, doc, db.DocumentRotation{Epoch: 1, Revision: c.Revision, Alg: 1, WrappedKey: "2.k", TitleEnc: "2.t", Content: "0123456789012345"})
	w.ok(err)
	is("another key", 35)
	// What makes it smaller works in a full storage.
	w.exec(`UPDATE spaces SET quota_bytes = 1 WHERE owner_id = $1`, mia.ID)
	_, err = w.d.SaveDocument(w.ctx, mia.ID, doc, db.DocumentSave{Content: "0", Epoch: 1, KeepEvery: time.Hour})
	w.ok(err)
	is("made smaller", 20)
	w.exec(`UPDATE spaces SET quota_bytes = NULL WHERE owner_id = $1`, mia.ID)

	w.office(mia, doc, "0123456", "docx", "key")
	is("in Office mode", 27)
	_, err = w.d.SaveCollab(w.ctx, db.CollabSave{Document: doc, DocKey: "key", Content: w.content("012")})
	w.ok(err)
	is("saved there", 23)
	_, err = w.d.DeleteDocument(w.ctx, mia.ID, doc)
	w.ok(err)
	is("deleted", 0)
}

func TestRotatingADocumentKey(t *testing.T) {
	w := newWorld(t)
	mia, tom, ann := w.member("mia"), w.member("tom"), w.member("ann")
	for _, who := range []db.Actor{mia, tom, ann} {
		w.identity(who)
	}
	doc := w.document(mia, "document")
	for _, who := range []db.Actor{tom, ann} {
		w.ok(w.d.ShareDocument(w.ctx, mia.ID, doc, 0, 1, sharedKey(who, db.DocumentEditor)))
		w.ok(w.d.AcceptDocumentShare(w.ctx, who.ID, doc))
	}
	inv := db.Invitation{ID: uuid.New(), DocumentID: doc, Role: 1, Alg: 1, Email: "New@example.com", ExpiresAt: time.Now().Add(time.Hour)}
	w.ok(w.d.InviteToDocument(w.ctx, mia.ID, inv, 5))
	rotate := func(r db.DocumentRotation) (int64, error) {
		r.Alg, r.WrappedKey, r.TitleEnc, r.Content = 1, "2.key2", "2.title2", "2.content2"
		return w.d.RotateDocumentKey(w.ctx, mia.ID, doc, r)
	}
	_, err := rotate(db.DocumentRotation{Epoch: 2, Revision: 1})
	w.fails(db.ErrStaleKey, err)
	_, err = rotate(db.DocumentRotation{Epoch: 1, Revision: 1, Shares: []db.SharedKey{sharedKey(w.owner, 1)}})
	w.fails(db.ErrNewRecipient, err)
	_, err = rotate(db.DocumentRotation{Epoch: 1, Revision: 1, Shares: []db.SharedKey{sharedKey(tom, db.DocumentViewer)}})
	w.fails(db.ErrNewRecipient, err)
	// Somebody saved while the owner's browser encrypted the text again.
	saved, err := w.d.SaveDocument(w.ctx, ann.ID, doc, db.DocumentSave{Content: "2.ann's", Expected: 1})
	w.ok(err)
	now, err := rotate(db.DocumentRotation{Epoch: 1, Revision: 1})
	w.fails(db.ErrRevisionConflict, err)
	if now != saved {
		t.Errorf("got %d, want %d", now, saved)
	}
	rev, err := rotate(db.DocumentRotation{Epoch: 1, Revision: saved, Shares: []db.SharedKey{sharedKey(tom, db.DocumentEditor)}})
	w.ok(err)
	if _, err := w.d.GetDocumentContent(w.ctx, ann.ID, doc); err != db.ErrNotFound {
		t.Errorf("ann was left out and still reads: %v", err)
	}
	if c, err := w.d.GetDocumentContent(w.ctx, tom.ID, doc); err != nil || c.Content != "2.content2" || c.Revision != rev {
		t.Errorf("tom, who had accepted: %+v, %v", c, err)
	}
	// An editor that was open with the old key cannot save over it, not even
	// one that saves regardless, nor give it a title nobody else can read.
	_, err = w.d.SaveDocument(w.ctx, tom.ID, doc, db.DocumentSave{Content: "2.new key", Epoch: 1, Expected: rev - 1})
	w.fails(db.ErrRevisionConflict, err)
	_, err = w.d.SaveDocument(w.ctx, tom.ID, doc, db.DocumentSave{Content: "2.old key"})
	w.fails(db.ErrStaleKey, err)
	w.fails(db.ErrStaleKey, w.d.RenameDocument(w.ctx, tom.ID, doc, "2.old key", 0))
	w.ok(w.d.RenameDocument(w.ctx, tom.ID, doc, "2.new key", 1))
	if p, err := w.d.GetInvitationPreview(w.ctx, inv.ID); err != nil || p.Status != "revoked" {
		t.Errorf("an invitation with the old key: %+v, %v", p, err)
	}
	if keys, err := w.d.ListDocumentKeys(w.ctx, mia.ID); err != nil || len(keys) != 2 || keys[1].Epoch != 1 {
		t.Errorf("got %+v, %v", keys, err)
	}
	if keys, err := w.d.ListDocumentKeys(w.ctx, tom.ID); err != nil || len(keys) != 0 {
		t.Errorf("tom gets the owner's keys: %+v, %v", keys, err)
	}
}

func TestInvitations(t *testing.T) {
	w := newWorld(t)
	mia, tom, eve := w.member("mia"), w.member("tom"), w.member("eve")
	for _, who := range []db.Actor{mia, tom, eve} {
		w.identity(who)
	}
	doc := w.document(mia, "document")
	invite := func(email string, valid time.Duration) (uuid.UUID, error) {
		id := uuid.New()
		return id, w.d.InviteToDocument(w.ctx, mia.ID, db.Invitation{ID: id, DocumentID: doc, Role: 2, Alg: 1, Email: email, RecipientPub: "r", EphemeralPub: "e",
			WrappedKey: "k", Signature: "s", ExpiresAt: time.Now().Add(valid)}, 3)
	}
	first, err := invite("TOM@example.com", time.Hour)
	w.ok(err)
	second, err := invite("tom@example.com", time.Hour)
	w.ok(err)
	late, err := invite("tom@example.com", -time.Second)
	w.ok(err)
	third, err := invite("eve@example.com", time.Hour)
	w.ok(err)
	_, err = invite("ann@example.com", time.Hour)
	w.fails(db.ErrTooManyInvitations, err)

	_, err = w.d.GetInvitation(w.ctx, first, eve.ID)
	w.fails(db.ErrInvitationOther, err)
	_, err = w.d.GetInvitation(w.ctx, late, tom.ID)
	w.fails(db.ErrInvitationUsed, err)
	m, err := w.d.GetInvitation(w.ctx, first, tom.ID)
	w.ok(err)
	if m.InviterEmail != mia.Email || m.InviterPublicSig != "sig-"+mia.Email || m.WrappedKey != "k" {
		t.Errorf("got %+v", m)
	}
	// Both of tom's at once: he gets access once.
	var wg sync.WaitGroup
	errs := [2]error{}
	for i, id := range []uuid.UUID{first, second} {
		wg.Go(func() { _, errs[i] = w.d.ClaimInvitation(w.ctx, tom.ID, id, sharedKey(tom, 2)) })
	}
	wg.Wait()
	if (errs[0] == nil) == (errs[1] == nil) {
		t.Errorf("got %v", errs)
	}
	for _, err := range errs {
		if err != nil {
			w.fails(db.ErrHasAccess, err)
		}
	}
	_, err = w.d.SaveDocument(w.ctx, tom.ID, doc, db.DocumentSave{Content: "2.x"})
	w.ok(err)
	// He sealed and signed the key himself, so the keys to check that with have
	// to be his own; whose document it is stays visible.
	list, err := w.d.ListDocumentsSharedWith(w.ctx, tom.ID)
	w.ok(err)
	if len(list) != 1 || list[0].Grant.SenderID != tom.ID || list[0].SenderSig != "sig-"+tom.Email || list[0].OwnerID != mia.ID || list[0].OwnerEmail != mia.Email {
		t.Errorf("got %+v", list)
	}
	w.fails(db.ErrNotFound, w.d.WithdrawInvitation(w.ctx, tom.ID, doc, third))
	w.ok(w.d.WithdrawInvitation(w.ctx, mia.ID, doc, third))
	_, err = w.d.ClaimInvitation(w.ctx, eve.ID, third, sharedKey(eve, 2))
	w.fails(db.ErrInvitationUsed, err)
	if list, err := w.d.ListInvitations(w.ctx, mia.ID, doc); err != nil || len(list) != 4 {
		t.Errorf("%d, %v", len(list), err)
	}
	// While mia's account is closed, nobody can use what she sent.
	fourth, err := invite("eve@example.com", time.Hour)
	w.ok(err)
	status := func(want string) {
		t.Helper()
		if p, err := w.d.GetInvitationPreview(w.ctx, fourth); err != nil || p.Status != want {
			t.Errorf("got %+v, %v", p, err)
		}
	}
	status("usable")
	w.ok(w.d.SuspendPerson(w.ctx, w.owner, mia.ID, ""))
	status("revoked")
	_, err = w.d.ClaimInvitation(w.ctx, eve.ID, fourth, sharedKey(eve, 2))
	w.fails(db.ErrInvitationUsed, err)
	w.ok(w.d.ReactivatePerson(w.ctx, w.owner, mia.ID))
	status("usable")
	// Whom an address belongs to is only told for people with keys.
	if p, err := w.d.FindIdentity(w.ctx, "TOM@example.com", uuid.Nil); err != nil || p.UserID != tom.ID {
		t.Errorf("got %+v, %v", p, err)
	}
	_, err = w.d.FindIdentity(w.ctx, w.owner.Email, uuid.Nil)
	w.fails(db.ErrNotFound, err)
	w.ok(w.d.SuspendPerson(w.ctx, w.owner, tom.ID, ""))
	_, err = w.d.FindIdentity(w.ctx, tom.Email, uuid.Nil)
	w.fails(db.ErrNotFound, err)
}

func TestOfficeMode(t *testing.T) {
	w := newWorld(t)
	mia, tom, eve := w.member("mia"), w.member("tom"), w.member("eve")
	w.identity(mia)
	w.identity(tom)
	doc := w.document(mia, "document")
	w.ok(w.d.ShareDocument(w.ctx, mia.ID, doc, 0, 1, sharedKey(tom, db.DocumentViewer)))
	w.ok(w.d.AcceptDocumentShare(w.ctx, tom.ID, doc))
	_, err := w.d.GetCollabSession(w.ctx, mia.ID, doc)
	w.fails(db.ErrNotCollaborative, err)
	refused := func(want error, who db.Actor, revision int64) {
		t.Helper()
		b := w.content("stray")
		w.fails(want, w.d.ConvertToCollaborative(w.ctx, who, doc, db.Conversion{Content: b, Format: "docx", DocKey: "k", Revision: revision}))
		w.ok(w.d.DropBlob(w.ctx, b.ID))
	}
	refused(db.ErrNotFound, tom, 1)
	refused(db.ErrRevisionConflict, mia, 7) // made from a document that is not the newest
	w.office(mia, doc, "one", "docx", "key-1")
	refused(db.ErrAlreadyCollaborative, mia, 1)
	if e := w.logged("document.converted", 1); e.TargetID != doc.String() || e.ActorEmail != mia.Email {
		t.Errorf("got %+v", e)
	}
	// A page that still shows the private editor cannot save into nowhere.
	_, err = w.d.SaveDocument(w.ctx, mia.ID, doc, db.DocumentSave{Content: "2.late"})
	w.fails(db.ErrAlreadyCollaborative, err)

	s, err := w.d.GetCollabSession(w.ctx, tom.ID, doc)
	w.ok(err)
	if s.CanWrite || s.IsOwner || s.DocKey != "key-1" || s.Full || w.read(s.Content) != "one" {
		t.Errorf("got %+v", s)
	}
	_, err = w.d.GetCollabSession(w.ctx, eve.ID, doc)
	w.fails(db.ErrNotFound, err)
	w.exec(`UPDATE spaces SET quota_bytes = 1 WHERE owner_id = $1`, mia.ID)
	if s, err := w.d.GetCollabSession(w.ctx, tom.ID, doc); err != nil || !s.Full {
		t.Errorf("a full storage: %+v, %v", s, err)
	}

	// Saving puts new content in place of the old one, which goes. It works
	// when the storage is full: somebody's work is in it.
	save := func(key, next, content string) (int64, error) {
		b := w.content(content)
		rev, err := w.d.SaveCollab(w.ctx, db.CollabSave{Document: doc, DocKey: key, Content: b, Editor: &mia.ID, NextKey: next})
		if err != nil {
			w.ok(w.d.DropBlob(w.ctx, b.ID))
		}
		return rev, err
	}
	content := func() string {
		t.Helper()
		s, err := w.d.GetCollabSession(w.ctx, mia.ID, doc)
		w.ok(err)
		return w.read(s.Content)
	}
	rev, err := save("key-1", "", "two!")
	w.ok(err)
	if rev != 1 || content() != "two!" || value[int](w, `SELECT count(*) FROM blobs`) != 1 {
		t.Errorf("revision %d, %q", rev, content())
	}
	if c, err := w.d.GetCollabByDocKey(w.ctx, "key-1"); err != nil || c.DocumentID != doc || c.Revision != 1 {
		t.Errorf("got %+v, %v", c, err)
	}

	// The last save of a session makes the key of the next one count.
	open := func() error { _, err := w.d.OpenOffice(w.ctx, mia, doc); return err }
	w.ok(open())
	_, err = save("key-1", "key-2", "three")
	w.ok(err)
	if n := value[int](w, `SELECT count(*) FROM workspace_office_editors`); n != 0 {
		t.Errorf("%d editors after the session", n)
	}
	_, err = save("key-1", "", "from the old session")
	w.fails(db.ErrSessionOver, err)
	_, err = w.d.GetCollabByDocKey(w.ctx, "key-1")
	w.fails(db.ErrNotFound, err)

	// A session can be ended from here.
	w.ok(open())
	if ended, err := w.d.EndCollabSession(w.ctx, doc, "key-1", "key-3"); err != nil || ended {
		t.Errorf("a session that is over: %v, %v", ended, err)
	}
	if ended, err := w.d.EndCollabSession(w.ctx, doc, "key-2", "key-3"); err != nil || !ended {
		t.Errorf("got %v, %v", ended, err)
	}
	_, err = save("key-2", "", "too late")
	w.fails(db.ErrSessionOver, err)
	if content() != "three" {
		t.Errorf("got %q", content())
	}

	// Back: only the owner, with the newest file and the newest key.
	w.exec(`UPDATE spaces SET quota_bytes = NULL WHERE owner_id = $1`, mia.ID)
	back := func(who db.Actor, revision int64, epoch int16) error {
		_, err := w.d.ReturnToE2EE(w.ctx, who, doc, revision, db.DocumentSave{Content: "2.back", Epoch: epoch})
		return err
	}
	w.fails(db.ErrNotFound, back(tom, 2, 0))
	w.fails(db.ErrRevisionConflict, back(mia, 1, 0))
	w.fails(db.ErrStaleKey, back(mia, 2, 1))
	w.ok(back(mia, 2, 0))
	w.fails(db.ErrNotCollaborative, back(mia, 2, 0))
	if c, err := w.d.GetDocumentContent(w.ctx, tom.ID, doc); err != nil || c.Content != "2.back" || c.Revision != 2 {
		t.Errorf("got %+v, %v", c, err)
	}
	if v, err := w.d.ListDocumentVersions(w.ctx, mia.ID, doc); err != nil || len(v) != 1 {
		t.Errorf("the private text from before is a version: %+v, %v", v, err)
	}
	_, err = w.d.GetCollabContent(w.ctx, doc)
	w.fails(db.ErrNotFound, err)
	_, err = save("key-3", "", "late")
	w.fails(db.ErrSessionOver, err)
	w.fails(db.ErrNotCollaborative, open())
	if n := value[int](w, `SELECT count(*) FROM blobs`); n != 0 {
		t.Errorf("%d readable contents stayed on the server", n)
	}
	w.consistent()
}

// Whoever has the Office editor open and could not open it any more is found.
func TestOfficeEditors(t *testing.T) {
	w := newWorld(t)
	mia, tom, ann := w.member("mia"), w.member("tom"), w.member("ann")
	for _, who := range []db.Actor{mia, tom, ann} {
		w.identity(who)
	}
	doc := w.document(mia, "document")
	role := map[uuid.UUID]int16{tom.ID: db.DocumentEditor, ann.ID: db.DocumentViewer}
	for _, who := range []db.Actor{tom, ann} {
		w.ok(w.d.ShareDocument(w.ctx, mia.ID, doc, 0, 1, sharedKey(who, role[who.ID])))
		w.ok(w.d.AcceptDocumentShare(w.ctx, who.ID, doc))
	}
	w.office(mia, doc, "one", "docx", "key")
	open := func(who db.Actor) {
		t.Helper()
		s, err := w.d.OpenOffice(w.ctx, who, doc)
		w.ok(err)
		if s.DocKey != "key" {
			t.Errorf("got %+v", s)
		}
	}
	for _, who := range []db.Actor{mia, tom, ann} {
		open(who)
	}
	is := func(what, want string) {
		t.Helper()
		all, err := w.d.ListOfficeEditors(w.ctx)
		w.ok(err)
		var got []string
		for _, e := range all {
			name := map[uuid.UUID]string{mia.ID: "mia", tom.ID: "tom", ann.ID: "ann"}[e.User]
			if !e.May {
				name += " may not"
			}
			if e.Left {
				name += " left"
			}
			got = append(got, name)
			if e.DocKey != "key" || e.Document != doc || e.Session == uuid.Nil {
				t.Errorf("got %+v", e)
			}
		}
		slices.Sort(got)
		if s := strings.Join(got, ", "); s != want {
			t.Errorf("%s: got %s, want %s", what, s, want)
		}
	}
	is("all there", "ann, mia, tom")

	// Who writes is known from the service, who reads only from their page.
	writers := func(who ...uuid.UUID) { t.Helper(); w.ok(w.d.OfficeSession(w.ctx, "key", db.OfficeOpen, who)) }
	writers(mia.ID)
	w.ok(w.d.LeaveOffice(w.ctx, doc, ann.ID, ann.SessionID))
	w.ok(w.d.LeaveOffice(w.ctx, doc, mia.ID, mia.SessionID)) // a page can say what it wants
	is("two left", "ann left, mia")
	writers(mia.ID, tom.ID)
	open(ann)
	is("back again", "ann, mia, tom")
	w.fails(db.ErrNotFound, w.d.OfficeSession(w.ctx, "another key", db.OfficeClosed, nil))
	is("news of another session", "ann, mia, tom")

	// An editor who may only read now, and asks for the document again: that
	// does not hide the editor they had open, until the service says they left.
	k := sharedKey(tom, db.DocumentViewer)
	w.ok(w.d.ChangeDocumentShare(w.ctx, mia.ID, doc, 0, 1, k))
	is("no longer an editor", "ann, mia, tom may not")
	open(tom)
	is("opened to read", "ann, mia, tom, tom may not")
	writers(mia.ID)
	is("reads only", "ann, mia, tom")

	// One person in two browsers. The service names people: once they left
	// everywhere, being back in one does not bring the other one back.
	u, err := w.d.GetUser(w.ctx, mia.ID)
	w.ok(err)
	twice := dbtest.SignIn(t, w.d, u)
	open(twice)
	is("mia twice", "ann, mia, mia, tom")
	writers()
	open(twice)
	writers(mia.ID)
	is("mia is back in one", "ann, mia, tom")

	w.ok(w.d.LeaveOffice(w.ctx, doc, ann.ID, ann.SessionID))
	w.ok(w.d.EndDocumentShare(w.ctx, mia.ID, doc, ann.ID))
	is("taken out", "ann may not left, mia, tom")
	w.ok(w.d.SuspendPerson(w.ctx, w.owner, tom.ID, "away"))
	is("suspended", "ann may not left, mia, tom may not")
	w.ok(w.d.DeletePerson(w.ctx, w.owner, tom.ID, db.Heir{}))
	is("deleted", "ann may not left, mia, tom may not") // that is how the open editor is found

	if all, err := w.d.OfficePeople(w.ctx, doc); err != nil || len(all) != 3 {
		t.Errorf("got %v, %v", all, err)
	}
	w.exec(`UPDATE workspace_office_editors SET opened_at = now() - interval '32 days'`)
	w.ok(w.d.TidyWorkspace(w.ctx))
	is("long ago", "")
}

// Whether we have everything that was written is up to the Office service's last
// word, and to whether we could store it.
func TestOfficeSession(t *testing.T) {
	w := newWorld(t)
	mia := w.member("mia")
	doc := w.document(mia, "document")
	w.office(mia, doc, "one", "docx", "key")
	is := func(what, session string, awaited bool) {
		t.Helper()
		if c, err := w.d.GetCollabContent(w.ctx, doc); err != nil || c.Session != session || c.Awaited != awaited {
			t.Errorf("%s: got %+v, %v", what, c, err)
		}
	}
	key := "key"
	say := func(session string, who ...uuid.UUID) { t.Helper(); w.ok(w.d.OfficeSession(w.ctx, key, session, who)) }
	save := func(next string) {
		t.Helper()
		b := w.content("saved")
		_, err := w.d.SaveCollab(w.ctx, db.CollabSave{Document: doc, DocKey: key, Content: b, NextKey: next})
		w.ok(err)
	}
	is("new", db.OfficeClosed, false)
	_, err := w.d.OpenOffice(w.ctx, mia, doc)
	w.ok(err)
	is("on the way in", db.OfficeClosed, true)
	say(db.OfficeOpen, mia.ID)
	is("there", db.OfficeOpen, true)
	say(db.OfficeOpen)
	is("left, the save is to come", db.OfficeOpen, true)
	say(db.OfficeClosed)
	is("left, nothing changed", db.OfficeClosed, false)

	say(db.OfficeOpen, mia.ID)
	w.ok(w.d.OfficeNotSaved(w.ctx, key, false))
	is("a save failed", db.OfficeUnsaved, true)
	say(db.OfficeOpen)
	is("left, the last save is to come", db.OfficeUnsaved, true)
	say(db.OfficeClosed)
	is("and it is still missing", db.OfficeUnsaved, false)
	say(db.OfficeOpen)
	is("still nobody there", db.OfficeUnsaved, false)
	say(db.OfficeOpen, mia.ID)
	is("back again", db.OfficeUnsaved, true)
	w.ok(w.d.OfficeNotSaved(w.ctx, key, true))
	is("the last save failed too", db.OfficeUnsaved, false)
	say(db.OfficeOpen)
	is("nobody there", db.OfficeUnsaved, false)
	save("")
	is("saved meanwhile", db.OfficeOpen, false)
	save("key-2")
	key = "key-2"
	is("the last save", db.OfficeClosed, false)
	_, err = w.d.OpenOffice(w.ctx, mia, doc)
	w.ok(err)
	is("in the next session", db.OfficeClosed, true)
	w.ok(w.d.OfficeNotSaved(w.ctx, key, true))
	w.ok(w.d.OfficeNotSaved(w.ctx, "key", true)) // from the one that is over
	_, err = w.d.EndCollabSession(w.ctx, doc, key, "key-3")
	w.ok(err)
	is("given up", db.OfficeClosed, false)
}

func TestTidyWorkspace(t *testing.T) {
	w := newWorld(t)
	mia := w.member("mia")
	w.identity(mia)
	doc := w.document(mia, "document")
	for _, action := range []string{"created", "starred"} {
		w.ok(w.d.AddDocumentActivity(w.ctx, mia.ID, doc, "", action))
	}
	w.exec(`UPDATE workspace_activity SET created_at = now() - interval '2 years' WHERE action = 'created'`)
	ids := map[string]uuid.UUID{}
	for what, expires := range map[string]time.Duration{"open": time.Hour, "just expired": -time.Hour, "expired long ago": -40 * 24 * time.Hour, "withdrawn long ago": time.Hour} {
		ids[what] = uuid.New()
		w.ok(w.d.InviteToDocument(w.ctx, mia.ID, db.Invitation{ID: ids[what], DocumentID: doc, Role: 1, Alg: 1, Email: "x@example.com", ExpiresAt: time.Now().Add(expires)}, 9))
	}
	w.exec(`UPDATE workspace_invitations SET revoked_at = now() - interval '40 days' WHERE id = $1`, ids["withdrawn long ago"])
	w.ok(w.d.TidyWorkspace(w.ctx))
	if list, err := w.d.ListDocumentActivity(w.ctx, mia.ID, 10); err != nil || len(list) != 1 || list[0].Action != "starred" {
		t.Errorf("got %+v, %v", list, err)
	}
	list, err := w.d.ListInvitations(w.ctx, mia.ID, doc)
	w.ok(err)
	if len(list) != 2 {
		t.Errorf("%d invitations are left", len(list))
	}
	for _, i := range list {
		if i.ID != ids["open"] && i.ID != ids["just expired"] {
			t.Errorf("%+v is still there", i)
		}
	}
}

// The history of who could open a document can be read when the people in it
// are gone.
func TestSharingHistory(t *testing.T) {
	w := newWorld(t)
	mia, tom := w.member("mia"), w.member("tom")
	w.identity(mia)
	w.identity(tom)
	doc := w.document(mia, "document")
	w.ok(w.d.ShareDocument(w.ctx, mia.ID, doc, 0, 1, sharedKey(tom, db.DocumentViewer)))
	w.ok(w.d.AcceptDocumentShare(w.ctx, tom.ID, doc))
	w.ok(w.d.AcceptDocumentShare(w.ctx, tom.ID, doc)) // once more changes nothing
	w.ok(w.d.EndDocumentShare(w.ctx, tom.ID, doc, tom.ID))
	w.ok(w.d.DeletePerson(w.ctx, w.owner, tom.ID, db.Heir{}))
	events, err := w.d.ListAccessEvents(w.ctx, mia.ID, doc, 10)
	w.ok(err)
	var got []string
	for _, e := range events {
		if e.SubjectLabel == nil {
			t.Fatalf("got %+v", e)
		}
		got = append(got, e.Event+" "+*e.SubjectLabel)
	}
	if s := strings.Join(got, ", "); s != "revoked "+tom.Email+", accepted "+tom.Email+", shared "+tom.Email {
		t.Errorf("got %s", s)
	}
	_, err = w.d.ListAccessEvents(w.ctx, w.owner.ID, doc, 10)
	w.fails(db.ErrNotFound, err)
}

// A document is shared with no more people than a new key can be sealed for at
// once.
func TestMostDocumentShares(t *testing.T) {
	w := newWorld(t)
	mia, tom := w.member("mia"), w.member("tom")
	w.identity(mia)
	w.identity(tom)
	doc := w.document(mia, "document")
	w.exec(`INSERT INTO users (id, email, full_name, role, password_hash, password_salt, password_iterations, must_change_password)
		SELECT gen_random_uuid(), 'p' || n || '@example.com', 'P', 'member', u.password_hash, u.password_salt, u.password_iterations, true
		  FROM generate_series(1, $2) n, users u WHERE u.id = $1`, mia.ID, db.MostDocumentShares)
	w.exec(`INSERT INTO workspace_document_grants (document_id, recipient_id, sender_id, ephemeral_pub, wrapped_cek, signature)
		SELECT $1, id, $2, 'e', 'w', 's' FROM users WHERE email LIKE 'p%@example.com' LIMIT $3`, doc, mia.ID, db.MostDocumentShares)
	w.fails(db.ErrTooMany, w.d.ShareDocument(w.ctx, mia.ID, doc, 0, 1, sharedKey(tom, db.DocumentViewer)))
	id := uuid.New()
	w.ok(w.d.InviteToDocument(w.ctx, mia.ID, db.Invitation{ID: id, DocumentID: doc, Role: 1, Alg: 1, Email: tom.Email, ExpiresAt: time.Now().Add(time.Hour)}, 3))
	_, err := w.d.ClaimInvitation(w.ctx, tom.ID, id, sharedKey(tom, 1))
	w.fails(db.ErrTooMany, err)
}
