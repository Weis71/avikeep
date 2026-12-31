// Package blob stores content encrypted at rest.
//
// A blob is one immutable piece of content: a file, an older version of it, a
// picture. It has a random key of its own, which the database holds sealed
// under the server's key (internal/keyring). Whoever copies the storage
// folder, or the storage folder and the database, gets nothing readable
// without that key; removing the blob's row makes its content unreadable at
// once, wherever copies of it still lie.
//
// This is protection at rest, not end-to-end encryption: the running server
// can read what it stores here. The Vault, confidential spaces and private
// documents arrive already encrypted by the browser.
//
// # Format (version 1)
//
// Content is cut into chunks of ChunkSize, each stored as one object named
// "blobs/<first two digits>/<blob id>/<number>". A chunk is a row of
// segments: nonce (12 bytes), AES-256-GCM ciphertext of up to SegmentSize
// bytes, tag (16 bytes). The additional data of every segment is
//
//	"avikeep/blob/v1" | blob id (16) | chunk (4) | segment (4) | end (1)
//
// with end 0 inside a chunk, 1 for a chunk's last segment and 2 for the last
// segment of the whole blob. So segments, chunks and blobs cannot be swapped,
// repeated or cut off without the reader noticing. Empty content has one
// chunk with one empty segment.
package blob

import (
	"context"
	"crypto/aes"
	"crypto/cipher"
	"crypto/rand"
	"encoding/binary"
	"errors"
	"fmt"
	"io"
	"strconv"
	"strings"

	"github.com/google/uuid"

	"avikeep/internal/keyring"
	"avikeep/internal/storage"
)

const (
	// SegmentSize is how much content is encrypted at a time.
	SegmentSize = 64 << 10
	// ChunkSize is how much content one stored object holds. It is also the
	// size of the parts of an upload.
	ChunkSize = 8 << 20

	nonceSize = 12
	tagSize   = 16
	overhead  = nonceSize + tagSize

	label = "avikeep/blob/v1"

	// Prefix is where blobs live in the store.
	Prefix = "blobs/"
)

// ErrDamaged: stored content is incomplete or was changed.
var ErrDamaged = errors.New("blob: the stored content is damaged")

// Info is what the database knows about a blob.
type Info struct {
	ID uuid.UUID
	// KeySealed is the blob's key, sealed under the server's key.
	KeySealed string
	Size      int64
}

// Chunks is how many objects content of this size takes.
func Chunks(size int64) int {
	if size <= 0 {
		return 1
	}
	return int((size + ChunkSize - 1) / ChunkSize)
}

// ChunkBytes is how much content chunk n of a blob holds.
func ChunkBytes(size int64, n int) int64 {
	if n < 0 || n >= Chunks(size) {
		return 0
	}
	return min(ChunkSize, size-int64(n)*ChunkSize)
}

// sealedBytes is the stored size of a chunk with this much content.
func sealedBytes(plain int64) int64 {
	return plain + segments(plain)*overhead
}

func segments(plain int64) int64 {
	if plain == 0 {
		return 1
	}
	return (plain + SegmentSize - 1) / SegmentSize
}

// StoredBytes is how much room content of this size takes in the store.
func StoredBytes(size int64) int64 {
	total := int64(0)
	for n := range Chunks(size) {
		total += sealedBytes(ChunkBytes(size, n))
	}
	return total
}

// Store reads and writes blobs.
type Store struct {
	objects storage.Store
	ring    *keyring.Ring
}

// NewStore returns a Store that keeps its objects in the given place.
func NewStore(objects storage.Store, ring *keyring.Ring) *Store {
	return &Store{objects: objects, ring: ring}
}

// Objects is the store underneath, for health checks and maintenance.
func (s *Store) Objects() storage.Store { return s.objects }

// New makes the identity and the key of a blob that will hold size bytes.
// Nothing is stored yet.
func (s *Store) New(size int64) Info {
	key := make([]byte, 32)
	_, _ = rand.Read(key) // stops the program if there is no randomness
	id := uuid.New()
	return Info{ID: id, KeySealed: s.ring.Seal(keyring.BlobKeys, key, id.String()), Size: size}
}

func (s *Store) open(b Info) (cipher.AEAD, error) {
	key, err := s.ring.Open(keyring.BlobKeys, b.KeySealed, b.ID.String())
	if err != nil {
		return nil, fmt.Errorf("blob %s: %w", b.ID, err)
	}
	block, err := aes.NewCipher(key)
	if err != nil {
		return nil, err
	}
	return cipher.NewGCM(block)
}

// ObjectName is where chunk n of a blob is stored.
func ObjectName(id uuid.UUID, n int) string {
	s := id.String()
	return Prefix + s[:2] + "/" + s + "/" + strconv.Itoa(n)
}

// ParseObjectName is the inverse of ObjectName. Other objects are not ok.
func ParseObjectName(name string) (id uuid.UUID, n int, ok bool) {
	parts := strings.Split(name, "/")
	if len(parts) != 4 {
		return id, 0, false
	}
	id, err1 := uuid.Parse(parts[2])
	n, err2 := strconv.Atoi(parts[3])
	return id, n, err1 == nil && err2 == nil && n >= 0 && ObjectName(id, n) == name
}

// CheckChunk finds out whether sealed is what the store has to hold as chunk n
// of a blob, complete and unchanged.
func (s *Store) CheckChunk(b Info, n int, sealed []byte) error {
	plain := ChunkBytes(b.Size, n)
	if n < 0 || n >= Chunks(b.Size) || int64(len(sealed)) != sealedBytes(plain) {
		return fmt.Errorf("%w: chunk %d of blob %s has the wrong size", ErrDamaged, n, b.ID)
	}
	aead, err := s.open(b)
	if err != nil {
		return err
	}
	pos := position{blob: b.ID, chunk: uint32(n), final: n == Chunks(b.Size)-1}
	buf := make([]byte, 0, SegmentSize)
	for i := range segments(plain) {
		part := sealed[i*(SegmentSize+overhead):]
		part = part[:min(int64(len(part)), SegmentSize+overhead)]
		if _, err := aead.Open(buf, part[:nonceSize], part[nonceSize:], pos.aad(i, i == segments(plain)-1)); err != nil {
			return fmt.Errorf("%w: chunk %d of blob %s", ErrDamaged, n, b.ID)
		}
	}
	return nil
}

// PutChunk stores chunk n of a blob. The reader must hold exactly the
// chunk's share of the content (ChunkBytes). A chunk can be sent again.
func (s *Store) PutChunk(ctx context.Context, b Info, n int, content io.Reader) error {
	if n < 0 || n >= Chunks(b.Size) {
		return fmt.Errorf("blob: no chunk %d in %d bytes", n, b.Size)
	}
	aead, err := s.open(b)
	if err != nil {
		return err
	}
	plain := ChunkBytes(b.Size, n)
	return s.objects.Put(ctx, ObjectName(b.ID, n), &sealer{
		aead: aead,
		src:  content,
		pos:  position{blob: b.ID, chunk: uint32(n), final: n == Chunks(b.Size)-1},
		left: plain,
		last: segments(plain) - 1,
	}, sealedBytes(plain))
}

// Put stores content whose size is known as a new blob.
func (s *Store) Put(ctx context.Context, content io.Reader, size int64) (Info, error) {
	b := s.New(size)
	for n := range Chunks(size) {
		if err := s.PutChunk(ctx, b, n, io.LimitReader(content, ChunkBytes(size, n))); err != nil {
			s.discard(ctx, b)
			return Info{}, err
		}
	}
	if more(content) {
		s.discard(ctx, b)
		return Info{}, errors.New("blob: more content than announced")
	}
	return b, nil
}

func (s *Store) discard(ctx context.Context, b Info) {
	_ = s.Delete(context.WithoutCancel(ctx), b.ID, Chunks(b.Size))
}

// Delete removes a blob's objects. Objects that are already gone are fine.
func (s *Store) Delete(ctx context.Context, id uuid.UUID, chunks int) error {
	var failed error
	for n := range chunks {
		if err := s.objects.Delete(ctx, ObjectName(id, n)); err != nil && failed == nil {
			failed = err
		}
	}
	return failed
}

// Open returns the content for reading from any position. Nothing is fetched
// before the first Read, and every byte returned has been authenticated.
func (s *Store) Open(ctx context.Context, b Info) (*Reader, error) {
	aead, err := s.open(b)
	if err != nil {
		return nil, err
	}
	return &Reader{ctx: ctx, objects: s.objects, aead: aead, blob: b}, nil
}

type position struct {
	blob  uuid.UUID
	chunk uint32
	final bool // the blob's last chunk
}

func (p position) aad(segment int64, last bool) []byte {
	out := make([]byte, 0, len(label)+25)
	out = append(out, label...)
	out = append(out, p.blob[:]...)
	out = binary.BigEndian.AppendUint32(out, p.chunk)
	out = binary.BigEndian.AppendUint32(out, uint32(segment))
	switch {
	case !last:
		return append(out, 0)
	case !p.final:
		return append(out, 1)
	}
	return append(out, 2)
}

// sealer turns content into the stored form while it is read.
type sealer struct {
	aead    cipher.AEAD
	src     io.Reader
	pos     position
	left    int64 // content still to read
	segment int64
	last    int64 // number of the last segment
	buf     []byte
	out     []byte // sealed, not handed out yet
}

func (s *sealer) Read(p []byte) (int, error) {
	if len(s.out) == 0 {
		if s.segment > s.last {
			if more(s.src) {
				return 0, errors.New("blob: more content than announced")
			}
			return 0, io.EOF
		}
		if s.buf == nil {
			s.buf = make([]byte, nonceSize+SegmentSize+tagSize)
		}
		n := min(SegmentSize, s.left)
		nonce, plain := s.buf[:nonceSize], s.buf[nonceSize:nonceSize+n]
		if _, err := io.ReadFull(s.src, plain); err != nil {
			if err == io.EOF {
				err = io.ErrUnexpectedEOF
			}
			return 0, err
		}
		_, _ = rand.Read(nonce)
		s.aead.Seal(plain[:0], nonce, plain, s.pos.aad(s.segment, s.segment == s.last))
		s.out = s.buf[:nonceSize+n+tagSize]
		s.left -= n
		s.segment++
	}
	n := copy(p, s.out)
	s.out = s.out[n:]
	return n, nil
}

func more(r io.Reader) bool {
	var one [1]byte
	n, _ := io.ReadFull(r, one[:])
	return n > 0
}

// Reader reads a blob. It is an io.ReadSeeker, so http.ServeContent can
// answer range requests with it.
type Reader struct {
	ctx     context.Context
	objects storage.Store
	aead    cipher.AEAD
	blob    Info

	pos int64 // where the next Read starts

	// The segment held in plain, and the open object behind it.
	plain  []byte
	start  int64 // content position of plain
	object io.ReadCloser
	next   int64 // content position the object continues at
	buf    []byte
}

func (r *Reader) Read(p []byte) (int, error) {
	if len(p) == 0 {
		return 0, nil
	}
	if r.pos >= r.blob.Size {
		return 0, io.EOF
	}
	if r.pos < r.start || r.pos >= r.start+int64(len(r.plain)) {
		if err := r.load(r.pos - r.pos%SegmentSize); err != nil {
			return 0, err
		}
	}
	n := copy(p, r.plain[r.pos-r.start:])
	r.pos += int64(n)
	return n, nil
}

// load decrypts the segment that starts at content position at.
func (r *Reader) load(at int64) error {
	chunk := at / ChunkSize
	inChunk := at % ChunkSize
	segment := inChunk / SegmentSize
	held := ChunkBytes(r.blob.Size, int(chunk))
	if r.object == nil || r.next != at {
		r.closeObject()
		obj, err := r.objects.Get(r.ctx, ObjectName(r.blob.ID, int(chunk)), segment*(SegmentSize+overhead), -1)
		if errors.Is(err, storage.ErrNotFound) {
			return fmt.Errorf("%w: chunk %d of blob %s is missing", ErrDamaged, chunk, r.blob.ID)
		}
		if err != nil {
			return err
		}
		r.object = obj
	}
	if r.buf == nil {
		r.buf = make([]byte, SegmentSize+overhead)
	}
	n := min(SegmentSize, held-inChunk)
	sealed := r.buf[:n+overhead]
	if _, err := io.ReadFull(r.object, sealed); err != nil {
		r.closeObject()
		if errors.Is(err, io.EOF) || errors.Is(err, io.ErrUnexpectedEOF) {
			return fmt.Errorf("%w: chunk %d of blob %s is too short", ErrDamaged, chunk, r.blob.ID)
		}
		return err
	}
	last := inChunk+n == held
	pos := position{blob: r.blob.ID, chunk: uint32(chunk), final: int(chunk) == Chunks(r.blob.Size)-1}
	plain, err := r.aead.Open(sealed[nonceSize:nonceSize], sealed[:nonceSize], sealed[nonceSize:], pos.aad(segment, last))
	if err != nil {
		r.closeObject()
		r.plain = nil
		return fmt.Errorf("%w: chunk %d of blob %s", ErrDamaged, chunk, r.blob.ID)
	}
	r.plain, r.start, r.next = plain, at, at+n
	if last {
		r.closeObject() // the next segment is in another object
	}
	return nil
}

// Seek only remembers the position; content is fetched by Read.
func (r *Reader) Seek(offset int64, whence int) (int64, error) {
	switch whence {
	case io.SeekCurrent:
		offset += r.pos
	case io.SeekEnd:
		offset += r.blob.Size
	}
	if offset < 0 {
		return 0, errors.New("blob: position before the start")
	}
	r.pos = offset
	return offset, nil
}

// Size is the content's size in bytes.
func (r *Reader) Size() int64 { return r.blob.Size }

func (r *Reader) closeObject() {
	if r.object != nil {
		_ = r.object.Close()
		r.object = nil
	}
}

// Close releases what the reader holds.
func (r *Reader) Close() error {
	r.closeObject()
	r.plain, r.buf = nil, nil
	return nil
}
