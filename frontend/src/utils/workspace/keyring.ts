// workspace/keyring.ts — the keys of the documents, while the app is open.
//
//   a document's own key   seals its title and its text: what goes along when
//                          it is shared
//   the account's key      seals tags and folder names (how somebody files
//                          their documents is nobody else's business) and the
//                          documents' own keys
//
// When somebody loses access, a document gets a new key; the epoch is that
// key's number. Earlier versions stay under the key of their time, so an owner
// keeps all of them.
//
// Keys that were opened cannot be read out of the browser again. Only sealing
// one for another person needs its bytes: they are made from the sealed form
// for that moment, and whoever asked for them overwrites them.

import { ALG_AES_256_GCM, epochOf, open, openText, seal, sealText } from './envelope'

const encoder = new TextEncoder()

const WORKSPACE_HKDF_INFO = 'avikeep-workspace-v1'

/** A document's key as the server stores it, sealed. */
export interface WireDocumentKey {
  document_id: string
  epoch: number
  alg: number
  wrapped_cek: string
}

/**
 * A new key for a document that is not in use yet. Everything is sealed under
 * it first; only when the server took it does the document go on under it. If
 * it was put to use before, a change that failed would leave this browser
 * writing with a key nobody else knows of.
 */
export interface NextKey {
  epoch: number
  /** Sealed under the account's key, to be stored. */
  wrapped: string
  /** The key itself, to seal it for the people who stay. To be overwritten. */
  bytes: Uint8Array
  sealTitle: (title: string) => Promise<string>
  /** Takes the text as it was opened, so that it stays the same to the letter. */
  sealBody: (json: string) => Promise<string>
  /** The document is written under it from now on. */
  use: () => void
}

/** The key documents' keys, tags and folder names are sealed under. */
export async function deriveWorkspaceKey(accountKeyRaw: Uint8Array): Promise<CryptoKey> {
  const material = await crypto.subtle.importKey('raw', accountKeyRaw as BufferSource, { name: 'HKDF' }, false, ['deriveKey'])
  return crypto.subtle.deriveKey(
    { name: 'HKDF', hash: 'SHA-256', salt: new Uint8Array(0) as BufferSource, info: encoder.encode(WORKSPACE_HKDF_INFO) as BufferSource },
    material, { name: 'AES-GCM', length: 256 }, false, ['encrypt', 'decrypt'],
  )
}

const usable = (raw: Uint8Array) =>
  crypto.subtle.importKey('raw', raw as BufferSource, { name: 'AES-GCM' }, false, ['encrypt', 'decrypt'])

interface Known { key: CryptoKey; wrapped?: string }

export class WorkspaceKeyring {
  /** document → epoch → key. */
  private readonly keys = new Map<string, Map<number, Known>>()

  constructor(private readonly workspaceKey: CryptoKey) {}

  // ── The keys ───────────────────────────────────────────────────────────────

  /**
   * Opens the keys of the account's own documents, as GET /workspace/keys
   * returns them. One that does not open costs that one document, not the
   * library.
   */
  async adoptKeys(wire: readonly WireDocumentKey[]): Promise<void> {
    await Promise.all(wire.map(async (k) => {
      if (k.alg !== ALG_AES_256_GCM || this.keys.get(k.document_id)?.get(k.epoch)?.wrapped === k.wrapped_cek) return
      try {
        const raw = await open(this.workspaceKey, 'cek', k.document_id, k.wrapped_cek)
        this.remember(k.document_id, k.epoch, { key: await usable(raw), wrapped: k.wrapped_cek })
        raw.fill(0)
      } catch { /* that document stays closed */ }
    }))
  }

  /** Takes the key somebody else sealed for this account. The caller overwrites `raw`. */
  async adoptRawKey(documentId: string, epoch: number, raw: Uint8Array): Promise<void> {
    this.remember(documentId, epoch, { key: await usable(raw) })
  }

  /** Makes the key after the newest one (the first one is number 0). */
  async nextKey(documentId: string): Promise<NextKey> {
    const epoch = this.currentEpoch(documentId) + 1
    const bytes = crypto.getRandomValues(new Uint8Array(32))
    const [wrapped, key] = await Promise.all([seal(this.workspaceKey, 'cek', documentId, epoch, bytes), usable(bytes)])
    return {
      epoch, wrapped, bytes,
      sealTitle: (title) => sealText(key, 'title', documentId, epoch, title),
      sealBody: (json) => sealText(key, 'body', documentId, epoch, json),
      use: () => this.remember(documentId, epoch, { key, wrapped }),
    }
  }

  /** Makes the first key of a new document, and returns it sealed. */
  async mintDocumentKey(documentId: string): Promise<string> {
    if (this.hasKey(documentId)) throw new Error('keyring: this document has a key')
    const first = await this.nextKey(documentId)
    first.bytes.fill(0)
    first.use()
    return first.wrapped
  }

  /**
   * The bytes of a document's newest key, to seal it for somebody else. Only
   * its owner can do this: whoever got the key from them holds no sealed form.
   */
  async exportContentKey(documentId: string): Promise<{ raw: Uint8Array; epoch: number }> {
    const epoch = this.currentEpoch(documentId)
    const wrapped = this.keys.get(documentId)?.get(epoch)?.wrapped
    if (wrapped === undefined) throw new Error('keyring: not the owner of this document')
    return { raw: await open(this.workspaceKey, 'cek', documentId, wrapped), epoch }
  }

  hasKey(documentId: string): boolean {
    return this.keys.has(documentId)
  }

  /** The number of the newest key; −1 for a document without one. */
  currentEpoch(documentId: string): number {
    return Math.max(-1, ...(this.keys.get(documentId)?.keys() ?? []))
  }

  /** Whether this sealed key is the document's newest one. */
  isNewest(documentId: string, wrapped: string): boolean {
    return this.keys.get(documentId)?.get(this.currentEpoch(documentId))?.wrapped === wrapped
  }

  private remember(documentId: string, epoch: number, known: Known): void {
    const all = this.keys.get(documentId) ?? new Map<number, Known>()
    all.set(epoch, known)
    this.keys.set(documentId, all)
  }

  /** What is written goes under the newest key: whoever lost access has the one before. */
  private toWrite(documentId: string): { key: CryptoKey; epoch: number } {
    const epoch = this.currentEpoch(documentId)
    const known = this.keys.get(documentId)?.get(epoch)
    if (!known) throw new Error(`keyring: no key for document ${documentId}`)
    return { key: known.key, epoch }
  }

  private toRead(documentId: string, blob: string): CryptoKey {
    const epoch = epochOf(blob)
    const known = this.keys.get(documentId)?.get(epoch)
    if (!known) throw new Error(`keyring: no key ${epoch} for document ${documentId}`)
    return known.key
  }

  // ── Under the document's own key ───────────────────────────────────────────

  async encryptTitle(documentId: string, title: string): Promise<string> {
    const { key, epoch } = this.toWrite(documentId)
    return sealText(key, 'title', documentId, epoch, title)
  }

  async decryptTitle(documentId: string, blob: string): Promise<string> {
    return openText(this.toRead(documentId, blob), 'title', documentId, blob)
  }

  encryptBody(documentId: string, model: unknown): Promise<string> {
    return this.sealBody(documentId, JSON.stringify(model))
  }

  /** The same for a text that is JSON already. */
  async sealBody(documentId: string, json: string): Promise<string> {
    const { key, epoch } = this.toWrite(documentId)
    return sealText(key, 'body', documentId, epoch, json)
  }

  /** The text as it was sealed, not read yet. */
  async openBody(documentId: string, blob: string): Promise<string> {
    return openText(this.toRead(documentId, blob), 'body', documentId, blob)
  }

  async decryptBody<T>(documentId: string, blob: string): Promise<T> {
    return JSON.parse(await this.openBody(documentId, blob)) as T
  }

  // ── Under the account's key ────────────────────────────────────────────────

  encryptTags(documentId: string, tags: string[]): Promise<string> {
    return sealText(this.workspaceKey, 'tags', documentId, 0, JSON.stringify(tags))
  }

  /** None when there are none or they do not open: the document is there all the same. */
  async decryptTags(documentId: string, blob: string | null | undefined): Promise<string[]> {
    if (!blob) return []
    try {
      const parsed: unknown = JSON.parse(await openText(this.workspaceKey, 'tags', documentId, blob))
      return Array.isArray(parsed) ? parsed.filter((t): t is string => typeof t === 'string') : []
    } catch {
      return []
    }
  }

  encryptFolderName(folderId: string, name: string): Promise<string> {
    return sealText(this.workspaceKey, 'folder', folderId, 0, name)
  }

  decryptFolderName(folderId: string, blob: string): Promise<string> {
    return openText(this.workspaceKey, 'folder', folderId, blob)
  }
}
