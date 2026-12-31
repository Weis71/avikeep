// vaultSession.ts — opening and closing the Password Vault in this tab.
//
// Opening: the PIN becomes a proof (vaultPin.ts); the server checks it,
// counts it if wrong, and if right opens a vault session for this browser (an
// HttpOnly cookie scoped to /api/vault, bound to the sign-in session) and
// releases its share, which with the PIN unwraps the Vault Key. Nothing is
// saved: each tab unlocks on its own, and the key lives only in that tab's
// memory, as a CryptoKey whose bytes cannot be read back.
//
// Closing: the open Vault locks after the chosen idle time, when the tab is
// hidden (if asked), on "Lock", and when the Vault view is left or the page is
// closed. The server enforces the same idle limit on its side, so a page that
// skips its own timer gains nothing: its requests start answering 423.
// The rules themselves (idle clock, error mapping) are in vaultLockRules.ts.

import { vaultLockApi, writeHeaders, type VaultState } from '../api'
import { fromBase64, toBase64, unwrapVaultKeyBytes, wipe } from './vaultCrypto'
import { FRESH_MARGIN_MS, unlockOutcomeOf, type UnlockOutcome } from './vaultLockRules'
import { derivePinBits, pinProof, pinWrapKey } from './vaultPin'

/** The whole unlock: derive, prove, unwrap. On 'ok' the caller owns `vkRaw`
 * and must wipe it once it has imported (or rewrapped) the key. */
export async function unlockWithPin(userId: string, pinParams: VaultState['pin'], pin: string, code?: string): Promise<UnlockOutcome> {
  let bits: Uint8Array | null = null
  let share: Uint8Array | null = null
  try {
    bits = await derivePinBits(pin, fromBase64(pinParams.salt), pinParams.iterations)
    const proof = await pinProof(bits, userId)
    let data
    try {
      ;({ data } = await vaultLockApi.unlock(toBase64(proof), code))
    } catch (err) {
      return unlockOutcomeOf(err)
    }
    share = fromBase64(data.share)
    try {
      const vkRaw = await unwrapVaultKeyBytes(await pinWrapKey(bits, share, userId), data.key_pin_wrap, 'pin', userId)
      return {
        kind: 'ok',
        vkRaw,
        autolockMinutes: data.autolock_minutes,
        lockOnHide: data.lock_on_hide,
        freshUntil: Date.now() + data.fresh_for_seconds * 1000 - FRESH_MARGIN_MS,
      }
    } catch {
      // Do not leave open the session the server just made for a key this
      // tab cannot use.
      void lockOnServer()
      return { kind: 'keyMismatch' }
    }
  } finally {
    wipe(bits, share)
  }
}

/** Ends this browser's vault session on the server. Never throws: a failure
 * leaves the session to the server's idle limit. `keepalive` lets the request
 * finish while the page is closing; axios cannot do that, so it goes through
 * fetch with the CSRF header. */
export function lockOnServer(opts: { keepalive?: boolean } = {}): Promise<void> {
  if (opts.keepalive) {
    return fetch('/api/vault/lock', { method: 'POST', credentials: 'include', keepalive: true, headers: writeHeaders() })
      .then(() => undefined, () => undefined)
  }
  return vaultLockApi.lock().then(() => undefined, () => undefined)
}
