package backup

import (
	"bytes"
	"context"
	"crypto/sha256"
	"encoding/hex"
	"errors"
	"fmt"
	"hash"
	"io"
	"strconv"

	"avikeep/internal/storage"
)

// pieceSize is how much of a part one stored object holds.
const pieceSize = 8 << 20

// Part describes a part of a backup.
type Part struct {
	Pieces int    `json:"pieces"`
	Bytes  int64  `json:"bytes"`
	SHA256 string `json:"sha256"`
}

func pieceName(part string, n int) string { return part + "/" + strconv.Itoa(n) }

// writer seals what is written to it and stores it in pieces, each as soon as
// it is known not to be the last one.
type writer struct {
	ctx   context.Context
	home  storage.Store // the folder of the backup
	box   *box
	part  string
	buf   []byte
	done  Part
	hash  hash.Hash
	wrote func(int64)
}

func newWriter(ctx context.Context, home storage.Store, b *box, part string, wrote func(int64)) *writer {
	return &writer{ctx: ctx, home: home, box: b, part: part, buf: make([]byte, 0, 64<<10), hash: sha256.New(), wrote: wrote}
}

func (w *writer) Write(p []byte) (int, error) {
	total := len(p)
	for len(p) > 0 {
		if len(w.buf) == pieceSize {
			if err := w.flush(false); err != nil {
				return total - len(p), err
			}
		}
		n := min(len(p), pieceSize-len(w.buf))
		w.buf = append(w.buf, p[:n]...)
		p = p[n:]
	}
	return total, nil
}

func (w *writer) flush(last bool) error {
	sealed := w.box.seal(w.part, w.done.Pieces, last, w.buf)
	if err := w.home.Put(w.ctx, pieceName(w.part, w.done.Pieces), bytes.NewReader(sealed), int64(len(sealed))); err != nil {
		return err
	}
	w.hash.Write(w.buf)
	w.done.Pieces++
	w.done.Bytes += int64(len(w.buf))
	w.buf = w.buf[:0]
	if w.wrote != nil {
		w.wrote(w.done.Bytes)
	}
	return nil
}

// Close stores the last piece. Without it the part is not complete.
func (w *writer) Close() error {
	if err := w.flush(true); err != nil {
		return err
	}
	w.done.SHA256 = hex.EncodeToString(w.hash.Sum(nil))
	return nil
}

// reader reads a part back. It fails if anything is missing or not what was
// written, at the latest where the part ends.
type reader struct {
	ctx  context.Context
	home storage.Store
	box  *box
	part string
	want Part
	n    int
	rest []byte
	read int64
	hash hash.Hash
	err  error
}

func newReader(ctx context.Context, home storage.Store, b *box, part string, want Part) *reader {
	return &reader{ctx: ctx, home: home, box: b, part: part, want: want, hash: sha256.New()}
}

func (r *reader) Read(p []byte) (int, error) {
	for len(r.rest) == 0 && r.err == nil {
		r.err = r.next()
	}
	if len(r.rest) == 0 {
		return 0, r.err
	}
	n := copy(p, r.rest)
	r.rest = r.rest[n:]
	return n, nil
}

func (r *reader) next() error {
	if r.n == r.want.Pieces {
		if r.read != r.want.Bytes || hex.EncodeToString(r.hash.Sum(nil)) != r.want.SHA256 {
			return fmt.Errorf("%w: %s is not what was written", ErrChanged, r.part)
		}
		return io.EOF
	}
	sealed, err := fetch(r.ctx, r.home, pieceName(r.part, r.n))
	if err != nil {
		return err
	}
	plain, err := r.box.open(r.part, r.n, r.n == r.want.Pieces-1, sealed)
	if err != nil {
		return err
	}
	r.n++
	r.rest = plain
	r.read += int64(len(plain))
	r.hash.Write(plain)
	return nil
}

// drain reads what is left and says whether the whole part was right.
func (r *reader) drain() error {
	if _, err := io.Copy(io.Discard, r); err != nil {
		return err
	}
	if !errors.Is(r.err, io.EOF) {
		return r.err
	}
	return nil
}

// fetch reads a small object. A missing one is damage.
func fetch(ctx context.Context, s storage.Store, name string) ([]byte, error) {
	r, err := s.Get(ctx, name, 0, -1)
	if errors.Is(err, storage.ErrNotFound) {
		return nil, fmt.Errorf("%w: %s is missing", ErrChanged, name)
	}
	if err != nil {
		return nil, err
	}
	defer r.Close()
	const most = pieceSize + headerSize + tagSize
	out, err := io.ReadAll(io.LimitReader(r, most+1))
	if err == nil && len(out) > most {
		err = fmt.Errorf("%w: %s is too large", ErrChanged, name)
	}
	return out, err
}
