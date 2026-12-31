package db_test

import (
	"slices"
	"strings"
	"sync"
	"testing"
	"time"

	"avikeep/internal/audit"
	"avikeep/internal/db"
)

func TestAuditIsWrittenInOrderAndFound(t *testing.T) {
	w := newWorld(t)
	before := value[int](w, `SELECT count(*) FROM audit_log`)
	var wg sync.WaitGroup
	for range 40 {
		wg.Go(func() {
			if err := w.d.Record(w.ctx, w.owner, db.Event{Action: "test.many", TargetLabel: "Grüße\x00\xff", Details: map[string]any{"n": 1}}); err != nil {
				t.Error(err)
			}
		})
	}
	wg.Wait()
	list, err := w.d.ListAudit(w.ctx, db.AuditFilter{Actions: []string{"test."}}, 100)
	w.ok(err)
	if len(list) != 40 {
		t.Fatalf("%d entries", len(list))
	}
	for i := 1; i < len(list); i++ {
		if list[i-1].Seq != list[i].Seq+1 || list[i-1].PrevHash != list[i].Hash {
			t.Fatalf("entries %d and %d do not follow each other", list[i-1].Seq, list[i].Seq)
		}
	}
	if got := list[0]; got.TargetLabel != "Grüße\uFFFD" || got.ActorEmail != w.owner.Email || got.Result != audit.Success || got.ActorRole != "owner" {
		t.Errorf("got %+v", got)
	}
	if n := value[int](w, `SELECT last_seq FROM audit_head`); n != before+40 {
		t.Errorf("the log ends at %d", n)
	}
	page, err := w.d.ListAudit(w.ctx, db.AuditFilter{Actions: []string{"test."}, Before: list[9].Seq}, 10)
	w.ok(err)
	if len(page) != 10 || page[0].Seq != list[10].Seq {
		t.Error("the second page does not follow the first")
	}
	for name, f := range map[string]db.AuditFilter{
		"another name": {Actions: []string{"test"}}, "a failure": {Actions: []string{"test."}, Result: audit.Failure},
		"later": {Actions: []string{"test."}, From: time.Now().Add(time.Hour)}, "earlier": {Actions: []string{"test."}, To: time.Now().Add(-time.Hour)},
		"other text": {Actions: []string{"test."}, Search: "%"}, "another person": {Actions: []string{"test."}, AboutUser: w.member("bob").ID},
	} {
		if list, err := w.d.ListAudit(w.ctx, f, 10); err != nil || len(list) != 0 {
			t.Errorf("%s: %d entries, %v", name, len(list), err)
		}
	}
	if list, err := w.d.ListAudit(w.ctx, db.AuditFilter{Search: "grüße"}, 10); err != nil || len(list) != 10 {
		t.Errorf("searching a name: %d, %v", len(list), err)
	}
	actions, err := w.d.AuditActions(w.ctx)
	w.ok(err)
	if !slices.Contains(actions, "test.many") || !slices.Contains(actions, "server.set_up") {
		t.Errorf("actions: %v", actions)
	}
	exported := 0
	w.ok(w.d.ExportAudit(w.ctx, db.AuditFilter{Actions: []string{"test."}}, func(audit.Entry) error { exported++; return nil }))
	if exported != 40 {
		t.Errorf("exported %d", exported)
	}
	w.consistent()
}

func TestAuditShowsEveryManipulation(t *testing.T) {
	w := newWorld(t)
	for i := range 10 {
		w.ok(w.d.Record(w.ctx, w.owner, db.Event{Action: "test.entry", TargetID: text(i)}))
	}
	w.consistent()
	last := value[int64](w, `SELECT last_seq FROM audit_head`)
	// The database itself refuses to change the log.
	for _, sql := range []string{`UPDATE audit_log SET actor_email = 'x' WHERE seq = $1`, `DELETE FROM audit_log WHERE seq = $1`} {
		if _, err := w.d.Pool.Exec(w.ctx, sql, last-3); err == nil || !strings.Contains(err.Error(), "AK003") {
			t.Errorf("%s: %v", sql, err)
		}
	}
	// Somebody with all rights in the database can switch that off. Then the
	// proof fails, wherever they change something.
	for name, sql := range map[string]string{
		"changed":          `UPDATE audit_log SET target_id = '999' WHERE seq = $1 - 3`,
		"another person":   `UPDATE audit_log SET actor_email = 'x' WHERE seq = $1 - 3`,
		"another time":     `UPDATE audit_log SET at = at - interval '1 day' WHERE seq = $1 - 3`,
		"removed":          `DELETE FROM audit_log WHERE seq = $1 - 3`,
		"the last removed": `DELETE FROM audit_log WHERE seq = $1`,
		"the end cut off":  `WITH x AS (DELETE FROM audit_log WHERE seq = $1) UPDATE audit_head SET last_seq = $1 - 1, last_hash = (SELECT hash FROM audit_log WHERE seq = $1 - 1)`,
		"the first gone":   `WITH x AS (DELETE FROM audit_log WHERE seq = 1 AND $1 > 0) UPDATE audit_head SET first_seq = 2, first_prev = (SELECT hash FROM audit_log WHERE seq = 1)`,
	} {
		tx, err := w.d.Pool.Begin(w.ctx)
		w.ok(err)
		if _, err := tx.Exec(w.ctx, `ALTER TABLE audit_log DISABLE TRIGGER audit_log_only_grows`); err != nil {
			t.Fatal(err)
		}
		if _, err := tx.Exec(w.ctx, sql, last); err != nil {
			t.Fatalf("%s: %v", name, err)
		}
		r, err := db.VerifyAuditIn(w.ctx, w.d, tx)
		w.ok(err)
		if r.OK || r.Reason == "" {
			t.Errorf("%s: not noticed: %+v", name, r)
		}
		w.ok(tx.Rollback(w.ctx))
	}
	w.consistent()
}

func TestAuditKeepsWhatThePolicySays(t *testing.T) {
	w := newWorld(t)
	longAgo := time.Now().AddDate(0, 0, -100)
	for i := range 5 {
		w.ok(db.RecordAt(w.ctx, w.d, w.owner, db.Event{Action: "test.old", TargetID: text(i)}, longAgo))
	}
	w.ok(w.d.Record(w.ctx, w.owner, db.Event{Action: "test.new"}))
	if n, err := w.d.PruneAudit(w.ctx); err != nil || n != 0 {
		t.Fatalf("without a limit %d entries went, %v", n, err)
	}
	old := value[int64](w, `SELECT max(seq) FROM audit_log WHERE action = 'test.old'`)
	c, err := w.d.GetCompany(w.ctx)
	w.ok(err)
	c.Policy.AuditKeepDays = ptr(90)
	_, err = w.d.UpdatePolicy(w.ctx, w.owner, c.Policy)
	w.ok(err)
	if n, err := w.d.PruneAudit(w.ctx); err != nil || n != old {
		t.Fatalf("%d entries went, want %d, %v", n, old, err)
	}
	if first := value[int64](w, `SELECT min(seq) FROM audit_log`); first != old+1 {
		t.Errorf("the log starts at %d", first)
	}
	w.logged("test.new", 1)
	if e := w.logged("audit.pruned", 1); e.ActorID != "" || !strings.Contains(e.Details, `"entries":`+text(old)) {
		t.Errorf("got %+v", e)
	}
	w.consistent()
	if n, err := w.d.PruneAudit(w.ctx); err != nil || n != 0 {
		t.Fatalf("again: %d, %v", n, err)
	}
	// The part that is gone is still missed when somebody hides it.
	w.exec(`UPDATE audit_head SET first_seq = first_seq - 1`)
	if r, err := w.d.VerifyAudit(w.ctx); err != nil || r.OK {
		t.Errorf("a changed start was not noticed: %+v, %v", r, err)
	}
}
