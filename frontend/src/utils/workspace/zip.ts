// workspace/zip.ts — reads chosen entries of a ZIP package (DOCX, XLSX, PPTX).
//
// An Office file is a ZIP, and a few kilobytes of one can unpack to gigabytes
// and take the tab down. So only the entries asked for are unpacked, each one
// is streamed and stopped as soon as it passes its cap, and the whole read has
// a cap too. The one reader for every Office file, whoever it comes from.

export class ZipError extends Error {
  constructor(readonly code: 'not_zip' | 'corrupt' | 'too_large' | 'unsupported', message: string) {
    super(message)
    this.name = 'ZipError'
  }
}

export interface ZipLimits {
  /** Largest size one entry may inflate to. */
  maxEntryBytes: number
  /** Largest size all requested entries together may inflate to. */
  maxTotalBytes: number
  /** Most entries the central directory may list. */
  maxEntries: number
}

export const DEFAULT_ZIP_LIMITS: ZipLimits = { maxEntryBytes: 64 << 20, maxTotalBytes: 160 << 20, maxEntries: 20_000 }

function findEndOfCentralDirectory(view: DataView): number {
  const last = view.byteLength - 22
  const first = Math.max(0, last - 0xffff)
  for (let i = last; i >= first; i -= 1) {
    if (view.getUint32(i, true) === 0x06054b50) return i
  }
  return -1
}

async function inflateCapped(data: Uint8Array, cap: number): Promise<Uint8Array> {
  const stream = new Blob([data as unknown as BlobPart]).stream().pipeThrough(new DecompressionStream('deflate-raw'))
  const reader = stream.getReader()
  const parts: Uint8Array[] = []
  let total = 0
  try {
    for (;;) {
      const { done, value } = await reader.read()
      if (done) break
      total += value.length
      if (total > cap) {
        await reader.cancel().catch(() => {})
        throw new ZipError('too_large', 'A part of this file is too large to read.')
      }
      parts.push(value)
    }
  } catch (err) {
    if (err instanceof ZipError) throw err
    throw new ZipError('corrupt', 'This file is damaged: a part of it could not be decompressed.')
  }
  const out = new Uint8Array(total)
  let at = 0
  for (const p of parts) { out.set(p, at); at += p.length }
  return out
}

/** Inflates the entries `want` accepts. Throws a ZipError when the archive is not readable or too large. */
export async function readZipEntries(
  buffer: ArrayBuffer,
  want: (name: string) => boolean,
  limits: ZipLimits = DEFAULT_ZIP_LIMITS,
): Promise<Map<string, Uint8Array>> {
  const bytes = new Uint8Array(buffer)
  const view = new DataView(buffer)
  if (view.byteLength < 22) throw new ZipError('not_zip', 'This is not an Office file.')
  const eocd = findEndOfCentralDirectory(view)
  if (eocd < 0) throw new ZipError('not_zip', 'This is not an Office file.')
  const count = view.getUint16(eocd + 10, true)
  let cursor = view.getUint32(eocd + 16, true)
  if (cursor === 0xffffffff || count === 0xffff) throw new ZipError('unsupported', 'This file uses a ZIP64 layout, which cannot be read here.')
  if (count > limits.maxEntries) throw new ZipError('too_large', 'This file has too many parts to read.')

  const names = new TextDecoder()
  const out = new Map<string, Uint8Array>()
  let total = 0
  for (let i = 0; i < count; i += 1) {
    if (cursor + 46 > view.byteLength || view.getUint32(cursor, true) !== 0x02014b50) throw new ZipError('corrupt', 'This file is damaged.')
    const flags = view.getUint16(cursor + 8, true)
    const method = view.getUint16(cursor + 10, true)
    const compressed = view.getUint32(cursor + 20, true)
    const nameLen = view.getUint16(cursor + 28, true)
    const extraLen = view.getUint16(cursor + 30, true)
    const commentLen = view.getUint16(cursor + 32, true)
    const local = view.getUint32(cursor + 42, true)
    const name = names.decode(bytes.subarray(cursor + 46, cursor + 46 + nameLen))
    cursor += 46 + nameLen + extraLen + commentLen
    if (!want(name)) continue
    if (flags & 0x1) throw new ZipError('unsupported', 'This file is password-protected, so it cannot be read.')
    if (local + 30 > view.byteLength || view.getUint32(local, true) !== 0x04034b50) throw new ZipError('corrupt', 'This file is damaged.')
    const start = local + 30 + view.getUint16(local + 26, true) + view.getUint16(local + 28, true)
    if (start + compressed > view.byteLength) throw new ZipError('corrupt', 'This file is damaged.')
    const raw = bytes.subarray(start, start + compressed)
    const room = Math.min(limits.maxEntryBytes, limits.maxTotalBytes - total)
    let data: Uint8Array
    if (method === 0) {
      if (raw.length > room) throw new ZipError('too_large', 'A part of this file is too large to read.')
      data = raw
    } else if (method === 8) {
      data = await inflateCapped(raw, room)
    } else {
      throw new ZipError('unsupported', 'This file uses a compression method that cannot be read here.')
    }
    total += data.length
    out.set(name, data)
  }
  return out
}
