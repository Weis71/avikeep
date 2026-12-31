// workspace/bytes.ts — the byte-level primitives every crypto module here needs.
//
// Nothing clever lives in this file, which is exactly why it exists: base64 and
// UUID conversion were being written out again in each new module, and three
// hand-rolled copies of the same loop is three chances for one of them to drift.

/** Bytes → base64. Chunked because String.fromCharCode(...huge) blows the stack. */
export function toBase64(bytes: Uint8Array): string {
  let bin = ''
  const CH = 0x8000
  for (let i = 0; i < bytes.length; i += CH) {
    bin += String.fromCharCode(...bytes.subarray(i, i + CH))
  }
  return btoa(bin)
}

/** base64 → bytes. */
export function fromBase64(b64: string): Uint8Array {
  const bin = atob(b64)
  const out = new Uint8Array(bin.length)
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i)
  return out
}

export function toHex(bytes: Uint8Array): string {
  return Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('')
}

/** Throws on anything that is not pairs of hex digits. */
export function fromHex(hex: string): Uint8Array {
  if (hex.length % 2 !== 0 || /[^0-9a-f]/i.test(hex)) throw new Error('not a hex string')
  return Uint8Array.from({ length: hex.length / 2 }, (_, i) => parseInt(hex.slice(i * 2, i * 2 + 2), 16))
}

/**
 * A canonical UUID as its 16 raw bytes.
 *
 * Throws on anything that is not a UUID rather than coercing. These bytes end
 * up inside AEAD additional data and signature transcripts, where a silently
 * wrong value produces ciphertext that only fails later, on someone else's
 * machine, with no clue as to why.
 */
export function uuidBytes(id: string): Uint8Array {
  const hex = id.replace(/-/g, '').toLowerCase()
  if (hex.length !== 32 || /[^0-9a-f]/.test(hex)) {
    throw new Error(`workspace crypto: "${id}" is not a UUID`)
  }
  const out = new Uint8Array(16)
  for (let i = 0; i < 16; i++) out[i] = parseInt(hex.slice(i * 2, i * 2 + 2), 16)
  return out
}

/**
 * Concatenates byte runs in order.
 *
 * Used to build signature transcripts, so the caller is responsible for making
 * the result unambiguous — fixed-width fields, or length prefixes for anything
 * variable. See `u16Prefixed` below.
 */
export function concatBytes(...parts: Uint8Array[]): Uint8Array {
  const total = parts.reduce((n, p) => n + p.length, 0)
  const out = new Uint8Array(total)
  let o = 0
  for (const p of parts) { out.set(p, o); o += p.length }
  return out
}

/**
 * A variable-length field as `uint16 big-endian length ‖ bytes`.
 *
 * This is what keeps a signed transcript from being ambiguous: without length
 * prefixes, two different field splits can serialise to identical bytes, and a
 * signature over those bytes attests to both readings at once.
 */
export function u16Prefixed(bytes: Uint8Array): Uint8Array {
  if (bytes.length > 0xffff) throw new Error('workspace crypto: field too long to length-prefix')
  const out = new Uint8Array(2 + bytes.length)
  out[0] = (bytes.length >> 8) & 0xff
  out[1] = bytes.length & 0xff
  out.set(bytes, 2)
  return out
}

/** Constant-time-ish equality for byte arrays. Length is not secret here. */
export function bytesEqual(a: Uint8Array, b: Uint8Array): boolean {
  if (a.length !== b.length) return false
  let diff = 0
  for (let i = 0; i < a.length; i++) diff |= a[i] ^ b[i]
  return diff === 0
}
