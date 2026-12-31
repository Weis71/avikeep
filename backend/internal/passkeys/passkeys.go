// Package passkeys sets the WebAuthn library up for this server and gives it
// AVIkeep's people and passkeys in the form it wants. The ceremonies are in
// internal/api.
package passkeys

import (
	"errors"
	"net"

	"github.com/go-webauthn/webauthn/protocol"
	"github.com/go-webauthn/webauthn/webauthn"
	"github.com/google/uuid"

	"avikeep/internal/config"
	"avikeep/internal/db"
)

// ErrNeedsHostName: browsers bind passkeys to a host name, so a server that is
// opened by its bare IP address cannot offer them.
var ErrNeedsHostName = errors.New("passkeys need a host name; this server is opened by an IP address")

// New returns the ceremonies for this server's address.
//
// A passkey has to be stored on the device (resident) and has to check the
// person (a fingerprint, a face, the device's PIN): that is what makes it
// enough by itself. Which model of authenticator it is does not matter, so the
// server does not ask (no attestation).
func New(cfg *config.Config) (*webauthn.WebAuthn, error) {
	if cfg.WebAuthnRPID == "" || net.ParseIP(cfg.WebAuthnRPID) != nil {
		return nil, ErrNeedsHostName
	}
	return webauthn.New(&webauthn.Config{
		RPID:                  cfg.WebAuthnRPID,
		RPDisplayName:         cfg.WebAuthnRPDisplayName,
		RPOrigins:             cfg.WebAuthnRPOrigins,
		AttestationPreference: protocol.PreferNoAttestation,
		AuthenticatorSelection: protocol.AuthenticatorSelection{
			ResidentKey:      protocol.ResidentKeyRequirementRequired,
			UserVerification: protocol.VerificationRequired,
		},
	})
}

// Person is an account with its passkeys, as the library reads them. The user
// handle stored on the device is the 16 bytes of the account's id: nothing on
// the device names the person beyond what they typed.
type Person struct {
	ID    uuid.UUID
	Email string
	Name  string
	Keys  []db.Passkey
}

func (p *Person) WebAuthnID() []byte   { return p.ID[:] }
func (p *Person) WebAuthnName() string { return p.Email }
func (p *Person) WebAuthnDisplayName() string {
	if p.Name == "" {
		return p.Email
	}
	return p.Name
}

func (p *Person) WebAuthnCredentials() []webauthn.Credential {
	out := make([]webauthn.Credential, len(p.Keys))
	for i, k := range p.Keys {
		out[i] = Credential(k)
	}
	return out
}

// Credential is one stored passkey. The backup flags go with it: the library
// refuses an answer whose "can be backed up" flag differs from the stored one.
func Credential(k db.Passkey) webauthn.Credential {
	c := webauthn.Credential{
		ID:              k.CredentialID,
		PublicKey:       k.PublicKey,
		AttestationType: k.AttestationType,
		Flags:           webauthn.CredentialFlags{BackupEligible: k.BackupEligible, BackupState: k.BackupState},
		Authenticator:   webauthn.Authenticator{AAGUID: k.AAGUID, SignCount: uint32(k.SignCount)},
	}
	for _, t := range k.Transport {
		c.Transport = append(c.Transport, protocol.AuthenticatorTransport(t))
	}
	return c
}
