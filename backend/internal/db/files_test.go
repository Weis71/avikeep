package db_test

import (
	"fmt"
	"io"
	"strings"
	"sync"
	"testing"

	"github.com/google/uuid"

	"avikeep/internal/blob"
	"avikeep/internal/company"
	"avikeep/internal/db"
	"avikeep/internal/dbtest"
)

// role is what somebody may do with an item, 0 when it is hidden from them.
func (w *world) role(who db.Actor, id uuid.UUID) int {
	w.Helper()
	it, err := w.d.GetItem(w.ctx, who, id)
	if err != nil {
		w.fails(db.ErrNotFound, err)
		return 0
	}
	return it.Role()
}

func (w *world) policy(change func(*company.Policy)) {
	w.Helper()
	c, err := w.d.GetCompany(w.ctx)
	w.ok(err)
	change(&c.Policy)
	_, err = w.d.UpdatePolicy(w.ctx, w.owner, c.Policy)
	w.ok(err)
}

// names lists what is in a folder.
func (w *world) names(who db.Actor, space uuid.UUID, parent *uuid.UUID) string {
	w.Helper()
	l, err := w.d.List(w.ctx, who, space, parent, "", 100, 0)
	w.ok(err)
	out := []string{}
	for _, it := range l.Items {
		out = append(out, it.Name)
	}
	return strings.Join(out, ", ")
}

// again uploads the next version of a file.
func (w *world) again(who db.Actor, space uuid.UUID, parent *uuid.UUID, name, content string) *db.Item {
	w.Helper()
	it, err := dbtest.TryUpload(w.d, w.blobs, who, db.NewUpload{Space: space, Parent: parent, Name: name, Conflict: db.NewVersion}, content)
	w.ok(err)
	return it
}

func (w *world) read(b blob.Info) string {
	w.Helper()
	r, err := w.blobs.Open(w.ctx, b)
	w.ok(err)
	content, err := io.ReadAll(r)
	w.ok(err)
	return string(content)
}

func TestAccessComesFromAbove(t *testing.T) {
	w := newWorld(t)
	mia, tom, ann, eve := w.member("mia"), w.member("tom"), w.member("ann"), w.member("eve")
	home := w.personal(mia)
	docs := w.folder(mia, home, nil, "Docs")
	deep := w.folder(mia, home, &docs.ID, "Deep")
	file := w.upload(mia, home, &deep.ID, "a.txt", "hello")
	beside := w.upload(mia, home, &docs.ID, "b.txt", "world")

	group, err := w.d.CreateGroup(w.ctx, w.owner, "Staff", "")
	w.ok(err)
	w.ok(w.d.SetGroupMember(w.ctx, w.owner, group, ann.ID, true))
	w.grant(mia, home, &docs.ID, tom, db.RoleView)
	w.grant(mia, home, &file.ID, tom, db.RoleEdit)
	set := func(item uuid.UUID, p db.Principal, role int) {
		_, err := w.d.SetGrant(w.ctx, mia, db.GrantTarget{Space: home, Item: &item}, p, role)
		w.ok(err)
	}
	set(deep.ID, db.Principal{GroupID: &group}, db.RoleManage)
	expect := func(when string, who db.Actor, want [4]int) {
		t.Helper()
		got := [4]int{w.role(who, docs.ID), w.role(who, deep.ID), w.role(who, file.ID), w.role(who, beside.ID)}
		if got != want {
			t.Errorf("%s: %s has %v, want %v (docs, deep, a, b)", when, who.Email, got, want)
		}
	}
	expect("at first", mia, [4]int{3, 3, 3, 3})
	expect("at first", tom, [4]int{1, 1, 2, 1}) // the higher one counts
	expect("at first", ann, [4]int{0, 3, 3, 0}) // through the group, and nothing above
	expect("at first", eve, [4]int{})
	expect("at first", w.owner, [4]int{}) // an administrator has no key to it by themselves
	set(beside.ID, db.Principal{}, db.RoleView)
	expect("for everybody", eve, [4]int{0, 0, 0, 1})
	w.ok(w.d.SetGroupMember(w.ctx, w.owner, group, ann.ID, false))
	expect("out of the group", ann, [4]int{0, 0, 0, 1})
	if err := w.d.SetGroupMember(w.ctx, w.owner, group, ann.ID, false); err != nil {
		t.Error(err)
	}
	w.logged("group.member_removed", 1)

	// The role decides what works; what is hidden is "not found".
	for _, c := range []struct {
		what string
		who  db.Actor
		do   func(db.Actor) error
		want error
	}{
		{"rename", tom, func(a db.Actor) error { return w.d.RenameItem(w.ctx, a, beside.ID, "x") }, db.ErrReadOnly},
		{"rename", ann, func(a db.Actor) error { return w.d.RenameItem(w.ctx, a, deep.ID, "x") }, db.ErrNotFound},
		{"share", tom, func(a db.Actor) error {
			_, err := w.d.SetGrant(w.ctx, a, db.GrantTarget{Item: &file.ID}, db.Principal{UserID: &eve.ID}, 1)
			return err
		}, db.ErrReadOnly},
		{"make a folder", tom, func(a db.Actor) error {
			_, err := w.d.CreateFolder(w.ctx, a, home, &docs.ID, "x", db.Ask)
			return err
		}, db.ErrReadOnly},
		{"make a folder at the top", tom, func(a db.Actor) error {
			_, err := w.d.CreateFolder(w.ctx, a, home, nil, "x", db.Ask)
			return err
		}, db.ErrNotFound},
		{"list the top", tom, func(a db.Actor) error { _, err := w.d.List(w.ctx, a, home, nil, "", 9, 0); return err }, db.ErrNotFound},
		{"open the space", tom, func(a db.Actor) error { _, err := w.d.GetSpace(w.ctx, a, home); return err }, db.ErrNotFound},
		// Editing a file is not taking it out of its folder.
		{"trash", tom, func(a db.Actor) error { _, err := w.d.TrashItems(w.ctx, a, []uuid.UUID{file.ID}); return err }, db.ErrReadOnly},
		{"move", tom, func(a db.Actor) error {
			return w.d.MoveItems(w.ctx, a, []uuid.UUID{file.ID}, w.personal(tom), nil, db.Rename)
		}, db.ErrReadOnly},
		{"rename their file", tom, func(a db.Actor) error { return w.d.RenameItem(w.ctx, a, file.ID, "tom.txt") }, nil},
		{"copy", tom, func(a db.Actor) error {
			_, err := w.d.CopyItems(w.ctx, a, []uuid.UUID{docs.ID}, w.personal(tom), nil)
			return err
		}, nil},
	} {
		if err := c.do(c.who); err != c.want {
			t.Errorf("%s by %s: %v, want %v", c.what, c.who.Email, err, c.want)
		}
	}
	// What was shared shows up with the topmost place only, and the way to it
	// ends where the person's access does.
	shared, err := w.d.SharedWithMe(w.ctx, tom, 10)
	w.ok(err)
	if len(shared) != 1 && shared[0].ID != docs.ID {
		t.Errorf("shared with tom: %+v", shared)
	}
	l, err := w.d.List(w.ctx, tom, uuid.Nil, &deep.ID, "", 10, 0)
	w.ok(err)
	if len(l.Crumbs) != 2 || l.Items[0].Role() != db.RoleEdit || l.Items[0].ID != file.ID || l.Folder.Role() != db.RoleView {
		t.Errorf("got %+v", l)
	}
	if mine, err := w.d.SharedByMe(w.ctx, mia, 10); err != nil || len(mine) != 4 {
		t.Errorf("shared by mia: %d, %v", len(mine), err)
	}
	w.consistent()
}

func TestWhoGetsIntoTeamFolders(t *testing.T) {
	w := newWorld(t)
	mia, tom, admin, auditor := w.member("mia"), w.member("tom"), w.person(company.Admin, "ada"), w.person(company.Auditor, "axel")
	team := w.team("Marketing", mia)
	whole := db.GrantTarget{Space: team}
	// The manager and administrators decide; the latter without opening it,
	// and not for themselves.
	w.grant(mia, team, nil, tom, db.RoleView)
	_, err := w.d.SetGrant(w.ctx, tom, whole, db.Principal{UserID: &tom.ID}, db.RoleManage)
	w.fails(db.ErrReadOnly, err)
	_, err = w.d.SetGrant(w.ctx, admin, whole, db.Principal{UserID: &admin.ID}, db.RoleView)
	w.fails(db.ErrNotAllowed, err)
	added, err := w.d.SetGrant(w.ctx, admin, whole, db.Principal{UserID: &tom.ID}, db.RoleEdit)
	w.ok(err)
	if added {
		t.Error("tom had access before")
	}
	if e := w.logged("access.changed", 1); e.ActorEmail != admin.Email || e.TargetLabel != "Marketing" {
		t.Errorf("got %+v", e)
	}
	_, err = w.d.GetSpace(w.ctx, admin, team)
	w.fails(db.ErrNotFound, err)
	_, err = w.d.SetGrant(w.ctx, auditor, whole, db.Principal{UserID: &tom.ID}, db.RoleView)
	w.fails(db.ErrNotFound, err)
	_, list, err := w.d.ListGrants(w.ctx, auditor, whole)
	w.ok(err)
	if len(list) != 2 || list[0].Email != mia.Email || list[1].Role != db.RoleEdit {
		t.Errorf("got %+v", list)
	}
	// An item inside is not theirs to share, and a personal space never is.
	f := w.folder(mia, team, nil, "F")
	_, err = w.d.SetGrant(w.ctx, admin, db.GrantTarget{Item: &f.ID}, db.Principal{UserID: &tom.ID}, 1)
	w.fails(db.ErrNotFound, err)
	_, err = w.d.SetGrant(w.ctx, admin, db.GrantTarget{Space: w.personal(mia)}, db.Principal{UserID: &tom.ID}, 1)
	w.fails(db.ErrNotFound, err)
	_, err = w.d.SetGrant(w.ctx, mia, db.GrantTarget{Space: w.personal(mia)}, db.Principal{UserID: &tom.ID}, 1)
	w.fails(db.ErrPersonalWhole, err)
	// Leaving is always possible, taking others out is not.
	w.fails(db.ErrReadOnly, w.d.RemoveGrant(w.ctx, tom, list[0].ID))
	w.ok(w.d.RemoveGrant(w.ctx, tom, list[1].ID))
	w.fails(db.ErrNotFound, w.d.RemoveGrant(w.ctx, tom, list[0].ID))
	w.ok(w.d.RemoveGrant(w.ctx, admin, list[0].ID))
	// Without any manager the company still has it.
	w.ok(w.d.SuspendPerson(w.ctx, w.owner, tom.ID, ""))
	_, err = w.d.SetGrant(w.ctx, admin, whole, db.Principal{UserID: &tom.ID}, db.RoleManage)
	w.fails(db.ErrNotFound, err) // no longer here
	_, err = w.d.CreateTeamFolder(w.ctx, admin, db.NewTeamFolder{Name: "marketing"})
	w.fails(db.ErrNameTaken, err)
	w.fails(db.ErrConfirm, w.d.DeleteTeamFolder(w.ctx, admin, team, "marketing"))
	w.fails(db.ErrNotAllowed, w.d.DeleteTeamFolder(w.ctx, admin, w.personal(mia), ""))
	w.ok(w.d.DeleteTeamFolder(w.ctx, admin, team, "Marketing"))
	w.consistent()
}

func TestItemNames(t *testing.T) {
	t.Parallel()
	for in, want := range map[string]string{
		"a.txt": "a.txt", "  a b  ": "a b", "cafe\u0301": "café", ".hidden": ".hidden", "...": "...",
		"": "", " ": "", ".": "", "..": "", "a/b": "", `a\b`: "", "a\x00": "", "a\nb": "", "\u202egpj.exe": "", "\xff": "",
		strings.Repeat("ä", 255): strings.Repeat("ä", 255), strings.Repeat("a", 256): "", strings.Repeat("😀", 255): strings.Repeat("😀", 255),
	} {
		got, err := db.CleanItemName(in)
		if got != want || (err == nil) != (want != "") {
			t.Errorf("%q: %q, %v", in, got, err)
		}
	}
}

func TestTakenNames(t *testing.T) {
	w := newWorld(t)
	mia := w.member("mia")
	home := w.personal(mia)
	w.folder(mia, home, nil, "Plan")
	try := func(name, conflict string) (*db.Item, error) {
		return w.d.CreateFolder(w.ctx, mia, home, nil, name, conflict)
	}
	_, err := try("PLAN", db.Ask)
	w.fails(db.ErrNameTaken, err)
	merged, err := try("plan", db.Merge)
	w.ok(err)
	if merged.Name != "Plan" {
		t.Errorf("got %q", merged.Name)
	}
	w.upload(mia, home, nil, "notes.tar.gz", "1")
	for _, c := range [][3]string{{"plan", db.Rename, "plan (2)"}, {"notes.tar.gz", db.Merge, "notes.tar.gz (2)"}} {
		it, err := try(c[0], c[1])
		w.ok(err)
		if it.Name != c[2] {
			t.Errorf("%s: got %q, want %q", c[0], it.Name, c[2])
		}
	}
	for i, want := range []string{"notes.tar (2).gz", "notes.tar (3).gz"} {
		it, err := dbtest.TryUpload(w.d, w.blobs, mia, db.NewUpload{Space: home, Name: "Notes.tar.gz", Conflict: db.Rename}, text(i))
		w.ok(err)
		if !strings.EqualFold(it.Name, want) {
			t.Errorf("got %q, want %q", it.Name, want)
		}
	}
	// A name of full length still gets its number and stays a valid name.
	long := strings.Repeat("ß", 250) + ".pdf"
	w.upload(mia, home, nil, long, "1")
	it, err := dbtest.TryUpload(w.d, w.blobs, mia, db.NewUpload{Space: home, Name: long, Conflict: db.Rename}, "2")
	w.ok(err)
	if !strings.HasSuffix(it.Name, " (2).pdf") || len([]rune(it.Name)) != 255 {
		t.Errorf("got %q", it.Name)
	}
	_, err = try("a/b", db.Ask)
	w.fails(db.ErrBadName, err)
	// Many at once: every one gets its own.
	var wg sync.WaitGroup
	for range 12 {
		wg.Go(func() {
			if _, err := try("Same", db.Rename); err != nil {
				t.Error(err)
			}
		})
	}
	wg.Wait()
	if n := value[int](w, `SELECT count(DISTINCT lower(name)) FROM items WHERE name LIKE 'Same%'`); n != 12 {
		t.Errorf("%d names", n)
	}
	w.consistent()
}

func TestListing(t *testing.T) {
	w := newWorld(t)
	mia := w.member("mia")
	home := w.personal(mia)
	for i, n := range []string{"b", "A", "c"} {
		w.upload(mia, home, nil, n, strings.Repeat("x", 3-i))
	}
	w.folder(mia, home, nil, "Z")
	for sort, want := range map[string]string{"": "Z, A, b, c", "-name": "Z, c, b, A", "size": "Z, c, A, b", "-size": "Z, b, A, c", "nonsense; DROP TABLE items": "Z, A, b, c"} {
		l, err := w.d.List(w.ctx, mia, home, nil, sort, 10, 0)
		w.ok(err)
		got := []string{}
		for _, it := range l.Items {
			got = append(got, it.Name)
		}
		if strings.Join(got, ", ") != want || l.More {
			t.Errorf("%q: %v, want %s", sort, got, want)
		}
	}
	l, err := w.d.List(w.ctx, mia, home, nil, "", 2, 1)
	w.ok(err)
	if len(l.Items) != 2 || !l.More || l.Items[0].Name != "A" {
		t.Errorf("got %+v", l.Items)
	}
}

func TestMoving(t *testing.T) {
	w := newWorld(t)
	mia, tom := w.member("mia"), w.member("tom")
	home, team := w.personal(mia), w.team("Team", mia)
	a := w.folder(mia, home, nil, "A")
	b := w.folder(mia, home, &a.ID, "B")
	c := w.folder(mia, home, &b.ID, "C")
	file := w.upload(mia, home, &c.ID, "f.txt", "12345")
	w.again(mia, home, &c.ID, "f.txt", "1234567")
	other := w.folder(mia, home, nil, "Other")
	move := func(id uuid.UUID, space uuid.UUID, to *uuid.UUID, conflict string) error {
		return w.d.MoveItems(w.ctx, mia, []uuid.UUID{id}, space, to, conflict)
	}
	w.fails(db.ErrBadPlace, move(a.ID, home, &c.ID, db.Ask))
	w.fails(db.ErrBadPlace, move(a.ID, home, &a.ID, db.Ask))
	w.fails(db.ErrBadPlace, move(a.ID, home, &file.ID, db.Ask))
	w.fails(db.ErrBadPlace, move(other.ID, team, &a.ID, db.Ask)) // the folder is in another space
	w.ok(move(b.ID, home, &other.ID, db.Ask))
	it, err := w.d.GetItem(w.ctx, mia, file.ID)
	w.ok(err)
	if len(it.Ancestors) != 3 || it.Ancestors[0] != other.ID || it.Ancestors[2] != c.ID {
		t.Errorf("ancestors %v", it.Ancestors)
	}
	w.folder(mia, home, nil, "c")
	w.fails(db.ErrNameTaken, move(c.ID, home, nil, db.Ask))
	w.ok(move(c.ID, home, nil, db.Rename))
	w.ok(move(c.ID, home, nil, db.Ask)) // already there: nothing happens
	if got := w.names(mia, home, nil); got != "A, c, C (2), Other" {
		t.Errorf("got %s", got)
	}

	// To another space: the grants and links on the way end, usage follows.
	w.grant(mia, home, &file.ID, tom, db.RoleView)
	_, err = w.d.CreateLink(w.ctx, mia, file.ID, "token", db.LinkSettings{MayDownload: true})
	w.ok(err)
	w.ok(w.d.ChangeSpace(w.ctx, w.owner, team, db.SpaceChange{Quota: ptr(ptr(int64(11)))}))
	w.fails(db.ErrQuota, move(c.ID, team, nil, db.Ask))
	if w.role(tom, file.ID) != db.RoleView {
		t.Error("a refused move ended the access")
	}
	w.ok(w.d.ChangeSpace(w.ctx, w.owner, team, db.SpaceChange{Quota: ptr(ptr(int64(12)))}))
	w.ok(move(c.ID, team, nil, db.Ask))
	if w.role(tom, file.ID) != 0 || value[int](w, `SELECT count(*) FROM links`) != 0 {
		t.Error("the old access goes on in the new space")
	}
	s, err := w.d.GetSpace(w.ctx, mia, team)
	w.ok(err)
	if s.UsedBytes != 12 {
		t.Errorf("%d bytes used", s.UsedBytes)
	}
	// All or nothing.
	x, y := w.folder(mia, home, nil, "X"), w.folder(mia, home, nil, "Y")
	w.fails(db.ErrNotFound, w.d.MoveItems(w.ctx, mia, []uuid.UUID{x.ID, uuid.New()}, home, &y.ID, db.Ask))
	if got := w.names(mia, home, &y.ID); got != "" {
		t.Errorf("half of the move happened: %s", got)
	}
	// Two moves that would build a circle.
	for range 5 {
		var wg sync.WaitGroup
		wg.Go(func() { _ = move(x.ID, home, &y.ID, db.Ask) })
		wg.Go(func() { _ = move(y.ID, home, &x.ID, db.Ask) })
		wg.Wait()
		w.consistent()
		_ = move(x.ID, home, nil, db.Ask)
		_ = move(y.ID, home, nil, db.Ask)
	}
	// Depth.
	parent := (*uuid.UUID)(nil)
	for i := range db.MaxDepth {
		parent = &w.folder(mia, home, parent, text(i)).ID
	}
	_, err = w.d.CreateFolder(w.ctx, mia, home, parent, "too deep", db.Ask)
	w.ok(err) // it has MaxDepth folders above it
	deepest, err := w.d.List(w.ctx, mia, home, parent, "", 1, 0)
	w.ok(err)
	_, err = w.d.CreateFolder(w.ctx, mia, home, &deepest.Items[0].ID, "deeper", db.Ask)
	w.fails(db.ErrTooMany, err)
	w.fails(db.ErrTooMany, move(other.ID, home, &deepest.Items[0].ID, db.Ask))
	w.consistent()
}

func TestCopying(t *testing.T) {
	w := newWorld(t)
	mia, tom := w.member("mia"), w.member("tom")
	home := w.personal(mia)
	docs := w.folder(mia, home, nil, "Docs")
	sub := w.folder(mia, home, &docs.ID, "Sub")
	file := w.upload(mia, home, &sub.ID, "f.txt", "hello")
	w.again(mia, home, &sub.ID, "f.txt", "hello again")
	w.grant(mia, home, &docs.ID, tom, db.RoleView)
	w.fails(db.ErrBadPlace, copyErr(w.d.CopyItems(w.ctx, mia, []uuid.UUID{docs.ID}, home, &sub.ID)))
	ids, err := w.d.CopyItems(w.ctx, tom, []uuid.UUID{docs.ID, file.ID}, w.personal(tom), nil)
	w.ok(err)
	again, err := w.d.CopyItems(w.ctx, mia, []uuid.UUID{docs.ID}, home, nil)
	w.ok(err)
	if it, err := w.d.GetItem(w.ctx, mia, again[0]); err != nil || it.Name != "Docs (2)" || it.Shared {
		t.Errorf("got %+v, %v", it, err)
	}
	if w.role(tom, again[0]) != 0 {
		t.Error("the copy is shared like the original")
	}
	if n := value[int](w, `SELECT count(*) FROM blobs`); n != 2 {
		t.Errorf("%d blobs for two contents", n)
	}
	// The original goes, the copy stays readable.
	w.trash(mia, docs.ID, again[0])
	_, err = w.d.EmptyTrash(w.ctx, mia, home)
	w.ok(err)
	it, b, err := w.d.OpenFile(w.ctx, tom, ids[1], db.Viewed)
	w.ok(err)
	if w.read(b) != "hello again" || it.Version != 1 || *it.CreatedBy != tom.ID {
		t.Errorf("got %+v", it)
	}
	if n := value[int](w, `SELECT count(*) FROM blobs`); n != 1 {
		t.Errorf("%d blobs, want the one tom still has", n)
	}
	w.ok(w.d.ChangeSpace(w.ctx, w.owner, w.personal(tom), db.SpaceChange{Quota: ptr(ptr(int64(30)))}))
	w.fails(db.ErrQuota, copyErr(w.d.CopyItems(w.ctx, tom, ids[1:], w.personal(tom), nil)))
	w.consistent()
}

func copyErr(_ []uuid.UUID, err error) error { return err }

func TestTrash(t *testing.T) {
	w := newWorld(t)
	mia, tom, ann := w.member("mia"), w.member("tom"), w.member("ann")
	team := w.team("Team", mia)
	docs := w.folder(mia, team, nil, "Docs")
	sub := w.folder(mia, team, &docs.ID, "Sub")
	f1 := w.upload(mia, team, &sub.ID, "1.txt", "one")
	f2 := w.upload(mia, team, &docs.ID, "2.txt", "two!")
	w.grant(mia, team, &docs.ID, tom, db.RoleEdit)
	w.grant(mia, team, &docs.ID, ann, db.RoleView)
	entries := func(who db.Actor) []db.Trashed {
		t.Helper()
		l, err := w.d.ListTrash(w.ctx, who, team, 50, 0)
		w.ok(err)
		return l
	}
	// First a file inside, then the folder around it: two entries.
	inside, around := w.trash(tom, f1.ID), w.trash(mia, docs.ID)
	list := entries(mia)
	if len(list) != 2 || list[0].Name != "Docs" || list[0].Items != 3 || list[0].Size != 4 || list[1].Path != "Docs / Sub" || list[1].DeletedBy != "Tom Example" {
		t.Fatalf("got %+v", list)
	}
	if list[0].ID != around[0] || list[1].ID != inside[0] {
		t.Errorf("the answers name %v and %v", around, inside)
	}
	if len(entries(ann)) != 0 {
		t.Error("somebody who may only look sees the trash")
	}
	if got := entries(tom); len(got) != 1 { // docs itself was at the top, where tom may do nothing
		t.Errorf("tom sees %+v", got)
	}
	_, err := w.d.GetItem(w.ctx, mia, f2.ID)
	w.fails(db.ErrNotFound, err)
	if found, err := w.d.Search(w.ctx, mia, "2.txt", "", nil, 5, 0); err != nil || len(found) != 0 {
		t.Errorf("deleted things are found: %v, %v", found, err)
	}
	// Its folder is in the trash, and tom may not put it at the top.
	w.fails(db.ErrFolderGone, w.d.RestoreTrash(w.ctx, tom, []uuid.UUID{list[1].ID}))
	w.fails(db.ErrNotFound, w.d.RestoreTrash(w.ctx, tom, []uuid.UUID{list[0].ID}))
	w.fails(db.ErrReadOnly, w.d.PurgeTrash(w.ctx, tom, []uuid.UUID{list[1].ID}))
	// Both together: the folder first, then the file goes back into it.
	w.folder(mia, team, nil, "docs")
	w.ok(w.d.RestoreTrash(w.ctx, mia, []uuid.UUID{list[1].ID, list[0].ID}))
	it, err := w.d.GetItem(w.ctx, tom, f1.ID)
	w.ok(err)
	if len(it.Ancestors) != 2 || it.Ancestors[1] != sub.ID || w.names(mia, team, nil) != "docs, Docs (2)" {
		t.Errorf("%+v in %s", it, w.names(mia, team, nil))
	}
	w.consistent()

	// For good.
	w.trash(mia, docs.ID)
	w.ok(w.d.PurgeTrash(w.ctx, mia, []uuid.UUID{entries(mia)[0].ID}))
	if n := value[int](w, `SELECT count(*) FROM blobs`); n != 0 {
		t.Errorf("%d blobs stayed", n)
	}
	if n := value[int](w, `SELECT count(*) FROM blob_deletions WHERE not_before > now()`); n != 2 {
		t.Errorf("%d contents wait to be removed", n)
	}
	// By age.
	for _, n := range []string{"a", "b", "c"} {
		w.trash(mia, w.upload(mia, team, nil, n, n).ID)
	}
	w.exec(`UPDATE trash SET deleted_at = now() - interval '31 days' WHERE item_id IN (SELECT id FROM items WHERE name IN ('a', 'b'))`)
	if n, err := w.d.PurgeOldTrash(w.ctx, 10); err != nil || n != 2 {
		t.Errorf("purged %d, %v", n, err)
	}
	w.fails(db.ErrReadOnly, func() error {
		w.grant(mia, team, nil, ann, db.RoleEdit)
		_, err := w.d.EmptyTrash(w.ctx, ann, team)
		return err
	}())
	if n, err := w.d.EmptyTrash(w.ctx, mia, team); err != nil || n != 1 {
		t.Errorf("emptied %d, %v", n, err)
	}
	w.logged("item.purged", 3)
	w.logged("trash.emptied", 1)
	w.consistent()
}

func TestVersions(t *testing.T) {
	w := newWorld(t)
	mia, tom := w.member("mia"), w.member("tom")
	home := w.personal(mia)
	w.policy(func(p *company.Policy) { p.VersionsKept = 2 })
	f := w.upload(mia, home, nil, "f.txt", "v1")
	for i := 2; i <= 4; i++ {
		if again := w.again(mia, home, nil, "F.TXT", fmt.Sprintf("v%d!", i)); again.ID != f.ID || again.Version != i {
			t.Fatalf("got %+v", again)
		}
	}
	w.grant(mia, home, &f.ID, tom, db.RoleEdit)
	it, list, err := w.d.ListVersions(w.ctx, tom, f.ID)
	w.ok(err)
	if it.Name != "f.txt" || len(list) != 2 || list[0].Version != 3 || list[1].Version != 2 || list[0].By != "Mia Example" {
		t.Fatalf("got %+v", list)
	}
	_, _, b, err := w.d.OpenVersion(w.ctx, tom, f.ID, list[1].ID)
	w.ok(err)
	if w.read(b) != "v2!" {
		t.Error("the wrong content")
	}
	w.ok(w.d.RestoreVersion(w.ctx, tom, f.ID, list[1].ID))
	it, b, err = w.d.OpenFile(w.ctx, mia, f.ID, db.Downloaded)
	w.ok(err)
	if it.Version != 5 || w.read(b) != "v2!" || it.UpdatedByName != "Tom Example" {
		t.Errorf("got %+v", it)
	}
	_, list, err = w.d.ListVersions(w.ctx, mia, f.ID)
	w.ok(err)
	w.fails(db.ErrReadOnly, w.d.DeleteVersion(w.ctx, tom, f.ID, list[0].ID))
	w.ok(w.d.DeleteVersion(w.ctx, mia, f.ID, list[0].ID))
	w.fails(db.ErrNotFound, w.d.DeleteVersion(w.ctx, mia, f.ID, list[0].ID))
	w.consistent()
}

func TestUploads(t *testing.T) {
	w := newWorld(t)
	mia, tom := w.member("mia"), w.member("tom")
	home, team := w.personal(mia), w.team("Team", mia)
	w.ok(w.d.ChangeSpace(w.ctx, w.owner, home, db.SpaceChange{Quota: ptr(ptr(int64(100)))}))
	start := func(who db.Actor, n db.NewUpload, size int64) (uuid.UUID, blob.Info, error) {
		b := w.blobs.New(size)
		id, err := w.d.StartUpload(w.ctx, who, n, b)
		return id, b, err
	}
	// Uploads that run at the same time cannot share the last room.
	var wg sync.WaitGroup
	errs := make([]error, 8)
	for i := range errs {
		wg.Go(func() { _, _, errs[i] = start(mia, db.NewUpload{Space: home, Name: text(i), Conflict: db.Ask}, 40) })
	}
	wg.Wait()
	begun := 0
	for _, err := range errs {
		if err == nil {
			begun++
		} else {
			w.fails(db.ErrQuota, err)
		}
	}
	if begun != 2 {
		t.Fatalf("%d uploads of 40 bytes fit into 100", begun)
	}
	open, err := w.d.ListUploads(w.ctx, mia)
	w.ok(err)
	w.fails(db.ErrNotFound, w.d.CancelUpload(w.ctx, tom, open[0].ID))
	w.ok(w.d.CancelUpload(w.ctx, mia, open[0].ID))
	w.exec(`UPDATE uploads SET updated_at = now() - interval '3 days'`)
	if n, err := w.d.DeleteIdleUploads(w.ctx, 48*3600*1e9); err != nil || n != 1 {
		t.Errorf("gave up %d, %v", n, err)
	}
	w.consistent()

	// Missing parts, and the parts that are known when it goes on.
	size := int64(blob.ChunkSize + 5)
	w.ok(w.d.ChangeSpace(w.ctx, w.owner, home, db.SpaceChange{Quota: ptr((*int64)(nil))}))
	id, b, err := start(mia, db.NewUpload{Space: home, Name: "big.bin", Mime: "application/x", Conflict: db.Ask}, size)
	w.ok(err)
	_, err = w.d.GetUpload(w.ctx, tom, id)
	w.fails(db.ErrNotFound, err)
	w.ok(w.blobs.PutChunk(w.ctx, b, 1, strings.NewReader("12345")))
	w.ok(w.d.ChunkStored(w.ctx, id, 1))
	w.ok(w.d.ChunkStored(w.ctx, id, 1)) // sent twice
	_, err = w.d.FinishUpload(w.ctx, mia, id, "")
	w.fails(db.ErrIncomplete, err)
	u, err := w.d.GetUpload(w.ctx, mia, id)
	w.ok(err)
	if u.Chunks != 2 || len(u.Have) != 1 || u.Have[0] != 1 || u.Blob != b {
		t.Errorf("got %+v", u)
	}
	w.ok(w.d.ChunkStored(w.ctx, id, 0))
	// The name is taken by now: it can be finished under another one later,
	// so the upload has to stay.
	w.upload(mia, home, nil, "big.bin", "small")
	_, err = w.d.FinishUpload(w.ctx, mia, id, "")
	w.fails(db.ErrNameTaken, err)
	w.exec(`UPDATE uploads SET conflict = 'rename' WHERE id = $1`, id)
	it, err := w.d.FinishUpload(w.ctx, mia, id, "")
	w.ok(err)
	if it.Name != "big (2).bin" || it.Size != size || it.Mime != "application/x" {
		t.Errorf("got %+v", it)
	}
	_, err = w.d.FinishUpload(w.ctx, mia, id, "")
	w.fails(db.ErrNotFound, err)

	// Access that ended while it was running.
	w.grant(mia, team, nil, tom, db.RoleEdit)
	id, b, err = start(tom, db.NewUpload{Space: team, Name: "late.txt", Conflict: db.Ask}, 4)
	w.ok(err)
	w.ok(w.blobs.PutChunk(w.ctx, b, 0, strings.NewReader("late")))
	w.ok(w.d.ChunkStored(w.ctx, id, 0))
	w.grant(mia, team, nil, tom, db.RoleView)
	_, err = w.d.FinishUpload(w.ctx, tom, id, "")
	w.fails(db.ErrReadOnly, err)
	_, _, err = start(tom, db.NewUpload{Space: team, Name: "x", Conflict: db.Ask}, 1)
	w.fails(db.ErrReadOnly, err)
	// The folder is deleted for good: the upload and its content go.
	folder := w.folder(mia, team, nil, "F")
	_, _, err = start(mia, db.NewUpload{Space: team, Parent: &folder.ID, Name: "x", Conflict: db.Ask}, 1)
	w.ok(err)
	w.trash(mia, folder.ID)
	_, err = w.d.EmptyTrash(w.ctx, mia, team)
	w.ok(err)
	if open, err := w.d.ListUploads(w.ctx, mia); err != nil || len(open) != 0 {
		t.Errorf("still open: %+v, %v", open, err)
	}
	// Two that finish at once under one name: both are kept.
	for range 4 {
		wg.Go(func() {
			if _, err := dbtest.TryUpload(w.d, w.blobs, mia, db.NewUpload{Space: team, Name: "v.txt", Conflict: db.NewVersion}, "v"); err != nil {
				t.Error(err)
			}
		})
	}
	wg.Wait()
	if n := value[int](w, `SELECT version FROM items WHERE name = 'v.txt'`); n != 4 {
		t.Errorf("version %d", n)
	}
	w.consistent()
}

func TestOpeningFilesIsRecorded(t *testing.T) {
	w := newWorld(t)
	mia := w.member("mia")
	home := w.personal(mia)
	f := w.upload(mia, home, nil, "video.mp4", "film")
	for range 5 {
		_, _, err := w.d.OpenFile(w.ctx, mia, f.ID, db.Viewed)
		w.ok(err)
	}
	w.logged("file.viewed", 1)
	_, _, err := w.d.OpenFile(w.ctx, mia, f.ID, db.Downloaded)
	w.ok(err)
	w.logged("file.downloaded", 1)
	elsewhere := mia
	elsewhere.IP = "203.0.113.77"
	_, _, err = w.d.OpenFile(w.ctx, elsewhere, f.ID, db.Viewed)
	w.ok(err)
	w.logged("file.viewed", 2)
	d := w.folder(mia, home, nil, "D")
	_, _, err = w.d.OpenFile(w.ctx, mia, d.ID, db.Viewed)
	w.fails(db.ErrBadPlace, err)
	it, list, err := w.d.Below(w.ctx, mia, d.ID, 10)
	w.ok(err)
	if it.ID != d.ID || len(list) != 0 {
		t.Errorf("got %+v", list)
	}
	w.upload(mia, home, &d.ID, "1", "1")
	w.upload(mia, home, &d.ID, "2", "2")
	_, _, err = w.d.Below(w.ctx, mia, d.ID, 1)
	w.fails(db.ErrTooMany, err)
}

func TestFindingThings(t *testing.T) {
	w := newWorld(t)
	mia, tom := w.member("mia"), w.member("tom")
	home := w.personal(mia)
	secret := w.folder(mia, home, nil, "Budget 100%")
	open := w.folder(mia, home, nil, "Open")
	in := w.upload(mia, home, &open.ID, "Budget_plan.pdf", "x")
	w.upload(mia, home, &secret.ID, "Budget total.pdf", "x")
	w.grant(mia, home, &open.ID, tom, db.RoleView)
	find := func(who db.Actor, text, kind string, mimes ...string) int {
		t.Helper()
		l, err := w.d.Search(w.ctx, who, text, kind, mimes, 20, 0)
		w.ok(err)
		return len(l)
	}
	for _, c := range []struct {
		who  db.Actor
		text string
		kind string
		want int
	}{{mia, "BUDGET", "", 3}, {mia, "budget", db.File, 2}, {mia, "%", "", 1}, {mia, "_", "", 1}, {tom, "budget", "", 1}, {tom, "open", db.Folder, 1}, {w.owner, "budget", "", 0}, {mia, `\`, "", 0}} {
		if n := find(c.who, c.text, c.kind); n != c.want {
			t.Errorf("%s looks for %q: %d, want %d", c.who.Email, c.text, n, c.want)
		}
	}
	w.exec(`UPDATE items SET mime = 'application/pdf' WHERE kind = 'file'`)
	if n := find(mia, "budget", "", "image/", "application/pdf"); n != 2 {
		t.Errorf("%d PDFs", n)
	}
	w.ok(w.d.SetStar(w.ctx, tom, in.ID, true))
	w.fails(db.ErrNotFound, w.d.SetStar(w.ctx, tom, secret.ID, true))
	_, _, err := w.d.OpenFile(w.ctx, tom, in.ID, db.Viewed)
	w.ok(err)
	for i, list := range []func() ([]db.Item, error){
		func() ([]db.Item, error) { return w.d.Starred(w.ctx, tom, 5) }, func() ([]db.Item, error) { return w.d.Recent(w.ctx, tom, 5) },
	} {
		if l, err := list(); err != nil || len(l) != 1 || !l[0].Starred || l[0].Shared {
			t.Errorf("list %d: %+v, %v", i, l, err)
		}
	}
	// Access ends: what is in people's own lists is hidden too.
	_, grants, err := w.d.ListGrants(w.ctx, mia, db.GrantTarget{Item: &open.ID})
	w.ok(err)
	w.ok(w.d.RemoveGrant(w.ctx, mia, grants[0].ID))
	if l, err := w.d.Starred(w.ctx, tom, 5); err != nil || len(l) != 0 {
		t.Errorf("%+v, %v", l, err)
	}
	if l, err := w.d.Recent(w.ctx, tom, 5); err != nil || len(l) != 0 {
		t.Errorf("%+v, %v", l, err)
	}
}
