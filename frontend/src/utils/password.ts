// password.ts — what the server gets in place of a password.
//
// The password itself never leaves the browser. It is stretched here, and two
// keys are made of the result, which say nothing about each other:
//
//   secret        PBKDF2-SHA256(text, salt, rounds)
//   sign-in key   HKDF-SHA256(secret, "avikeep/auth/v1"). Sent to sign in or to
//                 confirm something. The server stores only an argon2id hash of
//                 it, and cannot tell what the password was.
//   sealing key   HKDF-SHA256(secret, "avikeep/key-seal/v1"). Never sent. It
//                 opens the account key (accountKey.ts).
//
// Salt and rounds belong to the password; the server hands them to whoever
// types the address (POST /auth/prelogin). Since it never sees a password, only
// this code can tell whether a new one is good enough (passwordPolicy.ts).
//
// The server's own copy of these rules is backend/internal/auth/derive.go, for
// the command that makes an account without a browser. Both are tested with
// backend/internal/auth/testdata/sign-in-keys.json.
import { deriveBytes } from './accountKey'
import { fromHex, toHex } from './workspace/bytes'

/** How much work every new password costs. */
export const ROUNDS = 600_000
/** Less would make a stolen or intercepted sign-in key cheap to guess from,
 *  and the number comes from the server; far more would freeze the browser. */
const MOST_ROUNDS = 10_000_000
const SALT_BYTES = 32

/** How a password was stretched. */
export interface Stretching { salt: string; iterations: number }

export interface PasswordKeys { signInKey: string; sealKey: Uint8Array }

/** The server asks for something no honest AVIkeep server asks for. */
export class UnsafeStretching extends Error {
  constructor() {
    super('the server asks for a password to be handled in an unsafe way')
    this.name = 'UnsafeStretching'
  }
}

// ── The text that counts ────────────────────────────────────────────────────

const CODE_ALPHABET = '0123456789ABCDEFGHJKMNPQRSTVWXYZ'
const CODE_GROUPS = 4
const CODE_GROUP = 5
const LOOKS_LIKE_A_CODE = /^[ \t\r\n]*[A-Za-z0-9]{5}(?:[- ]*[A-Za-z0-9]{5}){3}[ \t\r\n]*$/

/** A code people copy from paper, in one form: no dashes or spaces, capitals,
 *  and look-alikes as the digits they stand for. */
export function plainCode(typed: string): string {
  return typed.toUpperCase().replace(/[-\s]/g, '').replace(/O/g, '0').replace(/[IL]/g, '1')
}

/** What looks like the first password an administrator hands out is read the
 *  way such codes are. Everything else is exactly what was typed, spaces at the
 *  ends included, in one Unicode form: keyboards write the same letter in
 *  several ways. */
export function passwordText(typed: string): string {
  if (LOOKS_LIKE_A_CODE.test(typed)) {
    const code = plainCode(typed)
    if ([...code].every((c) => CODE_ALPHABET.includes(c))) return code
  }
  return typed.normalize('NFKC')
}

// ── Keys ────────────────────────────────────────────────────────────────────

/** Both keys of a password, whatever the settings. Everything but the tests
 *  uses passwordKeys. */
export async function stretch(typed: string, { salt, iterations }: Stretching): Promise<PasswordKeys> {
  const material = await crypto.subtle.importKey('raw', new TextEncoder().encode(passwordText(typed)), 'PBKDF2', false, ['deriveBits'])
  const secret = new Uint8Array(await crypto.subtle.deriveBits(
    { name: 'PBKDF2', hash: 'SHA-256', salt: fromHex(salt) as BufferSource, iterations }, material, 256,
  ))
  return {
    signInKey: toHex(await deriveBytes(secret, 'avikeep/auth/v1')),
    sealKey: await deriveBytes(secret, 'avikeep/key-seal/v1'),
  }
}

export async function passwordKeys(typed: string, how: Stretching): Promise<PasswordKeys> {
  const safe = Number.isInteger(how.iterations) && how.iterations >= ROUNDS && how.iterations <= MOST_ROUNDS
    && /^[0-9a-f]{64}$/.test(how.salt)
  if (!safe) throw new UnsafeStretching()
  return stretch(typed, how)
}

/** What a request that sets a password carries. */
export interface PasswordInput extends Stretching { sign_in_key: string }

/** Prepares a new password. Every one gets a salt of its own. */
export async function newPassword(typed: string): Promise<{ password: PasswordInput; sealKey: Uint8Array }> {
  const how = { salt: toHex(crypto.getRandomValues(new Uint8Array(SALT_BYTES))), iterations: ROUNDS }
  const { signInKey, sealKey } = await passwordKeys(typed, how)
  return { password: { sign_in_key: signInKey, ...how }, sealKey }
}

// ── First passwords ─────────────────────────────────────────────────────────

/** A password for somebody else's new account, like 7KQ2M-XR4TD-9HFWN-C3VJP:
 *  100 random bits, easy to read out and to type. */
export function firstPassword(): string {
  const random = crypto.getRandomValues(new Uint8Array(CODE_GROUPS * CODE_GROUP))
  const code = Array.from(random, (b) => CODE_ALPHABET[b & 31]).join('')
  return code.replace(/.{5}(?=.)/g, '$&-')
}
