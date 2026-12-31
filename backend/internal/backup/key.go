package backup

import (
	"crypto/aes"
	"crypto/cipher"
	"crypto/hkdf"
	"crypto/rand"
	"crypto/sha256"
	"encoding/binary"
	"encoding/hex"
	"errors"
	"fmt"
	"strings"

	"github.com/google/uuid"

	"avikeep/internal/codes"
)

// Key opens backups. It is a code people can write down:
//
//	BACK-7KQ2-MXR4-TD9H-FWNC-3VJP-A6E1-0ZG8
//
// 130 random bits and two characters that show a typing mistake. The server
// keeps it, sealed, to make backups by itself. On the day it is needed the
// server is gone, so somebody has to have it somewhere else.
type Key struct {
	code string
	mark [4]byte
}

const (
	keyPrefix = "BACK"
	keyGroups = 7
	keyLength = 4
)

// ErrKeyFormat: what was typed is no backup key.
var ErrKeyFormat = errors.New("this is not a backup key: look for a typing mistake")

// NewKey makes a key.
func NewKey() Key { return keyOf(codes.NewChecked(keyPrefix, keyGroups, keyLength)) }

// ParseKey reads a typed key. Case, dashes and spaces do not matter.
func ParseKey(typed string) (Key, error) {
	code, ok := codes.Check(typed, keyPrefix, keyGroups, keyLength)
	if !ok {
		return Key{}, ErrKeyFormat
	}
	return keyOf(code), nil
}

func keyOf(code string) Key {
	k := Key{code: code}
	copy(k.mark[:], k.derive("mark", len(k.mark)))
	return k
}

func (k Key) derive(purpose string, size int) []byte {
	out, err := hkdf.Key(sha256.New, []byte(codes.Normalize(k.code)), nil, label+"/"+purpose, size)
	if err != nil { // only for a length hkdf cannot give
		panic(err)
	}
	return out
}

// Code is the key itself, for the person who writes it down.
func (k Key) Code() string { return k.code }

// Mark says which key it is without telling anything about it. Every backup
// carries the mark of its key.
func (k Key) Mark() string { return markText(k.mark[:]) }

// String keeps the key out of logs.
func (k Key) String() string { return "backup key " + k.Mark() }

// GoString does too.
func (k Key) GoString() string { return k.String() }

func markText(b []byte) string { return strings.ToUpper(hex.EncodeToString(b)) }

// ── Sealing ─────────────────────────────────────────────────────────────────

const (
	label      = "avikeep/backup/v1"
	version    = 1
	headerSize = 1 + 4 + 12 // version, mark of the key, nonce
	tagSize    = 16
)

var (
	// ErrWrongKey: the backup was made with another key.
	ErrWrongKey = errors.New("this backup was made with another backup key")
	// ErrChanged: a part of the backup is damaged, was changed or belongs
	// somewhere else.
	ErrChanged = errors.New("the backup is damaged")
)

// box seals the parts of one backup. The parts of another backup, of another
// server, or at another position do not open in its place.
type box struct {
	key    Key
	server uuid.UUID
	name   string
	aead   cipher.AEAD
}

func (k Key) box(server uuid.UUID, name string) *box {
	block, err := aes.NewCipher(k.derive("seal/"+server.String()+"/"+name, 32))
	if err != nil {
		panic(err)
	}
	aead, err := cipher.NewGCM(block)
	if err != nil {
		panic(err)
	}
	return &box{key: k, server: server, name: name, aead: aead}
}

// bound is what a piece is tied to besides the key.
func (b *box) bound(part string, n int, last bool) []byte {
	out := []byte(label)
	for _, s := range []string{b.server.String(), b.name, part} {
		out = binary.BigEndian.AppendUint32(out, uint32(len(s)))
		out = append(out, s...)
	}
	out = binary.BigEndian.AppendUint32(out, uint32(n))
	if last {
		return append(out, 1)
	}
	return append(out, 0)
}

func (b *box) seal(part string, n int, last bool, plain []byte) []byte {
	out := make([]byte, headerSize, headerSize+len(plain)+tagSize)
	out[0] = version
	copy(out[1:], b.key.mark[:])
	nonce := out[5:headerSize]
	_, _ = rand.Read(nonce) // stops the program if there is no randomness
	return b.aead.Seal(out, nonce, plain, b.bound(part, n, last))
}

func (b *box) open(part string, n int, last bool, sealed []byte) ([]byte, error) {
	mark, err := markOf(sealed)
	if err != nil {
		return nil, err
	}
	if mark != b.key.Mark() {
		return nil, fmt.Errorf("%w (%s)", ErrWrongKey, mark)
	}
	plain, err := b.aead.Open(nil, sealed[5:headerSize], sealed[headerSize:], b.bound(part, n, last))
	if err != nil {
		return nil, fmt.Errorf("%w: %s %d of %s", ErrChanged, part, n, b.name)
	}
	return plain, nil
}

// markOf says which key a sealed piece needs.
func markOf(sealed []byte) (string, error) {
	switch {
	case len(sealed) < headerSize+tagSize:
		return "", fmt.Errorf("%w: a piece is too short", ErrChanged)
	case sealed[0] > version:
		return "", errors.New("this backup was made by a newer version of AVIkeep")
	case sealed[0] != version:
		return "", fmt.Errorf("%w: a piece does not begin as it should", ErrChanged)
	}
	return markText(sealed[1:5]), nil
}
