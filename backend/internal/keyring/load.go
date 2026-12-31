package keyring

import (
	"errors"
	"fmt"
	"io/fs"
	"os"
	"path/filepath"
	"strings"
)

// Source says where the keys came from.
type Source struct {
	// Where is a short description for the log, never the keys.
	Where string
	// Generated: the file was made just now (development only).
	Generated bool
}

// Load reads the keys from the setting itself, or from the file at path.
// With generate set (development), a missing file is made with a new key; a
// file that exists but cannot be read is always an error, because a new key
// over an old one would lose everything the old one sealed.
func Load(setting, path string, generate bool) (*Ring, Source, error) {
	if strings.TrimSpace(setting) != "" {
		r, err := Parse(setting)
		return r, Source{Where: "SERVER_KEYS"}, err
	}
	src := Source{Where: path}
	raw, err := os.ReadFile(path)
	switch {
	case err == nil:
		r, err := Parse(string(raw))
		if err != nil {
			return nil, src, fmt.Errorf("%s: %v", path, err)
		}
		return r, src, nil
	case !errors.Is(err, fs.ErrNotExist):
		return nil, src, err
	case !generate:
		return nil, src, fmt.Errorf("SERVER_KEYS is not set and %s does not exist", path)
	}

	value := Generate(NewID())
	if err := os.MkdirAll(filepath.Dir(path), 0o700); err != nil {
		return nil, src, err
	}
	// O_EXCL: when two servers start at once, one makes the file and the
	// other reads it.
	f, err := os.OpenFile(path, os.O_WRONLY|os.O_CREATE|os.O_EXCL, 0o600)
	if errors.Is(err, fs.ErrExist) {
		return Load(setting, path, false)
	}
	if err != nil {
		return nil, src, err
	}
	if _, err := f.WriteString(value + "\n"); err != nil {
		_ = f.Close()
		return nil, src, err
	}
	if err := f.Sync(); err != nil {
		_ = f.Close()
		return nil, src, err
	}
	if err := f.Close(); err != nil {
		return nil, src, err
	}
	src.Generated = true
	r, err := Parse(value)
	return r, src, err
}
