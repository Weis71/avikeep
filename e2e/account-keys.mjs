// What a browser does with passwords and with an account's keys, written a
// second time with Node's own crypto. The scripts make accounts with it and
// open what the app stored: a mistake in the app's code (frontend/src/utils/
// password.ts, accountKey.ts and recoveryKey.ts) cannot hide behind the same
// mistake here.
//
//   password      PBKDF2-SHA256(password, salt, 600,000), and from that
//   sign-in key   HKDF(…, "avikeep/auth/v1"), which the server gets
//   sealing key   HKDF(…, "avikeep/key-seal/v1"), which it does not
//   account key   32 random bytes, one per account
//   "k2." copy    AES-256-GCM under the sealing key
//   "r1." copy    AES-256-GCM under HKDF(recovery key, "account-recovery/v1/wrap")
//   proof         HKDF(recovery key, "account-recovery/v1/proof"); the server
//                 stores its SHA-256
//   check value   HKDF(account key, "account-key-check/v1")
//   recovery key  19 random bytes and one check byte, as 32 letters and digits
import { createCipheriv, createDecipheriv, createHash, hkdfSync, pbkdf2Sync, randomBytes } from 'node:crypto'

const sha256 = (b) => createHash('sha256').update(b).digest()
const hkdf = (secret, label) => Buffer.from(hkdfSync('sha256', secret, Buffer.alloc(0), label, 32))

function seal(key, plain) {
  const iv = randomBytes(12)
  const c = createCipheriv('aes-256-gcm', key, iv)
  return Buffer.concat([iv, c.update(plain), c.final(), c.getAuthTag()]).toString('base64')
}
/** What was sealed, or null when this key does not open it. */
function open(key, sealed) {
  const blob = Buffer.from(sealed, 'base64')
  const d = createDecipheriv('aes-256-gcm', key, blob.subarray(0, 12))
  d.setAuthTag(blob.subarray(-16))
  try { return Buffer.concat([d.update(blob.subarray(12, -16)), d.final()]) } catch { return null }
}

// ── Passwords ────────────────────────────────────────────────────────────────

/** Both keys of a password. A first password is read without its dashes. */
export function passwordKeys(password, { salt, iterations }) {
  const text = /^[0-9A-HJKMNP-TV-Z]{5}(-[0-9A-HJKMNP-TV-Z]{5}){3}$/.test(password) ? password.replaceAll('-', '') : password
  const secret = pbkdf2Sync(text, Buffer.from(salt, 'hex'), iterations, 32, 'sha256')
  return { signInKey: hkdf(secret, 'avikeep/auth/v1').toString('hex'), sealKey: hkdf(secret, 'avikeep/key-seal/v1') }
}
/** What a request that sets a password carries, and the key that seals under it. */
export function stretchNew(password) {
  const how = { salt: randomBytes(32).toString('hex'), iterations: 600_000 }
  const { signInKey, sealKey } = passwordKeys(password, how)
  return { password: { sign_in_key: signInKey, ...how }, sealKey }
}

const DIGITS = '0123456789ABCDEFGHJKMNPQRSTVWXYZ'
/** A password an administrator hands out, like 7KQ2M-XR4TD-9HFWN-C3VJP. */
export const newFirstPassword = () => [...randomBytes(20)].map((b) => DIGITS[b & 31]).join('').match(/.{5}/g).join('-')

// ── The account key ──────────────────────────────────────────────────────────

export const newAccountKey = () => randomBytes(32)
export const accountKeyCheck = (accountKey) => hkdf(accountKey, 'account-key-check/v1').toString('hex')
export const sealUnderPassword = (accountKey, sealKey) => ({ wrapped_key: `k2.${seal(sealKey, accountKey)}`, key_check: accountKeyCheck(accountKey) })
export const openWithPassword = (wrapped, sealKey) => (wrapped.startsWith('k2.') ? open(sealKey, wrapped.slice(3)) : null)

// ── The recovery key ─────────────────────────────────────────────────────────

/** The check byte of a recovery key: CRC-8, x^8 + x^2 + x + 1. */
const crc8 = (bytes) => bytes.reduce((crc, byte) => {
  let c = crc ^ byte
  for (let i = 0; i < 8; i++) c = (c << 1) ^ (c & 0x80 ? 0x107 : 0)
  return c
}, 0)
/** A recovery key, written the way people see it. */
export function newRecoveryKey() {
  const random = randomBytes(19)
  const bits = [...random, crc8(random)].map((b) => b.toString(2).padStart(8, '0')).join('')
  return bits.match(/.{5}/g).map((five) => DIGITS[parseInt(five, 2)]).join('').match(/.{4}/g).join('-')
}
export function recoveryBytes(shown) {
  const bits = [...shown.replaceAll('-', '')].map((c) => DIGITS.indexOf(c).toString(2).padStart(5, '0')).join('')
  const bytes = Buffer.from(bits.match(/.{8}/g).map((b) => parseInt(b, 2)))
  if (bytes.length !== 20 || bytes[19] !== crc8(bytes.subarray(0, 19))) throw new Error('not a recovery key')
  return bytes
}
export const recoveryProof = (shown) => hkdf(recoveryBytes(shown), 'account-recovery/v1/proof').toString('hex')
export const recoveryVerifier = (shown) => sha256(Buffer.from(recoveryProof(shown), 'hex')).toString('hex')
/** What the server stores for a recovery key. */
export const sealUnderRecoveryKey = (accountKey, shown) => ({
  recovery_verifier: recoveryVerifier(shown),
  recovery_wrapped_key: `r1.${seal(hkdf(recoveryBytes(shown), 'account-recovery/v1/wrap'), accountKey)}`,
  key_check: accountKeyCheck(accountKey),
})
export const openWithRecoveryKey = (wrapped, shown) =>
  wrapped.startsWith('r1.') ? open(hkdf(recoveryBytes(shown), 'account-recovery/v1/wrap'), wrapped.slice(3)) : null
