package db_test

import (
	"context"
	"slices"
	"strings"
	"testing"
	"time"

	"github.com/google/uuid"

	"avikeep/internal/audit"
	"avikeep/internal/company"
	"avikeep/internal/db"
)

func TestCompanySettings(t *testing.T) {
	w := newWorld(t)
	ann, mia := w.person(company.Admin, "ann"), w.member("mia")
	c, err := w.d.GetCompany(w.ctx)
	w.ok(err)
	p := c.Policy
	// Whether administrators may open personal files is the owner's promise.
	p.AdminsOpenPersonal = false
	_, err = w.d.UpdatePolicy(w.ctx, ann, p)
	w.fails(db.ErrOwnerOnly, err)
	p.AdminsOpenPersonal, p.LinkMaxDays, p.IPAllowlist = true, ptr(30), []string{"10.0.0.0/8", "2001:db8::/32"}
	changed, err := w.d.UpdatePolicy(w.ctx, ann, p)
	w.ok(err)
	if len(changed) != 2 {
		t.Errorf("changed: %v", changed)
	}
	if e := w.logged("policy.changed", 1); e.ActorEmail != ann.Email || !strings.Contains(e.Details, `"link_max_days":{"from":null,"to":30}`) {
		t.Errorf("got %+v", e)
	}
	if changed, err := w.d.UpdatePolicy(w.ctx, ann, p); err != nil || len(changed) != 0 {
		t.Errorf("the same again: %v, %v", changed, err)
	}
	w.logged("policy.changed", 1)
	if c, err = w.d.GetCompany(w.ctx); err != nil || !slices.Equal(c.Policy.IPAllowlist, p.IPAllowlist) || *c.Policy.LinkMaxDays != 30 {
		t.Errorf("got %+v, %v", c, err)
	}

	w.ok(w.d.RenameCompany(w.ctx, w.owner, "Example & Sons"))
	w.ok(w.d.RenameCompany(w.ctx, w.owner, "Example & Sons"))
	w.logged("company.renamed", 1)
	w.ok(w.d.SetMaintenance(w.ctx, w.owner, true, "Back at noon"))
	if c, err = w.d.GetCompany(w.ctx); err != nil || c.Name != "Example & Sons" || !c.Maintenance || c.MaintenanceNote != "Back at noon" {
		t.Errorf("got %+v, %v", c, err)
	}

	s, err := w.d.GetSettings(w.ctx)
	w.ok(err)
	if !s.Geolocation || !s.BackupsOn || s.BackupDaily != 7 {
		t.Errorf("a new server: %+v", s)
	}
	s.BackupHour = 24
	w.fails(db.ErrSetting, w.d.UpdateSettings(w.ctx, w.owner, *s))
	s.BackupHour, s.Geolocation = 5, false
	w.ok(w.d.UpdateSettings(w.ctx, w.owner, *s))
	w.ok(w.d.UpdateSettings(w.ctx, w.owner, *s))
	if e := w.logged("settings.changed", 1); !strings.Contains(e.Details, `"backup_hour":{"from":2,"to":5}`) || !strings.Contains(e.Details, `"geolocation":{"from":true,"to":false}`) {
		t.Errorf("got %s", e.Details)
	}
	if got, err := w.d.GetSettings(w.ctx); err != nil || *got != *s {
		t.Errorf("got %+v, %v", got, err)
	}

	// Messages to everybody.
	a, err := w.d.CreateAnnouncement(w.ctx, ann, "Summer party", "Friday", nil)
	w.ok(err)
	_, err = w.d.CreateAnnouncement(w.ctx, ann, "Yesterday", "", ptr(time.Now().Add(-time.Hour)))
	w.ok(err)
	if list, err := w.d.ListAnnouncements(w.ctx, true); err != nil || len(list) != 1 || list[0].Title != "Summer party" {
		t.Errorf("shown: %+v, %v", list, err)
	}
	w.ok(w.d.WithdrawAnnouncement(w.ctx, ann, a.ID))
	w.fails(db.ErrNotFound, w.d.WithdrawAnnouncement(w.ctx, ann, a.ID))
	if list, err := w.d.ListAnnouncements(w.ctx, false); err != nil || len(list) != 2 {
		t.Errorf("all: %+v, %v", list, err)
	}

	// Messages to one person.
	for range db.NotificationsKept + 5 {
		w.ok(w.d.CreateNotification(w.ctx, mia.ID, "test", map[string]any{"n": 1}))
	}
	if n, err := w.d.CountUnreadNotifications(w.ctx, mia.ID); err != nil || n != db.NotificationsKept {
		t.Errorf("%d kept, %v", n, err)
	}
	list, err := w.d.ListNotifications(w.ctx, mia.ID, 3)
	w.ok(err)
	if n, err := w.d.MarkNotificationsRead(w.ctx, ann.ID, []uuid.UUID{list[0].ID}); err != nil || n != 0 {
		t.Errorf("somebody else read them: %d, %v", n, err)
	}
	if n, err := w.d.MarkNotificationsRead(w.ctx, mia.ID, []uuid.UUID{list[0].ID, list[1].ID}); err != nil || n != 2 {
		t.Errorf("marked %d, %v", n, err)
	}
	if n, err := w.d.MarkNotificationsRead(w.ctx, mia.ID, nil); err != nil || n != db.NotificationsKept-2 {
		t.Errorf("marked %d, %v", n, err)
	}
	prefs := db.NotificationPreferences{ShareAlerts: true}
	w.ok(w.d.SetNotificationPreferences(w.ctx, mia.ID, prefs))
	if got, err := w.d.GetNotificationPreferences(w.ctx, mia.ID); err != nil || got != prefs {
		t.Errorf("got %+v, %v", got, err)
	}
	if got, err := w.d.GetNotificationPreferences(w.ctx, ann.ID); err != nil || !got.LoginAlerts || !got.StorageAlerts {
		t.Errorf("a new account: %+v, %v", got, err)
	}
	if got, err := w.d.GetUserPreferences(w.ctx, ann.ID); err != nil || got.Timezone != "auto" || got.WeekStart != "auto" {
		t.Errorf("a new account: %+v, %v", got, err)
	}
	w.consistent()
}

func TestAlerts(t *testing.T) {
	w := newWorld(t)
	raise := func(ev db.AlertEvent, isNew bool) {
		t.Helper()
		got, err := w.d.RaiseAlert(w.ctx, ev)
		w.ok(err)
		if got != isNew {
			t.Errorf("%+v: new %v", ev, got)
		}
	}
	ip := "198.51.100.7"
	raise(db.AlertEvent{Severity: "medium", Category: "brute_force", IP: ip, UserID: w.owner.ID, Metadata: map[string]any{"failures": 5}}, true)
	raise(db.AlertEvent{Severity: "medium", Category: "brute_force", IP: ip}, false)
	raise(db.AlertEvent{Severity: "critical", Category: "brute_force", IP: ip, Metadata: map[string]any{"failures": 50}}, true) // it got worse
	raise(db.AlertEvent{Severity: "low", Category: "brute_force", IP: ip}, false)
	raise(db.AlertEvent{Severity: "medium", Category: "brute_force", IP: "198.51.100.8"}, true)
	raise(db.AlertEvent{Severity: "high", Category: "disk_full"}, true)
	raise(db.AlertEvent{Severity: "high", Category: "disk_full"}, false) // about the server: no address
	list, total, err := w.d.ListAlerts(w.ctx, db.AlertFilter{Category: "brute_force", Severity: "critical", Open: true}, 10, 0)
	w.ok(err)
	if total != 1 || list[0].Count != 4 || *list[0].IP != ip || *list[0].UserEmail != w.owner.Email {
		t.Fatalf("%d: %+v", total, list)
	}
	if n, err := w.d.OpenAlerts(w.ctx); err != nil || n["critical"] != 1 || n["medium"] != 1 || n["high"] != 1 {
		t.Errorf("got %v, %v", n, err)
	}
	w.ok(w.d.ResolveAlert(w.ctx, w.owner, list[0].ID))
	w.fails(db.ErrNotFound, w.d.ResolveAlert(w.ctx, w.owner, list[0].ID))
	w.logged("alert.resolved", 1)
	raise(db.AlertEvent{Severity: "medium", Category: "brute_force", IP: ip}, true) // it happens again
	w.ok(w.d.CloseAlerts(w.ctx, "disk_full"))
	if _, total, err := w.d.ListAlerts(w.ctx, db.AlertFilter{Open: true}, 10, 0); err != nil || total != 2 {
		t.Errorf("%d open, %v", total, err)
	}
	if list, total, err := w.d.ListAlerts(w.ctx, db.AlertFilter{}, 1, 1); err != nil || total != 4 || len(list) != 1 {
		t.Errorf("a page of %d of %d, %v", len(list), total, err)
	}

	// Addresses that keep failing, as the detector asks for them.
	at := func(ip string, ago time.Duration) {
		t.Helper()
		w.ok(db.RecordAt(w.ctx, w.d, db.Actor{IP: ip}, db.Event{Action: "signin.failed", Result: db.Failure}, time.Now().Add(-ago)))
	}
	for range 3 {
		at("203.0.113.1", time.Minute)
		at("203.0.113.2", time.Hour)
	}
	at("203.0.113.3", time.Minute)
	at("", time.Minute)
	busy := func() map[string]int {
		t.Helper()
		n, err := w.d.BusyAddresses(w.ctx, "signin.failed", "many_failures", 10*time.Minute, 3)
		w.ok(err)
		return n
	}
	if n := busy(); len(n) != 1 || n["203.0.113.1"] != 3 {
		t.Errorf("got %v", n)
	}
	// Dealt with: what happened before does not raise it again.
	raise(db.AlertEvent{Severity: "medium", Category: "many_failures", IP: "203.0.113.1"}, true)
	w.exec(`UPDATE security_alerts SET resolved_at = now() WHERE category = 'many_failures'`)
	if n := busy(); len(n) != 0 {
		t.Errorf("got %v", n)
	}
}

func TestStatistics(t *testing.T) {
	w := newWorld(t)
	mia, tom := w.member("mia"), w.member("tom")
	w.person(company.Auditor, "ina")
	w.ok(w.d.SuspendPerson(w.ctx, w.owner, tom.ID, ""))
	home := w.personal(mia)
	it := w.upload(mia, home, nil, "a.txt", "12345")
	w.upload(mia, w.team("Sales", mia), nil, "b.txt", "123")
	_, err := w.d.CreateLink(w.ctx, mia, it.ID, "token", db.LinkSettings{MayDownload: true})
	w.ok(err)
	for ip, place := range map[string]string{"198.51.100.1": "Berlin", "198.51.100.2": ""} {
		_, err := w.d.StartSession(w.ctx, db.Actor{ID: mia.ID, Email: mia.Email, Role: mia.Role, IP: ip, Location: place}, hash(ip), db.Proven{How: "password"})
		w.ok(err)
	}
	fail := func(action, ip string, target uuid.UUID, ago time.Duration) {
		t.Helper()
		ev := db.Event{Action: action, Result: db.Failure}
		if target != uuid.Nil {
			ev.TargetType, ev.TargetID = "user", target.String()
		}
		w.ok(db.RecordAt(w.ctx, w.d, db.Actor{IP: ip, Location: "Paris"}, ev, time.Now().Add(-ago)))
	}
	fail("signin.failed", "203.0.113.9", mia.ID, time.Minute)
	fail("signin.blocked", "203.0.113.9", mia.ID, time.Minute)
	fail("signin.failed", "203.0.113.9", uuid.Nil, time.Minute) // no such account
	fail("signin.failed", "203.0.113.8", tom.ID, 26*time.Hour)

	o, err := w.d.GetOverview(w.ctx)
	w.ok(err)
	if o.Owners != 1 || o.Auditors != 1 || o.Members != 1 || o.Suspended != 1 || o.WithoutTOTP != 3 || o.Files != 2 || o.FilesBytes != 8 || o.StoredBytes != 8 ||
		o.TeamFolders != 1 || o.LinksOpen != 1 || o.Sessions != value[int](w, `SELECT count(*) FROM sessions`) {
		t.Errorf("got %+v", o)
	}
	tr, err := w.d.GetTrends(w.ctx, 7)
	w.ok(err)
	if len(tr.SignIns) != 7 || len(tr.Failed) != 7 || tr.AddedBytes[6].Value != 8 {
		t.Errorf("got %+v", tr)
	}
	failed := int64(0)
	for _, d := range tr.Failed {
		failed += d.Value
	}
	if failed != 4 {
		t.Errorf("%d failed sign-ins in the chart", failed)
	}
	sec, err := w.d.GetSecurityOverview(w.ctx)
	w.ok(err)
	if len(sec.Hours) != 24 || len(sec.Addresses) != 1 || sec.Addresses[0].Count != 3 || sec.Addresses[0].Location != "Paris" || sec.Actions["signin.failed"] != 2 {
		t.Errorf("got %+v", sec)
	}
	hist, total, err := w.d.SignInHistory(w.ctx, mia.ID, 10, 0)
	w.ok(err)
	own := len(slices.DeleteFunc(w.log("signin.success"), func(e audit.Entry) bool { return e.ActorEmail != mia.Email }))
	if total != own+2 || hist[0].Action == "signin.success" {
		t.Errorf("%d of %d, first %+v", total, own+2, hist[0])
	}
	places, err := w.d.SignInPlaces(w.ctx, mia.ID)
	w.ok(err)
	at := map[string]db.SignInPlace{}
	for _, p := range places {
		at[p.IP] = p
	}
	if p := at["203.0.113.9"]; p.Count != 2 || p.Last != "signin.blocked" {
		t.Errorf("got %+v", p)
	}
	if p := at["198.51.100.1"]; p.Count != 1 || p.Location != "Berlin" {
		t.Errorf("got %+v", p)
	}

	// The status page's history.
	first := time.Now().UTC().AddDate(0, 0, -3)
	w.ok(w.d.RecordHealthSamples(w.ctx, []db.HealthSample{{Component: "database", Status: "operational", LatencyMS: 3, CheckedAt: first},
		{Component: "database", Status: "outage", CheckedAt: first}, {Component: "storage", Status: "degraded", CheckedAt: time.Now()}}))
	days, since, err := w.d.HealthHistory(w.ctx, first.Add(-time.Hour))
	w.ok(err)
	if len(days) != 2 || days[0].OK != 1 || days[0].Outage != 1 || days[1].Degraded != 1 || since.Sub(first).Abs() > time.Second {
		t.Errorf("got %+v since %v", days, since)
	}
	if n, err := w.d.PruneHealthSamples(w.ctx, 48*time.Hour); err != nil || n != 2 {
		t.Errorf("pruned %d, %v", n, err)
	}
}

func TestInsights(t *testing.T) {
	w := newWorld(t)
	mia, tom := w.member("mia"), w.member("tom")
	home := w.personal(mia)
	dir := w.folder(mia, home, nil, "Photos")
	put := func(parent *uuid.UUID, name, mime, content string) *db.Item {
		t.Helper()
		it := w.upload(mia, home, parent, name, content)
		w.exec(`UPDATE items SET mime = $2 WHERE id = $1`, it.ID, mime)
		return it
	}
	put(&dir.ID, "a.jpg", "image/jpeg", "123456789")
	put(nil, "A.jpg", "image/jpeg", "987654321") // same name, same size
	old := put(nil, "plan.pdf", "application/pdf", "12345")
	put(nil, "x.bin", "application/octet-stream", "1")
	w.exec(`UPDATE items SET updated_at = now() - interval '200 days' WHERE id = $1`, old.ID)
	gone := put(nil, "gone.txt", "text/plain", "123")
	w.trash(mia, gone.ID)
	w.again(mia, home, nil, "x.bin", "22")

	in, err := w.d.GetInsights(w.ctx, mia, home)
	w.ok(err)
	if in.FileCount != 4 || in.FolderCount != 1 || in.Used != 29 || in.DuplicateGroups != 1 || in.DuplicateExtra != 1 || in.DuplicateBytes != 9 ||
		in.StaleCount != 1 || in.StaleSize != 5 || in.TrashCount != 1 || in.TrashSize != 3 || in.VersionCount != 1 || in.VersionSize != 1 || len(in.Growth) != 30 {
		t.Errorf("got %+v", in)
	}
	if len(in.Categories) != 3 || in.Categories[0] != (db.CategoryStat{Category: "images", Count: 2, Size: 18}) || in.Categories[2].Category != "other" {
		t.Errorf("got %+v", in.Categories)
	}
	if in.LargestFiles[0].Size != 9 {
		t.Errorf("got %+v", in.LargestFiles)
	}
	_, err = w.d.GetInsights(w.ctx, tom, home)
	w.fails(db.ErrNotFound, err)
	_, err = w.d.GetInsights(w.ctx, w.owner, home) // not without a visit
	w.fails(db.ErrNotFound, err)

	list, cut, err := w.d.GetIndex(w.ctx, mia, home, 10)
	w.ok(err)
	if len(list) != 5 || cut || list[0].Name != "Photos" {
		t.Errorf("got %+v, cut %v", list, cut)
	}
	shared := func() (names []string) {
		list, _, err := w.d.GetIndex(w.ctx, mia, home, 10)
		w.ok(err)
		for _, e := range list {
			if e.Shared {
				names = append(names, e.Name)
			}
		}
		slices.Sort(names)
		return names
	}
	if got := shared(); len(got) != 0 {
		t.Errorf("nothing is shared yet, got %v", got)
	}
	w.grant(mia, home, &old.ID, tom, db.RoleView)
	w.exec(`INSERT INTO links (item_id, created_by, token_hash, token_sealed, expires_at)
		SELECT id, created_by, sha256(name::bytea), 's1.', now() + CASE kind WHEN 'folder' THEN interval '1 day' ELSE interval '-1 day' END FROM items WHERE name IN ('Photos', 'x.bin')`)
	if got := shared(); !slices.Equal(got, []string{"Photos", "plan.pdf"}) {
		t.Errorf("shared: %v", got) // and not what has only a link that is over
	}
	if list, cut, err := w.d.GetIndex(w.ctx, mia, home, 2); err != nil || len(list) != 2 || !cut {
		t.Errorf("%d entries, cut %v, %v", len(list), cut, err)
	}
	_, _, err = w.d.GetIndex(w.ctx, w.owner, home, 10)
	w.fails(db.ErrNotFound, err)
	w.consistent()
}

func TestAccessChangesAreAnnounced(t *testing.T) {
	w := newWorld(t)
	mia := w.member("mia")
	ctx, stop := context.WithCancel(w.ctx)
	heard := make(chan string, 100)
	done := make(chan struct{})
	go func() { w.d.ListenAccessChanges(ctx, func(m string) { heard <- m }); close(done) }()
	expect := func(what, want string) {
		t.Helper()
		for {
			select {
			case m := <-heard:
				if m == want {
					return
				}
			case <-time.After(5 * time.Second):
				t.Fatalf("%s: nobody said %q", what, want)
			}
		}
	}
	expect("connected", "*")
	var other db.Actor
	for what, do := range map[string]struct {
		run  func() error
		want func() string
	}{
		"suspended":      {func() error { return w.d.SuspendPerson(w.ctx, w.owner, mia.ID, "") }, func() string { return "u:" + mia.ID.String() }},
		"signed out":     {func() error { other = w.member("other"); return w.d.SignOutPerson(w.ctx, w.owner, other.ID) }, func() string { return "s:" + other.SessionID.String() }},
		"another policy": {func() error { w.policy(func(p *company.Policy) { p.Require2FA = true }); return nil }, func() string { return "*" }},
		"maintenance":    {func() error { return w.d.SetMaintenance(w.ctx, w.owner, true, "") }, func() string { return "*" }},
	} {
		w.ok(do.run())
		expect(what, do.want())
	}
	// After a broken connection everything has to be looked at again.
	w.exec(`SELECT pg_terminate_backend(pid) FROM pg_stat_activity WHERE datname = current_database() AND query LIKE 'LISTEN%'`)
	expect("connected again", "*")
	stop()
	select {
	case <-done:
	case <-time.After(5 * time.Second):
		t.Error("it did not stop")
	}
}
