package api

import (
	"github.com/gin-gonic/gin"
	"github.com/google/uuid"

	"avikeep/internal/blob"
	"avikeep/internal/captchaframe"
	"avikeep/internal/company"
	"avikeep/internal/db"
	"avikeep/internal/live"
	"avikeep/internal/middleware"
	"avikeep/internal/onlyoffice"
)

// Routes builds the server's whole route table. What a route needs is written
// next to it: how far somebody has come with setting up their account
// (access.Session), a permission (access.Need), a recent proof that it is
// still them (access.Fresh), and a limit of its own.
func (h *Handler) Routes() (*gin.Engine, error) {
	cfg := h.Config
	h.access = middleware.NewAccess(h.DB, cfg.CookieSecure, h.Where)
	h.hub = live.NewHub(h.stillWelcome)
	var editor *onlyoffice.Client
	if cfg.OnlyOffice.Enabled() {
		editor = onlyoffice.NewClient(cfg.OnlyOffice.InternalURL, cfg.OnlyOffice.JWTSecret)
	}
	h.office = newOffice(editor)
	sites, err := middleware.NewSites(cfg.AppURL, cfg.FrontendOrigin)
	if err != nil {
		return nil, err
	}
	limits := middleware.NewRateLimits(h.DB.RateLimitStore(), h.access)
	limit := limits.Limit

	r := gin.New()
	r.ContextWithFallback = true // what a handler starts ends when the browser leaves
	if err := middleware.ConfigureClientIP(r, cfg.TrustedProxies); err != nil {
		return nil, err
	}
	r.Use(middleware.Recovery(), middleware.Logger(), h.Requests.Middleware(), middleware.SecurityHeaders(cfg.Production() && !cfg.OnThisComputerOnly()), middleware.LimitBodies())
	r.NoRoute(h404)

	// Limits count per person, and per address where nobody is signed in. What
	// comes from one address can be a whole office.
	const office = 20
	root := r.Group("/api", sites.OwnOnly(), limits.Flood("address", office*cfg.RateLimitRPS, office*cfg.RateLimitBurst, nil))
	person := limits.Flood("person", cfg.RateLimitRPS, cfg.RateLimitBurst, isContent)
	content := limit("files.content", 30, 120)

	// What a request may send: 64 KiB, unless the route says otherwise. Content
	// that goes straight to the disk is streamed; what has to be in memory as a
	// whole shares a budget. Conversations with a model have one of their own:
	// they can last many minutes, and saving a document must not wait for that.
	streamed, whole := middleware.Streamed, middleware.NewMemory(128<<20, 64<<20).Whole
	inTurn := middleware.NewMemory(128<<20, 64<<20).Whole

	// ── Without a session ────────────────────────────────────────────────
	root.GET("/health", health)
	root.GET("/system/status", h.welcome)
	siteKey := ""
	if cfg.TurnstileWidget() {
		siteKey = cfg.CaptchaSiteKey
	}
	captcha := captchaframe.New(siteKey)
	root.GET("/captcha/frame", captcha.Page)
	root.GET("/captcha/frame.js", captcha.Script)
	root.GET("/setup/status", limit("setup.status", 2, 20), h.setupStatus)
	root.POST("/setup/owner", limit("setup.owner", 0.2, 5), h.setUp)

	root.POST("/auth/prelogin", limit("auth.prelogin", 5, 50), h.preloginInfo)
	root.POST("/auth/login", limit("auth.login", 3, 30), h.signIn)
	root.POST("/auth/recover/key", limit("auth.recover_key", 0.5, 5), h.recoverKey)
	root.POST("/auth/recover/password", limit("auth.recover_password", 0.5, 5), h.recoverPassword)
	root.POST("/auth/recover/two-factor", limit("auth.recover_2fa", 0.5, 5), h.recoverTwoFactor)
	enter := root.Group("/auth/passkeys/sign-in", h.needPasskeys, limit("auth.passkey", 6, 60))
	enter.POST("/begin", h.beginPasskeySignIn)
	enter.POST("/finish", h.finishPasskeySignIn)

	// Public links: for people without an account.
	public := root.Group("/public/links", h.notMaintained)
	public.POST("/open", limit("links.open", 3, 30), h.openPublicLink)
	public.GET("/:id", h.showPublicLink)
	public.GET("/:id/items", h.publicFolder)
	public.GET("/:id/items/:item/content", content, h.publicContent)
	public.GET("/:id/archive", limit("links.archive", 0.2, 10), h.publicArchive)

	// ── With a session ───────────────────────────────────────────────────
	// always: also during maintenance, from a blocked network and before the
	// account is set up. The others follow the steps of setting it up.
	session := func(from middleware.Step) []gin.HandlerFunc { return []gin.HandlerFunc{h.access.Session(from), person} }
	fresh := h.access.Fresh()
	always := root.Group("", session(middleware.Always)...)
	always.GET("/auth/me", h.me)
	always.POST("/auth/logout", h.signOut)
	always.GET("/auth/preferences", h.getPreferences)
	always.PUT("/auth/preferences", h.setPreferences)
	always.GET("/announcements/active", h.shownAnnouncements)
	always.GET("/status", h.serviceStatus)

	ownPassword := root.Group("/auth", session(middleware.OwnPassword)...)
	ownPassword.POST("/reauth", limit("auth.reauth", 0.5, 5), h.reauth)
	ownPassword.GET("/locked-key", h.lockedKeyInfo)
	ownPassword.POST("/locked-key", limit("auth.locked_key", 0.5, 5), h.openLockedKey)
	ownPassword.POST("/first-password", limit("auth.first_password", 0.5, 5), fresh, h.ownPassword)

	recoveryKey := root.Group("/auth", session(middleware.RecoveryKey)...)
	recoveryKey.GET("/key", h.accountKey)
	recoveryKey.POST("/recovery-key", limit("auth.recovery_key", 0.5, 5), fresh, h.setRecoveryKey)

	secondFactor := root.Group("/auth/two-factor", session(middleware.SecondFactor)...)
	secondFactor.POST("/setup", limit("auth.2fa_setup", 0.5, 5), fresh, h.setUpTwoFactor)
	secondFactor.POST("/enable", limit("auth.2fa_enable", 0.5, 5), fresh, h.enableTwoFactor)
	secondFactor.GET("/backup-codes", h.countBackupCodes)

	ready := root.Group("", session(middleware.Ready)...)
	account := ready.Group("/auth")
	account.POST("/two-factor/disable", fresh, h.disableTwoFactor)
	account.POST("/two-factor/backup-codes", limit("auth.backup_codes", 0.5, 3), fresh, h.renewBackupCodes)
	account.POST("/password", limit("auth.change_password", 0.5, 5), h.changePassword)
	account.PUT("/name", h.setName)
	account.GET("/email-change", h.waitingEmailChange)
	account.POST("/email-change", limit("auth.email_change", 0.5, 5), fresh, h.startEmailChange)
	account.POST("/email-change/confirm", limit("auth.email_change_confirm", 2, 6), h.confirmEmailChange)
	account.POST("/email-change/resend", limit("auth.email_change_resend", 1, 3), h.resendEmailCode)
	account.DELETE("/email-change", h.cancelEmailChange)
	account.GET("/sessions", h.mySessions)
	account.DELETE("/sessions/:id", h.endMySession)
	account.DELETE("/sessions", h.endOtherSessions)
	account.GET("/sign-ins", h.mySignIns)
	account.GET("/notifications", h.getNotificationPreferences)
	account.PUT("/notifications", h.setNotificationPreferences)

	passkey := account.Group("/passkeys")
	passkey.GET("", h.listPasskeys)
	passkey.DELETE("/:id", fresh, h.removePasskey)
	passkey.POST("/register/begin", h.needPasskeys, fresh, h.beginPasskey)
	passkey.POST("/register/finish", h.needPasskeys, h.finishPasskey)
	passkey.POST("/:id/link/begin", h.needPasskeys, h.beginPasskeyLink)
	passkey.POST("/:id/link/finish", h.needPasskeys, h.finishPasskeyLink)

	ready.GET("/ws", sites.OwnSocket(), h.liveSocket)
	ready.GET("/notifications", h.listNotifications)
	ready.GET("/notifications/unread", h.countNotifications)
	ready.POST("/notifications/read", limit("notifications.read", 5, 30), h.readNotifications)

	// ── Files ────────────────────────────────────────────────────────────
	ready.PUT("/auth/avatar", limit("auth.avatar", 0.2, 5), streamed(maxAvatar), h.setAvatar)
	ready.DELETE("/auth/avatar", h.removeAvatar)
	ready.GET("/people", h.directory)
	ready.GET("/people/:id/avatar", content, h.avatar)
	ready.GET("/groups", h.listGroups)

	ready.GET("/spaces", h.listSpaces)
	ready.GET("/spaces/:id", h.getSpace)
	ready.GET("/spaces/:id/items", h.listFolder)
	ready.GET("/spaces/:id/insights", h.insights)
	ready.GET("/spaces/:id/index", h.index)
	ready.GET("/spaces/:id/trash", h.listTrash)
	ready.DELETE("/spaces/:id/trash", h.emptyTrash)
	ready.GET("/spaces/:id/visits", h.spaceVisits)
	ready.GET("/spaces/:id/activity", h.spaceActivity)
	ready.POST("/spaces/:id/visit", h.access.Need(company.OpenFiles), fresh, h.startVisit)
	ready.DELETE("/visits/:id", h.endVisit)

	ready.POST("/folders", h.createFolder)
	items := ready.Group("/items")
	items.GET("/recent", h.collection("listing recent files", h.recentItems))
	items.GET("/starred", h.collection("listing starred items", h.starredItems))
	items.GET("/shared-with-me", h.collection("listing what others shared", h.sharedWithMe))
	items.GET("/shared-by-me", h.collection("listing what one shared", h.sharedByMe))
	items.POST("/move", h.moveItems)
	items.POST("/copy", h.copyItems)
	items.POST("/trash", h.trashItems)
	items.POST("/restore", h.withIDs("restoring items", h.restoreTrash))
	items.POST("/purge", h.withIDs("deleting items for good", h.purgeTrash))
	items.GET("/:id", h.getItem)
	items.PATCH("/:id", h.renameItem)
	items.PUT("/:id/star", h.setStar(true))
	items.DELETE("/:id/star", h.setStar(false))
	items.GET("/:id/content", content, h.itemContent)
	items.GET("/:id/versions", h.listVersions)
	items.GET("/:id/versions/:version/content", content, h.versionContent)
	items.POST("/:id/versions/:version/restore", h.restoreVersion)
	items.DELETE("/:id/versions/:version", h.deleteVersion)
	items.GET("/:id/links", h.itemLinks)
	ready.GET("/archive", limit("files.archive", 0.2, 5), h.archive)
	ready.GET("/search", limit("files.search", 3, 20), h.search)

	ready.GET("/uploads", h.listUploads)
	ready.POST("/uploads", content, h.startUpload)
	ready.POST("/uploads/whole", content, streamed(blob.ChunkSize), h.uploadWhole)
	ready.GET("/uploads/:id", h.getUpload)
	ready.PUT("/uploads/:id/chunks/:n", content, streamed(blob.ChunkSize), h.putChunk)
	ready.POST("/uploads/:id/finish", content, h.finishUpload)
	ready.DELETE("/uploads/:id", h.cancelUpload)

	ready.GET("/access/:what/:id", h.listAccess)
	ready.PUT("/access/:what/:id", limit("files.share", 2, 20), h.giveAccess)
	ready.DELETE("/access/grants/:id", h.removeAccess)
	ready.GET("/links", h.myLinks)
	ready.POST("/links", limit("links.create", 1, 10), h.createLink)
	ready.PATCH("/links/:id", limit("links.change", 1, 10), h.changeLink)
	ready.DELETE("/links/:id", h.deleteLink)
	ready.GET("/links/:id/address", h.showAddress)
	ready.GET("/links/:id/history", h.linkHistory)

	// ── The Vault ────────────────────────────────────────────────────────
	// Everything but the lock itself needs an open Vault (423 otherwise).
	// Wrong PINs and passwords count per account, in the database.
	lock := ready.Group("/vault")
	vaultKeys := limit("vault.keys", 0.5, 5)
	vaultWrite := limit("vault.write", 5, 20)
	password := limit("vault.password", 0.1, 3)
	lock.GET("/state", h.vaultState)
	lock.GET("/summary", h.vaultSummary)
	lock.POST("/setup", vaultKeys, h.setUpVault)
	lock.POST("/unlock", limit("vault.unlock", 0.5, 5), h.unlockVault)
	lock.POST("/lock", h.lockVault)
	lock.POST("/lock-all", vaultWrite, h.lockVaultEverywhere)
	lock.POST("/forgot-pin", password, h.forgotPIN)
	lock.POST("/pin/reset", vaultKeys, h.resetPIN)

	vault := lock.Group("", h.vaultOpen)
	vault.POST("/touch", func(c *gin.Context) { done(c) }) // the person is there; h.vaultOpen noted it
	vault.POST("/pin/change", vaultKeys, h.changePIN)
	vault.PUT("/settings", vaultWrite, h.setAutolock)
	vault.PUT("/code", password, h.setVaultCode)
	vault.GET("/items", h.vaultItems)
	vault.POST("/items", vaultWrite, whole(8<<20), h.addToVault)
	vault.PUT("/items/:id", vaultWrite, whole(vaultItemMost+4<<10), h.changeVaultItem)
	vault.DELETE("/items/:id", vaultWrite, h.deleteVaultItem)
	vault.PUT("/items/:id/star", vaultWrite, h.starVaultItem(true))
	vault.DELETE("/items/:id/star", vaultWrite, h.starVaultItem(false))
	vault.PUT("/folders/:id", vaultWrite, h.renameVaultFolder)
	vault.DELETE("/folders/:id", vaultWrite, h.deleteVaultFolder)
	vault.PUT("/manifest", vaultWrite, h.signVault)
	vault.POST("/integrity-alert", vaultWrite, h.vaultDiffers)

	// Confidential spaces. For everybody who is not in a space it does not
	// exist: every one of these answers 404, to owners of the company too.
	vault.GET("/identity", h.vaultIdentity)
	vault.POST("/identity", vaultKeys, h.makeVaultIdentity)
	vault.GET("/people/:id", h.vaultPerson)
	vault.GET("/spaces", h.vaultSpaces)
	vault.POST("/spaces", vaultWrite, whole(1<<20), h.createVaultSpace)
	confidential := vault.Group("/spaces/:id")
	confidential.GET("", h.vaultSpace)
	confidential.DELETE("", fresh, h.deleteVaultSpace)
	confidential.POST("/changes", vaultWrite, whole(8<<20), h.changeVaultSpace)
	confidential.POST("/members", vaultWrite, whole(1<<20), h.changeVaultMembers)
	confidential.POST("/leave", vaultWrite, h.leaveVaultSpace)
	confidential.GET("/history", h.vaultSpaceHistory)
	confidential.POST("/integrity-alert", vaultWrite, h.vaultSpaceDiffers)
	confidential.GET("/contents/:content", content, h.vaultContent)
	confidential.POST("/uploads", content, h.startVaultUpload)
	confidential.GET("/uploads/:content", content, h.vaultUpload)
	confidential.PUT("/uploads/:content", content, streamed(blob.ChunkSize), h.uploadVaultWhole)
	confidential.DELETE("/uploads/:content", content, h.cancelVaultUpload)
	confidential.PUT("/uploads/:content/chunks/:n", content, streamed(blob.ChunkSize), h.putVaultChunk)

	// ── Workspace ────────────────────────────────────────────────────────
	workspace := ready.Group("/workspace")
	write := limit("workspace.write", 10, 40)
	workspace.GET("/documents", h.listDocuments)
	text := whole(documentTextMost + 1<<20)
	workspace.POST("/documents", write, text, h.createDocument)
	workspace.GET("/keys", h.documentKeys)
	workspace.GET("/activity", h.documentActivity)
	workspace.POST("/folders", write, h.createDocumentFolder)
	workspace.PUT("/folders/:id", write, h.changeDocumentFolder)
	workspace.DELETE("/folders/:id", write, h.deleteDocumentFolder)
	workspace.GET("/shared", h.documentsShared)
	workspace.POST("/shared/:id/accept", write, h.acceptShare)

	document := workspace.Group("/documents/:id")
	document.PUT("", write, h.renameDocument)
	document.DELETE("", write, h.deleteDocument)
	document.PATCH("/star", write, h.starDocument)
	document.PATCH("/meta", write, h.fileDocument)
	document.GET("/content", h.documentText)
	document.PUT("/content", write, text, h.saveDocument)
	document.GET("/versions", h.documentVersions)
	document.GET("/versions/:version", h.documentVersion)
	document.GET("/grants", h.documentShares)
	document.POST("/grants", write, h.shareDocument)
	document.PUT("/grants/:person", write, h.changeShare)
	document.DELETE("/grants/:person", write, h.endShare)
	document.POST("/rotate", write, text, h.rotateDocument)
	document.GET("/history", h.documentHistory)
	document.GET("/invitations", h.documentInvitations)
	document.POST("/invitations", write, h.inviteToDocument)
	document.DELETE("/invitations/:invitation", write, h.withdrawInvitation)

	// The Office editor. What is in there can be read and taken back also when
	// the server has no editor any more.
	collab := document.Group("/collab")
	collab.GET("", h.officeState)
	collab.GET("/content", content, h.officeContent)
	collab.POST("/convert", h.needOffice, content, streamed(officeFileMost), h.convertDocument)
	collab.POST("/session", h.needOffice, write, h.openOffice)
	collab.DELETE("/session", write, h.leaveOffice)
	collab.POST("/close", write, h.closeDocument)
	collab.POST("/return", write, text, h.returnDocument)

	root.GET("/invitations/:id", limit("invite.preview", 10, 30), h.showInvitation)
	invitation := ready.Group("/invitations/:id")
	invitation.GET("/material", limit("invite.material", 10, 30), h.openInvitation)
	invitation.POST("/claim", limit("invite.claim", 10, 30), h.claimInvitation)

	identity := ready.Group("/identity")
	identity.GET("/keys", h.identityKeys)
	identity.POST("/keys", limit("identity.keys", 3, 6), h.createIdentityKeys)
	identity.GET("/lookup", limit("identity.lookup", 6, 20), h.findIdentity)
	identity.GET("/pins", h.keyPins)
	identity.PUT("/pins/:person", limit("identity.pins", 10, 40), h.setKeyPin)

	// ── Folder backups ───────────────────────────────────────────────────
	backups, plan := ready.Group("/backups/plans"), limit("backup.write", 10, 40)
	pack := limit("backup.content", 30, 120)
	backups.GET("", h.backupPlans)
	backups.POST("", plan, whole(1<<20), h.createBackupPlan)
	backups.PATCH("/:id", plan, whole(1<<20), h.changeBackupPlan)
	backups.DELETE("/:id", plan, h.deleteBackupPlan)
	backups.GET("/:id/packs", h.backupPacks)
	backups.POST("/:id/packs/discard", plan, whole(17<<20), h.discardPacks)
	backups.PUT("/:id/packs/:pack", pack, streamed(backupPackMost), h.storePack)
	backups.GET("/:id/packs/:pack", pack, h.packContent)
	backups.GET("/:id/snapshots", h.backupSnapshots)
	backups.POST("/:id/snapshots", plan, whole(17<<20), h.commitSnapshot)
	backups.POST("/:id/snapshots/delete", plan, whole(1<<20), h.deleteSnapshots)
	backups.PATCH("/:id/snapshots/:snapshot", plan, h.changeSnapshot)

	// ── AVIkeep AI ───────────────────────────────────────────────────────
	ai, aiWrite := ready.Group("/ai"), limit("ai.write", 3, 20)
	ai.GET("/models", h.aiModels)
	ai.POST("/chat", limit("ai.chat", 2, 12), h.aiTurn, inTurn(aiRequestMost), h.aiChat)
	ai.GET("/conversations", h.aiConversations)
	ai.GET("/conversations/:id", h.aiConversation)
	ai.PUT("/conversations/:id", aiWrite, whole(aiRequestMost), h.saveAIConversation)
	ai.PATCH("/conversations/:id", aiWrite, h.changeAIConversation)
	ai.DELETE("/conversations/:id", aiWrite, h.deleteAIConversation)

	// What the Office editor asks, over the private container network.
	if editor != nil {
		internal := r.Group("/internal/onlyoffice", middleware.InternalOnly())
		internal.GET("/download", h.officeDownload)
		internal.POST("/callback", streamed(4<<20), h.officeCallback)
	}

	// ── Administration ───────────────────────────────────────────────────
	need := h.access.Need
	admin := ready.Group("/admin")
	admin.GET("/overview", need(company.ViewOverview), h.overview)
	admin.GET("/security", need(company.ViewAlerts), h.securityOverview)

	admin.GET("/people", need(company.ViewPeople), h.listPeople)
	admin.GET("/people/export", need(company.ViewPeople), limit("admin.export", 0.2, 5), h.exportPeople)
	admin.GET("/people/:id", need(company.ViewPeople), h.getPerson)
	admin.GET("/people/:id/sign-ins", need(company.ViewPeople), h.personSignIns)
	admin.GET("/sessions", need(company.ViewPeople), h.allSessions)
	admin.POST("/people", need(company.ManagePeople), fresh, h.createPerson)
	admin.PATCH("/people/:id", need(company.ManagePeople), fresh, h.changePerson)
	admin.PUT("/people/:id/role", need(company.ManagePeople), fresh, h.setRole)
	admin.POST("/people/:id/suspend", need(company.ManagePeople), fresh, h.suspendPerson)
	admin.POST("/people/:id/reactivate", need(company.ManagePeople), fresh, h.toPerson("reactivating an account",
		func(c *gin.Context, who db.Actor, id uuid.UUID) error { return h.DB.ReactivatePerson(c, who, id) }, nil))
	admin.POST("/people/:id/sign-out", need(company.ManagePeople), h.toPerson("signing a person out",
		func(c *gin.Context, who db.Actor, id uuid.UUID) error { return h.DB.SignOutPerson(c, who, id) }, nil))
	admin.POST("/people/:id/password", need(company.ManagePeople), fresh, h.renewFirstPassword)
	admin.DELETE("/people/:id/two-factor", need(company.ManagePeople), fresh, h.toPerson("removing a second factor",
		func(c *gin.Context, who db.Actor, id uuid.UUID) error { return h.DB.RemoveSecondFactor(c, who, id) }, h.secondFactorGone))
	admin.DELETE("/people/:id", need(company.ManagePeople), fresh, h.deletePerson)
	admin.DELETE("/sessions/:session", need(company.ManagePeople), h.endPersonSession)

	admin.POST("/groups", need(company.ManageGroups), h.createGroup)
	admin.PATCH("/groups/:id", need(company.ManageGroups), h.changeGroup)
	admin.DELETE("/groups/:id", need(company.ManageGroups), h.deleteGroup)
	admin.GET("/groups/:id/members", need(company.ViewPeople), h.groupMembers)
	admin.PUT("/groups/:id/members/:person", need(company.ManageGroups), h.setMember(true))
	admin.DELETE("/groups/:id/members/:person", need(company.ManageGroups), h.setMember(false))

	admin.GET("/spaces", need(company.ViewSpaces), h.allSpaces)
	admin.POST("/spaces", need(company.ManageSpaces), h.createTeamFolder)
	admin.PATCH("/spaces/:id", need(company.ManageSpaces), h.changeSpace)
	admin.DELETE("/spaces/:id", need(company.ManageSpaces), fresh, h.deleteTeamFolder)
	admin.GET("/visits", need(company.ViewAudit), h.allVisits)

	admin.GET("/links", need(company.ViewLinks), h.allLinks)
	admin.POST("/links/:id/decide", need(company.ManageLinks), h.decideLink)
	admin.DELETE("/links/:id", need(company.ManageLinks), h.removeLink)

	admin.GET("/company", need(company.ViewPolicies), h.getCompany)
	admin.PUT("/company/policy", need(company.ManagePolicies), fresh, h.setPolicy)
	admin.PUT("/company/name", need(company.ManageSettings), h.renameCompany)
	admin.PUT("/company/maintenance", need(company.ManageSettings), fresh, h.setMaintenance)
	admin.GET("/settings", need(company.ManageSettings), h.getSettings)
	admin.PUT("/settings", need(company.ManageSettings), fresh, h.setSettings)

	admin.GET("/audit", need(company.ViewAudit), h.auditLog)
	admin.GET("/audit/actions", need(company.ViewAudit), h.auditActions)
	admin.GET("/audit/export", need(company.ViewAudit), limit("admin.audit_export", 0.2, 5), h.exportAudit)
	admin.GET("/audit/check", need(company.ViewAudit), h.lastAuditCheck)
	admin.POST("/audit/check", need(company.ViewAudit), limit("admin.audit_check", 0.05, 3), h.startAuditCheck)

	admin.GET("/system", need(company.ViewSystem), h.system)
	admin.POST("/system/test-mail", need(company.ManageSettings), limit("admin.test_mail", 0.1, 5), h.testMail)
	admin.GET("/ai", need(company.ViewSystem), h.aiUsage)

	admin.GET("/backups", need(company.ManageBackups), h.listBackups)
	admin.POST("/backups", need(company.ManageBackups), limit("admin.backup", 0.05, 5), h.startBackup)
	admin.POST("/backups/key/show", need(company.ManageBackups), fresh, limit("admin.backup_key", 0.1, 10), h.showBackupKey)
	admin.POST("/backups/key/saved", need(company.ManageBackups), h.backupKeySaved)
	admin.POST("/backups/key/new", need(company.ManageBackups), fresh, limit("admin.new_backup_key", 0.02, 5), h.newBackupKey)

	admin.GET("/alerts", need(company.ViewAlerts), h.listAlerts)
	admin.POST("/alerts/:id/resolve", need(company.ManageAlerts), h.resolveAlert)
	admin.GET("/announcements", need(company.ManageAnnouncements), h.allAnnouncements)
	admin.POST("/announcements", need(company.ManageAnnouncements), h.createAnnouncement)
	admin.DELETE("/announcements/:id", need(company.ManageAnnouncements), h.withdrawAnnouncement)

	return r, nil
}

// isContent reports whether a route moves file content. That takes many
// requests for one person (a film, a folder of pictures, a large upload) and
// has a larger budget of its own.
func isContent(c *gin.Context) bool {
	switch c.FullPath() {
	case "/api/items/:id/content", "/api/items/:id/versions/:version/content", "/api/people/:id/avatar", "/api/public/links/:id/items/:item/content",
		"/api/uploads", "/api/uploads/whole", "/api/uploads/:id/chunks/:n", "/api/uploads/:id/finish",
		"/api/vault/spaces/:id/contents/:content", "/api/vault/spaces/:id/uploads", "/api/vault/spaces/:id/uploads/:content", "/api/vault/spaces/:id/uploads/:content/chunks/:n",
		"/api/workspace/documents/:id/collab/content", "/api/workspace/documents/:id/collab/convert", "/api/backups/plans/:id/packs/:pack":
		return true
	}
	return false
}
