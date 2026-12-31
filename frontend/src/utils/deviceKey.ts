// deviceKey.ts — the account key kept on this device.
//
// After the key was opened once, a copy stays in this browser's IndexedDB, so
// that a new tab or a reload does not ask for the password again. It is a
// convenience with a price: whoever can read this browser profile while the
// account is signed in can read the key. So the copy goes when the person signs
// out, and it is only taken as long as the server's fingerprint of the key
// still fits (AuthContext). The Vault asks for its PIN on top of it.

const DB_NAME = 'avikeep-keys'
const STORE = 'account-keys'

// A session ends after two weeks without use (sessionIdle in
// backend/internal/db/sessions.go). The copy must not outlive it.
const MAX_AGE_MS = 14 * 24 * 60 * 60 * 1000

interface Kept { key: Uint8Array; at: number }

async function store<T>(mode: IDBTransactionMode, work: (s: IDBObjectStore) => IDBRequest<T>): Promise<T> {
  const db = await new Promise<IDBDatabase>((resolve, reject) => {
    const open = indexedDB.open(DB_NAME, 1)
    open.onupgradeneeded = () => { open.result.createObjectStore(STORE) }
    open.onsuccess = () => resolve(open.result)
    open.onerror = () => reject(open.error)
  })
  try {
    return await new Promise<T>((resolve, reject) => {
      const tx = db.transaction(STORE, mode)
      const request = work(tx.objectStore(STORE))
      tx.oncomplete = () => resolve(request.result)
      tx.onerror = () => reject(tx.error)
      tx.onabort = () => reject(tx.error)
    })
  } finally {
    db.close()
  }
}

/** Keeps the key, in place of an earlier one. Without storage (a private
 *  window, a full disk) the password is simply asked for next time. */
export async function keepKeyOnDevice(accountId: string, key: Uint8Array): Promise<void> {
  try {
    await store('readwrite', (s) => s.put({ key, at: Date.now() } satisfies Kept, accountId))
  } catch (err) {
    console.warn('[account] the key could not be kept on this device', err)
  }
}

export async function keyOnDevice(accountId: string): Promise<Uint8Array | null> {
  try {
    const kept = await store<Kept | undefined>('readonly', (s) => s.get(accountId))
    if (!kept) return null
    if (Date.now() - kept.at <= MAX_AGE_MS) return kept.key
  } catch (err) {
    console.warn('[account] the kept key could not be read', err)
    return null
  }
  await forgetKeyOnDevice(accountId)
  return null
}

export async function forgetKeyOnDevice(accountId: string): Promise<void> {
  try {
    await store('readwrite', (s) => s.delete(accountId))
  } catch (err) {
    console.warn('[account] the kept key could not be removed', err)
  }
}
