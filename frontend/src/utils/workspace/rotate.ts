// workspace/rotate.ts — what an owner does with a document's key.
//
// Taking somebody's access away stops the server from handing them the
// document. The key they had they may still have, and everything written later
// would be under the same one. So the document gets a new key: it is sealed
// again under it, and the key is sealed for everybody who stays. What the other
// person read before, nobody can take back from them.
//
// The server does all of it at once or nothing.

import { identityApi, workspaceApi } from '../../api'
import type { GrantRecipientWire } from '../../api'
import { RateGate, paced } from '../../services/gate'
import { refusalOf } from '../refusal'
import { PRINCIPAL_USER, createGrant } from './grant'
import type { Identity } from './identity'
import type { WorkspaceKeyring } from './keyring'
import type { KnownKeys } from './pins'

/** Somebody who keeps their access, with the key to seal for them. */
export interface StayingPerson { id: string; role: number; publicKEM: string }

/** Below what the server takes from one person (identity.lookup). */
const lookups = new RateGate(5)

/**
 * Notes the keys of people who have access and were never looked up: they came
 * through an invitation link. This is their first contact like any other
 * (pins.ts), and it happens now, not when somebody has to be shut out: the keys
 * the server names in that moment are the last ones to rely on.
 */
export async function meet(known: KnownKeys, access: readonly GrantRecipientWire[]): Promise<void> {
  for (const { recipient_id: id } of access) {
    if (known.of(id)) continue
    try {
      const { data } = await paced(lookups, () => identityApi.lookupByAccountId(id))
      if (data.user_id === id) await known.check(id, { publicKEM: data.public_kem, publicSig: data.public_sig })
    } catch { /* suspended, or no answer: whoStays names them */ }
  }
}

/** Who stays when `without` loses access, and whose keys are not known, so that nothing can be sealed for them. */
export function whoStays(
  known: KnownKeys, access: readonly GrantRecipientWire[], without: string | null,
): { stay: StayingPerson[]; unknown: GrantRecipientWire[] } {
  const stay: StayingPerson[] = []
  const unknown: GrantRecipientWire[] = []
  for (const g of access) {
    if (g.recipient_id === without) continue
    const keys = known.of(g.recipient_id)
    if (keys) stay.push({ id: g.recipient_id, role: g.role, publicKEM: keys.publicKEM })
    else unknown.push(g)
  }
  return { stay, unknown }
}

/** Fetches the keys of one's own documents again. */
export const newestKeys = async (keyring: WorkspaceKeyring) => { await keyring.adoptKeys((await workspaceApi.keys()).data.keys) }

/**
 * Runs something that needs a document's newest key. When another tab or device
 * gave it a new one meanwhile, the key is fetched and it runs once more.
 */
export async function withNewestKey<T>(fetchKeys: () => Promise<void>, run: () => Promise<T>): Promise<T> {
  try {
    return await run()
  } catch (err) {
    if (refusalOf(err).code !== 'EPOCH_STALE') throw err
    await fetchKeys()
    return run()
  }
}

/** The document's key, sealed for one person and signed. */
async function sealedFor(documentId: string, epoch: number, key: Uint8Array, identity: Identity, senderId: string, person: StayingPerson) {
  const m = await createGrant(
    { documentId, epoch, senderId, recipientId: person.id, role: person.role, principalType: PRINCIPAL_USER },
    key, person.publicKEM, identity.privateSig,
  )
  return { role: person.role, ephemeral_pub: m.ephemeralPub, wrapped_cek: m.wrappedCEK, signature: m.signature }
}

/** How often somebody else may save while the text is being sealed again. */
const TRIES = 5

/**
 * Gives a document a new key that only these people get. An empty list ends all
 * sharing. The keyring takes the key up once the server has it, and not before.
 */
export async function rotateDocumentKey(
  doc: { id: string; title: string }, keyring: WorkspaceKeyring, identity: Identity, senderId: string,
  stay: readonly StayingPerson[], signal?: AbortSignal,
): Promise<{ epoch: number }> {
  const next = await keyring.nextKey(doc.id)
  try {
    const title_enc = await next.sealTitle(doc.title)
    const grants = await Promise.all(stay.map(async (person) =>
      ({ recipient_id: person.id, ...await sealedFor(doc.id, next.epoch, next.bytes, identity, senderId, person) })))
    for (let tries = 1; ; tries++) {
      const { data: text } = await workspaceApi.getContent(doc.id, signal)
      const content = await next.sealBody(await keyring.openBody(doc.id, text.content))
      try {
        await workspaceApi.rotate(doc.id, { epoch: next.epoch, revision: text.revision, wrapped_cek: next.wrapped, title_enc, content, grants }, signal)
        next.use()
        return { epoch: next.epoch }
      } catch (err) {
        const why = refusalOf(err)
        // Somebody saved while this was sealed: once more, with their text.
        if (why.code === 'REVISION_CONFLICT' && tries < TRIES) continue
        // No answer says nothing about whether it arrived. The key does: the
        // one that was made here is stored, or it is not.
        if (why.code === 'EPOCH_STALE' || !why.status || why.status >= 502) await newestKeys(keyring).catch(() => {})
        if (why.code !== 'EPOCH_STALE' && keyring.isNewest(doc.id, next.wrapped)) return { epoch: next.epoch }
        throw err
      }
    }
  } finally {
    next.bytes.fill(0)
  }
}

/**
 * Changes what somebody may do. The role is inside what is sealed and signed,
 * so the key is sealed for them once more.
 */
export function changeGrantRole(
  documentId: string, keyring: WorkspaceKeyring, identity: Identity, senderId: string, person: StayingPerson,
): Promise<void> {
  return withNewestKey(() => newestKeys(keyring), async () => {
    const { raw, epoch } = await keyring.exportContentKey(documentId)
    try {
      await workspaceApi.replaceGrant(documentId, person.id, { epoch, ...await sealedFor(documentId, epoch, raw, identity, senderId, person) })
    } finally {
      raw.fill(0)
    }
  })
}

/** Shares a document with somebody whose keys were compared. */
export function shareDocument(
  documentId: string, keyring: WorkspaceKeyring, identity: Identity, senderId: string, person: StayingPerson,
): Promise<void> {
  return withNewestKey(() => newestKeys(keyring), async () => {
    const { raw, epoch } = await keyring.exportContentKey(documentId)
    try {
      await workspaceApi.createGrant(documentId, { recipient_id: person.id, epoch, ...await sealedFor(documentId, epoch, raw, identity, senderId, person) })
    } finally {
      raw.fill(0)
    }
  })
}
