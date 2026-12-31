package api

import (
	"encoding/base64"
	"net/http"
	"slices"
	"strconv"
	"strings"
	"time"

	"github.com/gin-gonic/gin"
	"github.com/google/uuid"

	"avikeep/internal/db"
	"avikeep/internal/middleware"
	"avikeep/internal/secalert"
)

// ─── What is in the Vault ───────────────────────────────────────────────────
//
// Everything a person writes here is encrypted in the browser, bound to the
// item's id and type. The server sees types, folders, stars and dates, checks
// sizes, and stores. It cannot judge what is inside.
//
// Every change carries the header X-Vault-Manifest: "<seq>.<root>.<signature>",
// the signed list of the whole Vault as it is after the change
// (internal/db/vault_items.go). The browser checks that list whenever the Vault
// opens, so it notices when somebody changed the database.

const (
	vaultItemsMost   = 5000
	vaultFoldersMost = 200
	vaultItemMost    = 64 << 10 // characters of one sealed item
	vaultNameMost    = 2048     // characters of one sealed folder name
	vaultBatchMost   = 500
)

// A trust item is not for people: it holds what a browser remembers about the
// members and the contents of confidential spaces, protected like all the rest.
var vaultTypes = []string{"login", "note", "apikey", "totp", "file", "recovery", "trust"}

// vaultProblems are what a browser can find when it checks a signed list.
var vaultProblems = []string{"signature", "rollback", "contents"}

// sealedText reports whether s looks like something the browser encrypted: the
// base64 of a nonce, at least one byte and a tag.
func sealedText(s string, most int) bool {
	if len(s) > most {
		return false
	}
	raw, err := base64.StdEncoding.Strict().DecodeString(s)
	return err == nil && len(raw) > 12+16 && base64.StdEncoding.EncodedLen(len(raw)) == len(s)
}

// vaultProof reads the signed list that goes with a change, or answers.
func vaultProof(c *gin.Context) (db.VaultProof, bool) {
	parts := strings.Split(c.GetHeader("X-Vault-Manifest"), ".")
	if len(parts) == 3 {
		seq, err := strconv.ParseInt(parts[0], 10, 64)
		if err == nil && seq > 0 && seq < 1<<53 && validDigest(parts[1]) && validBase64(parts[2], 64) {
			return db.VaultProof{Seq: seq, Root: parts[1], Sig: parts[2]}, true
		}
	}
	refuse(c, http.StatusBadRequest, "MANIFEST_REQUIRED", "a change to the vault needs its signed list")
	return db.VaultProof{}, false
}

// writeVault does one signed change, or answers.
func (h *Handler) writeVault(c *gin.Context, doing string, ev db.Event, write func(db.VaultTx) error) bool {
	proof, ok := vaultProof(c)
	if !ok {
		return false
	}
	if err := h.DB.VaultWrite(c, h.access.Actor(c), proof, ev, write); err != nil {
		h.fail(c, doing, err)
		return false
	}
	return true
}

// vaultItems — GET /api/vault/items: everything, still encrypted, with the
// signed list, as it was at one moment.
func (h *Handler) vaultItems(c *gin.Context) {
	items, folders, manifest, err := h.DB.VaultSnapshot(c, middleware.UserID(c))
	if err != nil {
		h.fail(c, "loading the vault", err)
		return
	}
	c.JSON(http.StatusOK, gin.H{"items": list(items), "folders": list(folders), "manifest": manifest})
}

type vaultItemInput struct {
	ID       uuid.UUID  `json:"id"` // from the browser: the encryption is bound to it
	Type     string     `json:"item_type"`
	Folder   *uuid.UUID `json:"folder_id"`
	Favorite bool       `json:"favorite"`
	Data     string     `json:"data"`
}

func (i *vaultItemInput) valid() bool {
	return i.ID != uuid.Nil && slices.Contains(vaultTypes, i.Type) && sealedText(i.Data, vaultItemMost)
}

type vaultFolderInput struct {
	ID   uuid.UUID `json:"id"`
	Name string    `json:"name_enc"`
}

func (f *vaultFolderInput) valid() bool { return f.ID != uuid.Nil && sealedText(f.Name, vaultNameMost) }

// addToVault — POST /api/vault/items: new items and the folders they go in, as
// one change. Importing a list of passwords is this too.
func (h *Handler) addToVault(c *gin.Context) {
	var req struct {
		Folders []vaultFolderInput `json:"folders"`
		Items   []vaultItemInput   `json:"items"`
	}
	if !read(c, &req) {
		return
	}
	bad := len(req.Items)+len(req.Folders) == 0 || len(req.Items) > vaultBatchMost || len(req.Folders) > vaultFoldersMost ||
		slices.ContainsFunc(req.Items, func(i vaultItemInput) bool { return !i.valid() }) ||
		slices.ContainsFunc(req.Folders, func(f vaultFolderInput) bool { return !f.valid() })
	if bad {
		invalid(c, "between 1 and "+strconv.Itoa(vaultBatchMost)+" encrypted items are needed")
		return
	}
	type stamp struct {
		ID        uuid.UUID `json:"id"`
		CreatedAt time.Time `json:"created_at"`
		UpdatedAt time.Time `json:"updated_at"`
	}
	var items, folders []stamp
	types := map[string]int{}
	for _, i := range req.Items {
		types[i.Type]++
	}
	ev := db.Event{Action: "vault.items_added", Details: map[string]any{"items": len(req.Items), "folders": len(req.Folders), "types": types}}
	if h.writeVault(c, "adding to the vault", ev, func(v db.VaultTx) error {
		items, folders = nil, nil
		haveItems, haveFolders, err := v.Counts(c)
		if err != nil {
			return err
		}
		if haveItems+len(req.Items) > vaultItemsMost || haveFolders+len(req.Folders) > vaultFoldersMost {
			return db.ErrVaultFull
		}
		for _, f := range req.Folders {
			made, err := v.CreateFolder(c, f.ID, f.Name)
			if err != nil {
				return err
			}
			folders = append(folders, stamp{made.ID, made.CreatedAt, made.CreatedAt})
		}
		for _, i := range req.Items {
			made, err := v.CreateItem(c, i.ID, i.Type, i.Folder, i.Favorite, i.Data)
			if err != nil {
				return err
			}
			items = append(items, stamp{made.ID, made.CreatedAt, made.UpdatedAt})
		}
		return nil
	}) {
		c.JSON(http.StatusCreated, gin.H{"items": list(items), "folders": list(folders)})
	}
}

// changeVaultItem — PUT /api/vault/items/:id. The type of an item never changes.
func (h *Handler) changeVaultItem(c *gin.Context) {
	id, ok := pathID(c, "id")
	if !ok {
		return
	}
	var req vaultItemInput
	if !read(c, &req) {
		return
	}
	if !sealedText(req.Data, vaultItemMost) {
		invalid(c, "the item is too large or not encrypted")
		return
	}
	if h.writeVault(c, "changing a vault item", db.Event{Action: "vault.item_changed", TargetType: "vault_item", TargetID: id.String()},
		func(v db.VaultTx) error { return v.UpdateItem(c, id, req.Folder, req.Favorite, req.Data) }) {
		done(c)
	}
}

// starVaultItem — PUT and DELETE /api/vault/items/:id/star.
func (h *Handler) starVaultItem(on bool) gin.HandlerFunc {
	return func(c *gin.Context) {
		id, ok := pathID(c, "id")
		if !ok {
			return
		}
		if h.writeVault(c, "marking a vault item", db.Event{}, func(v db.VaultTx) error { return v.SetFavorite(c, id, on) }) {
			done(c)
		}
	}
}

func (h *Handler) deleteVaultItem(c *gin.Context) {
	id, ok := pathID(c, "id")
	if !ok {
		return
	}
	if h.writeVault(c, "deleting a vault item", db.Event{Action: "vault.item_deleted", TargetType: "vault_item", TargetID: id.String()},
		func(v db.VaultTx) error { return v.DeleteItem(c, id) }) {
		done(c)
	}
}

func (h *Handler) renameVaultFolder(c *gin.Context) {
	id, ok := pathID(c, "id")
	if !ok {
		return
	}
	var req vaultFolderInput
	if !read(c, &req) {
		return
	}
	if !sealedText(req.Name, vaultNameMost) {
		invalid(c, "the name is too long or not encrypted")
		return
	}
	if h.writeVault(c, "renaming a vault folder", db.Event{}, func(v db.VaultTx) error { return v.RenameFolder(c, id, req.Name) }) {
		done(c)
	}
}

// deleteVaultFolder — DELETE /api/vault/folders/:id. What was in it stays,
// outside of any folder.
func (h *Handler) deleteVaultFolder(c *gin.Context) {
	id, ok := pathID(c, "id")
	if !ok {
		return
	}
	if h.writeVault(c, "deleting a vault folder", db.Event{Action: "vault.folder_deleted", TargetType: "vault_folder", TargetID: id.String()},
		func(v db.VaultTx) error { return v.DeleteFolder(c, id) }) {
		done(c)
	}
}

// signVault — PUT /api/vault/manifest: signs what is there, as the first list or
// because the owner looked at a warning and accepts it.
func (h *Handler) signVault(c *gin.Context) {
	ev := db.Event{}
	if p, ok := vaultProof(c); !ok {
		return
	} else if p.Seq > 1 {
		ev = db.Event{Action: "vault.contents_accepted", Details: map[string]any{"seq": p.Seq}}
	}
	if h.writeVault(c, "signing the vault", ev, nil) {
		done(c)
	}
}

// vaultDiffers — POST /api/vault/integrity-alert: the browser found that the
// Vault is not what its owner signed. The owner sees the details in the browser;
// this makes sure that it is recorded and that administrators hear about it, at
// most once an hour.
func (h *Handler) vaultDiffers(c *gin.Context) {
	var req struct {
		Problem string `json:"problem"`
		Changed int    `json:"changed"`
		Missing int    `json:"missing"`
		Extra   int    `json:"extra"`
	}
	if !read(c, &req) {
		return
	}
	count := func(n int) bool { return n >= 0 && n <= 100_000 }
	if !slices.Contains(vaultProblems, req.Problem) || !count(req.Changed) || !count(req.Missing) || !count(req.Extra) {
		invalid(c, "unknown problem")
		return
	}
	details := map[string]any{"problem": req.Problem, "changed": req.Changed, "missing": req.Missing, "extra": req.Extra}
	due, err := h.DB.VaultIntegrityAlertDue(c, h.access.Actor(c), details)
	if err != nil {
		h.fail(c, "recording that a vault differs", err)
		return
	}
	if due {
		h.notify([]uuid.UUID{middleware.UserID(c)}, noticeVaultDiffers, map[string]any{"problem": req.Problem})
		h.Raise(c.Request.Context(), db.AlertEvent{Severity: "high", Category: secalert.VaultChanged, IP: c.ClientIP(), UserID: middleware.UserID(c), Metadata: details})
	}
	c.JSON(http.StatusOK, gin.H{"notified": due})
}
