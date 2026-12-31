package db

import (
	"context"
	"errors"

	"github.com/jackc/pgx/v5"

	"avikeep/internal/company"
)

// Company is the one row that describes whose server this is.
type Company struct {
	Name            string         `json:"name"`
	Policy          company.Policy `json:"policy"`
	Maintenance     bool           `json:"maintenance"`
	MaintenanceNote string         `json:"maintenance_note"`
}

// companyCols fit scanning into (*Company).fields; the row is called c.
const companyCols = `c.name, c.maintenance, c.maintenance_note, c.require_2fa, c.session_idle_minutes, c.ip_allowlist::text[], c.public_links,
	c.link_max_days, c.link_password_required, c.third_party_ai, c.admins_open_personal, c.default_quota_bytes, c.confidential_quota_bytes,
	c.confidential_creators, c.trash_days, c.versions_kept, c.audit_keep_days`

func (c *Company) fields() []any {
	p := &c.Policy
	return []any{&c.Name, &c.Maintenance, &c.MaintenanceNote, &p.Require2FA, &p.SessionIdleMinutes, &p.IPAllowlist, &p.PublicLinks,
		&p.LinkMaxDays, &p.LinkPasswordRequired, &p.ThirdPartyAI, &p.AdminsOpenPersonal, &p.DefaultQuotaBytes, &p.ConfidentialQuotaBytes,
		&p.ConfidentialCreators, &p.TrashDays, &p.VersionsKept, &p.AuditKeepDays}
}

func getCompany(ctx context.Context, q querier) (*Company, error) {
	c := &Company{}
	return c, q.QueryRow(ctx, `SELECT `+companyCols+` FROM company c`).Scan(c.fields()...)
}

// GetCompany returns the company's name and rules.
func (d *DB) GetCompany(ctx context.Context) (*Company, error) { return getCompany(ctx, d.Pool) }

// ErrOwnerOnly: the change is reserved to owners.
var ErrOwnerOnly = errors.New("only an owner may change this")

// UpdatePolicy replaces the rules. changed lists the settings that differ,
// with their old and new values, as the audit log shows them.
func (d *DB) UpdatePolicy(ctx context.Context, who Actor, p company.Policy) (changed map[string]any, err error) {
	err = d.tx(ctx, func(tx pgx.Tx) error {
		if _, err := tx.Exec(ctx, `SELECT 1 FROM company FOR UPDATE`); err != nil {
			return err
		}
		old, err := getCompany(ctx, tx)
		if err != nil {
			return err
		}
		changed = policyChanges(old.Policy, p)
		if len(changed) == 0 {
			return nil
		}
		// Whether administrators may open personal files is a promise to
		// everybody; an administrator cannot give themselves that right.
		if _, touched := changed["admins_open_personal"]; touched && company.Role(who.Role) != company.Owner {
			return ErrOwnerOnly
		}
		if _, err := tx.Exec(ctx, `
			UPDATE company SET require_2fa = $1, session_idle_minutes = $2, ip_allowlist = $3::text[]::cidr[], public_links = $4,
			       link_max_days = $5, link_password_required = $6, third_party_ai = $7, admins_open_personal = $8, default_quota_bytes = $9,
			       confidential_quota_bytes = $10, confidential_creators = $11, trash_days = $12, versions_kept = $13, audit_keep_days = $14,
			       updated_at = now()`,
			p.Require2FA, p.SessionIdleMinutes, p.IPAllowlist, p.PublicLinks, p.LinkMaxDays, p.LinkPasswordRequired, p.ThirdPartyAI,
			p.AdminsOpenPersonal, p.DefaultQuotaBytes, p.ConfidentialQuotaBytes, p.ConfidentialCreators, p.TrashDays, p.VersionsKept, p.AuditKeepDays); err != nil {
			return err
		}
		if old.Policy.AdminsOpenPersonal && !p.AdminsOpenPersonal {
			// A promise that holds from now on, not when the last visit is over.
			if _, err := tx.Exec(ctx, `
				UPDATE admin_visits SET ended_at = now()
				 WHERE ended_at IS NULL AND space_id IN (SELECT id FROM spaces WHERE owner_id IS NOT NULL)`); err != nil {
				return err
			}
		}
		return d.record(ctx, tx, who, Event{Action: "policy.changed", TargetType: "company", TargetLabel: old.Name, Details: changed})
	})
	return changed, err
}

// RenameCompany changes the name people see.
func (d *DB) RenameCompany(ctx context.Context, who Actor, name string) error {
	return d.tx(ctx, func(tx pgx.Tx) error {
		var old string
		if err := tx.QueryRow(ctx, `SELECT name FROM company FOR UPDATE`).Scan(&old); err != nil {
			return err
		}
		if old == name {
			return nil
		}
		if _, err := tx.Exec(ctx, `UPDATE company SET name = $1, updated_at = now()`, name); err != nil {
			return err
		}
		return d.record(ctx, tx, who, Event{Action: "company.renamed", TargetType: "company", TargetLabel: name, Details: map[string]any{"from": old}})
	})
}

// SetMaintenance closes the server to members, or opens it again.
func (d *DB) SetMaintenance(ctx context.Context, who Actor, on bool, note string) error {
	return d.tx(ctx, func(tx pgx.Tx) error {
		if err := one(tx.Exec(ctx, `UPDATE company SET maintenance = $1, maintenance_note = $2, updated_at = now()`, on, note)); err != nil {
			return err
		}
		return d.record(ctx, tx, who, Event{Action: "maintenance.changed", TargetType: "company", Details: map[string]any{"on": on, "note": note}})
	})
}
