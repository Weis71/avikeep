package api

import (
	"context"
	"log"
	"net/http"
	"slices"
	"strconv"

	"github.com/gin-gonic/gin"
	"github.com/google/uuid"

	"avikeep/internal/company"
	"avikeep/internal/confidential"
	"avikeep/internal/db"
	"avikeep/internal/middleware"
	"avikeep/internal/secalert"
)

// ─── Confidential spaces ────────────────────────────────────────────────────
//
// Shared areas in the Vault for what only some people may see: salaries, HR
// files, accounts. Browsers encrypt names, folders, dates and contents, and
// sign who is a member and what is there (internal/confidential). The server
// stores, checks the signatures, and hands out what somebody is a member of.
//
// A space does not exist for anybody else: owners and administrators of the
// company get the same answer as for an id that nobody ever used. There is no
// permission, no visit and no setting that changes this.

const (
	spacesMost        = 100       // that one person manages
	spaceItemsMost    = 20_000    // in one space
	spaceChangesMost  = 500       // items in one change
	spaceContentsMost = 100       // of one item: now and in earlier versions
	spaceNameMost     = 4 << 10   // characters of a sealed name
	spaceItemMost     = 44 << 10  // characters of a sealed description
	spaceNoteMost     = 11 << 10  // characters of a sealed note
	statementMost     = 128 << 10 // characters of a statement about its members
)

// ── The person ──────────────────────────────────────────────────────────────

// vaultIdentity — GET /api/vault/identity: the person's keys for confidential
// spaces, with the private halves sealed under their Vault's key.
func (h *Handler) vaultIdentity(c *gin.Context) {
	i, err := h.DB.GetVaultIdentity(c, middleware.UserID(c))
	if err != nil {
		h.fail(c, "loading the keys for confidential spaces", err)
		return
	}
	c.JSON(http.StatusOK, i)
}

// makeVaultIdentity — POST /api/vault/identity: the first keys count. The
// answer is what is stored, which may come from another tab.
func (h *Handler) makeVaultIdentity(c *gin.Context) {
	var req db.VaultIdentity
	if !read(c, &req) {
		return
	}
	who := middleware.UserID(c)
	own := confidential.Identity{User: who, KEM: req.PublicKEM, Sig: req.PublicSig}
	if !publicKey(req.PublicKEM) || !own.Valid(req.Proof) || !sealedText(req.PrivateEnc, 2048) {
		invalid(c, "invalid keys")
		return
	}
	i, err := h.DB.EnsureVaultIdentity(c, who, req)
	if err != nil {
		h.fail(c, "storing the keys for confidential spaces", err)
		return
	}
	c.JSON(http.StatusOK, i)
}

// vaultPerson — GET /api/vault/people/:id: somebody's public keys, to take them
// into a space. Whether these are really theirs is for people to compare: the
// browser shows a safety code.
func (h *Handler) vaultPerson(c *gin.Context) {
	id, ok := pathID(c, "id")
	if !ok {
		return
	}
	p, err := h.DB.FindVaultPerson(c, id)
	if err == nil && p.PublicKEM == nil {
		err = db.ErrNoVault
	}
	if err != nil {
		h.fail(c, "loading somebody's public keys", err)
		return
	}
	c.JSON(http.StatusOK, struct {
		*db.VaultPerson
		Avatar string `json:"avatar"`
	}{p, avatarAddress(p.ID, p.AvatarAt)})
}

// ── Spaces ──────────────────────────────────────────────────────────────────

type vaultSpaceJSON struct {
	db.VaultSpace
	Role string `json:"role"`
}

func vaultSpaceInfo(s db.VaultSpace) vaultSpaceJSON { return vaultSpaceJSON{s, roleNames[s.Role]} }

// mayCreateConfidential says whether the company lets this person make
// confidential spaces.
func mayCreateConfidential(s *db.Signed) bool {
	return s.Company.Policy.ConfidentialCreators == company.Everyone || s.Role.Elevated()
}

// vaultSpaces — GET /api/vault/spaces: those the person is in.
func (h *Handler) vaultSpaces(c *gin.Context) {
	all, err := h.DB.ListVaultSpaces(c, middleware.UserID(c))
	if err != nil {
		h.fail(c, "listing confidential spaces", err)
		return
	}
	out := make([]vaultSpaceJSON, len(all))
	for i, s := range all {
		out[i] = vaultSpaceInfo(s)
	}
	c.JSON(http.StatusOK, gin.H{"spaces": out, "may_create": mayCreateConfidential(middleware.Signed(c))})
}

type vaultMemberJSON struct {
	db.VaultMember
	Avatar string `json:"avatar"`
	Role   string `json:"role"`
}

// vaultSpace — GET /api/vault/spaces/:id?have=<state number>: everything a
// browser needs to check and open a space. When it has an earlier state, items
// are those that changed since then (since), and gone those that were deleted.
func (h *Handler) vaultSpace(c *gin.Context) {
	id, ok := pathID(c, "id")
	if !ok {
		return
	}
	have, _ := strconv.ParseInt(c.Query("have"), 10, 64)
	s, err := h.DB.OpenVaultSpace(c, h.access.Actor(c), id, have)
	if err != nil {
		h.fail(c, "opening a confidential space", err)
		return
	}
	members := make([]vaultMemberJSON, len(s.Members))
	for i, m := range s.Members {
		members[i] = vaultMemberJSON{m, avatarAddress(m.ID, m.AvatarAt), roleNames[m.Role]}
	}
	c.JSON(http.StatusOK, gin.H{"space": vaultSpaceInfo(s.Space), "state": gin.H{"seq": s.Space.StateSeq, "by": s.StateBy, "signature": s.StateSignature},
		"log": s.Log, "epochs": list(s.Epochs), "members": members, "items": list(s.Items), "gone": list(s.Gone), "since": s.Since})
}

// spaceState is the signature that goes with every change: over the space as it
// is after it.
type spaceState struct {
	Seq       int64  `json:"seq"`
	Signature string `json:"signature"`
}

func (s spaceState) valid() bool {
	return s.Seq > 0 && s.Seq < 1<<53 && validBase64(s.Signature, 64)
}

// spaceStatement is a statement about who is in a space, with what goes with it.
type spaceStatement struct {
	Statement string `json:"statement"`
	Signature string `json:"signature"`
	Keys      []struct {
		UserID uuid.UUID `json:"user_id"`
		KeyEnc string    `json:"key_enc"`
	} `json:"keys"`
	NameEnc     string     `json:"name_enc"`
	PreviousEnc string     `json:"previous_enc"`
	State       spaceState `json:"state"`
}

// change checks the form of a statement, or answers. Whether it is allowed is
// decided where it is stored, with the space locked.
func (r *spaceStatement) change(c *gin.Context) (db.VaultSpaceChange, bool) {
	out := db.VaultSpaceChange{Statement: r.Statement, Signature: r.Signature, Keys: map[uuid.UUID]string{}, NameEnc: r.NameEnc, PreviousEnc: r.PreviousEnc,
		Seq: r.State.Seq, StateSignature: r.State.Signature}
	st, err := (*confidential.Statement)(nil), confidential.ErrInvalid
	if len(r.Statement) <= statementMost {
		st, err = confidential.Parse(r.Statement)
	}
	if err != nil {
		refuse(c, http.StatusBadRequest, "STATEMENT_INVALID", "the statement about who is in the space is not valid")
		return out, false
	}
	sound := validBase64(r.Signature, 64) && r.State.valid() && len(r.Keys) <= confidential.MostMembers &&
		(r.NameEnc == "" || under(int16(st.Epoch), r.NameEnc, spaceNameMost)) && (r.PreviousEnc == "" || documentKey(int16(st.Epoch), r.PreviousEnc))
	for _, k := range r.Keys {
		sound = sound && confidential.SealedKey(k.KeyEnc)
		out.Keys[k.UserID] = k.KeyEnc
	}
	if !sound || len(out.Keys) != len(r.Keys) {
		invalid(c, "invalid keys or signatures")
		return out, false
	}
	return out, true
}

// createVaultSpace — POST /api/vault/spaces.
func (h *Handler) createVaultSpace(c *gin.Context) {
	var req struct {
		ID uuid.UUID `json:"id"`
		spaceStatement
	}
	if !read(c, &req) {
		return
	}
	if !mayCreateConfidential(middleware.Signed(c)) {
		refuse(c, http.StatusForbidden, "NOT_ALLOWED", "only administrators make confidential spaces here")
		return
	}
	if req.ID == uuid.Nil {
		invalid(c, "id is missing")
		return
	}
	change, ok := req.change(c)
	if !ok {
		return
	}
	out, err := h.DB.CreateVaultSpace(c, h.access.Actor(c), req.ID, change, spacesMost)
	if err != nil {
		h.fail(c, "making a confidential space", err)
		return
	}
	h.membersChanged(c, req.ID, out)
	c.JSON(http.StatusCreated, gin.H{"id": req.ID})
}

// changeVaultMembers — POST /api/vault/spaces/:id/members: a manager lets
// people in, takes them out, changes roles, or makes a new key.
func (h *Handler) changeVaultMembers(c *gin.Context) {
	id, ok := pathID(c, "id")
	if !ok {
		return
	}
	var req spaceStatement
	if !read(c, &req) {
		return
	}
	change, ok := req.change(c)
	if !ok {
		return
	}
	out, err := h.DB.ChangeVaultMembers(c, h.access.Actor(c), id, change)
	if err != nil {
		h.fail(c, "changing who is in a confidential space", err)
		return
	}
	h.membersChanged(c, id, out)
	done(c)
}

// membersChanged tells everybody whom a statement concerned. The server does
// not know what the space is called.
func (h *Handler) membersChanged(c *gin.Context, id uuid.UUID, m *db.VaultMembersChanged) {
	me, by := middleware.UserID(c), map[string]any{"by": middleware.Signed(c).FullName}
	h.notifyIf(slices.DeleteFunc(m.Added, func(p uuid.UUID) bool { return p == me }), noticeSpaceAdded, by, func(p db.NotificationPreferences) bool { return p.ShareAlerts })
	h.notify(m.Removed, noticeSpaceRemoved, by)
	h.spaceChanged(c, id, m.Removed...)
}

// spaceChanged tells the open tabs of everybody in a space (and of these
// people) to look again. It says nothing about which space, because a tab may
// be open while the Vault is locked.
func (h *Handler) spaceChanged(c *gin.Context, id uuid.UUID, also ...uuid.UUID) {
	people, err := h.DB.VaultSpaceMembers(c, id, db.RoleView)
	if err != nil {
		log.Printf("[vault] telling the members of a space: %v", err)
	}
	h.lookAgain(append(people, also...))
}

func (h *Handler) lookAgain(people []uuid.UUID) {
	for _, p := range people {
		h.hub.Send(p, "vault", gin.H{"kind": "spaces"})
	}
}

// leaveVaultSpace — POST /api/vault/spaces/:id/leave.
func (h *Handler) leaveVaultSpace(c *gin.Context) {
	id, ok := pathID(c, "id")
	if !ok {
		return
	}
	if err := h.DB.LeaveVaultSpace(c, h.access.Actor(c), id); err != nil {
		h.fail(c, "leaving a confidential space", err)
		return
	}
	h.spaceChanged(c, id, middleware.UserID(c))
	done(c)
}

// deleteVaultSpace — DELETE /api/vault/spaces/:id: with everything in it, for
// good.
func (h *Handler) deleteVaultSpace(c *gin.Context) {
	id, ok := pathID(c, "id")
	if !ok {
		return
	}
	others, err := h.DB.DeleteVaultSpace(c, h.access.Actor(c), id)
	if err != nil {
		h.fail(c, "deleting a confidential space", err)
		return
	}
	h.notify(others, noticeSpaceDeleted, map[string]any{"by": middleware.Signed(c).FullName})
	h.lookAgain(append(others, middleware.UserID(c)))
	done(c)
}

// TellRenewals tells the managers of spaces that need a new key, because
// somebody is gone who still knows the old one.
func (h *Handler) TellRenewals(ctx context.Context) error {
	managers, err := h.DB.VaultRenewals(ctx)
	if err != nil {
		return err
	}
	h.notify(managers, noticeSpaceRenew, nil)
	h.lookAgain(managers)
	return nil
}

// ── What is in a space ──────────────────────────────────────────────────────

// changeVaultSpace — POST /api/vault/spaces/:id/changes: new, changed and
// deleted items, or a new name, all in one signed step. With nothing to change
// it signs the space as it is, after a warning that a manager looked into.
func (h *Handler) changeVaultSpace(c *gin.Context) {
	id, ok := pathID(c, "id")
	if !ok {
		return
	}
	var req struct {
		Put []struct {
			ID       uuid.UUID   `json:"id"`
			MetaEnc  string      `json:"meta_enc"`
			Contents []uuid.UUID `json:"contents"`
		} `json:"put"`
		Delete  []uuid.UUID `json:"delete"`
		NameEnc string      `json:"name_enc"`
		NoteEnc *string     `json:"note_enc"`
		State   spaceState  `json:"state"`
	}
	if !read(c, &req) {
		return
	}
	change := db.VaultSpaceCommit{Seq: req.State.Seq, Signature: req.State.Signature, Delete: req.Delete, NameEnc: req.NameEnc, NoteEnc: req.NoteEnc}
	sound := req.State.valid() && len(req.Put)+len(req.Delete) <= spaceChangesMost
	epochOf := func(s string, most int) int {
		epoch, ok := envelope(s, most)
		sound = sound && ok
		return int(epoch)
	}
	if req.NameEnc != "" {
		change.NameEpoch = epochOf(req.NameEnc, spaceNameMost)
	}
	if req.NoteEnc != nil {
		change.NoteEpoch = epochOf(*req.NoteEnc, spaceNoteMost)
	}
	// Nothing may be named twice: neither an item nor what it holds.
	items, contents := map[uuid.UUID]bool{uuid.Nil: true}, map[uuid.UUID]bool{uuid.Nil: true}
	once := func(seen map[uuid.UUID]bool, ids ...uuid.UUID) {
		for _, id := range ids {
			sound = sound && !seen[id]
			seen[id] = true
		}
	}
	for _, p := range req.Put {
		sound = sound && len(p.Contents) <= spaceContentsMost
		once(items, p.ID)
		once(contents, p.Contents...)
		change.Put = append(change.Put, db.VaultSpacePut{ID: p.ID, MetaEnc: p.MetaEnc, Epoch: epochOf(p.MetaEnc, spaceItemMost), Contents: p.Contents})
	}
	once(items, req.Delete...)
	if !sound {
		invalid(c, "invalid change")
		return
	}
	if err := h.DB.CommitVaultSpace(c, h.access.Actor(c), id, change, spaceItemsMost); err != nil {
		h.fail(c, "changing a confidential space", err)
		return
	}
	h.spaceChanged(c, id)
	done(c)
}

// vaultSpaceHistory — GET /api/vault/spaces/:id/history?before=&limit=: for
// managers. note_enc holds the names of what was changed, readable for members
// only.
func (h *Handler) vaultSpaceHistory(c *gin.Context) {
	id, ok := pathID(c, "id")
	if !ok {
		return
	}
	limit, _ := page(c, 50, 200)
	before, _ := strconv.ParseInt(c.Query("before"), 10, 64)
	events, err := h.DB.VaultSpaceHistory(c, h.access.Actor(c), id, max(before, 0), limit+1)
	if err != nil {
		h.fail(c, "loading the history of a confidential space", err)
		return
	}
	more := len(events) > limit
	c.JSON(http.StatusOK, gin.H{"events": list(events[:min(limit, len(events))]), "more": more})
}

// vaultSpaceDiffers — POST /api/vault/spaces/:id/integrity-alert: a member's
// browser found that a space is not what was signed. Its managers and the
// administrators hear about it, at most once an hour.
func (h *Handler) vaultSpaceDiffers(c *gin.Context) {
	id, ok := pathID(c, "id")
	if !ok {
		return
	}
	var req struct {
		Problem string `json:"problem"`
	}
	if !read(c, &req) {
		return
	}
	if !slices.Contains(vaultProblems, req.Problem) {
		invalid(c, "unknown problem")
		return
	}
	news, err := h.DB.VaultSpaceDiffers(c, h.access.Actor(c), id, req.Problem)
	if err != nil {
		h.fail(c, "recording that a confidential space differs", err)
		return
	}
	if news {
		managers, err := h.DB.VaultSpaceMembers(c, id, db.RoleManage)
		if err != nil {
			log.Printf("[vault] telling the managers of a space: %v", err)
		}
		h.notify(managers, noticeSpaceDiffers, map[string]any{"problem": req.Problem})
		h.Raise(c.Request.Context(), db.AlertEvent{Severity: "high", Category: secalert.VaultChanged, IP: c.ClientIP(), UserID: middleware.UserID(c),
			Metadata: map[string]any{"problem": req.Problem, "confidential_space": id}})
	}
	c.JSON(http.StatusOK, gin.H{"notified": news})
}
