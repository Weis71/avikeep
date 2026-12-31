// workspace/invite.ts — sharing with somebody who has no keys yet.
//
// A share is sealed with the other person's public key. Somebody new has none,
// so the inviter makes a pair for them: the document's key is sealed for its
// public half, like for any person, and the private half goes into the link,
// behind the #. That part of an address is never sent to a server.
//
// The invitation's id stands in for the person in what is sealed and signed, so
// the key material fits this one invitation and no other.
//
// The link also carries the fingerprint of the inviter's own keys. So whoever
// uses it does not have to believe the server about who invited them.
//
// Whoever has the link and can sign in with the address it is for can open the
// document. The server lets an invitation be used once, and not after a week or
// after it was withdrawn. When it is used, the key is sealed again at once, for
// the person's own keys: nothing depends on the link after that.

import { invitationApi, workspaceApi } from '../../api'
import { bytesEqual, fromBase64, toBase64 } from './bytes'
import { fingerprintOf } from './fingerprint'
import { PRINCIPAL_USER, createGrant, openGrant } from './grant'
import type { Identity } from './identity'
import type { WorkspaceKeyring } from './keyring'
import type { KnownKeys } from './pins'
import { newestKeys, withNewestKey } from './rotate'

const KEM_PARAMS = { name: 'ECDH', namedCurve: 'P-256' } as const

const toLink = (bytes: Uint8Array) => toBase64(bytes).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '')
const fromLink = (text: string) => fromBase64(text.replace(/-/g, '+').replace(/_/g, '/') + '='.repeat((4 - (text.length % 4)) % 4))

/** The fingerprint as bytes: sixteen, instead of 39 characters. */
async function fingerprintBytes(keys: { publicKEM: string; publicSig: string }): Promise<Uint8Array> {
  const hex = (await fingerprintOf(keys)).replace(/ /g, '')
  return Uint8Array.from({ length: hex.length / 2 }, (_, i) => parseInt(hex.slice(i * 2, i * 2 + 2), 16))
}

/** Why a link cannot be used, when it is not the server that says so. */
export class InvitationLinkError extends Error {
  /**
   * damaged: the part behind the # is missing or cut off.
   * keys: the server names other keys for the inviter than the link does, or
   * than were noted before.
   */
  constructor(readonly why: 'damaged' | 'keys') {
    super(`invitation: ${why}`)
    this.name = 'InvitationLinkError'
  }
}

/** Invites an address, and returns the link. It exists only here: the server never sees all of it. */
export function inviteToDocument(
  documentId: string, keyring: WorkspaceKeyring, inviter: Identity, inviterId: string, email: string, role: number,
): Promise<string> {
  return withNewestKey(() => newestKeys(keyring), async () => {
    const id = crypto.randomUUID()
    const pair = await crypto.subtle.generateKey(KEM_PARAMS, true, ['deriveBits'])
    const recipientPub = toBase64(new Uint8Array(await crypto.subtle.exportKey('spki', pair.publicKey)))
    const { raw, epoch } = await keyring.exportContentKey(documentId)
    try {
      const m = await createGrant(
        { documentId, epoch, senderId: inviterId, recipientId: id, role, principalType: PRINCIPAL_USER },
        raw, recipientPub, inviter.privateSig,
      )
      await workspaceApi.createInvitation(documentId, {
        id, email, epoch, role, recipient_pub: recipientPub, ephemeral_pub: m.ephemeralPub, wrapped_cek: m.wrappedCEK, signature: m.signature,
      })
    } finally {
      raw.fill(0)
    }
    const secret = new Uint8Array(await crypto.subtle.exportKey('pkcs8', pair.privateKey))
    const link = `${window.location.origin}/i/${id}#${toLink(secret)}.${toLink(await fingerprintBytes(inviter))}`
    secret.fill(0)
    return link
  })
}

/**
 * Uses an invitation: checks who it is from, opens the document's key with the
 * one in the link, seals it for the person's own keys and hands that in.
 * Returns the document's id.
 */
export async function claimInvitation(
  invitationId: string, secret: string, me: Identity, myId: string, known: KnownKeys,
): Promise<string> {
  const [privateText, fingerprint] = secret.split('.')
  let standIn: CryptoKey
  let inviterPrint: Uint8Array
  try {
    inviterPrint = fromLink(fingerprint)
    const bytes = fromLink(privateText)
    standIn = await crypto.subtle.importKey('pkcs8', bytes as BufferSource, KEM_PARAMS, false, ['deriveBits'])
    bytes.fill(0)
  } catch {
    throw new InvitationLinkError('damaged')
  }

  const { data: m } = await invitationApi.material(invitationId)
  const inviter = { publicKEM: m.inviter_public_kem, publicSig: m.inviter_public_sig }
  if (!bytesEqual(await fingerprintBytes(inviter), inviterPrint)) throw new InvitationLinkError('keys')
  if ((await known.check(m.inviter_id, inviter)).status === 'changed') throw new InvitationLinkError('keys')

  const raw = await openGrant(
    { documentId: m.document_id, epoch: m.epoch, senderId: m.inviter_id, recipientId: m.id, role: m.role, principalType: PRINCIPAL_USER },
    { ephemeralPub: m.ephemeral_pub, wrappedCEK: m.wrapped_cek, signature: m.signature },
    standIn, m.recipient_pub, inviter.publicSig,
  )
  try {
    // Sealed and signed by oneself, for oneself: that is what it is. The
    // inviter's signature was checked just now.
    const own = await createGrant(
      { documentId: m.document_id, epoch: m.epoch, senderId: myId, recipientId: myId, role: m.role, principalType: PRINCIPAL_USER },
      raw, me.publicKEM, me.privateSig, { allowSelfIssued: true },
    )
    const { data } = await invitationApi.claim(invitationId, { ephemeral_pub: own.ephemeralPub, wrapped_cek: own.wrappedCEK, signature: own.signature })
    return data.document_id
  } finally {
    raw.fill(0)
  }
}
