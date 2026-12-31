// accountKey.ts — the account's key.
//
// One random 256-bit key per account opens everything in it that only its owner
// may read: the Vault, the Workspace, conversations and folder backups. It is
// made in the browser and never leaves it readable. The server keeps it sealed
// with AES-256-GCM, each copy as base64( iv(12) ‖ key(32) ‖ tag(16) ):
//
//   "k2." + …  under the sealing key of the password (password.ts)
//   "r1." + …  under the recovery key (recoveryKey.ts)
//   …          under the secret of a passkey, one copy per linked passkey
//
// With them it stores a check value: a one-way fingerprint of the key. The
// server refuses a new copy whose fingerprint differs, and the browser uses it
// to see whether a key it kept from an earlier visit is still the account's.
import { bytesEqual, fromBase64, toBase64, toHex } from './workspace/bytes'

const encoder = new TextEncoder()

const KEY_BYTES = 32
const IV_BYTES = 12
const PASSWORD_PREFIX = 'k2.'

export function newAccountKey(): Uint8Array {
  return crypto.getRandomValues(new Uint8Array(KEY_BYTES))
}

/** 32 bytes derived from a secret that is random already, one value per label.
 *  Values of different labels say nothing about each other or the secret. */
export async function deriveBytes(secret: Uint8Array, label: string): Promise<Uint8Array> {
  const material = await crypto.subtle.importKey('raw', secret as BufferSource, 'HKDF', false, ['deriveBits'])
  return new Uint8Array(await crypto.subtle.deriveBits(
    { name: 'HKDF', hash: 'SHA-256', salt: new Uint8Array(0), info: encoder.encode(label) }, material, 256,
  ))
}

function aesKey(bytes: Uint8Array): Promise<CryptoKey> {
  return crypto.subtle.importKey('raw', bytes as BufferSource, 'AES-GCM', false, ['encrypt', 'decrypt'])
}

export async function sealWith(sealingKey: Uint8Array, accountKey: Uint8Array): Promise<string> {
  const iv = crypto.getRandomValues(new Uint8Array(IV_BYTES))
  const sealed = await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, await aesKey(sealingKey), accountKey as BufferSource)
  const out = new Uint8Array(IV_BYTES + sealed.byteLength)
  out.set(iv)
  out.set(new Uint8Array(sealed), IV_BYTES)
  return toBase64(out)
}

/** The sealed key, or null when this sealing key does not open it. */
export async function openWith(sealingKey: Uint8Array, sealed: string): Promise<Uint8Array | null> {
  const blob = fromBase64(sealed)
  const key = await aesKey(sealingKey)
  try {
    return new Uint8Array(await crypto.subtle.decrypt(
      { name: 'AES-GCM', iv: blob.subarray(0, IV_BYTES) as BufferSource }, key, blob.subarray(IV_BYTES) as BufferSource,
    ))
  } catch {
    return null
  }
}

/** The fingerprint of an account key (key_check in the API). */
export async function accountKeyCheck(accountKey: Uint8Array): Promise<string> {
  return toHex(await deriveBytes(accountKey, 'account-key-check/v1'))
}

// ── Under the password ──────────────────────────────────────────────────────

/** The account key as it travels with every request that sets a password. */
export interface SealedKey { wrapped_key: string; key_check: string }

/** Opens the key with the password's sealing key; null when it was sealed under
 *  another password. */
export async function openUnderPassword(wrapped: string, sealKey: Uint8Array): Promise<Uint8Array | null> {
  if (!wrapped.startsWith(PASSWORD_PREFIX)) throw new Error('the sealed key has an unknown format')
  return openWith(sealKey, wrapped.slice(PASSWORD_PREFIX.length))
}

/** Seals the key for a password. The result is opened again before anyone sends
 *  it: a copy that would not open must never replace one that does. */
export async function sealUnderPassword(accountKey: Uint8Array, sealKey: Uint8Array): Promise<SealedKey> {
  const wrapped = PASSWORD_PREFIX + await sealWith(sealKey, accountKey)
  const back = await openUnderPassword(wrapped, sealKey)
  if (!back || !bytesEqual(back, accountKey)) throw new Error('the sealed key does not open again')
  return { wrapped_key: wrapped, key_check: await accountKeyCheck(accountKey) }
}

// ── Under a passkey ─────────────────────────────────────────────────────────
// The WebAuthn "prf" extension gives a secret per passkey that only the
// authenticator can make again (webauthnPrf.ts). The server stores the sealed
// copy and never sees that secret. The label is part of the format: another one
// opens nothing that exists.
const PASSKEY_LABEL = 'avikeep-e2ee-prf-wrap-v1'

export async function sealUnderPasskey(accountKey: Uint8Array, prfSecret: Uint8Array): Promise<string> {
  return sealWith(await deriveBytes(prfSecret, PASSKEY_LABEL), accountKey)
}

export async function openUnderPasskey(wrapped: string, prfSecret: Uint8Array): Promise<Uint8Array | null> {
  return openWith(await deriveBytes(prfSecret, PASSKEY_LABEL), wrapped)
}
