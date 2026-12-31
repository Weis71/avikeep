// The part of an invitation link that stands behind the #: the key. The page
// that opens such a link takes it out of the address at once, before it ends up
// in the browser's history, on a screenshot or in a copied address, and keeps
// it for this tab. Signing in and unlocking may come before it is used.

const nameOf = (invitation: string) => `avikeep-invite-key:${invitation}`

/** Moves the secret out of the address. */
export function keepInvitationSecret(invitation: string): void {
  const secret = window.location.hash.slice(1)
  if (!secret) return
  try { sessionStorage.setItem(nameOf(invitation), secret) } catch { return } // it stays in the address then
  window.history.replaceState(window.history.state, '', window.location.pathname + window.location.search)
}

export function invitationSecret(invitation: string): string {
  try { return sessionStorage.getItem(nameOf(invitation)) ?? '' } catch { return '' }
}

export function forgetInvitationSecret(invitation: string): void {
  try { sessionStorage.removeItem(nameOf(invitation)) } catch { /* there is none */ }
}
