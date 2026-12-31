// signIn.ts — everything that takes a password or the recovery key.
//
// Neither ever leaves the browser. The server says how the password is
// stretched, gets the sign-in key made of it, and hands back the account key
// the way it is sealed; the sealing key opens that here (password.ts,
// accountKey.ts, recoveryKey.ts).
//
// Whatever sets a password opens the account key first, seals it under the new
// one, and sends both in one request. So whichever step fails, nothing has
// changed, and there is never a password that opens an account but not what is
// encrypted in it.
import { authApi, setupApi, type Me } from '../api'
import { accountKeyCheck, newAccountKey, openUnderPassword, sealUnderPassword } from './accountKey'
import { newPassword, passwordKeys, type PasswordKeys } from './password'
import { openWithRecoveryKey, readRecoveryKey, recoveryProof } from './recoveryKey'

/** Whether a key is the account's, by the fingerprint the server keeps. One
 *  that is out of date, or another account's, must never seal anything: nobody
 *  could open it again. */
export async function isAccountKey(key: Uint8Array, check: string): Promise<boolean> {
  return check !== '' && (await accountKeyCheck(key)) === check
}

async function checked(key: Uint8Array | null, check: string): Promise<Uint8Array | null> {
  return key && await isAccountKey(key, check) ? key : null
}

/** Both keys of a password that is typed again, stretched the way the server
 *  says it was for this account. */
export async function keysOf(email: string, password: string): Promise<PasswordKeys> {
  return passwordKeys(password, (await authApi.prelogin(email)).data)
}

// ── Signing in ──────────────────────────────────────────────────────────────

export interface SignedIn {
  me: Me
  /** null while the person still has a first password: their key is made, or
   *  opened again, when they choose their own. */
  accountKey: Uint8Array | null
}

export async function signIn(email: string, password: string, more: { code?: string; captcha_token?: string }): Promise<SignedIn> {
  const { signInKey, sealKey } = await keysOf(email, password)
  const { data: { wrapped_key, ...me } } = await authApi.login({ email, sign_in_key: signInKey, ...more })
  const accountKey = wrapped_key ? await checked(await openUnderPassword(wrapped_key, sealKey), me.key_check) : null
  if (wrapped_key && !accountKey) console.warn('[account] the server accepted the password, but its copy of the account key does not open with it')
  return { me, accountKey }
}

/** "Confirm it's you". */
export async function confirmIdentity(email: string, password: string, code?: string): Promise<void> {
  await authApi.reauth({ sign_in_key: (await keysOf(email, password)).signInKey, code })
}

/** The account key, opened with the password; null when it is a wrong one. */
export async function openAccountKey(password: string): Promise<Uint8Array | null> {
  const { data } = await authApi.key()
  const { sealKey } = await passwordKeys(password, data)
  return checked(await openUnderPassword(data.wrapped_key, sealKey), data.key_check)
}

/** The first account of a new server (pages/Setup.tsx). */
export async function createOwner({ code, company, name, email, password: typed }: {
  code: string; company: string; name: string; email: string; password: string
}): Promise<void> {
  const { password, sealKey } = await newPassword(typed)
  await setupApi.createOwner({
    code, company_name: company, full_name: name, email, password, ...(await sealUnderPassword(newAccountKey(), sealKey)),
  })
}

// ── A new password ──────────────────────────────────────────────────────────

export async function changePassword(email: string, accountKey: Uint8Array, current: string, next: string, code?: string): Promise<void> {
  const { signInKey } = await keysOf(email, current)
  const { password, sealKey } = await newPassword(next)
  await authApi.changePassword({ current_key: signInKey, code, password, ...(await sealUnderPassword(accountKey, sealKey)) })
}

/**
 * Replaces the password an administrator gave. The account key is the one the
 * person had before (`had`), or a new one: at the first sign-in there is none
 * yet, and with `startOver` the old one, and what it opened, is given up.
 * Returns the key.
 */
export async function chooseOwnPassword(email: string, next: string, had: Uint8Array | null, startOver = false): Promise<Uint8Array> {
  const accountKey = had ?? newAccountKey()
  // The new password stretched like the given one shows whether it is the same.
  const { signInKey: same_key } = await keysOf(email, next)
  const { password, sealKey } = await newPassword(next)
  await authApi.setOwnPassword({
    password, same_key, ...(startOver && { start_over: true }), ...(await sealUnderPassword(accountKey, sealKey)),
  })
  return accountKey
}

// ── After an administrator's reset ──────────────────────────────────────────
// The account key is still sealed under the password before it, and under the
// recovery key. The administrator knows neither.

/** The account key, opened with the password from before the reset. */
export async function openWithOldPassword(old: string): Promise<Uint8Array | null> {
  const { signInKey, sealKey } = await passwordKeys(old, (await authApi.lockedKey()).data)
  const { data } = await authApi.openLockedKey(signInKey)
  return checked(await openUnderPassword(data.wrapped_key, sealKey), data.key_check)
}

/** The same with the recovery key. */
export async function openAfterReset(typedKey: string): Promise<Uint8Array | null> {
  const recoveryKey = read(typedKey)
  const { data } = await authApi.openLockedKeyWithRecovery(await recoveryProof(recoveryKey))
  return checked(await openWithRecoveryKey(data.recovery_wrapped_key, recoveryKey), data.key_check)
}

// ── Signed out, with only the recovery key ──────────────────────────────────
// It stands in for one lost thing: the password, or the second factor. Not for
// both: whoever holds only this key must not get into an account that has
// two-factor. The server keeps to that (backend/internal/api/recovery.go).

/** What was typed is not a recovery key, or is mistyped. Nothing was sent. */
export class NotARecoveryKey extends Error {
  constructor() {
    super('not a recovery key')
    this.name = 'NotARecoveryKey'
  }
}

function read(typed: string): Uint8Array {
  const key = readRecoveryKey(typed)
  if (!key) throw new NotARecoveryKey()
  return key
}

/** Sets a new password. Doing it again after a lost answer does no harm: the
 *  recovery key keeps working. */
export async function resetPassword(email: string, typedKey: string, next: string): Promise<void> {
  const recoveryKey = read(typedKey)
  const recovery_proof = await recoveryProof(recoveryKey)
  const { data } = await authApi.recoverKey({ email, recovery_proof })
  const accountKey = await openWithRecoveryKey(data.recovery_wrapped_key, recoveryKey)
  if (!accountKey) throw new Error('the recovery key does not open the copy stored for it')
  const { password, sealKey } = await newPassword(next)
  await authApi.recoverPassword({ email, recovery_proof, password, ...(await sealUnderPassword(accountKey, sealKey)) })
}

/** Switches two-factor off, and removes the passkeys, for somebody who has lost
 *  their phone and their backup codes. It takes the password as well. */
export async function switchOffLostTwoFactor(email: string, password: string, typedKey: string, captcha_token?: string): Promise<void> {
  const recovery_proof = await recoveryProof(read(typedKey))
  const { signInKey } = await keysOf(email, password)
  await authApi.recoverTwoFactor({ email, sign_in_key: signInKey, recovery_proof, captcha_token })
}
