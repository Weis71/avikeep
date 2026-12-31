package db

// Confidential spaces: shared areas in the Vault that only their members can
// open. Browsers encrypt everything in them and sign who is a member and what
// is there; internal/confidential describes both texts.
//
// The rows here say who may fetch what. They never decide what a browser
// believes: that is what the signatures are for. The server checks the
// signatures too, inside the transaction that stores them, so that nobody can
// leave a space in a state the other members have to refuse.
//
// There is no way in from outside. No function in this file takes the word of
// an administrator, and none returns more than numbers about a space to
// somebody who is not in it.

import (
	"context"
	"errors"
	"fmt"
	"maps"
	"slices"
	"time"

	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"

	"avikeep/internal/confidential"
)

var (
	// ErrMemberKeys: the keys named for somebody are not the ones they use now,
	// or they have no Vault (yet, or any more).
	ErrMemberKeys = errors.New("these are not the keys of that person")
	// ErrMembersGone: the log still names somebody who left or whose account is
	// gone. The next statement has to take them out.
	ErrMembersGone = errors.New("somebody in the log is no longer in the space")
	// ErrLastManager: nobody else could decide about the space any more.
	ErrLastManager = errors.New("a space needs a manager")
)

// VaultIdentity is what somebody publishes to take part in confidential
// spaces, with the private halves sealed under their Vault's key.
type VaultIdentity struct {
	PublicKEM  string    `json:"public_kem"`
	PublicSig  string    `json:"public_sig"`
	Proof      string    `json:"proof"`
	PrivateEnc string    `json:"private_enc,omitempty"`
	CreatedAt  time.Time `json:"created_at"`
}

const vaultIdentityCols = `public_kem, public_sig, proof, private_enc, created_at`

// GetVaultIdentity returns the person's own keys.
func (d *DB) GetVaultIdentity(ctx context.Context, user uuid.UUID) (*VaultIdentity, error) {
	return single[VaultIdentity](ctx, d.Pool, `SELECT `+vaultIdentityCols+` FROM vault_identities WHERE user_id = $1`, user)
}

// EnsureVaultIdentity stores the person's keys unless there are some: two tabs
// may both have made a pair, and the first one counts. It returns the stored
// one.
func (d *DB) EnsureVaultIdentity(ctx context.Context, user uuid.UUID, i VaultIdentity) (*VaultIdentity, error) {
	tag, err := d.Pool.Exec(ctx, `
		INSERT INTO vault_identities (user_id, public_kem, public_sig, proof, private_enc)
		SELECT $1, $2, $3, $4, $5 WHERE EXISTS (SELECT 1 FROM vault_keyrings WHERE user_id = $1) ON CONFLICT DO NOTHING`,
		user, i.PublicKEM, i.PublicSig, i.Proof, i.PrivateEnc)
	if err != nil {
		return nil, err
	}
	stored, err := d.GetVaultIdentity(ctx, user)
	if tag.RowsAffected() == 0 && errors.Is(err, ErrNotFound) {
		return nil, ErrNoVault
	}
	return stored, err
}

// VaultPerson is somebody who can be taken into a space.
type VaultPerson struct {
	ID        uuid.UUID  `json:"id"`
	Name      string     `json:"name"`
	Email     string     `json:"email"`
	AvatarAt  *time.Time `json:"-"`
	PublicKEM *string    `json:"public_kem"`
	PublicSig *string    `json:"public_sig"`
	Proof     *string    `json:"proof"`
}

// FindVaultPerson returns an active person of the company with their public
// keys. The keys are nil as long as they have not opened a Vault.
func (d *DB) FindVaultPerson(ctx context.Context, id uuid.UUID) (*VaultPerson, error) {
	return single[VaultPerson](ctx, d.Pool, `
		SELECT u.id, u.full_name, u.email, a.updated_at, i.public_kem, i.public_sig, i.proof
		  FROM users u LEFT JOIN avatars a ON a.user_id = u.id LEFT JOIN vault_identities i ON i.user_id = u.id
		 WHERE u.id = $1 AND u.status = 'active'`, id)
}

// VaultSpace is a space as one of its members sees it in their list.
type VaultSpace struct {
	ID            uuid.UUID  `json:"id"`
	NameEnc       string     `json:"name_enc"`
	Epoch         int        `json:"epoch"`
	LogSeq        int        `json:"log_seq"`
	StateSeq      int64      `json:"state_seq"`
	ChangedAt     time.Time  `json:"changed_at"`
	UsedBytes     int64      `json:"used_bytes"`
	ReservedBytes int64      `json:"reserved_bytes"`
	QuotaBytes    *int64     `json:"quota_bytes"`
	RenewSince    *time.Time `json:"renew_since"`
	CreatedAt     time.Time  `json:"created_at"`
	Role          int        `json:"-"`
	KeyEnc        string     `json:"key_enc"`
	AddedAt       time.Time  `json:"added_at"`
	OpenedAt      *time.Time `json:"opened_at"`
	Members       int        `json:"members"`
	Managers      int        `json:"managers"`
	Items         int        `json:"items"`
}

const vaultSpaceCols = `s.id, s.name_enc, s.epoch, s.log_seq, s.state_seq, s.state_at, s.used_bytes, s.reserved_bytes, c.confidential_quota_bytes,
	s.renew_since, s.created_at, m.role, m.key_enc, m.added_at, m.opened_at,
	(SELECT count(*) FROM vault_space_members x WHERE x.space_id = s.id),
	(SELECT count(*) FROM vault_space_members x WHERE x.space_id = s.id AND x.role = 3),
	(SELECT count(*) FROM vault_space_items x WHERE x.space_id = s.id)`

const vaultSpaceFrom = ` FROM vault_space_members m JOIN vault_spaces s ON s.id = m.space_id CROSS JOIN company c`

// ListVaultSpaces returns the spaces somebody is in.
func (d *DB) ListVaultSpaces(ctx context.Context, user uuid.UUID) ([]VaultSpace, error) {
	return many[VaultSpace](ctx, d.Pool, `SELECT `+vaultSpaceCols+vaultSpaceFrom+` WHERE m.user_id = $1 ORDER BY m.added_at, s.id`, user)
}

// VaultStatement is an entry of a space's membership log.
type VaultStatement struct {
	Seq       int       `json:"seq"`
	Body      string    `json:"body"`
	Signature string    `json:"signature"`
	CreatedAt time.Time `json:"created_at"`
}

// VaultEpoch is an older key of a space, sealed under the one after it: Epoch
// is the number of the newer one.
type VaultEpoch struct {
	Epoch       int    `json:"epoch"`
	PreviousEnc string `json:"previous_enc"`
}

// VaultMember is somebody in a space. Which keys they have is in the log.
type VaultMember struct {
	ID       uuid.UUID  `json:"id"`
	Name     string     `json:"name"`
	Email    string     `json:"email"`
	AvatarAt *time.Time `json:"-"`
	Active   bool       `json:"active"`
	Role     int        `json:"-"`
	AddedAt  time.Time  `json:"added_at"`
	OpenedAt *time.Time `json:"opened_at"`
}

// VaultSpaceItem is a folder or a file, as its browser sealed it.
type VaultSpaceItem struct {
	ID        uuid.UUID  `json:"id"`
	Rev       int        `json:"rev"`
	MetaEnc   string     `json:"meta_enc"`
	CreatedBy *uuid.UUID `json:"created_by"`
	UpdatedBy *uuid.UUID `json:"updated_by"`
	CreatedAt time.Time  `json:"created_at"`
	UpdatedAt time.Time  `json:"updated_at"`
}

// VaultSpaceContents is everything a member's browser needs to check and open
// a space.
type VaultSpaceContents struct {
	Space          VaultSpace
	StateBy        uuid.UUID
	StateSignature string
	Log            []VaultStatement
	Epochs         []VaultEpoch
	Members        []VaultMember
	// Items are all of them, or those that changed since Since, after the
	// items in Gone were deleted.
	Items []VaultSpaceItem
	Gone  []uuid.UUID
	Since int64
}

// OpenVaultSpace reads a space as it is at one moment, for a member. Somebody
// who has the state with the number have gets what changed since then: they
// check the signed list of everything either way. The first look in an hour is
// noted in the space's history.
func (d *DB) OpenVaultSpace(ctx context.Context, who Actor, id uuid.UUID, have int64) (*VaultSpaceContents, error) {
	out := &VaultSpaceContents{}
	err := pgx.BeginTxFunc(ctx, d.Pool, pgx.TxOptions{IsoLevel: pgx.RepeatableRead, AccessMode: pgx.ReadOnly}, func(tx pgx.Tx) error {
		s, err := single[VaultSpace](ctx, tx, `SELECT `+vaultSpaceCols+vaultSpaceFrom+` WHERE m.user_id = $1 AND s.id = $2`, who.ID, id)
		if err != nil {
			return err
		}
		out.Space = *s
		if err := tx.QueryRow(ctx, `SELECT state_by, state_signature FROM vault_spaces WHERE id = $1`, id).Scan(&out.StateBy, &out.StateSignature); err != nil {
			return err
		}
		if out.Log, err = many[VaultStatement](ctx, tx, `SELECT seq, body, signature, created_at FROM vault_space_log WHERE space_id = $1 ORDER BY seq`, id); err != nil {
			return err
		}
		if out.Epochs, err = many[VaultEpoch](ctx, tx, `SELECT epoch, previous_enc FROM vault_space_epochs WHERE space_id = $1 ORDER BY epoch DESC`, id); err != nil {
			return err
		}
		if out.Members, err = many[VaultMember](ctx, tx, `
			SELECT u.id, u.full_name, u.email, a.updated_at, u.status = 'active', m.role, m.added_at, m.opened_at
			  FROM vault_space_members m JOIN users u ON u.id = m.user_id LEFT JOIN avatars a ON a.user_id = u.id
			 WHERE m.space_id = $1 ORDER BY m.role DESC, lower(u.full_name), u.id`, id); err != nil {
			return err
		}
		if have > 0 && have <= s.StateSeq {
			out.Since = have
			if out.Gone, err = column[uuid.UUID](ctx, tx, `SELECT id FROM vault_space_gone WHERE space_id = $1 AND seq > $2`, id, have); err != nil {
				return err
			}
		}
		out.Items, err = many[VaultSpaceItem](ctx, tx, `
			SELECT id, rev, meta_enc, created_by, updated_by, created_at, updated_at FROM vault_space_items WHERE space_id = $1 AND changed_in > $2`, id, out.Since)
		return err
	})
	if err != nil {
		return nil, err
	}
	return out, d.tx(ctx, func(tx pgx.Tx) error {
		// The space first, as everywhere: whoever takes somebody out holds it
		// and waits for that person's row.
		if _, err := tx.Exec(ctx, `SELECT 1 FROM vault_spaces WHERE id = $1 FOR KEY SHARE`, id); err != nil {
			return err
		}
		tag, err := tx.Exec(ctx, `
			UPDATE vault_space_members SET opened_at = now() WHERE space_id = $1 AND user_id = $2 AND (opened_at IS NULL OR opened_at < now() - interval '1 hour')`, id, who.ID)
		if err != nil || tag.RowsAffected() == 0 {
			return err
		}
		return vaultSpaceEvent(ctx, tx, id, who.ID, VaultSpaceEvent{Kind: "opened"})
	})
}

// VaultSpaceMembers returns who has at least this role in a space, to tell them
// something.
func (d *DB) VaultSpaceMembers(ctx context.Context, id uuid.UUID, role int) ([]uuid.UUID, error) {
	return column[uuid.UUID](ctx, d.Pool, `SELECT user_id FROM vault_space_members WHERE space_id = $1 AND role >= $2`, id, role)
}

// InVaultSpace says whether somebody is in a space and their Vault is still
// open: what a running download asks again and again. It does not count as a
// use of the Vault.
func (d *DB) InVaultSpace(ctx context.Context, user, space, session uuid.UUID) (ok bool, err error) {
	err = d.Pool.QueryRow(ctx, `
		SELECT EXISTS (SELECT 1 FROM vault_space_members WHERE space_id = $2 AND user_id = $1)
		   AND EXISTS (SELECT 1 FROM vault_sessions s JOIN vault_keyrings k ON k.user_id = s.user_id
		                WHERE s.id = $3 AND s.user_id = $1 AND s.expires_at > now() AND s.last_used_at > now() - make_interval(mins => k.autolock_minutes))`,
		user, space, session).Scan(&ok)
	return ok, err
}

// ── Changing who is in a space ──────────────────────────────────────────────

// vaultSpaceRow is a locked space and the role of the person who wants something.
type vaultSpaceRow struct {
	id       uuid.UUID
	nameEnc  string
	epoch    int
	logSeq   int
	logHead  string
	stateSeq int64
	role     int
	sig      string // the key that checks what this person signs
}

// lockVaultSpace locks a space for one of its members. Everything that changes a
// space begins here, so changes come one after the other.
func lockVaultSpace(ctx context.Context, tx pgx.Tx, who Actor, id uuid.UUID, role int) (*vaultSpaceRow, error) {
	s := &vaultSpaceRow{id: id}
	err := tx.QueryRow(ctx, `SELECT name_enc, epoch, log_seq, log_head, state_seq FROM vault_spaces WHERE id = $1 FOR UPDATE`, id).
		Scan(&s.nameEnc, &s.epoch, &s.logSeq, &s.logHead, &s.stateSeq)
	if err != nil {
		return nil, notFound(err)
	}
	// A statement of its own, after the lock: in the one that waits for it,
	// somebody who was taken out meanwhile would still be a member.
	err = tx.QueryRow(ctx, `
		SELECT m.role, i.public_sig FROM vault_space_members m JOIN vault_identities i ON i.user_id = m.user_id
		 WHERE m.space_id = $1 AND m.user_id = $2`, id, who.ID).Scan(&s.role, &s.sig)
	if err != nil {
		return nil, notFound(err)
	}
	if s.role < role {
		return nil, ErrReadOnly
	}
	return s, nil
}

// vaultSpaceList gives the number of a space's items and confidential.ListDigest
// of them.
const vaultSpaceList = `SELECT count(*), encode(sha256(convert_to(COALESCE(string_agg(id::text || ' ' || rev || ' ' || meta_hash, E'\n' ORDER BY id), ''), 'UTF8')), 'hex')
	FROM vault_space_items WHERE space_id = $1`

// sign checks that signature is this person's for the space as it is now, and
// stores it as the newest state. It is the last thing in a change.
func (s *vaultSpaceRow) sign(ctx context.Context, tx pgx.Tx, who Actor, seq int64, signature string) error {
	if seq != s.stateSeq+1 {
		return ErrVaultStale
	}
	state := confidential.State{Space: s.id, Seq: seq, LogSeq: s.logSeq, LogHead: s.logHead, Name: confidential.Digest(s.nameEnc), By: who.ID}
	if err := tx.QueryRow(ctx, vaultSpaceList, s.id).Scan(&state.Items, &state.List); err != nil {
		return err
	}
	if !confidential.Verify(s.sig, state.String(), signature) {
		return ErrVaultMismatch
	}
	_, err := tx.Exec(ctx, `
		UPDATE vault_spaces SET name_enc = $2, epoch = $3, log_seq = $4, log_head = $5, state_seq = $6, state_by = $7, state_signature = $8, state_at = now()
		 WHERE id = $1`, s.id, s.nameEnc, s.epoch, s.logSeq, s.logHead, seq, who.ID, signature)
	return err
}

// VaultSpaceChange is one statement about who is in a space, and what goes with it.
type VaultSpaceChange struct {
	Statement string
	Signature string
	// Keys holds the space's key sealed for each person who needs it: everybody
	// when there is a new key, else those who come in.
	Keys map[uuid.UUID]string
	// NameEnc and PreviousEnc come with a new key: the name sealed under it, and
	// the key before (from the second key on).
	NameEnc     string
	PreviousEnc string
	// The content state that names this statement.
	Seq            int64
	StateSignature string
}

// VaultMembersChanged says whom a statement concerned.
type VaultMembersChanged struct {
	Added, Removed []uuid.UUID
}

// state applies a statement to the log and the rows. s has the new head
// afterwards.
func (s *vaultSpaceRow) state(ctx context.Context, tx pgx.Tx, who Actor, l *confidential.Log, c VaultSpaceChange) (*VaultMembersChanged, error) {
	before := l.Epoch
	st, err := l.Add(c.Statement, c.Signature)
	if errors.Is(err, confidential.ErrStale) {
		return nil, ErrVaultStale
	}
	if err != nil {
		return nil, err
	}
	invalid := func(why string) error { return fmt.Errorf("%w: %s", confidential.ErrInvalid, why) }
	if st.By != who.ID {
		return nil, invalid("somebody else signed it")
	}
	newKey := l.Epoch != before
	if newKey != (c.NameEnc != "") || (newKey && before > 0) != (c.PreviousEnc != "") {
		return nil, invalid("a new key needs the name and the key before sealed under it")
	}

	// Whoever comes in has to use the keys the statement names, now and until
	// this transaction is over.
	added, roles, gone := map[uuid.UUID]bool{}, map[uuid.UUID]bool{}, map[uuid.UUID]bool{}
	for _, ch := range st.Changes {
		switch ch.Do {
		case confidential.Add:
			added[ch.Person] = true
		case confidential.SetRole:
			roles[ch.Person] = true
		case confidential.Remove:
			gone[ch.Person] = true
			delete(added, ch.Person)
		}
	}
	out := &VaultMembersChanged{Added: slices.Collect(maps.Keys(added))}
	type published struct {
		ID       uuid.UUID
		KEM, Sig string
	}
	found, err := many[published](ctx, tx, `
		SELECT i.user_id, i.public_kem, i.public_sig FROM vault_identities i JOIN users u ON u.id = i.user_id
		 WHERE i.user_id = ANY ($1) AND u.status = 'active' ORDER BY i.user_id FOR KEY SHARE OF i`, out.Added)
	if err != nil {
		return nil, err
	}
	sound := 0
	for _, p := range found {
		if m, in := l.Members[p.ID]; in && added[p.ID] && m.KEM == p.KEM && m.Sig == p.Sig {
			sound++
		}
	}
	if sound != len(added) {
		return nil, ErrMemberKeys
	}

	if len(gone) > 0 {
		// Some may have left or lost their account before: for them the
		// statement only says what they know already.
		out.Removed, err = column[uuid.UUID](ctx, tx, `DELETE FROM vault_space_members WHERE space_id = $1 AND user_id = ANY ($2) RETURNING user_id`,
			s.id, slices.Collect(maps.Keys(gone)))
		if err != nil {
			return nil, err
		}
		out.Removed = slices.DeleteFunc(out.Removed, func(id uuid.UUID) bool { return added[id] }) // with new keys they come in again
	}
	rows, err := column[uuid.UUID](ctx, tx, `SELECT user_id FROM vault_space_members WHERE space_id = $1`, s.id)
	if err != nil {
		return nil, err
	}
	// Everybody in the log has a row now or gets one: whoever left has to be
	// taken out by the statement.
	if len(rows)+len(added) != len(l.Members) {
		return nil, ErrMembersGone
	}
	var ids []uuid.UUID
	var ranks []int16
	var keys []string
	for id, m := range l.Members {
		if !newKey && !added[id] {
			continue
		}
		key := c.Keys[id]
		if key == "" {
			return nil, invalid("a key is missing")
		}
		ids, ranks, keys = append(ids, id), append(ranks, int16(m.Role)), append(keys, key)
	}
	if len(ids) != len(c.Keys) {
		return nil, invalid("a key for somebody who needs none")
	}
	if _, err := tx.Exec(ctx, `
		INSERT INTO vault_space_members (space_id, user_id, role, key_enc, added_by)
		SELECT $1, x.id, x.role, x.key, $5 FROM unnest($2::uuid[], $3::smallint[], $4::text[]) x (id, role, key)
		ON CONFLICT (space_id, user_id) DO UPDATE SET key_enc = EXCLUDED.key_enc, role = EXCLUDED.role`, s.id, ids, ranks, keys, who.ID); err != nil {
		return nil, err
	}
	for id := range roles {
		if m, in := l.Members[id]; in {
			if _, err := tx.Exec(ctx, `UPDATE vault_space_members SET role = $3 WHERE space_id = $1 AND user_id = $2`, s.id, id, int16(m.Role)); err != nil {
				return nil, err
			}
		}
	}

	if _, err := tx.Exec(ctx, `INSERT INTO vault_space_log (space_id, seq, body, signature) VALUES ($1, $2, $3, $4)`, s.id, st.Seq, c.Statement, c.Signature); err != nil {
		return nil, err
	}
	s.logSeq, s.logHead = l.Seq, l.Head
	s.role = int(l.Members[who.ID].Role)
	if newKey {
		s.epoch, s.nameEnc = l.Epoch, c.NameEnc
		if before > 0 {
			if _, err := tx.Exec(ctx, `INSERT INTO vault_space_epochs (space_id, epoch, previous_enc) VALUES ($1, $2, $3)`, s.id, l.Epoch, c.PreviousEnc); err != nil {
				return nil, err
			}
			if _, err := tx.Exec(ctx, `UPDATE vault_spaces SET renew_since = NULL, renew_told = false WHERE id = $1`, s.id); err != nil {
				return nil, err
			}
		}
	}
	people, err := namesOf(ctx, tx, st.Changes)
	if err != nil {
		return nil, err
	}
	kinds := map[string]string{confidential.Add: "member_added", confidential.SetRole: "member_role", confidential.Remove: "member_removed"}
	for _, ch := range st.Changes {
		if ch.Person == who.ID && ch.Do == confidential.Add || ch.Do == confidential.Remove && !slices.Contains(out.Removed, ch.Person) {
			continue // whoever makes a space, and whoever was not there any more
		}
		if err := vaultSpaceEvent(ctx, tx, s.id, who.ID, VaultSpaceEvent{Kind: kinds[ch.Do], PersonID: &ch.Person, Person: people[ch.Person], Role: int(ch.Role)}); err != nil {
			return nil, err
		}
	}
	if newKey && before > 0 {
		return out, vaultSpaceEvent(ctx, tx, s.id, who.ID, VaultSpaceEvent{Kind: "key_renewed"})
	}
	return out, nil
}

// namesOf returns the names of the people in a statement who still have an
// account.
func namesOf(ctx context.Context, q querier, changes []confidential.Change) (map[uuid.UUID]string, error) {
	ids := make([]uuid.UUID, len(changes))
	for i, ch := range changes {
		ids[i] = ch.Person
	}
	rows, err := q.Query(ctx, `SELECT id, full_name FROM users WHERE id = ANY ($1)`, ids)
	if err != nil {
		return nil, err
	}
	names := map[uuid.UUID]string{}
	var id uuid.UUID
	var name string
	_, err = pgx.ForEachRow(rows, []any{&id, &name}, func() error { names[id] = name; return nil })
	return names, err
}

// CreateVaultSpace makes a space with its first statement. Nobody manages more
// than most of them.
func (d *DB) CreateVaultSpace(ctx context.Context, who Actor, id uuid.UUID, c VaultSpaceChange, most int) (*VaultMembersChanged, error) {
	var out *VaultMembersChanged
	err := d.tx(ctx, func(tx pgx.Tx) error {
		s := &vaultSpaceRow{id: id}
		// Their identity is locked, so that two at once count each other; not
		// against somebody who takes them into a space at this moment.
		if err := tx.QueryRow(ctx, `SELECT public_sig FROM vault_identities WHERE user_id = $1 FOR NO KEY UPDATE`, who.ID).Scan(&s.sig); err != nil {
			if errors.Is(err, pgx.ErrNoRows) {
				return ErrNoVault
			}
			return err
		}
		var have int
		if err := tx.QueryRow(ctx, `SELECT count(*) FROM vault_space_members WHERE user_id = $1 AND role = 3`, who.ID).Scan(&have); err != nil {
			return err
		}
		if have >= most {
			return ErrTooMany
		}
		// The row comes first because everything else names it. What it says is
		// replaced below, when the signatures are checked.
		_, err := tx.Exec(ctx, `
			INSERT INTO vault_spaces (id, name_enc, epoch, log_seq, log_head, state_seq, state_by, state_signature) VALUES ($1, $2, 1, 1, '', 1, $3, '')`,
			id, c.NameEnc, who.ID)
		if violates(err, "") {
			return ErrIDTaken
		}
		if err != nil {
			return err
		}
		if err := vaultSpaceEvent(ctx, tx, id, who.ID, VaultSpaceEvent{Kind: "created"}); err != nil {
			return err
		}
		if out, err = s.state(ctx, tx, who, confidential.NewLog(id), c); err != nil {
			return err
		}
		if err := s.sign(ctx, tx, who, c.Seq, c.StateSignature); err != nil {
			return err
		}
		return d.record(ctx, tx, who, Event{Action: "confidential.space_created", TargetType: "confidential_space", TargetID: id.String()})
	})
	return out, err
}

// ChangeVaultMembers applies a statement of one of the space's managers.
func (d *DB) ChangeVaultMembers(ctx context.Context, who Actor, id uuid.UUID, c VaultSpaceChange) (*VaultMembersChanged, error) {
	var out *VaultMembersChanged
	err := d.tx(ctx, func(tx pgx.Tx) error {
		s, err := lockVaultSpace(ctx, tx, who, id, RoleManage)
		if err != nil {
			return err
		}
		entries, err := many[VaultStatement](ctx, tx, `SELECT seq, body, signature, created_at FROM vault_space_log WHERE space_id = $1 ORDER BY seq`, id)
		if err != nil {
			return err
		}
		l := confidential.NewLog(id)
		for _, e := range entries {
			if _, err := l.Add(e.Body, e.Signature); err != nil {
				// It was checked when it came in: somebody changed the database.
				return fmt.Errorf("statement %d of space %s: %v", e.Seq, id, err)
			}
		}
		if out, err = s.state(ctx, tx, who, l, c); err != nil {
			return err
		}
		return s.sign(ctx, tx, who, c.Seq, c.StateSignature)
	})
	return out, err
}

// LeaveVaultSpace takes the person out of a space. The key they know stays in
// use until a manager's browser makes a new one.
func (d *DB) LeaveVaultSpace(ctx context.Context, who Actor, id uuid.UUID) error {
	return d.tx(ctx, func(tx pgx.Tx) error {
		s, err := lockVaultSpace(ctx, tx, who, id, RoleView)
		if err != nil {
			return err
		}
		if s.role == RoleManage {
			var others int
			if err := tx.QueryRow(ctx, `SELECT count(*) FROM vault_space_members WHERE space_id = $1 AND role = 3 AND user_id <> $2`, id, who.ID).Scan(&others); err != nil {
				return err
			}
			if others == 0 {
				return ErrLastManager
			}
		}
		if err := vaultSpaceEvent(ctx, tx, id, who.ID, VaultSpaceEvent{Kind: "member_left"}); err != nil {
			return err
		}
		return one(tx.Exec(ctx, `DELETE FROM vault_space_members WHERE space_id = $1 AND user_id = $2`, id, who.ID))
	})
}

// DeleteVaultSpace deletes a space with everything in it and returns who else
// was in it.
func (d *DB) DeleteVaultSpace(ctx context.Context, who Actor, id uuid.UUID) (others []uuid.UUID, err error) {
	err = d.tx(ctx, func(tx pgx.Tx) error {
		if _, err := lockVaultSpace(ctx, tx, who, id, RoleManage); err != nil {
			return err
		}
		var err error
		if others, err = column[uuid.UUID](ctx, tx, `SELECT user_id FROM vault_space_members WHERE space_id = $1 AND user_id <> $2`, id, who.ID); err != nil {
			return err
		}
		var items int
		var bytes int64
		if err := tx.QueryRow(ctx, `SELECT (SELECT count(*) FROM vault_space_items WHERE space_id = $1), used_bytes FROM vault_spaces WHERE id = $1`, id).Scan(&items, &bytes); err != nil {
			return err
		}
		if err := one(tx.Exec(ctx, `DELETE FROM vault_spaces WHERE id = $1`, id)); err != nil {
			return err
		}
		return d.record(ctx, tx, who, Event{Action: "confidential.space_deleted", TargetType: "confidential_space", TargetID: id.String(),
			Details: map[string]any{"items": items, "bytes": bytes, "members": len(others) + 1}})
	})
	return others, err
}

// leaveVaultSpaces takes somebody out of all spaces, because their account or
// the keys in their Vault go. A space nobody else is in goes with them.
func leaveVaultSpaces(ctx context.Context, tx pgx.Tx, person uuid.UUID) (spaces int64, err error) {
	// Locked in one order: two people of the same space may go at once.
	if _, err := tx.Exec(ctx, `
		SELECT 1 FROM vault_spaces WHERE id IN (SELECT space_id FROM vault_space_members WHERE user_id = $1) ORDER BY id FOR UPDATE`, person); err != nil {
		return 0, err
	}
	if _, err := tx.Exec(ctx, `
		INSERT INTO vault_space_events (space_id, kind, person_id, person)
		SELECT m.space_id, 'member_gone', u.id, u.full_name FROM vault_space_members m JOIN users u ON u.id = m.user_id WHERE m.user_id = $1`, person); err != nil {
		return 0, err
	}
	tag, err := tx.Exec(ctx, `DELETE FROM vault_space_members WHERE user_id = $1`, person)
	return tag.RowsAffected(), err
}

// VaultStake counts the spaces that would be lost with somebody's account.
type VaultStake struct {
	OnlyMember  int `json:"only_member"`  // these go with them, for good
	OnlyManager int `json:"only_manager"` // these can have no new members any more
}

// GetVaultStake counts the confidential spaces that depend on somebody. It is
// for whoever is about to delete their account.
func (d *DB) GetVaultStake(ctx context.Context, person uuid.UUID) (*VaultStake, error) {
	return single[VaultStake](ctx, d.Pool, `
		SELECT count(*) FILTER (WHERE x.members = 1), count(*) FILTER (WHERE x.members > 1 AND m.role = 3 AND x.managers = 1)
		  FROM vault_space_members m CROSS JOIN LATERAL (
		       SELECT count(*) AS members, count(*) FILTER (WHERE o.role = 3) AS managers FROM vault_space_members o WHERE o.space_id = m.space_id) x
		 WHERE m.user_id = $1`, person)
}

// VaultRenewals returns the managers of spaces that need a new key and whose
// managers have not been told, and notes that they are now.
func (d *DB) VaultRenewals(ctx context.Context) ([]uuid.UUID, error) {
	return column[uuid.UUID](ctx, d.Pool, `
		WITH due AS (UPDATE vault_spaces SET renew_told = true WHERE renew_since IS NOT NULL AND NOT renew_told RETURNING id)
		SELECT DISTINCT m.user_id FROM due JOIN vault_space_members m ON m.space_id = due.id WHERE m.role = 3`)
}

// ── What happened ───────────────────────────────────────────────────────────

// VaultSpaceEvent is a line in a space's history. Role is for member_added and
// member_role.
type VaultSpaceEvent struct {
	ID        int64          `json:"id"`
	At        time.Time      `json:"at"`
	Kind      string         `json:"kind"`
	ActorID   *uuid.UUID     `json:"actor_id"`
	Actor     string         `json:"actor"`
	PersonID  *uuid.UUID     `json:"person_id"`
	Person    string         `json:"person"`
	ContentID *uuid.UUID     `json:"content_id"`
	Details   map[string]any `json:"details"`
	NoteEnc   *string        `json:"note_enc"`
	Role      int            `json:"-"`
}

func vaultSpaceEvent(ctx context.Context, q querier, space, actor uuid.UUID, e VaultSpaceEvent) error {
	if e.Role > 0 {
		e.Details = map[string]any{"role": confidential.Role(e.Role).String()}
	}
	_, err := q.Exec(ctx, `
		INSERT INTO vault_space_events (space_id, kind, actor_id, actor, person_id, person, content_id, details, note_enc)
		VALUES ($1, $2, $3, COALESCE((SELECT full_name FROM users WHERE id = $3), ''), $4, $5, $6, $7, $8)`,
		space, e.Kind, actor, e.PersonID, e.Person, e.ContentID, e.Details, e.NoteEnc)
	return err
}

// VaultSpaceHistory returns what happened in a space, newest first, before the
// entry with that number (0: from the newest). For managers.
func (d *DB) VaultSpaceHistory(ctx context.Context, who Actor, id uuid.UUID, before int64, limit int) ([]VaultSpaceEvent, error) {
	var role int
	err := d.Pool.QueryRow(ctx, `SELECT role FROM vault_space_members WHERE space_id = $1 AND user_id = $2`, id, who.ID).Scan(&role)
	if err != nil {
		return nil, notFound(err)
	}
	if role < RoleManage {
		return nil, ErrReadOnly
	}
	return many[VaultSpaceEvent](ctx, d.Pool, `
		SELECT id, at, kind, actor_id, actor, person_id, person, content_id, details, note_enc, 0 FROM vault_space_events
		 WHERE space_id = $1 AND ($2 = 0 OR id < $2) ORDER BY id DESC LIMIT $3`, id, before, limit)
}

// VaultSpaceDiffers notes that somebody's browser found a space differing from
// what was signed. It reports whether that is news: at most once an hour.
func (d *DB) VaultSpaceDiffers(ctx context.Context, who Actor, id uuid.UUID, problem string) (news bool, err error) {
	err = d.tx(ctx, func(tx pgx.Tx) error {
		if _, err := lockVaultSpace(ctx, tx, who, id, RoleView); err != nil {
			return err
		}
		tag, err := tx.Exec(ctx, `UPDATE vault_spaces SET integrity_alert_at = now()
			WHERE id = $1 AND (integrity_alert_at IS NULL OR integrity_alert_at < now() - interval '1 hour')`, id)
		if news = tag.RowsAffected() == 1; err != nil || !news {
			return err
		}
		if err := vaultSpaceEvent(ctx, tx, id, who.ID, VaultSpaceEvent{Kind: "differs", Details: map[string]any{"problem": problem}}); err != nil {
			return err
		}
		return d.record(ctx, tx, who, Event{Action: "confidential.integrity_alert", Result: Failure, TargetType: "confidential_space", TargetID: id.String(),
			Details: map[string]any{"problem": problem}})
	})
	return news, err
}

// TidyVaultSpaces removes what is left over: history older than the company
// keeps its audit log and, should there ever be one, spaces without members.
func (d *DB) TidyVaultSpaces(ctx context.Context) error {
	if _, err := d.Pool.Exec(ctx, `
		DELETE FROM vault_space_events e USING company c WHERE e.at < now() - make_interval(days => c.audit_keep_days)`); err != nil {
		return err
	}
	_, err := d.Pool.Exec(ctx, `
		DELETE FROM vault_spaces s WHERE NOT EXISTS (SELECT 1 FROM vault_space_members m WHERE m.space_id = s.id) AND s.created_at < now() - interval '1 hour'`)
	return err
}
