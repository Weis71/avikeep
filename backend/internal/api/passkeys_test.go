package api_test

import (
	"crypto/ecdsa"
	"crypto/elliptic"
	"crypto/rand"
	"crypto/sha256"
	"encoding/base64"
	"encoding/binary"
	"encoding/json"
	"strings"
	"testing"

	"github.com/go-webauthn/webauthn/protocol/webauthncbor"
	"github.com/go-webauthn/webauthn/protocol/webauthncose"
	"github.com/google/uuid"

	"avikeep/internal/company"
	"avikeep/internal/config"
)

// ── A software passkey ──────────────────────────────────────────────────────

// device is a P-256 passkey held in memory. It signs exactly as a real
// authenticator does, with the flags and the counter a test asks for.
type device struct {
	id         string // the server's name for it, once registered
	credential []byte
	key        *ecdsa.PrivateKey
	user       uuid.UUID
	origin     string
}

const (
	flagUP = 0x01 // somebody touched it
	flagUV = 0x04 // and it checked who
	flagBE = 0x08 // may be copied into a cloud account
	flagBS = 0x10 // is
	flagAT = 0x40 // attested credential data follows

	verified = flagUP | flagUV
)

func newDevice(p *person) *device {
	p.Helper()
	key, err := ecdsa.GenerateKey(elliptic.P256(), rand.Reader)
	p.ok(err)
	id := make([]byte, 16)
	_, _ = rand.Read(id)
	return &device{credential: id, key: key, user: p.id, origin: site}
}

func b64url(b []byte) string { return base64.RawURLEncoding.EncodeToString(b) }

func (d *device) authData(flags byte, counter uint32, attested []byte) []byte {
	host := sha256.Sum256([]byte("avikeep.test"))
	out := append(append([]byte{}, host[:]...), flags)
	out = binary.BigEndian.AppendUint32(out, counter)
	return append(out, attested...)
}

func (d *device) clientData(kind, challenge string) []byte {
	raw, _ := json.Marshal(obj{"type": kind, "challenge": challenge, "origin": d.origin, "crossOrigin": false})
	return raw
}

// sign answers the challenge of a sign-in.
func (d *device) sign(w *world, challenge string, flags byte, counter uint32) obj {
	w.Helper()
	client := d.clientData("webauthn.get", challenge)
	auth := d.authData(flags, counter, nil)
	hash := sha256.Sum256(client)
	digest := sha256.Sum256(append(append([]byte{}, auth...), hash[:]...))
	sig, err := ecdsa.SignASN1(rand.Reader, d.key, digest[:])
	w.ok(err)
	return obj{"id": b64url(d.credential), "rawId": b64url(d.credential), "type": "public-key", "clientExtensionResults": obj{},
		"response": obj{"clientDataJSON": b64url(client), "authenticatorData": b64url(auth), "signature": b64url(sig), "userHandle": b64url(d.user[:])}}
}

// attest answers the challenge of a registration.
func (d *device) attest(w *world, challenge string, flags byte) obj {
	w.Helper()
	pub, err := d.key.PublicKey.ECDH()
	w.ok(err)
	point := pub.Bytes() // 4 || X || Y
	cose, err := webauthncbor.Marshal(webauthncose.EC2PublicKeyData{
		PublicKeyData: webauthncose.PublicKeyData{KeyType: int64(webauthncose.EllipticKey), Algorithm: int64(webauthncose.AlgES256)},
		Curve:         int64(webauthncose.P256), XCoord: point[1:33], YCoord: point[33:65]})
	w.ok(err)
	attested := make([]byte, 16) // no model
	attested = binary.BigEndian.AppendUint16(attested, uint16(len(d.credential)))
	attested = append(append(attested, d.credential...), cose...)
	object, err := webauthncbor.Marshal(map[string]any{"fmt": "none", "attStmt": map[string]any{}, "authData": d.authData(flags|flagAT, 0, attested)})
	w.ok(err)
	return obj{"id": b64url(d.credential), "rawId": b64url(d.credential), "type": "public-key", "clientExtensionResults": obj{},
		"response": obj{"clientDataJSON": b64url(d.clientData("webauthn.create", challenge)), "attestationObject": b64url(object), "transports": []string{"internal"}}}
}

// addPasskey registers a new one for somebody who just showed that it is them.
func addPasskey(p *person, flags byte) *device {
	p.Helper()
	p.reauth().good()
	d := newDevice(p)
	challenge := p.post("/api/auth/passkeys/register/begin", nil).good().str("publicKey", "challenge")
	a := p.post("/api/auth/passkeys/register/finish", obj{"credential": d.attest(p.world, challenge, flags), "name": "  Mia's   phone ", "key_capable": true}).good()
	d.id = a.str("id")
	return d
}

// with signs somebody in with a passkey, in this browser.
func (b *browser) with(d *device, flags byte, counter uint32) *answer {
	b.Helper()
	begin := b.post("/api/auth/passkeys/sign-in/begin", nil).good()
	if v := begin.str("publicKey", "userVerification"); v != "required" {
		b.Fatalf("the browser is asked for %q, want required", v)
	}
	return b.post("/api/auth/passkeys/sign-in/finish", d.sign(b.world, begin.str("publicKey", "challenge"), flags, counter))
}

// ── Tests ───────────────────────────────────────────────────────────────────

func TestSigningInWithAPasskey(t *testing.T) {
	w := newWorld(t)
	w.owner()
	mia := w.person(company.Member, "mia")
	mia.addTwoFactor()
	d := addPasskey(mia, verified|flagBE|flagBS)
	if a := mia.get("/api/auth/passkeys").good(); a.len("passkeys") != 1 || a.str("passkeys", 0, "name") != "Mia's phone" ||
		a.at("passkeys", 0, "synced") != true || a.at("passkeys", 0, "linked") != false || a.at("passkeys", 0, "last_used_at") != nil {
		t.Errorf("the list: %s", a.Raw)
	}
	if mia.notices("account.passkey_added") != 1 {
		t.Error("nobody heard about it")
	}

	// No password and no code: the device checked the person.
	b := w.browser()
	a := b.with(d, verified|flagBE|flagBS, 0).good()
	if a.str("user", "email") != mia.email || a.str("passkey_id") != d.id || a.str("passkey_wrapped_key") != "" {
		t.Errorf("signed in: %s", a.Raw)
	}
	b.get("/api/notifications").good()

	// Somebody touched it, but it did not check who: one factor, not two.
	w.browser().with(d, flagUP|flagBE|flagBS, 0).is(401, "PASSKEY_REFUSED")
	// A synced passkey does not turn into one that is bound to its device.
	w.browser().with(d, verified, 0).is(401, "PASSKEY_REFUSED")
	// Signed for another website.
	phished := *d
	phished.origin = "https://avikeep.test.evil.example"
	w.browser().with(&phished, verified|flagBE|flagBS, 0).is(401, "PASSKEY_REFUSED")
	// Another key with the same name, and one nobody registered.
	forged := newDevice(mia)
	forged.credential = d.credential
	w.browser().with(forged, verified|flagBE|flagBS, 0).is(401, "PASSKEY_REFUSED")
	w.browser().with(newDevice(mia), verified, 0).is(401, "PASSKEY_REFUSED")
	stranger := newDevice(mia)
	stranger.user = uuid.New()
	w.browser().with(stranger, verified, 0).is(401, "PASSKEY_REFUSED")
	if n := w.audited("signin.failed", "details::jsonb->>'reason' = 'passkey'"); n < 5 {
		t.Errorf("%d refusals in the log", n)
	}

	// Each answer works once, in the browser that asked, and in time.
	b = w.browser()
	begin := b.post("/api/auth/passkeys/sign-in/begin", nil).good()
	signed := d.sign(w, begin.str("publicKey", "challenge"), verified|flagBE|flagBS, 0)
	w.browser().post("/api/auth/passkeys/sign-in/finish", signed).is(409, "PASSKEY_EXPIRED")
	again := b.request("POST", "/api/auth/passkeys/sign-in/finish", signed)
	b.post("/api/auth/passkeys/sign-in/finish", signed).good()
	b.send(again).is(409, "PASSKEY_EXPIRED")

	// The rules of the company hold here too.
	w.policy(func(p *company.Policy) { p.IPAllowlist = []string{"203.0.113.9"} })
	w.browser().with(d, verified|flagBE|flagBS, 0).is(403, "NETWORK_BLOCKED")
	w.policy(func(p *company.Policy) { p.IPAllowlist = nil })
	owner := one[uuid.UUID](w, `SELECT id FROM users WHERE role = 'owner'`)
	w.ok(w.d.SuspendPerson(w.ctx, w.actor(&person{browser: b, id: owner}), mia.id, "away"))
	w.browser().with(d, verified|flagBE|flagBS, 0).is(403, "ACCOUNT_DISABLED")
}

func TestRegisteringPasskeys(t *testing.T) {
	w := newWorld(t)
	w.owner()
	mia, tom := w.person(company.Member, "mia"), w.person(company.Member, "tom")

	begin := func(p *person) string {
		return p.post("/api/auth/passkeys/register/begin", nil).good().str("publicKey", "challenge")
	}
	finish := func(p *person, d *device, challenge string, flags byte) *answer {
		return p.post("/api/auth/passkeys/register/finish", obj{"credential": d.attest(w, challenge, flags), "name": "x"})
	}
	// The device must check the person here as well.
	finish(mia, newDevice(mia), begin(mia), flagUP).is(400, "PASSKEY_REFUSED")
	// Another challenge, and none at all.
	begin(mia)
	finish(mia, newDevice(mia), b64url(make([]byte, 32)), verified).is(400, "PASSKEY_REFUSED")
	finish(mia, newDevice(mia), b64url(make([]byte, 32)), verified).is(409, "PASSKEY_EXPIRED")
	// A ceremony that somebody else started.
	challenge := begin(tom)
	for _, c := range tom.jar.Cookies(tom.request("POST", "/api/auth/passkeys/register/finish", nil).URL) {
		if c.Name == "avikeep_passkey" {
			c.Path = "/api/auth/passkeys"
			mia.jar.SetCookies(mia.request("GET", "/", nil).URL, append(mia.jar.Cookies(mia.request("GET", "/", nil).URL), c))
		}
	}
	finish(mia, newDevice(mia), challenge, verified).is(409, "PASSKEY_EXPIRED")
	// A sign-in ceremony does not add a passkey.
	challenge = mia.post("/api/auth/passkeys/sign-in/begin", nil).good().str("publicKey", "challenge")
	finish(mia, newDevice(mia), challenge, verified).is(409, "PASSKEY_EXPIRED")
	if n := one[int](w, `SELECT count(*) FROM webauthn_credentials`); n != 0 {
		t.Fatalf("%d passkeys after refused registrations", n)
	}

	var all []*device
	for i := range 10 {
		d := newDevice(mia)
		a := finish(mia, d, begin(mia), verified).good()
		if d.id = a.str("id"); i == 0 && a.at("synced") != false {
			t.Errorf("a passkey bound to its device: %s", a.Raw)
		}
		all = append(all, d)
	}
	mia.post("/api/auth/passkeys/register/begin", nil).is(409, "TOO_MANY_PASSKEYS")

	// Only the owner removes one.
	tom.delete("/api/auth/passkeys/"+all[3].id).is(404, "NOT_FOUND")
	mia.delete("/api/auth/passkeys/" + all[3].id).good()
	mia.delete("/api/auth/passkeys/"+all[3].id).is(404, "NOT_FOUND")
	w.browser().with(all[3], verified, 0).is(401, "PASSKEY_REFUSED")

	// Removing one signs out where it was used, and nowhere else.
	lost, kept := w.browser(), w.browser()
	lost.with(all[4], verified, 0).good()
	kept.with(all[5], verified, 0).good()
	mia.delete("/api/auth/passkeys/" + all[4].id).good()
	lost.get("/api/auth/me").is(401, "SIGNED_OUT")
	kept.get("/api/auth/me").good()
	mia.get("/api/auth/me").good()
	kept.delete("/api/auth/passkeys/" + all[5].id).good() // its own: it stays, as one factor
	kept.get("/api/notifications").good()
	w.policy(func(p *company.Policy) { p.Require2FA = true })
	kept.get("/api/notifications").is(403, "TWO_FACTOR_REQUIRED")
}

func TestACopiedPasskeyIsLocked(t *testing.T) {
	w := newWorld(t)
	w.owner()
	mia := w.person(company.Member, "mia")
	d, other := addPasskey(mia, verified), addPasskey(mia, verified)
	first := w.browser()
	first.with(d, verified, 5).good()
	w.browser().with(d, verified, 9).good()
	// The counter of a real device only goes up. Whoever used the copy may be
	// signed in already.
	w.browser().with(d, verified, 7).is(403, "PASSKEY_LOCKED")
	first.get("/api/auth/me").is(401, "SIGNED_OUT")
	mia.get("/api/auth/me").good()
	w.browser().with(d, verified, 50).is(403, "PASSKEY_LOCKED") // and stays locked
	if n := one[int](w, `SELECT sign_count FROM webauthn_credentials WHERE id = $1`, d.id); n != 9 {
		t.Errorf("the counter of the locked passkey is %d", n)
	}
	if n := one[int](w, `SELECT count(*) FROM security_alerts WHERE category = 'passkey_copied' AND severity = 'critical'`); n != 1 {
		t.Errorf("%d alerts", n)
	}
	if mia.notices("account.passkey_locked") != 1 {
		t.Error("the owner was not told")
	}
	if a := mia.get("/api/auth/passkeys").good(); a.at("passkeys", 0, "locked") == a.at("passkeys", 1, "locked") {
		t.Errorf("the list: %s", a.Raw)
	}
	w.browser().with(other, verified, 1).good()
}

func TestAPasskeyThatOpensTheKey(t *testing.T) {
	w := newWorld(t)
	w.owner()
	mia := w.person(company.Member, "mia")
	d, other := addPasskey(mia, verified), addPasskey(mia, verified)
	secret := strings.TrimPrefix(sealed("k2."), "k2.")
	link := func(id string, with *device, wrapped string) *answer {
		challenge := mia.post("/api/auth/passkeys/"+id+"/link/begin", nil).good().str("publicKey", "challenge")
		return mia.post("/api/auth/passkeys/"+id+"/link/finish", obj{"credential": with.sign(w, challenge, verified, 0), "wrapped_key": wrapped})
	}
	link(d.id, d, "").is(400, "KEY_REQUIRED")
	link(d.id, d, sealed("k2.")).is(400, "KEY_REQUIRED")
	link(d.id, other, secret).is(403, "PASSKEY_REFUSED") // not that one
	link(d.id, d, secret).good()

	if a := w.browser().with(d, verified, 0).good(); a.str("passkey_wrapped_key") != secret || a.str("wrapped_key") != "" {
		t.Errorf("signing in with it: %s", a.Raw)
	}
	if a := w.browser().with(other, verified, 0).good(); a.str("passkey_wrapped_key") != "" {
		t.Errorf("the other passkey: %s", a.Raw)
	}
	w.exec(`UPDATE webauthn_credentials SET prf_supported = false WHERE id = $1`, other.id)
	mia.post("/api/auth/passkeys/"+other.id+"/link/begin", nil).is(409, "PASSKEY_CANNOT_UNLOCK")
	tom := w.person(company.Member, "tom")
	tom.post("/api/auth/passkeys/"+d.id+"/link/begin", nil).is(404, "NOT_FOUND")
}

func TestPasskeysNeedAHostName(t *testing.T) {
	w := newWorld(t, func(c *config.Config) { c.WebAuthnRPID = "192.0.2.1" })
	b := w.browser()
	if a := b.get("/api/system/status").good(); a.at("passkeys") != false {
		t.Errorf("the status: %s", a.Raw)
	}
	b.post("/api/auth/passkeys/sign-in/begin", nil).is(404, "PASSKEYS_OFF")
}
