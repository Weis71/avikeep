// recoveryKey.ts — the account's recovery key.
//
// It stands in for a lost password, or for a lost phone. It is made here, shown
// once, and never leaves the browser. Three values derived from it do or do not
// (HKDF-SHA256, one label each, so none tells anything about the others):
//
//   proof     "account-recovery/v1/proof". Sent to use the key. The server
//             stores only the proof's SHA-256, the verifier, so a copy of the
//             database is not enough to make one.
//   sealing   "account-recovery/v1/wrap". Never sent. It seals the account's
//   key       key: "r1." + the format of accountKey.ts. The server hands this
//             copy only to somebody who shows the proof.
//
// Written down it is 32 letters and digits in groups of four: 19 random bytes
// and one check byte, in Crockford base32, which has no I, L, O or U. The check
// byte tells a typing mistake from a wrong key without asking the server.
// People keep these on paper for years: this format can't change.
import { accountKeyCheck, deriveBytes, openWith, sealWith } from './accountKey'
import { bytesEqual, concatBytes, toHex } from './workspace/bytes'

const ALPHABET = '0123456789ABCDEFGHJKMNPQRSTVWXYZ'
const RANDOM_BYTES = 19
const LENGTH = 32
const PREFIX = 'r1.'

async function sha256(bytes: Uint8Array): Promise<Uint8Array> {
  return new Uint8Array(await crypto.subtle.digest('SHA-256', bytes as BufferSource))
}

/**
 * The check byte: a CRC-8 (x^8 + x^2 + x + 1). One wrong character, or two
 * neighbours swapped, never fit it. A piece of a hash would let 1 in 256 pass,
 * and that person would read that their key is not the account's.
 */
function checkByte(bytes: Uint8Array): number {
  let crc = 0
  for (const b of bytes) {
    crc ^= b
    for (let i = 0; i < 8; i++) crc = crc & 0x80 ? (crc << 1) ^ 0x107 : crc << 1
  }
  return crc
}

/** Writes 20 bytes as eight groups of four characters. */
function write(bytes: Uint8Array): string {
  let bits = 0
  let value = 0
  let out = ''
  for (const b of bytes) {
    value = (value << 8) | b
    bits += 8
    while (bits >= 5) {
      bits -= 5
      out += ALPHABET[(value >> bits) & 31]
    }
    value &= (1 << bits) - 1
  }
  return out.replace(/.{4}(?=.)/g, '$&-')
}

/** Makes a recovery key, written the way people see it. */
export function newRecoveryKey(): string {
  const random = crypto.getRandomValues(new Uint8Array(RANDOM_BYTES))
  return write(concatBytes(random, Uint8Array.of(checkByte(random))))
}

/**
 * Reads a recovery key the way people type or paste it: in any case, with
 * spaces, line breaks or any kind of dash, O for 0 and I or L for 1. Null when
 * it is not one: too short or long, or mistyped.
 */
export function readRecoveryKey(typed: string): Uint8Array | null {
  const text = typed.toUpperCase().replace(/[\s\u2010-\u2015-]/g, '').replace(/O/g, '0').replace(/[IL]/g, '1')
  if (text.length !== LENGTH) return null
  const bytes = new Uint8Array(RANDOM_BYTES + 1)
  let bits = 0
  let value = 0
  let at = 0
  for (const ch of text) {
    const digit = ALPHABET.indexOf(ch)
    if (digit < 0) return null
    value = (value << 5) | digit
    bits += 5
    if (bits >= 8) {
      bits -= 8
      bytes[at++] = value >> bits
      value &= (1 << bits) - 1
    }
  }
  return bytes[RANDOM_BYTES] === checkByte(bytes.subarray(0, RANDOM_BYTES)) ? bytes : null
}

const proofOf = (key: Uint8Array) => deriveBytes(key, 'account-recovery/v1/proof')
const sealingKeyOf = (key: Uint8Array) => deriveBytes(key, 'account-recovery/v1/wrap')

/** What shows the server that somebody has the recovery key. */
export async function recoveryProof(key: Uint8Array): Promise<string> {
  return toHex(await proofOf(key))
}

/** The account's key from the copy sealed under the recovery key; null when
 * this recovery key does not open it. */
export async function openWithRecoveryKey(wrapped: string, key: Uint8Array): Promise<Uint8Array | null> {
  if (!wrapped.startsWith(PREFIX)) throw new Error('the sealed key has an unknown format')
  return openWith(await sealingKeyOf(key), wrapped.slice(PREFIX.length))
}

/** What the server stores for a recovery key, all of it in one request. */
export interface RecoveryKeyRecord {
  recovery_verifier: string
  recovery_wrapped_key: string
  key_check: string
}

/**
 * Prepares a new recovery key, given as it is shown to the person. Before
 * anyone sends the result, the shown text is read and used the way "Forgot
 * password" will: a key that opens nothing must never be called saved.
 */
export async function sealUnderRecoveryKey(accountKey: Uint8Array, shown: string): Promise<RecoveryKeyRecord> {
  const key = readRecoveryKey(shown)
  if (!key) throw new Error('the recovery key cannot be read back')
  const wrapped = PREFIX + await sealWith(await sealingKeyOf(key), accountKey)
  const back = await openWithRecoveryKey(wrapped, key)
  if (!back || !bytesEqual(back, accountKey)) throw new Error('the recovery key does not open the account key')
  return {
    recovery_verifier: toHex(await sha256(await proofOf(key))),
    recovery_wrapped_key: wrapped,
    key_check: await accountKeyCheck(accountKey),
  }
}
