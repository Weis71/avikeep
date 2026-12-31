// services/backup/restore.ts — getting files back out of a snapshot.
//
// Every chunk is decrypted AND checked against its id before a byte of it is
// written (crypto.ts › decryptChunk), so a restore produces exactly what was
// backed up or reports the file as damaged; it never writes something subtly
// different. Where the bytes go is a RestoreSink: a folder on this device, a
// ZIP, or a single download (restoreSinks.ts, which needs a browser).

import { CHUNK_OVERHEAD, decryptChunk, type PlanKeys } from './crypto'
import type { Manifest, ManifestFile } from './types'

export interface RestoreWriter {
  write(bytes: Uint8Array): Promise<void>
  close(): Promise<void>
  abort(): Promise<void>
}

export interface RestoreSink {
  /** Opens one file for writing. Paths are "/"-separated, relative to the restore target. */
  file(path: string, size: number, mtime: number): Promise<RestoreWriter>
  /** Creates an (empty) folder. */
  dir?(path: string): Promise<void>
  finish(): Promise<void>
}

export interface RestoreReport {
  files: number
  bytes: number
  failures: { path: string; reason: string }[]
}

export interface RestoreProgress {
  filesDone: number
  filesTotal: number
  bytesDone: number
  bytesTotal: number
  currentPath: string
}

export interface RestoreOptions {
  keys: PlanKeys
  manifest: Manifest
  files: ManifestFile[]
  /** Empty folders to recreate as well. */
  dirs?: string[]
  /** Strip this folder prefix from every path (restoring a sub-folder as its own root). */
  stripPrefix?: string
  getPack: (packId: string) => Promise<Uint8Array>
  sink: RestoreSink
  signal?: AbortSignal
  onProgress?: (p: RestoreProgress) => void
}

/** A safe relative path, or null for anything that could escape the target. */
export function safeRelativePath(path: string): string | null {
  const parts = path.replace(/\\/g, '/').split('/')
  if (parts.some((p) => p === '' || p === '.' || p === '..')) return null
  if (/^[a-zA-Z]:$/.test(parts[0])) return null
  return parts.join('/')
}

const PACK_CACHE = 8

export async function restoreFiles(opts: RestoreOptions): Promise<RestoreReport> {
  const { keys, manifest, sink } = opts
  const cache = new Map<number, Promise<Uint8Array>>()
  const loadPack = (pi: number): Promise<Uint8Array> => {
    const hit = cache.get(pi)
    if (hit) {
      cache.delete(pi)
      cache.set(pi, hit) // most recently used goes last
      return hit
    }
    const id = manifest.packs[pi]
    const p = id === undefined ? Promise.reject(new Error('missing pack')) : opts.getPack(id)
    cache.set(pi, p)
    p.catch(() => cache.delete(pi))
    while (cache.size > PACK_CACHE) cache.delete(cache.keys().next().value as number)
    return p
  }

  const strip = opts.stripPrefix ? opts.stripPrefix.replace(/\/+$/, '') + '/' : ''
  const rel = (p: string) => (strip && p.startsWith(strip) ? p.slice(strip.length) : p)

  // Restore in storage order, so files that share a pack are written while it is cached.
  const files = opts.files.slice().sort((a, b) => {
    const ka = a.c[0] ? a.c[0][0] * 1e12 + a.c[0][1] : -1
    const kb = b.c[0] ? b.c[0][0] * 1e12 + b.c[0][1] : -1
    return ka - kb
  })
  const progress: RestoreProgress = {
    filesDone: 0, filesTotal: files.length, bytesDone: 0, bytesTotal: files.reduce((n, f) => n + f.s, 0), currentPath: '',
  }
  const report: RestoreReport = { files: 0, bytes: 0, failures: [] }

  if (sink.dir && opts.dirs) {
    for (const d of opts.dirs) {
      const path = safeRelativePath(rel(d))
      if (path) await sink.dir(path).catch(() => undefined)
    }
  }

  for (const f of files) {
    if (opts.signal?.aborted) throw new DOMException('Cancelled', 'AbortError')
    const path = safeRelativePath(rel(f.p))
    progress.currentPath = f.p
    opts.onProgress?.({ ...progress })
    if (!path) {
      report.failures.push({ path: f.p, reason: 'its name cannot be used here' })
      progress.filesDone++
      continue
    }
    let writer: RestoreWriter | null = null
    let written = 0
    try {
      writer = await sink.file(path, f.s, f.m)
      for (const [pi, off, len, id] of f.c) {
        if (opts.signal?.aborted) throw new DOMException('Cancelled', 'AbortError')
        const pack = await loadPack(pi)
        if (off < 0 || len < CHUNK_OVERHEAD || off + len > pack.length) throw new Error('its stored data is incomplete')
        const pt = await decryptChunk(keys, id, pack.subarray(off, off + len))
        await writer.write(pt)
        written += pt.length
        progress.bytesDone += pt.length
        opts.onProgress?.({ ...progress })
      }
      if (written !== f.s) throw new Error('its size does not match')
      await writer.close()
      report.files++
      report.bytes += written
    } catch (err) {
      if (writer) await writer.abort().catch(() => undefined)
      if ((err as Error)?.name === 'AbortError') throw err
      const reason = (err as Error)?.name === 'ChunkIntegrityError'
        ? 'its stored data is damaged'
        : (err as Error)?.message === 'missing pack' ? 'its stored data is missing' : (err as Error)?.message || 'it could not be restored'
      report.failures.push({ path: f.p, reason })
      progress.bytesDone += f.s - written
    }
    progress.filesDone++
  }
  progress.currentPath = ''
  opts.onProgress?.({ ...progress })
  await sink.finish()
  return report
}

/** A sink that keeps everything in memory (tests, and single small files). */
export function memorySink(): RestoreSink & { files: Map<string, Uint8Array>; dirs: Set<string> } {
  const files = new Map<string, Uint8Array>()
  const dirs = new Set<string>()
  return {
    files,
    dirs,
    async file(path) {
      const parts: Uint8Array[] = []
      return {
        async write(b) { parts.push(b.slice()) },
        async close() {
          const size = parts.reduce((n, p) => n + p.length, 0)
          const out = new Uint8Array(size)
          let o = 0
          for (const p of parts) { out.set(p, o); o += p.length }
          files.set(path, out)
        },
        async abort() { /* nothing written */ },
      }
    },
    async dir(path) { dirs.add(path) },
    async finish() { /* nothing to flush */ },
  }
}
