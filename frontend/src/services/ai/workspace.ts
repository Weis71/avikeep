// services/ai/workspace.ts — the agent's hands in somebody's Workspace.
//
// It works through the same Library as the Workspace pages: everything is
// opened and sealed in this browser, and a document the agent writes cannot be
// told from one a person wrote. It sees one's own documents, not what others
// shared.
//
// Deciding WHETHER something may be read or changed is not this module's job:
// tools.ts asks the person first. This module only does what it is told, and
// refuses what the Workspace itself refuses (documents that are in the Office
// editor, texts that were changed meanwhile).

import type { WorkspaceFolderColor, WorkspaceStatus } from '../../api'
import { Library } from '../../components/workspace/library'
import type { WorkspaceDoc } from '../../components/workspace/model'
import { refusalOf } from '../../utils/refusal'
import { localProvider } from '../../utils/workspace/localProvider'
import type { DocumentModel, WorkspaceKind } from '../../utils/workspace/provider'
import { documentsChanged } from '../documentChanges'
import { WorkspaceError } from './errors'

export interface WsDoc {
  id: string
  kind: WorkspaceKind
  title: string
  folderId: string | null
  status: WorkspaceStatus
  tags: string[]
  starred: boolean
  /** Other people have it. */
  shared: boolean
  createdAt: string
  updatedAt: string
  sizeBytes: number
  /** 'collaborative' documents are in the Office editor, readable by the server; the assistant leaves them alone. */
  editMode: 'e2ee' | 'collaborative'
}

export interface WsFolder {
  id: string
  name: string
  color: WorkspaceFolderColor
}

export { WorkspaceError, type WorkspaceErrorCode } from './errors'

const inOffice = (doc: WsDoc) => new WorkspaceError('collaborative',
  `"${doc.title || 'Untitled'}" is in collaborative editing mode, where its content is kept by the document server. The assistant cannot read or change it; the person can turn it back to end-to-end encryption in the Workspace.`)

const asDoc = (d: WorkspaceDoc): WsDoc => ({
  id: d.id, kind: d.kind, title: d.title, folderId: d.folder_id ?? null, status: d.status, tags: d.tags, starred: d.starred,
  shared: d.share_count > 0, createdAt: d.created_at, updatedAt: d.updated_at, sizeBytes: d.size_bytes, editMode: d.edit_mode,
})

/** Why something did not happen, for the model. */
function failure(what: string, err: unknown, doc?: WsDoc): WorkspaceError {
  if (err instanceof WorkspaceError) return err
  const { status, code, message } = refusalOf(err)
  if (code === 'REVISION_CONFLICT') return new WorkspaceError('conflict', `"${doc?.title || 'Untitled'}" was changed after it was read. Read it again before editing.`)
  if (code === 'ALREADY_COLLABORATIVE' && doc) return inOffice(doc)
  if (code === 'QUOTA_EXCEEDED') return new WorkspaceError('failed', `${what}: the person's storage is full.`)
  if (code === 'TOO_LARGE') return new WorkspaceError('failed', `${what}: it is too large.`)
  if (status === 404) return new WorkspaceError('not_found', `${what}: it does not exist any more.`)
  if (status === 0) return new WorkspaceError('failed', `${what}: no answer came from the server, so it may have been done all the same. Look before you try again.`)
  return new WorkspaceError('failed', message ? `${what}: ${message}` : `${what}.`)
}

export class WorkspaceAccess {
  private opening: Promise<Library> | null = null
  private library: Library | null = null
  private readAt = -Infinity
  private reading: Promise<void> | null = null
  private of: WorkspaceDoc[] | null = null
  private docs: WsDoc[] = []

  constructor(private readonly userId: string, private readonly getAccountKey: () => Uint8Array | null) {}

  /** Reads the library, unless that was done a moment ago. */
  async ensure(maxAgeMs = 20_000): Promise<void> {
    if (performance.now() - this.readAt < maxAgeMs) return
    await (this.reading ??= this.load().finally(() => { this.reading = null }))
  }

  private open(): Promise<Library> {
    return (this.opening ??= (async () => {
      const key = this.getAccountKey()
      if (!key) throw new WorkspaceError('locked', 'The documents are locked: the person has to unlock them with their password first.')
      return (this.library = await Library.open(this.userId, key))
    })().catch((err) => { this.opening = null; throw err }))
  }

  private async load(): Promise<void> {
    const library = await this.open()
    const at = performance.now()
    await library.readOwn()
    const { docs, failed } = library.get()
    if (!docs) throw failure('The documents could not be read', failed)
    this.readAt = at
  }

  get documents(): readonly WsDoc[] {
    const docs = this.library?.get().docs ?? null
    if (docs !== this.of) {
      this.of = docs
      this.docs = (docs ?? []).map(asDoc)
    }
    return this.docs
  }

  get folderList(): readonly WsFolder[] { return this.library?.get().folders ?? [] }

  doc(id: string): WsDoc | undefined {
    return this.documents.find((d) => d.id === id)
  }

  folderName(id: string | null): string | null {
    if (!id) return null
    return this.folderList.find((f) => f.id === id)?.name ?? null
  }

  /**
   * A folder by id or by name (case-insensitive). Empty, "/" or "root" mean the
   * top level. Ambiguous names are an error rather than a guess.
   */
  resolveFolder(ref: string | null | undefined): { id: string | null } | { error: string } {
    const r = (ref ?? '').trim()
    if (!r || r === '/' || /^(root|top|top level|none)$/i.test(r)) return { id: null }
    const byId = this.folderList.find((f) => f.id === r)
    if (byId) return { id: byId.id }
    const matches = this.folderList.filter((f) => f.name.trim().toLowerCase() === r.toLowerCase())
    if (matches.length === 1) return { id: matches[0].id }
    if (matches.length > 1) return { error: `More than one folder is named "${r}"; use its id instead (${matches.map((m) => m.id).join(', ')}).` }
    return { error: `There is no folder named "${r}". Create it with create_workspace_folder first, or use one of the folders from list_workspace.` }
  }

  private require(id: string): WsDoc {
    const doc = this.doc(id)
    if (!doc) throw new WorkspaceError('not_found', `No document has the id "${id}". Use an id returned by list_workspace or search_workspace.`)
    return doc
  }

  private requireText(id: string): WsDoc {
    const doc = this.require(id)
    if (doc.editMode === 'collaborative') throw inOffice(doc)
    return doc
  }

  /** Does something, and says so to the pages that show documents. */
  private async change<T>(what: string, doc: WsDoc | undefined, work: (library: Library) => Promise<T>): Promise<T> {
    try {
      return await work(await this.open())
    } catch (err) {
      this.readAt = -Infinity // whatever is there now
      throw failure(what, err, doc)
    } finally {
      documentsChanged()
    }
  }

  /** Opens the text of a document. */
  async read(id: string): Promise<{ doc: WsDoc; model: DocumentModel; revision: number }> {
    await this.ensure()
    const doc = this.requireText(id)
    try {
      const { text, revision } = await (await this.open()).readText(id)
      return { doc, model: localProvider.normalizeModel(doc.kind, JSON.parse(text)), revision }
    } catch (err) {
      throw failure(`"${doc.title || 'Untitled'}" could not be read`, err, doc)
    }
  }

  async create(kind: WorkspaceKind, title: string, folderId: string | null, model: DocumentModel): Promise<WsDoc> {
    await this.ensure()
    const id = await this.change('The document could not be created', undefined, (library) =>
      library.create(kind, { title, model: localProvider.normalizeModel(kind, model), folder: folderId }))
    return this.require(id)
  }

  /** Saves a new text. `revision` is the one the change was based on: a newer one on the server is never overwritten. */
  async save(id: string, model: DocumentModel, revision: number): Promise<number> {
    const doc = this.requireText(id)
    const saved = await this.change('The change could not be saved', doc, (library) =>
      library.writeText(id, JSON.stringify(localProvider.normalizeModel(doc.kind, model)), revision))
    this.readAt = -Infinity // for the date in the list
    return saved
  }

  async rename(id: string, title: string): Promise<void> {
    await this.change('The document could not be renamed', this.require(id), (library) => library.rename(id, title))
  }

  async move(id: string, folderId: string | null): Promise<void> {
    await this.change('The document could not be moved', this.require(id), (library) => library.move(id, folderId))
  }

  async setStatus(id: string, status: WorkspaceStatus): Promise<void> {
    await this.change('The status could not be changed', this.require(id), (library) => library.setStatus(id, status))
  }

  async setTags(id: string, tags: string[]): Promise<void> {
    await this.change('The tags could not be changed', this.require(id), (library) => library.setTags(id, tags))
  }

  async createFolder(name: string, color: WorkspaceFolderColor): Promise<WsFolder> {
    await this.ensure()
    const id = await this.change('The folder could not be created', undefined, (library) => library.createFolder(name, color))
    return { id, name, color }
  }
}
