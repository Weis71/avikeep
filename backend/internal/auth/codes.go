package auth

import (
	"crypto/rand"
	"crypto/sha256"
	"encoding/hex"
	"fmt"
	"math/big"
	"strings"

	"github.com/pquerna/otp/totp"
)

// NewTOTP makes the secret an authenticator app and the server share, and the
// address the app reads it from (as a QR code).
func NewTOTP(email string) (secret, address string, err error) {
	key, err := totp.Generate(totp.GenerateOpts{Issuer: "AVIkeep", AccountName: email})
	if err != nil {
		return "", "", err
	}
	return key.Secret(), key.URL(), nil
}

// NewEmailCode is a code of six digits for a message.
func NewEmailCode() string {
	n, _ := rand.Int(rand.Reader, big.NewInt(1_000_000)) // never fails (crypto/rand)
	return fmt.Sprintf("%06d", n)
}

// NewBackupCodes makes codes that replace the authenticator once each, such as
// "3F9A2-B7E1C": hex, because its characters are not mistaken for each other
// on paper.
func NewBackupCodes(n int) []string {
	out := make([]string, n)
	for i := range out {
		b := make([]byte, 5)
		_, _ = rand.Read(b)
		s := strings.ToUpper(hex.EncodeToString(b))
		out[i] = s[:5] + "-" + s[5:]
	}
	return out
}

// HashBackupCode is the form in which a backup code is stored and looked for,
// however it was typed. ok is false when it cannot be one.
func HashBackupCode(typed string) (hash string, ok bool) {
	s := strings.ToUpper(strings.NewReplacer("-", "", " ", "").Replace(typed))
	if len(s) != 10 || strings.Trim(s, "0123456789ABCDEF") != "" {
		return "", false
	}
	return HashCode(s), true
}

// HashCode is SHA-256 in hex: enough for values that are random and short-lived
// or only worth something together with a password.
func HashCode(s string) string {
	sum := sha256.Sum256([]byte(s))
	return hex.EncodeToString(sum[:])
}
