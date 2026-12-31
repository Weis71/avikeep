package api

import (
	"bytes"
	"encoding/base64"
	"encoding/json"
	"errors"
	"fmt"
	"log"
	"net/http"
	"strings"
	"time"

	"github.com/gin-gonic/gin"
	"github.com/go-webauthn/webauthn/protocol"
	"github.com/go-webauthn/webauthn/webauthn"
	"github.com/google/uuid"

	"avikeep/internal/auth"
	"avikeep/internal/db"
	"avikeep/internal/middleware"
	"avikeep/internal/passkeys"
	"avikeep/internal/ratelimit"
	"avikeep/internal/secalert"
	"avikeep/internal/ticket"
)

// ─── Passkeys ───────────────────────────────────────────────────────────────
//
// A passkey signs in without a password: a private key that stays on the
// person's device, which checks them (fingerprint, face, PIN) before using it.
// That makes it two factors in one.
//
// Every ceremony has two requests. "begin" makes a challenge, "finish" checks
// the device's signature over it. In between the challenge travels in a sealed
// ticket in an HttpOnly cookie, so the server stores nothing; each ticket is
// accepted once.
//
// A passkey can also unlock what is encrypted in the browser: the device
// derives a secret for it (the "PRF" extension) that never leaves the browser,
// and the server keeps the account key sealed under that secret. The server
// sees neither.

const (
	maxPasskeys   = 10
	passkeyTicket = "passkey"
	passkeyCookie = "avikeep_passkey"
	passkeyPath   = "/api/auth/passkeys"
	passkeyFor    = 5 * time.Minute
)

// passkeyOnce accepts each challenge once.
var passkeyOnce = ratelimit.Rule{Name: "passkey.challenge", Rate: 1 / (2 * passkeyFor).Seconds(), Burst: 1}

// ceremony is what the ticket holds.
type ceremony struct {
	Purpose string               `json:"p"` // add, enter or link
	User    uuid.UUID            `json:"u"` // Nil for enter: only the answer tells who
	Passkey uuid.UUID            `json:"k"` // the passkey to link
	Data    webauthn.SessionData `json:"d"`
}

// needPasskeys answers on a server that cannot offer passkeys.
func (h *Handler) needPasskeys(c *gin.Context) {
	if h.Passkeys == nil {
		refuse(c, http.StatusNotFound, "PASSKEYS_OFF", "passkeys need a server with a host name")
	}
}

func (h *Handler) setPasskeyCookie(c *gin.Context, value string, age time.Duration) {
	http.SetCookie(c.Writer, &http.Cookie{Name: passkeyCookie, Value: value, Path: passkeyPath, MaxAge: int(age.Seconds()),
		HttpOnly: true, Secure: h.Config.CookieSecure, SameSite: http.SameSiteStrictMode})
}

func (h *Handler) startCeremony(c *gin.Context, cer ceremony, options any) {
	t, err := ticket.Issue(h.DB.Ring, passkeyTicket, passkeyFor, cer)
	if err != nil {
		h.fail(c, "starting a passkey ceremony", err)
		return
	}
	h.setPasskeyCookie(c, t, passkeyFor)
	c.JSON(http.StatusOK, options)
}

// takeCeremony reads the ticket back, for this purpose and this person, once.
func (h *Handler) takeCeremony(c *gin.Context, purpose string, user uuid.UUID) (*ceremony, bool) {
	expired := func() (*ceremony, bool) {
		refuse(c, http.StatusConflict, "PASSKEY_EXPIRED", "that took too long, try again")
		return nil, false
	}
	value, err := c.Cookie(passkeyCookie)
	if err != nil {
		return expired()
	}
	h.setPasskeyCookie(c, "", -time.Second)
	var cer ceremony
	if ticket.Open(h.DB.Ring, passkeyTicket, value, &cer) != nil || cer.Purpose != purpose || cer.User != user {
		return expired()
	}
	once, err := h.DB.RateLimitStore().Take(c, passkeyOnce, auth.HashCode(cer.Data.Challenge))
	if err != nil {
		h.fail(c, "finishing a passkey ceremony", err)
		return nil, false
	}
	if !once.Allowed {
		return expired()
	}
	return &cer, true
}

func (h *Handler) passkeyPerson(c *gin.Context, id uuid.UUID) (*passkeys.Person, error) {
	u, err := h.DB.GetUser(c, id)
	if err != nil {
		return nil, err
	}
	keys, err := h.DB.ListPasskeys(c, id)
	return &passkeys.Person{ID: u.ID, Email: u.Email, Name: u.FullName, Keys: keys}, err
}

// ── Signing in ──────────────────────────────────────────────────────────────

// beginPasskeySignIn — POST /api/auth/passkeys/sign-in/begin. Nobody says who
// they are: the browser offers the passkeys it has for this server.
func (h *Handler) beginPasskeySignIn(c *gin.Context) {
	options, data, err := h.Passkeys.BeginDiscoverableLogin()
	if err != nil {
		h.fail(c, "starting a passkey sign-in", err)
		return
	}
	h.startCeremony(c, ceremony{Purpose: "enter", Data: *data}, options)
}

// finishPasskeySignIn — POST /api/auth/passkeys/sign-in/finish. It ends like a
// sign-in with a password, with the account key as the passkey opens it, when
// the person linked the two.
func (h *Handler) finishPasskeySignIn(c *gin.Context) {
	cer, ok := h.takeCeremony(c, "enter", uuid.Nil)
	if !ok {
		return
	}
	answer, err := protocol.ParseCredentialRequestResponseBody(c.Request.Body)
	if err != nil {
		h.passkeyRefused(c, nil, err)
		return
	}
	var who *passkeys.Person
	_, credential, err := h.Passkeys.ValidatePasskeyLogin(func(_, handle []byte) (webauthn.User, error) {
		id, err := uuid.FromBytes(handle)
		if err != nil {
			return nil, err
		}
		who, err = h.passkeyPerson(c, id)
		return who, err
	}, cer.Data, answer)
	if err != nil {
		h.passkeyRefused(c, who, err)
		return
	}
	key, ok := h.usePasskey(c, who, answer, credential)
	if !ok {
		return
	}
	u, err := h.DB.GetUser(c, who.ID)
	if err != nil {
		h.signInUnavailable(c, err)
		return
	}
	if h.entryRefused(c, u, false) {
		return
	}
	signed := h.enter(c, u, db.Proven{How: "passkey", Passkey: key.ID, SecondFactor: true})
	if signed == nil {
		return
	}
	h.answerMe(c, signed, gin.H{"passkey_id": key.ID, "passkey_wrapped_key": base64.StdEncoding.EncodeToString(key.WrappedKey)})
}

// passkeyRefused: the device's answer did not check out. There is nothing to
// guess here, so it is recorded but does not count towards the lockout.
func (h *Handler) passkeyRefused(c *gin.Context, who *passkeys.Person, err error) {
	var u *db.User
	address := ""
	if who != nil {
		u, address = &db.User{ID: who.ID, Email: who.Email}, who.Email
	}
	log.Printf("[passkeys] refused an answer: %v", reason(err))
	h.recordFailedSignIn(c, address, u, "passkey")
	refuse(c, http.StatusUnauthorized, "PASSKEY_REFUSED", "that passkey does not work here")
}

// reason adds what the library keeps apart from its message.
func reason(err error) string {
	var p *protocol.Error
	if errors.As(err, &p) && p.DevInfo != "" {
		return fmt.Sprintf("%s (%s)", p.Details, p.DevInfo)
	}
	return err.Error()
}

// usePasskey finds the stored passkey behind a verified answer, checks what the
// library leaves to its caller, and stores the new counter.
func (h *Handler) usePasskey(c *gin.Context, who *passkeys.Person, answer *protocol.ParsedCredentialAssertionData, credential *webauthn.Credential) (*db.Passkey, bool) {
	var key *db.Passkey
	for i := range who.Keys {
		if bytes.Equal(who.Keys[i].CredentialID, credential.ID) {
			key = &who.Keys[i]
		}
	}
	// This answer's own flag: the one in the credential record says whether any
	// earlier ceremony verified the person. Without it the passkey only shows
	// that somebody touched the device, which is one factor and not two.
	if key == nil || !answer.Response.AuthenticatorData.Flags.HasUserVerified() {
		h.passkeyRefused(c, who, errors.New("the device did not verify the person"))
		return nil, false
	}
	locked := func() (*db.Passkey, bool) {
		refuse(c, http.StatusForbidden, "PASSKEY_LOCKED", "this passkey is locked because it may have been copied; sign in another way and register it again")
		return nil, false
	}
	if key.Locked {
		h.recordFailedSignIn(c, who.Email, &db.User{ID: who.ID, Email: who.Email}, "passkey_locked")
		return locked()
	}
	if credential.Authenticator.CloneWarning {
		// The counter of a real device only goes up. The stored one stays as it
		// is, so the copy and the original are both refused from now on.
		if err := h.DB.LockPasskey(c, h.access.Actor(c), who.ID, key.ID); err != nil {
			h.fail(c, "locking a passkey", err)
			return nil, false
		}
		if u, err := h.DB.GetUser(c, who.ID); err == nil {
			h.tellOwner(c, u, noticePasskeyLocked, map[string]any{"name": key.Name},
				"One of your passkeys was locked, because it looks as if it had been copied. Remove it in Settings and register the device again.")
		}
		h.Raise(c, db.AlertEvent{Severity: "critical", Category: secalert.PasskeyCopied, IP: c.ClientIP(), UserID: who.ID, Metadata: map[string]any{"passkey": key.Name}})
		return locked()
	}
	if err := h.DB.PasskeyUsed(c, key.ID, credential.Authenticator.SignCount, credential.Flags.BackupState); err != nil {
		h.fail(c, "storing the counter of a passkey", err)
		return nil, false
	}
	return key, true
}

// ── Managing one's passkeys ─────────────────────────────────────────────────

type passkeyJSON struct {
	ID         uuid.UUID  `json:"id"`
	Name       string     `json:"name"`
	CreatedAt  time.Time  `json:"created_at"`
	LastUsedAt *time.Time `json:"last_used_at"`
	Locked     bool       `json:"locked"`
	Synced     bool       `json:"synced"`      // kept in a cloud account of the person, not only on the device
	KeyCapable bool       `json:"key_capable"` // can unlock the account key
	Linked     bool       `json:"linked"`      // does unlock it
}

func passkeyInfo(k *db.Passkey) passkeyJSON {
	return passkeyJSON{k.ID, k.Name, k.CreatedAt, k.LastUsedAt, k.Locked, k.BackupState, k.KeyCapable, len(k.WrappedKey) > 0}
}

func (h *Handler) listPasskeys(c *gin.Context) {
	keys, err := h.DB.ListPasskeys(c, middleware.UserID(c))
	if err != nil {
		h.fail(c, "listing passkeys", err)
		return
	}
	out := make([]passkeyJSON, len(keys))
	for i := range keys {
		out[i] = passkeyInfo(&keys[i])
	}
	c.JSON(http.StatusOK, gin.H{"passkeys": out, "most": maxPasskeys})
}

// beginPasskey — POST /api/auth/passkeys/register/begin.
func (h *Handler) beginPasskey(c *gin.Context) {
	who, err := h.passkeyPerson(c, middleware.UserID(c))
	if err != nil {
		h.fail(c, "starting to register a passkey", err)
		return
	}
	if len(who.Keys) >= maxPasskeys {
		tooManyPasskeys(c)
		return
	}
	// A device that has a passkey of this account already is not asked for a
	// second one.
	options, data, err := h.Passkeys.BeginRegistration(who,
		webauthn.WithExclusions(webauthn.Credentials(who.WebAuthnCredentials()).CredentialDescriptors()))
	if err != nil {
		h.fail(c, "starting to register a passkey", err)
		return
	}
	h.startCeremony(c, ceremony{Purpose: "add", User: who.ID, Data: *data}, options)
}

func tooManyPasskeys(c *gin.Context) {
	refuse(c, http.StatusConflict, "TOO_MANY_PASSKEYS", fmt.Sprintf("an account can have %d passkeys", maxPasskeys))
}

// finishPasskey — POST /api/auth/passkeys/register/finish.
func (h *Handler) finishPasskey(c *gin.Context) {
	var req struct {
		Credential json.RawMessage `json:"credential"`
		Name       string          `json:"name"`
		KeyCapable bool            `json:"key_capable"` // what the browser reports; no secret, only what Settings offers
	}
	if !read(c, &req) {
		return
	}
	s := middleware.Signed(c)
	cer, ok := h.takeCeremony(c, "add", s.UserID)
	if !ok {
		return
	}
	who := &passkeys.Person{ID: s.UserID, Email: s.Email, Name: s.FullName}
	answer, err := protocol.ParseCredentialCreationResponseBytes(req.Credential)
	var made *webauthn.Credential
	if err == nil {
		made, err = h.Passkeys.CreateCredential(who, cer.Data, answer)
	}
	if err != nil {
		log.Printf("[passkeys] refused a registration of %s: %v", s.UserID, reason(err))
		refuse(c, http.StatusBadRequest, "PASSKEY_REFUSED", "the device's answer could not be used")
		return
	}
	name := strings.Join(strings.Fields(strings.ToValidUTF8(req.Name, "")), " ")
	if r := []rune(name); len(r) > maxName {
		name = string(r[:maxName])
	}
	k := db.Passkey{CredentialID: made.ID, PublicKey: made.PublicKey, AttestationType: made.AttestationType, AAGUID: made.Authenticator.AAGUID,
		SignCount: int64(made.Authenticator.SignCount), Name: name, KeyCapable: req.KeyCapable,
		BackupEligible: made.Flags.BackupEligible, BackupState: made.Flags.BackupState}
	for _, t := range made.Transport {
		k.Transport = append(k.Transport, string(t))
	}
	saved, err := h.DB.AddPasskey(c, h.access.Actor(c), k, maxPasskeys)
	if errors.Is(err, db.ErrTooMany) {
		tooManyPasskeys(c)
		return
	}
	if err != nil {
		h.fail(c, "storing a passkey", err)
		return
	}
	if u, err := h.DB.GetUser(c, s.UserID); err == nil {
		h.tellOwner(c, u, noticePasskeyAdded, map[string]any{"name": name}, "A passkey was added to your account. It signs in without a password.")
	}
	c.JSON(http.StatusCreated, passkeyInfo(saved))
}

// removePasskey — DELETE /api/auth/passkeys/:id.
func (h *Handler) removePasskey(c *gin.Context) {
	id, ok := pathID(c, "id")
	if !ok {
		return
	}
	if err := h.DB.RemovePasskey(c, h.access.Actor(c), id); err != nil {
		h.fail(c, "removing a passkey", err)
		return
	}
	done(c)
}

// ── A passkey that opens the account key ────────────────────────────────────

// beginPasskeyLink — POST /api/auth/passkeys/:id/link/begin. The browser uses
// this one passkey once more to get its secret.
func (h *Handler) beginPasskeyLink(c *gin.Context) {
	id, ok := pathID(c, "id")
	if !ok {
		return
	}
	who, err := h.passkeyPerson(c, middleware.UserID(c))
	if err != nil {
		h.fail(c, "starting to link a passkey", err)
		return
	}
	for _, k := range who.Keys {
		if k.ID != id {
			continue
		}
		if !k.KeyCapable {
			refuse(c, http.StatusConflict, "PASSKEY_CANNOT_UNLOCK", "this passkey cannot unlock encrypted data")
			return
		}
		credential := passkeys.Credential(k)
		options, data, err := h.Passkeys.BeginLogin(who,
			webauthn.WithAllowedCredentials([]protocol.CredentialDescriptor{credential.Descriptor()}),
			webauthn.WithUserVerification(protocol.VerificationRequired))
		if err != nil {
			h.fail(c, "starting to link a passkey", err)
			return
		}
		h.startCeremony(c, ceremony{Purpose: "link", User: who.ID, Passkey: id, Data: *data}, options)
		return
	}
	h404(c)
}

// finishPasskeyLink — POST /api/auth/passkeys/:id/link/finish. The account key
// sealed under the passkey's secret is stored only together with a fresh answer
// of that very passkey, so a session alone cannot plant one.
func (h *Handler) finishPasskeyLink(c *gin.Context) {
	id, ok := pathID(c, "id")
	if !ok {
		return
	}
	var req struct {
		Credential json.RawMessage `json:"credential"`
		Wrapped    string          `json:"wrapped_key"`
	}
	if !read(c, &req) {
		return
	}
	if !validBase64(req.Wrapped, 12+32+16) {
		refuse(c, http.StatusBadRequest, "KEY_REQUIRED", "the account key, sealed under the passkey, is missing")
		return
	}
	user := middleware.UserID(c)
	cer, ok := h.takeCeremony(c, "link", user)
	if !ok {
		return
	}
	who, err := h.passkeyPerson(c, user)
	if err != nil {
		h.fail(c, "linking a passkey", err)
		return
	}
	answer, err := protocol.ParseCredentialRequestResponseBytes(req.Credential)
	var credential *webauthn.Credential
	if err == nil {
		credential, err = h.Passkeys.ValidateLogin(who, cer.Data, answer)
	}
	if err != nil {
		log.Printf("[passkeys] refused to link one of %s: %v", user, reason(err))
		refuse(c, http.StatusForbidden, "PASSKEY_REFUSED", "the device's answer could not be used")
		return
	}
	key, ok := h.usePasskey(c, who, answer, credential)
	if !ok {
		return
	}
	if key.ID != id || cer.Passkey != id {
		refuse(c, http.StatusForbidden, "PASSKEY_REFUSED", "that was another passkey")
		return
	}
	wrapped, _ := base64.StdEncoding.DecodeString(req.Wrapped) // checked above
	if err := h.DB.LinkPasskey(c, h.access.Actor(c), id, wrapped); err != nil {
		h.fail(c, "linking a passkey", err)
		return
	}
	done(c)
}
