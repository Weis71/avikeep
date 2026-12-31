package db_test

import (
	"context"
	"errors"
	"fmt"
	"testing"

	"github.com/google/uuid"

	"avikeep/internal/audit"
	"avikeep/internal/blob"
	"avikeep/internal/company"
	"avikeep/internal/db"
	"avikeep/internal/dbtest"
)

// world is a company with an owner, for one test.
type world struct {
	*testing.T
	ctx   context.Context
	d     *db.DB
	blobs *blob.Store
	owner db.Actor
}

func newWorld(t *testing.T) *world {
	t.Helper()
	t.Parallel()
	d := dbtest.New(t)
	return &world{T: t, ctx: context.Background(), d: d, blobs: dbtest.Blobs(t, d), owner: dbtest.Owner(t, d)}
}

// person makes an account with a role.
func (w *world) person(role company.Role, name string) db.Actor {
	w.Helper()
	return dbtest.Person(w, w.d, w.owner, role, name)
}

func (w *world) member(name string) db.Actor { w.Helper(); return w.person(company.Member, name) }

// ok ends the test when something that has to work does not.
func (w *world) ok(err error) {
	w.Helper()
	if err != nil {
		w.Fatal(err)
	}
}

// fails ends the test unless err is the expected one.
func (w *world) fails(want, err error) {
	w.Helper()
	if !errors.Is(err, want) {
		w.Fatalf("got %v, want %v", err, want)
	}
}

// personal returns a person's own space.
func (w *world) personal(who db.Actor) uuid.UUID {
	w.Helper()
	s, err := w.d.PersonalSpace(w.ctx, who.ID)
	w.ok(err)
	return s.ID
}

// team makes a team folder.
func (w *world) team(name string, managers ...db.Actor) uuid.UUID {
	w.Helper()
	n := db.NewTeamFolder{Name: name}
	for _, m := range managers {
		n.Managers = append(n.Managers, m.ID)
	}
	id, err := w.d.CreateTeamFolder(w.ctx, w.owner, n)
	w.ok(err)
	return id
}

func (w *world) folder(who db.Actor, space uuid.UUID, parent *uuid.UUID, name string) *db.Item {
	w.Helper()
	it, err := w.d.CreateFolder(w.ctx, who, space, parent, name, db.Ask)
	w.ok(err)
	return it
}

func (w *world) upload(who db.Actor, space uuid.UUID, parent *uuid.UUID, name, content string) *db.Item {
	w.Helper()
	return dbtest.Upload(w, w.d, w.blobs, who, space, parent, name, content)
}

// trash deletes things and returns their entries in the trash.
func (w *world) trash(who db.Actor, ids ...uuid.UUID) []uuid.UUID {
	w.Helper()
	entries, err := w.d.TrashItems(w.ctx, who, ids)
	w.ok(err)
	if len(entries) != len(ids) {
		w.Fatalf("%d entries for %d things", len(entries), len(ids))
	}
	return entries
}

func (w *world) grant(by db.Actor, space uuid.UUID, item *uuid.UUID, to db.Actor, role int) {
	w.Helper()
	_, err := w.d.SetGrant(w.ctx, by, db.GrantTarget{Space: space, Item: item}, db.Principal{UserID: &to.ID}, role)
	w.ok(err)
}

// value reads one value straight from the database.
func value[T any](w *world, sql string, args ...any) T {
	w.Helper()
	var v T
	if err := w.d.Pool.QueryRow(w.ctx, sql, args...).Scan(&v); err != nil {
		w.Fatalf("%s: %v", sql, err)
	}
	return v
}

func (w *world) exec(sql string, args ...any) {
	w.Helper()
	if _, err := w.d.Pool.Exec(w.ctx, sql, args...); err != nil {
		w.Fatalf("%s: %v", sql, err)
	}
}

// log returns the audit entries with an action, the latest first.
func (w *world) log(action string) []audit.Entry {
	w.Helper()
	list, err := w.d.ListAudit(w.ctx, db.AuditFilter{Actions: []string{action}}, 100)
	w.ok(err)
	return list
}

// logged expects this many entries with an action and returns the latest.
func (w *world) logged(action string, n int) audit.Entry {
	w.Helper()
	list := w.log(action)
	if len(list) != n {
		w.Fatalf("%d entries for %s, want %d", len(list), action, n)
	}
	if n == 0 {
		return audit.Entry{}
	}
	return list[0]
}

// consistent checks what must hold after every test: usage follows content,
// nothing unused is kept, and the audit log proves itself.
func (w *world) consistent() {
	w.Helper()
	for what, sql := range map[string]string{
		"used bytes of a space": `SELECT count(*) FROM spaces s WHERE s.used_bytes <>
			(SELECT COALESCE(sum(size_bytes), 0) FROM items WHERE space_id = s.id) + (SELECT COALESCE(sum(size_bytes), 0) FROM file_versions WHERE space_id = s.id)
			+ (SELECT COALESCE(sum(size_bytes), 0) FROM backup_packs WHERE user_id = s.owner_id)
			+ (SELECT COALESCE(sum(octet_length(content)), 0) FROM workspace_document_content WHERE user_id = s.owner_id)
			+ (SELECT COALESCE(sum(octet_length(content)), 0) FROM workspace_document_versions WHERE user_id = s.owner_id)
			+ (SELECT COALESCE(sum(b.size_bytes), 0) FROM workspace_collab_content c JOIN blobs b ON b.id = c.blob_id WHERE c.user_id = s.owner_id)
			+ (SELECT COALESCE(sum(octet_length(title_enc) + octet_length(body_enc)), 0) FROM ai_conversations WHERE user_id = s.owner_id)`,
		"reserved bytes of a space": `SELECT count(*) FROM spaces s WHERE s.reserved_bytes <> (SELECT COALESCE(sum(reserved_bytes), 0) FROM uploads WHERE space_id = s.id)`,
		"unused content":            `SELECT count(*) FROM blobs b WHERE NOT EXISTS (SELECT 1 FROM blob_uses u WHERE u.blob_id = b.id)`,
		"wrong ancestors": `WITH RECURSIVE tree (id, path) AS (SELECT id, '{}'::uuid[] FROM items WHERE parent_id IS NULL
			UNION ALL SELECT i.id, t.path || t.id FROM items i JOIN tree t ON i.parent_id = t.id)
			SELECT count(*) FROM items i LEFT JOIN tree t USING (id) WHERE t.path IS DISTINCT FROM i.ancestors`,
	} {
		if n := value[int](w, sql); n != 0 {
			w.Errorf("%s: %d rows", what, n)
		}
	}
	wrong, err := w.d.CheckUsage(w.ctx)
	w.ok(err)
	if wrong != 0 {
		w.Errorf("CheckUsage found %d spaces", wrong)
	}
	r, err := w.d.VerifyAudit(w.ctx)
	w.ok(err)
	if !r.OK {
		w.Errorf("audit log: %+v", r)
	}
}

func ptr[T any](v T) *T { return &v }

func second[A, B any](_ A, b B) B { return b }

func text(v any) string { return fmt.Sprint(v) }
