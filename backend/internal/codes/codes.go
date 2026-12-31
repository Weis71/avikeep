// Package codes makes the codes that people read in one place and type in
// another: the code that opens the setup page, a first password, the key of
// the backups.
package codes

import (
	"crypto/rand"
	"crypto/sha256"
	"strings"
)

// Alphabet is Crockford's base32: no I, L, O or U, so that no two characters
// look alike on a screen or on paper.
const Alphabet = "0123456789ABCDEFGHJKMNPQRSTVWXYZ"

// New returns random groups of characters: New(4, 5) is a code like
// "7KQ2M-XR4TD-9HFWN-C3VJP". Every character is worth 5 bits.
func New(groups, length int) string {
	return group(random(groups*length), length)
}

// NewChecked returns a code that begins with prefix, a group of its own, and
// ends with two characters computed from the others, by which Check notices a
// typing mistake.
func NewChecked(prefix string, groups, length int) string {
	s := random(groups*length - 2)
	return prefix + "-" + group(s+sum(s), length)
}

// Check returns the canonical form of a typed code that NewChecked made with
// the same prefix and size, or false.
func Check(typed, prefix string, groups, length int) (string, bool) {
	s, ok := strings.CutPrefix(Normalize(typed), Normalize(prefix))
	n := groups*length - 2
	if !ok || len(s) != n+2 || strings.Trim(s, Alphabet) != "" || sum(s[:n]) != s[n:] {
		return "", false
	}
	return prefix + "-" + group(s, length), true
}

// Normalize gives a typed code its canonical form: upper case, no dashes or
// spaces, and look-alikes read as the digits they stand for (O as 0, I and L
// as 1). Anything else that does not belong there stays, so that it fails the
// comparison instead of being passed over.
func Normalize(typed string) string {
	var b strings.Builder
	for _, r := range strings.ToUpper(typed) {
		switch r {
		case '-', ' ', '\t', '\r', '\n':
			continue
		case 'O':
			r = '0'
		case 'I', 'L':
			r = '1'
		}
		b.WriteRune(r)
	}
	return b.String()
}

func random(n int) string {
	raw := make([]byte, n)
	_, _ = rand.Read(raw) // stops the program if there is no randomness
	for i, v := range raw {
		raw[i] = Alphabet[v&31] // 256 is a multiple of 32: every character is equally likely
	}
	return string(raw)
}

func sum(s string) string {
	h := sha256.Sum256([]byte("avikeep/code/v1/" + s))
	return string([]byte{Alphabet[h[0]&31], Alphabet[h[1]&31]})
}

func group(s string, length int) string {
	var b strings.Builder
	for i := range len(s) {
		if i > 0 && i%length == 0 {
			b.WriteByte('-')
		}
		b.WriteByte(s[i])
	}
	return b.String()
}
