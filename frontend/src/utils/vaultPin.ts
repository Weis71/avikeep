// vaultPin.ts — the Vault's PIN.
//
// The PIN never leaves this browser. With a random salt it is stretched into
// 32 bytes by PBKDF2-SHA256 (600 000 rounds), and two independent values are
// derived from those bytes with HKDF:
//
//   proof    info "avikeep-vault-pin-auth". Sent to the server, which stores
//            only an HMAC of it under a key of its own (SERVER_KEYS) and
//            counts every wrong one: after 5 the PIN rests 1, 2, 4, 8, 16
//            minutes, and the 10th turns it off until "Forgot PIN".
//   wrapKey  info "avikeep-vault-pin-wrap", from the PIN bytes AND a 32-byte
//            share that the server releases only after a right proof. It
//            opens the PIN copy of the Vault Key (see vaultCrypto.ts).
//
// So neither the PIN nor anything that opens the Vault reaches the server,
// and a copy of the database is not enough to test PIN guesses offline: the
// stored HMAC needs the server key, and the share is sealed under it. Every
// guess has to go through the server, which counts it.
//
// Honest limit: with the database AND the server key, a short PIN can be
// guessed offline (10^6 tries for 6 digits, each costing 600 000 PBKDF2
// rounds). That is why new PINs have at least 6 digits.

import type { PinInput } from '../api/vault'
import { fromBase64, toBase64, unwrapVaultKeyBytes, wipe, wrapVaultKey } from './vaultCrypto'

const encoder = new TextEncoder()

export const PIN_ITERATIONS = 600_000
/** What the unlock screen accepts. */
export const PIN_MIN = 4
export const PIN_MAX = 12
/** New PINs (setup, change, reset). */
export const NEW_PIN_MIN = 6

const SALT_BYTES = 32 // the server takes no other
const SHARE_BYTES = 32

export function sanitizePin(raw: string, max = PIN_MAX): string {
  return raw.replace(/\D/g, '').slice(0, max)
}

/** Ten guesses are allowed, so the PINs that everybody tries first are none:
 * equal steps (000000, 123456, 987654), a short part again and again (121212,
 * 123123), and pairs in equal steps (112233). */
function isEasy(pin: string): boolean {
  const d = [...pin].map(Number)
  const even = (list: number[]) => list.every((n, i) => i < 2 || (n - list[i - 1] + 10) % 10 === (list[1] - list[0] + 10) % 10)
  const again = (n: number) => d.every((x, i) => x === d[i % n])
  return even(d) || again(2) || again(3) || (d.every((x, i) => x === d[i - (i % 2)]) && even(d.filter((_, i) => i % 2 === 0)))
}

/** Why a new PIN is refused, or null when it is fine. The server never sees the
 * PIN, so it cannot check it. */
export function newPinProblem(pin: string, confirm: string): 'tooShort' | 'easy' | 'mismatch' | null {
  if (pin.length < NEW_PIN_MIN || pin.length > PIN_MAX) return 'tooShort'
  if (isEasy(pin)) return 'easy'
  if (pin !== confirm) return 'mismatch'
  return null
}

function hkdfSalt(userId: string): Uint8Array {
  return encoder.encode(`avikeep-vault-pin-v2|${userId}`)
}

/** What to say about it. */
export const PIN_PROBLEM = { tooShort: 'vaultx.newPin.tooShort', easy: 'vaultx.newPin.easy', mismatch: 'vault.pin.mismatch' } as const

export async function derivePinBits(pin: string, salt: Uint8Array, iterations: number): Promise<Uint8Array> {
  const material = await crypto.subtle.importKey('raw', encoder.encode(pin) as BufferSource, { name: 'PBKDF2' }, false, ['deriveBits'])
  return new Uint8Array(await crypto.subtle.deriveBits(
    { name: 'PBKDF2', salt: salt as BufferSource, iterations, hash: 'SHA-256' },
    material,
    256,
  ))
}

export async function pinProof(pinBits: Uint8Array, userId: string): Promise<Uint8Array> {
  const material = await crypto.subtle.importKey('raw', pinBits as BufferSource, { name: 'HKDF' }, false, ['deriveBits'])
  return new Uint8Array(await crypto.subtle.deriveBits(
    { name: 'HKDF', hash: 'SHA-256', salt: hkdfSalt(userId) as BufferSource, info: encoder.encode('avikeep-vault-pin-auth') as BufferSource },
    material,
    256,
  ))
}

export async function pinWrapKey(pinBits: Uint8Array, share: Uint8Array, userId: string): Promise<CryptoKey> {
  const joined = new Uint8Array(pinBits.length + share.length)
  joined.set(pinBits, 0)
  joined.set(share, pinBits.length)
  try {
    const material = await crypto.subtle.importKey('raw', joined as BufferSource, { name: 'HKDF' }, false, ['deriveKey'])
    return await crypto.subtle.deriveKey(
      { name: 'HKDF', hash: 'SHA-256', salt: hkdfSalt(userId) as BufferSource, info: encoder.encode('avikeep-vault-pin-wrap') as BufferSource },
      material,
      { name: 'AES-GCM', length: 256 },
      false,
      ['encrypt', 'decrypt'],
    )
  } finally {
    wipe(joined)
  }
}

/** What setting, resetting or changing the PIN sends. */
export interface PinMaterial {
  pin: PinInput
  keyPinWrap: string
}

/** Everything the server needs to start accepting `pin`, for the Vault Key
 * whose raw bytes are `vkRaw`. The share is random and made here; the server
 * seals it under its own key and from then on releases it only after a right
 * proof. */
export async function newPinMaterial(pin: string, userId: string, vkRaw: Uint8Array): Promise<PinMaterial> {
  const salt = crypto.getRandomValues(new Uint8Array(SALT_BYTES))
  const share = crypto.getRandomValues(new Uint8Array(SHARE_BYTES))
  const bits = await derivePinBits(pin, salt, PIN_ITERATIONS)
  try {
    const proof = await pinProof(bits, userId)
    const wrapKey = await pinWrapKey(bits, share, userId)
    const keyPinWrap = await wrapVaultKey(wrapKey, vkRaw, 'pin', userId)
    return {
      pin: { salt: toBase64(salt), iterations: PIN_ITERATIONS, proof: toBase64(proof), share: toBase64(share) },
      keyPinWrap,
    }
  } finally {
    wipe(bits, share)
  }
}

/** Opens new PIN material the way the next unlock will, from the PIN as typed
 * and the values as they will come back from the server, and checks it gives
 * back exactly `vkRaw`. Run before anything is sent, so a bug here can never
 * leave a vault that its own PIN does not open. */
export async function pinMaterialOpens(pin: string, userId: string, material: PinMaterial, vkRaw: Uint8Array): Promise<boolean> {
  let bits: Uint8Array | null = null
  let share: Uint8Array | null = null
  let back: Uint8Array | null = null
  try {
    bits = await derivePinBits(pin, fromBase64(material.pin.salt), material.pin.iterations)
    const proof = toBase64(await pinProof(bits, userId))
    if (proof !== material.pin.proof) return false
    share = fromBase64(material.pin.share)
    back = await unwrapVaultKeyBytes(await pinWrapKey(bits, share, userId), material.keyPinWrap, 'pin', userId)
    return sameBytes(back, vkRaw)
  } catch {
    return false
  } finally {
    wipe(bits, share, back)
  }
}

export function sameBytes(a: Uint8Array, b: Uint8Array): boolean {
  if (a.length !== b.length) return false
  let diff = 0
  for (let i = 0; i < a.length; i++) diff |= a[i] ^ b[i]
  return diff === 0
}
