package api

import (
	"context"
	"log"
	"net/http"
	"strings"
	"time"

	"github.com/gin-gonic/gin"
	"github.com/google/uuid"

	"avikeep/internal/company"
	"avikeep/internal/db"
	"avikeep/internal/email"
	"avikeep/internal/middleware"
)

// Kinds of notifications. The browser writes the sentence for each from the
// data that comes with it (frontend/src/components/notifications).
const (
	noticePasswordChanged    = "account.password_changed"
	noticePasswordReset      = "account.password_reset" // data: by (recovery_key | admin)
	noticeRecoveryKeyChanged = "account.recovery_key_changed"
	noticeTwoFactorChanged   = "account.two_factor_changed"
	noticeTwoFactorOff       = "account.two_factor_off"
	noticeTwoFactorReset     = "account.two_factor_reset" // data: by (recovery_key | admin)
	noticePasskeyAdded       = "account.passkey_added"
	noticePasskeyLocked      = "account.passkey_locked"
	noticeConfirmFailures    = "account.confirm_failures" // data: count
	noticeBackupCodeUsed     = "account.backup_code_used" // data: left
	noticeEmailChanged       = "account.email_changed"    // data: by (admin)
	noticeRoleChanged        = "account.role_changed"     // data: role

	noticeVisitStarted = "files.visit_started" // data: administrator, reason, until
	noticeShared       = "files.shared"        // data: by, name, item_id, space_id, role
	noticeSpaceFull    = "files.space_full"    // data: percent, space_id, name
	noticeDocument     = "document.shared"     // data: by, kind, document_id, role

	noticeLinkRequested = "link.approval_requested" // data: by, name
	noticeLinkApproved  = "link.approved"           // data: name
	noticeLinkRejected  = "link.rejected"           // data: name, note
	noticeLinkRemoved   = "link.removed_by_admin"   // data: name

	noticeWrongPINs    = "vault.wrong_pins"   // data: count
	noticePINDisabled  = "vault.pin_disabled" // data: count
	noticePINChanged   = "vault.pin_changed"
	noticePINReset     = "vault.pin_reset"
	noticeVaultCodeOn  = "vault.code_on"
	noticeVaultCodeOff = "vault.code_off"
	noticeVaultDiffers = "vault.differs" // data: problem

	// Confidential spaces: never which one, nobody but its members knows.
	noticeSpaceAdded   = "vault.space_added"   // data: by
	noticeSpaceRemoved = "vault.space_removed" // data: by
	noticeSpaceDeleted = "vault.space_deleted" // data: by
	noticeSpaceRenew   = "vault.space_renew"
	noticeSpaceDiffers = "vault.space_differs" // data: problem

	noticeAlert        = "alert.raised"            // data: category, severity
	noticeBackupKey    = "server.backup_key_shown" // data: by
	noticeNewBackupKey = "server.backup_key_made"  // data: by
)

// notify stores a notification for each person and tells their open tabs. It
// goes on when the request that caused it is over.
func (h *Handler) notify(users []uuid.UUID, kind string, data map[string]any) {
	ctx, cancel := context.WithTimeout(context.Background(), 10*time.Second)
	defer cancel()
	for _, id := range users {
		if err := h.DB.CreateNotification(ctx, id, kind, data); err != nil {
			log.Printf("[notices] %s for %s: %v", kind, id, err)
			continue
		}
		h.hub.Send(id, "notification", nil)
	}
}

// notifyIf does the same, for those whose settings want it.
func (h *Handler) notifyIf(users []uuid.UUID, kind string, data map[string]any, wants func(db.NotificationPreferences) bool) {
	ctx, cancel := context.WithTimeout(context.Background(), 10*time.Second)
	defer cancel()
	var tell []uuid.UUID
	for _, id := range users {
		if p, err := h.DB.GetNotificationPreferences(ctx, id); err != nil || wants(p) {
			tell = append(tell, id)
		}
	}
	h.notify(tell, kind, data)
}

// device is where the request comes from, for a message about it.
func (h *Handler) device(c *gin.Context) email.Device {
	return email.Device{IP: c.ClientIP(), Location: h.Where(c.ClientIP()), UserAgent: c.Request.UserAgent()}
}

// tellOwner tells the owner of an account that something protecting it changed:
// in the app and by mail. Notification settings do not count here, on purpose:
// if it was not them, this is how they find out, and whoever it was could have
// changed those settings first. change is the sentence of the mail.
func (h *Handler) tellOwner(c *gin.Context, u *db.User, kind string, data map[string]any, change string) {
	h.notify([]uuid.UUID{u.ID}, kind, data)
	h.Mail.Queue(email.AccountChange(u.Email, u.FullName, change, h.device(c), time.Now()))
}

// Raise records an alert. Owners and administrators are told when it is new
// and serious; owners get a mail when the server itself is in trouble.
func (h *Handler) Raise(ctx context.Context, ev db.AlertEvent) {
	isNew, err := h.DB.RaiseAlert(ctx, ev)
	if err != nil {
		log.Printf("[alerts] could not record %s: %v", ev.Category, err)
		return
	}
	if !isNew || (ev.Severity != "high" && ev.Severity != "critical") {
		return
	}
	staff, err := h.DB.Administrators(ctx)
	if err != nil {
		log.Printf("[alerts] could not tell anybody about %s: %v", ev.Category, err)
		return
	}
	var ids []uuid.UUID
	for _, u := range staff {
		ids = append(ids, u.ID)
		if text, ok := serverTrouble[ev.Category]; ok && u.Role == company.Owner {
			h.Mail.Queue(email.ServerAlert(u.Email, u.FullName, text.subject, text.text))
		}
	}
	h.notify(ids, noticeAlert, map[string]any{"category": ev.Category, "severity": ev.Severity})
}

// ── Reading notifications ───────────────────────────────────────────────────

func (h *Handler) listNotifications(c *gin.Context) {
	limit, _ := page(c, 50, 200)
	all, err := h.DB.ListNotifications(c, middleware.UserID(c), limit)
	if err != nil {
		h.fail(c, "listing notifications", err)
		return
	}
	unread, err := h.DB.CountUnreadNotifications(c, middleware.UserID(c))
	if err != nil {
		h.fail(c, "counting notifications", err)
		return
	}
	c.JSON(http.StatusOK, gin.H{"notifications": list(all), "unread": unread})
}

func (h *Handler) countNotifications(c *gin.Context) {
	n, err := h.DB.CountUnreadNotifications(c, middleware.UserID(c))
	if err != nil {
		h.fail(c, "counting notifications", err)
		return
	}
	c.JSON(http.StatusOK, gin.H{"unread": n})
}

func (h *Handler) readNotifications(c *gin.Context) {
	var req struct {
		IDs []uuid.UUID `json:"ids"` // none: all of them
	}
	if !read(c, &req) {
		return
	}
	if len(req.IDs) > 200 {
		invalid(c, "at most 200 at once")
		return
	}
	n, err := h.DB.MarkNotificationsRead(c, middleware.UserID(c), req.IDs)
	if err != nil {
		h.fail(c, "marking notifications read", err)
		return
	}
	if n > 0 {
		h.hub.Send(middleware.UserID(c), "notification", nil) // the other tabs
	}
	c.JSON(http.StatusOK, gin.H{"marked": n})
}

func (h *Handler) getNotificationPreferences(c *gin.Context) {
	p, err := h.DB.GetNotificationPreferences(c, middleware.UserID(c))
	if err != nil {
		h.fail(c, "reading the notification settings", err)
		return
	}
	c.JSON(http.StatusOK, p)
}

func (h *Handler) setNotificationPreferences(c *gin.Context) {
	var p db.NotificationPreferences
	if !read(c, &p) {
		return
	}
	if err := h.DB.SetNotificationPreferences(c, middleware.UserID(c), p); err != nil {
		h.fail(c, "storing the notification settings", err)
		return
	}
	c.JSON(http.StatusOK, p)
}

// ── Announcements ───────────────────────────────────────────────────────────

func (h *Handler) shownAnnouncements(c *gin.Context) { h.announcements(c, true) }
func (h *Handler) allAnnouncements(c *gin.Context)   { h.announcements(c, false) }

func (h *Handler) announcements(c *gin.Context, shown bool) {
	all, err := h.DB.ListAnnouncements(c, shown)
	if err != nil {
		h.fail(c, "listing announcements", err)
		return
	}
	c.JSON(http.StatusOK, gin.H{"announcements": list(all)})
}

func (h *Handler) createAnnouncement(c *gin.Context) {
	var req struct {
		Title     string     `json:"title"`
		Body      string     `json:"body"`
		ExpiresAt *time.Time `json:"expires_at"`
	}
	if !read(c, &req) {
		return
	}
	req.Title, req.Body = strings.TrimSpace(req.Title), strings.TrimSpace(req.Body)
	if req.Title == "" || len([]rune(req.Title)) > 200 || req.Body == "" || len([]rune(req.Body)) > 5000 {
		invalid(c, "a title of at most 200 characters and a text of at most 5000 are needed")
		return
	}
	if req.ExpiresAt != nil && !req.ExpiresAt.After(time.Now()) {
		invalid(c, "expires_at is in the past")
		return
	}
	a, err := h.DB.CreateAnnouncement(c, h.access.Actor(c), req.Title, req.Body, req.ExpiresAt)
	if err != nil {
		h.fail(c, "creating an announcement", err)
		return
	}
	c.JSON(http.StatusCreated, a)
}

func (h *Handler) withdrawAnnouncement(c *gin.Context) {
	id, ok := pathID(c, "id")
	if !ok {
		return
	}
	if err := h.DB.WithdrawAnnouncement(c, h.access.Actor(c), id); err != nil {
		h.fail(c, "withdrawing an announcement", err)
		return
	}
	done(c)
}
