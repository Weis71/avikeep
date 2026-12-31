package db

import (
	"context"
	"errors"
	"net/mail"
	"strings"
	"time"

	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"

	"avikeep/internal/company"
	"avikeep/internal/keyring"
)

// Account states.
const (
	Active    = "active"
	Suspended = "suspended"
)

// User is a person's account, without anything that signs them in.
type User struct {
	ID                 uuid.UUID
	Email              string
	FullName           string
	Role               company.Role
	Status             string
	StatusReason       string
	DownloadLimit      *int64 // bytes per second
	CreatedAt          time.Time
	MustChangePassword bool
	PasswordExpiresAt  *time.Time
	RecoveryKeySetAt   *time.Time
	KeyLocked          bool // an administrator's reset locked the account key
	TOTPEnabled        bool
	LastActive         *time.Time // nil: never signed in
	AvatarAt           *time.Time
}

const userCols = `u.id, u.email, u.full_name, u.role, u.status, COALESCE(u.status_reason, ''), u.download_limit, u.created_at,
	u.must_change_password, u.password_expires_at, u.recovery_key_set_at, u.locked_master_key IS NOT NULL, u.totp_enabled, u.last_active_at,
	(SELECT a.updated_at FROM avatars a WHERE a.user_id = u.id)`

func (u *User) fields() []any {
	return []any{&u.ID, &u.Email, &u.FullName, &u.Role, &u.Status, &u.StatusReason, &u.DownloadLimit, &u.CreatedAt,
		&u.MustChangePassword, &u.PasswordExpiresAt, &u.RecoveryKeySetAt, &u.KeyLocked, &u.TOTPEnabled, &u.LastActive, &u.AvatarAt}
}

func getUser(ctx context.Context, q querier, where string, arg any) (*User, error) {
	u := &User{}
	return u, notFound(q.QueryRow(ctx, `SELECT `+userCols+` FROM users u WHERE `+where, arg).Scan(u.fields()...))
}

// GetUser returns an account.
func (d *DB) GetUser(ctx context.Context, id uuid.UUID) (*User, error) {
	return getUser(ctx, d.Pool, `u.id = $1`, id)
}

// GetUserByEmail returns an account by its address.
func (d *DB) GetUserByEmail(ctx context.Context, email string) (*User, error) {
	return getUser(ctx, d.Pool, `u.email = $1`, NormalizeEmail(email))
}

// NormalizeEmail is the form in which addresses are stored and compared.
func NormalizeEmail(s string) string { return strings.ToLower(strings.TrimSpace(s)) }

// ValidEmail reports whether s is one address and nothing more: "Name <a@b>"
// is not.
func ValidEmail(s string) bool {
	parsed, err := mail.ParseAddress(s)
	return err == nil && parsed.Address == s && len(s) <= 254
}

// Password is a password the way the server knows it. The browser derives a
// sign-in key from the password, with this salt and this many rounds, and
// Hash is argon2id of that key.
type Password struct {
	Hash       string
	Salt       string
	Iterations int
}

// SignIn is what a sign-in is checked against.
type SignIn struct {
	User
	Password   Password
	WrappedKey string // the account key sealed under the password, or ""
	KeyCheck   string // recognizes the account key without revealing it, or ""
	TOTPSecret string
	HasPasskey bool
}

// GetSignIn returns it by address.
func (d *DB) GetSignIn(ctx context.Context, email string) (*SignIn, error) {
	return d.signIn(ctx, `u.email = $1`, NormalizeEmail(email))
}

// GetSignInByID returns it for somebody already known, by a passkey for
// example.
func (d *DB) GetSignInByID(ctx context.Context, id uuid.UUID) (*SignIn, error) {
	return d.signIn(ctx, `u.id = $1`, id)
}

func (d *DB) signIn(ctx context.Context, where string, arg any) (*SignIn, error) {
	s := &SignIn{}
	var sealed string
	err := d.Pool.QueryRow(ctx, `SELECT `+userCols+`, u.password_hash, u.password_salt, u.password_iterations,
		COALESCE(u.password_wrapped_master_key, ''), COALESCE(u.master_key_check, ''), CASE WHEN u.totp_enabled THEN u.totp_secret ELSE '' END,
		EXISTS (SELECT 1 FROM webauthn_credentials c WHERE c.user_id = u.id) FROM users u WHERE `+where, arg).
		Scan(append(s.fields(), &s.Password.Hash, &s.Password.Salt, &s.Password.Iterations, &s.WrappedKey, &s.KeyCheck, &sealed, &s.HasPasskey)...)
	if err != nil {
		return nil, notFound(err)
	}
	if sealed != "" {
		secret, err := d.Ring.Open(keyring.Secrets, sealed, bindTOTP(s.ID.String())...)
		if err != nil {
			return nil, err
		}
		s.TOTPSecret = string(secret)
	}
	return s, nil
}

// ErrEmailTaken: another account has the address.
var ErrEmailTaken = errors.New("another account has this address")

// NewPerson is an account an administrator makes. The first password was made
// in the administrator's browser and works for PasswordTTL.
type NewPerson struct {
	Email       string
	FullName    string
	Role        company.Role
	Password    Password
	PasswordTTL time.Duration
	Quota       *int64 // nil: the company's default
	NoQuota     bool   // no limit, whatever the default is
	Groups      []uuid.UUID
}

// CreatePerson makes the account, its personal space and its group
// memberships, all or nothing.
func (d *DB) CreatePerson(ctx context.Context, who Actor, n NewPerson) (*User, error) {
	if !company.Role(who.Role).CanGive(n.Role) {
		return nil, ErrNotAllowed
	}
	var u *User
	err := d.tx(ctx, func(tx pgx.Tx) error {
		var id uuid.UUID
		err := tx.QueryRow(ctx, `
			INSERT INTO users (email, full_name, role, password_hash, password_salt, password_iterations, must_change_password, password_expires_at)
			VALUES ($1, $2, $3, $4, $5, $6, true, now() + make_interval(secs => $7)) RETURNING id`,
			NormalizeEmail(n.Email), n.FullName, n.Role, n.Password.Hash, n.Password.Salt, n.Password.Iterations, n.PasswordTTL.Seconds()).Scan(&id)
		if violates(err, "") {
			return ErrEmailTaken
		}
		if err != nil {
			return err
		}
		if err := createPersonalSpace(ctx, tx, id, n.Quota, n.NoQuota); err != nil {
			return err
		}
		if len(n.Groups) > 0 {
			tag, err := tx.Exec(ctx, `INSERT INTO group_members (group_id, user_id) SELECT g.id, $1 FROM groups g WHERE g.id = ANY ($2)`, id, n.Groups)
			if err != nil {
				return err
			}
			if int(tag.RowsAffected()) != len(n.Groups) {
				return ErrNotFound
			}
		}
		if u, err = getUser(ctx, tx, `u.id = $1`, id); err != nil {
			return err
		}
		return d.record(ctx, tx, who, personEvent("person.created", u, map[string]any{"role": n.Role, "groups": len(n.Groups)}))
	})
	if err != nil {
		return nil, err
	}
	return u, nil
}

func createPersonalSpace(ctx context.Context, tx pgx.Tx, user uuid.UUID, quota *int64, noQuota bool) error {
	_, err := tx.Exec(ctx, `
		INSERT INTO spaces (kind, owner_id, quota_bytes)
		SELECT 'personal', $1, CASE WHEN $3 THEN NULL ELSE COALESCE($2, default_quota_bytes) END FROM company`, user, quota, noQuota)
	return err
}

func personEvent(action string, u *User, details map[string]any) Event {
	return Event{Action: action, TargetType: "person", TargetID: u.ID.String(), TargetLabel: u.Email, Details: details}
}

var (
	// ErrNotAllowed: the person asking may not do this to that person.
	ErrNotAllowed = errors.New("not allowed")
	// ErrLastOwner: the server would be left without an active owner.
	ErrLastOwner = errors.New("the last active owner has to stay")
)

// managed locks an account and checks that who may administer it. Nobody
// administers their own account this way.
func managed(ctx context.Context, tx pgx.Tx, who Actor, id uuid.UUID) (*User, error) {
	if who.ID == id {
		return nil, ErrNotAllowed
	}
	if _, err := tx.Exec(ctx, `SELECT 1 FROM users WHERE id = $1 FOR NO KEY UPDATE`, id); err != nil {
		return nil, err
	}
	u, err := getUser(ctx, tx, `u.id = $1`, id)
	if err != nil {
		return nil, err
	}
	if !company.Role(who.Role).CanManage(u.Role) {
		return nil, ErrNotAllowed
	}
	return u, nil
}

// manage runs a change to somebody's account as an administrator.
func (d *DB) manage(ctx context.Context, who Actor, id uuid.UUID, change func(pgx.Tx, *User) (Event, error)) error {
	err := d.tx(ctx, func(tx pgx.Tx) error {
		u, err := managed(ctx, tx, who, id)
		if err != nil {
			return err
		}
		ev, err := change(tx, u)
		if err != nil || ev.Action == "" {
			return err
		}
		return d.record(ctx, tx, who, ev)
	})
	if raised(err, "AK001") {
		return ErrLastOwner
	}
	return err
}

// SetRole gives a person another role. Their open sessions end: the new role
// starts with a new sign-in.
func (d *DB) SetRole(ctx context.Context, who Actor, id uuid.UUID, role company.Role) error {
	return d.manage(ctx, who, id, func(tx pgx.Tx, u *User) (Event, error) {
		if !company.Role(who.Role).CanGive(role) {
			return Event{}, ErrNotAllowed
		}
		if u.Role == role {
			return Event{}, nil
		}
		if _, err := tx.Exec(ctx, `UPDATE users SET role = $2, updated_at = now() WHERE id = $1`, id, role); err != nil {
			return Event{}, err
		}
		return personEvent("person.role_changed", u, map[string]any{"from": u.Role, "to": role}), endSessions(ctx, tx, id, uuid.Nil)
	})
}

// StepDown is an owner giving up their own role.
func (d *DB) StepDown(ctx context.Context, who Actor, role company.Role) error {
	err := d.tx(ctx, func(tx pgx.Tx) error {
		if _, err := tx.Exec(ctx, `UPDATE users SET role = $2, updated_at = now() WHERE id = $1 AND role = 'owner'`, who.ID, role); err != nil {
			return err
		}
		return d.record(ctx, tx, who, Event{Action: "person.role_changed", TargetType: "person", TargetID: who.ID.String(), TargetLabel: who.Email,
			Details: map[string]any{"from": company.Owner, "to": role}})
	})
	if raised(err, "AK001") {
		return ErrLastOwner
	}
	return err
}

// PersonChange is what an administrator may change besides role and state.
// Nil fields stay as they are.
type PersonChange struct {
	FullName      *string
	Email         *string // takes effect at once; the person signs in with it from now on
	Quota         **int64 // of the personal space; points to nil for no limit
	DownloadLimit **int64
}

// ChangePerson applies it.
func (d *DB) ChangePerson(ctx context.Context, who Actor, id uuid.UUID, c PersonChange) error {
	return d.manage(ctx, who, id, func(tx pgx.Tx, u *User) (Event, error) {
		details := map[string]any{}
		if c.FullName != nil && *c.FullName != u.FullName {
			details["name"] = map[string]any{"from": u.FullName, "to": *c.FullName}
			if _, err := tx.Exec(ctx, `UPDATE users SET full_name = $2, updated_at = now() WHERE id = $1`, id, *c.FullName); err != nil {
				return Event{}, err
			}
		}
		if c.Email != nil && NormalizeEmail(*c.Email) != u.Email {
			email := NormalizeEmail(*c.Email)
			details["email"] = map[string]any{"from": u.Email, "to": email}
			if _, err := tx.Exec(ctx, `UPDATE users SET email = $2, updated_at = now() WHERE id = $1`, id, email); violates(err, "") {
				return Event{}, ErrEmailTaken
			} else if err != nil {
				return Event{}, err
			}
			if _, err := tx.Exec(ctx, `DELETE FROM email_changes WHERE user_id = $1`, id); err != nil {
				return Event{}, err
			}
		}
		if c.DownloadLimit != nil {
			details["download_limit"] = *c.DownloadLimit
			if _, err := tx.Exec(ctx, `UPDATE users SET download_limit = $2, updated_at = now() WHERE id = $1`, id, *c.DownloadLimit); err != nil {
				return Event{}, err
			}
		}
		if c.Quota != nil {
			details["quota"] = *c.Quota
			if _, err := tx.Exec(ctx, `UPDATE spaces SET quota_bytes = $2, updated_at = now() WHERE owner_id = $1`, id, *c.Quota); err != nil {
				return Event{}, err
			}
		}
		if len(details) == 0 {
			return Event{}, nil
		}
		return personEvent("person.changed", u, details), nil
	})
}

// SuspendPerson closes an account until it is opened again. Nothing is
// deleted; every session ends.
func (d *DB) SuspendPerson(ctx context.Context, who Actor, id uuid.UUID, reason string) error {
	return d.manage(ctx, who, id, func(tx pgx.Tx, u *User) (Event, error) {
		if u.Status == Suspended {
			return Event{}, nil
		}
		if _, err := tx.Exec(ctx, `UPDATE users SET status = 'suspended', status_reason = nullif($2, ''), status_changed_at = now(), updated_at = now() WHERE id = $1`,
			id, reason); err != nil {
			return Event{}, err
		}
		return personEvent("person.suspended", u, map[string]any{"reason": reason}), endSessions(ctx, tx, id, uuid.Nil)
	})
}

// ReactivatePerson opens a suspended account again.
func (d *DB) ReactivatePerson(ctx context.Context, who Actor, id uuid.UUID) error {
	return d.manage(ctx, who, id, func(tx pgx.Tx, u *User) (Event, error) {
		if u.Status == Active {
			return Event{}, nil
		}
		_, err := tx.Exec(ctx, `UPDATE users SET status = 'active', status_reason = NULL, status_changed_at = now(), updated_at = now() WHERE id = $1`, id)
		return personEvent("person.reactivated", u, nil), err
	})
}

// SignOutPerson ends every session of a person.
func (d *DB) SignOutPerson(ctx context.Context, who Actor, id uuid.UUID) error {
	return d.manage(ctx, who, id, func(tx pgx.Tx, u *User) (Event, error) {
		return personEvent("person.signed_out", u, nil), endSessions(ctx, tx, id, uuid.Nil)
	})
}

// Heir says what happens to the files of a person who is deleted. The zero
// value deletes them.
type Heir struct {
	TeamFolder string    // turn the personal space into a team folder of this name
	Manager    uuid.UUID // and make this person its manager
}

// DeletePerson removes an account for good. What the person kept in Standard
// Storage is deleted or becomes a team folder; what was encrypted for them
// alone cannot be handed over and is deleted.
func (d *DB) DeletePerson(ctx context.Context, who Actor, id uuid.UUID, heir Heir) error {
	return d.manage(ctx, who, id, func(tx pgx.Tx, u *User) (Event, error) {
		details := map[string]any{"role": u.Role, "files": "deleted"}
		if heir.TeamFolder != "" {
			details["files"], details["team_folder"] = "kept", heir.TeamFolder
			if err := bequeathSpace(ctx, tx, who, id, heir); err != nil {
				return Event{}, err
			}
		}
		if _, err := leaveVaultSpaces(ctx, tx, id); err != nil {
			return Event{}, err
		}
		// First what is theirs, then the account. In one go the database would
		// follow the links between its tables in the order in which they were
		// made, which is another one after a restore: a file whose author is being
		// taken out would be checked against a space that is gone already.
		for _, q := range []string{
			`DELETE FROM spaces WHERE owner_id = $1`,
			`DELETE FROM workspace_documents WHERE user_id = $1`,
			`DELETE FROM users WHERE id = $1`,
		} {
			if _, err := tx.Exec(ctx, q, id); err != nil {
				return Event{}, err
			}
		}
		return personEvent("person.deleted", u, details), nil
	})
}

// PeopleFilter narrows the list of people.
type PeopleFilter struct {
	Search string
	Role   company.Role
	Status string
	Group  uuid.UUID
}

// PersonRow is a line of the list of people.
type PersonRow struct {
	User
	UsedBytes  int64
	QuotaBytes *int64
	Sessions   int
	Groups     []string
}

// ListPeople returns a page of the people of the company and how many match.
func (d *DB) ListPeople(ctx context.Context, f PeopleFilter, limit, offset int) ([]PersonRow, int, error) {
	const from = ` FROM users u LEFT JOIN spaces p ON p.owner_id = u.id
		WHERE ($1 = '' OR strpos(lower(u.full_name), lower($1)) > 0 OR strpos(u.email, lower($1)) > 0)
		  AND ($2 = '' OR u.role = $2) AND ($3 = '' OR u.status = $3)
		  AND ($4::uuid IS NULL OR EXISTS (SELECT 1 FROM group_members m WHERE m.group_id = $4 AND m.user_id = u.id))`
	args := []any{f.Search, string(f.Role), f.Status, nullID(f.Group)}
	var total int
	if err := d.Pool.QueryRow(ctx, `SELECT count(*)`+from, args...).Scan(&total); err != nil {
		return nil, 0, err
	}
	rows, err := d.Pool.Query(ctx, `SELECT `+userCols+`, COALESCE(p.used_bytes, 0), p.quota_bytes,
		(SELECT count(*) FROM sessions s WHERE s.user_id = u.id AND s.expires_at > now()),
		ARRAY(SELECT g.name FROM group_members m JOIN groups g ON g.id = m.group_id WHERE m.user_id = u.id ORDER BY lower(g.name))`+
		from+` ORDER BY lower(u.full_name), u.email LIMIT $5 OFFSET $6`, append(args, limit, offset)...)
	if err != nil {
		return nil, 0, err
	}
	out, err := pgx.CollectRows(rows, func(row pgx.CollectableRow) (PersonRow, error) {
		var p PersonRow
		return p, row.Scan(append(p.fields(), &p.UsedBytes, &p.QuotaBytes, &p.Sessions, &p.Groups)...)
	})
	return out, total, err
}

// DirectoryEntry is what colleagues see of each other.
type DirectoryEntry struct {
	ID       uuid.UUID  `json:"id"`
	Name     string     `json:"name"`
	Email    string     `json:"email"`
	AvatarAt *time.Time `json:"avatar_at"`
}

// Directory finds colleagues by name or address, to share with.
func (d *DB) Directory(ctx context.Context, search string, limit int) ([]DirectoryEntry, error) {
	rows, err := d.Pool.Query(ctx, `
		SELECT u.id, u.full_name, u.email, (SELECT a.updated_at FROM avatars a WHERE a.user_id = u.id)
		  FROM users u
		 WHERE u.status = 'active' AND ($1 = '' OR strpos(lower(u.full_name), lower($1)) > 0 OR strpos(u.email, lower($1)) > 0)
		 ORDER BY starts_with(lower(u.full_name), lower($1)) DESC, lower(u.full_name) LIMIT $2`, strings.TrimSpace(search), limit)
	if err != nil {
		return nil, err
	}
	return pgx.CollectRows(rows, pgx.RowToStructByPos[DirectoryEntry])
}

// SetFullName changes the name somebody goes by.
func (d *DB) SetFullName(ctx context.Context, id uuid.UUID, name string) error {
	return one(d.Pool.Exec(ctx, `UPDATE users SET full_name = $2, updated_at = now() WHERE id = $1`, id, name))
}

// CountPeople counts accounts by role and state.
func (d *DB) CountPeople(ctx context.Context) (total, elevated, suspended, withoutTOTP int, err error) {
	err = d.Pool.QueryRow(ctx, `SELECT count(*), count(*) FILTER (WHERE role <> 'member'), count(*) FILTER (WHERE status = 'suspended'),
		count(*) FILTER (WHERE NOT totp_enabled) FROM users`).Scan(&total, &elevated, &suspended, &withoutTOTP)
	return
}

// Administrators returns the active owners and administrators: who is told
// when something is wrong with the server.
func (d *DB) Administrators(ctx context.Context) ([]User, error) {
	rows, err := d.Pool.Query(ctx, `SELECT `+userCols+` FROM users u WHERE u.role IN ('owner', 'admin') AND u.status = 'active' ORDER BY u.created_at, u.id`)
	if err != nil {
		return nil, err
	}
	return pgx.CollectRows(rows, func(row pgx.CollectableRow) (User, error) {
		var u User
		err := row.Scan(u.fields()...)
		return u, err
	})
}
