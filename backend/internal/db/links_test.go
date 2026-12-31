package db_test

import (
	"errors"
	"strings"
	"sync"
	"testing"
	"time"

	"github.com/google/uuid"

	"avikeep/internal/company"
	"avikeep/internal/db"
)

func TestVisits(t *testing.T) {
	w := newWorld(t)
	admin, admin2, auditor, mia := w.person(company.Admin, "ada"), w.person(company.Admin, "ben"), w.person(company.Auditor, "axel"), w.member("mia")
	home, team := w.personal(mia), w.team("Team", mia)
	file := w.upload(mia, home, nil, "salary.txt", "secret")
	visit := func(who db.Actor, space uuid.UUID) (uuid.UUID, *uuid.UUID, error) {
		return w.d.StartVisit(w.ctx, who, space, "a customer asks for it", time.Hour)
	}
	for _, who := range []db.Actor{auditor, mia} {
		_, _, err := visit(who, team)
		w.fails(db.ErrNotAllowed, err)
	}
	// The company may keep administrators out of personal files.
	w.policy(func(p *company.Policy) { p.AdminsOpenPersonal = false })
	_, _, err := visit(admin, home)
	w.fails(db.ErrPersonalClosed, err)
	id, owner, err := visit(admin, team)
	w.ok(err)
	if owner != nil {
		t.Error("a team folder belongs to nobody")
	}
	w.ok(w.d.EndVisit(w.ctx, admin, id))
	w.policy(func(p *company.Policy) { p.AdminsOpenPersonal = true })
	id, owner, err = visit(admin, home)
	w.ok(err)
	if owner == nil || *owner != mia.ID {
		t.Errorf("mia is not told: %v", owner)
	}
	it, err := w.d.GetItem(w.ctx, admin, file.ID)
	w.ok(err)
	if it.Own != 0 || it.Role() != db.RoleManage || *it.Visit != id {
		t.Errorf("got %+v", it.Access)
	}
	// Everything done in a visit carries it in the log.
	_, _, err = w.d.OpenFile(w.ctx, admin, file.ID, db.Viewed)
	w.ok(err)
	w.ok(w.d.RenameItem(w.ctx, admin, file.ID, "pay.txt"))
	for _, action := range []string{"file.viewed", "item.renamed"} {
		if e := w.logged(action, 1); e.VisitID != id.String() || e.ActorEmail != admin.Email || e.SpaceID != home.String() {
			t.Errorf("%s: %+v", action, e)
		}
	}
	if e := w.logged("visit.started", 2); e.TargetLabel != mia.Email || !strings.Contains(string(e.Details), "a customer asks for it") {
		t.Errorf("got %+v", e)
	}
	// It is for looking after things, not for publishing them or for getting
	// lasting access.
	_, err = w.d.CreateLink(w.ctx, admin, file.ID, "t", db.LinkSettings{})
	w.fails(db.ErrNotAllowed, err)
	_, err = w.d.SetGrant(w.ctx, admin, db.GrantTarget{Item: &file.ID}, db.Principal{UserID: &admin.ID}, db.RoleManage)
	w.fails(db.ErrNotAllowed, err)
	// Only this administrator, only in this session.
	other := admin
	other.SessionID, err = w.d.StartSession(w.ctx, admin, hash("other"), db.Proven{How: "password"})
	w.ok(err)
	for _, who := range []db.Actor{admin2, other, w.owner} {
		if w.role(who, file.ID) != 0 {
			t.Errorf("%s gets in through somebody else's visit", who.Email)
		}
	}
	if s, err := w.d.ListSpaces(w.ctx, admin); err != nil || len(s) != 2 {
		t.Errorf("%d spaces, %v", len(s), err)
	}
	if found, err := w.d.Search(w.ctx, admin, "pay", "", nil, 5, 0); err != nil || len(found) != 1 {
		t.Errorf("found %d, %v", len(found), err)
	}
	// Four ways it ends.
	end := func(how string, f func()) {
		t.Helper()
		if _, _, err := visit(admin, home); err != nil {
			t.Fatal(how, err)
		}
		if w.role(admin, file.ID) != 3 {
			t.Fatal(how, "it did not start")
		}
		f()
		if w.role(admin, file.ID) != 0 {
			t.Errorf("%s: the visit goes on", how)
		}
	}
	w.fails(db.ErrNotFound, w.d.EndVisit(w.ctx, admin2, id))
	end("ended", func() {
		w.ok(w.d.EndVisit(w.ctx, admin, value[uuid.UUID](w, `SELECT id FROM admin_visits WHERE ended_at IS NULL AND expires_at > now()`)))
	})
	end("time is up", func() { w.exec(`UPDATE admin_visits SET expires_at = now() WHERE ended_at IS NULL`) })
	end("no longer an administrator", func() { w.exec(`UPDATE users SET role = 'auditor' WHERE id = $1`, admin.ID) })
	w.exec(`UPDATE users SET role = 'admin' WHERE id = $1`, admin.ID)
	end("signed out", func() { w.exec(`DELETE FROM sessions WHERE id = $1`, admin.SessionID) })
	if v, err := w.d.ListVisits(w.ctx, home, 10); err != nil || len(v) != 5 || v[0].Admin != "Ada Example" || v[0].Reason != "a customer asks for it" || v[0].Space != mia.Email {
		t.Errorf("got %+v, %v", v, err)
	}
	_, _, err = visit(w.owner, w.personal(w.owner))
	w.fails(db.ErrNotAllowed, err)
	w.consistent()
}

func TestLinks(t *testing.T) {
	w := newWorld(t)
	admin, mia, tom := w.person(company.Admin, "ada"), w.member("mia"), w.member("tom")
	home := w.personal(mia)
	docs := w.folder(mia, home, nil, "Docs")
	file := w.upload(mia, home, &docs.ID, "a.txt", "hello")
	outside := w.upload(mia, home, nil, "private.txt", "secret")
	w.grant(mia, home, &docs.ID, tom, db.RoleEdit)
	make := func(who db.Actor, item uuid.UUID, token string, n db.LinkSettings) (*db.Link, error) {
		return w.d.CreateLink(w.ctx, who, item, token, n)
	}
	_, err := make(tom, docs.ID, "x", db.LinkSettings{})
	w.fails(db.ErrReadOnly, err) // publishing takes more than editing
	l, err := make(mia, docs.ID, "the token", db.LinkSettings{Label: "For Bob", MayDownload: true, MaxDownloads: ptr(3)})
	w.ok(err)
	if l.State != db.LinkActive || l.Problem != "" || l.ItemName != "Docs" || l.HasPassword || l.ExpiresAt != nil {
		t.Errorf("got %+v", l)
	}
	if s := value[string](w, `SELECT token_sealed || encode(token_hash, 'escape') FROM links`); strings.Contains(s, "the token") {
		t.Error("the token is readable in the database")
	}
	if token, err := w.d.LinkToken(w.ctx, mia, l.ID); err != nil || token != "the token" {
		t.Errorf("got %q, %v", token, err)
	}
	_, err = w.d.LinkToken(w.ctx, admin, l.ID)
	w.fails(db.ErrNotFound, err)

	visitor := db.Actor{IP: "198.51.100.9", UserAgent: "Safari"}
	p, err := w.d.OpenLink(w.ctx, "the token")
	w.ok(err)
	_, err = w.d.OpenLink(w.ctx, "another")
	w.fails(db.ErrNotFound, err)
	children, err := w.d.LinkChildren(w.ctx, p, docs.ID, 10, 0)
	w.ok(err)
	if len(children) != 1 || children[0].ID != file.ID || w.read(children[0].Blob) != "hello" {
		t.Errorf("got %+v", children)
	}
	// Nothing outside the folder, whatever id somebody tries.
	_, err = w.d.LinkItem(w.ctx, p, outside.ID)
	w.fails(db.ErrNotFound, err)
	_, err = w.d.LinkBelow(w.ctx, p, home, 10)
	w.fails(db.ErrNotFound, err)
	above := w.folder(mia, home, nil, "Above")
	if list, err := w.d.LinkChildren(w.ctx, p, above.ID, 10, 0); err != nil || len(list) != 0 {
		t.Errorf("got %+v, %v", list, err)
	}
	// Three downloads are allowed; eight visitors come at once.
	var wg sync.WaitGroup
	errs := [8]error{}
	for i := range errs {
		wg.Go(func() { errs[i] = w.d.LinkUsed(w.ctx, visitor, p, db.LinkDownloaded, &children[0]) })
	}
	wg.Wait()
	got := 0
	for _, err := range errs {
		if err == nil {
			got++
		} else {
			w.fails(db.ErrLinkClosed, err)
		}
	}
	if got != 3 {
		t.Errorf("%d downloads of 3", got)
	}
	w.logged("link.download", 3)
	closed := func(want string) {
		t.Helper()
		p, err := w.d.OpenLink(w.ctx, "the token")
		if want == "" {
			w.ok(err)
			return
		}
		w.fails(db.ErrLinkClosed, err)
		if p.Problem != want && p.State != want {
			t.Errorf("%q (%s), want %s", p.Problem, p.State, want)
		}
		_, err = w.d.ReopenLink(w.ctx, l.ID)
		w.fails(db.ErrLinkClosed, err)
	}
	closed("used_up")
	change := func(n db.LinkSettings, keep bool) *db.Link {
		t.Helper()
		l, err := w.d.ChangeLink(w.ctx, mia, l.ID, n, keep)
		w.ok(err)
		return l
	}
	_, err = w.d.ChangeLink(w.ctx, tom, l.ID, db.LinkSettings{}, true)
	w.fails(db.ErrNotFound, err)
	change(db.LinkSettings{MayDownload: true}, true)
	closed("")
	w.exec(`UPDATE links SET expires_at = now() - interval '1 second'`)
	closed("expired")
	change(db.LinkSettings{MayDownload: true, PasswordHash: ptr("argon")}, false)
	if p, err := w.d.OpenLink(w.ctx, "the token"); err != nil || p.PasswordHash != "argon" || !p.HasPassword {
		t.Errorf("got %+v, %v", p, err)
	}

	// The company's rules of today apply to links of yesterday.
	w.policy(func(p *company.Policy) { p.LinkMaxDays = ptr(7) })
	closed("")
	w.exec(`UPDATE links SET created_at = now() - interval '8 days'`)
	closed("expired")
	w.policy(func(p *company.Policy) { p.LinkMaxDays = nil; p.LinkPasswordRequired = true })
	closed("")
	change2 := func(n db.LinkSettings, keep bool) error {
		_, err := w.d.ChangeLink(w.ctx, mia, l.ID, n, keep)
		return err
	}
	w.fails(db.ErrLinkPassword, change2(db.LinkSettings{}, false))
	w.exec(`UPDATE links SET password_hash = NULL`)
	closed("needs_password")
	w.policy(func(p *company.Policy) { p.LinkPasswordRequired = false; p.PublicLinks = company.LinksDisabled })
	closed("links_off")
	_, err = make(mia, file.ID, "y", db.LinkSettings{})
	w.fails(db.ErrLinksOff, err)
	w.policy(func(p *company.Policy) { p.PublicLinks = company.LinksAllowed })
	closed("")
	w.trash(mia, docs.ID)
	closed("trashed")
	w.ok(w.d.RestoreTrash(w.ctx, mia, []uuid.UUID{value[uuid.UUID](w, `SELECT id FROM trash`)}))
	closed("")
	w.ok(w.d.SuspendPerson(w.ctx, w.owner, mia.ID, ""))
	closed("maker")
	w.ok(w.d.ReactivatePerson(w.ctx, w.owner, mia.ID))
	closed("")
	w.exec(`DELETE FROM link_events`)
	w.ok(w.d.LinkUsed(w.ctx, visitor, p, db.LinkWrongPassword, nil))
	if e := w.logged("link.wrong_password", 1); e.Result != "failure" || e.ActorID != "" || e.IP != visitor.IP {
		t.Errorf("got %+v", e)
	}
	for _, who := range []db.Actor{mia, admin} {
		if _, events, err := w.d.LinkHistory(w.ctx, who, l.ID, 10); err != nil || len(events) != 1 || events[0].IP != visitor.IP {
			t.Errorf("%s: %+v, %v", who.Email, events, err)
		}
	}
	_, _, err = w.d.LinkHistory(w.ctx, tom, l.ID, 10)
	w.fails(db.ErrNotFound, err)
	w.fails(db.ErrNotFound, w.d.DeleteLink(w.ctx, tom, l.ID))
	w.ok(w.d.DeleteLink(w.ctx, admin, l.ID))
	_, err = w.d.OpenLink(w.ctx, "the token")
	w.fails(db.ErrNotFound, err)
	w.consistent()
}

func TestALinkEndsWithTheRightsOfItsMaker(t *testing.T) {
	w := newWorld(t)
	mia, tom := w.member("mia"), w.member("tom")
	team := w.team("Team", mia, tom)
	file := w.upload(mia, team, nil, "a.txt", "hello")
	_, err := w.d.CreateLink(w.ctx, tom, file.ID, "tom's", db.LinkSettings{})
	w.ok(err)
	_, err = w.d.OpenLink(w.ctx, "tom's")
	w.ok(err)
	// Mia manages the folder too, so she sees and may end it.
	if list, err := w.d.ItemLinks(w.ctx, mia, file.ID); err != nil || len(list) != 1 || list[0].Maker != "Tom Example" {
		t.Errorf("got %+v, %v", list, err)
	}
	w.grant(mia, team, nil, tom, db.RoleEdit)
	_, err = w.d.OpenLink(w.ctx, "tom's")
	w.fails(db.ErrLinkClosed, err)
	if list, err := w.d.ItemLinks(w.ctx, tom, file.ID); err != nil || len(list) != 1 || list[0].Problem != "maker" {
		t.Errorf("got %+v, %v", list, err)
	}
	w.ok(w.d.DeletePerson(w.ctx, w.owner, tom.ID, db.Heir{}))
	_, err = w.d.OpenLink(w.ctx, "tom's")
	w.fails(db.ErrNotFound, err)
	w.consistent()
}

func TestLinksThatNeedApproval(t *testing.T) {
	w := newWorld(t)
	admin, mia := w.person(company.Admin, "ada"), w.member("mia")
	w.policy(func(p *company.Policy) { p.PublicLinks = company.LinksApproval; p.LinkMaxDays = ptr(30) })
	file := w.upload(mia, w.personal(mia), nil, "a.txt", "hello")
	soon := time.Now().Add(24 * time.Hour)
	_, err := w.d.CreateLink(w.ctx, mia, file.ID, "t", db.LinkSettings{})
	w.fails(db.ErrLinkTooLong, err)
	l, err := w.d.CreateLink(w.ctx, mia, file.ID, "t", db.LinkSettings{ExpiresAt: &soon})
	w.ok(err)
	_, err = w.d.OpenLink(w.ctx, "t")
	w.fails(db.ErrLinkClosed, err)
	if n, err := w.d.CountPendingLinks(w.ctx); err != nil || n != 1 || l.State != db.LinkPending {
		t.Errorf("%d wait, %+v, %v", n, l, err)
	}
	_, err = w.d.DecideLink(w.ctx, admin, l.ID, true, "fine")
	w.ok(err)
	_, err = w.d.DecideLink(w.ctx, admin, l.ID, false, "")
	w.fails(db.ErrNotFound, err) // decided already
	_, err = w.d.OpenLink(w.ctx, "t")
	w.ok(err)
	// Narrower goes at once, wider asks again.
	sooner, later := soon.Add(-time.Hour), soon.Add(48*time.Hour)
	for _, c := range []struct {
		n    db.LinkSettings
		want string
	}{{db.LinkSettings{ExpiresAt: &sooner}, db.LinkActive}, {db.LinkSettings{ExpiresAt: &later}, db.LinkPending}} {
		if l, err = w.d.ChangeLink(w.ctx, mia, l.ID, c.n, true); err != nil || l.State != c.want {
			t.Errorf("got %+v, %v, want %s", l, err, c.want)
		}
	}
	_, err = w.d.DecideLink(w.ctx, admin, l.ID, false, "too long")
	w.ok(err)
	// A refused link cannot be opened by changing it.
	if l, err = w.d.ChangeLink(w.ctx, mia, l.ID, db.LinkSettings{ExpiresAt: &sooner}, true); err != nil || l.State != db.LinkRejected || l.DecisionNote != "too long" {
		t.Errorf("got %+v, %v", l, err)
	}
	// Whoever decides about links needs no approval, but cannot decide about
	// one of their own that waits.
	own := w.upload(admin, w.personal(admin), nil, "b.txt", "x")
	if l, err = w.d.CreateLink(w.ctx, admin, own.ID, "a", db.LinkSettings{ExpiresAt: &soon}); err != nil || l.State != db.LinkActive {
		t.Errorf("got %+v, %v", l, err)
	}
	w.exec(`UPDATE links SET state = 'pending' WHERE id = $1`, l.ID)
	_, err = w.d.DecideLink(w.ctx, admin, l.ID, true, "")
	w.fails(db.ErrNotAllowed, err)
	w.logged("link.approved", 1)
	w.logged("link.rejected", 1)
	if list, err := w.d.ListLinks(w.ctx, db.LinkFilter{State: db.LinkPending, Search: "ADA"}, 10, 0); err != nil || len(list) != 1 {
		t.Errorf("%d links, %v", len(list), err)
	}
	w.consistent()
}

func TestGroups(t *testing.T) {
	w := newWorld(t)
	mia, tom := w.member("mia"), w.member("tom")
	id, err := w.d.CreateGroup(w.ctx, w.owner, "Staff", "All")
	w.ok(err)
	_, err = w.d.CreateGroup(w.ctx, w.owner, "STAFF", "")
	w.fails(db.ErrNameTaken, err)
	other, err := w.d.CreateGroup(w.ctx, w.owner, "Board", "")
	w.ok(err)
	w.fails(db.ErrNameTaken, w.d.ChangeGroup(w.ctx, w.owner, other, "staff", ""))
	w.ok(w.d.ChangeGroup(w.ctx, w.owner, id, "Team", "New"))
	w.ok(w.d.SetGroupMember(w.ctx, w.owner, id, tom.ID, true))
	w.ok(w.d.SetGroupMember(w.ctx, w.owner, id, tom.ID, true))
	w.logged("group.member_added", 1)
	w.fails(db.ErrNotFound, w.d.SetGroupMember(w.ctx, w.owner, id, uuid.New(), true))
	team := w.team("Files", mia)
	_, err = w.d.SetGrant(w.ctx, mia, db.GrantTarget{Space: team}, db.Principal{GroupID: &id}, db.RoleView)
	w.ok(err)
	if people, err := w.d.PeopleWithAccess(w.ctx, db.Principal{GroupID: &id}, 10); err != nil || len(people) != 1 || people[0] != tom.ID {
		t.Errorf("got %v, %v", people, err)
	}
	if list, err := w.d.ListGroups(w.ctx); err != nil || len(list) != 2 || list[1].Name != "Team" || list[1].Members != 1 || list[1].Spaces != 1 {
		t.Errorf("got %+v, %v", list, err)
	}
	if members, err := w.d.GroupMembers(w.ctx, id); err != nil || len(members) != 1 || members[0].Email != tom.Email {
		t.Errorf("got %+v, %v", members, err)
	}
	if s, err := w.d.ListSpaces(w.ctx, tom); err != nil || len(s) != 2 {
		t.Errorf("%d spaces, %v", len(s), err)
	}
	w.ok(w.d.DeleteGroup(w.ctx, w.owner, id))
	if s, err := w.d.ListSpaces(w.ctx, tom); err != nil || len(s) != 1 {
		t.Errorf("%d spaces, %v", len(s), err)
	}
	w.fails(db.ErrNotFound, w.d.DeleteGroup(w.ctx, w.owner, id))
	w.consistent()
}

func TestAllSpaces(t *testing.T) {
	w := newWorld(t)
	mia := w.member("mia")
	team := w.team("Marketing", mia)
	w.upload(mia, team, nil, "a", "12345")
	list, total, err := w.d.ListAllSpaces(w.ctx, w.owner, db.Team, "MARK", 10, 0)
	w.ok(err)
	if total != 1 || list[0].ID != team || list[0].Files != 1 || list[0].Members != 1 || list[0].UsedBytes != 5 || list[0].Role() != 0 {
		t.Errorf("got %d, %+v", total, list)
	}
	if _, total, err = w.d.ListAllSpaces(w.ctx, w.owner, "", "", 1, 0); err != nil || total != 3 {
		t.Errorf("%d spaces, %v", total, err)
	}
	if list, _, err = w.d.ListAllSpaces(w.ctx, w.owner, db.Personal, "mia@", 10, 0); err != nil || len(list) != 1 || list[0].OwnerEmail != mia.Email {
		t.Errorf("got %+v, %v", list, err)
	}
	w.fails(db.ErrNameTaken, func() error {
		w.team("Sales")
		return w.d.ChangeSpace(w.ctx, w.owner, team, db.SpaceChange{Name: ptr("sales")})
	}())
	w.ok(w.d.ChangeSpace(w.ctx, w.owner, team, db.SpaceChange{Name: ptr("Ads"), Description: ptr("All ads")}))
	w.logged("space.changed", 1)
	// Wrong counters are found and corrected.
	w.exec(`UPDATE spaces SET used_bytes = 99 WHERE id = $1`, team)
	if n, err := w.d.CheckUsage(w.ctx); err != nil || n != 1 {
		t.Errorf("%d corrected, %v", n, err)
	}
	w.consistent()
}

// An administrator looks into a team folder with a visit. No other way leads
// in: not a grant to a group they are in, not one to everybody, and not
// joining a group that has access.
func TestNoAccessForOneself(t *testing.T) {
	w := newWorld(t)
	mia := w.member("mia")
	admin := w.person(company.Admin, "ada")
	team := w.team("Payroll", mia)
	f := w.upload(mia, team, nil, "pay.txt", "secret")
	group := func(name string, members ...db.Actor) uuid.UUID {
		id, err := w.d.CreateGroup(w.ctx, w.owner, name, "")
		w.ok(err)
		for _, m := range members {
			w.ok(w.d.SetGroupMember(w.ctx, w.owner, id, m.ID, true))
		}
		return id
	}
	hers, others := group("Hers", admin), group("Others", mia)
	give := func(who db.Actor, t db.GrantTarget, p db.Principal) error {
		_, err := w.d.SetGrant(w.ctx, who, t, p, db.RoleView)
		return err
	}
	whole := db.GrantTarget{Space: team}
	for name, p := range map[string]db.Principal{"herself": {UserID: &admin.ID}, "her group": {GroupID: &hers}, "everybody": {}} {
		if err := give(admin, whole, p); !errors.Is(err, db.ErrNotAllowed) {
			t.Errorf("%s: %v", name, err)
		}
	}
	w.ok(give(admin, whole, db.Principal{GroupID: &others}))
	w.fails(db.ErrNotAllowed, w.d.SetGroupMember(w.ctx, admin, others, admin.ID, true))
	if _, err := w.d.GetItem(w.ctx, admin, f.ID); !errors.Is(err, db.ErrNotFound) {
		t.Fatalf("the administrator got in: %v", err)
	}
	// Another administrator may add her, and she may leave.
	w.ok(w.d.SetGroupMember(w.ctx, w.owner, others, admin.ID, true))
	_, err := w.d.GetItem(w.ctx, admin, f.ID)
	w.ok(err)
	w.ok(w.d.SetGroupMember(w.ctx, admin, others, admin.ID, false))
	// The folder's own managers open it to whom they like.
	w.ok(give(mia, whole, db.Principal{}))
	// A group without access is open to her, and so is one that gives her
	// nothing new.
	free := group("Free")
	w.ok(w.d.SetGroupMember(w.ctx, admin, free, admin.ID, true))
	w.ok(w.d.SetGroupMember(w.ctx, admin, others, admin.ID, true)) // everybody may look by now
	groups, err := w.d.GroupsOf(w.ctx, admin.ID)
	w.ok(err)
	if len(groups) != 3 || groups[0].Name != "Free" {
		t.Errorf("her groups: %+v", groups)
	}
}
