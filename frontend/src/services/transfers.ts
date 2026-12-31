// The uploads this page is working on: what waits, how far each file is, and
// what has to be decided. It goes on whichever page of the app is open; the
// panel at the bottom shows it (components/files/TransfersPanel.tsx).
import { uploadsApi, WHOLE_UPLOAD_MOST, type Item, type OnConflict } from '../api'
import { inUseWhile } from '../utils/inUse'
import { onLeaving } from '../utils/leaving'
import { refusalOf, type Refusal } from '../utils/refusal'
import { filesChanged } from './fileChanges'
import { makeFolder, sendFile, unfinished, uploadMark } from './uploads'

const FILES_AT_ONCE = 3
const TELL_EVERY_MS = 100

/** Where files go. */
export interface Target {
  space: string
  folder: string | null
  /** What the person calls it. */
  name: string
}

/** taken: there is something with this name, and somebody has to decide. */
export type TransferState = 'waiting' | 'sending' | 'taken' | 'done' | 'failed' | 'cancelled'
/** What to do with a name that is taken. */
export type Decision = 'rename' | 'version' | 'skip'

export interface Transfer {
  id: number
  batch: number
  name: string
  /** The folders below the target it lies in, when a whole folder is sent. */
  path: string[]
  target: Target
  size: number
  sent: number
  state: TransferState
  /** Why it failed. */
  why: Refusal | null
  /** While it is `taken`: the name belongs to a folder, so there is nothing
   *  this could be a new version of. */
  folder: boolean
  item: Item | null
}

/** A file on this device, with the folders above it. */
export interface Incoming { file: File; path: string[] }

interface Batch {
  target: Target
  /** The folders made so far, by their path. */
  folders: Map<string, Promise<string>>
  /** Decided for every name that is taken. */
  decision: Decision | null
}
interface Job { file: File; batch: Batch; conflict: OnConflict; stop: AbortController; began?: string; mark?: string }

const all = new Map<number, Transfer>()
const jobs = new Map<number, Job>()
let waiting: number[] = []
let running = 0
let last = 0

// ── For the screen ──────────────────────────────────────────────────────────

let shown: readonly Transfer[] = []
const listeners = new Set<() => void>()
let planned: ReturnType<typeof setTimeout> | undefined

function tellNow() {
  clearTimeout(planned)
  planned = undefined
  shown = [...all.values()]
  for (const tell of [...listeners]) tell()
}

function set(id: number, change: Partial<Transfer>) {
  const t = all.get(id)
  if (!t) return
  all.set(id, { ...t, ...change })
  planned ??= setTimeout(tellNow, TELL_EVERY_MS)
}

// ── The work ────────────────────────────────────────────────────────────────

const under = (path: string[]) => path.join('/')

/** The folder a file goes to, made on the way when it is not there. */
async function folderOf(batch: Batch, path: string[]): Promise<string | null> {
  if (path.length === 0) return batch.target.folder
  const key = under(path)
  let made = batch.folders.get(key)
  if (!made) {
    made = folderOf(batch, path.slice(0, -1)).then((parent) => makeFolder(batch.target.space, parent, path[path.length - 1])).then((f) => f.id)
    batch.folders.set(key, made)
    made.catch(() => batch.folders.delete(key)) // the next try makes it anew
  }
  return made
}

/** Refusals that are about the place: every other file would hear the same. */
const FULL = new Set(['QUOTA_EXCEEDED', 'DISK_FULL'])
const CLOSED = new Set(['READ_ONLY', 'FOLDER_GONE', 'NOT_FOUND'])

function giveUpAlike(id: number, why: Refusal) {
  const failed = all.get(id)
  if (!failed) return
  const alike = (t: Transfer) =>
    FULL.has(why.code) ? t.target.space === failed.target.space : CLOSED.has(why.code) && t.batch === failed.batch
  waiting = waiting.filter((other) => {
    const t = all.get(other)
    if (!t || !alike(t)) return true
    set(other, { state: 'failed', why })
    return false
  })
}

async function run(id: number): Promise<void> {
  const job = jobs.get(id)
  const t = all.get(id)
  if (!job || !t) return
  job.stop = new AbortController()
  const { signal } = job.stop
  set(id, { state: 'sending', sent: 0, why: null })
  try {
    const folder = await folderOf(job.batch, t.path)
    signal.throwIfAborted()
    if (t.size > WHOLE_UPLOAD_MOST && !job.mark) {
      job.mark = await uploadMark(t.target.space, folder, job.file)
      job.began ??= unfinished.find(job.mark)
    }
    const item = await sendFile({
      space: t.target.space, folder, name: t.name, content: job.file, conflict: job.conflict, signal, began: job.began,
      onSent: (sent) => set(id, { sent: Math.min(sent, t.size) }),
      onBegan: (upload) => { job.began = upload; if (job.mark) unfinished.note(job.mark, upload) },
    })
    if (job.mark) unfinished.forget(job.mark)
    jobs.delete(id)
    set(id, { state: 'done', sent: t.size, item })
    filesChanged()
  } catch (err) {
    if (signal.aborted) return // cancel() said the rest
    const why = refusalOf(err)
    if (why.code === 'NAME_TAKEN') {
      const how = job.batch.decision
      // Asking the same thing twice gets the same answer.
      if (how && how !== job.conflict) decide(id, how)
      else set(id, { state: 'taken', folder: job.conflict === 'version' })
      return
    }
    set(id, { state: 'failed', why })
    giveUpAlike(id, why)
  }
}

function pump() {
  while (running < FILES_AT_ONCE && waiting.length) {
    running++
    void run(waiting.shift()!).finally(() => { running--; pump() })
  }
}

function decide(id: number, how: Decision) {
  const job = jobs.get(id)
  if (!job) return
  if (how === 'skip') {
    drop(id)
    set(id, { state: 'cancelled' })
    return
  }
  job.conflict = how
  set(id, { state: 'waiting' })
  waiting.unshift(id)
}

/** Forgets the work on a file, at the server too. */
function drop(id: number) {
  const job = jobs.get(id)
  if (!job) return
  jobs.delete(id)
  waiting = waiting.filter((other) => other !== id)
  job.stop.abort()
  if (job.mark) unfinished.forget(job.mark)
  if (job.began) uploadsApi.cancel(job.began).catch(() => {}) // the server gives it up by itself after a day
}

const isOver = (t: Transfer) => t.state === 'done' || t.state === 'cancelled' || t.state === 'failed'

export const transfers = {
  subscribe(tell: () => void) {
    listeners.add(tell)
    return () => { listeners.delete(tell) }
  },
  get: () => shown,
  /** Something would be lost if the page were closed now. */
  busy: () => running > 0 || waiting.length > 0 || [...all.values()].some((t) => t.state === 'taken'),

  /** `folders` are ones with nothing in them, which no file brings along. */
  add(target: Target, files: Incoming[], folders: string[][] = []) {
    const batch: Batch = { target, folders: new Map(), decision: null }
    const number = ++last
    for (const { file, path } of files) {
      const id = ++last
      all.set(id, { id, batch: number, name: file.name, path, target, size: file.size, sent: 0, state: 'waiting', why: null, folder: false, item: null })
      jobs.set(id, { file, batch, conflict: 'ask', stop: new AbortController() })
      waiting.push(id)
    }
    if (folders.length) {
      void Promise.allSettled(folders.map((path) => folderOf(batch, path))).then(filesChanged)
    }
    tellNow()
    pump()
  },

  /** `others`: the same for every name of this upload that is taken. */
  decide(id: number, how: Decision, others: boolean) {
    const t = all.get(id)
    if (!t) return
    if (others) {
      const job = jobs.get(id)
      if (job) job.batch.decision = how
      for (const o of all.values()) if (o.batch === t.batch && o.state === 'taken') decide(o.id, how)
    } else if (t.state === 'taken') decide(id, how)
    tellNow()
    pump()
  },

  cancel(id: number) {
    const t = all.get(id)
    if (!t || t.state === 'done') return
    drop(id)
    set(id, { state: 'cancelled' })
    tellNow()
  },

  cancelAll() {
    for (const t of [...all.values()]) if (!isOver(t)) { drop(t.id); set(t.id, { state: 'cancelled' }) }
    tellNow()
  },

  /** Without an id: everything that failed. */
  retry(id?: number) {
    for (const t of all.values()) {
      if (t.state !== 'failed' || (id !== undefined && t.id !== id) || !jobs.has(t.id)) continue
      set(t.id, { state: 'waiting', why: null })
      waiting.push(t.id)
    }
    tellNow()
    pump()
  },

  /** Clears the list of everything that is over. */
  clear() {
    for (const t of [...all.values()]) if (isOver(t)) { drop(t.id); all.delete(t.id) }
    tellNow()
  },
}

// The server keeps what arrived for a day, so the same person can go on.
onLeaving(() => {
  for (const job of jobs.values()) job.stop.abort()
  jobs.clear()
  waiting = []
  all.clear()
  tellNow()
})

// A question nobody answers is no use.
inUseWhile(() => running > 0 || waiting.length > 0)

if (typeof window !== 'undefined') {
  window.addEventListener('beforeunload', (e) => { if (transfers.busy()) e.preventDefault() })
}
