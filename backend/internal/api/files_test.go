package api_test

import (
	"archive/zip"
	"bytes"
	"encoding/base64"
	"encoding/json"
	"fmt"
	"io"
	"net/http"
	"strings"
	"sync"
	"testing"
	"time"

	"github.com/google/uuid"

	"avikeep/internal/api"
	"avikeep/internal/blob"
	"avikeep/internal/company"
	"avikeep/internal/db"
)

// ── Helpers ─────────────────────────────────────────────────────────────────

// home is the id of the person's own space.
func (p *person) home() string {
	p.Helper()
	return p.get("/api/auth/me").good().str("storage", "space_id")
}

// upload sends a small file in one request, into the person's own space unless
// more says something else.
func (p *person) upload(name, content string, more ...obj) *answer {
	p.Helper()
	about := obj{"name": name, "mime": "text/plain"}
	for _, m := range more {
		for k, v := range m {
			about[k] = v
		}
	}
	if about["space_id"] == nil {
		about["space_id"] = p.home()
	}
	raw, err := json.Marshal(about)
	p.ok(err)
	req := p.request("POST", "/api/uploads/whole", content)
	req.Header.Set("X-Upload", base64.StdEncoding.EncodeToString(raw))
	return p.send(req)
}

func (p *person) folder(name string, more ...obj) string {
	p.Helper()
	about := obj{"name": name}
	for _, m := range more {
		for k, v := range m {
			about[k] = v
		}
	}
	if about["space_id"] == nil {
		about["space_id"] = p.home()
	}
	return p.post("/api/folders", about).good().str("id")
}

func (p *person) content(item string) string {
	p.Helper()
	return string(p.get("/api/items/" + item + "/content").good().Raw)
}

// names lists a folder.
func (p *person) names(space, parent string) string {
	p.Helper()
	a := p.get("/api/spaces/" + space + "/items?parent=" + parent).good()
	return joined(a, "items")
}

func joined(a *answer, list string) string {
	a.Helper()
	var out []string
	for i := range a.len(list) {
		out = append(out, a.str(list, i, "name"))
	}
	return strings.Join(out, ", ")
}

// team makes a team folder with these managers.
func (w *world) team(owner *person, name string, managers ...*person) string {
	w.Helper()
	var ids []uuid.UUID
	for _, m := range managers {
		ids = append(ids, m.id)
	}
	id, err := w.d.CreateTeamFolder(w.ctx, w.actor(owner), db.NewTeamFolder{Name: name, Managers: ids})
	w.ok(err)
	return id.String()
}

func (p *person) share(what, id string, to *person, role string) *answer {
	p.Helper()
	return p.put("/api/access/"+what+"/"+id, obj{"user_id": to.id, "role": role})
}

// same compares two things as they read.
func same(t *testing.T, what string, got, want any) {
	t.Helper()
	if fmt.Sprint(got) != fmt.Sprint(want) {
		t.Errorf("%s: %v, want %v", what, got, want)
	}
}

// say puts several things into one line, to compare them at once.
func say(all ...any) string { return strings.TrimSuffix(fmt.Sprintln(all...), "\n") }

// ── What somebody does with their own files ─────────────────────────────────

func TestOwnFiles(t *testing.T) {
	w := newWorld(t)
	owner := w.owner()
	ann := w.person(company.Member, "ann")
	home := ann.home()

	// Folders and files come, are listed and can be read again.
	docs := ann.folder("Documents")
	in := obj{"parent_id": docs}
	letter := ann.upload("Letter.txt", "Dear all", in).good().str("id")
	ann.upload("notes.md", "", in).good() // an empty file is a file
	same(t, "the folder", ann.names(home, docs), "Letter.txt, notes.md")
	same(t, "the space", ann.names(home, ""), "Documents")
	same(t, "the content", ann.content(letter), "Dear all")

	a := ann.get("/api/items/" + letter).good()
	same(t, "the way to it", a.str("path", 0, "name"), "Documents")
	same(t, "its role", a.str("item", "role"), "manager")
	same(t, "who changed it", a.str("item", "updated_by"), "Ann Example")

	// A folder that is somewhere else is not listed under this space.
	other := owner.folder("Elsewhere")
	ann.get("/api/spaces/"+home+"/items?parent="+other).is(404, "NOT_FOUND")
	ann.get("/api/spaces/"+home+"/items?parent=nonsense").is(400, "INVALID_REQUEST")

	// Names.
	ann.post("/api/folders", obj{"space_id": home, "name": "Documents"}).is(409, "NAME_TAKEN")
	ann.post("/api/folders", obj{"space_id": home, "name": "documents"}).is(409, "NAME_TAKEN")
	same(t, "a second folder", ann.post("/api/folders", obj{"space_id": home, "name": "Documents", "conflict": "rename"}).good().str("name"), "Documents (2)")
	same(t, "the same folder", ann.post("/api/folders", obj{"space_id": home, "name": "Documents", "conflict": "merge"}).good().str("id"), docs)
	ann.post("/api/folders", obj{"space_id": home, "name": "x", "conflict": "destroy"}).is(400, "INVALID_REQUEST")
	for _, bad := range []string{"", " ", ".", "..", "a/b", "a\x00b", strings.Repeat("x", 300)} {
		ann.post("/api/folders", obj{"space_id": home, "name": bad}).is(400, "BAD_NAME")
	}
	same(t, "a new name", ann.patch("/api/items/"+letter, obj{"name": "Letter final.txt"}).good().str("name"), "Letter final.txt")
	ann.patch("/api/items/"+letter, obj{"name": "NOTES.md"}).is(409, "NAME_TAKEN")

	// Moving and copying.
	archive := ann.folder("Archive")
	ann.post("/api/items/move", obj{"ids": []string{letter}, "space_id": home, "parent_id": archive}).good()
	same(t, "after moving", ann.names(home, archive), "Letter final.txt")
	ann.post("/api/items/move", obj{"ids": []string{archive}, "space_id": home, "parent_id": archive}).is(409, "BAD_PLACE")
	copied := ann.post("/api/items/copy", obj{"ids": []string{letter}, "space_id": home, "parent_id": archive}).good().str("ids", 0)
	same(t, "after copying", ann.names(home, archive), "Letter final (2).txt, Letter final.txt")
	same(t, "the copy", ann.content(copied), "Dear all")
	ann.post("/api/items/move", obj{"ids": []string{}, "space_id": home}).is(400, "INVALID_REQUEST")
	ann.post("/api/items/copy", obj{"ids": make([]uuid.UUID, 1001), "space_id": home}).is(400, "INVALID_REQUEST")

	// Marks and lists.
	ann.put("/api/items/"+letter+"/star", nil).good()
	starred := ann.get("/api/items/starred").good()
	same(t, "starred", joined(starred, "items"), "Letter final.txt")
	same(t, "where it lies", say(starred.at("items", 0, "place")), "map[folder:Archive kind:personal mine:true space:Ann Example]")
	ann.delete("/api/items/" + letter + "/star").good()
	same(t, "no longer starred", ann.get("/api/items/starred").good().len("items"), 0)
	if got := joined(ann.get("/api/items/recent").good(), "items"); !strings.Contains(got, "Letter final.txt") {
		t.Errorf("recent files: %s", got)
	}
	same(t, "searching", joined(ann.get("/api/search?q=LETTER&type=text").good(), "items"), "Letter final (2).txt, Letter final.txt")
	same(t, "searching folders", joined(ann.get("/api/search?q=arch&type=folder").good(), "items"), "Archive")
	same(t, "a search is no pattern", ann.get("/api/search?q=%25%25").good().len("items"), 0)
	ann.get("/api/search?q=a").is(400, "INVALID_REQUEST")
	ann.get("/api/search?q=letter&type=nonsense").is(400, "INVALID_REQUEST")
	ann.get("/api/search?type=folder").is(400, "INVALID_REQUEST")
	ann.get("/api/search").is(400, "INVALID_REQUEST")
	all := ann.get("/api/search?type=text").good()
	same(t, "everything of a kind, the latest first", joined(all, "items"), "Letter final (2).txt, notes.md, Letter final.txt")
	same(t, "there is no more of it", all.at("more"), false)
	first := ann.get("/api/search?type=office&limit=1").good()
	same(t, "a page of it", first.len("items"), 1)
	same(t, "there is more", first.at("more"), true)
	rest := ann.get("/api/search?type=office&limit=1&offset=1").good()
	same(t, "the next page", first.str("items", 0, "id") != rest.str("items", 0, "id"), true)
	same(t, "no pictures", ann.get("/api/search?type=image").good().len("items"), 0)
	same(t, "what others do not find", owner.get("/api/search?q=letter").good().len("items"), 0)

	// Trash.
	ann.post("/api/items/trash", obj{"ids": []string{archive}}).good()
	ann.get("/api/items/"+letter+"/content").is(404, "NOT_FOUND")
	bin := ann.get("/api/spaces/" + home + "/trash").good()
	same(t, "in the trash", say(bin.str("items", 0, "name"), bin.num("items", 0, "items"), bin.str("items", 0, "deleted_by")), "Archive 3 Ann Example")
	ann.post("/api/items/restore", obj{"ids": []string{bin.str("items", 0, "id")}}).good()
	same(t, "after restoring", ann.content(letter), "Dear all")
	ann.post("/api/items/trash", obj{"ids": []string{copied, letter}}).good()
	bin = ann.get("/api/spaces/" + home + "/trash?limit=1").good()
	same(t, "two in the trash", say(bin.len("items"), bin.at("more")), "1 true")
	ann.post("/api/items/purge", obj{"ids": []string{bin.str("items", 0, "id")}}).good()
	same(t, "emptied", ann.delete("/api/spaces/"+home+"/trash").good().num("deleted"), 1)
	same(t, "nothing left in it", ann.get("/api/spaces/"+home+"/trash").good().len("items"), 0)

	// The space knows what it holds.
	space := ann.get("/api/spaces/" + home).good()
	same(t, "the space is theirs", say(space.at("mine"), space.str("role"), space.num("used_bytes")), "true manager 0")
	same(t, "files in the overview", ann.get("/api/spaces/"+home+"/insights").good().num("file_count"), 1)
	index := ann.get("/api/spaces/" + home + "/index").good()
	same(t, "the whole space at once", say(index.len("items"), index.at("truncated")), "4 false")
	same(t, "their spaces", ann.get("/api/spaces").good().len("spaces"), 1)

	// Everything is on record, with a name.
	for action, n := range map[string]int{"folder.created": 3, "file.uploaded": 2, "item.renamed": 1, "file.viewed": 2} {
		if got := w.audited(action, "actor_id = '"+ann.id.String()+"'"); got != n {
			t.Errorf("%d entries of %s, want %d", got, action, n)
		}
	}
}

func TestVersions(t *testing.T) {
	w := newWorld(t)
	w.owner()
	ann := w.person(company.Member, "ann")
	id := ann.upload("Plan.txt", "first").good().str("id")
	ann.upload("Plan.txt", "x").is(409, "NAME_TAKEN")
	same(t, "beside it", ann.upload("Plan.txt", "x", obj{"conflict": "rename"}).good().str("name"), "Plan (2).txt")
	a := ann.upload("Plan.txt", "second", obj{"conflict": "version"}).good()
	same(t, "the same file", say(a.str("id") == id, a.num("version")), "true 2")
	same(t, "its content", ann.content(id), "second")

	list := ann.get("/api/items/" + id + "/versions").good()
	same(t, "one earlier version", say(list.len("versions"), list.num("versions", 0, "version"), list.str("versions", 0, "by")), "1 1 Ann Example")
	first := list.str("versions", 0, "id")
	same(t, "the earlier content", string(ann.get("/api/items/"+id+"/versions/"+first+"/content").good().Raw), "first")
	ann.post("/api/items/"+id+"/versions/"+first+"/restore", nil).good()
	same(t, "restored", ann.content(id), "first")
	list = ann.get("/api/items/" + id + "/versions").good()
	same(t, "nothing is lost by it", list.len("versions"), 2)
	ann.delete("/api/items/" + id + "/versions/" + list.str("versions", 0, "id")).good()
	same(t, "one was deleted", ann.get("/api/items/"+id+"/versions").good().len("versions"), 1)

	// Something may have been taken out before the file was shared: earlier
	// versions are for those who may change it.
	bob := w.person(company.Member, "bob")
	ann.share("item", id, bob, "viewer").good()
	bob.get("/api/items/" + id + "/content").good()
	bob.get("/api/items/"+id+"/versions").is(403, "READ_ONLY")
	bob.get("/api/items/"+id+"/versions/"+first+"/content").is(403, "READ_ONLY")
}

// ── Content is somebody's, and could be anything ────────────────────────────

func TestContentCannotAct(t *testing.T) {
	w := newWorld(t)
	w.owner()
	ann := w.person(company.Member, "ann")
	page := "<html><script>alert(document.cookie)</script></html>"
	for i, c := range []struct {
		sent, kind, how string
		sandboxed       bool
	}{
		{"text/html", "text/plain; charset=utf-8", "inline", true},
		{"application/xhtml+xml", "application/octet-stream", "attachment", true},
		{"text/xml", "text/plain; charset=utf-8", "inline", true},
		{"application/javascript", "text/plain; charset=utf-8", "inline", true},
		// Pictures in the app's pages may be drawings, but one never opens by
		// itself.
		{"image/svg+xml", "image/svg+xml", "attachment", true},
		{"image/png", "image/png", "inline", true},
		{"application/pdf", "application/pdf", "inline", false},
		{"application/x-msdownload", "application/octet-stream", "attachment", true},
		{"nonsense", "application/octet-stream", "attachment", true},
		{"text/html; charset=utf-7", "text/plain; charset=utf-8", "inline", true},
		{"", "application/octet-stream", "attachment", true},
	} {
		id := ann.upload(fmt.Sprintf("file %d", i), page, obj{"mime": c.sent}).good().str("id")
		a := ann.get("/api/items/" + id + "/content").good()
		how, _, _ := strings.Cut(a.Header.Get("Content-Disposition"), ";")
		if got := a.Header.Get("Content-Type"); got != c.kind || how != c.how {
			t.Errorf("%q: sent as %s, %s", c.sent, got, how)
		}
		policy := a.Header.Get("Content-Security-Policy")
		if !strings.HasPrefix(policy, "default-src 'none';") || !strings.Contains(policy, "frame-ancestors 'self'") || strings.Contains(policy, "script-src") ||
			strings.HasSuffix(policy, "; sandbox") != c.sandboxed {
			t.Errorf("%q: policy %s", c.sent, policy)
		}
		if a.Header.Get("X-Content-Type-Options") != "nosniff" || a.Header.Get("Cross-Origin-Resource-Policy") != "same-origin" ||
			a.Header.Get("Cache-Control") != "private, no-cache" || a.Header.Get("X-Accel-Buffering") != "no" {
			t.Errorf("%q: headers %v", c.sent, a.Header)
		}
		// Asked for as a file, it is one.
		if how := ann.get("/api/items/" + id + "/content?download=1").good().Header.Get("Content-Disposition"); !strings.HasPrefix(how, "attachment") {
			t.Errorf("%q: downloaded %s", c.sent, how)
		}
		if string(a.Raw) != page {
			t.Errorf("%q: the content changed", c.sent)
		}
	}
	// The name cannot add headers or end early.
	for name, want := range map[string]string{
		`plain.txt`:       `attachment; filename=plain.txt`,
		`two words.txt`:   `attachment; filename="two words.txt"`,
		`a"b;c.txt`:       `attachment; filename="a\"b;c.txt"`,
		`Bewerbung ü.pdf`: `attachment; filename*=utf-8''Bewerbung%20%C3%BC.pdf`,
	} {
		if got := api.Disposition("attachment", name); got != want {
			t.Errorf("%q: %s", name, got)
		}
	}
	for sent, want := range map[string]string{"Text/HTML; charset=x": "text/html", "image/png": "image/png", "a/b/c": "application/octet-stream",
		"text/plain\r\nSet-Cookie: x=y": "application/octet-stream", strings.Repeat("a", 200) + "/x": "application/octet-stream"} {
		same(t, "type "+sent, api.CleanMime(sent), want)
	}
}

func TestReadingInParts(t *testing.T) {
	w := newWorld(t)
	w.owner()
	ann := w.person(company.Member, "ann")
	text := strings.Repeat("0123456789", 20_000)
	id := ann.upload("numbers.txt", text).good().str("id")
	path := "/api/items/" + id + "/content"
	a := ann.get(path).good()
	same(t, "all of it", len(a.Raw), len(text))
	tag := a.Header.Get("ETag")

	part := func(name, value string) *answer {
		req := ann.request("GET", path, nil)
		req.Header.Set(name, value)
		return ann.send(req)
	}
	if a := part("Range", "bytes=100005-100009"); a.Status != 206 || string(a.Raw) != "56789" {
		t.Errorf("a part: %d %s", a.Status, a.Raw)
	}
	if a := part("Range", "bytes=-3"); a.Status != 206 || string(a.Raw) != "789" {
		t.Errorf("the end: %d %s", a.Status, a.Raw)
	}
	if a := part("Range", "bytes=999999-"); a.Status != 416 {
		t.Errorf("behind the end: %d", a.Status)
	}
	if a := part("If-None-Match", tag); a.Status != 304 || len(a.Raw) > 0 {
		t.Errorf("not changed: %d", a.Status)
	}
	// Many parts of one file are one view.
	same(t, "entries", w.audited("file.viewed"), 1)
	ann.upload("numbers.txt", "new", obj{"conflict": "version"}).good()
	if a := part("If-None-Match", tag); a.Status != 200 || string(a.Raw) != "new" {
		t.Errorf("changed: %d %s", a.Status, a.Raw)
	}
	// Without access, not even "you have the latest".
	req := w.person(company.Member, "bob").request("GET", path, nil)
	req.Header.Set("If-None-Match", tag)
	ann.send(req)
	if a := (&browser{world: w, r: w.r, jar: ann.jar, ip: ann.ip, header: http.Header{}}); a.send(req).Status != 404 {
		t.Error("somebody without access learned whether the content changed")
	}
}

// damage changes one bit of a stored file.
func (w *world) damage(content uuid.UUID, at int) {
	w.Helper()
	object := blob.ObjectName(content, 0)
	r, err := w.blobs.Objects().Get(w.ctx, object, 0, -1)
	w.ok(err)
	raw, err := io.ReadAll(r)
	w.ok(err)
	r.Close()
	raw[at] ^= 1
	w.ok(w.blobs.Objects().Put(w.ctx, object, bytes.NewReader(raw), int64(len(raw))))
}

func TestDamagedContent(t *testing.T) {
	w := newWorld(t)
	owner := w.owner()
	ann := w.person(company.Member, "ann")
	big := ann.upload("big.txt", strings.Repeat("x", 300_000)).good().str("id")
	gone := ann.upload("gone.txt", "y").good().str("id")

	content := func(item string) uuid.UUID { return one[uuid.UUID](w, `SELECT blob_id FROM items WHERE id = $1`, item) }
	w.damage(content(big), 250_000) // in the fourth piece
	w.ok(w.blobs.Objects().Delete(w.ctx, blob.ObjectName(content(gone), 0)))

	ann.get("/api/items/"+gone+"/content").is(500, "CONTENT_DAMAGED")
	// What was sent before the damage is right, and the connection ends there.
	a := ann.get("/api/items/" + big + "/content")
	if !a.Cut || len(a.Raw) >= 250_000 || strings.Trim(string(a.Raw), "x") != "" {
		t.Errorf("damaged in the middle: cut %v after %d bytes", a.Cut, len(a.Raw))
	}
	if a := ann.get("/api/archive?item=" + big); !a.Cut {
		t.Error("an archive with a damaged file looks complete")
	}
	// No backup has them: one alert, that counts both.
	w.soon("the alert", func() bool {
		return one[int](w, `SELECT COALESCE(sum(occurrence_count), 0) FROM security_alerts WHERE category = 'storage_damaged' AND severity = 'critical'`) == 2
	})
	same(t, "alerts", one[int](w, `SELECT count(*) FROM security_alerts`), 1)
	if owner.notices("alert.raised") == 0 {
		t.Error("nobody was told")
	}
}

// ── Uploads ─────────────────────────────────────────────────────────────────

// noise is content no two pieces of which are the same.
func noise(n int) string {
	var b strings.Builder
	for i := 0; b.Len() < n; i++ {
		fmt.Fprintf(&b, "%09d\n", i)
	}
	return b.String()[:n]
}

func TestLargeUpload(t *testing.T) {
	w := newWorld(t)
	w.owner()
	ann, bob := w.person(company.Member, "ann"), w.person(company.Member, "bob")
	content := noise(2*blob.ChunkSize + 11)
	home := ann.home()
	a := ann.post("/api/uploads", obj{"space_id": home, "name": "film.mp4", "mime": "video/mp4", "size": len(content)}).good()
	same(t, "pieces", say(a.num("chunks"), a.num("chunk_size")), say(3, blob.ChunkSize))
	path := "/api/uploads/" + a.str("id")
	piece := func(n int) []byte { return []byte(content[n*blob.ChunkSize : min(len(content), (n+1)*blob.ChunkSize)]) }

	same(t, "reserved", ann.get("/api/spaces/"+home).good().num("reserved_bytes"), len(content))
	ann.put(path+"/chunks/2", piece(2)).good() // in any order
	ann.put(path+"/chunks/0", piece(0)).good()
	ann.put(path+"/chunks/0", piece(0)).good() // and again
	ann.put(path+"/chunks/1", piece(2)).is(400, "CHUNK_SIZE")
	ann.put(path+"/chunks/3", piece(2)).is(404, "NOT_FOUND")
	ann.put(path+"/chunks/-1", piece(2)).is(404, "NOT_FOUND")
	ann.put(path+"/chunks/x", piece(2)).is(404, "NOT_FOUND")
	ann.post(path+"/finish", nil).is(409, "UPLOAD_INCOMPLETE")
	bob.put(path+"/chunks/1", piece(1)).is(404, "NOT_FOUND")
	bob.post(path+"/finish", nil).is(404, "NOT_FOUND")
	bob.delete(path).is(404, "NOT_FOUND")

	// The connection breaks in the middle of a piece.
	req := ann.request("PUT", path+"/chunks/1", piece(1))
	req.Body = io.NopCloser(io.MultiReader(bytes.NewReader(piece(1)[:100_000]), broken{}))
	ann.send(req).is(400, "INCOMPLETE")

	// Another day: the browser asks what is there and sends the rest.
	same(t, "unfinished uploads", ann.get("/api/uploads").good().str("uploads", 0, "name"), "film.mp4")
	same(t, "what is there", say(ann.get(path).good().at("have")), "[0 2]")
	ann.put(path+"/chunks/1", piece(1)).good()
	id := ann.post(path+"/finish", nil).good().str("id")
	same(t, "the same content", ann.content(id) == content, true)
	ann.get(path).is(404, "NOT_FOUND")
	space := ann.get("/api/spaces/" + home).good()
	same(t, "counted once", say(space.num("used_bytes"), space.num("reserved_bytes")), say(len(content), 0))

	// The name was free when the upload began, and is not when it ends: the
	// question can still be answered, without sending the content again.
	path = "/api/uploads/" + ann.post("/api/uploads", obj{"space_id": home, "name": "late.bin", "size": 20}).good().str("id")
	ann.put(path+"/chunks/0", make([]byte, 20)).good()
	first := ann.upload("late.bin", "somebody was faster").good().str("id")
	ann.post(path+"/finish", nil).is(409, "NAME_TAKEN")
	ann.post(path+"/finish", obj{"conflict": "merge"}).is(400, "INVALID_REQUEST")
	same(t, "both are kept", ann.post(path+"/finish", obj{"conflict": "rename"}).good().str("name"), "late (2).bin")
	path = "/api/uploads/" + ann.post("/api/uploads", obj{"space_id": home, "name": "later.bin", "size": 20}).good().str("id")
	ann.put(path+"/chunks/0", make([]byte, 20)).good()
	ann.patch("/api/items/"+first, obj{"name": "later.bin"}).good()
	same(t, "it became a version", ann.post(path+"/finish", obj{"conflict": "version"}).good().str("id"), first)

	// One that is given up leaves nothing.
	path = "/api/uploads/" + ann.post("/api/uploads", obj{"space_id": home, "name": "b.bin", "size": 20}).good().str("id")
	ann.put(path+"/chunks/0", make([]byte, 20)).good()
	ann.delete(path).good()
	same(t, "after giving up", ann.get("/api/spaces/"+home).good().num("reserved_bytes"), 0)
	same(t, "its content is removed", one[int](w, `SELECT count(*) FROM blob_deletions`), 1)
}

type broken struct{}

func (broken) Read([]byte) (int, error) { return 0, io.ErrUnexpectedEOF }

func TestUploadsThatCannotBe(t *testing.T) {
	w := newWorld(t)
	w.owner()
	ann := w.person(company.Member, "ann")
	home := ann.home()
	ann.post("/api/uploads", obj{"space_id": home, "name": "x", "size": -1}).is(400, "INVALID_REQUEST")
	ann.post("/api/uploads", obj{"space_id": home, "name": "x", "size": 1<<30 + 1}).is(413, "FILE_TOO_LARGE")
	ann.post("/api/uploads", obj{"space_id": home, "name": "a/b", "size": 1}).is(400, "BAD_NAME")
	ann.post("/api/uploads", obj{"space_id": home, "name": "x", "size": 1, "parent_id": uuid.New()}).is(404, "NOT_FOUND")
	ann.post("/api/uploads", obj{"space_id": home, "name": "x", "size": 1, "conflict": "merge"}).is(400, "INVALID_REQUEST")
	ann.post("/api/uploads/whole", "content without a name").is(400, "INVALID_REQUEST")
	ann.upload("large.bin", strings.Repeat("x", blob.ChunkSize+1)).is(413, "TOO_LARGE")

	// A small file whose connection breaks leaves nothing behind.
	req := ann.request("POST", "/api/uploads/whole", strings.Repeat("x", 5000))
	about, _ := json.Marshal(obj{"space_id": home, "name": "half.txt"})
	req.Header.Set("X-Upload", base64.StdEncoding.EncodeToString(about))
	req.Body = io.NopCloser(io.MultiReader(strings.NewReader("xxx"), broken{}))
	ann.send(req).is(400, "INCOMPLETE")
	same(t, "files", ann.names(home, ""), "")
	same(t, "unfinished uploads", one[int](w, `SELECT count(*) FROM uploads`), 0)

	// The disk is nearly full.
	w.h.Room = func(size int64) bool { return size < 100 }
	ann.upload("small.txt", "x").good()
	ann.upload("more.txt", strings.Repeat("x", 100)).is(507, "DISK_FULL")
}

func TestUploadsStayWithinTheQuota(t *testing.T) {
	w := newWorld(t)
	w.owner()
	ann := w.person(company.Member, "ann")
	home := ann.home()
	w.exec(`UPDATE spaces SET quota_bytes = 1000 WHERE id = $1`, home)
	ann.upload("a.txt", strings.Repeat("x", 1001)).is(409, "QUOTA_EXCEEDED")

	// Ten at once, of which four fit.
	var wg sync.WaitGroup
	codes := make(chan int, 10)
	for i := range 10 {
		wg.Go(func() {
			codes <- ann.post("/api/uploads", obj{"space_id": home, "name": fmt.Sprint(i), "size": 240}).Status
		})
	}
	wg.Wait()
	close(codes)
	count := map[int]int{}
	for c := range codes {
		count[c]++
	}
	same(t, "answers", say(count), "map[201:4 409:6]")
	same(t, "reserved", ann.get("/api/spaces/"+home).good().num("reserved_bytes"), 960)
	ann.upload("b.txt", strings.Repeat("x", 41)).is(409, "QUOTA_EXCEEDED")
	for i := range 4 {
		ann.delete("/api/uploads/" + ann.get("/api/uploads").good().str("uploads", 0, "id")).good()
		same(t, "still open", ann.get("/api/uploads").good().len("uploads"), 3-i)
	}

	// Past 90 per cent they are told, once.
	ann.upload("c.txt", strings.Repeat("x", 890)).good()
	same(t, "told at 89 per cent", ann.notices("files.space_full"), 0)
	ann.upload("d.txt", strings.Repeat("x", 20)).good()
	ann.upload("e.txt", strings.Repeat("x", 20)).good()
	same(t, "told at 91 per cent", ann.notices("files.space_full"), 1)
}

// ── Archives ────────────────────────────────────────────────────────────────

func unzip(a *answer) string {
	a.Helper()
	z, err := zip.NewReader(bytes.NewReader(a.Raw), int64(len(a.Raw)))
	a.ok(err)
	var out []string
	for _, f := range z.File {
		r, err := f.Open()
		a.ok(err)
		content, err := io.ReadAll(r)
		a.ok(err)
		out = append(out, f.Name+"="+string(content))
	}
	return strings.Join(out, " ")
}

func TestArchives(t *testing.T) {
	w := newWorld(t)
	w.owner()
	ann, bob := w.person(company.Member, "ann"), w.person(company.Member, "bob")
	top := ann.folder("Trip")
	sub := ann.folder("Photos", obj{"parent_id": top})
	empty := ann.folder("Empty", obj{"parent_id": top})
	ann.upload("list.txt", "bags", obj{"parent_id": top}).good()
	one := ann.upload("a.jpg", "sea", obj{"parent_id": sub}).good().str("id")
	two := ann.upload("a.jpg", "sun").good().str("id")
	_ = empty

	a := ann.get("/api/archive?item=" + top).good()
	same(t, "a folder", unzip(a), "Trip/= Trip/Empty/= Trip/list.txt=bags Trip/Photos/= Trip/Photos/a.jpg=sea")
	same(t, "its name", a.Header.Get("Content-Disposition"), "attachment; filename=Trip.zip")
	a = ann.get("/api/archive?item=" + one + "&item=" + two).good()
	same(t, "two files of one name", unzip(a), "a.jpg=sea a (2).jpg=sun")
	same(t, "on record", say(w.audited("folder.downloaded", "details::jsonb->>'files' = '2'"), w.audited("file.downloaded")), "1 2")

	// One thing in it that is not theirs: nothing is sent.
	theirs := bob.upload("mine.txt", "secret").good().str("id")
	ann.get("/api/archive?item="+two+"&item="+theirs).is(404, "NOT_FOUND")
	ann.get("/api/archive").is(400, "INVALID_REQUEST")
	ann.get("/api/archive?item=x").is(404, "NOT_FOUND")
}

// ── Sharing ─────────────────────────────────────────────────────────────────

func TestSharingFiles(t *testing.T) {
	w := newWorld(t)
	owner := w.owner()
	ann, bob, cem := w.person(company.Member, "ann"), w.person(company.Member, "bob"), w.person(company.Member, "cem")
	folder := ann.folder("Project")
	in := obj{"parent_id": folder}
	file := ann.upload("Plan.txt", "v1", in).good().str("id")
	private := ann.upload("Private.txt", "private").good().str("id")
	home := ann.home()

	// Bob may look.
	bob.get("/api/items/"+file+"/content").is(404, "NOT_FOUND")
	ann.share("item", folder, bob, "viewer").good()
	same(t, "bob was told", bob.notices("files.shared"), 1)
	shared := bob.get("/api/items/shared-with-me").good()
	same(t, "what bob sees", joined(shared, "items"), "Project")
	same(t, "whose it is", say(shared.at("items", 0, "place")), "map[folder: kind:personal mine:false space:Ann Example]")
	found := bob.get("/api/search?q=plan").good()
	same(t, "a folder he may see", found.str("items", 0, "place", "folder"), "Project")
	same(t, "what ann shared", joined(ann.get("/api/items/shared-by-me").good(), "items"), "Project")
	same(t, "the content", bob.content(file), "v1")
	same(t, "his role", bob.get("/api/items/"+file).good().str("item", "role"), "viewer")
	same(t, "the way starts at what was shared", bob.get("/api/items/"+file).good().str("path", 0, "name"), "Project")
	bob.get("/api/items/"+private).is(404, "NOT_FOUND")
	bob.get("/api/spaces/"+home+"/items").is(404, "NOT_FOUND")
	for _, a := range []*answer{
		bob.patch("/api/items/"+file, obj{"name": "x"}),
		bob.post("/api/items/trash", obj{"ids": []string{file}}),
		bob.upload("new.txt", "x", obj{"space_id": home, "parent_id": folder}),
		bob.upload("Plan.txt", "x", obj{"space_id": home, "parent_id": folder, "conflict": "version"}),
		bob.post("/api/folders", obj{"space_id": home, "parent_id": folder, "name": "x"}),
		bob.post("/api/items/move", obj{"ids": []string{file}, "space_id": bob.home()}),
		bob.share("item", file, cem, "viewer"),
		bob.post("/api/links", obj{"item_id": file}),
	} {
		a.is(403, "READ_ONLY")
	}
	// Copying what one may read is reading it.
	bob.post("/api/items/copy", obj{"ids": []string{file}, "space_id": bob.home()}).good()

	// Bob may change things, but not decide who else may.
	ann.share("item", folder, bob, "editor").good()
	same(t, "not told again", bob.notices("files.shared"), 1)
	same(t, "bob changes it", bob.upload("Plan.txt", "v2", obj{"space_id": home, "parent_id": folder, "conflict": "version"}).good().num("version"), 2)
	same(t, "ann sees it", ann.content(file), "v2")
	bob.share("item", file, cem, "viewer").is(403, "READ_ONLY")
	bob.share("item", folder, bob, "manager").is(403, "READ_ONLY")
	ann.share("item", folder, bob, "manager").good()
	bob.share("item", file, cem, "viewer").good()
	same(t, "cem", cem.content(file), "v2")

	// Who has access, with where it comes from.
	list := ann.get("/api/access/item/" + file).good()
	from := map[string]any{}
	for i := range list.len("grants") {
		from[list.str("grants", i, "email")] = say(list.str("grants", i, "role"), "from", list.at("grants", i, "from"))
	}
	same(t, "who has access", say(from), "map[bob@example.com:manager from Project cem@example.com:viewer from <nil>]")
	// Everybody who can open it sees who else can.
	same(t, "what cem sees", cem.get("/api/access/item/"+file).good().len("grants"), 2)

	// Taking it away works at once, for all that is inside.
	grant := ann.get("/api/access/item/"+folder).good().str("grants", 0, "id")
	cem.delete("/api/access/grants/"+grant).is(404, "NOT_FOUND")
	ann.delete("/api/access/grants/" + grant).good()
	bob.get("/api/items/"+file+"/content").is(404, "NOT_FOUND")
	same(t, "nothing is shared with bob", bob.get("/api/items/shared-with-me").good().len("items"), 0)
	// Cem gives his own up.
	cem.delete("/api/access/grants/" + ann.get("/api/access/item/"+file).good().str("grants", 0, "id")).good()
	cem.get("/api/items/"+file).is(404, "NOT_FOUND")

	// Groups and everybody.
	group := one[uuid.UUID](w, `INSERT INTO groups (name) VALUES ('Sales') RETURNING id`)
	w.exec(`INSERT INTO group_members (group_id, user_id) VALUES ($1, $2)`, group, cem.id)
	ann.put("/api/access/item/"+file, obj{"group_id": group, "role": "viewer"}).good()
	same(t, "cem, in the group", cem.content(file), "v2")
	bob.get("/api/items/"+file).is(404, "NOT_FOUND")
	same(t, "the group", ann.get("/api/groups").good().str("groups", 0, "name"), "Sales")
	ann.put("/api/access/item/"+file, obj{"everyone": true, "role": "viewer"}).good()
	same(t, "bob, like everybody", bob.content(file), "v2")
	same(t, "the owner, like everybody", owner.content(file), "v2")

	for name, req := range map[string]obj{
		"no role":            {"user_id": bob.id},
		"a role of its own":  {"user_id": bob.id, "role": "owner"},
		"nobody":             {"role": "viewer"},
		"two at once":        {"user_id": bob.id, "group_id": group, "role": "viewer"},
		"somebody and all":   {"user_id": bob.id, "everyone": true, "role": "viewer"},
		"everybody, not yes": {"everyone": false, "role": "viewer"},
	} {
		if a := ann.put("/api/access/item/"+file, req); a.Status != 400 {
			t.Errorf("%s: %d %s", name, a.Status, a.Raw)
		}
	}
	ann.put("/api/access/space/"+home, obj{"user_id": bob.id, "role": "viewer"}).is(409, "PERSONAL_WHOLE")
	ann.put("/api/access/nonsense/"+file, obj{"user_id": bob.id, "role": "viewer"}).is(404, "NOT_FOUND")
}

func TestTeamFolders(t *testing.T) {
	w := newWorld(t)
	owner := w.owner()
	admin := w.person(company.Admin, "ada")
	ann, bob := w.person(company.Member, "ann"), w.person(company.Member, "bob")
	team := w.team(owner, "Marketing", ann)

	same(t, "ann's spaces", ann.get("/api/spaces").good().len("spaces"), 2)
	bob.get("/api/spaces/"+team).is(404, "NOT_FOUND")
	file := ann.upload("Budget.txt", "100", obj{"space_id": team}).good().str("id")
	bob.get("/api/items/"+file).is(404, "NOT_FOUND")

	// An administrator lets bob in without being in the folder. That does not
	// open its files to the administrator.
	admin.share("space", team, bob, "editor").good()
	same(t, "bob was told", bob.notices("files.shared"), 1)
	same(t, "bob reads", bob.content(file), "100")
	bob.upload("Idea.txt", "x", obj{"space_id": team}).good()
	admin.get("/api/items/"+file+"/content").is(404, "NOT_FOUND")
	admin.get("/api/spaces/"+team+"/items").is(404, "NOT_FOUND")
	admin.share("space", team, admin, "viewer").is(403, "NOT_ALLOWED")

	// Editors delete, managers delete for good.
	gone := bob.post("/api/items/trash", obj{"ids": []string{file}}).good().str("entries", 0)
	same(t, "the entry in the trash", bob.get("/api/spaces/"+team+"/trash").good().str("items", 0, "id"), gone)
	bob.post("/api/items/purge", obj{"ids": []string{gone}}).is(403, "READ_ONLY")
	bob.delete("/api/spaces/"+team+"/trash").is(403, "READ_ONLY")
	ann.post("/api/items/restore", obj{"ids": []string{gone}}).good()
	same(t, "back", bob.content(file), "100")
	ann.post("/api/items/trash", obj{"ids": []string{file}}).good()
	same(t, "for good", ann.delete("/api/spaces/"+team+"/trash").good().num("deleted"), 1)
}

// ── Administrators and other people's files ─────────────────────────────────

func TestVisits(t *testing.T) {
	w := newWorld(t)
	owner := w.owner()
	admin := w.person(company.Admin, "ada")
	auditor := w.person(company.Auditor, "aud")
	ann, bob := w.person(company.Member, "ann"), w.person(company.Member, "bob")
	home := ann.home()
	file := ann.upload("Diary.txt", "today").good().str("id")
	visit := "/api/spaces/" + home + "/visit"
	because := obj{"reason": "Ann is ill and asked for the file", "minutes": 30}

	// Nobody sees anything without a visit, whatever their role.
	for _, p := range []*person{owner, admin, auditor, bob} {
		p.get("/api/items/"+file).is(404, "NOT_FOUND")
		p.get("/api/items/"+file+"/content").is(404, "NOT_FOUND")
		p.get("/api/spaces/"+home+"/items").is(404, "NOT_FOUND")
	}
	// Only those whose role has the permission may start one.
	for _, p := range []*person{auditor, bob, ann} {
		p.post(visit, because).is(404, "NOT_FOUND")
	}
	same(t, "attempts on record", w.audited("access.denied", "details::jsonb->>'permission' = 'files.open'"), 3)
	// With a proof that it is them, a reason, and for a while.
	admin.stale()
	admin.post(visit, because).is(403, "REAUTH_REQUIRED")
	admin.reauth().good()
	admin.post(visit, obj{"reason": "   ab    "}).is(400, "REASON_NEEDED")
	admin.post(visit, obj{"reason": "Looking for the contract", "minutes": 24 * 60}).is(400, "INVALID_REQUEST")
	admin.post(visit, obj{"reason": "Looking for the contract", "minutes": 1}).is(400, "INVALID_REQUEST")
	admin.post("/api/spaces/"+uuid.NewString()+"/visit", because).is(404, "NOT_FOUND")
	id := admin.post(visit, because).good().str("visit")

	// Ann is told, in the app and by mail, whatever her settings.
	same(t, "ann was told", ann.notices("files.visit_started"), 1)
	if m := w.got("ann@example.com", "opened"); !strings.Contains(m.Text, "Ann is ill and asked for the file") || !strings.Contains(m.Text, "Ada Example") {
		t.Errorf("the mail does not say who and why:\n%s", m.Text)
	}
	same(t, "ann sees who", ann.get("/api/spaces/"+home+"/visits").good().str("visits", 0, "administrator"), "Ada Example")

	// Now the administrator reads, and every step says which visit it was.
	a := admin.get("/api/items/" + file).good()
	same(t, "as a visitor", a.at("item", "visit"), true)
	same(t, "the content", admin.content(file), "today")
	same(t, "their spaces", admin.get("/api/spaces").good().len("spaces"), 2)
	same(t, "on record", w.audited("file.viewed", "visit_id = '"+id+"'", "actor_id = '"+admin.id.String()+"'"), 1)
	// Looking is not publishing.
	admin.post("/api/links", obj{"item_id": file}).is(403, "NOT_ALLOWED")
	admin.share("item", file, admin, "viewer").is(403, "NOT_ALLOWED")
	// It is for this session only.
	other := admin.elsewhere()
	other.signIn().good()
	other.get("/api/items/"+file).is(404, "NOT_FOUND")
	owner.get("/api/items/"+file).is(404, "NOT_FOUND")
	owner.delete("/api/visits/"+id).is(404, "NOT_FOUND")

	admin.delete("/api/visits/" + id).good()
	admin.get("/api/items/"+file+"/content").is(404, "NOT_FOUND")
	// It ends by itself as well, and with the session.
	admin.post(visit, because).good()
	admin.content(file)
	w.exec(`UPDATE admin_visits SET expires_at = now() - interval '1 second' WHERE ended_at IS NULL`)
	admin.get("/api/items/"+file+"/content").is(404, "NOT_FOUND")

	// The company may decide that personal files stay closed. Team folders do not.
	w.policy(func(p *company.Policy) { p.AdminsOpenPersonal = false })
	admin.post(visit, because).is(403, "PERSONAL_CLOSED")
	team := w.team(owner, "Marketing", ann)
	admin.post("/api/spaces/"+team+"/visit", because).good()
	admin.get("/api/spaces/" + team + "/items").good()
}

// A visit that is open when the rule changes ends with it.
func TestClosingPersonalFilesEndsVisits(t *testing.T) {
	w := newWorld(t)
	w.owner()
	admin, ann := w.person(company.Admin, "ada"), w.person(company.Member, "ann")
	file := ann.upload("Diary.txt", "today").good().str("id")
	admin.post("/api/spaces/"+ann.home()+"/visit", obj{"reason": "Looking for the contract"}).good()
	admin.content(file)
	w.policy(func(p *company.Policy) { p.AdminsOpenPersonal = false })
	admin.get("/api/items/"+file+"/content").is(404, "NOT_FOUND")
}

// ── Nobody learns anything about what is not theirs ─────────────────────────

func TestForeignIDs(t *testing.T) {
	w := newWorld(t)
	owner := w.owner()
	ann, bob := w.person(company.Member, "ann"), w.person(company.Member, "bob")
	admin, auditor := w.person(company.Admin, "ada"), w.person(company.Auditor, "aud")
	home := ann.home()
	folder := ann.folder("Folder")
	file := ann.upload("a.txt", "one").good().str("id")
	ann.upload("a.txt", "two", obj{"conflict": "version"}).good()
	old := ann.upload("old.txt", "x").good().str("id")
	ann.post("/api/items/trash", obj{"ids": []string{old}}).good()
	ann.share("item", folder, w.person(company.Member, "cem"), "viewer").good()

	real := map[string]string{
		"space": home, "item": file, "folder": folder,
		"version": ann.get("/api/items/"+file+"/versions").good().str("versions", 0, "id"),
		"trash":   ann.get("/api/spaces/"+home+"/trash").good().str("items", 0, "id"),
		"grant":   ann.get("/api/access/item/"+folder).good().str("grants", 0, "id"),
		"upload":  ann.post("/api/uploads", obj{"space_id": home, "name": "b", "size": 3}).good().str("id"),
		"link":    ann.post("/api/links", obj{"item_id": file}).good().str("link", "id"),
	}
	invented := map[string]string{}
	for k := range real {
		invented[k] = uuid.NewString()
	}

	type try struct {
		method, path string
		body         func(id map[string]string) any
	}
	plain := func(method string, paths ...string) (out []try) {
		for _, p := range paths {
			out = append(out, try{method, p, func(map[string]string) any { return nil }})
		}
		return out
	}
	tries := plain("GET", "/spaces/{space}", "/spaces/{space}/items", "/spaces/{space}/items?parent={folder}", "/spaces/{space}/insights", "/spaces/{space}/index",
		"/spaces/{space}/trash", "/spaces/{space}/visits", "/items/{item}", "/items/{item}/content", "/items/{item}/content?download=1", "/items/{item}/versions",
		"/items/{item}/versions/{version}/content", "/items/{item}/links", "/archive?item={item}", "/archive?item={folder}", "/uploads/{upload}",
		"/access/space/{space}", "/access/item/{item}", "/links/{link}/address", "/links/{link}/history")
	tries = append(tries, plain("DELETE", "/spaces/{space}/trash", "/items/{item}/star", "/items/{item}/versions/{version}", "/uploads/{upload}",
		"/access/grants/{grant}", "/links/{link}")...)
	tries = append(tries, plain("PUT", "/items/{item}/star")...)
	tries = append(tries, plain("POST", "/items/{item}/versions/{version}/restore", "/uploads/{upload}/finish")...)
	with := func(method, path string, body func(id map[string]string) any) {
		tries = append(tries, try{method, path, body})
	}
	with("PUT", "/uploads/{upload}/chunks/0", func(map[string]string) any { return "abc" })
	with("PATCH", "/items/{item}", func(map[string]string) any { return obj{"name": "x"} })
	with("PATCH", "/links/{link}", func(map[string]string) any { return obj{"label": "x"} })
	with("PUT", "/access/space/{space}", func(map[string]string) any { return obj{"user_id": bob.id, "role": "manager"} })
	with("PUT", "/access/item/{item}", func(map[string]string) any { return obj{"user_id": bob.id, "role": "manager"} })
	with("POST", "/folders", func(id map[string]string) any { return obj{"space_id": id["space"], "name": "x"} })
	with("POST", "/folders", func(id map[string]string) any {
		return obj{"space_id": id["space"], "parent_id": id["folder"], "name": "x"}
	})
	with("POST", "/uploads", func(id map[string]string) any { return obj{"space_id": id["space"], "name": "x", "size": 1} })
	with("POST", "/links", func(id map[string]string) any { return obj{"item_id": id["item"]} })
	bobs := bob.home()
	for _, action := range []string{"trash", "restore", "purge"} {
		with("POST", "/items/"+action, func(id map[string]string) any {
			if action == "trash" {
				return obj{"ids": []string{id["item"]}}
			}
			return obj{"ids": []string{id["trash"]}}
		})
	}
	for _, action := range []string{"move", "copy"} {
		with("POST", "/items/"+action, func(id map[string]string) any { return obj{"ids": []string{id["item"]}, "space_id": bobs} })
		with("POST", "/items/"+action, func(id map[string]string) any {
			return obj{"ids": []string{bob.upload("own", "x", obj{"conflict": "rename"}).good().str("id")}, "space_id": id["space"], "parent_id": id["folder"]}
		})
	}
	fill := func(path string, id map[string]string) string {
		for k, v := range id {
			path = strings.ReplaceAll(path, "{"+k+"}", v)
		}
		return "/api" + path
	}
	empty := map[string]bool{"/spaces/{space}/trash": true} // a list that is empty for a stranger

	for _, p := range []*person{bob, auditor, admin, owner} {
		for _, x := range tries {
			if p != bob && (strings.HasPrefix(x.path, "/access/") || strings.HasPrefix(x.path, "/links") || strings.HasPrefix(x.path, "/items/move") || strings.HasPrefix(x.path, "/items/copy")) {
				continue // administrators manage sharing and links; see their own tests
			}
			there, none := p.do(x.method, fill(x.path, real), x.body(real)), p.do(x.method, fill(x.path, invented), x.body(invented))
			if there.Status != none.Status || string(there.Raw) != string(none.Raw) {
				t.Errorf("%s: %s %s tells that something exists: %d %s, for an invented id %d %s", p.email, x.method, x.path, there.Status, there.Raw, none.Status, none.Raw)
			}
			if there.Status != 404 && !(there.Status == 200 && empty[x.path] && there.len("items") == 0) && !(there.Status < 300 && x.method == "DELETE" && empty[x.path]) {
				t.Errorf("%s: %s %s: %d %s", p.email, x.method, x.path, there.Status, there.Raw)
			}
		}
	}
	same(t, "ann's files are as they were", ann.names(home, ""), "Folder, a.txt")
	same(t, "and their content", ann.content(file), "two")
	same(t, "and her trash", ann.get("/api/spaces/"+home+"/trash").good().len("items"), 1)
}

// ── Access that ends while something is on its way ──────────────────────────

func TestTransfersEndWithAccess(t *testing.T) {
	w := newWorld(t)
	w.owner()
	ann, bob := w.person(company.Member, "ann"), w.person(company.Member, "bob")
	content := noise(3 << 20)
	folder := ann.folder("Shared")
	file := ann.upload("big.bin", content, obj{"parent_id": folder}).good().str("id")
	path := "/api/items/" + file + "/content?download=1"
	halfway := func(p *person, path string, then func()) *answer {
		return p.sendTo(p.request("GET", path, nil), &halfway{after: 200_000, then: then})
	}
	share := func() { ann.share("item", folder, bob, "viewer").good() }
	share()

	if a := halfway(bob, path, func() {}); a.Cut || string(a.Raw) != content {
		t.Fatalf("a download that nothing disturbs: cut %v after %d", a.Cut, len(a.Raw))
	}
	for name, end := range map[string]func(){
		"access was taken away": func() {
			ann.delete("/api/access/grants/" + ann.get("/api/access/item/"+folder).good().str("grants", 0, "id")).good()
		},
		"the file went to the trash": func() { ann.post("/api/items/trash", obj{"ids": []string{folder}}).good() },
		"they signed out":            func() { bob.post("/api/auth/logout", nil).good() },
		"the account was suspended":  func() { w.exec(`UPDATE users SET status = 'suspended' WHERE id = $1`, bob.id) },
	} {
		for _, path := range []string{path, "/api/archive?item=" + folder} {
			a := halfway(bob, path, end)
			if !a.Cut || len(a.Raw) > len(content)/2 {
				t.Errorf("%s: cut %v after %d of %d bytes", name, a.Cut, len(a.Raw), len(content))
			}
			// As it was, for the next one.
			w.exec(`UPDATE users SET status = 'active' WHERE id = $1`, bob.id)
			if n := ann.get("/api/spaces/" + ann.home() + "/trash").good(); n.len("items") > 0 {
				ann.post("/api/items/restore", obj{"ids": []string{n.str("items", 0, "id")}}).good()
			}
			if bob.sessions() == 0 {
				bob.signIn().good()
			}
			share()
		}
	}
	// Being idle in the app does not end a long download.
	w.policy(func(p *company.Policy) { n := 15; p.SessionIdleMinutes = &n })
	if a := halfway(bob, path, func() {
		w.exec(`UPDATE sessions SET last_activity_at = now() - interval '1 hour' WHERE user_id = $1`, bob.id)
	}); a.Cut || len(a.Raw) != len(content) {
		t.Errorf("a long download ended because nobody clicked: %d bytes", len(a.Raw))
	}
}

func TestDownloadLimit(t *testing.T) {
	w := newWorld(t)
	w.owner()
	ann := w.person(company.Member, "ann")
	file := ann.upload("a.bin", noise(150_000)).good().str("id")
	took := func(n int) time.Duration {
		start := time.Now()
		var wg sync.WaitGroup
		for range n {
			wg.Go(func() { ann.get("/api/items/" + file + "/content").good() })
		}
		wg.Wait()
		return time.Since(start)
	}
	if d := took(2); d > 400*time.Millisecond {
		t.Errorf("without a limit: %s", d)
	}
	// 200 kB a second, of which the first 200 kB come at once: two files of 150
	// kB take half a second together.
	w.exec(`UPDATE users SET download_limit = 200000 WHERE id = $1`, ann.id)
	start := time.Now()
	if d := took(1); d > 400*time.Millisecond {
		t.Errorf("one file: %s", d)
	}
	took(1)
	took(2)
	// 600 kB in all: two seconds, one after the other or at the same time.
	if d := time.Since(start); d < 1900*time.Millisecond || d > 4*time.Second {
		t.Errorf("four files share one limit, and took %s", d)
	}
}

// ── People ──────────────────────────────────────────────────────────────────

func TestPeopleAndPictures(t *testing.T) {
	w := newWorld(t)
	w.owner()
	ann, bob := w.person(company.Member, "ann"), w.person(company.Member, "bob")
	same(t, "finding a colleague", ann.get("/api/people?q=bo").good().str("people", 0, "email"), "bob@example.com")
	w.exec(`UPDATE users SET status = 'suspended' WHERE id = $1`, bob.id)
	same(t, "not one who left", ann.get("/api/people?q=bo").good().len("people"), 0)
	w.exec(`UPDATE users SET status = 'active' WHERE id = $1`, bob.id)

	png := "\x89PNG\r\n\x1a\n" + strings.Repeat("\x00", 100)
	ann.put("/api/auth/avatar", "<svg onload=alert(1)>").is(400, "BAD_PICTURE")
	ann.put("/api/auth/avatar", "").is(400, "INVALID_REQUEST")
	ann.put("/api/auth/avatar", png+strings.Repeat("x", 1<<20)).is(413, "TOO_LARGE")
	at := ann.put("/api/auth/avatar", png).good().str("avatar")
	a := bob.get(at).good()
	same(t, "bob sees it", string(a.Raw) == png && a.Header.Get("Content-Type") == "image/png", true)
	same(t, "with the list", ann.get("/api/people?q=ann").good().str("people", 0, "avatar"), at)
	w.browser().get(at).is(401, "SIGNED_OUT")
	ann.put("/api/auth/avatar", png+"new").good()
	same(t, "only one is kept", one[int](w, `SELECT count(*) FROM blobs`), 1)
	ann.delete("/api/auth/avatar").good()
	ann.delete("/api/auth/avatar").good()
	bob.get(at).is(404, "NOT_FOUND")
}
