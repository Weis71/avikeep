package api_test

import (
	"crypto/sha256"
	"encoding/hex"
	"io"
	"slices"
	"strings"
	"testing"
	"time"

	"github.com/google/uuid"

	"avikeep/internal/api"
	"avikeep/internal/company"
	"avikeep/internal/config"
)

const plansURL = "/api/backups/plans"

// plan makes a backup plan and returns its address.
func (p *person) plan(lockDays int) string {
	p.Helper()
	id := uuid.NewString()
	p.post(plansURL, obj{"id": id, "key_enc": under(0, 32), "config_enc": under(0, 200), "lock_days": lockDays}).good()
	return plansURL + "/" + id
}

// pack stores a new pack.
func (p *person) pack(plan, kind, content string) string {
	p.Helper()
	id := uuid.NewString()
	a := p.put(plan+"/packs/"+id+"?kind="+kind, content).good()
	same(p.T, "a new pack", say(a.Status, a.str("pack", "id"), a.at("existing")), say(201, id, false))
	return id
}

func (p *person) commit(plan, id, manifest string, packs ...string) *answer {
	p.Helper()
	return p.post(plan+"/snapshots", obj{"id": id, "manifest_pack_id": manifest, "pack_ids": packs, "summary_enc": under(0, 50)})
}

func (p *person) used() int {
	p.Helper()
	return p.get("/api/auth/me").good().num("storage", "used_bytes")
}

// packs lists what a plan has.
func (p *person) packs(plan string) (all []string) {
	p.Helper()
	a := p.get(plan + "/packs").good()
	for i := range a.len("packs") {
		all = append(all, a.str("packs", i, "id"))
	}
	return all
}

func TestFolderBackupPlans(t *testing.T) {
	w := newWorld(t)
	w.owner()
	ann, bob := w.person(company.Member, "ann"), w.person(company.Member, "bob")

	// Nothing readable gets in, and a lock has an end.
	fine := func() obj {
		return obj{"id": uuid.NewString(), "key_enc": under(0, 32), "config_enc": under(0, 200), "lock_days": 0}
	}
	for what, change := range map[string]obj{
		"a readable plan":     {"config_enc": `{"name":"Documents"}`},
		"a readable key":      {"key_enc": strings.Repeat("ab", 32)},
		"another key's epoch": {"config_enc": under(1, 200)},
		"no id":               {"id": uuid.Nil.String()},
		"a lock of a year+":   {"lock_days": 366},
		"a lock into the past": {
			"lock_days": -1,
		},
		"a plan as large as a file": {"config_enc": under(0, 200<<10)},
	} {
		req := fine()
		for k, v := range change {
			req[k] = v
		}
		if a := ann.post(plansURL, req); a.Status != 400 || a.str("code") != "INVALID_REQUEST" {
			t.Errorf("%s: %d %s", what, a.Status, a.Raw)
		}
	}
	plan := ann.plan(0)
	id := strings.TrimPrefix(plan, plansURL+"/")
	a := ann.get(plansURL).good()
	same(t, "her plans", say(a.len("plans"), a.str("plans", 0, "id"), a.num("plans", 0, "revision"), a.num("stored_bytes")), say(1, id, 1, 0))
	same(t, "his plans", bob.get(plansURL).good().len("plans"), 0)
	mine := fine()
	mine["id"] = id
	ann.post(plansURL, mine).is(409, "ID_TAKEN")
	bob.post(plansURL, mine).is(404, "NOT_FOUND") // not "taken": it would tell him that it exists

	// The settings come with the revision they were edited from; the state is
	// written by the device that runs the plan, and never conflicts.
	config := under(0, 100)
	same(t, "edited", ann.patch(plan, obj{"config_enc": config, "revision": 1}).good().num("revision"), 2)
	same(t, "edited from an old copy", ann.patch(plan, obj{"config_enc": under(0, 9), "revision": 1}).is(409, "REVISION_CONFLICT").num("server_revision"), 2)
	same(t, "its state", ann.patch(plan, obj{"state_enc": under(0, 20)}).good().num("revision"), 2)
	ann.patch(plan, obj{"state_enc": "running"}).is(400, "INVALID_REQUEST")
	ann.patch(plan, obj{"config_enc": "{}", "revision": 2}).is(400, "INVALID_REQUEST")
	ann.patch(plan, obj{"lock_days": 366}).is(400, "INVALID_REQUEST")
	a = ann.get(plansURL).good()
	same(t, "what is stored", say(a.str("plans", 0, "config_enc") == config, a.at("plans", 0, "state_enc") != nil), "true true")
	same(t, "in the audit log", say(w.audited("backup.plan_created", `actor_email = 'ann@example.com'`), w.audited("backup.lock_changed")), "1 0")

	for range 19 {
		ann.plan(0)
	}
	same(t, "too many plans", ann.post(plansURL, fine()).is(409, "PLAN_LIMIT").num("most"), 20)
	ann.delete(plan).good()
	ann.plan(0)
}

func TestFolderBackupPacks(t *testing.T) {
	w := newWorld(t)
	w.owner()
	ann := w.person(company.Member, "ann")
	plan := ann.plan(0)
	content := noise(40_000)

	id := ann.pack(plan, "data", content)
	same(t, "used by one pack", ann.used(), len(content))
	// Sent again because the answer got lost: stored and counted once.
	a := ann.put(plan+"/packs/"+id, content).good()
	same(t, "the same again", say(a.Status, a.at("existing"), a.str("pack", "id"), ann.used()), say(200, true, id, len(content)))
	// Another one under the same id never replaces it.
	for _, other := range []string{strings.Repeat("x", len(content)), content[1:], content + "x"} {
		ann.put(plan+"/packs/"+id, other).is(409, "PACK_CONFLICT")
	}
	ann.put(plan+"/packs/"+id+"?kind=manifest", content).is(409, "PACK_CONFLICT")
	second := ann.plan(0)
	ann.put(second+"/packs/"+id, content).is(409, "PACK_CONFLICT")

	a = ann.get(plan + "/packs/" + id).good()
	sum := sha256.Sum256([]byte(content))
	same(t, "read back", say(string(a.Raw) == content, a.Header.Get("X-Pack-Sha256"), a.Header.Get("Content-Type")), say(true, hex.EncodeToString(sum[:]), "application/octet-stream"))
	if stored := one[string](w, `SELECT sha256 FROM backup_packs`); stored != hex.EncodeToString(sum[:]) {
		t.Errorf("another checksum is stored: %s", stored)
	}

	// Two tabs send the same pack at the same moment.
	both, twice := make(chan *answer, 2), uuid.NewString()
	for range 2 {
		go func() { both <- ann.put(plan+"/packs/"+twice, noise(1000)) }()
	}
	first, last := (<-both).good(), (<-both).good()
	if first.Status+last.Status != 201+200 && first.Status+last.Status != 201+201 {
		t.Errorf("both at once: %d and %d", first.Status, last.Status)
	}
	same(t, "used by both", ann.used(), len(content)+1000)

	// What is not complete or not allowed leaves nothing behind.
	contents := func() int { return one[int](w, `SELECT count(*) FROM blobs`) }
	was, blobs := ann.used(), contents()
	ann.put(plan+"/packs/"+uuid.NewString()+"?kind=other", "x").is(400, "INVALID_REQUEST")
	ann.put(plan+"/packs/"+uuid.NewString(), "").is(400, "INVALID_REQUEST")
	ann.put(plan+"/packs/not-an-id", "x").is(404, "NOT_FOUND")
	req := ann.request("PUT", plan+"/packs/"+uuid.NewString(), strings.Repeat("x", 100))
	req.ContentLength = -1
	ann.send(req).is(400, "INVALID_REQUEST")
	req = ann.request("PUT", plan+"/packs/"+uuid.NewString(), "only half of it")
	req.Body, req.ContentLength = io.NopCloser(strings.NewReader("only half")), 15
	ann.send(req).is(400, "INCOMPLETE")
	req = ann.request("PUT", plan+"/packs/"+uuid.NewString(), "x")
	req.ContentLength = 16<<20 + 256<<10 + 1
	same(t, "the largest pack", ann.send(req).is(413, "TOO_LARGE").num("most"), 16<<20+256<<10)
	w.h.Room = func(int64) bool { return false }
	ann.put(plan+"/packs/"+uuid.NewString(), content).is(507, "DISK_FULL")
	same(t, "sent again when the disk is full", ann.put(plan+"/packs/"+id, content).good().Status, 200)
	w.h.Room = nil
	w.exec(`UPDATE spaces SET quota_bytes = used_bytes + 1000 WHERE owner_id = $1`, ann.id)
	ann.put(plan+"/packs/"+uuid.NewString(), content).is(409, "QUOTA_EXCEEDED")
	same(t, "afterwards", say(ann.used(), contents(), len(ann.packs(plan))), say(was, blobs, 2))

	// What the disk changed is not handed out as if it were right.
	w.damage(one[uuid.UUID](w, `SELECT blob_id FROM backup_packs WHERE id = $1`, id), 10)
	if a := ann.get(plan + "/packs/" + id); a.Status == 200 && !a.Cut {
		t.Errorf("a damaged pack: %d, %d bytes", a.Status, len(a.Raw))
	}
}

func TestFolderBackupSnapshots(t *testing.T) {
	w := newWorld(t)
	w.owner()
	ann := w.person(company.Member, "ann")
	plan, other := ann.plan(0), ann.plan(0)
	one1, both, m1 := ann.pack(plan, "data", noise(3000)), ann.pack(plan, "data", noise(5000)), ann.pack(plan, "manifest", noise(700))
	elsewhere, nowhere := ann.pack(other, "data", noise(100)), uuid.NewString()

	// A snapshot whose packs are not all here is not saved: it could not be
	// restored.
	a := ann.commit(plan, uuid.NewString(), m1, one1, nowhere, elsewhere).is(409, "PACKS_MISSING")
	missing := []string{a.str("missing", 0), a.str("missing", 1)}
	slices.Sort(missing)
	want := []string{nowhere, elsewhere}
	slices.Sort(want)
	same(t, "missing", say(a.len("missing"), missing), say(2, want))
	same(t, "content as the list", ann.commit(plan, uuid.NewString(), one1, both).is(409, "PACKS_MISSING").str("missing", 0), one1)
	ann.post(plan+"/snapshots", obj{"id": uuid.NewString(), "manifest_pack_id": m1, "pack_ids": []string{one1}, "summary_enc": "3 files"}).is(400, "INVALID_REQUEST")
	ann.post(plan+"/snapshots", obj{"pack_ids": []string{one1}, "summary_enc": under(0, 9)}).is(400, "INVALID_REQUEST")
	same(t, "snapshots", ann.get(plan+"/snapshots").good().len("snapshots"), 0)

	s1, s2 := uuid.NewString(), uuid.NewString()
	a = ann.commit(plan, s1, m1, one1, both, one1).good()
	same(t, "a snapshot", say(a.Status, a.str("snapshot", "id"), a.num("snapshot", "pack_count"), a.num("snapshot", "stored_bytes"), a.at("snapshot", "locked_until")), say(201, s1, 2, 8700, nil))
	same(t, "sent again", ann.commit(plan, s1, m1, one1, both).good().str("snapshot", "id"), s1)
	ann.commit(plan, uuid.NewString(), m1, one1).is(409, "PACKS_MISSING") // a list describes one snapshot
	third, m2 := ann.pack(plan, "data", noise(2000)), ann.pack(plan, "manifest", noise(600))
	ann.commit(plan, s2, m2, both, third).good()
	running := ann.pack(plan, "data", noise(900)) // a run that is still going on

	// Deleting one frees what only that one needed.
	was := ann.used()
	a = ann.post(plan+"/snapshots/delete", obj{"ids": []string{s1}}).good()
	same(t, "deleted", say(a.str("deleted", 0), a.len("locked"), a.num("freed_bytes"), was-ann.used()), say(s1, 0, 3700, 3700))
	left := ann.packs(plan)
	same(t, "what is left", say(slices.Contains(left, one1), slices.Contains(left, m1), slices.Contains(left, both), slices.Contains(left, third), slices.Contains(left, running)), "false false true true true")
	ann.get(plan+"/packs/"+one1).is(404, "NOT_FOUND")
	same(t, "contents", one[int](w, `SELECT count(*) FROM blobs`), 5)

	// A cancelled run takes its own packs back, and nothing that is in use.
	a = ann.post(plan+"/packs/discard", obj{"ids": []string{running, both, elsewhere}}).good()
	same(t, "discarded", say(a.num("discarded"), a.num("freed_bytes"), len(ann.packs(plan))), "1 900 3")
	for _, path := range []string{"/packs/discard", "/snapshots/delete"} {
		ann.post(plan+path, obj{"ids": []string{}}).is(400, "INVALID_REQUEST")
	}
	many := make([]string, 5001)
	for i := range many {
		many[i] = s2
	}
	ann.post(plan+"/snapshots/delete", obj{"ids": many}).is(400, "INVALID_REQUEST")

	a = ann.delete(plan).good()
	same(t, "the plan", say(a.num("freed_bytes"), ann.used(), one[int](w, `SELECT count(*) FROM blobs`)), "7600 100 1")
	same(t, "in the audit log", say(w.audited("backup.plan_deleted", `details::jsonb->>'bytes' = '7600'`), w.audited("backup.snapshots_deleted")), "1 1")
}

// A lock is for the day when somebody else has the account: a program that
// deletes backups before it encrypts a computer, for example. So nothing that a
// signed-in person can do ends one.
func TestFolderBackupLocks(t *testing.T) {
	w := newWorld(t)
	w.owner()
	ann := w.person(company.Member, "ann")
	plan := ann.plan(7)
	data, m := ann.pack(plan, "data", noise(1000)), ann.pack(plan, "manifest", noise(100))
	s := uuid.NewString()
	until := func(a *answer) time.Time {
		t.Helper()
		at, err := time.Parse(time.RFC3339Nano, a.str("snapshot", "locked_until"))
		w.ok(err)
		return at
	}
	lock := until(ann.commit(plan, s, m, data).good())
	if d := time.Until(lock) - 7*24*time.Hour; d.Abs() > time.Minute {
		t.Errorf("locked until %v", lock)
	}

	a := ann.post(plan+"/snapshots/delete", obj{"ids": []string{s}}).good()
	same(t, "deleting it", say(a.len("deleted"), a.str("locked", 0, "id"), a.num("freed_bytes")), say(0, s, 0))
	if ann.delete(plan).is(409, "BACKUP_LOCKED").str("locked_until") == "" {
		t.Error("until when?")
	}
	same(t, "discarding its packs", ann.post(plan+"/packs/discard", obj{"ids": []string{data, m}}).good().num("discarded"), 0)
	snap := plan + "/snapshots/" + s
	same(t, "a shorter lock", until(ann.patch(snap, obj{"lock_days": 1}).good()).Equal(lock), true)
	for _, days := range []int{0, -1, 366} {
		ann.patch(snap, obj{"lock_days": days}).is(400, "INVALID_REQUEST")
	}
	longer := until(ann.patch(snap, obj{"lock_days": 30}).good())
	same(t, "a longer lock", longer.After(lock.Add(20*24*time.Hour)), true)
	pinned := ann.patch(snap, obj{"pinned": true}).good()
	same(t, "pinned", say(pinned.at("snapshot", "pinned"), until(pinned).Equal(longer)), "true true")

	// Without a lock from now on, but not for what is locked.
	ann.patch(plan, obj{"lock_days": 0}).good()
	same(t, "in the audit log", w.audited("backup.lock_changed", `details::jsonb->>'from' = '7'`, `details::jsonb->>'to' = '0'`), 1)
	s2 := uuid.NewString()
	same(t, "a new one", ann.commit(plan, s2, ann.pack(plan, "manifest", noise(50)), data).good().at("snapshot", "locked_until"), nil)
	same(t, "still locked", ann.post(plan+"/snapshots/delete", obj{"ids": []string{s, s2}}).good().len("locked"), 1)
	same(t, "its packs", say(len(ann.packs(plan)), string(ann.get(plan+"/packs/"+data).good().Raw) == noise(1000)), "2 true")

	w.exec(`UPDATE backup_snapshots SET locked_until = now() - interval '1 second'`) // the time has passed
	same(t, "after the lock", ann.post(plan+"/snapshots/delete", obj{"ids": []string{s}}).good().str("deleted", 0), s)
	ann.delete(plan).good()
	same(t, "afterwards", say(ann.used(), one[int](w, `SELECT count(*) FROM blobs`)), "0 0")
}

// Packs that no snapshot uses wait a week for their run to go on.
func TestAbandonedPacks(t *testing.T) {
	w := newWorld(t, func(c *config.Config) {})
	w.owner()
	ann := w.person(company.Member, "ann")
	plan := ann.plan(0)
	used, m := ann.pack(plan, "data", noise(1000)), ann.pack(plan, "manifest", noise(100))
	ann.commit(plan, uuid.NewString(), m, used).good()
	abandoned, recent := ann.pack(plan, "data", noise(2000)), ann.pack(plan, "data", noise(3000))
	w.exec(`UPDATE backup_packs SET created_at = now() - interval '8 days' WHERE id <> $1`, recent)
	freed, err := w.d.DeleteAbandonedBackupPacks(w.ctx, api.BackupPacksKept)
	w.ok(err)
	left := ann.packs(plan)
	same(t, "freed", say(freed, len(left), slices.Contains(left, abandoned), slices.Contains(left, recent), ann.used()), "2000 3 false true 4100")
}

// To anybody else, administrators included, somebody's backups are like ones
// that do not exist.
func TestForeignBackups(t *testing.T) {
	w := newWorld(t)
	owner := w.owner()
	ann, bob := w.person(company.Member, "ann"), w.person(company.Member, "bob")
	plan := ann.plan(0)
	data, m, s := ann.pack(plan, "data", noise(100)), ann.pack(plan, "manifest", noise(10)), uuid.NewString()
	ann.commit(plan, s, m, data).good()
	free := ann.pack(plan, "data", noise(20))
	was := say(ann.packs(plan), string(ann.get(plansURL).good().Raw))

	real := strings.NewReplacer("{plan}", plan, "{pack}", data, "{free}", free, "{snapshot}", s)
	for _, c := range []struct {
		method, path string
		body         func(id string) any
	}{
		{"PATCH", "{plan}", func(string) any { return obj{"state_enc": under(0, 9)} }},
		{"DELETE", "{plan}", nil},
		{"GET", "{plan}/packs", nil},
		{"PUT", "{plan}/packs/" + uuid.NewString(), func(string) any { return "abc" }},
		{"PUT", "{plan}/packs/{pack}", func(string) any { return noise(100) }},
		{"GET", "{plan}/packs/{pack}", nil},
		{"POST", "{plan}/packs/discard", func(string) any { return obj{"ids": []string{free}} }},
		{"GET", "{plan}/snapshots", nil},
		{"POST", "{plan}/snapshots", func(string) any {
			return obj{"id": uuid.NewString(), "manifest_pack_id": m, "pack_ids": []string{data}, "summary_enc": under(0, 9)}
		}},
		{"PATCH", "{plan}/snapshots/{snapshot}", func(string) any { return obj{"lock_days": 365} }},
		{"POST", "{plan}/snapshots/delete", func(string) any { return obj{"ids": []string{s}} }},
	} {
		invented := strings.NewReplacer("{plan}", plansURL+"/"+uuid.NewString(), "{pack}", uuid.NewString(), "{snapshot}", uuid.NewString())
		for _, who := range []*person{bob, owner} {
			var body any
			if c.body != nil {
				body = c.body("")
			}
			a, b := who.do(c.method, real.Replace(c.path), body).is(404, "NOT_FOUND"), who.do(c.method, invented.Replace(c.path), body)
			same(t, c.method+" "+c.path, say(a.Status, string(a.Raw)), say(b.Status, string(b.Raw)))
		}
	}
	// A plan of one's own does not help either.
	his := bob.plan(0)
	for _, path := range []string{"/packs/" + data, "/packs/" + free} {
		bob.get(his+path).is(404, "NOT_FOUND")
	}
	bob.patch(his+"/snapshots/"+s, obj{"pinned": true}).is(404, "NOT_FOUND")
	bob.commit(his, uuid.NewString(), m, data).is(409, "PACKS_MISSING")
	bob.commit(his, s, bob.pack(his, "manifest", "x")).is(404, "NOT_FOUND")
	a := bob.post(his+"/snapshots/delete", obj{"ids": []string{s}}).good()
	same(t, "deleting hers through his plan", say(a.len("deleted"), a.len("locked")), "0 0")
	same(t, "what Ann has", say(ann.packs(plan), string(ann.get(plansURL).good().Raw)), was)
}
