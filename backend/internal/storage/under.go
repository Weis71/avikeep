package storage

import (
	"context"
	"io"
	"strings"
)

// Under is the part of a store whose names begin with prefix, as a store of
// its own.
func Under(s Store, prefix string) Store {
	u := under{s, strings.Trim(prefix, "/") + "/"}
	if disk, ok := s.(Spacer); ok {
		return underDisk{u, disk}
	}
	return u
}

type under struct {
	store  Store
	prefix string
}

// underDisk is under on a store that knows its room.
type underDisk struct {
	under
	Spacer
}

func (u under) Name() string { return u.store.Name() }

func (u under) Put(ctx context.Context, name string, r io.Reader, size int64) error {
	if err := checkName(name); err != nil {
		return err
	}
	return u.store.Put(ctx, u.prefix+name, r, size)
}

func (u under) Get(ctx context.Context, name string, offset, length int64) (io.ReadCloser, error) {
	if err := checkName(name); err != nil {
		return nil, err
	}
	return u.store.Get(ctx, u.prefix+name, offset, length)
}

func (u under) Size(ctx context.Context, name string) (int64, error) {
	if err := checkName(name); err != nil {
		return 0, err
	}
	return u.store.Size(ctx, u.prefix+name)
}

func (u under) Delete(ctx context.Context, name string) error {
	if err := checkName(name); err != nil {
		return err
	}
	return u.store.Delete(ctx, u.prefix+name)
}

func (u under) List(ctx context.Context, prefix string, each func(string, int64) error) error {
	if err := checkPrefix(prefix); err != nil {
		return err
	}
	return u.store.List(ctx, u.prefix+prefix, func(name string, size int64) error {
		return each(strings.TrimPrefix(name, u.prefix), size)
	})
}

func (u under) Check(ctx context.Context) error { return roundTrip(ctx, u) }
