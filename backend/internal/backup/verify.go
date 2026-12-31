package backup

import (
	"bufio"
	"context"
	"errors"
	"fmt"
	"io"
	"slices"
	"strconv"
	"strings"
	"sync"
	"time"

	"github.com/google/uuid"

	"avikeep/internal/blob"
	"avikeep/internal/keyring"
	"avikeep/internal/storage"
)

// Verified is what Verify found.
type Verified struct {
	Blobs int
	Bytes int64
	// Damaged is content that is missing, or not what was written.
	Damaged []uuid.UUID
}

// Verify reads a whole backup as a restore would: the database, the list of
// content and every file. It changes nothing, and it needs nothing but the
// place and the key, so any machine can do it.
func Verify(ctx context.Context, place storage.Store, b Backup, say func(format string, args ...any)) (*Verified, error) {
	if b.Manifest == nil {
		return nil, b.Problem
	}
	m := b.Manifest
	ring, err := keyring.Parse(m.ServerKeys)
	if err != nil {
		return nil, fmt.Errorf("the server keys in the backup: %w", err)
	}
	home := storage.Under(place, b.Server.String())
	mine := storage.Under(home, snapshotsDir+b.Name)

	say("Reading the database (%d MiB) …", m.Database.Bytes>>20+1)
	known, err := knownBlobs(ctx, newReader(ctx, mine, b.box, databasePart, m.Database))
	if err != nil {
		return nil, fmt.Errorf("the database in the backup: %w", err)
	}
	var all []blob.Info
	if err := eachEntry(newReader(ctx, mine, b.box, contentPart, m.Content), func(e entry) error {
		b, ok := known[e.id]
		if !ok || b.Size != e.size {
			return fmt.Errorf("%w: blob %s is not in the database", ErrChanged, e.id)
		}
		all = append(all, b)
		return nil
	}); err != nil {
		return nil, fmt.Errorf("the list of files in the backup: %w", err)
	}
	if int64(len(all)) != m.Blobs {
		return nil, fmt.Errorf("%w: %d files are listed, there should be %d", ErrChanged, len(all), m.Blobs)
	}

	say("Reading %d files (%d MiB) …", len(all), m.Bytes>>20+1)
	v := &Verified{}
	from := blob.NewStore(home, ring)
	var mu sync.Mutex
	last := time.Now()
	return v, parallel(ctx, all, func(ctx context.Context, b blob.Info) error {
		err := look(ctx, from, b)
		bad := errors.As(err, new(damage))
		if err != nil && !bad {
			return err
		}
		mu.Lock()
		defer mu.Unlock()
		v.Blobs++
		v.Bytes += b.Size
		if bad {
			v.Damaged = append(v.Damaged, b.ID)
		}
		if time.Since(last) > 10*time.Second {
			last = time.Now()
			say("  %d of %d", v.Blobs, len(all))
		}
		return nil
	})
}

// knownBlobs lets pg_restore unpack a dump, all of it, and takes from the
// script it writes what the database knows about every blob.
func knownBlobs(ctx context.Context, r *reader) (map[uuid.UUID]blob.Info, error) {
	cmd, said := prepare(ctx, "pg_restore", "--file=-")
	cmd.Stdin = r
	script, err := cmd.StdoutPipe()
	if err != nil {
		return nil, err
	}
	if err := cmd.Start(); err != nil {
		return nil, said.explain("pg_restore", err)
	}
	known, wrong := blobRows(script)
	if wrong != nil {
		_ = cmd.Process.Kill() // nobody reads the rest
	}
	err = cmd.Wait()
	switch {
	case r.err != nil && !errors.Is(r.err, io.EOF):
		return nil, r.err // the cause; the others are consequences
	case wrong != nil:
		return nil, wrong
	case err != nil:
		return nil, said.explain("pg_restore", err)
	}
	return known, r.drain()
}

// blobRows reads the rows of the table blobs from a script of pg_restore. Every
// table is one block there: a line "COPY public.blobs (id, …) FROM stdin;", a
// line for each row with tabs between the columns, and the line "\.".
func blobRows(script io.Reader) (map[uuid.UUID]blob.Info, error) {
	out := map[uuid.UUID]blob.Info{}
	in := bufio.NewReaderSize(script, 64<<10)
	var id, key, size int // which columns they are
	block, ours, found, more := false, false, false, true
	for more {
		raw, err := in.ReadSlice('\n')
		line := strings.TrimSuffix(string(raw[:min(len(raw), 4096)]), "\n") // the rows of this table are short
		for errors.Is(err, bufio.ErrBufferFull) {
			_, err = in.ReadSlice('\n')
		}
		if more = !errors.Is(err, io.EOF); more && err != nil {
			return nil, err
		}
		switch {
		case block && line == `\.`:
			block = false
		case block && ours:
			row := strings.Split(line, "\t")
			if len(row) <= max(id, key, size) {
				return nil, fmt.Errorf("%w: a row of the table blobs is too short", ErrChanged)
			}
			b := blob.Info{KeySealed: row[key]}
			var err1, err2 error
			b.ID, err1 = uuid.Parse(row[id])
			b.Size, err2 = strconv.ParseInt(row[size], 10, 64)
			if err := errors.Join(err1, err2); err != nil {
				return nil, fmt.Errorf("%w: a row of the table blobs: %w", ErrChanged, err)
			}
			out[b.ID] = b
		case !block:
			table, ok := strings.CutPrefix(line, "COPY ")
			if !ok || !strings.HasSuffix(line, " FROM stdin;") {
				continue
			}
			block = true
			table, columns, _ := strings.Cut(table, " (")
			if ours = table == "public.blobs"; ours {
				found = true
				names := strings.Split(strings.TrimSuffix(columns, ") FROM stdin;"), ", ")
				id, key, size = slices.Index(names, "id"), slices.Index(names, "key_sealed"), slices.Index(names, "size_bytes")
				if min(id, key, size) < 0 {
					return nil, fmt.Errorf("%w: the table blobs has other columns", ErrChanged)
				}
			}
		}
	}
	if !found {
		return nil, fmt.Errorf("%w: the table blobs is missing", ErrChanged)
	}
	return out, nil
}
