package db

import (
	"context"
	"encoding/json"
	"errors"
	"time"

	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"
)

// Notification is one message inside the app. Data holds identifiers and
// short labels; the browser writes the sentence in the reader's language.
type Notification struct {
	ID        uuid.UUID       `json:"id"`
	Kind      string          `json:"kind"`
	Data      json.RawMessage `json:"data"`
	ReadAt    *time.Time      `json:"read_at"`
	CreatedAt time.Time       `json:"created_at"`
}

// notificationsKept is how many a person keeps; older ones make room.
const notificationsKept = 200

// CreateNotification stores a notification.
func (d *DB) CreateNotification(ctx context.Context, user uuid.UUID, kind string, data map[string]any) error {
	if data == nil {
		data = map[string]any{}
	}
	raw, err := json.Marshal(data)
	if err != nil {
		return err
	}
	_, err = d.Pool.Exec(ctx, `
		WITH added AS (INSERT INTO notifications (user_id, kind, data) VALUES ($1, $2, $3))
		DELETE FROM notifications
		 WHERE id IN (SELECT id FROM notifications WHERE user_id = $1 ORDER BY created_at DESC, id OFFSET $4)`,
		user, kind, raw, notificationsKept-1)
	return err
}

// ListNotifications returns a person's notifications, the newest first.
func (d *DB) ListNotifications(ctx context.Context, user uuid.UUID, limit int) ([]Notification, error) {
	return many[Notification](ctx, d.Pool, `
		SELECT id, kind, data, read_at, created_at FROM notifications WHERE user_id = $1 ORDER BY created_at DESC, id LIMIT $2`, user, limit)
}

// CountUnreadNotifications counts what the person has not read.
func (d *DB) CountUnreadNotifications(ctx context.Context, user uuid.UUID) (n int, err error) {
	err = d.Pool.QueryRow(ctx, `SELECT count(*) FROM notifications WHERE user_id = $1 AND read_at IS NULL`, user).Scan(&n)
	return n, err
}

// MarkNotificationsRead marks these notifications read, or all of the
// person's when there are no ids.
func (d *DB) MarkNotificationsRead(ctx context.Context, user uuid.UUID, ids []uuid.UUID) (int64, error) {
	tag, err := d.Pool.Exec(ctx, `
		UPDATE notifications SET read_at = now() WHERE user_id = $1 AND read_at IS NULL AND (cardinality($2::uuid[]) = 0 OR id = ANY ($2))`,
		user, append([]uuid.UUID{}, ids...))
	return tag.RowsAffected(), err
}

// ── What a person wants to hear about ───────────────────────────────────────

// NotificationPreferences says which messages a person wants. What protects the
// account or the Vault (a password, a second factor, a PIN) and administrators
// opening files are not among them: those messages always come.
type NotificationPreferences struct {
	LoginAlerts   bool `json:"login_alerts"`   // a sign-in from a new device, by email
	ShareAlerts   bool `json:"share_alerts"`   // somebody shared something
	StorageAlerts bool `json:"storage_alerts"` // the space is nearly full
}

// GetNotificationPreferences returns them, or what a new account has.
func (d *DB) GetNotificationPreferences(ctx context.Context, user uuid.UUID) (NotificationPreferences, error) {
	p, err := single[NotificationPreferences](ctx, d.Pool, `
		SELECT login_alerts, share_alerts, storage_alerts FROM notification_preferences WHERE user_id = $1`, user)
	if errors.Is(err, ErrNotFound) {
		return NotificationPreferences{LoginAlerts: true, ShareAlerts: true, StorageAlerts: true}, nil
	}
	if err != nil {
		return NotificationPreferences{}, err
	}
	return *p, nil
}

// SetNotificationPreferences stores all of them.
func (d *DB) SetNotificationPreferences(ctx context.Context, user uuid.UUID, p NotificationPreferences) error {
	_, err := d.Pool.Exec(ctx, `
		INSERT INTO notification_preferences (user_id, login_alerts, share_alerts, storage_alerts) VALUES ($1, $2, $3, $4)
		ON CONFLICT (user_id) DO UPDATE SET login_alerts = $2, share_alerts = $3, storage_alerts = $4, updated_at = now()`,
		user, p.LoginAlerts, p.ShareAlerts, p.StorageAlerts)
	return err
}

// UserPreferences is how dates and times are shown. "auto" always means what
// the browser says; the values are checked by the API and by the database.
type UserPreferences struct {
	Timezone     string `json:"timezone"`
	LocaleRegion string `json:"locale_region"`
	TimeFormat   string `json:"time_format"`
	DateFormat   string `json:"date_format"`
	WeekStart    string `json:"week_start"`
}

// GetUserPreferences returns a person's preferences, or "auto" for all.
func (d *DB) GetUserPreferences(ctx context.Context, user uuid.UUID) (UserPreferences, error) {
	p, err := single[UserPreferences](ctx, d.Pool, `SELECT timezone, locale_region, time_format, date_format, week_start FROM user_preferences WHERE user_id = $1`, user)
	if errors.Is(err, ErrNotFound) {
		return UserPreferences{"auto", "auto", "auto", "auto", "auto"}, nil
	}
	if err != nil {
		return UserPreferences{}, err
	}
	return *p, nil
}

// SetUserPreferences stores all of them.
func (d *DB) SetUserPreferences(ctx context.Context, user uuid.UUID, p UserPreferences) error {
	_, err := d.Pool.Exec(ctx, `
		INSERT INTO user_preferences (user_id, timezone, locale_region, time_format, date_format, week_start) VALUES ($1, $2, $3, $4, $5, $6)
		ON CONFLICT (user_id) DO UPDATE SET timezone = $2, locale_region = $3, time_format = $4, date_format = $5, week_start = $6, updated_at = now()`,
		user, p.Timezone, p.LocaleRegion, p.TimeFormat, p.DateFormat, p.WeekStart)
	return err
}

// ── Messages of administrators to everybody ─────────────────────────────────

// Announcement is a message every signed-in person sees.
type Announcement struct {
	ID        uuid.UUID  `json:"id"`
	Title     string     `json:"title"`
	Body      string     `json:"body"`
	Active    bool       `json:"active"`
	CreatedAt time.Time  `json:"created_at"`
	ExpiresAt *time.Time `json:"expires_at,omitempty"`
}

// CreateAnnouncement publishes a message.
func (d *DB) CreateAnnouncement(ctx context.Context, who Actor, title, body string, expires *time.Time) (*Announcement, error) {
	var a *Announcement
	err := d.tx(ctx, func(tx pgx.Tx) (err error) {
		a, err = single[Announcement](ctx, tx, `
			INSERT INTO announcements (title, body, created_by, expires_at) VALUES ($1, $2, $3, $4)
			RETURNING id, title, body, active, created_at, expires_at`, title, body, nullID(who.ID), expires)
		if err != nil {
			return err
		}
		return d.record(ctx, tx, who, Event{Action: "announcement.created", TargetType: "announcement", TargetID: a.ID.String(), TargetLabel: title})
	})
	return a, err
}

// ListAnnouncements returns every message, or only the ones shown right now.
func (d *DB) ListAnnouncements(ctx context.Context, shown bool) ([]Announcement, error) {
	return many[Announcement](ctx, d.Pool, `
		SELECT id, title, body, active, created_at, expires_at FROM announcements
		 WHERE NOT $1 OR (active AND (expires_at IS NULL OR expires_at > now())) ORDER BY created_at DESC, id LIMIT 200`, shown)
}

// WithdrawAnnouncement stops showing a message.
func (d *DB) WithdrawAnnouncement(ctx context.Context, who Actor, id uuid.UUID) error {
	return d.tx(ctx, func(tx pgx.Tx) error {
		var title string
		if err := tx.QueryRow(ctx, `UPDATE announcements SET active = false WHERE id = $1 AND active RETURNING title`, id).Scan(&title); err != nil {
			return notFound(err)
		}
		return d.record(ctx, tx, who, Event{Action: "announcement.removed", TargetType: "announcement", TargetID: id.String(), TargetLabel: title})
	})
}
