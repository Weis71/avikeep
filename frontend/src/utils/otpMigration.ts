// otpMigration.ts — reads Google Authenticator's "Transfer accounts" export,
// the otpauth-migration://offline?data=… QR codes that carry several accounts
// at once. The data is a base64 protocol-buffers message (MigrationPayload);
// this is a small hand-written reader for exactly that message, so no
// protobuf library is needed. It runs in the browser; nothing is sent.
//
//   MigrationPayload { repeated OtpParameters otp_parameters = 1;
//                      int32 version = 2; int32 batch_size = 3;
//                      int32 batch_index = 4; int32 batch_id = 5; }
//   OtpParameters    { bytes secret = 1; string name = 2; string issuer = 3;
//                      Algorithm algorithm = 4;  // 1 SHA1, 2 SHA256, 3 SHA512, 4 MD5
//                      DigitCount digits = 5;    // 1 six, 2 eight
//                      OtpType type = 6;         // 1 HOTP, 2 TOTP
//                      int64 counter = 7; }

export type OtpAlgorithm = 'SHA-1' | 'SHA-256' | 'SHA-512'

export interface MigratedAccount {
  /** Base32, upper case, no padding. */
  secret: string
  /** The account name, usually an email address. */
  account: string
  issuer: string
  algorithm: OtpAlgorithm
  digits: 6 | 8
}

export type MigrationSkipReason = 'hotp' | 'algorithm' | 'secret'

export interface MigrationBatch {
  accounts: MigratedAccount[]
  skipped: { account: string; issuer: string; reason: MigrationSkipReason }[]
  /** 1-based part number and the number of parts (QR codes) in the export. */
  part: number
  parts: number
}

const MAX_DATA_BYTES = 64 * 1024
const MAX_ACCOUNTS = 500

export function isMigrationUri(s: string): boolean {
  return /^otpauth-migration:\/\//i.test(s.trim())
}

const BASE32 = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567'

export function base32Encode(bytes: Uint8Array): string {
  let bits = 0
  let value = 0
  let out = ''
  for (const b of bytes) {
    value = (value << 8) | b
    bits += 8
    while (bits >= 5) {
      out += BASE32[(value >>> (bits - 5)) & 31]
      bits -= 5
    }
  }
  if (bits > 0) out += BASE32[(value << (5 - bits)) & 31]
  return out
}

class Reader {
  pos: number
  constructor(private readonly buf: Uint8Array, start = 0, private readonly end = buf.length) {
    this.pos = start
  }

  done(): boolean {
    return this.pos >= this.end
  }

  // Varints are read whole (up to 10 bytes); only small values (field keys,
  // enums, lengths) are used, so a Number is precise enough.
  varint(): number {
    let value = 0
    let scale = 1
    for (let i = 0; i < 10; i++) {
      if (this.pos >= this.end) throw new Error('truncated')
      const b = this.buf[this.pos++]
      value += (b & 0x7f) * scale
      if ((b & 0x80) === 0) return value
      scale *= 128
    }
    throw new Error('varint too long')
  }

  /** A length-delimited field, as a reader over its bytes. */
  sub(): Reader {
    const len = this.varint()
    if (len > this.end - this.pos) throw new Error('length out of range')
    const r = new Reader(this.buf, this.pos, this.pos + len)
    this.pos += len
    return r
  }

  bytes(): Uint8Array {
    const r = this.sub()
    return this.buf.slice(r.pos, r.end)
  }

  skip(wireType: number): void {
    switch (wireType) {
      case 0: this.varint(); return
      case 1: this.advance(8); return
      case 2: this.sub(); return
      case 5: this.advance(4); return
      default: throw new Error('unsupported wire type')
    }
  }

  private advance(n: number): void {
    if (this.end - this.pos < n) throw new Error('truncated')
    this.pos += n
  }
}

const utf8 = new TextDecoder()

function readParams(r: Reader) {
  const p = { secret: new Uint8Array(0) as Uint8Array, name: '', issuer: '', algorithm: 0, digits: 0, type: 0 }
  while (!r.done()) {
    const key = r.varint()
    const field = Math.floor(key / 8)
    const wire = key % 8
    if (field === 1 && wire === 2) p.secret = r.bytes()
    else if (field === 2 && wire === 2) p.name = utf8.decode(r.bytes())
    else if (field === 3 && wire === 2) p.issuer = utf8.decode(r.bytes())
    else if (field === 4 && wire === 0) p.algorithm = r.varint()
    else if (field === 5 && wire === 0) p.digits = r.varint()
    else if (field === 6 && wire === 0) p.type = r.varint()
    else r.skip(wire)
  }
  return p
}

function base64ToBytes(raw: string): Uint8Array {
  // URL decoding may have turned '+' into spaces; accept the URL-safe
  // alphabet and missing padding too.
  let s = raw.replace(/ /g, '+').replace(/\s/g, '').replace(/-/g, '+').replace(/_/g, '/')
  if (!/^[A-Za-z0-9+/]*={0,2}$/.test(s)) throw new Error('malformed data')
  s = s.replace(/=+$/, '')
  if (s.length % 4 === 1) throw new Error('malformed data')
  s += '='.repeat((4 - (s.length % 4)) % 4)
  const bin = atob(s)
  const out = new Uint8Array(bin.length)
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i)
  return out
}

/**
 * Parses one otpauth-migration:// link (one QR code of an export). Throws
 * when the link or its data is malformed. Accounts this Vault cannot use
 * (counter-based HOTP, MD5, an unusable secret) are listed in `skipped`.
 */
export function parseMigrationUri(uri: string): MigrationBatch {
  const s = uri.trim()
  if (!isMigrationUri(s)) throw new Error('not a migration link')
  const q = s.indexOf('?')
  if (q < 0) throw new Error('no data')
  let data = ''
  for (const part of s.slice(q + 1).split('&')) {
    const eq = part.indexOf('=')
    if (eq > 0 && part.slice(0, eq) === 'data') data = part.slice(eq + 1)
  }
  if (!data) throw new Error('no data')
  let decoded: string
  try {
    decoded = decodeURIComponent(data)
  } catch {
    throw new Error('malformed data')
  }
  const bytes = base64ToBytes(decoded)
  if (bytes.length === 0 || bytes.length > MAX_DATA_BYTES) throw new Error('malformed data')

  const batch: MigrationBatch = { accounts: [], skipped: [], part: 1, parts: 1 }
  let batchSize = 1
  let batchIndex = 0
  let seen = 0
  const r = new Reader(bytes)
  while (!r.done()) {
    const key = r.varint()
    const field = Math.floor(key / 8)
    const wire = key % 8
    if (field === 1 && wire === 2) {
      if (++seen > MAX_ACCOUNTS) throw new Error('too many accounts')
      const p = readParams(r.sub())
      let issuer = p.issuer.trim()
      let account = p.name.trim()
      // Names are often "Issuer:account"; keep the account part.
      const colon = account.indexOf(':')
      if (colon > 0) {
        const prefix = account.slice(0, colon).trim()
        if (!issuer) issuer = prefix
        if (prefix.toLowerCase() === issuer.toLowerCase()) account = account.slice(colon + 1).trim()
      }
      if (p.type === 1) { batch.skipped.push({ account, issuer, reason: 'hotp' }); continue }
      const algorithm: OtpAlgorithm | null =
        p.algorithm === 0 || p.algorithm === 1 ? 'SHA-1'
          : p.algorithm === 2 ? 'SHA-256'
            : p.algorithm === 3 ? 'SHA-512' : null
      if (!algorithm) { batch.skipped.push({ account, issuer, reason: 'algorithm' }); continue }
      if (p.secret.length < 10 || p.secret.length > 128) { batch.skipped.push({ account, issuer, reason: 'secret' }); continue }
      batch.accounts.push({ secret: base32Encode(p.secret), account, issuer, algorithm, digits: p.digits === 2 ? 8 : 6 })
    } else if (field === 3 && wire === 0) {
      batchSize = r.varint()
    } else if (field === 4 && wire === 0) {
      batchIndex = r.varint()
    } else {
      r.skip(wire)
    }
  }
  if (batchSize >= 1 && batchSize <= 1000 && batchIndex >= 0 && batchIndex < batchSize) {
    batch.parts = batchSize
    batch.part = batchIndex + 1
  }
  return batch
}
