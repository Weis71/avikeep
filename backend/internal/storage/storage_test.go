package storage

import (
	"bytes"
	"context"
	"encoding/json"
	"encoding/xml"
	"errors"
	"fmt"
	"io"
	"net/http"
	"net/http/httptest"
	"os"
	"path/filepath"
	"sort"
	"strconv"
	"strings"
	"sync"
	"testing"
	"time"
)

func openDisk(t *testing.T) *Disk {
	t.Helper()
	d, err := OpenDisk(t.TempDir())
	if err != nil {
		t.Fatal(err)
	}
	return d
}

// both runs a test against each store, and against a part of each.
func both(t *testing.T, f func(t *testing.T, s Store)) {
	t.Run("disk", func(t *testing.T) { f(t, openDisk(t)) })
	t.Run("s3", func(t *testing.T) { f(t, openFakeS3(t, "keep/")) })
	t.Run("part of a disk", func(t *testing.T) { f(t, Under(openDisk(t), "a/part")) })
	t.Run("part of s3", func(t *testing.T) { f(t, Under(openFakeS3(t, "keep/"), "a/part/")) })
}

func read(t *testing.T, s Store, name string, offset, length int64) string {
	t.Helper()
	r, err := s.Get(context.Background(), name, offset, length)
	if err != nil {
		t.Fatalf("get %s: %v", name, err)
	}
	defer r.Close()
	b, err := io.ReadAll(r)
	if err != nil {
		t.Fatal(err)
	}
	return string(b)
}

func names(t *testing.T, s Store, prefix string) string {
	t.Helper()
	var out []string
	if err := s.List(context.Background(), prefix, func(n string, size int64) error {
		out = append(out, fmt.Sprintf("%s=%d", n, size))
		return nil
	}); err != nil {
		t.Fatal(err)
	}
	sort.Strings(out)
	return strings.Join(out, " ")
}

func TestStore(t *testing.T) {
	both(t, func(t *testing.T, s Store) {
		ctx := context.Background()
		if err := s.Check(ctx); err != nil {
			t.Fatal(err)
		}
		if got := names(t, s, ""); got != "" {
			t.Fatalf("the check left something behind: %s", got)
		}
		put := func(name, text string) {
			t.Helper()
			if err := s.Put(ctx, name, strings.NewReader(text), int64(len(text))); err != nil {
				t.Fatal(err)
			}
		}
		put("aa/one/0", "0123456789")
		put("aa/one/1", "")
		put("ab/two/0", "other")
		put("aa/one/0", "abcdefghij") // replaces
		if got := names(t, s, ""); got != "aa/one/0=10 aa/one/1=0 ab/two/0=5" {
			t.Fatalf("list: %s", got)
		}
		if got := names(t, s, "aa/one/"); got != "aa/one/0=10 aa/one/1=0" {
			t.Fatalf("list under a prefix: %s", got)
		}
		if got := names(t, s, "zz/"); got != "" {
			t.Fatalf("list of an empty prefix: %s", got)
		}
		for _, c := range []struct {
			offset, length int64
			want           string
		}{{0, -1, "abcdefghij"}, {3, 4, "defg"}, {8, -1, "ij"}, {0, 0, ""}, {5, 100, "fghij"}} {
			if got := read(t, s, "aa/one/0", c.offset, c.length); got != c.want {
				t.Errorf("read %d+%d: %q, want %q", c.offset, c.length, got, c.want)
			}
		}
		if got := read(t, s, "aa/one/1", 0, -1); got != "" {
			t.Errorf("empty object: %q", got)
		}
		if n, err := s.Size(ctx, "aa/one/0"); err != nil || n != 10 {
			t.Errorf("size: %d %v", n, err)
		}
		if _, err := s.Get(ctx, "aa/none/0", 0, -1); !errors.Is(err, ErrNotFound) {
			t.Errorf("get of nothing: %v", err)
		}
		if _, err := s.Size(ctx, "aa/none/0"); !errors.Is(err, ErrNotFound) {
			t.Errorf("size of nothing: %v", err)
		}
		if err := s.Delete(ctx, "aa/one/0"); err != nil {
			t.Fatal(err)
		}
		if err := s.Delete(ctx, "aa/one/0"); err != nil {
			t.Errorf("deleting twice: %v", err)
		}
		if got := names(t, s, ""); got != "aa/one/1=0 ab/two/0=5" {
			t.Fatalf("after deleting: %s", got)
		}
	})
}

func TestPutIsCompleteOrNothing(t *testing.T) {
	both(t, func(t *testing.T, s Store) {
		ctx := context.Background()
		if err := s.Put(ctx, "f/0", strings.NewReader("old"), 3); err != nil {
			t.Fatal(err)
		}
		broken := io.MultiReader(strings.NewReader("ne"), errReader{})
		cancelled, cancel := context.WithCancel(ctx)
		cancel()
		for name, put := range map[string]func() error{
			"too short": func() error { return s.Put(ctx, "f/0", strings.NewReader("ne"), 3) },
			"too long":  func() error { return s.Put(ctx, "f/0", strings.NewReader("newer"), 3) },
			"broken":    func() error { return s.Put(ctx, "f/0", broken, 3) },
			"cancelled": func() error { return s.Put(cancelled, "f/0", strings.NewReader("new"), 3) },
		} {
			if err := put(); err == nil {
				t.Errorf("%s: accepted", name)
			}
			if got := read(t, s, "f/0", 0, -1); got != "old" {
				t.Errorf("%s: the object is now %q", name, got)
			}
		}
		if got := names(t, s, ""); got != "f/0=3" {
			t.Errorf("left behind: %s", got)
		}
		if d, ok := s.(*Disk); ok {
			left, err := os.ReadDir(filepath.Join(d.Path(), tempDir))
			if err != nil || len(left) != 0 {
				t.Errorf("temporary files left: %v %v", left, err)
			}
		}
	})
}

type errReader struct{}

func (errReader) Read([]byte) (int, error) { return 0, errors.New("connection lost") }

func TestNamesCannotLeaveTheStore(t *testing.T) {
	both(t, func(t *testing.T, s Store) {
		ctx := context.Background()
		for _, name := range []string{
			"", "/etc/passwd", "../x", "a/../../x", "a//b", "a/", ".tmp/x", "a/.hidden", "a\\b", "C:x", "a b", "a\x00b", strings.Repeat("a", 600),
		} {
			if err := s.Put(ctx, name, strings.NewReader("x"), 1); err == nil {
				t.Errorf("put %q: accepted", name)
			}
			if _, err := s.Get(ctx, name, 0, -1); err == nil {
				t.Errorf("get %q: accepted", name)
			}
			if err := s.Delete(ctx, name); err == nil {
				t.Errorf("delete %q: accepted", name)
			}
		}
		for _, prefix := range []string{"/", "..", "../", "a", ".tmp/"} {
			if err := s.List(ctx, prefix, func(string, int64) error { return nil }); err == nil {
				t.Errorf("list %q: accepted", prefix)
			}
		}
	})
}

func TestDiskStaysInsideItsFolder(t *testing.T) {
	d := openDisk(t)
	outside := t.TempDir()
	if err := os.WriteFile(filepath.Join(outside, "secret"), []byte("secret"), 0o600); err != nil {
		t.Fatal(err)
	}
	if err := os.Symlink(outside, filepath.Join(d.Path(), "link")); err != nil {
		t.Skipf("no symbolic links here: %v", err)
	}
	ctx := context.Background()
	if _, err := d.Get(ctx, "link/secret", 0, -1); err == nil {
		t.Error("read through a link that leads outside")
	}
	if err := d.Put(ctx, "link/new", strings.NewReader("x"), 1); err == nil {
		t.Error("wrote through a link that leads outside")
	}
	if err := d.Delete(ctx, "link/secret"); err == nil {
		if _, statErr := os.Stat(filepath.Join(outside, "secret")); statErr != nil {
			t.Error("deleted through a link that leads outside")
		}
	}
}

func TestDiskPermissionsAndLeftovers(t *testing.T) {
	d := openDisk(t)
	ctx := context.Background()
	if err := d.Put(ctx, "aa/x/0", strings.NewReader("x"), 1); err != nil {
		t.Fatal(err)
	}
	for path, want := range map[string]os.FileMode{"aa": 0o700, "aa/x": 0o700, "aa/x/0": 0o600} {
		info, err := os.Stat(filepath.Join(d.Path(), path))
		if err != nil {
			t.Fatal(err)
		}
		if got := info.Mode().Perm(); got != want {
			t.Errorf("%s: mode %o, want %o", path, got, want)
		}
	}
	if err := d.Delete(ctx, "aa/x/0"); err != nil {
		t.Fatal(err)
	}
	if _, err := os.Stat(filepath.Join(d.Path(), "aa")); !os.IsNotExist(err) {
		t.Errorf("the empty folder is still there: %v", err)
	}
	old, fresh := filepath.Join(d.Path(), tempDir, "old"), filepath.Join(d.Path(), tempDir, "fresh")
	for _, p := range []string{old, fresh} {
		if err := os.WriteFile(p, []byte("half"), 0o600); err != nil {
			t.Fatal(err)
		}
	}
	long := time.Now().Add(-48 * time.Hour)
	if err := os.Chtimes(old, long, long); err != nil {
		t.Fatal(err)
	}
	if _, err := OpenDisk(d.Path()); err != nil {
		t.Fatal(err)
	}
	if _, err := os.Stat(old); !os.IsNotExist(err) {
		t.Error("an old half-written file is still there")
	}
	if _, err := os.Stat(fresh); err != nil {
		t.Error("a file that is being written was removed")
	}
	if sp, err := d.Space(); err != nil || sp.Total == 0 || sp.Free > sp.Total {
		t.Errorf("space: %+v %v", sp, err)
	}
}

// Writing next to somebody who removes the folder's last object must work.
func TestDiskPutWhileFoldersVanish(t *testing.T) {
	d := openDisk(t)
	ctx := context.Background()
	var wg sync.WaitGroup
	for w := range 8 {
		wg.Add(1)
		go func() {
			defer wg.Done()
			name := fmt.Sprintf("aa/shared/%d", w)
			for range 100 {
				if err := d.Put(ctx, name, strings.NewReader("x"), 1); err != nil {
					t.Errorf("put: %v", err)
					return
				}
				if err := d.Delete(ctx, name); err != nil {
					t.Errorf("delete: %v", err)
					return
				}
			}
		}()
	}
	wg.Wait()
}

// A part sees its own objects only, and the rest does not see it as anything
// but names with a prefix.
func TestUnder(t *testing.T) {
	ctx := context.Background()
	disk := openDisk(t)
	one, two := Under(disk, "one"), Under(disk, "one-more")
	for s, text := range map[Store]string{one: "1", two: "22", disk: "333"} {
		if err := s.Put(ctx, "same/name", strings.NewReader(text), int64(len(text))); err != nil {
			t.Fatal(err)
		}
	}
	if got := names(t, one, "") + " | " + names(t, one, "same/") + " | " + names(t, two, "") + " | " + names(t, disk, ""); got !=
		"same/name=1 | same/name=1 | same/name=2 | one-more/same/name=2 one/same/name=1 same/name=3" {
		t.Error(got)
	}
	if err := one.Delete(ctx, "same/name"); err != nil {
		t.Fatal(err)
	}
	if read(t, two, "same/name", 0, -1)+read(t, disk, "same/name", 0, -1) != "22333" {
		t.Error("deleting in one part touched another")
	}
	if err := one.Put(ctx, "../same/name", strings.NewReader("x"), 1); err == nil {
		t.Error("a name led out of its part")
	}
	if err := one.List(ctx, "../", func(string, int64) error { return nil }); err == nil {
		t.Error("a listing led out of its part")
	}
	if _, ok := one.(Spacer); !ok {
		t.Error("a part of a disk does not know its room")
	}
	if _, ok := Under(openFakeS3(t, ""), "x").(Spacer); ok {
		t.Error("a part of a bucket claims to know its room")
	}
}

func TestSpace(t *testing.T) {
	const g = 1 << 30
	for _, c := range []struct {
		total, free, reserve uint64
		shortage             string
	}{
		{4 * g, 2 * g, g / 2, ""}, {4 * g, g, g / 2, "medium"}, {4 * g, g - 1, g / 2, "high"}, {4 * g, g/2 - 1, g / 2, "critical"},
		{40 * g, 7 * g, 2 * g, ""}, {40 * g, 5 * g, 2 * g, "medium"}, {40 * g, 3 * g, 2 * g, "high"}, {40 * g, g, 2 * g, "critical"},
		{4000 * g, 16 * g, 5 * g, ""}, {4000 * g, 11 * g, 5 * g, "medium"}, {4000 * g, 6 * g, 5 * g, "high"}, {4000 * g, 0, 5 * g, "critical"},
	} {
		s := Space{Total: c.total, Free: c.free}
		if s.Reserve() != c.reserve || s.Shortage() != c.shortage {
			t.Errorf("%d GiB with %d MiB free: reserve %d MiB, shortage %q; want %d and %q", c.total/g, c.free>>20, s.Reserve()>>20, s.Shortage(), c.reserve>>20, c.shortage)
		}
		if s.Fits(0) != (c.shortage != "critical") || s.Fits(int64(c.total)) {
			t.Errorf("%d GiB with %d MiB free: what fits is wrong", c.total/g, c.free>>20)
		}
	}
	full := Space{Total: 40 * g, Free: 3 * g}
	if !full.Fits(g) || full.Fits(g+1) || !full.Fits(-1) {
		t.Error("the limit is not where the reserve begins")
	}

	disk, bucket := openDisk(t), openFakeS3(t, "")
	if !HasRoom(disk, 1) || HasRoom(disk, 1<<60) || !HasRoom(bucket, 1<<60) {
		t.Error("room of a real disk and of a bucket")
	}
	if !SameDisk(disk, openDisk(t)) || SameDisk(disk, bucket) || SameDisk(bucket, bucket) {
		t.Error("two folders of one disk, and a bucket")
	}
	if memory, err := OpenDisk("/dev/shm/avikeep-test"); err == nil {
		if SameDisk(disk, memory) {
			t.Error("a folder in memory counts as the same disk")
		}
		_ = os.RemoveAll("/dev/shm/avikeep-test")
	}
}

// roomy is a disk whose room a test decides.
type roomy struct {
	Store
	free uint64
	err  error
}

func (r *roomy) Space() (Space, error) { return Space{Total: 100 << 30, Free: r.free}, r.err }

func TestKeepReserve(t *testing.T) {
	ctx := context.Background()
	disk := &roomy{Store: openDisk(t), free: 5<<30 + 10}
	for name, s := range map[string]Store{"whole": KeepReserve(disk), "part": Under(KeepReserve(disk), "part"), "reserve of a part": KeepReserve(Under(disk, "part"))} {
		if err := s.Put(ctx, "fits", strings.NewReader("0123456789"), 10); err != nil {
			t.Errorf("%s: what fits was refused: %v", name, err)
		}
		if err := s.Put(ctx, "large", strings.NewReader("0123456789a"), 11); !errors.Is(err, ErrFull) {
			t.Errorf("%s: the reserve was used: %v", name, err)
		}
		if got := read(t, s, "fits", 0, -1); got != "0123456789" {
			t.Errorf("%s: read %q", name, got)
		}
		if _, err := s.Size(ctx, "large"); !errors.Is(err, ErrNotFound) {
			t.Errorf("%s: what was refused is there: %v", name, err)
		}
	}
	// Nobody knows how much room there is: writing shows it.
	disk.free, disk.err = 0, errors.New("unknown")
	if err := KeepReserve(disk).Put(ctx, "try", strings.NewReader("x"), 1); err != nil {
		t.Errorf("with unknown room: %v", err)
	}
	s3 := openFakeS3(t, "")
	if KeepReserve(s3) != Store(s3) {
		t.Error("an object store has no reserve")
	}
}

func TestOpen(t *testing.T) {
	if s, err := Open(Config{Path: t.TempDir()}); err != nil || s.Name() == "" {
		t.Errorf("default: %v", err)
	}
	for name, cfg := range map[string]Config{
		"no folder":       {},
		"unknown":         {Provider: "ftp"},
		"s3 without keys": {Provider: "s3", Endpoint: "http://x", Bucket: "b"},
		"s3 bad prefix":   {Provider: "s3", Endpoint: "http://x", Bucket: "b", AccessKeyID: "a", SecretKey: "s", Prefix: "../up"},
	} {
		if _, err := Open(cfg); err == nil {
			t.Errorf("%s: accepted", name)
		}
	}
}

// --- a small S3 server, enough to check what the client sends ---

type fakeS3 struct {
	mu      sync.Mutex
	objects map[string][]byte
	t       *testing.T
}

func openFakeS3(t *testing.T, prefix string) *S3 {
	t.Helper()
	f := &fakeS3{objects: map[string][]byte{}, t: t}
	srv := httptest.NewServer(f)
	t.Cleanup(srv.Close)
	s, err := OpenS3(Config{Endpoint: srv.URL, Bucket: "bucket", AccessKeyID: "id", SecretKey: "secret", Prefix: prefix, ForcePathStyle: true})
	if err != nil {
		t.Fatal(err)
	}
	return s
}

func (f *fakeS3) ServeHTTP(w http.ResponseWriter, r *http.Request) {
	f.mu.Lock()
	defer f.mu.Unlock()
	if !strings.HasPrefix(r.Header.Get("Authorization"), "AWS4-HMAC-SHA256 ") {
		f.t.Errorf("%s %s: not signed", r.Method, r.URL)
	}
	key := strings.TrimPrefix(r.URL.Path, "/bucket/")
	if r.URL.Query().Get("list-type") == "2" {
		f.list(w, r)
		return
	}
	if !strings.HasPrefix(key, "keep/") {
		f.t.Errorf("%s %s: outside the configured prefix", r.Method, key)
	}
	body, ok := f.objects[key]
	switch r.Method {
	case http.MethodPut:
		b, err := io.ReadAll(r.Body)
		if err != nil || strconv.Itoa(len(b)) != r.Header.Get("Content-Length") {
			f.t.Errorf("put %s: %d bytes, announced %s, %v", key, len(b), r.Header.Get("Content-Length"), err)
		}
		f.objects[key] = b
	case http.MethodDelete:
		delete(f.objects, key)
		w.WriteHeader(http.StatusNoContent)
	case http.MethodGet, http.MethodHead:
		if !ok {
			w.WriteHeader(http.StatusNotFound)
			if r.Method == http.MethodGet {
				_, _ = io.WriteString(w, `<Error><Code>NoSuchKey</Code><Message>none</Message></Error>`)
			}
			return
		}
		http.ServeContent(w, r, "", time.Time{}, bytes.NewReader(body))
	}
}

// list answers two objects per page, so paging is exercised.
func (f *fakeS3) list(w http.ResponseWriter, r *http.Request) {
	var keys []string
	for k := range f.objects {
		if strings.HasPrefix(k, r.URL.Query().Get("prefix")) && k > r.URL.Query().Get("continuation-token") {
			keys = append(keys, k)
		}
	}
	sort.Strings(keys)
	type object struct {
		Key  string
		Size int
	}
	out := struct {
		XMLName               xml.Name `xml:"ListBucketResult"`
		IsTruncated           bool
		NextContinuationToken string `xml:",omitempty"`
		Contents              []object
	}{}
	for i, k := range keys {
		if i == 2 {
			out.IsTruncated, out.NextContinuationToken = true, keys[1]
			break
		}
		out.Contents = append(out.Contents, object{k, len(f.objects[k])})
	}
	_ = xml.NewEncoder(w).Encode(out)
}

// The browser shows a warning when "shortage" says so, and has no rule of its
// own.
func TestSpaceSaysWhetherItIsShort(t *testing.T) {
	for _, room := range []Space{{Total: 40 << 30, Free: 30 << 30}, {Total: 40 << 30, Free: 3 << 30}} {
		raw, err := json.Marshal(map[string]any{"disk": &room})
		want := fmt.Sprintf(`{"disk":{"total_bytes":%d,"free_bytes":%d,"shortage":%q}}`, room.Total, room.Free, room.Shortage())
		if err != nil || string(raw) != want {
			t.Errorf("got %s (%v), want %s", raw, err, want)
		}
	}
}
