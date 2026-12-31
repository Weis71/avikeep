// vaultLockRules.ts — the Vault lock's plain rules, kept apart from the
// network code (vaultSession.ts) so they can be tested without a browser.
import { refusalOf } from './refusal'

/** The Vault as an unlocked tab holds it. */
export interface OpenVault {
  /** The Vault Key: non-extractable. */
  key: CryptoKey
  autolockMinutes: number
  lockOnHide: boolean
  /** Until when (ms since epoch) the server counts this unlock as fresh.
   * Changing the PIN, weakening the auto-lock and the plaintext export ask
   * for the PIN again after it. */
  freshUntil: number
}

export type LockReason = 'manual' | 'idle' | 'hidden' | 'server' | 'leave'

export const AUTOLOCK_CHOICES = [1, 5, 15, 30] as const

// The server's fresh window starts when it opens the session, a moment
// before the answer arrives; stop counting on it a little early.
export const FRESH_MARGIN_MS = 10_000

export function isFresh(vault: Pick<OpenVault, 'freshUntil'>, now = Date.now()): boolean {
  return now < vault.freshUntil
}

/** Whether a settings change makes the Vault easier to reach (a longer
 * auto-lock, or no longer locking when hidden). The server asks for a fresh
 * unlock before it saves such a change. */
export function weakensLock(from: { autolockMinutes: number; lockOnHide: boolean }, to: { autolockMinutes: number; lockOnHide: boolean }): boolean {
  return to.autolockMinutes > from.autolockMinutes || (from.lockOnHide && !to.lockOnHide)
}

export type UnlockOutcome =
  | { kind: 'ok'; vkRaw: Uint8Array; autolockMinutes: number; lockOnHide: boolean; freshUntil: number }
  | { kind: 'wrong'; attemptsLeft: number; retryAfter: number; disabled: boolean }
  | { kind: 'resting'; retryAfter: number }
  | { kind: 'disabled' }
  | { kind: 'codeRequired' }
  /** The code was right and has been used, here or at sign-in. It was not
   *  counted as a wrong attempt; the next one works. */
  | { kind: 'codeUsed' }
  /** The server can no longer check this PIN (its key changed): Forgot PIN. */
  | { kind: 'pinUnavailable' }
  /** The server accepted the PIN, but its copy of the key did not open with
   * it. Never expected; Forgot PIN rebuilds the copy from the account copy. */
  | { kind: 'keyMismatch' }
  /** The request limiter, before any PIN check. */
  | { kind: 'busy'; retryAfter: number }
  | { kind: 'failed' }

export function unlockOutcomeOf(err: unknown): UnlockOutcome {
  const { status, code, retryAfterSeconds: retryAfter, data } = refusalOf(err)
  switch (code) {
    case 'WRONG_PIN':
      return { kind: 'wrong', attemptsLeft: Number(data.attempts_left) || 0, retryAfter, disabled: data.disabled === true }
    case 'PIN_RESTING':
      return { kind: 'resting', retryAfter }
    case 'PIN_DISABLED':
      return { kind: 'disabled' }
    case 'CODE_REQUIRED':
      return { kind: 'codeRequired' }
    case 'TOTP_ALREADY_USED':
      return { kind: 'codeUsed' }
    case 'PIN_UNAVAILABLE':
      return { kind: 'pinUnavailable' }
  }
  return status === 429 ? { kind: 'busy', retryAfter: retryAfter || 5 } : { kind: 'failed' }
}

// ─── Idle tracking ───────────────────────────────────────────────────────────

/** How often an active Vault tells the server it is still in use: often
 * enough that the server's idle limit never ends a session in use. */
export function heartbeatEvery(autolockMinutes: number): number {
  return Math.min(60_000, Math.max(10_000, (autolockMinutes * 60_000) / 4))
}

/**
 * The auto-lock clock, without the timers (so it can be tested). The page
 * reports activity; a periodic tick asks whether the limit has passed and
 * whether a heartbeat is due. A heartbeat goes out only when there was
 * activity since the last one, so an idle tab stops renewing its session, and
 * the server's limit ends it even if this tab's own timer never fires.
 */
export class IdleClock {
  private lastActivity: number
  private lastBeat: number

  constructor(private readonly limitMs: number, private readonly beatEveryMs: number, now: number) {
    this.lastActivity = now
    this.lastBeat = now
  }

  activity(now: number): void {
    if (now > this.lastActivity) this.lastActivity = now
  }

  expired(now: number): boolean {
    return now - this.lastActivity >= this.limitMs
  }

  /** True when a heartbeat should go out now; the clock then counts it sent. */
  beatDue(now: number): boolean {
    if (this.lastActivity <= this.lastBeat || now - this.lastBeat < this.beatEveryMs) return false
    this.lastBeat = now
    return true
  }
}

/** "m:ss", for the rest and grant countdowns. */
export function formatCountdown(seconds: number): string {
  const s = Math.max(0, Math.ceil(seconds))
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`
}
