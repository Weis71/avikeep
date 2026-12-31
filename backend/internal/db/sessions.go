package db

import (
	"context"
	"net/netip"
	"time"

	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"

	"avikeep/internal/company"
)

const (
	// A session ends when it was not used for this long,
	sessionIdle = 14 * 24 * time.Hour
	// and at the latest this long after the sign-in.
	SessionMax = 90 * 24 * time.Hour
)

// Signed is everything a request of a signed-in person is decided on. It is
// read again for every request, in one query, so a change of role, a
// suspension or a new policy counts at once.
type Signed struct {
	UserID             uuid.UUID
	Email              string
	FullName           string
	Role               company.Role
	Status             string
	TOTPEnabled        bool
	MustChangePassword bool
	HasRecoveryKey     bool
	DownloadLimit      *int64

	SessionID    uuid.UUID
	SecondFactor bool // this sign-in included one
	LastActivity time.Time
	ProvenAgo    *time.Duration // since the person last proved who they are

	Company Company
}

const signedSQL = `SELECT u.id, u.email, u.full_name, u.role, u.status, u.totp_enabled, u.must_change_password,
	u.recovery_verifier IS NOT NULL, u.download_limit, s.id, s.second_factor, s.last_activity_at,
	EXTRACT(EPOCH FROM now() - s.reauthenticated_at)::float8, ` + companyCols + `
	FROM sessions s JOIN users u ON u.id = s.user_id CROSS JOIN company c WHERE s.expires_at > now() AND `

func scanSigned(row pgx.CollectableRow) (*Signed, error) {
	s := &Signed{}
	var proven *float64
	err := row.Scan(append([]any{&s.UserID, &s.Email, &s.FullName, &s.Role, &s.Status, &s.TOTPEnabled, &s.MustChangePassword,
		&s.HasRecoveryKey, &s.DownloadLimit, &s.SessionID, &s.SecondFactor, &s.LastActivity, &proven}, s.Company.fields()...)...)
	if proven != nil {
		ago := time.Duration(*proven * float64(time.Second))
		s.ProvenAgo = &ago
	}
	return s, err
}

// GetSigned finds the session a token belongs to.
func (d *DB) GetSigned(ctx context.Context, tokenHash []byte) (*Signed, error) {
	rows, err := d.Pool.Query(ctx, signedSQL+`s.token_hash = $1`, tokenHash)
	if err != nil {
		return nil, err
	}
	s, err := pgx.CollectExactlyOneRow(rows, scanSigned)
	return s, notFound(err)
}

// SignedSessions returns the ones of these sessions that still exist, for
// connections that stay open.
func (d *DB) SignedSessions(ctx context.Context, ids []uuid.UUID) (map[uuid.UUID]*Signed, error) {
	rows, err := d.Pool.Query(ctx, signedSQL+`s.id = ANY ($1)`, ids)
	if err != nil {
		return nil, err
	}
	list, err := pgx.CollectRows(rows, scanSigned)
	out := make(map[uuid.UUID]*Signed, len(list))
	for _, s := range list {
		out[s.SessionID] = s
	}
	return out, err
}

// TouchSession notes that a session and its person are active. It writes at
// most once a minute.
func (d *DB) TouchSession(ctx context.Context, id uuid.UUID) error {
	tag, err := d.Pool.Exec(ctx, `
		UPDATE sessions SET last_activity_at = now(), expires_at = LEAST(now() + make_interval(secs => $2), created_at + make_interval(secs => $3))
		 WHERE id = $1 AND last_activity_at < now() - interval '1 minute'`, id, seconds(sessionIdle), seconds(SessionMax))
	if err != nil || tag.RowsAffected() == 0 {
		return err
	}
	// On its own: whoever ends sessions holds the account first, so nobody may
	// wait for it while holding a session.
	_, err = d.Pool.Exec(ctx, `UPDATE users SET last_active_at = now() WHERE id = (SELECT user_id FROM sessions WHERE id = $1)`, id)
	return err
}

// Proven is how somebody has just proved who they are. It still has to be
// true when their session starts: a sign-in that was checked a moment before
// the password changed must not outlive the change.
type Proven struct {
	How          string    // for the audit log: "password", "passkey", "setup", ...
	PasswordHash string    // the hash the password was checked against
	Passkey      uuid.UUID // the passkey that answered
	SecondFactor bool      // two factors were checked
}

// StartSession opens a session. It returns ErrAccountChanged when the account
// was closed, or what was proven no longer holds.
func (d *DB) StartSession(ctx context.Context, who Actor, tokenHash []byte, p Proven) (uuid.UUID, error) {
	id := uuid.New()
	who.SessionID = id
	err := d.tx(ctx, func(tx pgx.Tx) error {
		// This waits for a change of the account that is under way, and makes
		// a later one wait, which then ends this session as well.
		if _, err := tx.Exec(ctx, `SELECT 1 FROM users WHERE id = $1 FOR NO KEY UPDATE`, who.ID); err != nil {
			return err
		}
		var still bool
		err := tx.QueryRow(ctx, `
			SELECT u.status = 'active' AND ($2 = '' OR u.password_hash = $2)
			       AND ($3::uuid IS NULL OR EXISTS (SELECT 1 FROM webauthn_credentials c WHERE c.id = $3 AND c.user_id = u.id AND NOT c.clone_warning))
			  FROM users u WHERE u.id = $1`, who.ID, p.PasswordHash, nullID(p.Passkey)).Scan(&still)
		if err != nil {
			return notFound(err)
		}
		if !still {
			return ErrAccountChanged
		}
		if _, err := tx.Exec(ctx, `
			INSERT INTO sessions (id, user_id, token_hash, ip, user_agent, location, second_factor, passkey_id, reauthenticated_at, expires_at)
			VALUES ($1, $2, $3, $4, $5, $6, $7, $8, now(), now() + make_interval(secs => $9))`,
			id, who.ID, tokenHash, addr(who.IP), clip(who.UserAgent, 300), who.Location, p.SecondFactor, nullID(p.Passkey), seconds(sessionIdle)); err != nil {
			return err
		}
		// With a second factor the recovery key is no longer the only thing
		// behind the password.
		if _, err := tx.Exec(ctx, `UPDATE users SET last_active_at = now(), password_set_by_recovery = password_set_by_recovery AND NOT $2 WHERE id = $1`, who.ID, p.SecondFactor); err != nil {
			return err
		}
		return d.record(ctx, tx, who, Event{Action: "signin.success", Details: map[string]any{"how": p.How, "second_factor": p.SecondFactor}})
	})
	return id, err
}

// addr turns an address into something the database accepts, or nil.
func addr(ip string) *netip.Addr {
	a, err := netip.ParseAddr(ip)
	if err != nil {
		return nil
	}
	a = a.Unmap().WithZone("")
	return &a
}

// Session is an open sign-in, as its owner and administrators see it.
type Session struct {
	ID           uuid.UUID
	UserID       uuid.UUID
	Email        string
	FullName     string
	IP           string
	UserAgent    string
	Location     string
	SecondFactor bool
	CreatedAt    time.Time
	LastActivity time.Time
}

// ListSessions returns open sessions, the latest used first: of one person,
// or of everybody when user is uuid.Nil.
func (d *DB) ListSessions(ctx context.Context, user uuid.UUID, limit int) ([]Session, error) {
	rows, err := d.Pool.Query(ctx, `
		SELECT s.id, s.user_id, u.email, u.full_name, COALESCE(host(s.ip), ''), s.user_agent, s.location, s.second_factor, s.created_at, s.last_activity_at
		  FROM sessions s JOIN users u ON u.id = s.user_id
		 WHERE s.expires_at > now() AND ($1::uuid IS NULL OR s.user_id = $1)
		 ORDER BY s.last_activity_at DESC LIMIT $2`, nullID(user), limit)
	if err != nil {
		return nil, err
	}
	return pgx.CollectRows(rows, pgx.RowToStructByPos[Session])
}

// endSessions ends every session of a person except keep.
func endSessions(ctx context.Context, tx pgx.Tx, user, keep uuid.UUID) error {
	_, err := tx.Exec(ctx, `DELETE FROM sessions WHERE user_id = $1 AND id <> $2`, user, keep)
	return err
}

// endPasskeySessions ends the sessions a passkey opened: whoever has the device
// is no longer trusted with the account. The session that asks for it stays,
// but the passkey no longer counts as its second factor.
func endPasskeySessions(ctx context.Context, tx pgx.Tx, passkey, keep uuid.UUID) error {
	if _, err := tx.Exec(ctx, `DELETE FROM sessions WHERE passkey_id = $1 AND id <> $2`, passkey, keep); err != nil {
		return err
	}
	_, err := tx.Exec(ctx, `UPDATE sessions SET second_factor = false WHERE passkey_id = $1`, passkey)
	return err
}

// EndSession ends one session of the person themselves.
func (d *DB) EndSession(ctx context.Context, who Actor, id uuid.UUID) error {
	return d.tx(ctx, func(tx pgx.Tx) error {
		if err := one(tx.Exec(ctx, `DELETE FROM sessions WHERE id = $1 AND user_id = $2`, id, who.ID)); err != nil {
			return err
		}
		action := "session.ended"
		if id == who.SessionID {
			action = "signout"
		}
		return d.record(ctx, tx, who, Event{Action: action, TargetType: "session", TargetID: id.String()})
	})
}

// EndOtherSessions ends every session of the person except the one they use.
func (d *DB) EndOtherSessions(ctx context.Context, who Actor) error {
	return d.tx(ctx, func(tx pgx.Tx) error {
		if err := endSessions(ctx, tx, who.ID, who.SessionID); err != nil {
			return err
		}
		return d.record(ctx, tx, who, Event{Action: "session.others_ended"})
	})
}

// EndSessionOf ends a session of somebody else, as an administrator.
func (d *DB) EndSessionOf(ctx context.Context, who Actor, id uuid.UUID) error {
	var user uuid.UUID
	if err := d.Pool.QueryRow(ctx, `SELECT user_id FROM sessions WHERE id = $1`, id).Scan(&user); err != nil {
		return notFound(err)
	}
	return d.manage(ctx, who, user, func(tx pgx.Tx, u *User) (Event, error) {
		return personEvent("person.signed_out", u, map[string]any{"session": id}), one(tx.Exec(ctx, `DELETE FROM sessions WHERE id = $1`, id))
	})
}

// SessionTimedOut ends a session that was idle for longer than the policy
// allows.
func (d *DB) SessionTimedOut(ctx context.Context, who Actor) error {
	return d.tx(ctx, func(tx pgx.Tx) error {
		tag, err := tx.Exec(ctx, `DELETE FROM sessions WHERE id = $1`, who.SessionID)
		if err != nil || tag.RowsAffected() == 0 {
			return err // another request was faster
		}
		return d.record(ctx, tx, who, Event{Action: "session.timed_out", TargetType: "session", TargetID: who.SessionID.String()})
	})
}

// DeleteExpiredSessions removes sessions that are over.
func (d *DB) DeleteExpiredSessions(ctx context.Context) (int64, error) {
	tag, err := d.Pool.Exec(ctx, `DELETE FROM sessions WHERE expires_at <= now()`)
	return tag.RowsAffected(), err
}
