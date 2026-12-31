// Files on their way into and out of confidential spaces. They are sealed and
// opened in this browser; the server moves bytes that mean nothing to it.
import { confidentialApi } from '../../api/vault'
import { localRefusal, refusalOf } from '../../utils/refusal'
import { Sealing, openContent, type Content } from '../../utils/spaces/content'
import { previewOf } from '../../utils/fileTypes'
import { RateGate } from '../gate'
import type { Incoming } from '../transfers'
import { patiently, typeOf } from '../uploads'
import { above, addFiles, folderAt, goodName, inTrash, makeFolders, newVersion, withContents, type Entries, type Entry, type Plan } from './files'
import { noteOf, type Space } from './space'

export type SpaceTransferState = 'waiting' | 'sending' | 'done' | 'failed' | 'cancelled'
export interface SpaceTransfer { id: number; name: string; size: number; sent: number; state: SpaceTransferState; error?: unknown }

interface Job extends SpaceTransfer {
  space: Space
  file: File
  mime: string
  parent: string | null
  /** Of the new file, or of the one that gets a new version. */
  entry: string
  replaces: boolean
  stop: AbortController
  /** Once it is on the server; only the signed change is missing then. */
  content?: Content
}

const AT_ONCE = 2
/** Between two signed changes while more is coming: one for each of a thousand
 *  files would fill the history. */
const GATHER_MS = 1500
const contentPace = new RateGate(20)

export class SpaceTransfers {
  private jobs: Job[] = []
  private shown: readonly SpaceTransfer[] = []
  private readonly listeners = new Set<() => void>()
  private readonly storing = new Set<string>()
  private next = 1

  readonly get = (): readonly SpaceTransfer[] => this.shown
  readonly subscribe = (listener: () => void): (() => void) => {
    this.listeners.add(listener)
    return () => this.listeners.delete(listener)
  }

  private tell() {
    this.shown = this.jobs.map(({ id, name, size, sent, state, error }) => ({ id, name, size, sent, state, error }))
    this.listeners.forEach((l) => l())
  }

  /** Whether something is on its way. */
  get busy(): boolean { return this.jobs.some((j) => j.state === 'waiting' || j.state === 'sending') }

  /** Puts files in a folder, with the folders they come in. */
  async add(space: Space, folder: string | null, files: readonly Incoming[], emptyFolders: readonly string[][] = []): Promise<void> {
    const paths = [...new Map([...files.map((f) => f.path), ...emptyFolders].filter((p) => p.length).map((p) => [JSON.stringify(p), p])).values()]
    if (paths.length) {
      paths.flat().forEach(goodName)
      await space.change(makeFolders(folder, paths), noteOf('folder', [...new Set(paths.map((p) => p[0]))]))
    }
    this.start(files.map(({ file, path }) => ({
      space, file, name: file.name, replaces: false, entry: crypto.randomUUID(), parent: (path.length ? folderAt(space.now!.entries, folder, path) : folder) ?? folder,
    })))
  }

  newVersion(space: Space, entry: Entry, file: File): void {
    this.start([{ space, file, name: entry.name, replaces: true, entry: entry.id, parent: entry.parent }])
  }

  private start(jobs: Pick<Job, 'space' | 'file' | 'name' | 'replaces' | 'entry' | 'parent'>[]) {
    this.jobs = [...this.jobs.filter((j) => j.state !== 'done' && j.state !== 'cancelled'), ...jobs.map((j): Job => ({
      ...j, id: this.next++, size: j.file.size, sent: 0, state: 'waiting', mime: typeOf(j.file, j.file.name), stop: new AbortController(),
    }))]
    this.tell()
    this.go()
  }

  private go() {
    for (const job of this.jobs) {
      if (this.jobs.filter((j) => j.state === 'sending' && !j.content).length >= AT_ONCE) return
      if (job.state === 'waiting') void this.run(job)
    }
  }

  private async run(job: Job) {
    job.state = 'sending'
    try {
      if (!job.replaces) goodName(job.name)
      job.content ??= await this.send(job)
      job.sent = job.size
      this.tell()
      void this.store(job.space)
    } catch (err) {
      if (job.state === 'sending') { job.state = job.stop.signal.aborted ? 'cancelled' : 'failed'; job.error = err }
      this.tell()
    }
    this.go()
  }

  private async send(job: Job): Promise<Content> {
    const { space, file, stop: { signal } } = job
    const sealing = new Sealing(file)
    const next = () => sealing.next().catch(() => { throw localRefusal('SOURCE_GONE') }) // or it was changed
    const onSent = (before: number) => (bytes: number) => { job.sent = Math.min(job.size, before + bytes); this.tell() }
    // Under a new id each time: nobody knows how much of the last try arrived,
    // and what is never signed for is thrown away by the server.
    let id = ''
    const inTurn = <T,>(ask: () => Promise<T>) => patiently(async () => { await contentPace.acquire(signal); return ask() }, true, signal)
    if (sealing.pieces === 1) {
      const piece = await next()
      await inTurn(() => { id = crypto.randomUUID(); return confidentialApi.putWhole(space.id, id, piece, onSent(0), signal) })
    } else {
      const { data } = await inTurn(() => { id = crypto.randomUUID(); return confidentialApi.startUpload(space.id, id, sealing.size, signal) })
      try {
        for (let n = 0; n < sealing.pieces; n++) {
          const piece = await next()
          await inTurn(() => confidentialApi.putChunk(space.id, id, n, piece, onSent(n * data.chunk_size), signal))
        }
      } catch (err) {
        confidentialApi.cancelUpload(space.id, id).catch(() => {}) // the server tidies up by itself, too
        throw err
      }
    }
    signal.throwIfAborted()
    return { id, key: sealing.key, digest: await sealing.digest(), size: file.size, by: space.me.user, at: new Date().toISOString() }
  }

  /** Signs for what arrived. Only then it is in the space. */
  private async store(space: Space) {
    if (this.storing.has(space.id)) return
    this.storing.add(space.id)
    const of = (test: (j: Job) => boolean) => this.jobs.filter((j) => j.space === space && test(j))
    try {
      for (;;) {
        const ready = of((j) => j.state === 'sending' && !!j.content)
        if (!ready.length) return
        const [versions, files] = [ready.filter((j) => j.replaces), ready.filter((j) => !j.replaces)]
        for (const j of versions) await this.sign(space, [j], newVersion(j.entry, j.content!, j.mime), 'version')
        if (files.length) await this.sign(space, files, addFiles(files.map((j) => ({ id: j.entry, parent: j.parent, name: j.name, mime: j.mime, content: j.content! }))), 'add')
        if (of((j) => j.state === 'waiting' || (j.state === 'sending' && !j.content)).length) await new Promise((r) => { setTimeout(r, GATHER_MS) })
      }
    } finally {
      this.storing.delete(space.id)
    }
  }

  private async sign(space: Space, jobs: Job[], plan: Plan, did: 'add' | 'version') {
    try {
      await space.change(plan, noteOf(did, jobs.map((j) => j.name)))
      for (const j of jobs) j.state = 'done'
    } catch (err) {
      // The server may have thrown away what waited for too long.
      const lost = refusalOf(err).code === 'UPLOAD_INCOMPLETE'
      for (const j of jobs) { j.state = 'failed'; j.error = err; if (lost) j.content = undefined }
    }
    this.tell()
  }

  retry(): void {
    for (const j of this.jobs) if (j.state === 'failed') { j.state = 'waiting'; j.error = undefined; j.sent = 0; j.stop = new AbortController() }
    this.tell()
    this.go()
  }

  stop(id?: number): void {
    for (const j of this.jobs) {
      // What waits for its signature is finished in a moment.
      if ((id !== undefined && j.id !== id) || j.content || !(j.state === 'waiting' || j.state === 'sending')) continue
      j.state = 'cancelled'
      j.stop.abort()
    }
    this.tell()
    this.go()
  }

  clear(): void {
    this.jobs = this.jobs.filter((j) => j.state === 'waiting' || j.state === 'sending')
    this.tell()
  }

  close(): void {
    this.stop()
    this.jobs = []
    this.tell()
    this.listeners.clear()
  }
}

// ── Out of a space ──────────────────────────────────────────────────────────

/** Loads and opens one version of a file. Only what this browser shows gets its
 *  type: another member chose it, and a page would run in the app's own place. */
export async function readContent(space: Space, c: Content, mime?: string, onRead?: (bytes: number) => void, signal?: AbortSignal): Promise<Blob> {
  const from = await patiently(async () => { await contentPace.acquire(signal); return confidentialApi.content(space.id, c.id, signal) }, true, signal)
  const kind = previewOf(mime)
  const type = kind && kind !== 'text' ? mime : 'application/octet-stream'
  try {
    return await openContent(from, c, type, onRead)
  } catch (err) {
    if (err instanceof TypeError && !signal?.aborted) throw Object.assign(new Error('the connection broke'), { isAxiosError: true })
    throw err
  }
}

/** A name that is safe in an archive, whoever chose it. */
// eslint-disable-next-line no-control-regex
const inArchive = (name: string) => name.replace(/[/\\\u0000-\u001f]/g, '_').replace(/^\.+$/, '_')

/** Files and folders as one ZIP file, made in this browser. */
export async function zipOf(space: Space, entries: Entries, ids: readonly string[], onRead?: (bytes: number, of: number) => void, signal?: AbortSignal): Promise<Blob> {
  const files = withContents(entries, ids).filter((e) => e.content && !inTrash(entries, e))
  const from = new Set(ids)
  const size = files.reduce((sum, e) => sum + e.content!.size, 0)
  const { configure, ZipWriter, BlobReader, BlobWriter } = await import('@zip.js/zip.js')
  configure({ useWebWorkers: false }) // the app's rules allow no workers of others
  const zip = new ZipWriter(new BlobWriter('application/zip'), { level: 0 })
  let before = 0
  for (const e of files) {
    const way = above(entries, e)
    const start = way.findIndex((f) => from.has(f.id))
    const path = [...(start < 0 ? [] : way.slice(start)), e].map((f) => inArchive(f.name)).join('/')
    const blob = await readContent(space, e.content!, undefined, (bytes) => onRead?.(before + bytes, size), signal)
    await zip.add(path, new BlobReader(blob), { lastModDate: new Date(e.content!.at) })
    before += e.content!.size
  }
  return zip.close()
}
