package db_test

import (
	"errors"
	"testing"
	"time"

	"github.com/google/uuid"

	"avikeep/internal/blob"
	"avikeep/internal/db"
)

func TestContentIsRemovedWithItsLastUse(t *testing.T) {
	w := newWorld(t)
	mia := w.member("mia")
	home := w.personal(mia)
	it := w.upload(mia, home, nil, "a.txt", "hello")
	copied, err := w.d.CopyItems(w.ctx, mia, []uuid.UUID{it.ID}, home, nil)
	w.ok(err)
	if n := value[int](w, `SELECT count(*) FROM blobs`); n != 1 {
		t.Fatalf("a copy made %d contents", n)
	}
	purge := func(id uuid.UUID) {
		t.Helper()
		w.trash(mia, id)
		if n, err := w.d.EmptyTrash(w.ctx, mia, home); err != nil || n != 1 {
			t.Fatalf("emptied %d, %v", n, err)
		}
	}
	purge(it.ID)
	if waiting, _, err := w.d.BlobDeletionsWaiting(w.ctx); err != nil || waiting != 0 {
		t.Errorf("content still used by the copy waits for removal: %d, %v", waiting, err)
	}
	var id uuid.UUID
	w.ok(w.d.EachBlob(w.ctx, func(b blob.Info) error { id = b.ID; return nil }))
	purge(copied[0])
	w.consistent()

	removed := 0
	remove := func(b db.BlobDeletion) error {
		if b.ID != id || b.Chunks != 1 {
			t.Errorf("got %+v", b)
		}
		removed++
		return w.blobs.Delete(w.ctx, b.ID, b.Chunks)
	}
	// Ten minutes later, so a download that is running can end.
	if done, failed, err := w.d.RemoveDeletedBlobs(w.ctx, 10, remove); err != nil || done+failed != 0 {
		t.Errorf("removed at once: %d, %d, %v", done, failed, err)
	}
	due := func() { w.exec(`UPDATE blob_deletions SET not_before = now()`) }
	due()
	// Not while a server backup copies the objects.
	tx, err := w.d.Pool.Begin(w.ctx)
	w.ok(err)
	_, err = tx.Exec(w.ctx, `SELECT pg_advisory_xact_lock($1)`, db.BackupLockID)
	w.ok(err)
	if done, _, err := w.d.RemoveDeletedBlobs(w.ctx, 10, remove); err != nil || done != 0 || removed != 0 {
		t.Errorf("removed during a backup: %d, %v", done, err)
	}
	w.ok(tx.Rollback(w.ctx))
	// A store that is away: it is tried again later.
	if done, failed, err := w.d.RemoveDeletedBlobs(w.ctx, 10, func(db.BlobDeletion) error { return errors.New("away") }); err != nil || done != 0 || failed != 1 {
		t.Errorf("done %d, failed %d, %v", done, failed, err)
	}
	if waiting, failing, err := w.d.BlobDeletionsWaiting(w.ctx); err != nil || waiting != 1 || failing != 1 {
		t.Errorf("waiting %d, failing %d, %v", waiting, failing, err)
	}
	if done, _, err := w.d.RemoveDeletedBlobs(w.ctx, 10, remove); err != nil || done != 0 {
		t.Errorf("tried again at once: %d, %v", done, err)
	}
	due()
	if done, _, err := w.d.RemoveDeletedBlobs(w.ctx, 10, remove); err != nil || done != 1 || removed != 1 {
		t.Errorf("done %d, removed %d, %v", done, removed, err)
	}
	if waiting, _, err := w.d.BlobDeletionsWaiting(w.ctx); err != nil || waiting != 0 {
		t.Errorf("waiting %d, %v", waiting, err)
	}
	names := 0
	w.ok(w.blobs.Objects().List(w.ctx, blob.Prefix, func(string, int64) error { names++; return nil }))
	if names != 0 {
		t.Errorf("%d objects stayed", names)
	}
}

func TestInterruptedWritesAreCleanedUp(t *testing.T) {
	w := newWorld(t)
	mia := w.member("mia")
	it := w.upload(mia, w.personal(mia), nil, "a.txt", "hello")
	stray := w.content("nobody uses this")
	if n, err := w.d.DeleteUnusedBlobs(w.ctx, time.Hour); err != nil || n != 0 {
		t.Errorf("a write that may still be running was removed: %d, %v", n, err)
	}
	w.exec(`UPDATE blobs SET created_at = now() - interval '2 hours'`)
	if n, err := w.d.DeleteUnusedBlobs(w.ctx, time.Hour); err != nil || n != 1 {
		t.Errorf("removed %d, %v", n, err)
	}
	if n := value[int](w, `SELECT count(*) FROM blobs WHERE id = $1`, stray.ID); n != 0 {
		t.Error("the wrong content went")
	}
	_, b, err := w.d.OpenFile(w.ctx, mia, it.ID, db.Viewed)
	w.ok(err)
	w.ok(w.d.DropBlob(w.ctx, b.ID)) // in use: stays
	if got := w.read(b); got != "hello" {
		t.Errorf("got %q", got)
	}
	w.consistent()
}

func TestAvatars(t *testing.T) {
	w := newWorld(t)
	mia := w.member("mia")
	_, _, _, err := w.d.GetAvatar(w.ctx, mia.ID)
	w.fails(db.ErrNotFound, err)
	w.ok(w.d.SetAvatar(w.ctx, mia.ID, w.content("one"), "image/png"))
	w.ok(w.d.SetAvatar(w.ctx, mia.ID, w.content("two!"), "image/webp"))
	b, mime, _, err := w.d.GetAvatar(w.ctx, mia.ID)
	w.ok(err)
	if mime != "image/webp" || w.read(b) != "two!" {
		t.Errorf("got %s %q", mime, w.read(b))
	}
	w.consistent()
	w.ok(w.d.RemoveAvatar(w.ctx, mia.ID))
	if n := value[int](w, `SELECT count(*) FROM blobs`); n != 0 {
		t.Errorf("%d contents stayed", n)
	}
	if n := value[int](w, `SELECT count(*) FROM blob_deletions`); n != 2 {
		t.Errorf("%d contents wait for removal", n)
	}
}
