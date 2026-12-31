package storage

import (
	"context"
	"crypto/rand"
	"encoding/hex"
	"errors"
	"fmt"
	"io"
	"io/fs"
	"os"
	"path"
	"strings"
	"syscall"
	"time"
)

// Disk keeps objects as files in one folder. os.Root confines every access
// to it: not even a symbolic link placed inside leads out.
type Disk struct {
	root *os.Root
	path string
}

// tempDir holds files while they are written. Its name starts with a dot,
// so no object can have it (checkName).
const tempDir = ".tmp"

// OpenDisk opens the folder at path, making it if needed. Files left half
// written by a crash are removed.
func OpenDisk(dir string) (*Disk, error) {
	if strings.TrimSpace(dir) == "" {
		return nil, errors.New("storage: no folder given")
	}
	if err := os.MkdirAll(dir, 0o700); err != nil {
		return nil, err
	}
	root, err := os.OpenRoot(dir)
	if err != nil {
		return nil, err
	}
	if err := root.MkdirAll(tempDir, 0o700); err != nil {
		_ = root.Close()
		return nil, err
	}
	d := &Disk{root: root, path: dir}
	d.removeOldTemp(24 * time.Hour)
	return d, nil
}

func (d *Disk) Name() string { return "This server's disk" }

// Close lets go of the folder.
func (d *Disk) Close() error { return d.root.Close() }

// Path is the folder, for people who look after the server.
func (d *Disk) Path() string { return d.path }

// Put writes a temporary file, flushes it to the disk and renames it, so a
// crash or a full disk leaves the old object or none, never half of one.
func (d *Disk) Put(ctx context.Context, name string, r io.Reader, size int64) error {
	if err := checkName(name); err != nil {
		return err
	}
	var id [16]byte
	_, _ = rand.Read(id[:])
	tmp := path.Join(tempDir, hex.EncodeToString(id[:]))
	f, err := d.root.OpenFile(tmp, os.O_WRONLY|os.O_CREATE|os.O_EXCL, 0o600)
	if err != nil {
		return diskError(err)
	}
	done := false
	defer func() {
		if !done {
			_ = f.Close()
			_ = d.root.Remove(tmp)
		}
	}()
	if _, err := io.Copy(f, &exactly{r: contextReader{ctx, r}, left: size}); err != nil {
		return diskError(err)
	}
	if err := f.Sync(); err != nil {
		return diskError(err)
	}
	if err := f.Close(); err != nil {
		return diskError(err)
	}
	dir := path.Dir(name)
	// Another request may remove the folder at any point, when it deletes the
	// folder's last object. Then the folder is made again.
	for try := 0; ; try++ {
		err := d.root.MkdirAll(dir, 0o700)
		if err == nil {
			err = d.root.Rename(tmp, name)
		}
		if err == nil {
			break
		}
		if !(errors.Is(err, fs.ErrNotExist) || errors.Is(err, fs.ErrExist)) || try == 100 {
			return diskError(err)
		}
	}
	done = true
	// The new names have to reach the disk too.
	for p := dir; ; p = path.Dir(p) {
		if err := d.syncDir(p); err != nil && !errors.Is(err, fs.ErrNotExist) {
			return diskError(err)
		}
		if p == "." {
			return nil
		}
	}
}

func (d *Disk) syncDir(dir string) error {
	f, err := d.root.Open(dir)
	if err != nil {
		return err
	}
	defer f.Close()
	if err := f.Sync(); err != nil && !errors.Is(err, syscall.EINVAL) && !errors.Is(err, fs.ErrPermission) {
		return err // EINVAL and a refusal: this file system cannot flush folders
	}
	return nil
}

func (d *Disk) Get(ctx context.Context, name string, offset, length int64) (io.ReadCloser, error) {
	if err := checkName(name); err != nil {
		return nil, err
	}
	f, err := d.root.Open(name)
	if errors.Is(err, fs.ErrNotExist) {
		return nil, ErrNotFound
	}
	if err != nil {
		return nil, err
	}
	if offset > 0 {
		if _, err := f.Seek(offset, io.SeekStart); err != nil {
			_ = f.Close()
			return nil, err
		}
	}
	var r io.Reader = contextReader{ctx, f}
	if length >= 0 {
		r = io.LimitReader(r, length)
	}
	return readCloser{r, f}, nil
}

func (d *Disk) Size(_ context.Context, name string) (int64, error) {
	if err := checkName(name); err != nil {
		return 0, err
	}
	info, err := d.root.Stat(name)
	if errors.Is(err, fs.ErrNotExist) {
		return 0, ErrNotFound
	}
	if err != nil {
		return 0, err
	}
	if !info.Mode().IsRegular() {
		return 0, ErrNotFound
	}
	return info.Size(), nil
}

func (d *Disk) Delete(_ context.Context, name string) error {
	if err := checkName(name); err != nil {
		return err
	}
	if err := d.root.Remove(name); err != nil && !errors.Is(err, fs.ErrNotExist) {
		return err
	}
	// Folders that are empty now go too. Remove refuses one that is not.
	for dir := path.Dir(name); dir != "."; dir = path.Dir(dir) {
		if d.root.Remove(dir) != nil {
			break
		}
	}
	return nil
}

func (d *Disk) List(ctx context.Context, prefix string, each func(string, int64) error) error {
	if err := checkPrefix(prefix); err != nil {
		return err
	}
	start := strings.TrimSuffix(prefix, "/")
	if start == "" {
		start = "."
	}
	err := fs.WalkDir(d.root.FS(), start, func(name string, e fs.DirEntry, err error) error {
		if err != nil {
			if errors.Is(err, fs.ErrNotExist) { // removed while listing
				return nil
			}
			return err
		}
		if err := ctx.Err(); err != nil {
			return err
		}
		if name == tempDir {
			return fs.SkipDir
		}
		if e.IsDir() || checkName(name) != nil {
			return nil
		}
		info, err := e.Info()
		if errors.Is(err, fs.ErrNotExist) {
			return nil
		}
		if err != nil {
			return err
		}
		return each(name, info.Size())
	})
	if errors.Is(err, fs.ErrNotExist) {
		return nil
	}
	return err
}

func (d *Disk) Check(ctx context.Context) error {
	if err := roundTrip(ctx, d); err != nil {
		return fmt.Errorf("the folder %s: %w", d.path, err)
	}
	return nil
}

// Space is the room on the disk that holds the folder.
func (d *Disk) Space() (Space, error) { return diskSpace(d.path) }

func (d *Disk) removeOldTemp(age time.Duration) {
	entries, err := fs.ReadDir(d.root.FS(), tempDir)
	if err != nil {
		return
	}
	for _, e := range entries {
		if info, err := e.Info(); err == nil && time.Since(info.ModTime()) > age {
			_ = d.root.Remove(path.Join(tempDir, e.Name()))
		}
	}
}

func diskError(err error) error {
	if errors.Is(err, syscall.ENOSPC) || errors.Is(err, syscall.EDQUOT) {
		return fmt.Errorf("%w: %v", ErrFull, err)
	}
	return err
}

type contextReader struct {
	ctx context.Context
	r   io.Reader
}

func (c contextReader) Read(p []byte) (int, error) {
	if err := c.ctx.Err(); err != nil {
		return 0, err
	}
	return c.r.Read(p)
}

type readCloser struct {
	io.Reader
	io.Closer
}
