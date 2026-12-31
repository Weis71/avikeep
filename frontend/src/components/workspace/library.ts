// workspace/library.ts — the documents somebody has, opened in this browser,
// and what can be done with them.
//
// The server lists ciphertext. Titles, tags and folder names are opened here,
// and here they are searched and sorted. The keys come from two places and end
// up in one keyring: those of one's own documents are sealed under the
// account's key, those of documents others shared are in what these people
// signed (utils/workspace/shared.ts).
//
// Without React, so that tests can play the server.

import { workspaceApi } from '../../api'
import type { EditMode, WorkspaceFolderColor, WorkspaceStatus } from '../../api'
import type { WorkspaceEvent } from '../../context/RealtimeContext'
import { refusalOf } from '../../utils/refusal'
import { rereader } from '../../utils/rereader'
import { ROLE_EDITOR } from '../../utils/workspace/grant'
import { IdentityReplacedError, ensureIdentity } from '../../utils/workspace/identity'
import type { Identity } from '../../utils/workspace/identity'
import { epochOf } from '../../utils/workspace/envelope'
import { WorkspaceKeyring, deriveWorkspaceKey } from '../../utils/workspace/keyring'
import { WORKSPACE_PROVIDERS } from '../../utils/workspace/localProvider'
import { KnownKeys } from '../../utils/workspace/pins'
import { selectProvider } from '../../utils/workspace/provider'
import type { DocumentModel, WorkspaceKind } from '../../utils/workspace/provider'
import type { OfficeFormat } from '../../utils/workspace/office'
import { newestKeys, withNewestKey } from '../../utils/workspace/rotate'
import { loadSharedDocuments } from '../../utils/workspace/shared'
import type { SharedDoc } from '../../utils/workspace/shared'
import type { WorkspaceDoc, WorkspaceFolderView } from './model'

/** What sharing needs: one's own keys, and those that were noted of others. */
export interface Sharing { identity: Identity; known: KnownKeys }

export interface LibraryState {
  /** One's own documents; null until they were read once. */
  docs: WorkspaceDoc[] | null
  folders: WorkspaceFolderView[]
  /** Why they could not be read, while there are none to show. */
  failed: unknown
  /** What others shared; null until it was read once. */
  shared: SharedDoc[] | null
  sharedFailed: unknown
  sharing: Sharing | null
  /** The server names other keys for this account than its own ones. */
  replaced: boolean
}

export const NOTHING_YET: LibraryState = {
  docs: null, folders: [], failed: null, shared: null, sharedFailed: null, sharing: null, replaced: false,
}

/** A document as the editor shows it, whoever made it. */
export interface OpenDocument {
  id: string
  kind: WorkspaceKind
  title: string
  editMode: EditMode
  /** Whoever made it alone files and shares it, goes back to earlier versions
   *  and decides how it is protected. */
  owner: boolean
  canEdit: boolean
  starred: boolean
  status: WorkspaceStatus
  /** How many others have it; only for one's own. */
  shares: number
}

/** The document at an address. `waiting`: shared, but not accepted yet, or not
 *  to be opened before somebody decided about its sender. */
export function documentOf(s: LibraryState, id: string): OpenDocument | 'loading' | 'failed' | 'waiting' | 'gone' {
  const own = s.docs?.find((d) => d.id === id)
  if (own) {
    return { id, kind: own.kind, title: own.title, editMode: own.edit_mode, owner: true, canEdit: true, starred: own.starred, status: own.status, shares: own.share_count }
  }
  const theirs = s.shared?.find((d) => d.documentId === id)
  if (theirs) {
    if (!theirs.accepted || !theirs.readable) return 'waiting'
    return {
      id, kind: theirs.kind, title: theirs.title, editMode: theirs.editMode ?? 'e2ee',
      owner: false, canEdit: theirs.role === ROLE_EDITOR, starred: false, status: 'draft', shares: 0,
    }
  }
  if (s.docs && s.shared) return 'gone'
  return s.failed || s.sharedFailed ? 'failed' : 'loading'
}

/** Something others did that the person should hear of. */
export interface News {
  what: 'sharedWithYou' | 'accessRemoved' | 'accessChanged' | 'roleChanged' | 'nowServerVisible' | 'backToE2ee'
  title: string
  role?: number
}

export class Library {
  private state = NOTHING_YET
  private readonly listeners = new Set<() => void>()
  /** What was opened before, and as what it was sealed: reading the list again
   *  opens only what is new. */
  private readonly texts = new Map<string, { sealed: string; text: unknown }>()
  private changes = 0
  private running = 0
  private waiting: (() => void)[] = []

  /** Reads one's own documents and folders again. */
  readonly readOwn = rereader(() => this.own())
  /** Reads what others shared again. */
  readonly readShared = rereader(() => this.others())

  private constructor(
    private readonly userId: string,
    readonly keyring: WorkspaceKeyring,
    private readonly accountKey: Uint8Array,
  ) {}

  /** `accountKey` stays with the library: a copy of one's own. */
  static async open(userId: string, accountKey: Uint8Array): Promise<Library> {
    return new Library(userId, new WorkspaceKeyring(await deriveWorkspaceKey(accountKey)), accountKey)
  }

  readonly get = (): LibraryState => this.state
  readonly subscribe = (tell: () => void): (() => void) => {
    this.listeners.add(tell)
    return () => { this.listeners.delete(tell) }
  }

  async read(): Promise<void> {
    await Promise.all([this.readOwn(), this.readShared()])
  }

  /** The same after an error, which goes away meanwhile. */
  retry(): Promise<void> {
    this.set({ failed: null, sharedFailed: null })
    return this.read()
  }

  // ── Reading ────────────────────────────────────────────────────────────────

  private async own(): Promise<void> {
    try {
      await this.reading(async () => {
        const [{ data }, { data: { keys } }] = await Promise.all([workspaceApi.list(), workspaceApi.keys()])
        await this.keyring.adoptKeys(keys)
        const docs = await Promise.all(data.documents.map(async (d): Promise<WorkspaceDoc> => ({
          ...d,
          title: await this.opened(`title ${d.id}`, d.title_enc, () => this.keyring.decryptTitle(d.id, d.title_enc), ''),
          tags: await this.opened(`tags ${d.id}`, d.tags_enc ?? '', () => this.keyring.decryptTags(d.id, d.tags_enc), []),
        })))
        const folders = await Promise.all(data.folders.map(async (f): Promise<WorkspaceFolderView> => ({
          id: f.id, color: f.color, createdAt: f.created_at, count: 0,
          name: await this.opened(`folder ${f.id}`, f.name_enc, () => this.keyring.decryptFolderName(f.id, f.name_enc), ''),
        })))
        return { docs, folders, failed: null }
      })
    } catch (err) {
      if (!this.state.docs) this.set({ failed: err })
    }
  }

  private async others(): Promise<void> {
    try {
      const { identity, known } = await this.sharingKeys()
      await this.reading(async () => {
        const { data } = await workspaceApi.listShared()
        return { shared: await loadSharedDocuments(identity, known, this.keyring, data.shared), sharedFailed: null }
      })
    } catch (err) {
      if (err instanceof IdentityReplacedError) this.set({ replaced: true })
      if (!this.state.shared) this.set({ sharedFailed: err })
    }
  }

  private async sharingKeys(): Promise<Sharing> {
    if (this.state.sharing) return this.state.sharing
    const [identity, known] = await Promise.all([ensureIdentity(this.accountKey, this.userId), KnownKeys.load(this.accountKey)])
    const sharing = { identity, known }
    this.set({ sharing })
    return sharing
  }

  private async opened<T>(what: string, sealed: string, open: () => Promise<T>, otherwise: T): Promise<T> {
    const before = this.texts.get(what)
    if (before?.sealed === sealed) return before.text as T
    try {
      const text = await open()
      this.texts.set(what, { sealed, text })
      return text
    } catch {
      return otherwise // one that does not open does not take the list with it
    }
  }

  /** Reads something and shows it, but no answer that may be from before a
   *  change made here: it would bring back what was. */
  private async reading(read: () => Promise<Partial<LibraryState>>): Promise<void> {
    for (;;) {
      const before = this.changes
      const answer = await read()
      while (this.running) await new Promise<void>((go) => { this.waiting.push(go) })
      if (before !== this.changes) continue
      this.set(answer)
      return
    }
  }

  // ── Changing ───────────────────────────────────────────────────────────────

  private async changing<T>(send: () => Promise<T>): Promise<T> {
    this.running++
    try {
      return await send()
    } finally {
      this.running--
      this.changes++
      if (!this.running) for (const go of this.waiting.splice(0)) go()
    }
  }

  /** What is on the screen already is taken back when the server did not do it. */
  private async shown(send: () => Promise<unknown>, undo: () => void): Promise<void> {
    try {
      await this.changing(send)
    } catch (err) {
      undo()
      void this.read() // it may be gone, or have been done although no answer came
      throw err
    }
  }

  private async changeDoc(id: string, to: Partial<WorkspaceDoc>, send: () => Promise<unknown>): Promise<void> {
    const before = this.doc(id)
    if (!before) return
    this.patch(id, to)
    await this.shown(send, () => {
      const now = this.doc(id)
      const same = (Object.keys(to) as (keyof WorkspaceDoc)[]).filter((f) => now?.[f] === to[f]) // changed once more meanwhile: that counts
      this.patch(id, Object.fromEntries(same.map((f) => [f, before[f]])))
    })
  }

  /**
   * Makes a document and returns its id. The id is made here: everything that
   * is sealed is bound to it.
   */
  async create(kind: WorkspaceKind, { title, model, folder = null, imported = false }: {
    title: string; model?: DocumentModel; folder?: string | null; imported?: boolean
  }): Promise<string> {
    const id = crypto.randomUUID()
    const wrapped_cek = await this.keyring.mintDocumentKey(id)
    const [title_enc, content] = await Promise.all([
      this.keyring.encryptTitle(id, title),
      this.keyring.encryptBody(id, model ?? selectProvider(WORKSPACE_PROVIDERS, kind).createEmptyModel(kind)),
    ])
    const { data } = await this.changing(() => workspaceApi.create({ id, kind, title_enc, content, wrapped_cek, folder_id: folder, imported }))
    this.set({ docs: [{ ...data, title, tags: [] }, ...(this.state.docs ?? [])] })
    return id
  }

  /** Also for a document of somebody else that one may edit. */
  async rename(id: string, title: string): Promise<void> {
    const send = () => withNewestKey(() => this.refreshKeys(id), async () => workspaceApi.rename(id, await this.keyring.encryptTitle(id, title)))
    if (this.doc(id)) return this.changeDoc(id, { title, updated_at: new Date().toISOString() }, send)
    const before = this.sharedDoc(id)?.title
    if (before === undefined) return
    this.patchShared(id, { title })
    await this.shown(send, () => { if (this.sharedDoc(id)?.title === title) this.patchShared(id, { title: before }) })
  }

  star(id: string, starred: boolean): Promise<void> {
    return this.changeDoc(id, { starred }, () => workspaceApi.toggleStar(id, starred))
  }

  setStatus(id: string, status: WorkspaceStatus): Promise<void> {
    return this.changeDoc(id, { status }, () => workspaceApi.updateMeta(id, { status }))
  }

  move(id: string, folder: string | null): Promise<void> {
    return this.changeDoc(id, { folder_id: folder }, () => workspaceApi.updateMeta(id, { set_folder: true, folder_id: folder }))
  }

  setTags(id: string, tags: string[]): Promise<void> {
    return this.changeDoc(id, { tags }, async () => workspaceApi.updateMeta(id, { tags_enc: await this.keyring.encryptTags(id, tags) }))
  }

  /** For good, with its earlier versions. Whoever had access loses it. */
  async remove(id: string): Promise<void> {
    await this.changing(() => workspaceApi.remove(id)).catch(unlessGone)
    this.set({ docs: this.state.docs?.filter((d) => d.id !== id) ?? null })
  }

  // ── The text of a document (saving.ts, versions) ───────────────────────────

  /** The text on the server now, as it was sealed: JSON. */
  async readText(id: string): Promise<{ text: string; revision: number }> {
    const { data } = await workspaceApi.getContent(id)
    if (epochOf(data.content) > this.keyring.currentEpoch(id)) await this.refreshKeys(id)
    return { text: await this.keyring.openBody(id, data.content), revision: data.revision }
  }

  /** Puts a text in the place of the one at `revision` and answers the new one. */
  writeText(id: string, text: string, revision: number, restored = false): Promise<number> {
    return withNewestKey(() => this.refreshKeys(id), async () =>
      (await workspaceApi.saveContent(id, await this.keyring.sealBody(id, text), revision, restored)).data.revision)
  }

  /** An earlier text, which is still under the key of its time. */
  async readVersion(id: string, version: number): Promise<string> {
    return this.keyring.openBody(id, (await workspaceApi.versionContent(id, version)).data.content)
  }

  /** Hands a document to the Office editor: the server can read it from now on.
   *  `file` was made from the text at `revision`. */
  async toOffice(id: string, file: Blob, format: OfficeFormat, revision: number): Promise<void> {
    await this.changing(() => workspaceApi.convertToCollaborative(id, file, format, revision))
    this.patch(id, { edit_mode: 'collaborative' })
  }

  /** Takes it back, sealed in this browser; the readable file is deleted with
   *  it. `revision` is that of the file the text was read from. */
  async fromOffice(id: string, model: DocumentModel, revision: number, loseOpenEdits: boolean): Promise<void> {
    await this.changing(() => withNewestKey(() => this.refreshKeys(id), async () =>
      workspaceApi.returnToE2EE(id, { content: await this.keyring.encryptBody(id, model), revision, lose_open_edits: loseOpenEdits })))
    this.patch(id, { edit_mode: 'e2ee' })
  }

  /** Makes a folder and returns its id. */
  async createFolder(name: string, color: WorkspaceFolderColor): Promise<string> {
    const id = crypto.randomUUID()
    const name_enc = await this.keyring.encryptFolderName(id, name)
    const { data } = await this.changing(() => workspaceApi.createFolder(id, name_enc, color))
    this.set({ folders: [...this.state.folders, { id, name, color, createdAt: data.created_at, count: 0 }] })
    return id
  }

  async changeFolder(id: string, name: string, color: WorkspaceFolderColor): Promise<void> {
    const before = this.state.folders.find((f) => f.id === id)
    if (!before) return
    this.patchFolder(id, { name, color })
    await this.shown(
      async () => workspaceApi.updateFolder(id, await this.keyring.encryptFolderName(id, name), color),
      () => this.patchFolder(id, { name: before.name, color: before.color }),
    )
  }

  /** The documents in it stay, without a folder. */
  async removeFolder(id: string): Promise<void> {
    await this.changing(() => workspaceApi.deleteFolder(id)).catch(unlessGone)
    this.set({
      folders: this.state.folders.filter((f) => f.id !== id),
      docs: this.state.docs?.map((d) => (d.folder_id === id ? { ...d, folder_id: null } : d)) ?? null,
    })
  }

  // ── What others shared ─────────────────────────────────────────────────────

  async accept(id: string): Promise<void> {
    this.patchShared(id, { accepted: true })
    await this.shown(() => workspaceApi.acceptShared(id), () => this.patchShared(id, { accepted: false }))
  }

  /** Declines a document, or gives back one that was accepted. */
  async leave(id: string): Promise<void> {
    await this.changing(() => workspaceApi.revokeGrant(id, this.userId)).catch(unlessGone)
    this.set({ shared: this.state.shared?.filter((d) => d.documentId !== id) ?? null })
  }

  /** Somebody compared the number with the sender: these keys count from now on. */
  async trust(doc: SharedDoc): Promise<void> {
    if (!doc.change || !this.state.sharing) return
    await this.state.sharing.known.accept(doc.senderId, doc.change.offered)
    await this.readShared()
  }

  /** Fetches a document's newest key: it gets one whenever somebody loses access. */
  async refreshKeys(id: string): Promise<void> {
    await (this.doc(id) ? newestKeys(this.keyring) : this.readShared())
  }

  // ── What the server says changed ───────────────────────────────────────────

  /** Takes up a change, and answers what the person should hear of it. */
  async heard(e: WorkspaceEvent): Promise<News | null> {
    const id = e.document_id ?? ''
    const own = this.doc(id)
    const was = own ?? this.sharedDoc(id)
    const again = () => (own ? this.readOwn() : this.readShared())
    const news = (what: News['what'], title?: string, role?: number): News | null =>
      (e.actor_id === this.userId || title === undefined ? null : { what, title, role })

    switch (e.kind) {
      // While somebody types this comes every second or two. The list says when
      // a document was changed; that is now.
      case 'document.updated':
        this.patch(id, { updated_at: new Date().toISOString() })
        this.patchShared(id, { updatedAt: new Date().toISOString() })
        return null
      case 'document.renamed':
      case 'document.rekeyed':
        await again()
        return null
      case 'document.mode_changed': {
        const before = own ? own.edit_mode : this.sharedDoc(id)?.editMode
        await again()
        const now = this.doc(id)?.edit_mode ?? this.sharedDoc(id)?.editMode
        return now === before ? null : news(now === 'collaborative' ? 'nowServerVisible' : 'backToE2ee', was?.title)
      }
      case 'access.changed':
        await this.readOwn()
        return news('accessChanged', was?.title)
      case 'share.granted':
        await this.readShared()
        return news('sharedWithYou', this.sharedDoc(id)?.title)
      case 'share.revoked':
        await this.readShared()
        return news('accessRemoved', was?.title)
      case 'share.role_changed':
        await this.readShared()
        return news('roleChanged', was?.title, e.role)
      default:
        return null
    }
  }

  // ── The state ──────────────────────────────────────────────────────────────

  private doc(id: string) { return this.state.docs?.find((d) => d.id === id) }
  private sharedDoc(id: string) { return this.state.shared?.find((d) => d.documentId === id) }

  private patch(id: string, to: Partial<WorkspaceDoc>) {
    if (this.doc(id)) this.set({ docs: this.state.docs!.map((d) => (d.id === id ? { ...d, ...to } : d)) })
  }
  private patchShared(id: string, to: Partial<SharedDoc>) {
    if (this.sharedDoc(id)) this.set({ shared: this.state.shared!.map((d) => (d.documentId === id ? { ...d, ...to } : d)) })
  }
  private patchFolder(id: string, to: Partial<WorkspaceFolderView>) {
    this.set({ folders: this.state.folders.map((f) => (f.id === id ? { ...f, ...to } : f)) })
  }

  private set(to: Partial<LibraryState>) {
    this.state = { ...this.state, ...to }
    if (to.docs || to.folders) {
      const { docs, folders } = this.state
      this.state.folders = folders.map((f) => ({ ...f, count: docs?.filter((d) => d.folder_id === f.id).length ?? 0 }))
    }
    for (const tell of [...this.listeners]) tell()
  }
}

/** What was to go is gone already. */
function unlessGone(err: unknown): void {
  if (refusalOf(err).status !== 404) throw err
}
