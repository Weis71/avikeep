import { useEffect, useRef } from 'react'
import { vaultLockApi } from '../../api'
import { IdleClock, heartbeatEvery, type LockReason, type OpenVault } from '../../utils/vaultLockRules'

// Anything the user does in the page counts, including scrolling inside any
// panel: a capture listener on window sees `scroll` from every element.
const ACTIVITY_EVENTS = ['pointerdown', 'pointermove', 'keydown', 'wheel', 'touchstart', 'scroll'] as const
const TICK_MS = 2_000

/**
 * Locks the open Vault after `autolockMinutes` without activity, and when the
 * tab is hidden if `lockOnHide` is on. While the user is active it sends a
 * heartbeat (POST /vault/touch), so the server's own idle limit, which equals
 * the same setting, never ends a session in use; an idle tab sends nothing,
 * and the server ends its session even if this timer never fires. `inUse`:
 * something is under way in the Vault that counts as activity.
 */
export function useVaultAutoLock(vault: OpenVault | null, onLock: (reason: LockReason) => void, inUse: () => boolean): void {
  const onLockRef = useRef(onLock)
  const inUseRef = useRef(inUse)
  useEffect(() => { onLockRef.current = onLock; inUseRef.current = inUse })

  const open = vault !== null
  const minutes = vault?.autolockMinutes ?? 0
  const lockOnHide = vault?.lockOnHide ?? false

  useEffect(() => {
    if (!open || minutes <= 0) return
    const clock = new IdleClock(minutes * 60_000, heartbeatEvery(minutes), Date.now())
    let locked = false
    const lock = (reason: LockReason) => {
      if (locked) return
      locked = true
      onLockRef.current(reason)
    }
    const onActivity = () => clock.activity(Date.now())
    const tick = () => {
      const now = Date.now()
      if (inUseRef.current()) clock.activity(now)
      if (clock.expired(now)) { lock('idle'); return }
      if (clock.beatDue(now)) {
        // A 423 here locks the page through VAULT_LOCKED_EVENT.
        vaultLockApi.touch().catch(() => {})
      }
    }
    const onVisibility = () => {
      if (document.visibilityState === 'hidden') {
        if (lockOnHide) lock('hidden')
      } else {
        // Timers slow down in hidden tabs: check at once on return, before
        // anything is shown for long.
        tick()
      }
    }
    for (const e of ACTIVITY_EVENTS) window.addEventListener(e, onActivity, { capture: true, passive: true })
    document.addEventListener('visibilitychange', onVisibility)
    const id = window.setInterval(tick, TICK_MS)
    return () => {
      for (const e of ACTIVITY_EVENTS) window.removeEventListener(e, onActivity, { capture: true })
      document.removeEventListener('visibilitychange', onVisibility)
      window.clearInterval(id)
    }
  }, [open, minutes, lockOnHide])
}
