// Package api answers the browser: every route of the server (routes.go) and
// what happens behind it.
//
// Three rules hold everywhere:
//
//   - Who may do something is decided in one place: whether somebody is let in
//     at all by middleware.Refuse, what they may touch by internal/db, in the
//     same transaction that does it. Handlers check input and write answers.
//   - An action and its entry in the audit log are one transaction, so handlers
//     only record what is not an action: refused attempts, mostly.
//   - A refusal is {"error": text, "code": CODE}. The browser goes by the code
//     and has its own words in every language; the text is for people who use
//     the API by hand.
package api

import (
	"context"
	"encoding/json"
	"errors"
	"io"
	"log"
	"net/http"
	"strconv"
	"sync"
	"time"

	"github.com/gin-gonic/gin"
	"github.com/go-webauthn/webauthn/webauthn"
	"github.com/google/uuid"

	"avikeep/internal/ai/gateway"
	"avikeep/internal/backup"
	"avikeep/internal/blob"
	"avikeep/internal/confidential"
	"avikeep/internal/config"
	"avikeep/internal/db"
	"avikeep/internal/email"
	"avikeep/internal/live"
	"avikeep/internal/middleware"
	"avikeep/internal/monitor"
	"avikeep/internal/security"
	"avikeep/internal/servicestatus"
	"avikeep/internal/setup"
	"avikeep/internal/storage"
)

// Handler holds what the routes work with.
type Handler struct {
	Config *config.Config
	DB     *db.DB
	Blobs  *blob.Store
	Mail   *email.Sender
	Guard  *security.LoginGuard
	// Where says from which place an address is, or "".
	Where func(ip string) string
	// PlacesFile: there is a file on this server to look places up in.
	PlacesFile bool
	// Passkeys is nil on a server that cannot offer them (opened by its IP
	// address).
	Passkeys *webauthn.WebAuthn
	// Setup is open until the first account exists.
	Setup *setup.Gate
	// Room says whether content of this size still fits on the server's disk.
	// nil: nobody watches it.
	Room func(size int64) bool
	// Backups makes them, and brings back what the storage has lost.
	Backups *backup.Service
	// SettingsChanged hears about new settings (Administration → System) right
	// away. It may be nil.
	SettingsChanged func(db.Settings)
	// Status checks what the server depends on.
	Status *servicestatus.Monitor
	// Load and Requests measure the server for Administration.
	Load     *monitor.Sampler
	Requests *monitor.RequestTracker
	// Models are the configured AI services.
	Models *gateway.Holder
	// Version and Started describe this process.
	Version string
	Started time.Time

	access *middleware.Access
	hub    *live.Hub
	office *office
	once   middleware.Throttle // for entries that repeat
	speeds speeds
	turns  turns
	checks auditChecks

	prelogin struct {
		sync.Mutex
		secret string
	}
}

// ── Answers ─────────────────────────────────────────────────────────────────

func refuse(c *gin.Context, status int, code, text string) {
	c.AbortWithStatusJSON(status, gin.H{"error": text, "code": code})
}

func refuseWith(c *gin.Context, status int, code, text string, more gin.H) {
	more["error"], more["code"] = text, code
	c.AbortWithStatusJSON(status, more)
}

// done answers when there is nothing to say.
func done(c *gin.Context) { c.Status(http.StatusNoContent) }

// refusals says how each refusal of the database layer reads. One list, so
// that the same cause always gives the same answer.
var refusals = []struct {
	err    error
	status int
	code   string
	text   string
}{
	{db.ErrNotFound, http.StatusNotFound, "NOT_FOUND", "not found"},
	{db.ErrReadOnly, http.StatusForbidden, "READ_ONLY", "your access does not allow that"},
	{db.ErrNotAllowed, http.StatusForbidden, "NOT_ALLOWED", "that is not allowed"},
	{db.ErrConfirm, http.StatusConflict, "CONFIRM_MISMATCH", "what was typed to confirm is not its name"},
	{db.ErrOwnerOnly, http.StatusForbidden, "OWNER_ONLY", "only an owner may change this"},
	{db.ErrLastOwner, http.StatusConflict, "LAST_OWNER", "the last active owner has to stay"},
	{db.ErrEmailTaken, http.StatusConflict, "EMAIL_TAKEN", "another account has this address"},
	{db.ErrRevisionConflict, http.StatusConflict, "REVISION_CONFLICT", "it was changed somewhere else meanwhile"},
	{db.ErrIDTaken, http.StatusConflict, "ID_TAKEN", "that id is taken"},

	{db.ErrQuota, http.StatusConflict, "QUOTA_EXCEEDED", "there is not enough space left"},
	{db.ErrNameTaken, http.StatusConflict, "NAME_TAKEN", "there is something with this name already"},
	{db.ErrBadName, http.StatusBadRequest, "BAD_NAME", "that is not a valid name"},
	{db.ErrBadPlace, http.StatusConflict, "BAD_PLACE", "it cannot be placed there"},
	{db.ErrFolderGone, http.StatusConflict, "FOLDER_GONE", "the folder it was in no longer exists"},
	{db.ErrTooMany, http.StatusConflict, "TOO_MANY", "too many at once"},
	{db.ErrPersonalClosed, http.StatusForbidden, "PERSONAL_CLOSED", "administrators may not open personal files on this server"},
	{db.ErrPersonalWhole, http.StatusConflict, "PERSONAL_WHOLE", "a personal space cannot be shared as a whole"},
	{db.ErrUploadsOpen, http.StatusConflict, "TOO_MANY_UPLOADS", "too many unfinished uploads"},
	{db.ErrIncomplete, http.StatusConflict, "UPLOAD_INCOMPLETE", "parts of the upload are missing"},
	{db.ErrLinksOff, http.StatusForbidden, "LINKS_OFF", "public links are switched off"},
	{db.ErrLinkPassword, http.StatusConflict, "LINK_NEEDS_PASSWORD", "public links need a password here"},
	{db.ErrLinkTooLong, http.StatusConflict, "LINK_TOO_LONG", "the link would last longer than allowed"},

	{db.ErrCodeUsed, http.StatusConflict, "TOTP_ALREADY_USED", "that code was used already, wait for the next one"},
	{db.ErrAccountChanged, http.StatusConflict, "ACCOUNT_CHANGED", "the account changed meanwhile; nothing was changed"},
	{db.ErrAccountKeyMismatch, http.StatusConflict, "KEY_MISMATCH", "that is not this account's key; nothing was changed"},
	{db.ErrNoAccountKey, http.StatusConflict, "NO_ACCOUNT_KEY", "this account has no key yet; nothing was changed"},

	{db.ErrNoVault, http.StatusConflict, "NO_VAULT", "there is no vault yet"},
	{db.ErrVaultExists, http.StatusConflict, "VAULT_EXISTS", "there is a vault already"},
	{db.ErrVaultGrant, http.StatusForbidden, "GRANT_INVALID", "enter your password again first"},
	{db.ErrVaultNotFresh, http.StatusForbidden, "UNLOCK_NOT_FRESH", "enter your PIN again first"},
	{db.ErrNoSecondFactor, http.StatusConflict, "TWO_FACTOR_NOT_ON", "switch two-factor authentication on first"},
	{db.ErrVaultStale, http.StatusConflict, "VAULT_STALE", "the vault was changed somewhere else first, load it again"},
	{db.ErrVaultMismatch, http.StatusConflict, "VAULT_MISMATCH", "the vault is not what this page expected, load it again"},
	{db.ErrVaultFull, http.StatusConflict, "VAULT_FULL", "there is no room for more in the vault"},
	{confidential.ErrInvalid, http.StatusBadRequest, "STATEMENT_INVALID", "the statement about who is in the space is not valid"},
	{db.ErrMemberKeys, http.StatusConflict, "MEMBER_KEYS", "somebody has other keys by now, or no vault"},
	{db.ErrMembersGone, http.StatusConflict, "MEMBERS_CHANGED", "somebody left the space meanwhile, load it again"},
	{db.ErrLastManager, http.StatusConflict, "LAST_MANAGER", "a space needs a manager"},

	{db.ErrGrantExists, http.StatusConflict, "ALREADY_SHARED", "they have this document already"},
	{db.ErrStaleKey, http.StatusConflict, "EPOCH_STALE", "there is a new key by now, load it again"},
	{db.ErrNewRecipient, http.StatusConflict, "ROTATION_NEW_RECIPIENT", "a new key goes to people who have the document already, with the same roles"},
	{db.ErrInvitationUsed, http.StatusGone, "INVITE_UNUSABLE", "this invitation was used, withdrawn or is too old"},
	{db.ErrInvitationOther, http.StatusForbidden, "INVITE_WRONG_ACCOUNT", "this invitation is for somebody else"},
	{db.ErrTooManyInvitations, http.StatusConflict, "TOO_MANY_INVITES", "too many invitations are open"},
	{db.ErrNotCollaborative, http.StatusConflict, "NOT_COLLABORATIVE", "the document is not in the Office editor"},
	{db.ErrAlreadyCollaborative, http.StatusConflict, "ALREADY_COLLABORATIVE", "the document is in the Office editor"},

	{storage.ErrFull, http.StatusInsufficientStorage, "DISK_FULL", "the server is running out of disk space"},
	{blob.ErrDamaged, http.StatusInternalServerError, "CONTENT_DAMAGED", "the stored content is damaged"},
}

// fail answers for an error. What is not a refusal is written to the log, with
// the words in doing, and the person learns only that it did not work.
func (h *Handler) fail(c *gin.Context, doing string, err error) {
	for _, r := range refusals {
		if errors.Is(err, r.err) {
			if r.status >= 500 {
				log.Printf("[api] %s: %v", doing, err)
			}
			refuse(c, r.status, r.code, r.text)
			return
		}
	}
	if errors.Is(err, context.Canceled) && c.Request.Context().Err() != nil {
		c.Abort() // the browser left; nobody reads an answer
		return
	}
	log.Printf("[api] %s: %v", doing, err)
	refuse(c, http.StatusInternalServerError, "SERVER_ERROR", "that did not work, try again")
}

// ── Input ───────────────────────────────────────────────────────────────────

// read takes the request's JSON, or answers and returns false.
func read(c *gin.Context, into any) bool {
	dec := json.NewDecoder(c.Request.Body)
	err := dec.Decode(into)
	if err == nil {
		_, err = dec.Token() // exactly one value
		if err == io.EOF {
			return true
		}
	}
	var tooLarge *http.MaxBytesError
	if errors.As(err, &tooLarge) {
		refuse(c, http.StatusRequestEntityTooLarge, "TOO_LARGE", "the request is too large")
		return false
	}
	invalid(c, "invalid request")
	return false
}

func invalid(c *gin.Context, text string) { refuse(c, http.StatusBadRequest, "INVALID_REQUEST", text) }

// pathID reads an id out of the address, or answers 404 and returns false: an
// id that is none names nothing.
func pathID(c *gin.Context, name string) (uuid.UUID, bool) {
	id, err := uuid.Parse(c.Param(name))
	if err != nil {
		h404(c)
		return uuid.Nil, false
	}
	return id, true
}

func h404(c *gin.Context) { refuse(c, http.StatusNotFound, "NOT_FOUND", "not found") }

// queryID reads an optional id from the query, or answers and returns false.
func queryID(c *gin.Context, name string) (*uuid.UUID, bool) {
	raw := c.Query(name)
	if raw == "" {
		return nil, true
	}
	id, err := uuid.Parse(raw)
	if err != nil {
		invalid(c, name+" is not an id")
		return nil, false
	}
	return &id, true
}

// page reads limit and offset. Whatever cannot be read becomes the default.
func page(c *gin.Context, usual, most int) (limit, offset int) {
	limit, _ = strconv.Atoi(c.Query("limit"))
	if limit < 1 {
		limit = usual
	}
	offset, _ = strconv.Atoi(c.Query("offset"))
	return min(limit, most), min(max(offset, 0), 1_000_000)
}

// queryDate reads an optional moment (RFC 3339) from the query.
func queryDate(c *gin.Context, name string) (*time.Time, bool) {
	raw := c.Query(name)
	if raw == "" {
		return nil, true
	}
	t, err := time.Parse(time.RFC3339, raw)
	if err != nil {
		invalid(c, name+" is not a date")
		return nil, false
	}
	return &t, true
}

// list makes sure that an empty list is [] and not null.
func list[T any](l []T) []T {
	if l == nil {
		return []T{}
	}
	return l
}

func seconds(d time.Duration) int { return max(1, int((d+time.Second-1)/time.Second)) }
