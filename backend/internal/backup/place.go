// Package backup makes backups of the whole server, looks after them and
// restores them.
//
// # The place
//
// Backups are kept at a place of their own (BACKUP_PATH, or a bucket): a
// folder of another disk, or another machine. Several servers may share it.
//
//	README.txt                                  for whoever finds the folder
//	servers/<server id>.json                    which servers have backups here
//	<server id>/blobs/<aa>/<blob id>/<n>        content, exactly as the server stores it
//	<server id>/snapshots/<name>/database/<n>   what pg_dump writes, sealed
//	<server id>/snapshots/<name>/content/<n>    which blobs belong to it, sealed
//	<server id>/snapshots/<name>/manifest       what it is, and the server's keys, sealed; written last
//	<server id>/unused                          blobs that the next run may remove, sealed
//
// Content never changes under its name (internal/blob), so each run copies only
// what is new, and every backup is a complete one. The server's keys open the
// content, and the backup key opens the server's keys: the backup key and the
// place are all it takes to restore a server, and each alone is worth nothing.
//
// What is encrypted in browsers (Vault, confidential spaces, private documents)
// is in a backup as it is on the server: nobody can read it there either.
//
// # Consistency
//
// The dump and the list of content are taken from one state of the database.
// The removal of deleted content waits until the backup is made. Nothing counts
// as a backup before its manifest is there, and that is written after everything
// was read back.
package backup

import (
	"bytes"
	"context"
	"encoding/binary"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"regexp"
	"slices"
	"strings"
	"time"

	"github.com/google/uuid"

	"avikeep/internal/blob"
	"avikeep/internal/codes"
	"avikeep/internal/storage"
)

const (
	readmeName   = "README.txt"
	serversDir   = "servers/"
	snapshotsDir = "snapshots/"
	manifestName = "manifest"
	unusedName   = "unused"

	databasePart = "database"
	contentPart  = "content"

	format = 1
)

const readme = `This folder holds backups of one or more AVIkeep servers.

Do not change, rename or delete anything in it by hand: the backups share their files.
Everything in it is encrypted. To use a backup you need the backup key (it begins with BACK-),
which an owner wrote down when the server was set up.

To restore a server: install AVIkeep, let its backup place be this folder, and run the restore
command before you create the first account. SELF-HOSTING.md describes every step.
`

// Manifest describes a backup.
type Manifest struct {
	Format    int       `json:"format"`
	Server    uuid.UUID `json:"server"`
	Name      string    `json:"name"`
	MadeAt    time.Time `json:"made_at"`
	Version   string    `json:"version"`   // of AVIkeep
	Migration string    `json:"migration"` // the newest one in the database
	Postgres  string    `json:"postgres"`

	Company string `json:"company"`
	People  int    `json:"people"`
	Files   int    `json:"files"`

	Database Part  `json:"database"`
	Content  Part  `json:"content"`
	Blobs    int64 `json:"blobs"`
	Bytes    int64 `json:"bytes"`   // that the blobs take
	Damaged  int64 `json:"damaged"` // blobs the server could not read itself

	// ServerKeys is SERVER_KEYS.
	ServerKeys string `json:"server_keys"`
}

// ── Names ───────────────────────────────────────────────────────────────────

const nameTime = "20060102T150405Z"

var namePattern = regexp.MustCompile(`^\d{8}T\d{6}Z-[0-9A-Z]{4}$`)

// newName is the moment, and something that keeps two runs of one second apart.
func newName(now time.Time) string { return now.UTC().Format(nameTime) + "-" + codes.New(1, 4) }

func timeOf(name string) (time.Time, bool) {
	if !namePattern.MatchString(name) {
		return time.Time{}, false
	}
	t, err := time.Parse(nameTime, name[:len(nameTime)])
	return t, err == nil
}

// snapshots lists the backups in a server's folder, the newest first: those with
// a manifest, and what is left of runs that did not get that far.
func snapshots(ctx context.Context, home storage.Store) (complete, unfinished []string, err error) {
	found := map[string]bool{}
	err = home.List(ctx, snapshotsDir, func(object string, _ int64) error {
		name, rest, _ := strings.Cut(strings.TrimPrefix(object, snapshotsDir), "/")
		if _, ok := timeOf(name); ok {
			found[name] = found[name] || rest == manifestName
		}
		return nil
	})
	for name, whole := range found {
		if whole {
			complete = append(complete, name)
		} else {
			unfinished = append(unfinished, name)
		}
	}
	for _, list := range [][]string{complete, unfinished} {
		slices.SortFunc(list, func(a, b string) int { return strings.Compare(b, a) }) // the names begin with the time
	}
	return complete, unfinished, err
}

// removeSnapshot deletes a backup, its manifest first: what is left when this is
// interrupted is no backup any more.
func removeSnapshot(ctx context.Context, home storage.Store, name string) error {
	dir := snapshotsDir + name + "/"
	if err := home.Delete(ctx, dir+manifestName); err != nil {
		return err
	}
	var objects []string
	if err := home.List(ctx, dir, func(object string, _ int64) error {
		objects = append(objects, object)
		return nil
	}); err != nil {
		return err
	}
	for _, o := range objects {
		if err := home.Delete(ctx, o); err != nil {
			return err
		}
	}
	return nil
}

// readManifest opens the manifest of a backup with one of the keys.
func readManifest(ctx context.Context, home storage.Store, server uuid.UUID, name string, keys []Key) (*Manifest, *box, error) {
	sealed, err := fetch(ctx, home, snapshotsDir+name+"/"+manifestName)
	if err != nil {
		return nil, nil, err
	}
	mark, err := markOf(sealed)
	if err != nil {
		return nil, nil, err
	}
	i := slices.IndexFunc(keys, func(k Key) bool { return k.Mark() == mark })
	if i < 0 {
		return nil, nil, fmt.Errorf("%w (%s)", ErrWrongKey, mark)
	}
	b := keys[i].box(server, name)
	plain, err := b.open(manifestName, 0, true, sealed)
	if err != nil {
		return nil, nil, err
	}
	m := &Manifest{}
	if err := json.Unmarshal(plain, m); err != nil {
		return nil, nil, fmt.Errorf("%w: the manifest of %s cannot be read", ErrChanged, name)
	}
	if m.Format != format {
		return nil, nil, errors.New("this backup was made by a newer version of AVIkeep")
	}
	return m, b, nil
}

// ── Content ─────────────────────────────────────────────────────────────────

// held is what a store has of one blob.
type held struct {
	pieces int32
	last   int32 // the highest number of a piece
	bytes  int64
}

// whole reports whether every piece of a blob is there, with its size.
func (h held) whole(size int64) bool {
	return int(h.pieces) == blob.Chunks(size) && int(h.last) == blob.Chunks(size)-1 && h.bytes == blob.StoredBytes(size)
}

// inventory lists what a store has of every blob.
func inventory(ctx context.Context, s storage.Store) (map[uuid.UUID]held, error) {
	out := map[uuid.UUID]held{}
	err := s.List(ctx, blob.Prefix, func(name string, size int64) error {
		id, n, ok := blob.ParseObjectName(name)
		if !ok {
			return nil
		}
		h := out[id]
		h.pieces++
		h.last = max(h.last, int32(n))
		h.bytes += size
		out[id] = h
		return nil
	})
	return out, err
}

// entry is a line of a backup's list of content.
type entry struct {
	id   uuid.UUID
	size int64
}

const entrySize = 16 + 8

func writeEntries(w io.Writer, entries []entry) error {
	buf := make([]byte, 0, 1024*entrySize)
	for i, e := range entries {
		buf = append(buf, e.id[:]...)
		buf = binary.BigEndian.AppendUint64(buf, uint64(e.size))
		if len(buf) == cap(buf) || i == len(entries)-1 {
			if _, err := w.Write(buf); err != nil {
				return err
			}
			buf = buf[:0]
		}
	}
	return nil
}

func eachEntry(r io.Reader, each func(entry) error) error {
	var line [entrySize]byte
	for {
		switch _, err := io.ReadFull(r, line[:]); {
		case errors.Is(err, io.EOF):
			return nil
		case err != nil:
			return err
		}
		if err := each(entry{id: uuid.UUID(line[:16]), size: int64(binary.BigEndian.Uint64(line[16:]))}); err != nil {
			return err
		}
	}
}

// damage is content its store could not give, complete and unchanged. It is a
// different matter than a place that does not answer.
type damage struct{ error }

func (d damage) Unwrap() error { return d.error }

// unread is a failure to read, as opposed to one to write.
type unread struct{ error }

func (u unread) Unwrap() error { return u.error }

// transfer copies a blob from one store to another. Every piece is looked at on
// the way, so damage does not spread.
func transfer(ctx context.Context, from, to *blob.Store, b blob.Info) error {
	for n := range blob.Chunks(b.Size) {
		sealed, err := piece(ctx, from, b, n)
		if err != nil {
			return err
		}
		if err := to.Objects().Put(ctx, blob.ObjectName(b.ID, n), bytes.NewReader(sealed), int64(len(sealed))); err != nil {
			return err
		}
	}
	return nil
}

// look reads a blob and says whether all of it is there and unchanged.
func look(ctx context.Context, s *blob.Store, b blob.Info) error {
	for n := range blob.Chunks(b.Size) {
		if _, err := piece(ctx, s, b, n); err != nil {
			return err
		}
	}
	return nil
}

// piece reads chunk n of a blob as it is stored, and checks it.
func piece(ctx context.Context, s *blob.Store, b blob.Info, n int) ([]byte, error) {
	r, err := s.Objects().Get(ctx, blob.ObjectName(b.ID, n), 0, -1)
	if errors.Is(err, storage.ErrNotFound) {
		return nil, damage{fmt.Errorf("%w: chunk %d of blob %s is missing", blob.ErrDamaged, n, b.ID)}
	}
	if err != nil {
		return nil, unread{err}
	}
	defer r.Close()
	buf := make([]byte, blob.StoredBytes(blob.ChunkBytes(b.Size, n))+1) // one more shows that there is too much
	got, err := io.ReadFull(r, buf)
	if err != nil && !errors.Is(err, io.EOF) && !errors.Is(err, io.ErrUnexpectedEOF) {
		return nil, unread{err}
	}
	if err := s.CheckChunk(b, n, buf[:got]); err != nil {
		return nil, damage{err}
	}
	return buf[:got], nil
}

// removeBlob deletes what a store has of a blob.
func removeBlob(ctx context.Context, s storage.Store, id uuid.UUID, h held) error {
	for n := range h.last + 1 {
		if err := s.Delete(ctx, blob.ObjectName(id, int(n))); err != nil {
			return err
		}
	}
	return nil
}
