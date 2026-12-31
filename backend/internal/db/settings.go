package db

import (
	"context"
	"encoding/json"
	"errors"
	"reflect"
	"strconv"
	"time"

	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"

	"avikeep/internal/company"
)

// Settings are how owners run the server. Unlike the policy they are not
// rules for people.
type Settings struct {
	// Geolocation shows the approximate place of sign-ins, from a file on
	// this server; no address is ever sent anywhere.
	Geolocation bool `json:"geolocation"`

	BackupsOn     bool `json:"backups_on"`
	BackupHour    int  `json:"backup_hour"` // 0–23, UTC
	BackupDaily   int  `json:"backup_daily"`
	BackupWeekly  int  `json:"backup_weekly"`
	BackupMonthly int  `json:"backup_monthly"`
}

func defaultSettings() Settings {
	return Settings{Geolocation: true, BackupsOn: true, BackupHour: 2, BackupDaily: 7, BackupWeekly: 4, BackupMonthly: 12}
}

// ErrSetting: a value is out of range.
var ErrSetting = errors.New("a setting is out of range")

func (s Settings) check() error {
	in := func(v, lo, hi int) bool { return v >= lo && v <= hi }
	if !in(s.BackupHour, 0, 23) || !in(s.BackupDaily, 1, 365) || !in(s.BackupWeekly, 0, 260) || !in(s.BackupMonthly, 0, 120) {
		return ErrSetting
	}
	return nil
}

// each walks over the settings by the names of their JSON fields.
func (s *Settings) each(f func(key string, v reflect.Value)) {
	v := reflect.ValueOf(s).Elem()
	for i := range v.NumField() {
		f(v.Type().Field(i).Tag.Get("json"), v.Field(i))
	}
}

func getSettings(ctx context.Context, q querier) (*Settings, error) {
	rows, err := q.Query(ctx, `SELECT key, value FROM settings`)
	if err != nil {
		return nil, err
	}
	stored := map[string]string{}
	var key, value string
	if _, err := pgx.ForEachRow(rows, []any{&key, &value}, func() error { stored[key] = value; return nil }); err != nil {
		return nil, err
	}
	s := defaultSettings()
	s.each(func(key string, v reflect.Value) {
		raw, ok := stored[key]
		if !ok {
			return
		}
		switch v.Kind() {
		case reflect.Bool:
			if b, err := strconv.ParseBool(raw); err == nil {
				v.SetBool(b)
			}
		case reflect.Int:
			if n, err := strconv.Atoi(raw); err == nil {
				v.SetInt(int64(n))
			}
		}
	})
	return &s, nil
}

// GetSettings returns the settings, with defaults for what was never set.
func (d *DB) GetSettings(ctx context.Context) (*Settings, error) { return getSettings(ctx, d.Pool) }

// UpdateSettings stores every setting that differs.
func (d *DB) UpdateSettings(ctx context.Context, who Actor, s Settings) error {
	if err := s.check(); err != nil {
		return err
	}
	return d.tx(ctx, func(tx pgx.Tx) error {
		if _, err := tx.Exec(ctx, `LOCK TABLE settings IN EXCLUSIVE MODE`); err != nil {
			return err
		}
		old, err := getSettings(ctx, tx)
		if err != nil {
			return err
		}
		before := map[string]any{}
		old.each(func(key string, v reflect.Value) { before[key] = v.Interface() })
		changed := map[string]any{}
		s.each(func(key string, v reflect.Value) {
			if before[key] != v.Interface() {
				changed[key] = map[string]any{"from": before[key], "to": v.Interface()}
			}
		})
		if len(changed) == 0 {
			return nil
		}
		for key, c := range changed {
			b, _ := json.Marshal(c.(map[string]any)["to"])
			if _, err := tx.Exec(ctx, `
				INSERT INTO settings (key, value, updated_by) VALUES ($1, $2, $3)
				ON CONFLICT (key) DO UPDATE SET value = $2, updated_by = $3, updated_at = now()`, key, string(b), nullID(who.ID)); err != nil {
				return err
			}
		}
		return d.record(ctx, tx, who, Event{Action: "settings.changed", Details: changed})
	})
}

func nullID(id uuid.UUID) *uuid.UUID {
	if id == uuid.Nil {
		return nil
	}
	return &id
}

// policyChanges compares two policies field by field.
func policyChanges(old, now company.Policy) map[string]any {
	fields := func(p company.Policy) map[string]any {
		b, _ := json.Marshal(p)
		out := map[string]any{}
		_ = json.Unmarshal(b, &out)
		return out
	}
	a, b, out := fields(old), fields(now), map[string]any{}
	for key, v := range b {
		if !reflect.DeepEqual(a[key], v) {
			out[key] = map[string]any{"from": a[key], "to": v}
		}
	}
	return out
}

// seconds is a duration the way make_interval(secs => …) wants it.
func seconds(d time.Duration) float64 { return d.Seconds() }
