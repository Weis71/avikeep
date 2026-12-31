// Sending one file to the server.
//
// A small file goes in one request. A larger one goes in pieces, several at a
// time, and what arrived stays there: when the connection breaks, the same file
// goes on where it stopped instead of starting again.
import { itemsApi, uploadsApi, WHOLE_UPLOAD_MOST, type Item, type OnConflict, type UploadInfo } from '../api'
import { canBeRead } from '../utils/localFile'
import { mimeFromName } from '../utils/mime'
import { localRefusal, refusalOf } from '../utils/refusal'
import { RateGate } from './gate'

/** Requests with content under way at once, for all files together. A browser
 *  opens six connections to a server without HTTP/2: the rest of the app needs
 *  the others. */
const AT_ONCE = 4

// A little below what the server lets one person send in a second (routes.go):
// 30 requests with content, 10 of any other kind. The rest is for the app.
const contentPace = new RateGate(25)
const folderPace = new RateGate(8)

let free = AT_ONCE
const queue: (() => void)[] = []

async function inTurn<T>(send: () => Promise<T>, signal?: AbortSignal): Promise<T> {
  if (free > 0) free--
  else await new Promise<void>((go) => queue.push(go)) // whoever finishes hands over its place
  try {
    await contentPace.acquire(signal)
    return await send()
  } finally {
    const next = queue.shift()
    if (next) next()
    else free++
  }
}

/** After a broken connection, or when the server is busy: seconds to wait
 *  before each new attempt. */
const WAITS = [1, 3, 8, 20, 40]

function pause(seconds: number, signal?: AbortSignal): Promise<void> {
  return new Promise((done, stopped) => {
    const stop = () => { clearTimeout(timer); stopped(signal?.reason) }
    const timer = setTimeout(() => { signal?.removeEventListener('abort', stop); done() }, seconds * 1000)
    signal?.addEventListener('abort', stop, { once: true })
  })
}

const offline = () => typeof navigator !== 'undefined' && navigator.onLine === false

/** Asks again when it may work a moment later. `safe`: the request may have
 *  arrived although no answer came, and doing it twice is no harm. */
export async function patiently<T>(ask: () => Promise<T>, safe: boolean, signal?: AbortSignal): Promise<T> {
  for (let tries = 0; ; tries++) {
    signal?.throwIfAborted()
    try {
      return await ask()
    } catch (err) {
      const { status, retryAfterSeconds } = refusalOf(err)
      const refusedForNow = status === 429 || status === 503
      const unknown = status === 0 || status === 502 || status === 504
      if (signal?.aborted || tries === WAITS.length || !(refusedForNow || (safe && unknown))) throw err
      await pause(Math.max(retryAfterSeconds, WAITS[tries]), signal)
      while (offline()) await pause(2, signal) // however long it takes
    }
  }
}

/** Makes a folder, or takes the one that is there. When a file has the name, the
 *  folder gets a number. `rename`: a new one in any case. */
export async function makeFolder(space: string, parent: string | null, name: string, how: 'merge' | 'rename' = 'merge', signal?: AbortSignal): Promise<Item> {
  const make = (conflict: OnConflict) => patiently(async () => {
    await folderPace.acquire(signal)
    return itemsApi.createFolder(space, parent, name, conflict)
  }, conflict === 'merge', signal)
  try {
    return (await make(how)).data
  } catch (err) {
    if (how === 'rename' || refusalOf(err).code !== 'NAME_TAKEN') throw err
    return (await make('rename')).data
  }
}

/** Content that comes into being on the way, such as an entry of a ZIP file: it
 *  can be read once, from the beginning to the end. */
export interface Streamed { size: number; stream: ReadableStream<Uint8Array> }

export interface Sending {
  space: string
  folder: string | null
  name: string
  content: Blob | Streamed
  /** When it is not given, the content's own type counts, or its name. */
  mime?: string
  conflict: OnConflict
  /** How much of the file arrived. */
  onSent?: (bytes: number) => void
  signal?: AbortSignal
  /** An upload that began earlier: only what is missing is sent. */
  began?: string
  onBegan?: (id: string) => void
}

/** The browser's word for a file's type, or what its name says. */
export const typeOf = (content: Blob | Streamed, name: string) =>
  (content instanceof Blob && content.type) || mimeFromName(name) || 'application/octet-stream'

/** A file that is gone from the disk looks like a broken connection. Nothing is
 *  gained by trying again. */
const tellGone = (content: Blob) => async (err: unknown): Promise<never> => {
  if (refusalOf(err).status === 0 && !await canBeRead(content)) throw localRefusal('SOURCE_GONE')
  throw err
}

/** Hands out the content piece by piece, asked for in order. */
function cut(content: Blob | Streamed, size: number): { piece: (n: number) => Promise<Blob>; done: () => void } {
  if (content instanceof Blob) return { piece: async (n) => content.slice(n * size, (n + 1) * size), done: () => {} }
  const from = content.stream.getReader()
  let left = content.size
  let over: Uint8Array | undefined
  const next = async () => { const part = over ?? (await from.read()).value; over = undefined; return part }
  const read = async (): Promise<Blob> => {
    const parts: Uint8Array<ArrayBuffer>[] = []
    for (let missing = Math.min(size, left); missing > 0;) {
      const part = await next()
      if (!part) throw localRefusal('SOURCE_DAMAGED') // it said it was longer
      parts.push(part.slice(0, missing))
      if (part.length > missing) over = part.subarray(missing)
      missing -= Math.min(part.length, missing)
      left -= parts[parts.length - 1].length
    }
    // A source tells at the end whether everything was right.
    if (left === 0) {
      for (let more = await next(); more; more = await next()) if (more.length) throw localRefusal('SOURCE_DAMAGED')
    }
    return new Blob(parts)
  }
  let last: Promise<unknown> = Promise.resolve()
  return {
    piece: () => { const it = last.then(read); last = it.catch(() => {}); return it },
    done: () => { from.cancel().catch(() => {}) },
  }
}

/** Sends a file. null: it arrived, but the answer was lost on the way. */
export async function sendFile(s: Sending): Promise<Item | null> {
  const info: UploadInfo = {
    space_id: s.space, parent_id: s.folder, name: s.name, mime: s.mime || typeOf(s.content, s.name), size: s.content.size, conflict: s.conflict,
  }
  if (s.content.size <= WHOLE_UPLOAD_MOST) {
    const { piece, done } = cut(s.content, WHOLE_UPLOAD_MOST)
    try {
      const content = await piece(0)
      return (await patiently(() => inTurn(() => uploadsApi.whole(info, content, s.onSent, s.signal).catch(tellGone(content)), s.signal), false, s.signal)).data
    } finally {
      done()
    }
  }
  const pieces = await begin(info, s)
  await sendPieces(pieces, s)
  let unanswered = false
  try {
    return (await patiently(() => uploadsApi.finish(pieces.id, s.conflict, s.signal).catch((err) => {
      unanswered ||= [0, 502, 504].includes(refusalOf(err).status)
      throw err
    }), true, s.signal)).data
  } catch (err) {
    if (unanswered && refusalOf(err).status === 404) return null // the first request did it
    throw err
  }
}

interface Pieces { id: string; size: number; missing: number[]; there: number }

const numbers = (n: number) => Array.from({ length: n }, (_, i) => i)

async function begin(info: UploadInfo, s: Sending): Promise<Pieces> {
  if (s.began) {
    try {
      const { data } = await patiently(() => uploadsApi.get(s.began!), true, s.signal)
      const have = new Set(data.have)
      return {
        id: data.id, size: data.chunk_size, missing: numbers(data.chunks).filter((n) => !have.has(n)),
        there: data.have.reduce((sum, n) => sum + Math.min(data.chunk_size, info.size - n * data.chunk_size), 0),
      }
    } catch (err) {
      if (refusalOf(err).status !== 404) throw err
      // The server gave it up meanwhile: from the beginning.
    }
  }
  const { data } = await patiently(() => uploadsApi.start(info, s.signal), false, s.signal)
  s.onBegan?.(data.id)
  return { id: data.id, size: data.chunk_size, missing: numbers(data.chunks), there: 0 }
}

async function sendPieces(p: Pieces, s: Sending): Promise<void> {
  let there = p.there
  const underWay = new Map<number, number>()
  const tell = () => s.onSent?.(there + [...underWay.values()].reduce((a, b) => a + b, 0))
  tell()

  // One that fails for good stops the others.
  const stop = new AbortController()
  const signal = s.signal ? AbortSignal.any([s.signal, stop.signal]) : stop.signal
  const rest = [...p.missing]
  const content = cut(s.content, p.size)
  const work = async () => {
    for (let n = rest.shift(); n !== undefined; n = rest.shift()) {
      const number = n
      const piece = await content.piece(number)
      const sent = (bytes: number) => { underWay.set(number, Math.min(bytes, piece.size)); tell() }
      await patiently(() => inTurn(() => { sent(0); return uploadsApi.putChunk(p.id, number, piece, sent, signal).catch(tellGone(piece)) }, signal), true, signal)
      underWay.delete(number)
      there += piece.size
      tell()
    }
  }
  try {
    await Promise.all(numbers(Math.min(AT_ONCE, rest.length)).map(work))
  } catch (err) {
    stop.abort()
    throw err
  } finally {
    content.done()
  }
}

// ── After the page was closed ───────────────────────────────────────────────
//
// The server keeps an unfinished upload for a day. Which one belongs to which
// file is noted in this browser, so that choosing the same file again goes on
// with it. The note is a digest: it does not say what the file is called.

const NOTES = 'avikeep-unfinished-uploads'
const KEPT_MS = 24 * 3600_000

type Notes = Record<string, [upload: string, at: number]>

function readNotes(): Notes {
  try {
    const all = Object.entries(JSON.parse(localStorage.getItem(NOTES) ?? '{}') as Notes)
    return Object.fromEntries(all.filter(([, note]) => Array.isArray(note) && Date.now() - note[1] < KEPT_MS))
  } catch {
    return {}
  }
}

function writeNotes(notes: Notes) {
  try {
    if (Object.keys(notes).length) localStorage.setItem(NOTES, JSON.stringify(notes))
    else localStorage.removeItem(NOTES)
  } catch { /* then it starts anew */ }
}

/** Names a file on this device and where it goes. Its last change counts, so
 *  pieces of two different contents never become one file. */
export async function uploadMark(space: string, folder: string | null, file: File): Promise<string> {
  const text = JSON.stringify([space, folder, file.name, file.size, file.lastModified])
  const digest = new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text)))
  return [...digest].map((b) => b.toString(16).padStart(2, '0')).join('')
}

export const unfinished = {
  find: (mark: string): string | undefined => readNotes()[mark]?.[0],
  note: (mark: string, upload: string) => writeNotes({ ...readNotes(), [mark]: [upload, Date.now()] }),
  forget: (mark: string) => {
    const { [mark]: gone, ...rest } = readNotes()
    if (gone) writeNotes(rest)
  },
}
