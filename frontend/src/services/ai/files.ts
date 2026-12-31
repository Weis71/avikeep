// services/ai/files.ts — the assistant's hands in somebody's files.
//
// It gets to see one's own files and the team folders one has access to.
// Nothing else: not what single people shared, not what an administrator
// opened on a visit (that was opened for a person who gave a reason), and
// nothing of a confidential space.
//
// All of it goes through the same requests as the Files pages, so the server
// decides what is allowed. Nothing is deleted for good here: removing is moving
// to the Trash. Whether something may be done at all, the tools ask the person.

import { itemsApi, spacesApi, type IndexEntry, type Item, type Space } from '../../api'
import { inBatches } from '../../utils/batch'
import { refusalOf } from '../../utils/refusal'
import { filesChanged } from '../fileChanges'
import { RateGate } from '../gate'
import { makeFolder, patiently, sendFile } from '../uploads'
import { readAttachment } from './attachments'
import { WorkspaceError } from './errors'
import { categoryOf, treeHelpers, type BatchResult, type DriveFile, type DriveFolder, type FilesPort } from './fileIndex'

export type { BatchResult, DriveFile, DriveFolder } from './fileIndex'

/** One's own files at most, in one list. Team folders come with the server's usual number. */
const OWN_MOST = 20_000
const TEAM_FOLDERS_MOST = 50
/** What others do in a team folder shows after this long at the latest. The server checks every change anyway. */
const TEAM_AGE_MS = 60_000
const TEXT_MOST = 25 * 1024 * 1024

const MB = 1024 * 1024

/** A team folder as it was read last. */
interface TeamList { files: DriveFile[]; folders: DriveFolder[]; truncated: boolean; at: number }

/** Why something did not happen, for the model. */
function reason(err: unknown, signal?: AbortSignal): string {
  if (signal?.aborted) return 'stopped'
  const { status, code, message } = refusalOf(err)
  if (code === 'NAME_TAKEN') return 'something with this name is there already'
  if (status === 0) return 'no answer came from the server, so it may have been done all the same: look before you try again'
  return message || (status > 0 ? `the server answered ${status}` : 'something failed in the browser')
}

const failure = (what: string, err: unknown, signal?: AbortSignal) =>
  (err instanceof WorkspaceError ? err : new WorkspaceError('failed', `${what}: ${reason(err, signal)}.`))

export class FilesAccess implements FilesPort {
  private mine: Space | null = null
  private teams: Space[] = []
  private readonly teamLists = new Map<string, TeamList>()
  private files: DriveFile[] = []
  private folders: DriveFolder[] = []
  private readonly tree = treeHelpers(() => this.files, () => this.folders)
  private readAt = -Infinity
  private reading: Promise<void> | null = null
  private changes = 0
  truncated = false
  unread: string[] = []

  constructor(
    private readonly rules: () => { trashDays: number; versionsKept: number },
    /** Below what the server lets one person ask in a second: the rest of the app needs some of it. */
    private readonly gate = new RateGate(5),
  ) {}

  get trashDays() { return this.rules().trashDays }
  get versionsKept() { return this.rules().versionsKept }

  // ── What is there ──────────────────────────────────────────────────────────

  async ensure(maxAgeMs = 15_000): Promise<void> {
    if (performance.now() - this.readAt < maxAgeMs) return
    await (this.reading ??= this.read(maxAgeMs).finally(() => { this.reading = null }))
  }

  private async read(maxAgeMs: number): Promise<void> {
    for (;;) {
      const before = this.changes
      const at = performance.now()
      let mine: Space | undefined
      let teams: Space[]
      let own: { items: IndexEntry[]; truncated: boolean }
      try {
        const { data } = await this.safely(() => spacesApi.list())
        mine = data.spaces.find((s) => s.mine)
        // A visit is over in an hour and belongs to the person who gave the reason for it.
        teams = data.spaces.filter((s) => s.kind === 'team' && s.role && !s.visit).slice(0, TEAM_FOLDERS_MOST)
        if (!mine) throw new WorkspaceError('failed', 'This account has no files of its own.')
        own = (await this.safely(() => spacesApi.index(mine!.id, OWN_MOST))).data
      } catch (err) {
        throw failure('The files could not be listed', err)
      }
      await Promise.all(teams.map(async (team) => {
        const had = this.teamLists.get(team.id)
        if (had && maxAgeMs > 0 && at - had.at < TEAM_AGE_MS) return
        try {
          const { data } = await this.safely(() => spacesApi.index(team.id))
          this.teamLists.set(team.id, { ...entriesOf(data.items, team), truncated: data.truncated, at })
        } catch { /* the others can be used all the same; it is said which are missing */ }
      }))
      // Read before something was changed here: it would bring back what was.
      if (before !== this.changes) continue

      const lists = teams.map((team) => this.teamLists.get(team.id))
      const root = entriesOf(own.items, mine)
      this.mine = mine
      this.teams = teams
      this.files = [root, ...lists].flatMap((l) => l?.files ?? [])
      this.folders = [
        ...root.folders,
        ...teams.map((s): DriveFolder => ({ id: s.id, name: s.name, parentId: null, createdAt: s.created_at, team: s.role || 'viewer' })),
        ...lists.flatMap((l) => l?.folders ?? []),
      ]
      this.truncated = own.truncated || lists.some((l) => l?.truncated)
      this.unread = teams.filter((_, i) => !lists[i]).map((s) => s.name)
      this.readAt = at
      return
    }
  }

  get fileList(): readonly DriveFile[] { return this.files }
  get folderList(): readonly DriveFolder[] { return this.folders }
  file(id: string) { return this.tree.file(id) }
  folder(id: string) { return this.tree.folder(id) }
  path(folderId: string | null) { return this.tree.path(folderId) }
  subtree(folderId: string | null) { return this.tree.subtree(folderId) }
  resolveFolder(ref: string | null | undefined) { return this.tree.resolveFolder(ref) }
  teamOf(folderId: string | null) { return this.tree.teamOf(folderId) }
  openTo(folderId: string | null) { return this.tree.openTo(folderId) }

  async storage() {
    await this.ensure()
    try {
      const { data } = await this.safely(() => spacesApi.insights(this.mine!.id))
      return { mine: data, teams: this.teams.map((s) => ({ name: s.name, role: s.role, used: s.used_bytes, quota: s.quota_bytes })) }
    } catch (err) {
      throw failure('The storage figures could not be read', err)
    }
  }

  // ── Asking the server ──────────────────────────────────────────────────────

  private async send<T>(call: () => Promise<T>, signal?: AbortSignal): Promise<T> {
    signal?.throwIfAborted()
    await this.gate.acquire(signal)
    return call()
  }

  /** For what does no harm when it is done twice: asks again while the connection is gone. */
  private safely<T>(call: () => Promise<T>, signal?: AbortSignal): Promise<T> {
    return patiently(() => this.send(call, signal), true, signal)
  }

  /** The same for what would be done twice: only a refusal for the moment is waited out. */
  private once<T>(call: () => Promise<T>, signal?: AbortSignal): Promise<T> {
    return patiently(() => this.send(call, signal), false, signal)
  }

  /** Something was changed in these folders. The list of a team folder that was
   *  read before that would bring back what was. */
  private changed(...folders: (string | null)[]): void {
    for (const folder of new Set(folders)) {
      const team = this.teamOf(folder)
      if (team) this.teamLists.delete(team.id)
    }
    this.changes++
    filesChanged()
  }

  private foldersOf(files: readonly string[]) { return files.map((id) => this.file(id)?.folderId ?? null) }

  /** Which space a folder is in, and as which of its folders the server knows it. */
  private place(folderId: string | null): { space: string; parent: string | null } {
    if (folderId === null) return { space: this.mine!.id, parent: null }
    if (!this.folder(folderId)) throw new WorkspaceError('not_found', 'That folder is not there any more.')
    const team = this.teamOf(folderId)
    return team ? { space: team.id, parent: folderId === team.id ? null : folderId } : { space: this.mine!.id, parent: folderId }
  }

  // ── Changing ───────────────────────────────────────────────────────────────

  async createFolder(name: string, parentId: string | null): Promise<DriveFolder> {
    try {
      const at = this.place(parentId)
      const item = await makeFolder(at.space, at.parent, name)
      const folder: DriveFolder = { id: item.id, name: item.name, parentId, createdAt: item.created_at }
      this.folders = [...this.folders.filter((f) => f.id !== folder.id), folder]
      this.changed(parentId)
      return folder
    } catch (err) {
      throw failure('The folder could not be created', err)
    }
  }

  move(ids: string[], folderId: string | null, signal?: AbortSignal): Promise<BatchResult> {
    return this.put(ids, folderId, 'ask', signal)
  }

  async moveEach(placements: Record<string, string | null>, signal?: AbortSignal): Promise<BatchResult> {
    const places = new Map<string | null, string[]>()
    for (const [id, folder] of Object.entries(placements)) places.set(folder, [...(places.get(folder) ?? []), id])
    const all: BatchResult = { done: [], failed: [] }
    for (const [folder, ids] of places) {
      try {
        const r = await this.put(ids, folder, 'rename', signal)
        all.done.push(...r.done)
        all.failed.push(...r.failed)
      } catch (err) {
        all.failed.push(...ids.map((id) => ({ id, reason: err instanceof Error ? err.message : reason(err, signal) })))
      }
    }
    return all
  }

  private async put(ids: string[], folderId: string | null, conflict: 'ask' | 'rename', signal?: AbortSignal): Promise<BatchResult> {
    const to = this.place(folderId)
    const { ok, why } = await inBatches(ids, (some) => this.safely(() => itemsApi.move(some, to.space, to.parent, conflict), signal))
    const moved = new Set(ok)
    const target = this.teamOf(folderId)
    this.changed(folderId, ...this.foldersOf(ok))
    this.files = this.files.map((f) => (!moved.has(f.id) ? f : {
      ...f, folderId, shared: f.shared && this.teamOf(f.folderId) === target, // in another space nobody has it any more
    }))
    return { done: ok, failed: refused(why, signal) }
  }

  async rename(id: string, name: string): Promise<void> {
    try {
      const { data } = await this.safely(() => itemsApi.rename(id, name))
      this.files = this.files.map((f) => (f.id === id ? { ...f, name: data.name } : f))
      this.folders = this.folders.map((f) => (f.id === id ? { ...f, name: data.name } : f))
      this.changed(this.folder(id) ? id : this.file(id)?.folderId ?? null)
    } catch (err) {
      throw failure('The new name was not taken', err)
    }
  }

  async trash(ids: string[], signal?: AbortSignal) {
    const { ok, why, answers } = await inBatches(ids, (some) => this.once(async () => (await itemsApi.trash(some)).data.entries, signal))
    const gone = new Set(ok)
    this.changed(...this.foldersOf(ok))
    this.files = this.files.filter((f) => !gone.has(f.id))
    return { done: ok, failed: refused(why, signal), entries: answers.flat() }
  }

  async restore(entries: string[], signal?: AbortSignal): Promise<BatchResult> {
    const { ok, why } = await inBatches(entries, (some) => this.once(() => itemsApi.restore(some), signal))
    this.forget()
    return { done: ok, failed: refused(why, signal) }
  }

  async setStarred(ids: string[], starred: boolean, signal?: AbortSignal): Promise<BatchResult> {
    const { ok, why } = await inBatches(ids, ([id]) => this.safely(() => itemsApi.setStar(id, starred), signal), undefined, 1)
    const done = new Set(ok)
    this.files = this.files.map((f) => (done.has(f.id) ? { ...f, starred } : f))
    this.changed(...this.foldersOf(ok))
    return { done: ok, failed: refused(why, signal) }
  }

  async copy(ids: string[], folderId: string | null, signal?: AbortSignal) {
    const to = this.place(folderId)
    const { why, answers } = await inBatches(ids, (some) => this.once(async () => (await itemsApi.copy(some, to.space, to.parent)).data.ids, signal), undefined, 50)
    const made = answers.flat()
    this.forget()
    // The server named them; it is asked how.
    const files = await Promise.all(made.map(async (id) => {
      try {
        return fileOf((await this.safely(() => itemsApi.get(id))).data.item, folderId)
      } catch {
        return null
      }
    }))
    return { files: files.filter((f): f is DriveFile => !!f), failed: refused(why, signal) }
  }

  /** Something appeared that this list does not know: it is read anew before it is used again. */
  private forget(): void {
    this.changed()
    this.readAt = -Infinity
    this.teamLists.clear()
  }

  // ── Contents ───────────────────────────────────────────────────────────────

  /** Text, Markdown, CSV, code, and Word, Excel or PowerPoint files, converted in this browser. */
  async readText(id: string, signal?: AbortSignal): Promise<{ file: DriveFile; text: string }> {
    const { file, blob } = await this.readBlob(id, TEXT_MOST, signal)
    const read = await readAttachment(new File([blob], file.name, { type: file.mime }))
    if ('error' in read) {
      throw new WorkspaceError('failed', {
        too_large: `"${file.name}" is too large for the assistant to read.`,
        empty: `"${file.name}" contains no text.`,
        legacy_office: `"${file.name}" is in an old binary Office format (.doc, .xls or .ppt), which cannot be read here. The person can save it as .docx, .xlsx or .pptx.`,
        unreadable: `"${file.name}" could not be read as text.`,
        unsupported: `"${file.name}" is not a file the assistant can read (it reads text, Markdown, CSV, code, and Word, Excel or PowerPoint files).`,
      }[read.error])
    }
    if (read.block.type !== 'document' || read.block.data) {
      throw new WorkspaceError('failed', `"${file.name}" is a picture or a PDF, which this tool does not read. The person can attach it to a message instead.`)
    }
    return { file, text: read.block.text ?? '' }
  }

  async readBlob(id: string, maxBytes: number, signal?: AbortSignal): Promise<{ file: DriveFile; blob: Blob; version: number }> {
    const file = this.file(id)
    if (!file) throw new WorkspaceError('not_found', `No file has the id "${id}". Use an id from list_files or search_files.`)
    try {
      // The number first: a content that comes in between is newer than its
      // number then, and nobody saves over it by mistake.
      const { data: { item } } = await this.safely(() => itemsApi.get(id), signal)
      if (item.size > maxBytes) throw new WorkspaceError('failed', `"${item.name}" is too large for the assistant to read (over ${Math.round(maxBytes / MB)} MB).`)
      const { data: blob } = await this.safely(() => itemsApi.content(id, signal), signal)
      return { file, blob, version: item.version }
    } catch (err) {
      throw failure(`"${file.name}" could not be read`, err, signal)
    }
  }

  async upload(blob: Blob, name: string, folderId: string | null, signal?: AbortSignal): Promise<DriveFile> {
    let item: Item | null
    try {
      const at = this.place(folderId)
      item = await sendFile({ space: at.space, folder: at.parent, name, content: blob, conflict: 'rename', signal })
    } catch (err) {
      throw failure(`"${name}" could not be saved`, err, signal)
    }
    if (!item) {
      this.forget()
      throw new WorkspaceError('failed', `"${name}" was saved, but the answer with its id got lost. Find it with list_files.`)
    }
    const file = fileOf(item, folderId)
    this.files = [...this.files.filter((f) => f.id !== file.id), file]
    this.changed(folderId)
    return file
  }

  async newVersion(id: string, blob: Blob, version: number, signal?: AbortSignal): Promise<{ file: DriveFile; version: number }> {
    const known = this.file(id)
    const what = `"${known?.name ?? id}" could not be saved`
    const look = async () => (await this.safely(() => itemsApi.get(id), signal)).data.item
    let saved: Item | null = null
    try {
      const now = await look()
      if (now.version !== version) {
        throw new WorkspaceError('conflict', `"${now.name}" was changed after you read it. Read it again, then save your version of it.`)
      }
      try {
        saved = await sendFile({ space: now.space_id, folder: now.parent_id, name: now.name, content: blob, conflict: 'version', signal })
      } catch (err) {
        if (![0, 502, 504].includes(refusalOf(err).status)) throw err
      }
      if (!saved) { // no answer: whether it arrived shows in the file
        saved = await look()
        if (saved.version === version) throw new WorkspaceError('failed', `${what}: no answer came from the server.`)
      }
    } catch (err) {
      throw failure(what, err, signal)
    }
    // Somebody renamed or moved the file at this very moment: then there is a
    // new one beside it, and the answer says so with its id.
    const file = fileOf(saved, known?.folderId ?? null)
    this.files = [...this.files.filter((f) => f.id !== file.id), file]
    this.changed(file.folderId)
    return { file, version: saved.version }
  }

  async undoVersion(id: string, version: number): Promise<void> {
    try {
      const { data: { item, versions } } = await this.safely(() => itemsApi.versions(id))
      if (item.version !== version) throw new WorkspaceError('conflict', `"${item.name}" was changed since.`)
      const before = versions.find((v) => v.version === version - 1)
      if (!before) throw new WorkspaceError('failed', 'The content from before is not kept any more.')
      await this.once(() => itemsApi.restoreVersion(id, before.id))
      this.forget()
    } catch (err) {
      throw failure('The earlier content could not be put back', err)
    }
  }
}

const refused = (why: Map<string, unknown>, signal?: AbortSignal) => [...why].map(([id, err]) => ({ id, reason: reason(err, signal) }))

function fileOf(i: Item, folderId: string | null): DriveFile {
  const mime = i.mime || 'application/octet-stream'
  return {
    id: i.id, name: i.name, mime, size: i.size, folderId, starred: i.starred, shared: i.shared || i.linked,
    createdAt: i.created_at, updatedAt: i.updated_at, category: categoryOf(mime),
  }
}

/** What lies at the top of a team folder lies in the folder the space stands for. */
function entriesOf(items: readonly IndexEntry[], space: Space): { files: DriveFile[]; folders: DriveFolder[] } {
  const top = space.mine ? null : space.id
  const files: DriveFile[] = []
  const folders: DriveFolder[] = []
  for (const e of items) {
    if (e.kind === 'folder') {
      folders.push({ id: e.id, name: e.name, parentId: e.parent_id ?? top, createdAt: e.created_at, shared: e.shared })
      continue
    }
    const mime = e.mime || 'application/octet-stream'
    files.push({
      id: e.id, name: e.name, mime, size: e.size, folderId: e.parent_id ?? top, starred: e.starred, shared: e.shared,
      createdAt: e.created_at, updatedAt: e.updated_at, category: categoryOf(mime),
    })
  }
  return { files, folders }
}
