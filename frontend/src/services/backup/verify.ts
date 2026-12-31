// services/backup/verify.ts — proving a backup can actually be restored.
//
// "We have backups" means nothing until a restore has worked. Verification
// downloads the stored packs, decrypts every chunk of the files it checks and
// confirms each one is exactly the content that was backed up (the GCM tag and
// the chunk id's HMAC, see crypto.ts › decryptChunk) and that the sizes add up.
// It is a real restore, minus writing the files out.
//
// After each run a sample is checked: files whose data this run uploaded (the
// newest packs) and some older ones (so packs from earlier runs are exercised
// too). "Verify everything" checks every file of a snapshot.

import { CHUNK_OVERHEAD, ChunkIntegrityError, decryptChunk, type PlanKeys } from './crypto'
import type { Manifest, ManifestFile } from './types'

export interface VerifyOutcome {
  files: number
  bytes: number
  chunks: number
  failures: { path: string; reason: string }[]
}

export interface VerifyOptions {
  keys: PlanKeys
  manifest: Manifest
  files: ManifestFile[]
  getPack: (packId: string) => Promise<Uint8Array>
  signal?: AbortSignal
  onProgress?: (done: number, total: number) => void
}

const SAMPLE_FILES = 8
const SAMPLE_BYTES = 64 * 1024 * 1024

/**
 * Up to eight files, about 64 MB at most: first files that use packs uploaded
 * by this run, then files from older packs. `fresh` holds the pack ids this run
 * uploaded.
 */
export function pickSample(manifest: Manifest, fresh: Set<string>, random: () => number = Math.random): ManifestFile[] {
  const withData = manifest.files.filter((f) => f.c.length > 0 && !f.k)
  const isFresh = (f: ManifestFile) => f.c.some(([pi]) => fresh.has(manifest.packs[pi]))
  const shuffle = (list: ManifestFile[]) => {
    const out = list.slice()
    for (let i = out.length - 1; i > 0; i--) {
      const j = Math.floor(random() * (i + 1))
      ;[out[i], out[j]] = [out[j], out[i]]
    }
    return out
  }
  const freshFiles = shuffle(withData.filter(isFresh))
  const olderFiles = shuffle(withData.filter((f) => !isFresh(f)))
  const order: ManifestFile[] = []
  // Interleave so a sample always includes old data when there is any.
  const want = Math.min(SAMPLE_FILES, withData.length)
  let a = 0
  let b = 0
  while (order.length < want && (a < freshFiles.length || b < olderFiles.length)) {
    if (a < freshFiles.length && (order.length % 2 === 0 || b >= olderFiles.length)) order.push(freshFiles[a++])
    else if (b < olderFiles.length) order.push(olderFiles[b++])
  }
  const out: ManifestFile[] = []
  let bytes = 0
  for (const f of order) {
    if (out.length > 0 && bytes + f.s > SAMPLE_BYTES) continue
    out.push(f)
    bytes += f.s
  }
  return out
}

interface Need {
  file: number
  off: number
  len: number
  id: string
}

export async function verifyFiles(opts: VerifyOptions): Promise<VerifyOutcome> {
  const { manifest, files, keys } = opts
  const byPack = new Map<number, Need[]>()
  files.forEach((f, file) => {
    for (const [pi, off, len, id] of f.c) {
      let list = byPack.get(pi)
      if (!list) byPack.set(pi, (list = []))
      list.push({ file, off, len, id })
    }
  })
  const okBytes = new Array<number>(files.length).fill(0)
  const failed = new Array<string | null>(files.length).fill(null)
  let chunks = 0
  const packs = [...byPack.keys()].sort((x, y) => x - y)
  let done = 0
  for (const pi of packs) {
    if (opts.signal?.aborted) throw new DOMException('Cancelled', 'AbortError')
    const needs = byPack.get(pi)!
    let pack: Uint8Array | null = null
    const packId = manifest.packs[pi]
    if (packId === undefined) {
      for (const n of needs) failed[n.file] ??= 'its data is not listed in the backup'
    } else {
      try {
        pack = await opts.getPack(packId)
      } catch (err) {
        if ((err as Error)?.name === 'AbortError') throw err
        for (const n of needs) failed[n.file] ??= 'its stored data could not be downloaded'
      }
    }
    if (pack) {
      for (const n of needs) {
        if (failed[n.file]) continue
        if (n.off < 0 || n.len < CHUNK_OVERHEAD || n.off + n.len > pack.length) {
          failed[n.file] = 'its stored data is incomplete'
          continue
        }
        try {
          const pt = await decryptChunk(keys, n.id, pack.subarray(n.off, n.off + n.len))
          okBytes[n.file] += pt.length
          chunks++
        } catch (err) {
          failed[n.file] = err instanceof ChunkIntegrityError ? 'its stored data is damaged' : 'it could not be decrypted'
        }
      }
    }
    done++
    opts.onProgress?.(done, packs.length)
  }

  const failures: VerifyOutcome['failures'] = []
  let okFiles = 0
  let bytes = 0
  files.forEach((f, i) => {
    const reason = failed[i] ?? (okBytes[i] !== f.s ? 'its size does not match' : null)
    if (reason) failures.push({ path: f.p, reason })
    else {
      okFiles++
      bytes += f.s
    }
  })
  return { files: okFiles, bytes, chunks, failures }
}
