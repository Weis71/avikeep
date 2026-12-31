package passkeys

import (
	"errors"
	"testing"

	"github.com/google/uuid"

	"avikeep/internal/config"
	"avikeep/internal/db"
)

func TestNew(t *testing.T) {
	cfg := &config.Config{WebAuthnRPID: "cloud.example.org", WebAuthnRPDisplayName: "AVIkeep", WebAuthnRPOrigins: []string{"https://cloud.example.org"}}
	if _, err := New(cfg); err != nil {
		t.Fatal(err)
	}
	for _, ip := range []string{"192.0.2.1", "2001:db8::1"} {
		cfg.WebAuthnRPID = ip
		if _, err := New(cfg); !errors.Is(err, ErrNeedsHostName) {
			t.Errorf("%s: %v", ip, err)
		}
	}
}

func TestPerson(t *testing.T) {
	id := uuid.New()
	p := &Person{ID: id, Email: "mia@example.com", Keys: []db.Passkey{
		{CredentialID: []byte{1}, PublicKey: []byte{2}, SignCount: 7, BackupEligible: true, Transport: []string{"internal", "hybrid"}},
	}}
	if string(p.WebAuthnID()) != string(id[:]) || p.WebAuthnDisplayName() != "mia@example.com" {
		t.Errorf("%x %s", p.WebAuthnID(), p.WebAuthnDisplayName())
	}
	c := p.WebAuthnCredentials()
	if len(c) != 1 || !c[0].Flags.BackupEligible || c[0].Flags.BackupState || c[0].Authenticator.SignCount != 7 || len(c[0].Transport) != 2 {
		t.Errorf("%+v", c)
	}
}
