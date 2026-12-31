package db_test

import (
	"io"
	"strings"

	"github.com/google/uuid"

	"avikeep/internal/blob"
	"avikeep/internal/confidential/spacetest"
	"avikeep/internal/db"
	"avikeep/internal/dbtest"
)

func reader(s string) io.Reader { return strings.NewReader(s) }

// content stores a blob that is not in use yet.
func (w *world) content(s string) blob.Info {
	w.Helper()
	b, err := w.blobs.Put(w.ctx, reader(s), int64(len(s)))
	w.ok(err)
	w.ok(w.d.AddBlob(w.ctx, b))
	return b
}

// identity makes a person's keys for sharing documents.
func (w *world) identity(who db.Actor) {
	w.Helper()
	_, err := w.d.EnsureIdentityKeys(w.ctx, who.ID, db.IdentityKeys{Alg: 1, PublicKEM: "kem-" + who.Email, PublicSig: "sig-" + who.Email, WrappedPrivate: "private"})
	w.ok(err)
}

func (w *world) document(who db.Actor, kind string) uuid.UUID {
	w.Helper()
	id := uuid.New()
	_, err := w.d.CreateDocument(w.ctx, who.ID, db.NewDocument{ID: id, Kind: kind, TitleEnc: "2.title", Content: "2.content", WrappedKey: "2.key", Alg: 1}, 100)
	w.ok(err)
	return id
}

// office moves a document to Office mode.
func (w *world) office(who db.Actor, document uuid.UUID, content, format, key string) {
	w.Helper()
	c, err := w.d.GetDocumentContent(w.ctx, who.ID, document)
	w.ok(err)
	w.ok(w.d.ConvertToCollaborative(w.ctx, who, document, db.Conversion{Content: w.content(content), Format: format, DocKey: key, Revision: c.Revision}))
}

func (w *world) used(who db.Actor) int64 {
	w.Helper()
	return value[int64](w, `SELECT used_bytes FROM spaces WHERE owner_id = $1`, who.ID)
}

func sharedKey(to db.Actor, role int16) db.SharedKey {
	return db.SharedKey{RecipientID: to.ID, Role: role, EphemeralPub: "eph", WrappedKey: "wrapped", Signature: "signature"}
}

// vaultWrite writes to somebody's Vault with the right list, as a browser
// does: it works out the list first and then sends both.
func (w *world) vaultWrite(who db.Actor, ev db.Event, write func(db.VaultTx) error) error {
	w.Helper()
	seq := value[int64](w, `SELECT manifest_seq + 1 FROM vault_keyrings WHERE user_id = $1`, who.ID)
	root, err := db.VaultRootAfter(w.ctx, w.d, who.ID, seq, write)
	if err != nil {
		return err
	}
	return w.d.VaultWrite(w.ctx, who, db.VaultProof{Seq: seq, Root: root, Sig: "sig"}, ev, write)
}

// fillEncrypted gives a person something of everything that is encrypted in
// the browser, and shares a document in both directions with another one.
func fillEncrypted(w *world, who, other db.Actor) {
	w.Helper()
	w.ok(w.d.CreateVault(w.ctx, who, vaultPIN(1), "account-wrap", vaultSession("vault-"+who.Email, "")))
	folder, item := uuid.New(), uuid.New()
	w.ok(w.vaultWrite(who, db.Event{}, func(v db.VaultTx) error {
		if _, err := v.CreateFolder(w.ctx, folder, "2.folder"); err != nil {
			return err
		}
		_, err := v.CreateItem(w.ctx, item, "login", &folder, true, "2.item")
		return err
	}))
	me := w.insider(who)
	space := w.confidential(me)
	w.writes(&space, me, []spacetest.Put{space.Item(uuid.New(), w.sent(space, me, "confidential"))})
	w.sent(space, me, "on its way")

	w.identity(who)
	w.identity(other)
	mine, theirs := w.document(who, "document"), w.document(other, "spreadsheet")
	w.ok(w.d.ShareDocument(w.ctx, who.ID, mine, 0, 1, sharedKey(other, db.DocumentViewer)))
	w.ok(w.d.ShareDocument(w.ctx, other.ID, theirs, 0, 1, sharedKey(who, db.DocumentEditor)))
	w.ok(w.d.PutKeyPin(w.ctx, who.ID, other.ID, "pin"))
	office := w.document(who, "presentation")
	w.office(who, office, "office", "pptx", "key-"+office.String())
	_, err := w.d.OpenOffice(w.ctx, who, office)
	w.ok(err)
	_, err = w.d.CreateDocumentFolder(w.ctx, who.ID, uuid.New(), "2.name", "blue", 10)
	w.ok(err)
	_, err = w.d.SaveAIConversation(w.ctx, uuid.New(), who.ID, "2.title", "2.body", 0, 10)
	w.ok(err)

	plan, manifest, data := uuid.New(), uuid.New(), uuid.New()
	w.ok(w.d.CreateBackupPlan(w.ctx, who, plan, "2.key", "2.config", 0, 20))
	w.ok(w.d.InsertBackupPack(w.ctx, who.ID, plan, db.BackupPack{ID: manifest, Kind: "manifest", SizeBytes: 8, SHA256: dbtest.Hex(32)}, w.content("manifest")))
	w.ok(w.d.InsertBackupPack(w.ctx, who.ID, plan, db.BackupPack{ID: data, Kind: "data", SizeBytes: 4, SHA256: dbtest.Hex(32)}, w.content("data")))
	_, missing, err := w.d.CommitBackupSnapshot(w.ctx, who.ID, plan, db.NewBackupSnapshot{ID: uuid.New(), Manifest: manifest, Packs: []uuid.UUID{data}, SummaryEnc: "2.summary"}, 100)
	w.ok(err)
	if len(missing) != 0 {
		w.Fatalf("missing %v", missing)
	}
	w.ok(w.d.CreateNotification(w.ctx, who.ID, "test", nil))
	w.ok(w.d.SetNotificationPreferences(w.ctx, who.ID, db.NotificationPreferences{}))
	w.ok(w.d.SetUserPreferences(w.ctx, who.ID, db.UserPreferences{Timezone: "auto", LocaleRegion: "auto", TimeFormat: "24h", DateFormat: "auto", WeekStart: "auto"}))
	_, err = w.d.AddPasskey(w.ctx, who, db.Passkey{CredentialID: []byte(who.Email), PublicKey: []byte("key"), Name: "Laptop", KeyCapable: true}, 10)
	w.ok(err)
	w.ok(w.d.ReplaceBackupCodes(w.ctx, who, []string{"one", "two"}))
	w.ok(w.d.StartEmailChange(w.ctx, who, "new-"+who.Email, "code"))
	_, err = w.d.SetRecoveryKey(w.ctx, who, "verifier", "r1.wrapped", value[string](w, `SELECT master_key_check FROM users WHERE id = $1`, who.ID))
	w.ok(err)
}
