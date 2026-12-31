import { createContext, useContext, useRef, useState, useCallback, ReactNode } from 'react'

// ─────────────────────────────────────────────────────────────────────────────
// Secure account key holder
//
// The account key opens what only its owner may read: private documents, saved
// conversations with the assistant, folder backups, and the Vault's spare copy
// of its key. So it is handled under strict rules:
//
//   • NEVER localStorage. localStorage is persistent and readable by any script
//     on the origin for the lifetime of the browser profile — one XSS and the
//     key is exfiltrated forever. We do not use it, ever.
//
//   • Primary store is MEMORY — a module-scoped ref, NOT React state. Keeping it
//     out of state means it never appears in the React DevTools tree, in a
//     serialized state snapshot, or in error-boundary props. It dies when the
//     tab is closed or reloaded.
//
//   • OPTIONAL sessionStorage mirror (PERSIST_IN_SESSION) lets the key survive an
//     in-tab reload for UX. sessionStorage is per-tab and cleared on tab close —
//     strictly safer than localStorage — but it is still readable by XSS while
//     the tab is open. Set PERSIST_IN_SESSION = false for the hardest posture
//     (memory-only: a reload forces the user to re-derive the key).
//
//   • Cleared on logout / session loss (wired in App.tsx) and best-effort
//     zeroized on clear.
// ─────────────────────────────────────────────────────────────────────────────

const PERSIST_IN_SESSION = true
const SESSION_KEY = 'avikeep-account-key'

function toBase64(bytes: Uint8Array): string {
  let bin = ''
  for (let i = 0; i < bytes.length; i++) bin += String.fromCharCode(bytes[i])
  return btoa(bin)
}

function fromBase64(b64: string): Uint8Array {
  const bin = atob(b64)
  const out = new Uint8Array(bin.length)
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i)
  return out
}

interface AccountKeyContextValue {
  /** Reactive flag — true when a key is currently held. Safe to render on. */
  hasAccountKey: boolean
  /** Store the decrypted account key (memory + optional sessionStorage mirror). */
  setAccountKey: (key: Uint8Array) => void
  /** A copy of the raw key for a crypto operation. Returns null if absent. A
   *  copy, because clearAccountKey zeroes its own bytes: an upload still running
   *  at that moment would otherwise go on with a key of 32 zeros, which the
   *  server could open and the owner could not. */
  getAccountKey: () => Uint8Array | null
  /** Wipe the key from memory and sessionStorage. */
  clearAccountKey: () => void
}

const AccountKeyContext = createContext<AccountKeyContextValue | undefined>(undefined)

export function AccountKeyProvider({ children }: { children: ReactNode }) {
  // The actual key bytes live here — a ref, never React state.
  const keyRef = useRef<Uint8Array | null | undefined>(undefined)

  // One-time hydrate from the sessionStorage mirror (survives in-tab reload).
  if (keyRef.current === undefined) {
    let initial: Uint8Array | null = null
    if (PERSIST_IN_SESSION) {
      try {
        const raw = sessionStorage.getItem(SESSION_KEY)
        if (raw) initial = fromBase64(raw)
      } catch { /* sessionStorage unavailable — stay memory-only */ }
    }
    keyRef.current = initial
  }

  // Reactive presence flag only — the bytes themselves never enter state.
  const [hasAccountKey, setHasAccountKey] = useState<boolean>(() => keyRef.current != null)

  const setAccountKey = useCallback((key: Uint8Array) => {
    keyRef.current = key
    setHasAccountKey(true)
    if (PERSIST_IN_SESSION) {
      try { sessionStorage.setItem(SESSION_KEY, toBase64(key)) } catch { /* ignore */ }
    }
  }, [])

  const getAccountKey = useCallback(() => keyRef.current?.slice() ?? null, [])

  const clearAccountKey = useCallback(() => {
    if (keyRef.current) keyRef.current.fill(0) // best-effort zeroization
    keyRef.current = null
    setHasAccountKey(false)
    try { sessionStorage.removeItem(SESSION_KEY) } catch { /* ignore */ }
  }, [])

  return (
    <AccountKeyContext.Provider value={{ hasAccountKey, setAccountKey, getAccountKey, clearAccountKey }}>
      {children}
    </AccountKeyContext.Provider>
  )
}

export function useAccountKey() {
  const ctx = useContext(AccountKeyContext)
  if (!ctx) throw new Error('useAccountKey must be used within AccountKeyProvider')
  return ctx
}
