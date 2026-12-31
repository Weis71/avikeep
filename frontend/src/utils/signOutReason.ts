// signOutReason.ts — why the last session ended, for the sign-in page.
//
// The app loads that page anew, which drops everything it had decrypted. Only
// the reason comes along, in this tab, until somebody is signed in again.
import type { SignOutReason } from '../api'

const KEY = 'avikeep-signout-reason'

export function rememberSignOutReason(reason: SignOutReason | null): void {
  try {
    if (reason) sessionStorage.setItem(KEY, reason)
    else sessionStorage.removeItem(KEY)
  } catch { /* no storage here: the page then says nothing */ }
}

export function signOutReason(): SignOutReason | null {
  try {
    const kept = sessionStorage.getItem(KEY)
    return kept === 'idle' || kept === 'suspended' || kept === 'ended' ? kept : null
  } catch {
    return null
  }
}
