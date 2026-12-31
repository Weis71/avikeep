// workspace/shared.ts — opening what others shared.
//
// The order is what makes this safe. For each document:
//   1. decide which signing key counts as the owner's: the one that was noted
//      when they were first seen (pins.ts), not the one that came along, since
//      whoever could forge a share could send a fitting key with it;
//   2. check the signature with it;
//   3. only then open the document's key, and with it the title.
// When an owner's keys are others than before, nothing is opened until somebody
// decided: "they started over" and "somebody is in between" look the same.
//
// A document that came through an invitation link is different: the key was in
// the link, and whoever used it sealed and signed it again for themselves
// (invite.ts). So their own signature has to be on it.

import type { SharedDocumentWire } from '../../api'
import { safetyNumberOf } from './fingerprint'
import type { PublicKeys } from './fingerprint'
import { openGrant } from './grant'
import type { Identity } from './identity'
import type { WorkspaceKeyring } from './keyring'
import type { KnownKeys } from './pins'
import type { WorkspaceKind } from './provider'

/** What is known about who sent a document. */
export type SenderTrust =
  /** The first documents from this person; their keys are noted now. */
  | 'first-seen'
  | 'known'
  /** Their keys are others than noted. Not opened: somebody has to decide. */
  | 'changed'
  /** The signature is not theirs. Not opened. */
  | 'unverified'

export interface SharedDoc {
  documentId: string
  kind: WorkspaceKind
  /** Empty when it could not be opened. */
  title: string
  sizeBytes: number
  updatedAt: string
  senderId: string
  senderName: string
  senderEmail: string
  /** The number both people see (fingerprint.ts); "" when the owner's keys were never noted. */
  safetyNumber: string
  trust: SenderTrust
  /** For `changed`: the keys the server names now, and the ones noted before (null when that note is gone). */
  change?: { offered: PublicKeys; before: PublicKeys | null }
  /** Accepted by this person; the server hands out the text only after that. */
  accepted: boolean
  role: number
  sharedAt: string
  /** False: the title is missing and the text stays closed. */
  readable: boolean
  editMode?: 'e2ee' | 'collaborative'
}

/**
 * Opens what can be opened, and takes the keys into the keyring. One document
 * that does not check out is listed as such; it never hides the others.
 */
export async function loadSharedDocuments(
  identity: Identity, known: KnownKeys, keyring: WorkspaceKeyring, wire: readonly SharedDocumentWire[],
): Promise<SharedDoc[]> {
  const all: SharedDoc[] = []
  /** Two documents from somebody new are both the first ones. */
  const firstSeen = new Set<string>()
  for (const item of wire) {
    const g = item.grant
    const doc: SharedDoc = {
      documentId: g.document_id,
      kind: item.kind,
      title: '',
      sizeBytes: item.size_bytes,
      updatedAt: item.updated_at,
      senderId: item.owner_id,
      senderName: item.owner_name,
      senderEmail: item.owner_email,
      safetyNumber: '',
      trust: 'unverified',
      accepted: !!g.accepted_at,
      role: g.role,
      sharedAt: g.created_at,
      readable: false,
      editMode: item.edit_mode,
    }
    all.push(doc)

    let raw: Uint8Array | null = null
    try {
      let signer: string
      if (g.sender_id === g.recipient_id) { // it came through a link
        signer = identity.publicSig
        const owner = known.of(item.owner_id)
        if (owner) doc.safetyNumber = await safetyNumberOf(identity, owner)
      } else {
        // Only an owner shares: a share that somebody else signed is none.
        if (g.sender_id !== item.owner_id) continue
        const offered = { publicKEM: item.sender_public_kem, publicSig: item.sender_public_sig }
        signer = offered.publicSig
        doc.safetyNumber = await safetyNumberOf(identity, offered)
        const verdict = await known.check(g.sender_id, offered)
        if (verdict.status === 'changed') {
          doc.trust = 'changed'
          doc.change = { offered, before: verdict.before }
          continue
        }
        if (verdict.status === 'new') firstSeen.add(g.sender_id)
      }
      raw = await openGrant(
        { documentId: g.document_id, epoch: g.epoch, senderId: g.sender_id, recipientId: g.recipient_id, role: g.role, principalType: g.principal_type },
        { ephemeralPub: g.ephemeral_pub, wrappedCEK: g.wrapped_cek, signature: g.signature },
        identity.privateKEM, identity.publicKEM, signer,
      )
      await keyring.adoptRawKey(g.document_id, g.epoch, raw)
      doc.trust = firstSeen.has(g.sender_id) ? 'first-seen' : 'known'
      doc.readable = true
      doc.title = await keyring.decryptTitle(g.document_id, item.title_enc).catch(() => '')
    } catch {
      doc.trust = 'unverified'
    } finally {
      raw?.fill(0)
    }
  }
  return all
}
