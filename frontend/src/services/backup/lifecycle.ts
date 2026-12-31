// services/backup/lifecycle.ts — lets the app shell stop AVIkeep Backup when the
// session ends (sign-out, lost session) without loading any backup code: the
// store registers how to stop itself when it starts, and this tiny module is
// all App.tsx imports.

let stopper: (() => void) | null = null

export function registerBackupStopper(fn: () => void): void {
  stopper = fn
}

/** Aborts running backups and forgets every key and plan. Safe to call when nothing runs. */
export function stopBackups(): void {
  stopper?.()
}
