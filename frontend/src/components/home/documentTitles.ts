// components/home/documentTitles.ts — Workspace titles for Home and the search bar.
//
// Titles are end-to-end encrypted. They are decrypted here, in this browser,
// with the keyring the Workspace uses (components/workspace/library.ts); the
// server only ever returns ciphertext. Nothing decrypted is written
// to storage: the list lives in this module's memory for a short while so Home
// and the search bar, opened one after the other, do not decrypt it twice.
//
// The cache (titleCache.ts) is keyed by user id, so a different account signing
// in to the same tab can never be shown the previous account's titles.

import { workspaceApi } from '../../api'
import { onDocumentsChanged } from '../../services/documentChanges'
import { WorkspaceKeyring, deriveWorkspaceKey } from '../../utils/workspace/keyring'
import { createTitleCache } from './titleCache'

export interface DocSummary {
  id: string
  kind: 'document' | 'spreadsheet' | 'presentation'
  /** '' when the title failed to decrypt or the document was never named. */
  title: string
  starred: boolean
  status: string
  /** Last opened by its owner, else last changed: "continue editing" order. */
  touchedAt: string
}

const MAX_AGE_MS = 30_000

const titles = createTitleCache<DocSummary[]>(MAX_AGE_MS)

/**
 * Drops the cached titles. The Workspace calls it whenever its list changes and
 * when it closes (titles were created, renamed or deleted there), and the app's
 * frame when it goes (sign-out), so no decrypted title outlives the signed-in
 * screen.
 */
export function forgetDocumentTitles(): void {
  titles.forget()
}

// Before anybody else who listens asks for them again.
onDocumentsChanged(forgetDocumentTitles)

export function loadDocumentTitles(
  userId: string,
  getAccountKey: () => Uint8Array | null,
): Promise<DocSummary[]> {
  return titles.load(userId, async () => {
    const master = getAccountKey()
    // No key in memory (a session restored without it): nothing can be read.
    if (!master) throw new Error('locked')
    const ring = new WorkspaceKeyring(await deriveWorkspaceKey(master))
    const [{ data }, { data: keyData }] = await Promise.all([workspaceApi.list(), workspaceApi.keys()])
    await ring.adoptKeys(keyData.keys)
    const docs: DocSummary[] = await Promise.all(
      data.documents.map(async (d) => ({
        id: d.id,
        kind: d.kind,
        title: await ring.decryptTitle(d.id, d.title_enc).catch(() => ''),
        starred: d.starred,
        status: d.status,
        touchedAt: d.opened_at && Date.parse(d.opened_at) > Date.parse(d.updated_at) ? d.opened_at : d.updated_at,
      })),
    )
    docs.sort((a, b) => Date.parse(b.touchedAt) - Date.parse(a.touchedAt))
    return docs
  })
}
