// Package storage keeps named objects: in a folder of this machine (the
// default) or in an S3-compatible object store. It knows nothing about what
// the objects contain; internal/blob seals files before they get here.
package storage

import (
	"context"
	"errors"
	"fmt"
	"io"
	"regexp"
	"strings"
)

var (
	// ErrNotFound: there is no object with this name.
	ErrNotFound = errors.New("storage: object not found")
	// ErrFull: the disk has no room left.
	ErrFull = errors.New("storage: no space left")
)

// Store is where objects are kept.
type Store interface {
	// Name describes the store for people, e.g. "This server's disk".
	Name() string
	// Put stores exactly size bytes from r under name: completely, or not at
	// all. An object with that name is replaced.
	Put(ctx context.Context, name string, r io.Reader, size int64) error
	// Get reads length bytes from offset; a negative length reads to the end.
	Get(ctx context.Context, name string, offset, length int64) (io.ReadCloser, error)
	// Size is the object's size in bytes.
	Size(ctx context.Context, name string) (int64, error)
	// Delete removes an object. An object that is already gone is no error.
	Delete(ctx context.Context, name string) error
	// List calls each for every object whose name begins with prefix. The
	// prefix is empty or ends with a slash.
	List(ctx context.Context, prefix string, each func(name string, size int64) error) error
	// Check proves that objects can be written, read and removed.
	Check(ctx context.Context) error
}

// Config selects and describes a store.
type Config struct {
	// Provider is "disk" ("local" is accepted too) or "s3".
	Provider string
	// Path is the folder of a disk store.
	Path string

	Endpoint       string
	Region         string
	AccessKeyID    string
	SecretKey      string
	Bucket         string
	Prefix         string
	ForcePathStyle bool
}

// Open opens the store the configuration describes.
func Open(cfg Config) (Store, error) {
	switch strings.ToLower(strings.TrimSpace(cfg.Provider)) {
	case "", "disk", "local":
		return OpenDisk(cfg.Path)
	case "s3":
		return OpenS3(cfg)
	}
	return nil, fmt.Errorf("unknown storage %q (disk or s3)", cfg.Provider)
}

// A name is made of segments that start with a letter or a digit, so it can
// neither leave the store's folder nor name a hidden file.
var (
	namePattern   = regexp.MustCompile(`^[A-Za-z0-9][A-Za-z0-9_.-]*(/[A-Za-z0-9][A-Za-z0-9_.-]*)*$`)
	prefixPattern = regexp.MustCompile(`^([A-Za-z0-9][A-Za-z0-9_.-]*/)*$`)
)

func checkName(name string) error {
	if len(name) > 512 || !namePattern.MatchString(name) {
		return fmt.Errorf("storage: %q is not an object name", name)
	}
	return nil
}

func checkPrefix(prefix string) error {
	if len(prefix) > 512 || !prefixPattern.MatchString(prefix) {
		return fmt.Errorf("storage: %q is not a prefix", prefix)
	}
	return nil
}

// roundTrip is Check for every store.
func roundTrip(ctx context.Context, s Store) error {
	const name, text = "check/probe", "avikeep"
	if err := s.Put(ctx, name, strings.NewReader(text), int64(len(text))); err != nil {
		return fmt.Errorf("write: %w", err)
	}
	r, err := s.Get(ctx, name, 0, -1)
	if err != nil {
		return fmt.Errorf("read: %w", err)
	}
	got, err := io.ReadAll(io.LimitReader(r, 64))
	_ = r.Close()
	if err != nil {
		return fmt.Errorf("read: %w", err)
	}
	if string(got) != text {
		return errors.New("read: got something else than what was written")
	}
	if err := s.Delete(ctx, name); err != nil {
		return fmt.Errorf("delete: %w", err)
	}
	return nil
}

// exactly reads size bytes and fails if r has fewer or more.
type exactly struct {
	r    io.Reader
	left int64
}

func (e *exactly) Read(p []byte) (int, error) {
	if e.left <= 0 {
		var one [1]byte
		n, err := io.ReadFull(e.r, one[:])
		if n > 0 {
			return 0, errors.New("storage: more data than announced")
		}
		return 0, err // io.EOF, or what the reader itself found wrong
	}
	if int64(len(p)) > e.left {
		p = p[:e.left]
	}
	n, err := e.r.Read(p)
	e.left -= int64(n)
	if err == io.EOF && e.left > 0 {
		return n, io.ErrUnexpectedEOF
	}
	if err == io.EOF {
		err = nil // the next call reports the end
	}
	return n, err
}
