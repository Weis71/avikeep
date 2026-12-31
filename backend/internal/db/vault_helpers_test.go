package db_test

import (
	"bytes"
	"crypto/sha256"
	"time"

	"avikeep/internal/db"
)

// vaultPIN is a PIN's data, the same for the same number.
func vaultPIN(n byte) db.VaultPIN {
	return db.VaultPIN{Salt: bytes.Repeat([]byte{n}, 16), Iterations: 600000, Proof: bytes.Repeat([]byte{n + 100}, 32),
		Share: bytes.Repeat([]byte{n + 50}, 32), KeyPINWrap: "pin-wrap"}
}

func hash(s string) []byte {
	if s == "" {
		return nil
	}
	sum := sha256.Sum256([]byte(s))
	return sum[:]
}

func vaultSession(token, replaces string) db.NewVaultSession {
	return db.NewVaultSession{TokenHash: hash(token), ReplaceHash: hash(replaces), Fresh: 2 * time.Minute, Lifetime: 12 * time.Hour}
}
