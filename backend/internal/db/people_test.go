package db_test

import (
	"sync"
	"testing"
	"time"

	"github.com/google/uuid"

	"avikeep/internal/company"
	"avikeep/internal/db"
	"avikeep/internal/dbtest"
)

func TestSetupHappensOnce(t *testing.T) {
	t.Parallel()
	d := dbtest.New(t)
	w := &world{T: t, d: d, ctx: t.Context()}
	if any, err := d.HasAnyUser(w.ctx); err != nil || any {
		t.Fatalf("a new server has an account: %v, %v", any, err)
	}
	var wg sync.WaitGroup
	errs := make([]error, 6)
	for i := range errs {
		wg.Go(func() {
			key := dbtest.Key()
			_, errs[i] = d.CreateFirstOwner(w.ctx, db.Actor{}, db.FirstOwner{CompanyName: "Example", Email: text(i) + "@example.com", FullName: "First",
				Password: dbtest.Password(), Key: &key})
		})
	}
	wg.Wait()
	made := 0
	for _, err := range errs {
		if err == nil {
			made++
		} else {
			w.fails(db.ErrAlreadySetUp, err)
		}
	}
	if made != 1 || value[int](w, `SELECT count(*) FROM users`) != 1 {
		t.Fatalf("%d accounts were made", made)
	}
	c, err := d.GetCompany(w.ctx)
	w.ok(err)
	if c.Name != "Example" || value[int](w, `SELECT count(*) FROM spaces WHERE kind = 'personal' AND quota_bytes = 10737418240`) != 1 {
		t.Errorf("company %+v", c)
	}
	w.logged("server.set_up", 1)
}

func TestSetupWithAFirstPassword(t *testing.T) {
	t.Parallel()
	d := dbtest.New(t)
	w := &world{T: t, d: d, ctx: t.Context()}
	u, err := d.CreateFirstOwner(w.ctx, db.Actor{}, db.FirstOwner{Email: " Boss@Example.COM ", FullName: "Boss", Password: dbtest.Password(), PasswordTTL: time.Hour})
	w.ok(err)
	if u.Email != "boss@example.com" || !u.MustChangePassword || u.PasswordExpiresAt == nil || u.Role != company.Owner {
		t.Errorf("got %+v", u)
	}
}

func TestPeopleAreMadeByWhoMay(t *testing.T) {
	w := newWorld(t)
	admin, auditor, member := w.person(company.Admin, "ada"), w.person(company.Auditor, "axel"), w.member("mia")
	n := func(email string, role company.Role) db.NewPerson {
		return db.NewPerson{Email: email, FullName: "New", Role: role, Password: dbtest.Password(), PasswordTTL: time.Hour}
	}
	for _, c := range []struct {
		by   db.Actor
		role company.Role
		want error
	}{
		{admin, company.Member, nil}, {admin, company.Admin, db.ErrNotAllowed}, {admin, company.Owner, db.ErrNotAllowed}, {admin, company.Auditor, db.ErrNotAllowed},
		{auditor, company.Member, db.ErrNotAllowed}, {member, company.Member, db.ErrNotAllowed}, {w.owner, company.Owner, nil}, {w.owner, company.Auditor, nil},
	} {
		_, err := w.d.CreatePerson(w.ctx, c.by, n(uuid.NewString()+"@example.com", c.role))
		if err != c.want {
			t.Errorf("%s makes %s: %v, want %v", c.by.Role, c.role, err, c.want)
		}
	}
	_, err := w.d.CreatePerson(w.ctx, w.owner, n("MIA@example.com", company.Member))
	w.fails(db.ErrEmailTaken, err)
	// All or nothing: a group that does not exist makes no account.
	bad := n("late@example.com", company.Member)
	bad.Groups = []uuid.UUID{uuid.New()}
	_, err = w.d.CreatePerson(w.ctx, w.owner, bad)
	w.fails(db.ErrNotFound, err)
	_, err = w.d.GetUserByEmail(w.ctx, "late@example.com")
	w.fails(db.ErrNotFound, err)

	group, err := w.d.CreateGroup(w.ctx, w.owner, "Staff", "")
	w.ok(err)
	good := n("late@example.com", company.Member)
	good.Groups, good.Quota = []uuid.UUID{group}, ptr(int64(5000))
	u, err := w.d.CreatePerson(w.ctx, w.owner, good)
	w.ok(err)
	list, total, err := w.d.ListPeople(w.ctx, db.PeopleFilter{Group: group}, 10, 0)
	w.ok(err)
	if total != 1 || list[0].ID != u.ID || *list[0].QuotaBytes != 5000 || list[0].Groups[0] != "Staff" || list[0].LastActive != nil {
		t.Errorf("got %d, %+v", total, list)
	}
	if list, total, err = w.d.ListPeople(w.ctx, db.PeopleFilter{Search: "EXAMPLE.com", Role: company.Admin}, 10, 0); err != nil || total != 1 || list[0].ID != admin.ID {
		t.Errorf("search: %d, %v", total, err)
	}
	if found, err := w.d.Directory(w.ctx, "%", 10); err != nil || len(found) != 0 {
		t.Errorf("a wildcard finds %d people, %v", len(found), err)
	}
	w.consistent()
}

func TestWhoAdministersWhom(t *testing.T) {
	w := newWorld(t)
	admin, admin2, auditor, member := w.person(company.Admin, "ada"), w.person(company.Admin, "ben"), w.person(company.Auditor, "axel"), w.member("mia")
	owner2 := w.person(company.Owner, "olga")
	for _, c := range []struct {
		by, whom db.Actor
		want     error
	}{
		{admin, member, nil}, {admin, admin2, db.ErrNotAllowed}, {admin, w.owner, db.ErrNotAllowed}, {admin, admin, db.ErrNotAllowed}, {admin, auditor, db.ErrNotAllowed},
		{auditor, member, db.ErrNotAllowed}, {member, admin, db.ErrNotAllowed}, {w.owner, admin, nil}, {w.owner, owner2, nil}, {w.owner, w.owner, db.ErrNotAllowed},
		{db.Actor{ID: uuid.New(), Role: "nonsense"}, member, db.ErrNotAllowed},
	} {
		if err := w.d.SignOutPerson(w.ctx, c.by, c.whom.ID); err != c.want {
			t.Errorf("%s about %s: %v, want %v", c.by.Email, c.whom.Email, err, c.want)
		}
	}
	w.fails(db.ErrNotFound, w.d.SuspendPerson(w.ctx, w.owner, uuid.New(), ""))
	w.fails(db.ErrNotAllowed, w.d.SetRole(w.ctx, admin, member.ID, company.Admin))
	w.ok(w.d.SetRole(w.ctx, w.owner, member.ID, company.Admin))
	w.fails(db.ErrNotAllowed, w.d.SuspendPerson(w.ctx, admin, member.ID, "now an administrator too"))
	w.logged("person.role_changed", 1)
	w.consistent()
}

func TestThereIsAlwaysAnOwner(t *testing.T) {
	w := newWorld(t)
	w.fails(db.ErrLastOwner, w.d.StepDown(w.ctx, w.owner, company.Admin))
	second := w.person(company.Owner, "olga")
	// Both at once: the last one stays, whoever that is.
	var wg sync.WaitGroup
	errs := make([]error, 2)
	wg.Go(func() { errs[0] = w.d.StepDown(w.ctx, w.owner, company.Member) })
	wg.Go(func() { errs[1] = w.d.SuspendPerson(w.ctx, w.owner, second.ID, "") })
	wg.Wait()
	if owners := value[int](w, `SELECT count(*) FROM users WHERE role = 'owner' AND status = 'active'`); owners != 1 {
		t.Errorf("%d owners, %v", owners, errs)
	}
	// Also when somebody works on the database directly.
	for _, sql := range []string{`UPDATE users SET role = 'member'`, `UPDATE users SET status = 'suspended'`, `DELETE FROM users`} {
		if _, err := w.d.Pool.Exec(w.ctx, sql); err == nil {
			t.Errorf("%s left no owner", sql)
		}
	}
}

func TestSuspendedPeopleAreOut(t *testing.T) {
	w := newWorld(t)
	mia := w.member("mia")
	w.ok(w.d.SuspendPerson(w.ctx, w.owner, mia.ID, "left the company"))
	if n := value[int](w, `SELECT count(*) FROM sessions WHERE user_id = $1`, mia.ID); n != 0 {
		t.Errorf("%d sessions stayed", n)
	}
	_, err := w.d.StartSession(w.ctx, mia, hash("late"), db.Proven{How: "password"})
	w.fails(db.ErrAccountChanged, err)
	if found, err := w.d.Directory(w.ctx, "mia", 5); err != nil || len(found) != 0 {
		t.Errorf("still in the directory: %v, %v", found, err)
	}
	w.ok(w.d.SuspendPerson(w.ctx, w.owner, mia.ID, "again")) // no second entry
	w.logged("person.suspended", 1)
	w.ok(w.d.ReactivatePerson(w.ctx, w.owner, mia.ID))
	u, err := w.d.GetUser(w.ctx, mia.ID)
	w.ok(err)
	if u.Status != db.Active || u.StatusReason != "" {
		t.Errorf("got %+v", u)
	}
	if u.LastActive == nil {
		t.Error("when they were last active is forgotten with their sessions")
	}
	w.consistent()
}

func TestChangePerson(t *testing.T) {
	w := newWorld(t)
	mia, tom := w.member("mia"), w.member("tom")
	w.ok(w.d.StartEmailChange(w.ctx, mia, "own-wish@example.com", "code"))
	unlimited, limit := (*int64)(nil), ptr(int64(1000))
	w.ok(w.d.ChangePerson(w.ctx, w.owner, mia.ID, db.PersonChange{FullName: ptr("Mia New"), Email: ptr("Mia.New@Example.com"), Quota: &unlimited, DownloadLimit: &limit}))
	u, err := w.d.GetUserByEmail(w.ctx, "mia.new@example.com")
	w.ok(err)
	if u.ID != mia.ID || u.FullName != "Mia New" || *u.DownloadLimit != 1000 {
		t.Errorf("got %+v", u)
	}
	if ch, err := w.d.GetEmailChange(w.ctx, mia.ID); err != nil || ch != nil {
		t.Errorf("an old wish still waits: %+v, %v", ch, err)
	}
	if q := value[*int64](w, `SELECT quota_bytes FROM spaces WHERE owner_id = $1`, mia.ID); q != nil {
		t.Errorf("quota %d", *q)
	}
	w.fails(db.ErrEmailTaken, w.d.ChangePerson(w.ctx, w.owner, mia.ID, db.PersonChange{Email: &tom.Email}))
	w.ok(w.d.ChangePerson(w.ctx, w.owner, mia.ID, db.PersonChange{FullName: ptr("Mia New")}))
	w.logged("person.changed", 1)
	w.consistent()
}

func TestDeletedPeopleLeaveNothingBehind(t *testing.T) {
	w := newWorld(t)
	mia, tom := w.member("mia"), w.member("tom")
	home := w.personal(mia)
	docs := w.folder(mia, home, nil, "Docs")
	w.upload(mia, home, &docs.ID, "a.txt", "hello")
	w.upload(mia, home, nil, "b.txt", "world")
	picture, err := w.blobs.Put(w.ctx, reader("picture"), 7)
	w.ok(err)
	w.ok(w.d.AddBlob(w.ctx, picture))
	w.ok(w.d.SetAvatar(w.ctx, mia.ID, picture, "image/png"))
	fillEncrypted(w, mia, tom)
	team := w.team("Team", tom)
	w.grant(tom, team, nil, mia, db.RoleEdit)
	kept := w.upload(mia, team, nil, "kept.txt", "stays")

	w.ok(w.d.DeletePerson(w.ctx, w.owner, mia.ID, db.Heir{}))
	if n := value[int](w, `SELECT count(*) FROM blobs`); n != 1 {
		t.Errorf("%d blobs left, want the one in the team folder", n)
	}
	for _, table := range value[[]string](w, `SELECT array_agg(DISTINCT conrelid::regclass::text) FROM pg_constraint WHERE contype = 'f' AND confrelid = 'users'::regclass AND confdeltype = 'c'`) {
		col := value[string](w, `SELECT a.attname FROM pg_constraint c JOIN pg_attribute a ON a.attrelid = c.conrelid AND a.attnum = c.conkey[1]
			WHERE c.contype = 'f' AND c.confrelid = 'users'::regclass AND c.confdeltype = 'c' AND c.conrelid = $1::regclass LIMIT 1`, table)
		if n := value[int](w, `SELECT count(*) FROM `+table+` WHERE `+col+` = $1`, mia.ID); n != 0 {
			t.Errorf("%s still has %d rows", table, n)
		}
	}
	it, err := w.d.GetItem(w.ctx, tom, kept.ID)
	w.ok(err)
	if it.CreatedBy != nil {
		t.Errorf("created by %v", it.CreatedBy)
	}
	w.consistent()
}

func TestDeletedPeopleHandOverTheirFiles(t *testing.T) {
	w := newWorld(t)
	mia, tom := w.member("mia"), w.member("tom")
	home := w.personal(mia)
	docs := w.folder(mia, home, nil, "Docs")
	file := w.upload(mia, home, &docs.ID, "a.txt", "hello")
	w.grant(mia, home, &file.ID, tom, db.RoleView)
	fillEncrypted(w, mia, tom)
	w.ok(w.d.DeletePerson(w.ctx, w.owner, mia.ID, db.Heir{TeamFolder: "Files of Mia", Manager: tom.ID}))
	it, err := w.d.GetItem(w.ctx, tom, file.ID)
	w.ok(err)
	if it.SpaceID != home || it.Role() != db.RoleManage {
		t.Errorf("got %+v", it)
	}
	s, err := w.d.GetSpace(w.ctx, tom, home)
	w.ok(err)
	if s.Kind != db.Team || s.Name != "Files of Mia" || s.OwnerID != nil || s.UsedBytes != 5 {
		t.Errorf("got %+v", s)
	}
	if e := w.logged("person.deleted", 1); e.TargetLabel != mia.Email {
		t.Errorf("got %+v", e)
	}
	w.consistent()
}
