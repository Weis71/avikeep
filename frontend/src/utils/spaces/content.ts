// spaces/content.ts — the bytes of a file in a confidential space.
//
// Every version of a file has a random key of its own, which stands in the
// file's sealed description. The content is cut into segments of 1 MiB, each
// sealed with AES-256-GCM under its number, with a mark on the last one: none
// can be left out, moved or added at the end. The description also carries a
// digest of all of them, so an older version cannot be served in place of a
// newer one either.
//
// The size would tell a lot (two payrolls differ by one person), so zeros are
// added until it is a round number. At most an eighth is added, on average a
// few per cent ("Padmé", Nikitin and others, 2019).
import { concatBytes, fromBase64, toBase64, toHex } from '../workspace/bytes'

const TAG = 16
/** Of a sealed segment. */
export const SEGMENT = 1 << 20
const PLAIN = SEGMENT - TAG
/** What one request carries: 8 MiB, like everywhere in the app. */
const PIECE_SEGMENTS = 8

const AAD = new TextEncoder().encode('avikeep/space-content/v1')

/** What a description says about one version of a file. */
export interface Content {
  id: string
  /** 32 bytes in base64. */
  key: string
  digest: string
  /** Of the file itself. */
  size: number
  by: string
  at: string
}

export function paddedSize(size: number): number {
  if (size < 2) return size
  const e = Math.floor(Math.log2(size))
  const step = 2 ** (e - (Math.floor(Math.log2(e)) + 1))
  return step < 1 ? size : Math.ceil(size / step) * step
}

const segmentsOf = (size: number) => Math.max(1, Math.ceil(paddedSize(size) / PLAIN))
/** What the server stores for a file of this size. */
export const sealedSize = (size: number) => paddedSize(size) + segmentsOf(size) * TAG

const algorithm = (n: number, last: boolean): AesGcmParams => {
  const iv = new Uint8Array(12) // 7 zeros, whether it is the last one, its number
  iv[7] = last ? 1 : 0
  new DataView(iv.buffer).setUint32(8, n)
  return { name: 'AES-GCM', iv, additionalData: AAD }
}

const importKey = (key: string, use: KeyUsage) => {
  const raw = fromBase64(key)
  if (raw.length !== 32) throw new Error('confidential content: not a key')
  return crypto.subtle.importKey('raw', raw as BufferSource, 'AES-GCM', false, [use])
}

const sha256 = async (bytes: Uint8Array) => new Uint8Array(await crypto.subtle.digest('SHA-256', bytes as BufferSource))
const digestOf = async (segments: Uint8Array[]) => toHex(await sha256(concatBytes(...segments)))

/**
 * Seals a file, piece by piece and in order, under a key of its own.
 *
 * A piece is made once: numbers and key stay the same, so sealing something
 * else in its place (a file that changed meanwhile) would give both away.
 * Whoever has to send a piece again keeps it.
 */
export class Sealing {
  readonly key = toBase64(crypto.getRandomValues(new Uint8Array(32)))
  /** Of what is stored. */
  readonly size: number
  readonly pieces: number
  private readonly segments: number
  private readonly padded: number
  private readonly digests: Uint8Array[] = []
  private made = 0
  private cryptoKey: Promise<CryptoKey> | null = null

  constructor(private readonly file: Blob) {
    this.padded = paddedSize(file.size)
    this.segments = segmentsOf(file.size)
    this.size = sealedSize(file.size)
    this.pieces = Math.ceil(this.segments / PIECE_SEGMENTS)
  }

  async next(): Promise<Blob> {
    const key = await (this.cryptoKey ??= importKey(this.key, 'encrypt'))
    const from = this.made++ * PIECE_SEGMENTS
    if (from >= this.segments) throw new Error('confidential content: there is no more of it')
    const to = Math.min(from + PIECE_SEGMENTS, this.segments)
    const plain = new Uint8Array(Math.min(to * PLAIN, this.padded) - from * PLAIN)
    plain.set(new Uint8Array(await this.file.slice(from * PLAIN, from * PLAIN + plain.length).arrayBuffer()))
    const sealed = await Promise.all(Array.from({ length: to - from }, async (_, i) => {
      const n = from + i
      const part = plain.subarray(i * PLAIN, (i + 1) * PLAIN)
      return new Uint8Array(await crypto.subtle.encrypt(algorithm(n, n === this.segments - 1), key, part as BufferSource))
    }))
    plain.fill(0)
    this.digests.push(...await Promise.all(sealed.map(sha256)))
    return new Blob(sealed as BlobPart[])
  }

  /** Once every piece is made. */
  digest(): Promise<string> {
    if (this.digests.length !== this.segments) throw new Error('confidential content: not sealed yet')
    return digestOf(this.digests)
  }
}

/** What arrived is not what was put there. */
export class ContentDamagedError extends Error {
  constructor() {
    super('confidential content: it is not what was stored')
    this.name = 'ContentDamagedError'
  }
}

/** Opens a file as it arrives. Nothing of it is handed out before all of it was
 *  found to be right. */
export async function openContent(from: ReadableStream<Uint8Array>, c: Pick<Content, 'key' | 'digest' | 'size'>, mime = '', onRead?: (bytes: number) => void): Promise<Blob> {
  const key = await importKey(c.key, 'decrypt')
  const segments = segmentsOf(c.size)
  const digests: Uint8Array[] = []
  // Large files leave the memory of this page: a browser keeps blobs on disk.
  const done: Blob[] = []
  let parts: Uint8Array[] = []
  let left = c.size
  const keep = (part: Uint8Array) => {
    parts.push(part)
    if (parts.length === 32) { done.push(new Blob(parts as BlobPart[])); parts = [] }
  }

  const reader = from.getReader()
  let segment = new Uint8Array(SEGMENT)
  let filled = 0
  const finish = async () => {
    const n = digests.length
    if (n >= segments) throw new ContentDamagedError()
    const bytes = segment.slice(0, filled)
    filled = 0
    digests.push(await sha256(bytes))
    const plain = new Uint8Array(await crypto.subtle.decrypt(algorithm(n, n === segments - 1), key, bytes as BufferSource).catch(() => { throw new ContentDamagedError() }))
    keep(plain.subarray(0, Math.max(0, Math.min(plain.length, left)))) // without the zeros
    left -= plain.length
  }
  try {
    for (let read = 0; ;) {
      const { value, done: end } = await reader.read()
      if (end) break
      read += value.length
      for (let at = 0; at < value.length;) {
        const n = Math.min(value.length - at, SEGMENT - filled)
        segment.set(value.subarray(at, at + n), filled)
        filled += n
        at += n
        if (filled === SEGMENT) await finish()
      }
      onRead?.(Math.min(read, c.size))
    }
    if (filled > 0) await finish()
  } catch (err) {
    void reader.cancel().catch(() => {})
    throw err
  }
  segment = new Uint8Array(0)
  if (digests.length !== segments || left > 0 || await digestOf(digests) !== c.digest) throw new ContentDamagedError()
  return new Blob([...done, ...parts] as BlobPart[], { type: mime })
}
