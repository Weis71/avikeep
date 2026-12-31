// Package auth checks what people sign in with.
//
// The server never sees a password. The browser stretches it with PBKDF2 (at
// least 600,000 rounds, a salt per account) and splits the result in two: the
// sign-in key, which it sends, and the key that opens the account's own keys,
// which it keeps. The server stores argon2id of the sign-in key, so a stolen
// database holds nothing that signs in, and testing a guess costs both.
package auth

import (
	"context"
	"crypto/rand"
	"crypto/subtle"
	"encoding/base64"
	"errors"
	"fmt"
	"runtime"
	"strings"

	"golang.org/x/crypto/argon2"
)

// The cost of one check. Raising a number applies to each account at its next
// sign-in (CheckKey's stale).
const (
	memoryKiB = 64 * 1024
	passes    = 3
	lanes     = 2
	saltBytes = 16
	hashBytes = 32
)

// ErrHash: a stored hash is not in the one format this package writes.
var ErrHash = errors.New("unknown password hash format")

// turns limits how many checks run at the same time. Each needs 64 MiB, so
// without a limit a burst of sign-ins could take the server's memory.
var turns = make(chan struct{}, min(8, max(2, runtime.NumCPU())))

func compute(ctx context.Context, key string, salt []byte, t, m uint32, p uint8, n uint32) ([]byte, error) {
	select {
	case turns <- struct{}{}:
	case <-ctx.Done():
		return nil, ctx.Err()
	}
	defer func() { <-turns }()
	return argon2.IDKey([]byte(key), salt, t, m, p, n), nil
}

// ValidKey reports whether s looks like a sign-in key: 32 bytes in lower-case
// hex. Nothing else is ever hashed or stored.
func ValidKey(s string) bool { return hexOf(s, 32) }

// ValidSalt does the same for the salt the browser stretched a password with.
func ValidSalt(s string) bool { return hexOf(s, 32) }

func hexOf(s string, bytes int) bool {
	return len(s) == 2*bytes && strings.Trim(s, "0123456789abcdef") == ""
}

// HashKey returns what is stored for a sign-in key, in the usual text form
// "$argon2id$v=19$m=65536,t=3,p=2$<salt>$<hash>".
func HashKey(ctx context.Context, key string) (string, error) {
	salt := make([]byte, saltBytes)
	_, _ = rand.Read(salt) // never fails (crypto/rand)
	sum, err := compute(ctx, key, salt, passes, memoryKiB, lanes, hashBytes)
	if err != nil {
		return "", err
	}
	b64 := base64.RawStdEncoding
	return fmt.Sprintf("$argon2id$v=%d$m=%d,t=%d,p=%d$%s$%s", argon2.Version, memoryKiB, passes, lanes, b64.EncodeToString(salt), b64.EncodeToString(sum)), nil
}

// CheckKey compares a sign-in key with a stored hash. stale says that the hash
// was made with weaker settings than today's and should be made again.
func CheckKey(ctx context.Context, key, stored string) (ok, stale bool, err error) {
	var version int
	var m, t uint32
	var p uint8
	parts := strings.Split(stored, "$")
	if len(parts) != 6 || parts[0] != "" || parts[1] != "argon2id" {
		return false, false, ErrHash
	}
	if _, err := fmt.Sscanf(parts[2], "v=%d", &version); err != nil || version != argon2.Version {
		return false, false, ErrHash
	}
	if _, err := fmt.Sscanf(parts[3], "m=%d,t=%d,p=%d", &m, &t, &p); err != nil || t < 1 || p < 1 {
		return false, false, ErrHash
	}
	salt, err := base64.RawStdEncoding.DecodeString(parts[4])
	if err != nil {
		return false, false, ErrHash
	}
	want, err := base64.RawStdEncoding.DecodeString(parts[5])
	if err != nil || len(want) < 16 {
		return false, false, ErrHash
	}
	got, err := compute(ctx, key, salt, t, m, p, uint32(len(want)))
	if err != nil {
		return false, false, err
	}
	if subtle.ConstantTimeCompare(got, want) != 1 {
		return false, false, nil
	}
	return true, m < memoryKiB || t < passes || p < lanes, nil
}

// SameWork costs what CheckKey costs and says nothing. Sign-in does it for an
// address without an account, so that the time of the answer does not tell
// which addresses have one.
func SameWork(ctx context.Context, key string) {
	_, _ = compute(ctx, key, make([]byte, saltBytes), passes, memoryKiB, lanes, hashBytes)
}
