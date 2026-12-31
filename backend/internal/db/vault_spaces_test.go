package db_test

import (
	"errors"
	"fmt"
	"maps"
	"slices"
	"sync"
	"testing"
	"time"

	"github.com/google/uuid"

	"avikeep/internal/company"
	"avikeep/internal/confidential"
	"avikeep/internal/confidential/spacetest"
	"avikeep/internal/db"
	"avikeep/internal/dbtest"
)

const (
	viewer  = confidential.Viewer
	editor  = confidential.Editor
	manager = confidential.Manager
)

// insider is somebody with a Vault and the keys to take part in confidential
// spaces.
type insider struct {
	db.Actor
	*spacetest.Person
}

func (w *world) insider(who db.Actor) insider {
	w.Helper()
	if err := w.d.CreateVault(w.ctx, who, vaultPIN(1), "account-wrap", vaultSession("vault-"+who.Email, "")); !errors.Is(err, db.ErrVaultExists) {
		w.ok(err)
	}
	p := spacetest.NewPerson(who.ID)
	_, err := w.d.EnsureVaultIdentity(w.ctx, who.ID, identityOf(p))
	w.ok(err)
	return insider{who, p}
}

func identityOf(p *spacetest.Person) db.VaultIdentity {
	return db.VaultIdentity{PublicKEM: p.KEM, PublicSig: p.Sig, Proof: p.Proof(), PrivateEnc: "private"}
}

func spaceChange(c spacetest.Change) db.VaultSpaceChange {
	return db.VaultSpaceChange{Statement: c.Statement, Signature: c.Signature, Keys: c.Keys, NameEnc: c.NameEnc, PreviousEnc: c.PreviousEnc, Seq: c.Seq, StateSignature: c.StateSignature}
}

func spaceCommit(s *spacetest.Space, c spacetest.Commit) db.VaultSpaceCommit {
	out := db.VaultSpaceCommit{Seq: c.Seq, Signature: c.Signature, Delete: c.Delete, NameEnc: c.NameEnc, NameEpoch: s.Log.Epoch, NoteEpoch: s.Log.Epoch}
	for _, p := range c.Put {
		out.Put = append(out.Put, db.VaultSpacePut{ID: p.ID, MetaEnc: p.MetaEnc, Epoch: s.Log.Epoch, Contents: p.Contents})
	}
	return out
}

const mostItems = 50

// confidential makes a space with these people in it.
func (w *world) confidential(by insider, others ...confidential.Change) *spacetest.Space {
	w.Helper()
	s := spacetest.NewSpace()
	c := s.Change(by.Person, true, append([]confidential.Change{by.In(manager)}, others...)...)
	_, err := w.d.CreateVaultSpace(w.ctx, by.Actor, s.ID, spaceChange(c), 10)
	w.ok(err)
	return c.Next
}

// says changes who is in the space.
func (w *world) says(s **spacetest.Space, by insider, newKey bool, changes ...confidential.Change) {
	w.Helper()
	c := (*s).Change(by.Person, newKey, changes...)
	_, err := w.d.ChangeVaultMembers(w.ctx, by.Actor, (*s).ID, spaceChange(c))
	w.ok(err)
	*s = c.Next
}

// writes changes what is in the space.
func (w *world) writes(s **spacetest.Space, by insider, put []spacetest.Put, remove ...uuid.UUID) {
	w.Helper()
	c := (*s).Commit(by.Person, put, remove, false)
	w.ok(w.d.CommitVaultSpace(w.ctx, by.Actor, (*s).ID, spaceCommit(*s, c), mostItems))
	*s = c.Next
}

// sent uploads content that no item names yet.
func (w *world) sent(s *spacetest.Space, by insider, content string) uuid.UUID {
	w.Helper()
	id, b := uuid.New(), w.blobs.New(int64(len(content)))
	w.ok(w.d.StartVaultUpload(w.ctx, by.Actor, s.ID, id, b))
	w.ok(w.blobs.PutChunk(w.ctx, b, 0, reader(content)))
	w.ok(w.d.VaultChunkStored(w.ctx, s.ID, id, 0))
	return id
}

// sees opens the space for somebody and checks that everything fits together
// the way their browser does.
func (w *world) sees(s *spacetest.Space, who insider) *db.VaultSpaceContents {
	w.Helper()
	got, err := w.d.OpenVaultSpace(w.ctx, who.Actor, s.ID, 0)
	w.ok(err)
	l := confidential.NewLog(s.ID)
	for _, e := range got.Log {
		if _, err := l.Add(e.Body, e.Signature); err != nil {
			w.Fatalf("statement %d: %v", e.Seq, err)
		}
	}
	state := confidential.State{Space: s.ID, Seq: got.Space.StateSeq, LogSeq: l.Seq, LogHead: l.Head, Name: confidential.Digest(got.Space.NameEnc), Items: len(got.Items), By: got.StateBy}
	var items []confidential.Item
	for _, it := range got.Items {
		items = append(items, confidential.Item{ID: it.ID, Rev: it.Rev, Hash: confidential.Digest(it.MetaEnc)})
	}
	state.List = confidential.ListDigest(items)
	if signer := l.Members[got.StateBy]; signer.Role < editor || !confidential.Verify(signer.Sig, state.String(), got.StateSignature) {
		w.Fatalf("the contents are not what somebody signed: %+v", state)
	}
	if l.Epoch != got.Space.Epoch || len(got.Epochs) != l.Epoch-1 || len(got.Members) != len(l.Members) {
		w.Fatalf("epoch %d with %d older keys, %d members; the log says %d and %d", got.Space.Epoch, len(got.Epochs), len(got.Members), l.Epoch, len(l.Members))
	}
	return got
}

func (w *world) history(s *spacetest.Space, who insider) []string {
	w.Helper()
	list, err := w.d.VaultSpaceHistory(w.ctx, who.Actor, s.ID, 0, 100)
	w.ok(err)
	out := make([]string, len(list))
	for i, e := range list {
		out[len(list)-1-i] = e.Kind // the oldest first
	}
	return out
}

func TestVaultIdentity(t *testing.T) {
	w := newWorld(t)
	mia := w.member("mia")
	_, err := w.d.EnsureVaultIdentity(w.ctx, mia.ID, identityOf(spacetest.NewPerson(mia.ID)))
	w.fails(db.ErrNoVault, err)
	who, err := w.d.FindVaultPerson(w.ctx, mia.ID)
	w.ok(err)
	if who.PublicKEM != nil || who.Email != mia.Email {
		t.Fatalf("%+v", who)
	}
	m := w.insider(mia)
	// A second tab that made a pair of its own gets the first one.
	stored, err := w.d.EnsureVaultIdentity(w.ctx, mia.ID, identityOf(spacetest.NewPerson(mia.ID)))
	w.ok(err)
	if stored.PublicSig != m.Sig || stored.PrivateEnc != "private" {
		t.Fatalf("the first pair has to stay: %+v", stored)
	}
	if who, err = w.d.FindVaultPerson(w.ctx, mia.ID); err != nil || *who.PublicKEM != m.KEM || *who.Proof == "" {
		t.Fatalf("%+v, %v", who, err)
	}
	w.ok(w.d.SuspendPerson(w.ctx, w.owner, mia.ID, "test"))
	_, err = w.d.FindVaultPerson(w.ctx, mia.ID)
	w.fails(db.ErrNotFound, err)
}

func TestConfidentialSpace(t *testing.T) {
	w := newWorld(t)
	mia, tom, eve := w.insider(w.member("mia")), w.insider(w.member("tom")), w.insider(w.member("eve"))
	owner := w.insider(w.owner)
	s := w.confidential(mia, tom.In(editor), eve.In(viewer))
	folder, file := uuid.New(), uuid.New()
	content := w.sent(s, mia, "salaries")
	w.writes(&s, mia, []spacetest.Put{s.Item(folder), s.Item(file, content)})

	for _, p := range []insider{mia, tom, eve} {
		got := w.sees(s, p)
		if len(got.Items) != 2 || got.Space.UsedBytes != 8 || got.Space.Members != 3 || got.Space.Managers != 1 || got.Space.KeyEnc == "" {
			t.Fatalf("%+v", got.Space)
		}
		b, _, err := w.d.OpenVaultContent(w.ctx, p.Actor, s.ID, content)
		w.ok(err)
		if w.read(b) != "salaries" {
			t.Fatal("other content")
		}
	}
	list, err := w.d.ListVaultSpaces(w.ctx, eve.Actor.ID)
	w.ok(err)
	if len(list) != 1 || list[0].Role != int(viewer) || list[0].OpenedAt == nil || list[0].NameEnc != s.Name {
		t.Fatalf("%+v", list)
	}

	// An owner of the company is a stranger here, whatever they try.
	list, err = w.d.ListVaultSpaces(w.ctx, owner.Actor.ID)
	w.ok(err)
	if len(list) != 0 {
		t.Fatalf("an owner sees %+v", list)
	}
	for what, err := range map[string]error{
		"open":       second(w.d.OpenVaultSpace(w.ctx, owner.Actor, s.ID, 0)),
		"read":       third(w.d.OpenVaultContent(w.ctx, owner.Actor, s.ID, content)),
		"history":    second(w.d.VaultSpaceHistory(w.ctx, owner.Actor, s.ID, 0, 10)),
		"write":      w.d.CommitVaultSpace(w.ctx, owner.Actor, s.ID, spaceCommit(s, s.Commit(owner.Person, nil, []uuid.UUID{file}, false)), mostItems),
		"let in":     second(w.d.ChangeVaultMembers(w.ctx, owner.Actor, s.ID, spaceChange(s.Change(owner.Person, false, owner.In(manager))))),
		"upload":     w.d.StartVaultUpload(w.ctx, owner.Actor, s.ID, uuid.New(), w.blobs.New(1)),
		"leave":      w.d.LeaveVaultSpace(w.ctx, owner.Actor, s.ID),
		"delete":     second(w.d.DeleteVaultSpace(w.ctx, owner.Actor, s.ID)),
		"alarm":      second(w.d.VaultSpaceDiffers(w.ctx, owner.Actor, s.ID, "contents")),
		"an invited": second(w.d.OpenVaultSpace(w.ctx, mia.Actor, uuid.New(), 0)),
	} {
		if !errors.Is(err, db.ErrNotFound) {
			t.Errorf("%s: %v", what, err)
		}
	}
	// What they do see: how many and how much.
	o, err := w.d.GetOverview(w.ctx)
	w.ok(err)
	if o.Confidential != 1 || o.ConfidentialBytes != 8 {
		t.Fatalf("%d spaces, %d bytes", o.Confidential, o.ConfidentialBytes)
	}

	// Whoever has an earlier state gets what changed since, and has the same
	// afterwards as whoever loads everything.
	have := map[uuid.UUID]int{}
	seq := int64(0)
	catchUp := func() {
		t.Helper()
		got, err := w.d.OpenVaultSpace(w.ctx, eve.Actor, s.ID, seq)
		w.ok(err)
		for _, id := range got.Gone {
			delete(have, id)
		}
		for _, it := range got.Items {
			have[it.ID] = it.Rev
		}
		seq = got.Space.StateSeq
		all := map[uuid.UUID]int{}
		for id, it := range s.Items {
			all[id] = it.Rev
		}
		if !maps.Equal(have, all) {
			t.Fatalf("has %v, want %v", have, all)
		}
	}
	catchUp()
	w.writes(&s, mia, []spacetest.Put{s.Item(folder)}, file)
	w.writes(&s, tom, []spacetest.Put{s.Item(uuid.New())})
	catchUp()
	catchUp()
	w.writes(&s, tom, []spacetest.Put{s.Item(file)}, folder) // the same id again
	catchUp()
	w.writes(&s, tom, nil, file)
	w.writes(&s, tom, []spacetest.Put{s.Item(file)})
	w.writes(&s, tom, nil, file)
	catchUp()
	w.logged("confidential.space_created", 1)
	w.consistent()
}

func third[A, B, C any](_ A, _ B, c C) C { return c }

// Every role, and what it cannot do.
func TestConfidentialRoles(t *testing.T) {
	w := newWorld(t)
	mia, tom, eve, sam := w.insider(w.member("mia")), w.insider(w.member("tom")), w.insider(w.member("eve")), w.insider(w.member("sam"))
	s := w.confidential(mia, tom.In(editor), eve.In(viewer))
	item := uuid.New()
	w.writes(&s, tom, []spacetest.Put{s.Item(item)})

	write := func(by insider) error {
		return w.d.CommitVaultSpace(w.ctx, by.Actor, s.ID, spaceCommit(s, s.Commit(by.Person, []spacetest.Put{s.Item(item)}, nil, false)), mostItems)
	}
	rename := func(by insider) error {
		return w.d.CommitVaultSpace(w.ctx, by.Actor, s.ID, spaceCommit(s, s.Commit(by.Person, nil, nil, true)), mostItems)
	}
	accept := func(by insider) error {
		return w.d.CommitVaultSpace(w.ctx, by.Actor, s.ID, spaceCommit(s, s.Commit(by.Person, nil, nil, false)), mostItems)
	}
	letIn := func(by insider) error {
		_, err := w.d.ChangeVaultMembers(w.ctx, by.Actor, s.ID, spaceChange(s.Change(by.Person, false, sam.In(viewer))))
		return err
	}
	for what, err := range map[string]error{
		"a viewer writes":     write(eve),
		"a viewer renames":    rename(eve),
		"a viewer accepts":    accept(eve),
		"a viewer lets in":    letIn(eve),
		"a viewer uploads":    w.d.StartVaultUpload(w.ctx, eve.Actor, s.ID, uuid.New(), w.blobs.New(1)),
		"a viewer deletes":    second(w.d.DeleteVaultSpace(w.ctx, eve.Actor, s.ID)),
		"a viewer looks back": second(w.d.VaultSpaceHistory(w.ctx, eve.Actor, s.ID, 0, 10)),
		"an editor renames":   rename(tom),
		"an editor accepts":   accept(tom),
		"an editor lets in":   letIn(tom),
		"an editor deletes":   second(w.d.DeleteVaultSpace(w.ctx, tom.Actor, s.ID)),
	} {
		if !errors.Is(err, db.ErrReadOnly) {
			t.Errorf("%s: %v", what, err)
		}
	}
	if got := w.sees(s, mia); got.Space.StateSeq != s.Seq {
		t.Fatal("something was changed")
	}

	// The role in the rows is not enough: the log decides, and it is signed.
	w.exec(`UPDATE vault_space_members SET role = 3 WHERE user_id = $1`, tom.Actor.ID)
	if err := letIn(tom); !errors.Is(err, confidential.ErrInvalid) {
		t.Fatalf("an editor made a manager in the database: %v", err)
	}
	w.exec(`UPDATE vault_space_members SET role = 2 WHERE user_id = $1`, tom.Actor.ID)

	w.says(&s, mia, false, tom.Now(manager), eve.Now(editor))
	w.ok(write(eve))
	s = s.Commit(eve.Person, []spacetest.Put{s.Item(item)}, nil, false).Next // only the numbers count now
	s.Items[item] = itemOf(w, s.ID, item)
	w.says(&s, tom, false, eve.Now(viewer), mia.Now(editor))
	if err := write(eve); !errors.Is(err, db.ErrReadOnly) {
		t.Fatalf("they were an editor until now: %v", err)
	}
	w.sees(s, eve)
	w.consistent()
}

func itemOf(w *world, space, item uuid.UUID) confidential.Item {
	return confidential.Item{ID: item, Rev: value[int](w, `SELECT rev FROM vault_space_items WHERE space_id = $1 AND id = $2`, space, item),
		Hash: value[string](w, `SELECT meta_hash FROM vault_space_items WHERE space_id = $1 AND id = $2`, space, item)}
}

// Nothing is stored that the other members' browsers would refuse.
func TestConfidentialSignatures(t *testing.T) {
	w := newWorld(t)
	mia, tom := w.insider(w.member("mia")), w.insider(w.member("tom"))
	s := w.confidential(mia, tom.In(editor))
	a, b := uuid.New(), uuid.New()
	w.writes(&s, mia, []spacetest.Put{s.Item(a), s.Item(b)})
	try := func(by insider, spoil func(*db.VaultSpaceCommit)) error {
		c := spaceCommit(s, s.Commit(by.Person, []spacetest.Put{s.Item(a)}, []uuid.UUID{b}, false))
		spoil(&c)
		return w.d.CommitVaultSpace(w.ctx, mia.Actor, s.ID, c, mostItems)
	}
	for what, c := range map[string]struct {
		by    insider
		want  error
		spoil func(*db.VaultSpaceCommit)
	}{
		"somebody else's signature": {tom, db.ErrVaultMismatch, func(*db.VaultSpaceCommit) {}},
		"no signature":              {mia, db.ErrVaultMismatch, func(c *db.VaultSpaceCommit) { c.Signature = "" }},
		"another description":       {mia, db.ErrVaultMismatch, func(c *db.VaultSpaceCommit) { c.Put[0].MetaEnc += "x" }},
		"one item less":             {mia, db.ErrVaultMismatch, func(c *db.VaultSpaceCommit) { c.Put = nil }},
		"nothing deleted":           {mia, db.ErrVaultMismatch, func(c *db.VaultSpaceCommit) { c.Delete = nil }},
		"an unknown item deleted":   {mia, db.ErrVaultMismatch, func(c *db.VaultSpaceCommit) { c.Delete = append(c.Delete, uuid.New()) }},
		"an item more": {mia, db.ErrVaultMismatch, func(c *db.VaultSpaceCommit) {
			c.Put = append(c.Put, db.VaultSpacePut{ID: uuid.New(), MetaEnc: "x", Epoch: 1})
		}},
		"another name":            {mia, db.ErrVaultMismatch, func(c *db.VaultSpaceCommit) { c.NameEnc = "x" }},
		"an old number":           {mia, db.ErrVaultStale, func(c *db.VaultSpaceCommit) { c.Seq-- }},
		"a number left out":       {mia, db.ErrVaultStale, func(c *db.VaultSpaceCommit) { c.Seq++ }},
		"an old key":              {mia, db.ErrStaleKey, func(c *db.VaultSpaceCommit) { c.Put[0].Epoch = 0 }},
		"a name under an old key": {mia, db.ErrStaleKey, func(c *db.VaultSpaceCommit) { c.NameEnc, c.NameEpoch = "x", 0 }},
		"a note under an old key": {mia, db.ErrStaleKey, func(c *db.VaultSpaceCommit) { c.NoteEnc, c.NoteEpoch = ptr("x"), 0 }},
	} {
		if err := try(c.by, c.spoil); !errors.Is(err, c.want) {
			t.Errorf("%s: %v", what, err)
		}
	}
	if got := w.sees(s, tom); len(got.Items) != 2 || got.Space.StateSeq != s.Seq {
		t.Fatal("something was stored")
	}
	w.ok(try(mia, func(*db.VaultSpaceCommit) {}))

	// The same for who is in the space.
	s = w.confidential(mia, tom.In(editor))
	eve := w.insider(w.member("eve"))
	for what, c := range map[string]struct {
		want  error
		spoil func(*db.VaultSpaceChange)
	}{
		"somebody else's signature":  {confidential.ErrInvalid, func(c *db.VaultSpaceChange) { c.Signature = tom.Sign(c.Statement) }},
		"contents not signed":        {db.ErrVaultMismatch, func(c *db.VaultSpaceChange) { c.StateSignature = c.Signature }},
		"contents of another number": {db.ErrVaultStale, func(c *db.VaultSpaceChange) { c.Seq++ }},
		"no key for the new one":     {confidential.ErrInvalid, func(c *db.VaultSpaceChange) { c.Keys = nil }},
		"a key for a stranger":       {confidential.ErrInvalid, func(c *db.VaultSpaceChange) { c.Keys[uuid.New()] = "x" }},
		"a name without a new key":   {confidential.ErrInvalid, func(c *db.VaultSpaceChange) { c.NameEnc = "x" }},
		"a key before without a new": {confidential.ErrInvalid, func(c *db.VaultSpaceChange) { c.PreviousEnc = "x" }},
	} {
		change := spaceChange(s.Change(mia.Person, false, eve.In(viewer)))
		c.spoil(&change)
		if _, err := w.d.ChangeVaultMembers(w.ctx, mia.Actor, s.ID, change); !errors.Is(err, c.want) {
			t.Errorf("%s: %v", what, err)
		}
	}
	renewed := func(spoil func(*db.VaultSpaceChange)) error {
		change := spaceChange(s.Change(mia.Person, true))
		spoil(&change)
		_, err := w.d.ChangeVaultMembers(w.ctx, mia.Actor, s.ID, change)
		return err
	}
	w.fails(confidential.ErrInvalid, renewed(func(c *db.VaultSpaceChange) { delete(c.Keys, tom.Actor.ID) }))
	w.fails(confidential.ErrInvalid, renewed(func(c *db.VaultSpaceChange) { c.PreviousEnc = "" }))
	w.fails(confidential.ErrInvalid, renewed(func(c *db.VaultSpaceChange) { c.NameEnc = "" }))
	// Tom cannot sign as Mia, nor Mia send what Tom signed.
	forged := spaceChange(s.Change(tom.Person, false, eve.In(viewer)))
	_, err := w.d.ChangeVaultMembers(w.ctx, mia.Actor, s.ID, forged)
	w.fails(confidential.ErrInvalid, err)
	if got := w.sees(s, tom); len(got.Members) != 2 || got.Space.StateSeq != s.Seq || got.Space.Epoch != 1 {
		t.Fatal("something was stored")
	}
	w.consistent()
}

func TestConfidentialMembers(t *testing.T) {
	w := newWorld(t)
	mia, tom, eve := w.insider(w.member("mia")), w.insider(w.member("tom")), w.insider(w.member("eve"))
	s := w.confidential(mia)
	item := uuid.New()
	w.writes(&s, mia, []spacetest.Put{s.Item(item)})
	send := func(c spacetest.Change) (*db.VaultMembersChanged, error) {
		return w.d.ChangeVaultMembers(w.ctx, mia.Actor, s.ID, spaceChange(c))
	}

	// Only somebody with a Vault, with the keys they have now, and active.
	stranger := insider{w.member("sam"), spacetest.NewPerson(uuid.New())}
	stranger.Person.ID = stranger.Actor.ID
	_, err := send(s.Change(mia.Person, false, stranger.In(viewer)))
	w.fails(db.ErrMemberKeys, err)
	fake := spacetest.NewPerson(tom.Actor.ID)
	_, err = send(s.Change(mia.Person, false, fake.In(viewer)))
	w.fails(db.ErrMemberKeys, err)
	w.ok(w.d.SuspendPerson(w.ctx, w.owner, eve.Actor.ID, "test"))
	_, err = send(s.Change(mia.Person, false, eve.In(viewer)))
	w.fails(db.ErrMemberKeys, err)
	w.ok(w.d.ReactivatePerson(w.ctx, w.owner, eve.Actor.ID))

	c := s.Change(mia.Person, false, tom.In(editor), eve.In(viewer))
	got, err := send(c)
	w.ok(err)
	if len(got.Added) != 2 || len(got.Removed) != 0 {
		t.Fatalf("%+v", got)
	}
	s = c.Next
	old := w.sees(s, eve).Space.KeyEnc

	// Out means out, and everybody else gets a new key.
	pending := w.sent(s, tom, "never finished")
	c = s.Change(mia.Person, true, tom.Out())
	got, err = send(c)
	w.ok(err)
	if len(got.Removed) != 1 || got.Removed[0] != tom.Actor.ID {
		t.Fatalf("%+v", got)
	}
	s = c.Next
	_, err = w.d.OpenVaultSpace(w.ctx, tom.Actor, s.ID, 0)
	w.fails(db.ErrNotFound, err)
	_, err = w.d.GetVaultUpload(w.ctx, tom.Actor, s.ID, pending)
	w.fails(db.ErrNotFound, err)
	seen := w.sees(s, eve)
	if seen.Space.KeyEnc == old || seen.Space.Epoch != 2 || seen.Space.RenewSince != nil || seen.Space.ReservedBytes != 0 {
		t.Fatalf("%+v", seen.Space)
	}
	// What was sealed under the old key stays readable, new things need the new one.
	w.writes(&s, mia, []spacetest.Put{s.Item(uuid.New())})

	// With new keys they are taken out and in again in one statement.
	w.exec(`DELETE FROM vault_identities WHERE user_id = $1`, eve.Actor.ID)
	if got := w.d.LeaveVaultSpace(w.ctx, eve.Actor, s.ID); !errors.Is(got, db.ErrNotFound) {
		t.Fatalf("without keys nobody is in a space: %v", got)
	}
	again := w.insider(eve.Actor)
	_, err = send(s.Change(mia.Person, true))
	w.fails(db.ErrMembersGone, err) // the log still names the old Eve
	c = s.Change(mia.Person, true, eve.Out(), again.In(viewer))
	got, err = send(c)
	w.ok(err)
	if len(got.Added) != 1 || len(got.Removed) != 0 {
		t.Fatalf("%+v", got)
	}
	s = c.Next
	w.sees(s, again)

	want := []string{"created", "changed", "member_added", "member_added", "opened", "member_removed", "key_renewed", "changed", "member_added", "key_renewed", "opened"}
	if h := w.history(s, mia); !slices.Equal(h, want) {
		t.Fatalf("history %v\nwant    %v", h, want)
	}
	w.consistent()
}

func TestConfidentialContents(t *testing.T) {
	w := newWorld(t)
	mia, tom := w.insider(w.member("mia")), w.insider(w.member("tom"))
	s := w.confidential(mia, tom.In(editor))
	file := uuid.New()
	first := w.sent(s, mia, "one")
	if got := w.sees(s, mia).Space; got.ReservedBytes != 3 || got.UsedBytes != 0 {
		t.Fatalf("%+v", got)
	}
	up, err := w.d.GetVaultUpload(w.ctx, mia.Actor, s.ID, first)
	w.ok(err)
	if up.Chunks != 1 || len(up.Have) != 1 || up.Blob.Size != 3 {
		t.Fatalf("%+v", up)
	}
	_, err = w.d.GetVaultUpload(w.ctx, tom.Actor, s.ID, first)
	w.fails(db.ErrNotFound, err)
	_, _, err = w.d.OpenVaultContent(w.ctx, mia.Actor, s.ID, first)
	w.fails(db.ErrNotFound, err)
	w.fails(db.ErrIDTaken, w.d.StartVaultUpload(w.ctx, tom.Actor, s.ID, first, w.blobs.New(1)))

	commit := func(by insider, put ...spacetest.Put) error {
		return w.d.CommitVaultSpace(w.ctx, by.Actor, s.ID, spaceCommit(s, s.Commit(by.Person, put, nil, false)), mostItems)
	}
	// Not somebody else's upload, not an unfinished one, not one that never was.
	w.fails(db.ErrIncomplete, commit(tom, s.Item(file, first)))
	half := uuid.New()
	w.ok(w.d.StartVaultUpload(w.ctx, mia.Actor, s.ID, half, w.blobs.New(9)))
	w.fails(db.ErrIncomplete, commit(mia, s.Item(file, half)))
	w.fails(db.ErrIncomplete, commit(mia, s.Item(file, uuid.New())))
	w.ok(w.d.CancelVaultUpload(w.ctx, mia.Actor, s.ID, half))

	w.writes(&s, mia, []spacetest.Put{s.Item(file, first)})
	second := w.sent(s, tom, "second")
	w.writes(&s, tom, []spacetest.Put{s.Item(file, first, second)}) // a new version, the old one stays
	if got := w.sees(s, mia).Space; got.UsedBytes != 9 || got.ReservedBytes != 0 {
		t.Fatalf("%+v", got)
	}
	w.fails(db.ErrIDTaken, w.d.StartVaultUpload(w.ctx, mia.Actor, s.ID, first, w.blobs.New(1)))
	// One content belongs to one item.
	w.fails(db.ErrIncomplete, commit(mia, s.Item(uuid.New(), first)))

	blobs := func() int { return value[int](w, `SELECT count(*) FROM blobs`) }
	w.writes(&s, mia, []spacetest.Put{s.Item(file, second)}) // the old version goes
	if got := w.sees(s, mia).Space; got.UsedBytes != 6 || blobs() != 1 {
		t.Fatalf("%d bytes, %d blobs", got.UsedBytes, blobs())
	}
	_, _, err = w.d.OpenVaultContent(w.ctx, mia.Actor, s.ID, first)
	w.fails(db.ErrNotFound, err)
	w.writes(&s, mia, nil, file)
	if got := w.sees(s, mia).Space; got.UsedBytes != 0 || got.Items != 0 || blobs() != 0 {
		t.Fatalf("%+v, %d blobs", got, blobs())
	}

	// Room.
	w.policy(func(p *company.Policy) { p.ConfidentialQuotaBytes = ptr(int64(10)) })
	kept := w.sent(s, mia, "12345678")
	w.fails(db.ErrQuota, w.d.StartVaultUpload(w.ctx, tom.Actor, s.ID, uuid.New(), w.blobs.New(3)))
	w.ok(w.d.StartVaultUpload(w.ctx, tom.Actor, s.ID, uuid.New(), w.blobs.New(2)))
	w.writes(&s, mia, []spacetest.Put{s.Item(file, kept)})
	if got := w.sees(s, mia).Space; got.UsedBytes != 8 || got.ReservedBytes != 2 || *got.QuotaBytes != 10 {
		t.Fatalf("%+v", got)
	}
	many := make([]spacetest.Put, mostItems)
	for i := range many {
		many[i] = s.Item(uuid.New())
	}
	w.fails(db.ErrVaultFull, commit(mia, many...))
	w.ok(commit(mia, many[1:]...))

	// An upload nobody goes on with.
	w.exec(`UPDATE vault_space_uploads SET updated_at = now() - interval '2 days'`)
	n, err := w.d.DeleteIdleUploads(w.ctx, 24*time.Hour)
	w.ok(err)
	if n != 1 {
		t.Fatalf("%d idle uploads", n)
	}
	w.consistent()
}

// Whoever leaves, loses their account or starts over is out at once; the
// others hear that a new key is due.
func TestConfidentialGone(t *testing.T) {
	w := newWorld(t)
	mia, tom, eve, sam := w.insider(w.member("mia")), w.insider(w.member("tom")), w.insider(w.member("eve")), w.insider(w.member("sam"))
	s := w.confidential(mia, tom.In(editor), eve.In(viewer), sam.In(viewer))
	alone := w.confidential(tom)
	content := w.sent(alone, tom, "only Tom knows")
	w.writes(&alone, tom, []spacetest.Put{alone.Item(uuid.New(), content)})

	w.fails(db.ErrLastManager, w.d.LeaveVaultSpace(w.ctx, mia.Actor, s.ID))
	if due, err := w.d.VaultRenewals(w.ctx); err != nil || len(due) != 0 {
		t.Fatalf("%v, %v", due, err)
	}
	w.ok(w.d.LeaveVaultSpace(w.ctx, eve.Actor, s.ID))
	w.fails(db.ErrNotFound, w.d.LeaveVaultSpace(w.ctx, eve.Actor, s.ID))

	stake, err := w.d.GetVaultStake(w.ctx, tom.Actor.ID)
	w.ok(err)
	if *stake != (db.VaultStake{OnlyMember: 1}) {
		t.Fatalf("%+v", stake)
	}
	if stake, err = w.d.GetVaultStake(w.ctx, mia.Actor.ID); err != nil || *stake != (db.VaultStake{OnlyManager: 1}) {
		t.Fatalf("%+v, %v", stake, err)
	}
	w.ok(w.d.DeletePerson(w.ctx, w.owner, tom.Actor.ID, db.Heir{}))
	if n := value[int](w, `SELECT count(*) FROM vault_spaces`); n != 1 {
		t.Fatalf("%d spaces: the one only Tom could open has to go", n)
	}
	if n := value[int](w, `SELECT count(*) FROM blobs`); n != 0 {
		t.Fatalf("%d blobs", n)
	}
	for range 2 { // told once, although three people went
		due, err := w.d.VaultRenewals(w.ctx)
		w.ok(err)
		if len(due) == 1 && due[0] == mia.Actor.ID {
			continue
		}
		if len(due) != 0 {
			t.Fatalf("%v", due)
		}
	}

	// The next statement has to say goodbye to both.
	_, err = w.d.ChangeVaultMembers(w.ctx, mia.Actor, s.ID, spaceChange(s.Change(mia.Person, true, eve.Out())))
	w.fails(db.ErrMembersGone, err)
	if got, err := w.d.OpenVaultSpace(w.ctx, mia.Actor, s.ID, 0); err != nil || got.Space.RenewSince == nil || len(got.Members) != 2 {
		t.Fatalf("%+v, %v", got, err)
	}
	// Writing goes on meanwhile.
	w.writes(&s, mia, []spacetest.Put{s.Item(uuid.New())})
	goodbye := s.Change(mia.Person, true, eve.Out(), tom.Out())
	got, err := w.d.ChangeVaultMembers(w.ctx, mia.Actor, s.ID, spaceChange(goodbye))
	w.ok(err)
	if len(got.Added)+len(got.Removed) != 0 {
		t.Fatalf("they went before: %+v", got)
	}
	s = goodbye.Next
	if got := w.sees(s, sam); got.Space.RenewSince != nil {
		t.Fatal("the new key is there")
	}
	want := []string{"created", "member_added", "member_added", "member_added", "member_left", "member_gone", "opened", "changed", "key_renewed", "opened"}
	h := w.history(s, mia)
	slices.Sort(want)
	slices.Sort(h)
	if !slices.Equal(h, want) {
		t.Fatalf("history %v\nwant    %v", h, want)
	}

	// Start over: the keys of the old Vault are gone, so are the spaces.
	first := dbtest.Password()
	w.ok(w.d.ResetPassword(w.ctx, w.owner, sam.Actor.ID, first, time.Hour))
	w.ok(w.d.SetOwnPassword(w.ctx, sam.Actor, first.Hash, dbtest.Password(), dbtest.Key(), true))
	if list, err := w.d.ListVaultSpaces(w.ctx, sam.Actor.ID); err != nil || len(list) != 0 {
		t.Fatalf("%v, %v", list, err)
	}
	_, err = w.d.GetVaultIdentity(w.ctx, sam.Actor.ID)
	w.fails(db.ErrNotFound, err)
	w.consistent()
}

func TestConfidentialSpaceIsDeleted(t *testing.T) {
	w := newWorld(t)
	mia, tom := w.insider(w.member("mia")), w.insider(w.member("tom"))
	s := w.confidential(mia, tom.In(viewer))
	w.writes(&s, mia, []spacetest.Put{s.Item(uuid.New(), w.sent(s, mia, "gone")), s.Item(uuid.New())})
	w.sent(s, mia, "not used yet")
	others, err := w.d.DeleteVaultSpace(w.ctx, mia.Actor, s.ID)
	w.ok(err)
	if len(others) != 1 || others[0] != tom.Actor.ID {
		t.Fatalf("%v", others)
	}
	for _, table := range []string{"spaces", "space_log", "space_epochs", "space_members", "space_items", "space_gone", "space_contents", "space_uploads", "space_upload_chunks", "space_events"} {
		if n := value[int](w, `SELECT count(*) FROM vault_`+table); n != 0 {
			t.Errorf("%d rows in vault_%s", n, table)
		}
	}
	if n := value[int](w, `SELECT count(*) FROM blob_deletions`); n != 2 {
		t.Errorf("%d contents wait for their removal", n)
	}
	e := w.logged("confidential.space_deleted", 1)
	if e.TargetID != s.ID.String() || text(e.Details) != `{"bytes":4,"items":2,"members":2}` {
		t.Errorf("%s %s", e.TargetID, e.Details)
	}
	w.consistent()

	// Nobody can manage any number of them.
	for range 3 {
		w.confidential(tom)
	}
	c := spacetest.NewSpace()
	_, err = w.d.CreateVaultSpace(w.ctx, tom.Actor, c.ID, spaceChange(c.Change(tom.Person, true, tom.In(manager))), 3)
	w.fails(db.ErrTooMany, err)
	_, err = w.d.CreateVaultSpace(w.ctx, w.member("nobody"), c.ID, spaceChange(c.Change(tom.Person, true, tom.In(manager))), 3)
	w.fails(db.ErrNoVault, err)
}

func TestConfidentialHistory(t *testing.T) {
	w := newWorld(t)
	mia, tom := w.insider(w.member("mia")), w.insider(w.member("tom"))
	s := w.confidential(mia, tom.In(viewer))
	content := w.sent(s, mia, "read me")
	c := spaceCommit(s, s.Commit(mia.Person, []spacetest.Put{s.Item(uuid.New(), content)}, nil, false))
	c.NoteEnc = ptr("2.note")
	w.ok(w.d.CommitVaultSpace(w.ctx, mia.Actor, s.ID, c, mostItems))
	for range 3 { // once in five minutes, for each person and content
		_, _, err := w.d.OpenVaultContent(w.ctx, tom.Actor, s.ID, content)
		w.ok(err)
	}
	list, err := w.d.VaultSpaceHistory(w.ctx, mia.Actor, s.ID, 0, 100)
	w.ok(err)
	said := ""
	for _, e := range list {
		note := ""
		if e.NoteEnc != nil {
			note = " " + *e.NoteEnc
		}
		said += fmt.Sprintf("%s by %s: %s %v%s\n", e.Kind, e.Actor, e.Person, e.Details, note)
	}
	want := "read by Tom Example:  map[]\nchanged by Mia Example:  map[added:1 changed:0 deleted:0] 2.note\n" +
		"member_added by Mia Example: Tom Example map[role:viewer]\ncreated by Mia Example:  map[]\n"
	if said != want || *list[0].ContentID != content {
		t.Fatalf("history:\n%s\nwant:\n%s", said, want)
	}
	next, err := w.d.VaultSpaceHistory(w.ctx, mia.Actor, s.ID, list[1].ID, 1)
	w.ok(err)
	if len(next) != 1 || next[0].Kind != "member_added" {
		t.Fatalf("%+v", next)
	}
	news, err := w.d.VaultSpaceDiffers(w.ctx, tom.Actor, s.ID, "contents")
	w.ok(err)
	again, err := w.d.VaultSpaceDiffers(w.ctx, tom.Actor, s.ID, "contents")
	w.ok(err)
	if !news || again {
		t.Fatalf("%v, %v", news, again)
	}
	w.logged("confidential.integrity_alert", 1)

	// What they did stays on record when their account goes, by name.
	w.ok(w.d.DeletePerson(w.ctx, w.owner, tom.Actor.ID, db.Heir{}))
	if list, err = w.d.VaultSpaceHistory(w.ctx, mia.Actor, s.ID, 0, 1); err != nil || list[0].Kind != "member_gone" || list[0].Person != "Tom Example" {
		t.Fatalf("%+v, %v", list, err)
	}
	w.policy(func(p *company.Policy) { p.AuditKeepDays = ptr(90) })
	w.exec(`UPDATE vault_space_events SET at = now() - interval '100 days' WHERE kind <> 'read'`)
	w.ok(w.d.TidyVaultSpaces(w.ctx))
	if h := w.history(s, mia); !slices.Equal(h, []string{"read"}) {
		t.Fatalf("%v", h)
	}
}

func TestInVaultSpace(t *testing.T) {
	w := newWorld(t)
	mia, tom := w.insider(w.member("mia")), w.insider(w.member("tom"))
	s := w.confidential(mia, tom.In(viewer))
	in := func() bool {
		t.Helper()
		var session uuid.UUID
		if err := w.d.Pool.QueryRow(w.ctx, `SELECT id FROM vault_sessions WHERE user_id = $1`, tom.Actor.ID).Scan(&session); err != nil {
			return false
		}
		ok, err := w.d.InVaultSpace(w.ctx, tom.Actor.ID, s.ID, session)
		w.ok(err)
		return ok
	}
	if !in() {
		t.Fatal("their Vault is open and they are in the space")
	}
	w.exec(`UPDATE vault_sessions SET last_used_at = now() - interval '6 minutes' WHERE user_id = $1`, tom.Actor.ID)
	if in() {
		t.Fatal("their Vault locked itself")
	}
	w.exec(`UPDATE vault_sessions SET last_used_at = now() WHERE user_id = $1`, tom.Actor.ID)
	w.says(&s, mia, true, tom.Out())
	if in() {
		t.Fatal("they were taken out")
	}
}

// Whatever happens at the same moment: one change wins, the other hears about
// it, and nothing is left without an owner.
func TestConfidentialAtOnce(t *testing.T) {
	w := newWorld(t)
	mia, tom := w.insider(w.member("mia")), w.insider(w.member("tom"))
	s := w.confidential(mia, tom.In(manager))
	both := func(a, b func() error) (failed []error) {
		var wg sync.WaitGroup
		out := make([]error, 2)
		for i, f := range []func() error{a, b} {
			wg.Go(func() { out[i] = f() })
		}
		wg.Wait()
		for _, err := range out {
			if err != nil {
				failed = append(failed, err)
			}
		}
		return failed
	}
	for range 10 {
		a, b := s.Commit(mia.Person, []spacetest.Put{s.Item(uuid.New())}, nil, false), s.Commit(tom.Person, []spacetest.Put{s.Item(uuid.New())}, nil, false)
		failed := both(func() error { return w.d.CommitVaultSpace(w.ctx, mia.Actor, s.ID, spaceCommit(s, a), mostItems) },
			func() error { return w.d.CommitVaultSpace(w.ctx, tom.Actor, s.ID, spaceCommit(s, b), mostItems) })
		if len(failed) != 1 || !errors.Is(failed[0], db.ErrVaultStale) {
			t.Fatalf("%v", failed)
		}
		if value[uuid.UUID](w, `SELECT state_by FROM vault_spaces WHERE id = $1`, s.ID) == mia.Actor.ID {
			s = a.Next
		} else {
			s = b.Next
		}
		w.sees(s, mia)
	}
	// Two managers take each other out: only one can be right.
	failed := both(func() error {
		_, err := w.d.ChangeVaultMembers(w.ctx, mia.Actor, s.ID, spaceChange(s.Change(mia.Person, true, tom.Out())))
		return err
	}, func() error {
		_, err := w.d.ChangeVaultMembers(w.ctx, tom.Actor, s.ID, spaceChange(s.Change(tom.Person, true, mia.Out())))
		return err
	})
	if len(failed) != 1 || !errors.Is(failed[0], db.ErrNotFound) {
		t.Fatalf("%v", failed)
	}
	// The last two members of several spaces lose their accounts at once.
	for range 5 {
		a, b := w.insider(w.member("a"+uuid.NewString()[:8])), w.insider(w.member("b"+uuid.NewString()[:8]))
		for range 3 {
			w.confidential(a, b.In(manager))
			w.confidential(b, a.In(viewer))
		}
		if failed := both(func() error { return w.d.DeletePerson(w.ctx, w.owner, a.Actor.ID, db.Heir{}) },
			func() error { return w.d.DeletePerson(w.ctx, w.owner, b.Actor.ID, db.Heir{}) }); len(failed) != 0 {
			t.Fatalf("%v", failed)
		}
	}
	if n := value[int](w, `SELECT count(*) FROM vault_spaces`); n != 1 {
		t.Fatalf("%d spaces are left, want the one of Mia or Tom", n)
	}
	w.consistent()
}

// Everybody locks in the same order, so nobody waits for somebody who waits
// for them. Postgres would end one of the two after a second.
func TestConfidentialLockOrder(t *testing.T) {
	w := newWorld(t)
	mia, tom := w.insider(w.member("mia")), w.insider(w.member("tom"))
	s := w.confidential(mia, tom.In(viewer))
	tx, err := w.d.Pool.Begin(w.ctx)
	w.ok(err)
	defer tx.Rollback(w.ctx)
	do := func(sql string, args ...any) {
		t.Helper()
		if _, err := tx.Exec(w.ctx, sql, args...); err != nil {
			t.Fatalf("%s: %v", sql, err)
		}
	}
	// Somebody holds the space and is about to take Tom out. He opens it now.
	do(`SET LOCAL lock_timeout = '2s'`)
	do(`SELECT 1 FROM vault_spaces WHERE id = $1 FOR UPDATE`, s.ID)
	opened := make(chan error, 1)
	go func() {
		_, err := w.d.OpenVaultSpace(w.ctx, tom.Actor, s.ID, 0)
		opened <- err
	}()
	for value[int](w, `SELECT count(*) FROM pg_stat_activity WHERE datname = current_database() AND wait_event_type = 'Lock'`) == 0 {
		time.Sleep(10 * time.Millisecond)
	}
	do(`DELETE FROM vault_space_members WHERE space_id = $1 AND user_id = $2`, s.ID, tom.Actor.ID)
	// Mia makes a space while somebody else takes her into theirs.
	do(`SELECT 1 FROM vault_identities WHERE user_id = $1 FOR KEY SHARE`, mia.Actor.ID)
	w.confidential(mia)
	w.ok(tx.Commit(w.ctx))
	w.ok(<-opened)
}

// The counters are right again after somebody changed them.
func TestConfidentialUsageIsCorrected(t *testing.T) {
	w := newWorld(t)
	mia := w.insider(w.member("mia"))
	s := w.confidential(mia)
	w.writes(&s, mia, []spacetest.Put{s.Item(uuid.New(), w.sent(s, mia, "12345"))})
	w.exec(`UPDATE vault_spaces SET used_bytes = 99, reserved_bytes = 7`)
	wrong, err := w.d.CheckUsage(w.ctx)
	w.ok(err)
	if got := w.sees(s, mia).Space; wrong != 1 || got.UsedBytes != 5 || got.ReservedBytes != 0 {
		t.Fatalf("%d wrong, %+v", wrong, got)
	}
	w.consistent()
}
