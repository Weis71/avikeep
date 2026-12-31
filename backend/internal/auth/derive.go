package auth

import (
	"crypto/hkdf"
	"crypto/pbkdf2"
	"crypto/sha256"
	"encoding/hex"
	"errors"
	"regexp"
	"strings"

	"golang.org/x/text/unicode/norm"

	"avikeep/internal/codes"
)

// Rounds is how much work a password costs in the browser, for every new one.
const Rounds = 600_000

// SignInKey makes from a password what the browser sends in its place. The
// server never needs it to check anybody: only the command that makes an
// account without a browser does. The browser's own is in
// frontend/src/utils/password.ts, and both are tested with the examples in
// testdata/sign-in-keys.json.
//
//	secret = PBKDF2-SHA256(text, salt, rounds)          never leaves the browser
//	key    = HKDF-SHA256(secret, info "avikeep/auth/v1")
func SignInKey(password, salt string, rounds int) (string, error) {
	raw, err := hex.DecodeString(salt)
	if err != nil || len(raw) != 32 {
		return "", errors.New("the salt has to be 32 bytes in hex")
	}
	secret, err := pbkdf2.Key(sha256.New, passwordText(password), raw, rounds, 32)
	if err != nil {
		return "", err
	}
	key, err := hkdf.Key(sha256.New, secret, nil, "avikeep/auth/v1", 32)
	return hex.EncodeToString(key), err
}

// firstPassword is how codes.New(4, 5) looks, however it was typed. The same
// pattern is in the browser's code.
var firstPassword = regexp.MustCompile(`^[ \t\r\n]*[A-Za-z0-9]{5}(?:[- ]*[A-Za-z0-9]{5}){3}[ \t\r\n]*$`)

// passwordText is the text that counts. What looks like the first password an
// administrator hands out is read the way such codes are, whatever the person
// made of dashes, capitals and zeros. Everything else is what was typed, in one
// Unicode form: keyboards write the same letter in several ways.
func passwordText(typed string) string {
	if firstPassword.MatchString(typed) {
		if code := codes.Normalize(typed); strings.Trim(code, codes.Alphabet) == "" {
			return code
		}
	}
	return norm.NFKC.String(typed)
}
