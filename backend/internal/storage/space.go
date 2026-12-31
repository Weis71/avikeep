package storage

import (
	"context"
	"encoding/json"
	"io"
)

// Space is the room on a disk.
type Space struct {
	Total uint64 `json:"total_bytes"`
	// Free is what this program may still use.
	Free uint64 `json:"free_bytes"`
}

// MarshalJSON adds whether it is getting scarce, so that nobody else needs the
// rule for that.
func (s Space) MarshalJSON() ([]byte, error) {
	type plain Space
	return json.Marshal(struct {
		plain
		Shortage string `json:"shortage"`
	}{plain(s), s.Shortage()})
}

// Spacer is a store that knows how much room it has. Object stores do not.
type Spacer interface {
	Space() (Space, error)
}

// Reserve is the part of a disk that is left alone: a full disk stops the
// database, which is usually on the same one, and then the whole server. It
// is a twentieth, but at least 512 MiB and at most 5 GiB.
func (s Space) Reserve() uint64 { return min(max(s.Total/20, 512<<20), 5<<30) }

// Fits reports whether size more bytes leave the reserve alone.
func (s Space) Fits(size int64) bool { return s.Free >= s.Reserve()+uint64(max(size, 0)) }

// Shortage says how urgent it is to make room, in the words of an alert:
// "critical" when the reserve is reached and nothing can be stored any more,
// "high" and "medium" before that, and "" while there is enough.
func (s Space) Shortage() string {
	switch r := s.Reserve(); {
	case s.Free < r:
		return "critical"
	case s.Free < 2*r:
		return "high"
	case s.Free < 3*r:
		return "medium"
	}
	return ""
}

// HasRoom reports whether a store can take size more bytes. A store that does
// not know its room, or cannot tell it now, is given the benefit of the doubt:
// if it is full, writing to it fails.
func HasRoom(s Store, size int64) bool {
	disk, ok := s.(Spacer)
	if !ok {
		return true
	}
	room, err := disk.Space()
	return err != nil || room.Fits(size)
}

// KeepReserve is a store that refuses with ErrFull what would use up the
// reserve of its disk.
func KeepReserve(s Store) Store {
	if disk, ok := s.(Spacer); ok {
		return careful{s, disk}
	}
	return s
}

type careful struct {
	Store
	Spacer
}

func (c careful) Put(ctx context.Context, name string, r io.Reader, size int64) error {
	if !HasRoom(c.Store, size) {
		return ErrFull
	}
	return c.Store.Put(ctx, name, r, size)
}

// RoomAt says how much room there is on the disk that holds path.
func RoomAt(path string) (Space, error) { return diskSpace(path) }

// SameDisk reports whether two stores are folders on one disk, so that both
// are lost together.
func SameDisk(a, b Store) bool {
	x, ok1 := a.(*Disk)
	y, ok2 := b.(*Disk)
	return ok1 && ok2 && sameDevice(x.path, y.path)
}
