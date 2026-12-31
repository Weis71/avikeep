package api

import (
	"errors"
	"log"
	"net/http"
	"strconv"
	"strings"
	"time"

	"github.com/gin-gonic/gin"
	"github.com/google/uuid"

	"avikeep/internal/auth"
	"avikeep/internal/db"
	"avikeep/internal/email"
	"avikeep/internal/middleware"
	"avikeep/internal/ratelimit"
)

// ─── Changing one's own address ─────────────────────────────────────────────
//
// A new address does not replace the account's address: it waits until the code
// sent there is entered (db/email_change.go). Meanwhile the person signs in as
// before, nothing is closed to them, and they can correct, resend or cancel.
//
// Without a mail service no code can arrive, so an administrator changes the
// address (changePerson). In development the code is in the server's log.

// Codes go to an address the person typed, which may be somebody else's. Both
// limits live in the database, so starting over does not reset them.
var (
	emailCodesPerAddress = ratelimit.Rule{Name: "email_change.address", Rate: 1 / db.EmailChangeResendAfter.Seconds(), Burst: 1}
	emailCodesPerAccount = ratelimit.Rule{Name: "email_change.account", Rate: 10 / (24 * time.Hour).Seconds(), Burst: 10}
)

// emailChangeJSON is what a person sees of the change that waits for a code.
type emailChangeJSON struct {
	NewEmail   string    `json:"new_email"`
	ExpiresAt  time.Time `json:"expires_at"`
	ResendIn   int       `json:"resend_in"`             // seconds until another code may be sent
	CodeInLog  bool      `json:"code_in_log"`           // development: the code is only in this server's log
	SendFailed bool      `json:"send_failed,omitempty"` // the mail service did not take the message
}

func (h *Handler) answerEmailChange(c *gin.Context, ch *db.EmailChange, sendFailed bool) {
	if ch == nil {
		c.JSON(http.StatusOK, gin.H{"email_change": nil})
		return
	}
	left := 0
	if ch.ResendIn > 0 {
		left = seconds(ch.ResendIn)
	}
	c.JSON(http.StatusOK, gin.H{"email_change": emailChangeJSON{
		NewEmail: ch.NewEmail, ExpiresAt: ch.ExpiresAt, ResendIn: left, CodeInLog: !h.Mail.Delivers(), SendFailed: sendFailed,
	}})
}

// waitingEmailChange — GET /api/auth/email-change.
func (h *Handler) waitingEmailChange(c *gin.Context) {
	ch, err := h.DB.GetEmailChange(c, middleware.UserID(c))
	if err != nil {
		h.fail(c, "loading the change of address", err)
		return
	}
	h.answerEmailChange(c, ch, false)
}

// startEmailChange — POST /api/auth/email-change.
func (h *Handler) startEmailChange(c *gin.Context) {
	var req struct {
		Email string `json:"email"`
	}
	if !read(c, &req) {
		return
	}
	s, address := middleware.Signed(c), db.NormalizeEmail(req.Email)
	switch {
	case !db.ValidEmail(address):
		refuse(c, http.StatusBadRequest, "EMAIL_INVALID", "that is not an email address")
		return
	case address == s.Email:
		refuse(c, http.StatusConflict, "EMAIL_SAME", "that is the address of this account already")
		return
	case !h.Mail.Delivers() && h.Config.Production():
		refuse(c, http.StatusConflict, "MAIL_NOT_SET_UP", "this server cannot send mail, ask your administrator to change the address")
		return
	}
	ch, err := h.DB.GetEmailChange(c, s.UserID)
	if err != nil {
		h.fail(c, "loading the change of address", err)
		return
	}
	// Saving the same address once more is not a request for another code.
	if ch != nil && ch.NewEmail == address && ch.CodeUsable {
		h.answerEmailChange(c, ch, false)
		return
	}
	taken, err := h.DB.EmailTaken(c, address, s.UserID)
	if err != nil {
		h.fail(c, "changing an address", err)
		return
	}
	if taken {
		h.fail(c, "", db.ErrEmailTaken)
		return
	}
	h.sendEmailCode(c, address, func(hash string) (bool, error) {
		return true, h.DB.StartEmailChange(c, h.access.Actor(c), address, hash)
	})
}

// resendEmailCode — POST /api/auth/email-change/resend.
func (h *Handler) resendEmailCode(c *gin.Context) {
	ch, err := h.DB.GetEmailChange(c, middleware.UserID(c))
	if err != nil {
		h.fail(c, "loading the change of address", err)
		return
	}
	if ch == nil {
		noEmailChange(c)
		return
	}
	h.sendEmailCode(c, ch.NewEmail, func(hash string) (bool, error) {
		return h.DB.RenewEmailChangeCode(c, middleware.UserID(c), ch.NewEmail, hash)
	})
}

// sendEmailCode makes a code, stores it with store (which says whether a change
// still waits) and sends it.
func (h *Handler) sendEmailCode(c *gin.Context, address string, store func(hash string) (bool, error)) {
	user := middleware.UserID(c)
	if !h.emailCodeAllowed(c, user, address) {
		return
	}
	code := auth.NewEmailCode()
	waits, err := store(auth.HashCode(code))
	if err != nil {
		h.fail(c, "storing a code for a new address", err)
		return
	}
	if !waits {
		noEmailChange(c)
		return
	}
	// Sent before answering: the person waits for this message, so a failure
	// has to be visible now and not as a code that never comes.
	sendErr := h.Mail.Send(c, email.AddressCode(address, code))
	if sendErr != nil {
		log.Printf("[mail] could not send the code for a new address of %s: %v", user, sendErr)
	}
	ch, err := h.DB.GetEmailChange(c, user)
	if err != nil {
		h.fail(c, "loading the change of address", err)
		return
	}
	if ch == nil { // cancelled while the message was on its way
		noEmailChange(c)
		return
	}
	h.answerEmailChange(c, ch, sendErr != nil)
}

// emailCodeAllowed takes one code out of both budgets, or answers 429.
func (h *Handler) emailCodeAllowed(c *gin.Context, user uuid.UUID, address string) bool {
	limits := h.DB.RateLimitStore()
	for _, l := range []struct {
		rule            ratelimit.Rule
		key, code, text string
	}{
		{emailCodesPerAddress, user.String() + ":" + auth.HashCode(address)[:16], "EMAIL_CHANGE_WAIT", "wait a moment before asking for another code"},
		{emailCodesPerAccount, user.String(), "EMAIL_CHANGE_LIMIT", "too many codes today, try again later"},
	} {
		d, err := limits.Take(c, l.rule, l.key)
		if err != nil {
			h.fail(c, "limiting codes", err)
			return false
		}
		if !d.Allowed {
			c.Header("Retry-After", strconv.Itoa(seconds(d.RetryAfter)))
			refuseWith(c, http.StatusTooManyRequests, l.code, l.text, gin.H{"retry_after": seconds(d.RetryAfter)})
			return false
		}
	}
	return true
}

func noEmailChange(c *gin.Context) {
	refuse(c, http.StatusNotFound, "EMAIL_CHANGE_NONE", "no change of address is waiting")
}

// cancelEmailChange — DELETE /api/auth/email-change. The code in the message is
// worthless from then on.
func (h *Handler) cancelEmailChange(c *gin.Context) {
	if _, err := h.DB.CancelEmailChange(c, h.access.Actor(c)); err != nil {
		h.fail(c, "cancelling a change of address", err)
		return
	}
	done(c)
}

// confirmEmailChange — POST /api/auth/email-change/confirm. Gives the account
// its new address and tells the old one about it.
func (h *Handler) confirmEmailChange(c *gin.Context) {
	var req struct {
		Code string `json:"code"`
	}
	if !read(c, &req) {
		return
	}
	who := h.access.Actor(c)
	before, address, err := h.DB.ConfirmEmailChange(c, who, auth.HashCode(strings.TrimSpace(req.Code)))
	switch {
	case errors.Is(err, db.ErrNoEmailChange):
		noEmailChange(c)
		return
	case errors.Is(err, db.ErrEmailChangeWrongCode):
		// 400 and not 401: that one would tell the browser the session is over.
		refuse(c, http.StatusBadRequest, "EMAIL_CODE_WRONG", "wrong or expired code")
		return
	case err != nil:
		h.fail(c, "confirming a new address", err)
		return
	}
	h.Mail.Queue(email.AddressChanged(before, time.Now()))
	c.JSON(http.StatusOK, gin.H{"email": address})
}
