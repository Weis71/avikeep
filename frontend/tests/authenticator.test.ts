import test from 'node:test'
import assert from 'node:assert/strict'
import { generateTOTP } from '../src/utils/totp'
import { base32Encode, isMigrationUri, parseMigrationUri } from '../src/utils/otpMigration'
import { isOwnServerEntry, parseAuthenticatorInput } from '../src/utils/authenticator'

const enc = new TextEncoder()

// ── Written out here on their own, so the tests do not check the code against
// itself: a base32 encoder and a protocol-buffers writer for Google
// Authenticator's export format (MigrationPayload). ─────────────────────────

function b32(bytes: Uint8Array): string {
  const A = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567'
  let bits = ''
  for (const b of bytes) bits += b.toString(2).padStart(8, '0')
  let out = ''
  for (let i = 0; i < bits.length; i += 5) out += A[parseInt(bits.slice(i, i + 5).padEnd(5, '0'), 2)]
  return out
}

function varint(n: number): number[] {
  const out: number[] = []
  while (n > 127) { out.push((n % 128) | 0x80); n = Math.floor(n / 128) }
  out.push(n)
  return out
}
const key = (field: number, wire: number) => varint(field * 8 + wire)
const lenField = (field: number, bytes: ArrayLike<number>) => [...key(field, 2), ...varint(bytes.length), ...Array.from(bytes)]
const numField = (field: number, v: number) => [...key(field, 0), ...varint(v)]

interface Params { secret: ArrayLike<number>; name: string; issuer: string; algorithm: number; digits: number; type: number }
function otpParams(p: Params): number[] {
  return [
    ...lenField(1, p.secret), ...lenField(2, enc.encode(p.name)), ...lenField(3, enc.encode(p.issuer)),
    ...numField(4, p.algorithm), ...numField(5, p.digits), ...numField(6, p.type),
  ]
}
function payload(params: Params[], batch = { size: 1, index: 0 }): Uint8Array {
  return Uint8Array.from([
    ...params.flatMap((p) => lenField(1, otpParams(p))),
    ...numField(2, 1), // version
    ...numField(3, batch.size), ...numField(4, batch.index), ...numField(5, 12345), // batch id
  ])
}
const b64 = (bytes: Uint8Array) => Buffer.from(bytes).toString('base64')
const link = (bytes: Uint8Array) => `otpauth-migration://offline?data=${encodeURIComponent(b64(bytes))}`

// "Hello!" + DE AD BE EF: the classic example key, JBSWY3DPEHPK3PXP.
const HELLO = [...enc.encode('Hello!'), 0xde, 0xad, 0xbe, 0xef]

// ── RFC 6238, appendix B ─────────────────────────────────────────────────────

test('generateTOTP matches the RFC 6238 test vectors (SHA-1, SHA-256, SHA-512)', async () => {
  const seed1 = enc.encode('12345678901234567890')
  const seed256 = enc.encode('12345678901234567890123456789012')
  const seed512 = enc.encode('1234567890123456789012345678901234567890123456789012345678901234')
  assert.equal(b32(seed1), 'GEZDGNBVGY3TQOJQGEZDGNBVGY3TQOJQ')
  const table: [number, string, string, string][] = [
    [59, '94287082', '46119246', '90693936'],
    [1111111109, '07081804', '68084774', '25091201'],
    [1111111111, '14050471', '67062674', '99943326'],
    [1234567890, '89005924', '91819424', '93441116'],
    [2000000000, '69279037', '90698825', '38618901'],
    [20000000000, '65353130', '77737706', '47863826'],
  ]
  for (const [t, sha1, sha256, sha512] of table) {
    assert.equal(await generateTOTP({ secret: b32(seed1), algorithm: 'SHA-1', digits: 8 }, t * 1000), sha1, `SHA-1 at ${t}`)
    assert.equal(await generateTOTP({ secret: b32(seed256), algorithm: 'SHA-256', digits: 8 }, t * 1000), sha256, `SHA-256 at ${t}`)
    assert.equal(await generateTOTP({ secret: b32(seed512), algorithm: 'SHA-512', digits: 8 }, t * 1000), sha512, `SHA-512 at ${t}`)
  }
  // 6 digits are the last 6 of the same number.
  assert.equal(await generateTOTP({ secret: b32(seed1) }, 59_000), '287082')
})

// ── Google Authenticator exports ─────────────────────────────────────────────

test('base32Encode matches an independent encoder', () => {
  assert.equal(base32Encode(Uint8Array.from(HELLO)), 'JBSWY3DPEHPK3PXP')
  for (let n = 1; n <= 40; n++) {
    const bytes = Uint8Array.from({ length: n }, (_, i) => (i * 37 + n * 11) & 0xff)
    assert.equal(base32Encode(bytes), b32(bytes), `length ${n}`)
  }
})

test('an export with one account is read field by field', () => {
  const uri = link(payload([{ secret: HELLO, name: 'Example:alice@google.com', issuer: 'Example', algorithm: 1, digits: 1, type: 2 }]))
  assert.ok(isMigrationUri(uri))
  const b = parseMigrationUri(uri)
  assert.deepEqual(b.accounts, [{ secret: 'JBSWY3DPEHPK3PXP', account: 'alice@google.com', issuer: 'Example', algorithm: 'SHA-1', digits: 6 }])
  assert.deepEqual(b.skipped, [])
  assert.equal(b.part, 1)
  assert.equal(b.parts, 1)
})

test('an export keeps SHA-256 / 8 digits, takes the issuer from the name, and skips what it cannot use', () => {
  const secret = Array.from({ length: 20 }, (_, i) => i + 1)
  const b = parseMigrationUri(link(payload([
    { secret, name: 'GitHub:bob', issuer: '', algorithm: 2, digits: 2, type: 2 },
    { secret, name: 'counter', issuer: 'Bank', algorithm: 1, digits: 1, type: 1 }, // HOTP
    { secret, name: 'old', issuer: 'Legacy', algorithm: 4, digits: 1, type: 2 }, // MD5
    { secret: [1, 2, 3, 4, 5], name: 'short', issuer: 'Tiny', algorithm: 1, digits: 1, type: 2 },
    { secret, name: 'carol', issuer: 'Mail', algorithm: 3, digits: 1, type: 2 },
  ], { size: 3, index: 1 })))
  assert.deepEqual(b.accounts, [
    { secret: b32(Uint8Array.from(secret)), account: 'bob', issuer: 'GitHub', algorithm: 'SHA-256', digits: 8 },
    { secret: b32(Uint8Array.from(secret)), account: 'carol', issuer: 'Mail', algorithm: 'SHA-512', digits: 6 },
  ])
  assert.deepEqual(b.skipped.map((s) => [s.issuer, s.reason]), [['Bank', 'hotp'], ['Legacy', 'algorithm'], ['Tiny', 'secret']])
  assert.equal(b.part, 2)
  assert.equal(b.parts, 3)
})

test('an export survives "+" arriving as a space, the URL-safe alphabet and missing padding', () => {
  // Find a layout whose base64 has a "+" in it, so the check is not empty.
  let bytes: Uint8Array | null = null
  for (let k = 0; k < 3 && !bytes; k++) {
    const secret = [...Array(k).fill(0x41), 0xfb, 0xef, 0xbe, 0xfb, 0xef, 0xbe, 0xfb, 0xef, 0xbe, 0x10]
    const p = payload([{ secret, name: 'x', issuer: 'Plus', algorithm: 1, digits: 1, type: 2 }])
    if (b64(p).includes('+')) bytes = p
  }
  assert.ok(bytes, 'a payload with "+" in its base64')
  const want = parseMigrationUri(link(bytes))
  const raw = b64(bytes)
  assert.deepEqual(parseMigrationUri(`otpauth-migration://offline?data=${raw.replace(/\+/g, ' ')}`), want)
  assert.deepEqual(parseMigrationUri(`otpauth-migration://offline?data=${raw.replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '')}`), want)
})

test('malformed exports are refused', () => {
  const good = payload([{ secret: HELLO, name: 'a', issuer: 'B', algorithm: 1, digits: 1, type: 2 }])
  assert.throws(() => parseMigrationUri('otpauth://totp/x?secret=JBSWY3DPEHPK3PXP'))
  assert.throws(() => parseMigrationUri('otpauth-migration://offline'))
  assert.throws(() => parseMigrationUri('otpauth-migration://offline?data='))
  assert.throws(() => parseMigrationUri('otpauth-migration://offline?data=%ZZ'))
  assert.throws(() => parseMigrationUri(link(good.slice(0, good.length - 25))), 'truncated')
  // A length that runs past the end of the data.
  assert.throws(() => parseMigrationUri(link(Uint8Array.from([0x0a, 0x7f, 0x01, 0x02]))))
  // Wire type 3/4 (groups) is not something the format uses.
  assert.throws(() => parseMigrationUri(link(Uint8Array.from([0x0b]))))
})

// ── What the Add dialog accepts ──────────────────────────────────────────────

test('parseAuthenticatorInput reads links, exports and bare keys', () => {
  assert.deepEqual(
    parseAuthenticatorInput(' otpauth://totp/GitHub:alice?secret=jbswy3dpehpk3pxp&issuer=GitHub&digits=8&period=60&algorithm=SHA256 '),
    { kind: 'entries', entries: [{ issuer: 'GitHub', account: 'alice', secret: 'JBSWY3DPEHPK3PXP', algorithm: 'SHA-256', digits: 8, period: 60 }], skipped: [], part: 1, parts: 1 },
  )
  const exp = parseAuthenticatorInput(link(payload([
    { secret: HELLO, name: 'Example:alice@google.com', issuer: 'Example', algorithm: 1, digits: 1, type: 2 },
    { secret: HELLO, name: 'n', issuer: 'Bank', algorithm: 1, digits: 1, type: 1 },
  ])))
  assert.equal(exp.kind, 'entries')
  if (exp.kind === 'entries') {
    assert.deepEqual(exp.entries, [{ issuer: 'Example', account: 'alice@google.com', secret: 'JBSWY3DPEHPK3PXP', algorithm: 'SHA-1', digits: 6, period: 30 }])
    assert.deepEqual(exp.skipped, [{ name: 'Bank', reason: 'hotp' }])
  }
  assert.deepEqual(parseAuthenticatorInput('jbsw y3dp-ehpk 3pxp'), { kind: 'key', secret: 'JBSWY3DPEHPK3PXP' })
  for (const bad of ['', '   ', 'hello', 'JBSWY3DP', 'otpauth://hotp/x?secret=JBSWY3DPEHPK3PXP&counter=1', 'otpauth-migration://offline?data=%ZZ']) {
    assert.deepEqual(parseAuthenticatorInput(bad), { kind: 'invalid' }, JSON.stringify(bad))
  }
})

test('isOwnServerEntry looks at the issuer only', () => {
  assert.equal(isOwnServerEntry({ issuer: 'AVIkeep' }), true)
  assert.equal(isOwnServerEntry({ issuer: 'avikeep cloud' }), true)
  assert.equal(isOwnServerEntry({ issuer: 'GitHub' }), false)
  assert.equal(isOwnServerEntry({ issuer: 'AVIkeeper' }), false)
  assert.equal(isOwnServerEntry({ issuer: '' }), false)
  assert.equal(isOwnServerEntry({}), false)
})
