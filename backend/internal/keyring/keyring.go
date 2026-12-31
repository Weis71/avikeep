// Package keyring holds the server's own keys.
//
// SERVER_KEYS lists one or more root keys, "id:base64", the newest first.
// A root key is never used directly: every purpose below gets a key of its
// own, derived with HKDF-SHA256, so what is sealed or signed for one purpose
// means nothing for another.
//
// What these keys protect: the content of Standard Storage, two-factor
// secrets, public-link tokens, the Vault's PIN checks and the signatures of
// the audit log. A copy of the database or of the storage folder is useless
// without them. What they never open: anything encrypted in the browser
// (Vault, confidential spaces, private documents), because those keys never
// reach the server.
//
// Changing keys: put a new key in front, restart, run "avikeep rotate-keys",
// then remove the old one (SELF-HOSTING.md).
package keyring

import (
	"crypto/aes"
	"crypto/cipher"
	"crypto/ed25519"
	"crypto/hkdf"
	"crypto/hmac"
	"crypto/rand"
	"crypto/sha256"
	"encoding/base64"
	"encoding/binary"
	"encoding/hex"
	"errors"
	"fmt"
	"regexp"
	"slices"
	"strings"
	"time"
)

// Purpose names what a derived key is for.
type Purpose string

const (
	// BlobKeys seals the random key of every stored file.
	BlobKeys Purpose = "blob-keys"
	// Secrets seals small secrets in the database: two-factor secrets,
	// backup codes, public-link tokens.
	Secrets Purpose = "secrets"
	// VaultPIN seals what the Vault's PIN check needs (internal/vaultlock).
	VaultPIN Purpose = "vault-pin"
	// Audit signs the audit log (internal/audit).
	Audit Purpose = "audit"
	// Tokens authenticates short-lived tokens the server hands out and gets
	// back: a passkey ceremony, an opened public link, a document download.
	Tokens Purpose = "tokens"
	// Endorse vouches for the public audit keys of retired root keys.
	Endorse Purpose = "endorse"
	// check makes the value that recognizes a key (CheckValue).
	check Purpose = "check"
)

const (
	keyBytes   = 32
	sealPrefix = "s1."
)

var (
	idPattern = regexp.MustCompile(`^[A-Za-z0-9][A-Za-z0-9_-]{0,31}$`)

	// ErrUnknownKey: the value was sealed with a key this server was not given.
	ErrUnknownKey = errors.New("keyring: sealed with a key that is not in SERVER_KEYS")
	// ErrSameName: two different keys have the same name.
	ErrSameName = errors.New("keyring: another key has the same name")
	// ErrSealed: the value is damaged, or belongs somewhere else.
	ErrSealed = errors.New("keyring: the sealed value cannot be opened")
)

type rootKey struct {
	id     string
	secret []byte
}

// Ring is the server's set of root keys.
type Ring struct {
	keys []rootKey
}

// Parse reads SERVER_KEYS.
func Parse(raw string) (*Ring, error) {
	raw = strings.TrimSpace(raw)
	if raw == "" {
		return nil, errors.New("no key given")
	}
	r := &Ring{}
	for i, part := range strings.Split(raw, ",") {
		id, enc, ok := strings.Cut(strings.TrimSpace(part), ":")
		if !ok {
			return nil, fmt.Errorf("entry %d: expected id:base64-key", i+1)
		}
		if !idPattern.MatchString(id) {
			return nil, fmt.Errorf("entry %d: the id must be 1 to 32 letters, digits, '-' or '_'", i+1)
		}
		secret, err := decode(enc)
		if err != nil {
			return nil, fmt.Errorf("entry %d (%s): %v", i+1, id, err)
		}
		for _, k := range r.keys {
			if k.id == id {
				return nil, fmt.Errorf("entry %d: the id %q appears twice", i+1, id)
			}
			if hmac.Equal(k.secret, secret) {
				return nil, fmt.Errorf("entry %d (%s): the same key as %q", i+1, id, k.id)
			}
		}
		r.keys = append(r.keys, rootKey{id: id, secret: secret})
	}
	return r, nil
}

func decode(s string) ([]byte, error) {
	for _, enc := range []*base64.Encoding{base64.StdEncoding, base64.RawStdEncoding, base64.URLEncoding, base64.RawURLEncoding} {
		if b, err := enc.DecodeString(strings.TrimSpace(s)); err == nil {
			if len(b) != keyBytes {
				return nil, fmt.Errorf("the key is %d bytes, it must be exactly %d", len(b), keyBytes)
			}
			distinct := map[byte]bool{}
			for _, c := range b {
				distinct[c] = true
			}
			if len(distinct) < 8 {
				return nil, errors.New("the key is not random (make one with: openssl rand -base64 32)")
			}
			return b, nil
		}
	}
	return nil, errors.New("the key is not valid base64")
}

// NewID returns a name for a new key: the day, and something that keeps the
// names of two servers apart, for the day one is restored onto the other.
func NewID() string {
	b := make([]byte, 2)
	mustRandom(b)
	return "k" + time.Now().UTC().Format("20060102") + "-" + hex.EncodeToString(b)
}

// Generate returns a new root key in SERVER_KEYS form.
func Generate(id string) string {
	b := make([]byte, keyBytes)
	mustRandom(b)
	return id + ":" + base64.StdEncoding.EncodeToString(b)
}

// Export returns the keys in SERVER_KEYS form. Whoever has them can read
// everything the server can, so they leave the program in one way only: sealed,
// inside a backup.
func (r *Ring) Export() string {
	out := make([]string, len(r.keys))
	for i, k := range r.keys {
		out[i] = k.id + ":" + base64.StdEncoding.EncodeToString(k.secret)
	}
	return strings.Join(out, ",")
}

// Join returns a ring with the keys of both, the active one of r in use.
func (r *Ring) Join(other *Ring) (*Ring, error) {
	out := &Ring{keys: slices.Clone(r.keys)}
	for _, k := range other.keys {
		have, ok := r.secret(k.id)
		if !ok {
			out.keys = append(out.keys, k)
		} else if !hmac.Equal(have, k.secret) {
			return nil, fmt.Errorf("%w: %q", ErrSameName, k.id)
		}
	}
	return out, nil
}

// ActiveID names the key everything new is sealed and signed with.
func (r *Ring) ActiveID() string { return r.keys[0].id }

// IDs lists every key, the active one first.
func (r *Ring) IDs() []string {
	out := make([]string, len(r.keys))
	for i, k := range r.keys {
		out[i] = k.id
	}
	return out
}

func (r *Ring) secret(id string) ([]byte, bool) {
	for _, k := range r.keys {
		if k.id == id {
			return k.secret, true
		}
	}
	return nil, false
}

func derive(secret []byte, p Purpose) []byte {
	k, err := hkdf.Key(sha256.New, secret, nil, "avikeep/server-key/v1/"+string(p), keyBytes)
	if err != nil { // only for a length hkdf cannot give
		panic(err)
	}
	return k
}

// context joins the parts a sealed value or a MAC is bound to. Each part is
// preceded by its length, so ("ab","c") and ("a","bc") differ.
func context(label string, parts []string) []byte {
	out := []byte(label)
	for _, p := range parts {
		out = binary.BigEndian.AppendUint32(out, uint32(len(p)))
		out = append(out, p...)
	}
	return out
}

// Seal encrypts plaintext with AES-256-GCM under the active key. The value
// opens only for the same purpose and the same binding (what it belongs to:
// an account, a file).
func (r *Ring) Seal(p Purpose, plaintext []byte, binding ...string) string {
	k := r.keys[0]
	aead := newGCM(derive(k.secret, p))
	nonce := make([]byte, aead.NonceSize(), aead.NonceSize()+len(plaintext)+aead.Overhead())
	mustRandom(nonce)
	out := aead.Seal(nonce, nonce, plaintext, context("avikeep/seal/v1/"+k.id, binding))
	return sealPrefix + k.id + "." + base64.RawStdEncoding.EncodeToString(out)
}

// Open is the inverse of Seal, with whichever key sealed the value.
func (r *Ring) Open(p Purpose, sealed string, binding ...string) ([]byte, error) {
	id, body, ok := split(sealed)
	if !ok {
		return nil, ErrSealed
	}
	secret, ok := r.secret(id)
	if !ok {
		return nil, fmt.Errorf("%w (%s)", ErrUnknownKey, id)
	}
	// Strict: exactly one text stands for a sealed value.
	raw, err := base64.RawStdEncoding.Strict().DecodeString(body)
	if err != nil {
		return nil, ErrSealed
	}
	aead := newGCM(derive(secret, p))
	if len(raw) < aead.NonceSize()+aead.Overhead() {
		return nil, ErrSealed
	}
	plain, err := aead.Open(nil, raw[:aead.NonceSize()], raw[aead.NonceSize():], context("avikeep/seal/v1/"+id, binding))
	if err != nil {
		return nil, ErrSealed
	}
	return plain, nil
}

// Reseal opens a value and seals it with the active key.
func (r *Ring) Reseal(p Purpose, sealed string, binding ...string) (string, error) {
	plain, err := r.Open(p, sealed, binding...)
	if err != nil {
		return "", err
	}
	return r.Seal(p, plain, binding...), nil
}

// SealedPrefix is how every value sealed with the key id begins.
func SealedPrefix(id string) string { return sealPrefix + id + "." }

func split(sealed string) (id, body string, ok bool) {
	rest, ok := strings.CutPrefix(sealed, sealPrefix)
	if !ok {
		return "", "", false
	}
	return strings.Cut(rest, ".")
}

// MAC authenticates message with the active key.
func (r *Ring) MAC(p Purpose, message ...string) []byte {
	return mac(r.keys[0], p, message)
}

// CheckMAC accepts a MAC made with any key of the ring.
func (r *Ring) CheckMAC(p Purpose, sum []byte, message ...string) bool {
	ok := false
	for _, k := range r.keys {
		if hmac.Equal(sum, mac(k, p, message)) {
			ok = true
		}
	}
	return ok
}

func mac(k rootKey, p Purpose, message []string) []byte {
	m := hmac.New(sha256.New, derive(k.secret, p))
	m.Write(context("avikeep/mac/v1", message))
	return m.Sum(nil)
}

// CheckValue recognizes a key without revealing it. The database keeps one
// per key, so a server started with other keys under the same name notices.
func (r *Ring) CheckValue(id string) (string, bool) {
	secret, ok := r.secret(id)
	if !ok {
		return "", false
	}
	return hex.EncodeToString(mac(rootKey{id: id, secret: secret}, check, nil)[:16]), true
}

// SigningKey is the active key's Ed25519 key for a purpose.
func (r *Ring) SigningKey(p Purpose) (id string, key ed25519.PrivateKey) {
	return r.keys[0].id, ed25519.NewKeyFromSeed(derive(r.keys[0].secret, p))
}

// PublicKey is the public half of the key id's signing key.
func (r *Ring) PublicKey(p Purpose, id string) (ed25519.PublicKey, bool) {
	secret, ok := r.secret(id)
	if !ok {
		return nil, false
	}
	return ed25519.NewKeyFromSeed(derive(secret, p)).Public().(ed25519.PublicKey), true
}

func newGCM(key []byte) cipher.AEAD {
	block, err := aes.NewCipher(key)
	if err != nil {
		panic(err)
	}
	aead, err := cipher.NewGCM(block)
	if err != nil {
		panic(err)
	}
	return aead
}

// mustRandom fills b. crypto/rand does not return on failure: it stops the
// program, which is the only safe answer to a system without randomness.
func mustRandom(b []byte) { _, _ = rand.Read(b) }
