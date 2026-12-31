// services/backup/local.ts — the parts of AVIkeep Backup that live on this device.
//
//   - Folder access through the File System Access API. A folder handle can be
//     kept (in IndexedDB) and used again on later visits, which is what makes
//     scheduled backups possible in a browser at all. Chrome, Edge and Opera on
//     a computer have it; elsewhere a backup runs only when the person picks the
//     folder (an <input webkitdirectory>), and the screens say so.
//   - The run journal (ports.ts › JournalPort) in IndexedDB.
//   - This device's id and a readable label for it.
//   - Restore targets: a folder on this device, a ZIP, or one file.
//
// Nothing secret is stored here: handles, chunk ids and pack ids. The keys stay
// in memory (services/backup/crypto.ts).

import type { JournalEntry, JournalPort, ScanOptions, ScanResult, Source, SourceFile } from './ports'
import type { RestoreSink, RestoreWriter } from './restore'

// ── Folder access ─────────────────────────────────────────────────────────────

interface PermissionCapable {
  queryPermission?(opts: { mode: 'read' | 'readwrite' }): Promise<PermissionState>
  requestPermission?(opts: { mode: 'read' | 'readwrite' }): Promise<PermissionState>
}

type DirHandle = FileSystemDirectoryHandle & PermissionCapable & {
  values(): AsyncIterable<FileSystemDirectoryHandle | FileSystemFileHandle>
}

export function canKeepFolders(): boolean {
  return typeof window !== 'undefined' && typeof (window as unknown as { showDirectoryPicker?: unknown }).showDirectoryPicker === 'function'
}

/** Asks the person for a folder. Must be called from a click. */
export async function pickFolder(mode: 'read' | 'readwrite' = 'read'): Promise<FileSystemDirectoryHandle> {
  const picker = (window as unknown as { showDirectoryPicker: (o: object) => Promise<FileSystemDirectoryHandle> }).showDirectoryPicker
  return picker({ id: mode === 'read' ? 'avikeep-backup-source' : 'avikeep-backup-restore', mode })
}

export async function folderPermission(handle: FileSystemDirectoryHandle, mode: 'read' | 'readwrite' = 'read'): Promise<PermissionState> {
  const h = handle as DirHandle
  if (typeof h.queryPermission !== 'function') return 'granted'
  try {
    return await h.queryPermission({ mode })
  } catch {
    return 'denied'
  }
}

/** Asks again for access to a kept folder. Must be called from a click. */
export async function requestFolderPermission(handle: FileSystemDirectoryHandle, mode: 'read' | 'readwrite' = 'read'): Promise<boolean> {
  const h = handle as DirHandle
  if (typeof h.requestPermission !== 'function') return true
  try {
    return (await h.requestPermission({ mode })) === 'granted'
  } catch {
    return false
  }
}

function abortError() {
  return new DOMException('Stopped', 'AbortError')
}

/** A kept folder as a backup source. */
export function directorySource(root: FileSystemDirectoryHandle): Source {
  return {
    name: root.name,
    async scan(opts: ScanOptions): Promise<ScanResult> {
      const files: SourceFile[] = []
      const dirs: string[] = []
      const skipped: ScanResult['skipped'] = []
      const walk = async (dir: DirHandle, prefix: string): Promise<void> => {
        for await (const entry of dir.values()) {
          if (opts.signal?.aborted) throw abortError()
          const path = prefix ? `${prefix}/${entry.name}` : entry.name
          if (entry.kind === 'directory') {
            if (opts.exclude(path, true)) continue
            dirs.push(path)
            try {
              await walk(entry as DirHandle, path)
            } catch (err) {
              if ((err as Error)?.name === 'AbortError') throw err
              skipped.push({ path, reason: 'this folder could not be read' })
            }
            continue
          }
          if (opts.exclude(path, false)) continue
          try {
            const file = await (entry as FileSystemFileHandle).getFile()
            if (opts.maxFileBytes > 0 && file.size > opts.maxFileBytes) {
              skipped.push({ path, reason: 'larger than the size limit' })
              continue
            }
            const handle = entry as FileSystemFileHandle
            files.push({ path, size: file.size, mtime: file.lastModified, open: () => handle.getFile() })
            opts.onCount?.(files.length)
          } catch {
            skipped.push({ path, reason: 'could not be read' })
          }
        }
      }
      await walk(root as DirHandle, '')
      return { files, dirs, skipped }
    },
  }
}

/**
 * Files picked with <input webkitdirectory> as a backup source (browsers that
 * cannot keep a folder). Paths drop the folder's own name, as a kept folder's do.
 */
export function fileListSource(list: File[]): Source {
  const rel = (f: File) => (f as File & { webkitRelativePath?: string }).webkitRelativePath || f.name
  const first = list.length ? rel(list[0]).split('/')[0] : 'Folder'
  return {
    name: first,
    async scan(opts: ScanOptions): Promise<ScanResult> {
      const files: SourceFile[] = []
      const dirs = new Set<string>()
      const skipped: ScanResult['skipped'] = []
      outer: for (const f of list) {
        if (opts.signal?.aborted) throw abortError()
        const parts = rel(f).split('/').slice(1)
        if (parts.length === 0) continue
        for (let i = 1; i < parts.length; i++) {
          const dir = parts.slice(0, i).join('/')
          if (opts.exclude(dir, true)) continue outer
        }
        const path = parts.join('/')
        if (opts.exclude(path, false)) continue
        for (let i = 1; i < parts.length; i++) dirs.add(parts.slice(0, i).join('/'))
        if (opts.maxFileBytes > 0 && f.size > opts.maxFileBytes) {
          skipped.push({ path, reason: 'larger than the size limit' })
          continue
        }
        files.push({ path, size: f.size, mtime: f.lastModified, open: async () => f })
        opts.onCount?.(files.length)
      }
      return { files, dirs: [...dirs], skipped }
    },
  }
}

// ── IndexedDB: kept folders and the run journal ───────────────────────────────

const DB_NAME = 'avikeep-backup'
const DB_VERSION = 1
let dbPromise: Promise<IDBDatabase> | null = null

function db(): Promise<IDBDatabase> {
  if (!dbPromise) {
    dbPromise = new Promise((resolve, reject) => {
      const req = indexedDB.open(DB_NAME, DB_VERSION)
      req.onupgradeneeded = () => {
        const d = req.result
        if (!d.objectStoreNames.contains('folders')) d.createObjectStore('folders')
        if (!d.objectStoreNames.contains('journal')) d.createObjectStore('journal')
      }
      req.onsuccess = () => resolve(req.result)
      req.onerror = () => {
        dbPromise = null
        reject(req.error)
      }
    })
  }
  return dbPromise
}

function done(tx: IDBTransaction): Promise<void> {
  return new Promise((resolve, reject) => {
    tx.oncomplete = () => resolve()
    tx.onerror = () => reject(tx.error)
    tx.onabort = () => reject(tx.error)
  })
}

function result<T>(req: IDBRequest<T>): Promise<T> {
  return new Promise((resolve, reject) => {
    req.onsuccess = () => resolve(req.result)
    req.onerror = () => reject(req.error)
  })
}

export async function saveFolder(planId: string, handle: FileSystemDirectoryHandle): Promise<void> {
  const tx = (await db()).transaction('folders', 'readwrite')
  tx.objectStore('folders').put(handle, planId)
  await done(tx)
}

export async function loadFolder(planId: string): Promise<FileSystemDirectoryHandle | null> {
  try {
    const tx = (await db()).transaction('folders', 'readonly')
    return ((await result(tx.objectStore('folders').get(planId))) as FileSystemDirectoryHandle | undefined) ?? null
  } catch {
    return null
  }
}

export async function forgetFolder(planId: string): Promise<void> {
  const tx = (await db()).transaction(['folders', 'journal'], 'readwrite')
  tx.objectStore('folders').delete(planId)
  tx.objectStore('journal').delete(IDBKeyRange.bound(`${planId}:`, `${planId}:￿`))
  await done(tx)
}

/** The run journal, one record per chunk, keyed "<plan id>:<chunk id>". */
export const idbJournal: JournalPort = {
  async load(planId) {
    const tx = (await db()).transaction('journal', 'readonly')
    const values = await result(tx.objectStore('journal').getAll(IDBKeyRange.bound(`${planId}:`, `${planId}:￿`)))
    return values as JournalEntry[]
  },
  async append(planId, entries) {
    if (entries.length === 0) return
    const tx = (await db()).transaction('journal', 'readwrite')
    const store = tx.objectStore('journal')
    for (const e of entries) store.put(e, `${planId}:${e[0]}`)
    await done(tx)
  },
  async clear(planId) {
    const tx = (await db()).transaction('journal', 'readwrite')
    tx.objectStore('journal').delete(IDBKeyRange.bound(`${planId}:`, `${planId}:￿`))
    await done(tx)
  },
}

// ── This device ───────────────────────────────────────────────────────────────

const DEVICE_KEY = 'avikeep-backup-device'

/** A random id for this browser profile (not a secret, not a fingerprint). */
export function deviceId(): string {
  try {
    let id = localStorage.getItem(DEVICE_KEY)
    if (!id) {
      id = crypto.randomUUID()
      localStorage.setItem(DEVICE_KEY, id)
    }
    return id
  } catch {
    return 'this-device'
  }
}

/** "Edge on Windows", "Chrome on macOS" … for telling devices apart. */
export function deviceLabel(): string {
  const ua = navigator.userAgent
  const browser = /Edg\//.test(ua) ? 'Edge' : /OPR\//.test(ua) ? 'Opera' : /Firefox\//.test(ua) ? 'Firefox'
    : /Chrome\//.test(ua) ? 'Chrome' : /Safari\//.test(ua) ? 'Safari' : 'Browser'
  const os = /Windows/.test(ua) ? 'Windows' : /Mac OS X|Macintosh/.test(ua) ? 'macOS' : /Android/.test(ua) ? 'Android'
    : /iPhone|iPad/.test(ua) ? 'iOS' : /CrOS/.test(ua) ? 'ChromeOS' : /Linux/.test(ua) ? 'Linux' : ''
  return os ? `${browser} · ${os}` : browser
}

// ── Restore targets ───────────────────────────────────────────────────────────

/**
 * Restores into a new folder inside `parent`, so nothing that is already there
 * is ever overwritten. Returns the sink and the folder's name.
 */
export async function folderSink(parent: FileSystemDirectoryHandle, folderName: string): Promise<{ sink: RestoreSink; name: string }> {
  let name = folderName
  for (let i = 2; ; i++) {
    try {
      await parent.getDirectoryHandle(name)
      name = `${folderName} (${i})`
    } catch {
      break // does not exist yet: use it
    }
  }
  const root = await parent.getDirectoryHandle(name, { create: true })
  const dirFor = async (parts: string[]) => {
    let dir = root
    for (const p of parts) dir = await dir.getDirectoryHandle(p, { create: true })
    return dir
  }
  const sink: RestoreSink = {
    async dir(path) {
      await dirFor(path.split('/'))
    },
    async file(path): Promise<RestoreWriter> {
      const parts = path.split('/')
      const dir = await dirFor(parts.slice(0, -1))
      const handle = await dir.getFileHandle(parts[parts.length - 1], { create: true })
      const writable = await (handle as unknown as { createWritable(): Promise<FileSystemWritableFileStream> }).createWritable()
      return {
        write: (b) => writable.write(b as unknown as BufferSource),
        close: () => writable.close(),
        abort: async () => {
          try { await writable.abort() } catch { /* already closed */ }
          try { await dir.removeEntry(parts[parts.length - 1]) } catch { /* nothing to remove */ }
        },
      }
    },
    async finish() { /* every file is closed as it is written */ },
  }
  return { sink, name }
}

/**
 * Restores into a ZIP. With the save picker (Chromium) it streams straight to
 * the file the person chose; elsewhere it is built in memory and downloaded.
 * Entries keep their original dates.
 */
export async function zipSink(fileName: string, largeArchive: boolean): Promise<RestoreSink> {
  // The save picker first: it needs the click's user activation, which a slow
  // import before it could outlast.
  const picker = (window as unknown as { showSaveFilePicker?: (o: object) => Promise<FileSystemFileHandle> }).showSaveFilePicker
  let writable: FileSystemWritableFileStream | null = null
  if (typeof picker === 'function') {
    const handle = await picker({ suggestedName: fileName, types: [{ description: 'ZIP', accept: { 'application/zip': ['.zip'] } }] })
    writable = await (handle as unknown as { createWritable(): Promise<FileSystemWritableFileStream> }).createWritable()
  }
  // Loaded only when a ZIP is made, so the scheduler that runs on every page stays small.
  const { configure, ZipWriter, BlobWriter } = await import('@zip.js/zip.js')
  // The app's CSP does not allow zip.js's blob: workers; compression is native anyway.
  configure({ useWebWorkers: false })
  const blobWriter = writable ? null : new BlobWriter('application/zip')
  const zip = new ZipWriter(writable ?? blobWriter!, { level: 0, zip64: largeArchive, bufferedWrite: true })
  return {
    async file(path, _size, mtime): Promise<RestoreWriter> {
      const stream = new TransformStream<Uint8Array, Uint8Array>()
      const writer = stream.writable.getWriter()
      const added = zip.add(path, stream.readable, { lastModDate: new Date(mtime || Date.now()) })
      added.catch(() => undefined)
      return {
        write: async (b) => { await writer.ready; await writer.write(b) },
        close: async () => { await writer.close(); await added },
        abort: async () => { try { await writer.abort() } catch { /* ignore */ } },
      }
    },
    async finish() {
      const out = await zip.close()
      if (blobWriter) downloadBlob(out as Blob, fileName)
    },
  }
}

/** One restored file, straight to a download. */
export function downloadSink(): RestoreSink {
  return {
    async file(path): Promise<RestoreWriter> {
      const parts: BlobPart[] = []
      const name = path.slice(path.lastIndexOf('/') + 1)
      return {
        write: async (b) => { parts.push(b.slice() as BlobPart) },
        close: async () => downloadBlob(new Blob(parts), name),
        abort: async () => { parts.length = 0 },
      }
    },
    async finish() { /* written per file */ },
  }
}

function downloadBlob(blob: Blob, name: string): void {
  const url = URL.createObjectURL(blob)
  const a = document.createElement('a')
  a.href = url
  a.download = name
  document.body.appendChild(a)
  a.click()
  a.remove()
  setTimeout(() => URL.revokeObjectURL(url), 30_000)
}
