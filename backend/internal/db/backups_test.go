package db_test

import (
	"strings"
	"testing"
	"time"

	"github.com/google/uuid"

	"avikeep/internal/db"
	"avikeep/internal/dbtest"
)

func TestFolderBackups(t *testing.T) {
	w := newWorld(t)
	mia, tom := w.member("mia"), w.member("tom")
	plan := uuid.New()
	w.ok(w.d.CreateBackupPlan(w.ctx, mia, plan, "2.key", "2.config", 0, 20))
	w.fails(db.ErrIDTaken, w.d.CreateBackupPlan(w.ctx, mia, plan, "2.key", "2.config", 0, 20))
	w.fails(db.ErrNotFound, w.d.CreateBackupPlan(w.ctx, tom, plan, "2.key", "2.config", 0, 20))
	pack := func(kind string, size int) uuid.UUID {
		t.Helper()
		id := uuid.New()
		w.ok(w.d.InsertBackupPack(w.ctx, mia.ID, plan, db.BackupPack{ID: id, Kind: kind, SizeBytes: int64(size), SHA256: dbtest.Hex(32)}, w.content(strings.Repeat("x", size))))
		return id
	}
	shared, only1, only2 := pack("data", 10), pack("data", 20), pack("data", 40)
	commit := func(packs ...uuid.UUID) uuid.UUID {
		t.Helper()
		id := uuid.New()
		n := db.NewBackupSnapshot{ID: id, Manifest: pack("manifest", 1), Packs: packs, SummaryEnc: "2.s"}
		s, missing, err := w.d.CommitBackupSnapshot(w.ctx, mia.ID, plan, n, 100)
		w.ok(err)
		if len(missing) != 0 || s.PackCount != len(packs) {
			t.Fatalf("got %+v, missing %v", s, missing)
		}
		// Sent again after a lost answer.
		if again, _, err := w.d.CommitBackupSnapshot(w.ctx, mia.ID, plan, n, 100); err != nil || again.ID != id {
			t.Fatalf("got %+v, %v", again, err)
		}
		return id
	}
	first, second := commit(shared, only1), commit(shared, only2)
	nowhere := uuid.New()
	manifest := pack("manifest", 1)
	_, missing, err := w.d.CommitBackupSnapshot(w.ctx, mia.ID, plan, db.NewBackupSnapshot{ID: uuid.New(), Manifest: manifest, Packs: []uuid.UUID{shared, nowhere}}, 100)
	w.fails(db.ErrBackupPacksMissing, err)
	if len(missing) != 1 || missing[0] != nowhere {
		t.Errorf("missing %v", missing)
	}
	// Somebody else reaches none of it.
	_, _, err = w.d.GetBackupPack(w.ctx, tom.ID, plan, shared)
	w.fails(db.ErrNotFound, err)
	_, _, err = w.d.DeleteBackupPlan(w.ctx, tom, plan)
	w.fails(db.ErrNotFound, err)

	// A pack that another snapshot needs stays.
	out, err := w.d.DeleteBackupSnapshots(w.ctx, mia, plan, []uuid.UUID{first})
	w.ok(err)
	if len(out.Deleted) != 1 || out.FreedBytes != 21 {
		t.Errorf("got %+v", out)
	}
	_, b, err := w.d.GetBackupPack(w.ctx, mia.ID, plan, shared)
	w.ok(err)
	if w.read(b) != strings.Repeat("x", 10) {
		t.Error("the wrong content")
	}
	// Locked: neither the snapshot nor the plan goes, and a lock only grows.
	w.ok(func() error {
		_, err := w.d.UpdateBackupPlan(w.ctx, mia, plan, db.BackupPlanPatch{LockDays: ptr(7)})
		return err
	}())
	locked := commit(shared)
	if _, err := w.d.UpdateBackupSnapshot(w.ctx, mia.ID, plan, locked, nil, ptr(1)); err != nil {
		t.Error(err)
	}
	if !value[bool](w, `SELECT locked_until > now() + interval '6 days' FROM backup_snapshots WHERE id = $1`, locked) {
		t.Error("a lock was made shorter")
	}
	out, err = w.d.DeleteBackupSnapshots(w.ctx, mia, plan, []uuid.UUID{second, locked})
	w.ok(err)
	if len(out.Deleted) != 1 || len(out.Locked) != 1 || out.Locked[0].ID != locked || out.FreedBytes != 41 {
		t.Errorf("got %+v", out)
	}
	_, until, err := w.d.DeleteBackupPlan(w.ctx, mia, plan)
	w.fails(db.ErrBackupLocked, err)
	if until == nil {
		t.Error("until when?")
	}
	// Two devices edit the same plan.
	if rev, err := w.d.UpdateBackupPlan(w.ctx, mia, plan, db.BackupPlanPatch{ConfigEnc: ptr("2.a"), Revision: 1}); err != nil || rev != 2 {
		t.Errorf("revision %d, %v", rev, err)
	}
	if rev, err := w.d.UpdateBackupPlan(w.ctx, mia, plan, db.BackupPlanPatch{ConfigEnc: ptr("2.b"), Revision: 1}); err != db.ErrRevisionConflict || rev != 2 {
		t.Errorf("revision %d, %v", rev, err)
	}
	// What an interrupted run left behind.
	w.exec(`UPDATE backup_packs SET created_at = now() - interval '8 days' WHERE NOT committed`)
	young := pack("data", 5)
	if freed, err := w.d.DeleteAbandonedBackupPacks(w.ctx, 7*24*time.Hour); err != nil || freed != 1 {
		t.Errorf("freed %d, %v", freed, err)
	}
	if n, freed, err := w.d.DiscardBackupPacks(w.ctx, mia.ID, plan, []uuid.UUID{young, shared}); err != nil || n != 1 || freed != 5 {
		t.Errorf("discarded %d (%d bytes), %v", n, freed, err)
	}
	p, err := w.d.GetBackupPlan(w.ctx, mia.ID, plan)
	w.ok(err)
	if p.SnapshotCount != 1 || p.LockedCount != 1 || p.StoredBytes != 11 || p.PendingBytes != 0 {
		t.Errorf("got %+v", p)
	}
	w.consistent()
	// Room is checked with everything else in the person's space.
	w.ok(w.d.ChangeSpace(w.ctx, w.owner, w.personal(mia), db.SpaceChange{Quota: ptr(ptr(int64(15)))}))
	big := w.content("12345")
	w.fails(db.ErrQuota, w.d.InsertBackupPack(w.ctx, mia.ID, plan, db.BackupPack{ID: uuid.New(), Kind: "data", SizeBytes: 5, SHA256: "x"}, big))
	w.ok(w.d.DropBlob(w.ctx, big.ID))
	w.exec(`UPDATE backup_snapshots SET locked_until = now()`)
	if freed, _, err := w.d.DeleteBackupPlan(w.ctx, mia, plan); err != nil || freed != 11 {
		t.Errorf("freed %d, %v", freed, err)
	}
	if n := value[int](w, `SELECT count(*) FROM blobs`); n != 0 {
		t.Errorf("%d contents stayed", n)
	}
	w.consistent()
}
