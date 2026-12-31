package api

import (
	"encoding/csv"
	"encoding/json"
	"net/http"
	"strconv"
	"strings"
	"time"

	"github.com/gin-gonic/gin"
	"github.com/google/uuid"

	"avikeep/internal/company"
	"avikeep/internal/db"
	"avikeep/internal/email"
	"avikeep/internal/middleware"
)

// ─── Administration: people and groups ──────────────────────────────────────
//
// internal/db decides who may change whom (company.Role.CanManage), here is only
// what an administrator sends and sees. A first password is made in the
// administrator's browser, like every password: the server gets what is derived
// from it.

// FirstPasswordFor is how long it works.
const FirstPasswordFor = 7 * 24 * time.Hour

// field is an optional field that can also be null: {} leaves a thing as it is,
// {"quota_bytes": null} takes the limit away.
type field[T any] struct {
	given bool
	value *T
}

func (f *field[T]) UnmarshalJSON(raw []byte) error {
	f.given = true
	return json.Unmarshal(raw, &f.value)
}

func (f *field[T]) change() **T {
	if !f.given {
		return nil
	}
	return &f.value
}

// check reports whether the value, if there is one, is ok.
func (f *field[T]) check(ok func(T) bool) bool { return !f.given || f.value == nil || ok(*f.value) }

const (
	quotaMost = int64(1) << 50 // a petabyte
	speedMost = int64(1) << 40
)

func validQuota(n int64) bool { return n >= 0 && n <= quotaMost }
func validSpeed(n int64) bool { return n >= 1<<10 && n <= speedMost }

type staffPersonJSON struct {
	ID                 uuid.UUID    `json:"id"`
	Email              string       `json:"email"`
	Name               string       `json:"name"`
	Avatar             string       `json:"avatar,omitempty"`
	Role               company.Role `json:"role"`
	Status             string       `json:"status"`
	StatusReason       string       `json:"status_reason,omitempty"`
	CreatedAt          time.Time    `json:"created_at"`
	MustChangePassword bool         `json:"must_change_password"` // still has the first password
	PasswordExpiresAt  *time.Time   `json:"password_expires_at"`
	RecoveryKey        bool         `json:"recovery_key"`
	KeyLocked          bool         `json:"key_locked"`
	TwoFactor          bool         `json:"two_factor"`
	DownloadLimit      *int64       `json:"download_limit"`
	UsedBytes          int64        `json:"used_bytes"`
	QuotaBytes         *int64       `json:"quota_bytes"`
	LastSeen           *time.Time   `json:"last_seen"`
	Sessions           int          `json:"sessions"`
	Groups             []string     `json:"groups"`
	// MayManage: this administrator may change them.
	MayManage bool `json:"may_manage"`
}

func staffPerson(c *gin.Context, p *db.PersonRow) staffPersonJSON {
	me := middleware.Signed(c)
	return staffPersonJSON{ID: p.ID, Email: p.Email, Name: p.FullName, Avatar: avatarAddress(p.ID, p.AvatarAt), Role: p.Role, Status: p.Status, StatusReason: p.StatusReason,
		CreatedAt: p.CreatedAt, MustChangePassword: p.MustChangePassword, PasswordExpiresAt: p.PasswordExpiresAt, RecoveryKey: p.RecoveryKeySetAt != nil,
		KeyLocked: p.KeyLocked, TwoFactor: p.TOTPEnabled, DownloadLimit: p.DownloadLimit, UsedBytes: p.UsedBytes, QuotaBytes: p.QuotaBytes, LastSeen: p.LastActive,
		Sessions: p.Sessions, Groups: list(p.Groups), MayManage: p.ID != me.UserID && me.Role.CanManage(p.Role)}
}

// listPeople — GET /api/admin/people?q=&role=&status=&group=.
func (h *Handler) listPeople(c *gin.Context) {
	f := db.PeopleFilter{Search: strings.TrimSpace(c.Query("q")), Role: company.Role(c.Query("role")), Status: c.Query("status")}
	group, ok := queryID(c, "group")
	if !ok {
		return
	}
	if group != nil {
		f.Group = *group
	}
	limit, offset := page(c, 50, 200)
	all, total, err := h.DB.ListPeople(c, f, limit, offset)
	if err != nil {
		h.fail(c, "listing people", err)
		return
	}
	out := make([]staffPersonJSON, len(all))
	for i := range all {
		out[i] = staffPerson(c, &all[i])
	}
	c.JSON(http.StatusOK, gin.H{"people": out, "total": total})
}

// exportPeople — GET /api/admin/people/export: the list as a CSV file.
func (h *Handler) exportPeople(c *gin.Context) {
	all, total, err := h.DB.ListPeople(c, db.PeopleFilter{}, 100_000, 0)
	if err == nil {
		err = h.DB.Record(c, h.access.Actor(c), db.Event{Action: "people.exported", Details: map[string]any{"people": total}})
	}
	if err != nil {
		h.fail(c, "exporting the list of people", err)
		return
	}
	h.stream(c, "text/csv; charset=utf-8", "people-"+time.Now().UTC().Format("2006-01-02")+".csv", func(t *transfer) error {
		w := csv.NewWriter(c.Writer)
		date := func(at *time.Time) string {
			if at == nil {
				return ""
			}
			return at.UTC().Format(time.RFC3339)
		}
		_ = w.Write([]string{"name", "email", "role", "status", "two_factor", "recovery_key", "used_bytes", "quota_bytes", "groups", "created_at", "last_seen"})
		for _, p := range all {
			if err := t.goOn(); err != nil {
				return err
			}
			quota := ""
			if p.QuotaBytes != nil {
				quota = strconv.FormatInt(*p.QuotaBytes, 10)
			}
			_ = w.Write([]string{cell(p.FullName), cell(p.Email), string(p.Role), p.Status, strconv.FormatBool(p.TOTPEnabled), strconv.FormatBool(p.RecoveryKeySetAt != nil),
				strconv.FormatInt(p.UsedBytes, 10), quota, cell(strings.Join(p.Groups, ", ")), date(&p.CreatedAt), date(p.LastActive)})
		}
		w.Flush()
		return w.Error()
	})
}

// cell keeps a spreadsheet from taking somebody's name for a formula.
func cell(s string) string {
	if s != "" && strings.ContainsRune("=+-@\t\r\n", rune(s[0])) {
		return "'" + s
	}
	return s
}

// getPerson — GET /api/admin/people/:id.
func (h *Handler) getPerson(c *gin.Context) {
	id, ok := pathID(c, "id")
	if !ok {
		return
	}
	h.showPerson(c, http.StatusOK, id)
}

func (h *Handler) showPerson(c *gin.Context, status int, id uuid.UUID) {
	doing := "loading a person"
	u, err := h.DB.GetUser(c, id)
	if err != nil {
		h.fail(c, doing, err)
		return
	}
	space, err := h.DB.PersonalSpace(c, id)
	if err != nil {
		h.fail(c, doing, err)
		return
	}
	groups, err := h.DB.GroupsOf(c, id)
	if err != nil {
		h.fail(c, doing, err)
		return
	}
	open, err := h.DB.ListSessions(c, id, 100)
	if err != nil {
		h.fail(c, doing, err)
		return
	}
	keys, err := h.DB.ListPasskeys(c, id)
	if err != nil {
		h.fail(c, doing, err)
		return
	}
	stake, err := h.DB.GetVaultStake(c, id)
	if err != nil {
		h.fail(c, doing, err)
		return
	}
	row := db.PersonRow{User: *u, UsedBytes: space.UsedBytes, QuotaBytes: space.QuotaBytes, Sessions: len(open)}
	in := make([]gin.H, len(groups))
	for i, g := range groups {
		in[i] = gin.H{"id": g.ID, "name": g.Name}
		row.Groups = append(row.Groups, g.Name)
	}
	c.JSON(status, gin.H{"person": staffPerson(c, &row), "space_id": space.ID, "groups": in, "passkeys": len(keys), "confidential": stake,
		"open_sessions": sessions(open, middleware.Signed(c).SessionID, false)})
}

// address reads a mail address, or answers.
func address(c *gin.Context, raw string) (string, bool) {
	at := db.NormalizeEmail(raw)
	if !db.ValidEmail(at) {
		refuse(c, http.StatusBadRequest, "EMAIL_INVALID", "that is not an email address")
		return "", false
	}
	return at, true
}

func fullName(c *gin.Context, raw string) (string, bool) {
	name, err := company.CleanName(raw, maxName)
	if err != nil {
		refuse(c, http.StatusBadRequest, "NAME_INVALID", "a name of 1 to 100 characters is needed")
		return "", false
	}
	return name, true
}

// createPerson — POST /api/admin/people.
func (h *Handler) createPerson(c *gin.Context) {
	var req struct {
		Email    string        `json:"email"`
		Name     string        `json:"name"`
		Role     company.Role  `json:"role"`
		Password passwordInput `json:"password"`
		Quota    field[int64]  `json:"quota_bytes"` // absent: the company's default
		Groups   []uuid.UUID   `json:"groups"`
	}
	if !read(c, &req) {
		return
	}
	at, ok := address(c, req.Email)
	if !ok {
		return
	}
	name, ok := fullName(c, req.Name)
	if !ok {
		return
	}
	if !req.Role.Valid() || !req.Quota.check(validQuota) || len(req.Groups) > 100 {
		invalid(c, "the role, the quota or the groups are not valid")
		return
	}
	p, ok := h.newPassword(c, req.Password)
	if !ok {
		return
	}
	u, err := h.DB.CreatePerson(c, h.access.Actor(c), db.NewPerson{Email: at, FullName: name, Role: req.Role, Password: p, PasswordTTL: FirstPasswordFor,
		Quota: req.Quota.value, NoQuota: req.Quota.given && req.Quota.value == nil, Groups: req.Groups})
	if err != nil {
		h.fail(c, "adding a person", err)
		return
	}
	h.showPerson(c, http.StatusCreated, u.ID)
}

// changePerson — PATCH /api/admin/people/:id.
func (h *Handler) changePerson(c *gin.Context) {
	id, ok := pathID(c, "id")
	if !ok {
		return
	}
	var req struct {
		Name          *string      `json:"name"`
		Email         *string      `json:"email"`
		Quota         field[int64] `json:"quota_bytes"`
		DownloadLimit field[int64] `json:"download_limit"`
	}
	if !read(c, &req) {
		return
	}
	if !req.Quota.check(validQuota) || !req.DownloadLimit.check(validSpeed) {
		invalid(c, "a limit is out of range")
		return
	}
	change := db.PersonChange{Quota: req.Quota.change(), DownloadLimit: req.DownloadLimit.change()}
	if req.Name != nil {
		name, ok := fullName(c, *req.Name)
		if !ok {
			return
		}
		change.FullName = &name
	}
	if req.Email != nil {
		at, ok := address(c, *req.Email)
		if !ok {
			return
		}
		change.Email = &at
	}
	before, err := h.DB.GetUser(c, id)
	if err == nil {
		err = h.DB.ChangePerson(c, h.access.Actor(c), id, change)
	}
	if err != nil {
		h.fail(c, "changing a person", err)
		return
	}
	if change.Email != nil && *change.Email != before.Email {
		h.notify([]uuid.UUID{id}, noticeEmailChanged, map[string]any{"by": "admin"})
		h.Mail.Queue(email.AddressChanged(before.Email, time.Now())) // the old address, in case it was not wanted
	}
	h.showPerson(c, http.StatusOK, id)
}

// setRole — PUT /api/admin/people/:id/role. An owner may also give up being one.
func (h *Handler) setRole(c *gin.Context) {
	id, ok := pathID(c, "id")
	if !ok {
		return
	}
	var req struct {
		Role company.Role `json:"role"`
	}
	if !read(c, &req) {
		return
	}
	if !req.Role.Valid() {
		invalid(c, "unknown role")
		return
	}
	who, err := h.access.Actor(c), error(nil)
	if id == who.ID && middleware.Signed(c).Role == company.Owner && req.Role != company.Owner {
		err = h.DB.StepDown(c, who, req.Role)
	} else if err = h.DB.SetRole(c, who, id, req.Role); err == nil {
		h.notify([]uuid.UUID{id}, noticeRoleChanged, map[string]any{"role": req.Role})
	}
	if err != nil {
		h.fail(c, "changing a role", err)
		return
	}
	done(c)
}

// toPerson runs an action on somebody's account and tells them.
func (h *Handler) toPerson(doing string, do func(*gin.Context, db.Actor, uuid.UUID) error, after func(*gin.Context, *db.User)) gin.HandlerFunc {
	return func(c *gin.Context) {
		id, ok := pathID(c, "id")
		if !ok {
			return
		}
		if err := do(c, h.access.Actor(c), id); err != nil {
			h.fail(c, doing, err)
			return
		}
		if after != nil {
			if u, err := h.DB.GetUser(c, id); err == nil {
				after(c, u)
			}
		}
		done(c)
	}
}

func (h *Handler) suspendPerson(c *gin.Context) {
	id, ok := pathID(c, "id")
	if !ok {
		return
	}
	var req struct {
		Reason string `json:"reason"`
	}
	if !read(c, &req) {
		return
	}
	reason := strings.Join(strings.Fields(strings.ToValidUTF8(req.Reason, "")), " ")
	if len([]rune(reason)) > 300 {
		invalid(c, "the reason is too long")
		return
	}
	if err := h.DB.SuspendPerson(c, h.access.Actor(c), id, reason); err != nil {
		h.fail(c, "suspending an account", err)
		return
	}
	done(c)
}

// renewFirstPassword — POST /api/admin/people/:id/password: a new first password.
// What the old one protected stays closed until the person has the old password
// or the recovery key.
func (h *Handler) renewFirstPassword(c *gin.Context) {
	id, ok := pathID(c, "id")
	if !ok {
		return
	}
	var req struct {
		Password passwordInput `json:"password"`
	}
	if !read(c, &req) {
		return
	}
	p, ok := h.newPassword(c, req.Password)
	if !ok {
		return
	}
	if err := h.DB.ResetPassword(c, h.access.Actor(c), id, p, FirstPasswordFor); err != nil {
		h.fail(c, "giving a new first password", err)
		return
	}
	if u, err := h.DB.GetUser(c, id); err == nil {
		h.tellOwner(c, u, noticePasswordReset, map[string]any{"by": "admin"}, "An administrator gave your account a new first password. The old one no longer works.")
	}
	done(c)
}

func (h *Handler) secondFactorGone(c *gin.Context, u *db.User) {
	h.tellOwner(c, u, noticeTwoFactorReset, map[string]any{"by": "admin"}, "An administrator switched two-factor authentication off for your account and removed its passkeys.")
}

// deletePerson — DELETE /api/admin/people/:id. Their files go with them, or
// become a team folder. What only they could read is gone in either case.
func (h *Handler) deletePerson(c *gin.Context) {
	id, ok := pathID(c, "id")
	if !ok {
		return
	}
	var req struct {
		Confirm    string     `json:"confirm"` // their mail address
		TeamFolder string     `json:"team_folder"`
		Manager    *uuid.UUID `json:"manager"`
	}
	if !read(c, &req) {
		return
	}
	u, err := h.DB.GetUser(c, id)
	if err != nil {
		h.fail(c, "deleting a person", err)
		return
	}
	if db.NormalizeEmail(req.Confirm) != u.Email {
		refuse(c, http.StatusConflict, "CONFIRM_MISMATCH", "the address to confirm with is not the account's")
		return
	}
	var heir db.Heir
	var folder uuid.UUID // their space, which becomes the team folder
	if req.TeamFolder != "" {
		if heir.TeamFolder, ok = title(c, req.TeamFolder); !ok {
			return
		}
		if req.Manager == nil || *req.Manager == id {
			invalid(c, "manager is needed")
			return
		}
		heir.Manager = *req.Manager
		space, err := h.DB.PersonalSpace(c, id)
		if err != nil {
			h.fail(c, "deleting a person", err)
			return
		}
		folder = space.ID
	}
	if err := h.DB.DeletePerson(c, h.access.Actor(c), id, heir); err != nil {
		h.fail(c, "deleting a person", err)
		return
	}
	if req.TeamFolder != "" {
		h.tellShared(c, db.GrantTarget{Space: folder}, db.Principal{UserID: &heir.Manager}, db.RoleManage)
	}
	done(c)
}

func (h *Handler) personSignIns(c *gin.Context) {
	id, ok := pathID(c, "id")
	if !ok {
		return
	}
	h.answerSignIns(c, id)
}

func (h *Handler) endPersonSession(c *gin.Context) {
	id, ok := pathID(c, "session")
	if !ok {
		return
	}
	if err := h.DB.EndSessionOf(c, h.access.Actor(c), id); err != nil {
		h.fail(c, "ending a session", err)
		return
	}
	done(c)
}

// allSessions — GET /api/admin/sessions: who is signed in now.
func (h *Handler) allSessions(c *gin.Context) {
	limit, _ := page(c, 100, 500)
	all, err := h.DB.ListSessions(c, uuid.Nil, limit)
	if err != nil {
		h.fail(c, "listing sessions", err)
		return
	}
	c.JSON(http.StatusOK, gin.H{"sessions": sessions(all, middleware.Signed(c).SessionID, true)})
}

// ── Groups ──────────────────────────────────────────────────────────────────

// title reads the name of a group or a team folder, or answers.
func title(c *gin.Context, raw string) (string, bool) {
	name, err := company.CleanName(raw, 100)
	if err != nil {
		refuse(c, http.StatusBadRequest, "BAD_NAME", "a name of 1 to 100 characters is needed")
		return "", false
	}
	return name, true
}

// about reads a description, or answers.
func about(c *gin.Context, raw string) (string, bool) {
	text := strings.TrimSpace(strings.ToValidUTF8(raw, ""))
	if len([]rune(text)) > 500 {
		invalid(c, "the description is too long")
		return "", false
	}
	return text, true
}

type groupInput struct {
	Name        string `json:"name"`
	Description string `json:"description"`
}

func (g *groupInput) read(c *gin.Context) (ok bool) {
	if !read(c, g) {
		return false
	}
	if g.Name, ok = title(c, g.Name); ok {
		g.Description, ok = about(c, g.Description)
	}
	return ok
}

func (h *Handler) createGroup(c *gin.Context) {
	var g groupInput
	if !g.read(c) {
		return
	}
	id, err := h.DB.CreateGroup(c, h.access.Actor(c), g.Name, g.Description)
	if err != nil {
		h.fail(c, "making a group", err)
		return
	}
	c.JSON(http.StatusCreated, gin.H{"id": id})
}

func (h *Handler) changeGroup(c *gin.Context) {
	id, ok := pathID(c, "id")
	if !ok {
		return
	}
	var g groupInput
	if !g.read(c) {
		return
	}
	if err := h.DB.ChangeGroup(c, h.access.Actor(c), id, g.Name, g.Description); err != nil {
		h.fail(c, "changing a group", err)
		return
	}
	done(c)
}

func (h *Handler) deleteGroup(c *gin.Context) {
	id, ok := pathID(c, "id")
	if !ok {
		return
	}
	if err := h.DB.DeleteGroup(c, h.access.Actor(c), id); err != nil {
		h.fail(c, "deleting a group", err)
		return
	}
	done(c)
}

func (h *Handler) groupMembers(c *gin.Context) {
	id, ok := pathID(c, "id")
	if !ok {
		return
	}
	all, err := h.DB.GroupMembers(c, id)
	if err != nil {
		h.fail(c, "listing the people in a group", err)
		return
	}
	c.JSON(http.StatusOK, gin.H{"people": people(all)})
}

// setMember — PUT and DELETE /api/admin/groups/:id/members/:person.
func (h *Handler) setMember(member bool) gin.HandlerFunc {
	return func(c *gin.Context) {
		group, ok := pathID(c, "id")
		if !ok {
			return
		}
		person, ok := pathID(c, "person")
		if !ok {
			return
		}
		if err := h.DB.SetGroupMember(c, h.access.Actor(c), group, person, member); err != nil {
			h.fail(c, "changing who is in a group", err)
			return
		}
		done(c)
	}
}
