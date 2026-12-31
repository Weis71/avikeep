package blob

import (
	"bytes"
	"context"
	"errors"
	"fmt"
	"io"
	"math/rand/v2"
	"net/http"
	"net/http/httptest"
	"os"
	"path/filepath"
	"strings"
	"testing"
	"time"

	"github.com/google/uuid"

	"avikeep/internal/keyring"
	"avikeep/internal/storage"
)

func newStore(t *testing.T) (*Store, *storage.Disk) {
	t.Helper()
	disk, err := storage.OpenDisk(t.TempDir())
	if err != nil {
		t.Fatal(err)
	}
	ring, err := keyring.Parse(keyring.Generate("k1"))
	if err != nil {
		t.Fatal(err)
	}
	return NewStore(disk, ring), disk
}

func content(n int) []byte {
	b := make([]byte, n)
	src := rand.NewChaCha8([32]byte{1, 2, 3})
	_, _ = src.Read(b)
	return b
}

func readAll(t *testing.T, s *Store, b Info) ([]byte, error) {
	t.Helper()
	r, err := s.Open(context.Background(), b)
	if err != nil {
		return nil, err
	}
	defer r.Close()
	return io.ReadAll(r)
}

func TestRoundTripAtEveryBoundary(t *testing.T) {
	s, disk := newStore(t)
	ctx := context.Background()
	for _, size := range []int{
		0, 1, SegmentSize - 1, SegmentSize, SegmentSize + 1, 3 * SegmentSize,
		ChunkSize - 1, ChunkSize, ChunkSize + 1, ChunkSize + SegmentSize, 2*ChunkSize + 12345,
	} {
		want := content(size)
		b, err := s.Put(ctx, bytes.NewReader(want), int64(size))
		if err != nil {
			t.Fatalf("%d: %v", size, err)
		}
		got, err := readAll(t, s, b)
		if err != nil || !bytes.Equal(got, want) {
			t.Fatalf("%d bytes: read %d, %v", size, len(got), err)
		}
		var stored int64
		count := 0
		if err := disk.List(ctx, Prefix, func(name string, n int64) error {
			id, chunk, ok := ParseObjectName(name)
			if !ok || id != b.ID || chunk >= Chunks(b.Size) {
				t.Errorf("unexpected object %s", name)
			}
			stored += n
			count++
			sealed, err := os.ReadFile(filepath.Join(disk.Path(), name))
			if err != nil {
				return err
			}
			return s.CheckChunk(b, chunk, sealed)
		}); err != nil {
			t.Fatalf("%d bytes: %v", size, err)
		}
		if count != Chunks(int64(size)) || stored != StoredBytes(int64(size)) {
			t.Errorf("%d bytes: %d objects with %d bytes, want %d with %d", size, count, stored, Chunks(int64(size)), StoredBytes(int64(size)))
		}
		if err := s.Delete(ctx, b.ID, Chunks(b.Size)); err != nil {
			t.Fatal(err)
		}
		if _, err := readAll(t, s, b); size > 0 && !errors.Is(err, ErrDamaged) {
			t.Errorf("%d bytes: read after deleting: %v", size, err)
		}
	}
}

func TestReadingFromAnyPosition(t *testing.T) {
	s, _ := newStore(t)
	size := ChunkSize + 3*SegmentSize + 77
	want := content(size)
	b, err := s.Put(context.Background(), bytes.NewReader(want), int64(size))
	if err != nil {
		t.Fatal(err)
	}
	r, err := s.Open(context.Background(), b)
	if err != nil {
		t.Fatal(err)
	}
	defer r.Close()
	rnd := rand.New(rand.NewPCG(1, 2))
	for i := range 300 {
		at := rnd.Int64N(int64(size))
		n := rnd.Int64N(200_000) + 1
		if i%10 == 0 { // around a chunk's edge
			at = ChunkSize - rnd.Int64N(100)
		}
		if _, err := r.Seek(at, io.SeekStart); err != nil {
			t.Fatal(err)
		}
		got, err := io.ReadAll(io.LimitReader(r, n))
		if err != nil {
			t.Fatal(err)
		}
		if !bytes.Equal(got, want[at:min(at+n, int64(size))]) {
			t.Fatalf("read %d+%d differs", at, n)
		}
	}
	if at, err := r.Seek(-10, io.SeekEnd); err != nil || at != int64(size)-10 {
		t.Fatalf("seek from the end: %d %v", at, err)
	}
	if _, err := r.Seek(-1, io.SeekStart); err == nil {
		t.Error("seek before the start accepted")
	}
}

func TestRangeRequests(t *testing.T) {
	s, _ := newStore(t)
	size := 5*SegmentSize + 9
	want := content(size)
	b, err := s.Put(context.Background(), bytes.NewReader(want), int64(size))
	if err != nil {
		t.Fatal(err)
	}
	for header, part := range map[string][]byte{
		"":                    want,
		"bytes=0-0":           want[:1],
		"bytes=65530-65545":   want[65530:65546],
		"bytes=100000-":       want[100000:],
		"bytes=-20":           want[size-20:],
		"bytes=327680-999999": want[327680:],
	} {
		r, err := s.Open(context.Background(), b)
		if err != nil {
			t.Fatal(err)
		}
		req := httptest.NewRequest(http.MethodGet, "/", nil)
		if header != "" {
			req.Header.Set("Range", header)
		}
		w := httptest.NewRecorder()
		http.ServeContent(w, req, "x.bin", time.Time{}, r)
		if !bytes.Equal(w.Body.Bytes(), part) {
			t.Errorf("%q: %d bytes, want %d", header, w.Body.Len(), len(part))
		}
	}
}

// Whatever happens to the stored objects or to the row, the reader must
// report it and never return changed content.
func TestTamperingIsNoticed(t *testing.T) {
	ctx := context.Background()
	size := int64(ChunkSize + 3*SegmentSize)
	plain := content(int(size))

	type env struct {
		s    *Store
		disk *storage.Disk
		b, c Info
	}
	path := func(e env, b Info, n int) string { return filepath.Join(e.disk.Path(), ObjectName(b.ID, n)) }
	load := func(p string) []byte {
		raw, err := os.ReadFile(p)
		if err != nil {
			t.Fatal(err)
		}
		return raw
	}
	save := func(p string, raw []byte) {
		if err := os.WriteFile(p, raw, 0o600); err != nil {
			t.Fatal(err)
		}
	}
	const seg = SegmentSize + overhead
	for name, change := range map[string]func(e env) Info{
		"one changed bit": func(e env) Info {
			p := path(e, e.b, 1)
			raw := load(p)
			raw[seg+500] ^= 1
			save(p, raw)
			return e.b
		},
		"two segments swapped": func(e env) Info {
			p := path(e, e.b, 1)
			raw := load(p)
			swapped := append(append(append([]byte{}, raw[seg:2*seg]...), raw[:seg]...), raw[2*seg:]...)
			save(p, swapped)
			return e.b
		},
		"a chunk of another blob": func(e env) Info {
			save(path(e, e.b, 1), load(path(e, e.c, 1)))
			return e.b
		},
		"a chunk cut at a segment": func(e env) Info {
			p := path(e, e.b, 1)
			save(p, load(p)[:2*seg])
			return e.b
		},
		"cut, and the size changed to match": func(e env) Info {
			p := path(e, e.b, 1)
			save(p, load(p)[:2*seg])
			b := e.b
			b.Size -= SegmentSize
			return b
		},
		"last chunk removed, and the size changed to match": func(e env) Info {
			if err := os.Remove(path(e, e.b, 1)); err != nil {
				t.Fatal(err)
			}
			b := e.b
			b.Size = ChunkSize
			return b
		},
		"a missing chunk": func(e env) Info {
			if err := os.Remove(path(e, e.b, 0)); err != nil {
				t.Fatal(err)
			}
			return e.b
		},
		"another blob's key": func(e env) Info {
			b := e.b
			b.KeySealed = e.c.KeySealed
			return b
		},
		"another blob's row": func(e env) Info {
			b := e.c
			b.ID = e.b.ID
			return b
		},
	} {
		t.Run(name, func(t *testing.T) {
			s, disk := newStore(t)
			b, err := s.Put(ctx, bytes.NewReader(plain), size)
			if err != nil {
				t.Fatal(err)
			}
			c, err := s.Put(ctx, bytes.NewReader(plain), size)
			if err != nil {
				t.Fatal(err)
			}
			changed := change(env{s, disk, b, c})
			got, err := readAll(t, s, changed)
			if err == nil {
				t.Fatalf("read %d bytes without an error", len(got))
			}
			if !bytes.HasPrefix(plain, got) {
				t.Fatal("returned changed content before the error")
			}
			// Looking at whole chunks finds the same.
			err = nil
			for n := range Chunks(changed.Size) {
				sealed, _ := os.ReadFile(path(env{s, disk, b, c}, changed, n))
				err = errors.Join(err, s.CheckChunk(changed, n, sealed))
			}
			if err == nil {
				t.Fatal("CheckChunk accepted every chunk")
			}
		})
	}
}

func TestObjectNames(t *testing.T) {
	id := uuid.New()
	for n := range 12 {
		if got, m, ok := ParseObjectName(ObjectName(id, n)); !ok || got != id || m != n {
			t.Errorf("chunk %d: %v %d %v", n, got, m, ok)
		}
	}
	s := id.String()
	for _, name := range []string{"", "blobs", "blobs/" + s[:2] + "/" + s, "blobs/zz/" + s + "/0", "other/" + s[:2] + "/" + s + "/0",
		"blobs/" + s[:2] + "/" + s + "/00", "blobs/" + s[:2] + "/" + s + "/-1", "blobs/" + s[:2] + "/" + strings.ToUpper(s) + "/0", "blobs/" + s[:2] + "/" + s + "/0/1"} {
		if _, _, ok := ParseObjectName(name); ok {
			t.Errorf("%q passed as the name of a chunk", name)
		}
	}
}

func TestStoredBytesRevealNothing(t *testing.T) {
	s, disk := newStore(t)
	text := strings.Repeat("salary of everybody ", 5000)
	b, err := s.Put(context.Background(), strings.NewReader(text), int64(len(text)))
	if err != nil {
		t.Fatal(err)
	}
	raw, err := os.ReadFile(filepath.Join(disk.Path(), ObjectName(b.ID, 0)))
	if err != nil {
		t.Fatal(err)
	}
	if bytes.Contains(raw, []byte("salary")) {
		t.Fatal("the content is readable on the disk")
	}
	// Another server's key, even under the same name, opens nothing.
	other, err := keyring.Parse(keyring.Generate("k1"))
	if err != nil {
		t.Fatal(err)
	}
	if _, err := NewStore(disk, other).Open(context.Background(), b); err == nil {
		t.Fatal("another server key opened the blob")
	}
}

func TestChunksMustHaveTheirExactSize(t *testing.T) {
	s, disk := newStore(t)
	ctx := context.Background()
	b := s.New(ChunkSize + 10)
	for name, c := range map[string]struct {
		n    int
		size int
	}{
		"short last":  {1, 9},
		"long last":   {1, 11},
		"short first": {0, ChunkSize - 1},
		"negative":    {-1, 1},
		"beyond":      {2, 1},
	} {
		if err := s.PutChunk(ctx, b, c.n, bytes.NewReader(content(c.size))); err == nil {
			t.Errorf("%s: accepted", name)
		}
	}
	if err := disk.List(ctx, "", func(name string, _ int64) error { return fmt.Errorf("left behind: %s", name) }); err != nil {
		t.Error(err)
	}
	for _, n := range []int{1, 0, 1} { // any order, and one of them twice
		if err := s.PutChunk(ctx, b, n, bytes.NewReader(content(int(ChunkBytes(b.Size, n))))); err != nil {
			t.Fatal(err)
		}
	}
	if got, err := readAll(t, s, b); err != nil || len(got) != ChunkSize+10 {
		t.Fatalf("read %d: %v", len(got), err)
	}
	if _, err := s.Put(ctx, strings.NewReader("too much"), 3); err == nil {
		t.Error("more content than announced was accepted")
	}
	if _, err := s.Put(ctx, strings.NewReader("little"), 30); err == nil {
		t.Error("less content than announced was accepted")
	}
}

func BenchmarkPutAndRead(b *testing.B) {
	disk, err := storage.OpenDisk(b.TempDir())
	if err != nil {
		b.Fatal(err)
	}
	ring, _ := keyring.Parse(keyring.Generate("k1"))
	s := NewStore(disk, ring)
	data := content(4 * ChunkSize)
	b.SetBytes(int64(2 * len(data)))
	for range b.N {
		info, err := s.Put(context.Background(), bytes.NewReader(data), int64(len(data)))
		if err != nil {
			b.Fatal(err)
		}
		r, _ := s.Open(context.Background(), info)
		if _, err := io.Copy(io.Discard, r); err != nil {
			b.Fatal(err)
		}
		_ = r.Close()
	}
}
