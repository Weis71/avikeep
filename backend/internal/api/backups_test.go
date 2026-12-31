package api_test

import (
	"os"
	"os/exec"
	"strings"
	"testing"

	"github.com/google/uuid"

	"avikeep/internal/backup"
	"avikeep/internal/blob"
	"avikeep/internal/company"
	"avikeep/internal/db"
	"avikeep/internal/dbtest"
	"avikeep/internal/keyring"
	"avikeep/internal/storage"
	"avikeep/migrations"
)

func needPrograms(t *testing.T) {
	t.Helper()
	if _, err := exec.LookPath("pg_dump"); err != nil {
		if os.Getenv("CI") != "" {
			t.Fatal(err)
		}
		t.Skip(err)
	}
}

const backupsURL = "/api/admin/backups"

// ran waits for the backup that is being made.
func (p *person) ran() *answer {
	p.Helper()
	var a *answer
	p.soon("the end of a backup", func() bool { a = p.get(backupsURL).good(); return a.str("runs", 0, "state") != "running" })
	return a
}

func TestBackupsInAdministration(t *testing.T) {
	needPrograms(t)
	w := newWorld(t)
	owner, otto, aud := w.owner(), w.person(company.Owner, "otto"), w.person(company.Auditor, "aud")
	file := owner.upload("report.txt", "Wages of the year").good().str("id")
	state := func() string {
		a := aud.get("/api/admin/overview").good()
		return say(a.at("backups", "on"), a.at("backups", "last_good_at") != nil, a.str("backups", "last"), a.str("backups", "reason"), a.at("backups", "key_saved"))
	}

	a := owner.get(backupsURL).good()
	mark := a.str("keys", 0, "mark")
	same(t, "before the first one", say(a.len("runs"), a.len("keys"), a.at("keys", 0, "saved_at"), a.str("place", "path"), a.str("place", "problem"), a.at("place", "same_disk")),
		say(0, 1, nil, w.backups, "", true))
	same(t, "what auditors see", state(), say(true, false, "", "", false))

	same(t, "starting one", owner.post(backupsURL, obj{}).good().Status, 202)
	a = owner.ran()
	same(t, "the first one", say(a.str("runs", 0, "state"), a.str("runs", 0, "started_by"), a.num("runs", 0, "files"), a.num("runs", 0, "new_files"), a.str("runs", 0, "error")),
		say("done", "administrator", 1, 1, ""))
	same(t, "in the audit log", say(w.audited("server.backup_started", `actor_email = 'olive@example.com'`), w.audited("server.backup_made")), say(1, 1))
	same(t, "what auditors see now", state(), say(true, true, "done", "", false))
	late := func() any { return aud.get("/api/admin/overview").good().at("backups", "late") }
	same(t, "an hour-old backup is late", late(), false)
	w.exec(`UPDATE server_backups SET started_at = started_at - interval '3 days', finished_at = finished_at - interval '3 days'`)
	same(t, "one of three days ago is late", late(), true)
	w.exec(`UPDATE server_backups SET started_at = started_at + interval '3 days', finished_at = finished_at + interval '3 days'`)

	lock, err := w.d.LockBackups(w.ctx)
	w.ok(err)
	owner.post(backupsURL, obj{}).is(409, "BACKUP_RUNNING")
	lock.Release()

	// The key is shown to somebody who has just proved who they are, and never
	// without a trace.
	for _, path := range []string{"/key/show", "/key/new"} {
		owner.stale()
		owner.post(backupsURL+path, nil).is(403, "REAUTH_REQUIRED")
	}
	same(t, "nobody saw it", w.audited("server.backup_key_shown"), 0)
	owner.reauth().good()
	a = owner.post(backupsURL+"/key/show", nil).good()
	code := a.str("keys", 0, "code")
	key, err := backup.ParseKey(code)
	w.ok(err)
	same(t, "the key", say(key.Mark(), a.len("keys")), say(mark, 1))
	same(t, "seen", w.audited("server.backup_key_shown", `target_id = '`+mark+`'`), 1)
	w.soon("the other owner knows", func() bool { return otto.notices("server.backup_key_shown") == 1 })
	if text := w.got("otto@example.com", "The backup key was shown").Text; !strings.Contains(text, "Olive Owner (olive@example.com) looked at") || strings.Contains(text, code) {
		t.Errorf("the mail: %s", text)
	}
	same(t, "nobody is told about themselves", say(owner.notices("server.backup_key_shown"), aud.notices("server.backup_key_shown")), say(0, 0))

	owner.post(backupsURL+"/key/saved", obj{"mark": "00000000"}).is(404, "NOT_FOUND")
	owner.post(backupsURL+"/key/saved", obj{"mark": mark}).good()
	a = owner.get(backupsURL).good()
	same(t, "somebody has it", say(a.at("keys", 0, "saved_at") != nil, a.str("keys", 0, "saved_by"), state()), say(true, "Olive Owner", say(true, true, "done", "", true)))

	a = owner.post(backupsURL+"/key/new", nil).good()
	same(t, "a new key", say(a.len("keys"), a.str("keys", 0, "code") != code, a.at("keys", 0, "retired_at"), a.str("keys", 1, "code") == code, a.at("keys", 1, "retired_at") != nil), say(2, true, nil, true, true))
	fresh := a.str("keys", 0, "code")
	owner.post(backupsURL+"/key/saved", obj{"mark": mark}).is(404, "NOT_FOUND")
	same(t, "nobody has the new one", state(), say(true, true, "done", "", false))
	w.got("otto@example.com", "There is a new backup key")

	// No other answer and no entry has a key in it.
	for _, a := range []*answer{owner.get(backupsURL), aud.get("/api/admin/overview"), owner.get("/api/admin/system"), owner.get("/api/admin/audit?limit=200"), otto.get("/api/notifications")} {
		for _, k := range []string{code, fresh} {
			if strings.Contains(string(a.good().Raw), k) {
				t.Errorf("%s shows a backup key", a.what)
			}
		}
	}

	// A disk that is not mounted.
	w.backups = t.TempDir()
	owner.post(backupsURL, obj{}).good()
	a = owner.ran()
	same(t, "at another place", say(a.str("runs", 0, "state"), a.str("runs", 0, "reason"), a.str("runs", 0, "error") != ""), say("failed", "other_place", true))
	same(t, "what auditors see then", state(), say(true, true, "failed", "other_place", false))
	owner.post(backupsURL, obj{"new_place": true}).good()
	a = owner.ran()
	same(t, "on purpose", say(a.str("runs", 0, "state"), a.num("runs", 0, "new_files"), w.audited("server.backup_started", `details::jsonb->>'new_place' = 'true'`)), say("done", 1, 1))

	// What the storage loses comes back from the backup.
	w.damage(one[uuid.UUID](w, `SELECT blob_id FROM items WHERE id = $1`, file), 5)
	owner.get("/api/items/"+file+"/content").is(500, "CONTENT_DAMAGED")
	w.soon("the file is back", func() bool { return string(owner.get("/api/items/"+file+"/content").Raw) == "Wages of the year" })
	w.soon("the alert", func() bool {
		return one[int](w, `SELECT count(*) FROM security_alerts WHERE category = 'storage_damaged' AND severity = 'high' AND metadata->>'lost' = '0' AND metadata->'files'->>0 LIKE 'file report.txt %'`) == 1
	})
	w.got("olive@example.com", "A stored file was damaged")
}

// restored puts the newest backup of a server onto another one.
func (w *world) restored() *world {
	w.Helper()
	address := dbtest.Empty(w)
	ring, err := keyring.Parse(keyring.Generate("other"))
	w.ok(err)
	command, err := db.Connect(w.ctx, address+"&application_name=avikeep-command", ring)
	w.ok(err)
	files, err := storage.OpenDisk(w.TempDir())
	w.ok(err)
	place, err := storage.OpenDisk(w.backups)
	w.ok(err)
	keys, _, err := w.h.Backups.Keys(w.ctx)
	w.ok(err)
	found, err := backup.Find(w.ctx, place, keys[0])
	w.ok(err)
	res, err := backup.Restore(w.ctx, place, found[0], backup.Target{DB: command, Database: address, Objects: files, Migrations: migrations.FS, Say: w.Logf})
	w.ok(err)
	if !res.Audit.OK || len(res.Missing) > 0 {
		w.Fatalf("restored: %+v", res)
	}
	command.Close()
	x := &world{T: w.T, ctx: w.ctx, d: dbtest.Open(w, address, ring), blobs: blob.NewStore(files, ring), mail: &mailbox{}, backups: w.backups}
	x.h, x.r = x.process(testConfig())
	return x
}

// The day the server is lost: another machine, other server keys, a backup and
// its key. Everybody signs in with what they know, and finds everything.
func TestRestoredServer(t *testing.T) {
	needPrograms(t)
	w := newWorld(t)
	owner, ada := w.owner(), w.person(company.Admin, "ada")
	mia, tom := w.person(company.Member, "mia"), w.person(company.Member, "tom")
	tom.addTwoFactor()

	folder := mia.folder("Wages")
	file := mia.upload("2026.txt", "Wages of the year", obj{"parent_id": folder}).good().str("id")
	mia.share("item", folder, tom, "viewer")
	team := w.team(owner, "Finance", mia)
	plan := mia.upload("plan.txt", "The plan", obj{"space_id": team}).good().str("id")
	link, token := mia.link(file, obj{"password": "long enough"})
	v := mia.vault()
	_, a := v.add("login", nil)
	a.good()
	mia.identity()
	tom.identity()
	doc := mia.document("document")
	mia.give(doc, tom, 2)
	device := mia.plan(0)
	pack, manifest := mia.pack(device, "data", noise(5000)), mia.pack(device, "manifest", "list")
	mia.commit(device, uuid.NewString(), manifest, pack).good()
	talk := uuid.NewString()
	mia.put("/api/ai/conversations/"+talk, obj{"title_enc": under(0, 10), "body_enc": under(0, 50), "revision": 0}).good()

	w.ok(w.h.Backups.Run(w.ctx, db.Actor{}, backup.ByCommand, false))
	x := w.restored()
	there := func(p *person) *person {
		c := *p
		c.browser = x.browser()
		return &c
	}

	// Nobody is signed in there: the cookies of the old server open nothing.
	x.browser().send(mia.request("GET", "/api/auth/me", nil)).is(401, "SIGNED_OUT")

	olive2, ada2, mia2, tom2 := there(owner), there(ada), there(mia), there(tom)
	for _, p := range []*person{olive2, ada2, mia2, tom2} {
		p.signIn().good()
	}
	wrong := *tom2
	wrong.browser, wrong.password = x.browser(), "something else"
	wrong.signIn().is(401, "INVALID_CREDENTIALS")

	// The Vault opens with the same PIN, and only with it.
	v2 := *v
	v2.person = mia2
	mia2.get("/api/vault/items").is(423, "VAULT_LOCKED")
	v2.unlock(text64(32)).is(403, "WRONG_PIN")
	same(t, "the Vault's share", v2.unlock(v.proof).good().str("share"), v.share)

	// Every list and every content is the same as on the old server.
	space := mia.home()
	for _, look := range []struct {
		old, now *person
		paths    []string
	}{
		{mia, mia2, []string{"/api/spaces/" + space + "/items?parent=" + folder, "/api/items/" + file + "/content", "/api/items/" + plan + "/content", "/api/links", "/api/links/" + link + "/address",
			"/api/access/item/" + folder, "/api/vault/items", "/api/workspace/documents", "/api/workspace/keys", documents + doc + "/content", documents + doc + "/grants",
			"/api/identity/keys", device + "/packs", device + "/packs/" + pack, device + "/snapshots", "/api/ai/conversations/" + talk}},
		{tom, tom2, []string{"/api/items/shared-with-me", "/api/items/" + file + "/content", "/api/workspace/shared", documents + doc + "/content"}},
		{owner, olive2, []string{"/api/admin/company", "/api/admin/settings", "/api/spaces/" + team, "/api/admin/groups/" + uuid.Nil.String() + "/members"}},
	} {
		for _, path := range look.paths {
			before, after := look.old.get(path), look.now.get(path)
			// Except for the address they come from.
			if before.Status != after.Status || strings.ReplaceAll(string(before.Raw), look.old.ip, "") != strings.ReplaceAll(string(after.Raw), look.now.ip, "") {
				t.Errorf("%s of %s:\nbefore %d %.300s\nafter  %d %.300s", path, look.old.email, before.Status, before.Raw, after.Status, after.Raw)
			}
		}
	}
	mia2.get("/api/items/" + file + "/content").good()
	tom2.get("/api/items/"+plan+"/content").is(404, "NOT_FOUND")

	// The link somebody sent to a customer still works, with its password.
	x.browser().open(token, "wrong password").is(401, "LINK_PASSWORD_WRONG")
	same(t, "the link", x.browser().open(token, "long enough").good().str("item", "name"), "2026.txt")
	// So do recovery keys.
	x.browser().post("/api/auth/recover/key", obj{"email": mia.email, "recovery_proof": mia.proof}).good()

	// The audit log goes on where it was, and proves itself.
	same(t, "the restore is an entry", say(x.audited("server.restored"), x.audited("server.backup_key_made")), say(1, 1))
	ada2.post("/api/admin/audit/check", nil).good()
	x.soon("the check of the audit log", func() bool {
		a = ada2.get("/api/admin/audit/check").good()
		return a.at("last") != nil
	})
	same(t, "the audit log", a.at("last", "report", "ok"), true)

	// Work goes on: something new, and a backup with the same key.
	mia2.upload("2027.txt", "Wages of the next year").good()
	olive2.post(backupsURL, obj{}).good()
	a = olive2.ran()
	same(t, "the next backup", say(a.str("runs", 0, "state"), a.str("keys", 0, "mark"), a.len("runs")), say("done", owner.get(backupsURL).good().str("keys", 0, "mark"), 1))
}
