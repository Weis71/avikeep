// workspace/grant.ts — sealing one document's key to one other account.
//
// A grant is the whole of sharing. Everything else in this feature is routing
// and user interface; this file is the part that has to be right.
//
// THE CONSTRUCTION
// ────────────────
// Ephemeral-static ECDH, the same shape as HPKE Base mode with
// DHKEM(P-256, HKDF-SHA256) and AES-256-GCM, plus a detached signature:
//
//   1. The sender mints a THROWAWAY P-256 keypair for this one grant.
//   2. Z = ECDH(ephemeral private, recipient's long-term public key).
//   3. A wrapping key is derived from Z with HKDF, using an info string that
//      pins down the document, the epoch, and BOTH public keys.
//   4. The document's content key is sealed under that wrapping key, with the
//      role and both account ids as additional authenticated data.
//   5. The sender signs a canonical transcript of the entire grant.
//
// This is not wire-compatible with RFC 9180 and does not claim to be — WebCrypto
// has no HPKE — but the key schedule follows the same discipline: the derived
// key is a function of the shared secret AND the full context, so a grant
// cannot be replayed into a different context and still decrypt.
//
// A fresh ephemeral pair per grant matters. Reuse it and two grants from the
// same sender to the same recipient share key material, which turns one
// compromised wrapping key into a compromise of every document ever sent that
// way.
//
// WHY BOTH A SIGNATURE AND AEAD BINDING
// ─────────────────────────────────────
// The role, sender and recipient appear in TWO places: the AEAD's additional
// data and the signed transcript. That is deliberate redundancy, not an
// oversight.
//
//   • The AEAD binding means a server that edits the stored `role` column
//     breaks decryption outright. Even a client that never checked a signature
//     cannot be tricked into thinking a viewer grant was an editor grant.
//   • The signature means the recipient can attribute the grant. Without it the
//     server could mint a grant to itself-as-Alice; with it, "Alice shared this
//     with you" is a claim the recipient verifies rather than one the server
//     asserts.
//
// Neither alone is enough, and role is signed today even though only `viewer`
// is accepted — so that when editor access ships, it ships attested rather than
// retrofitted onto grants that never covered it.
//
// WHAT THIS FILE DOES NOT SOLVE
// ─────────────────────────────
// Key substitution. Every grant here is sealed to a public key the SERVER
// supplied, so a server willing to lie about a peer's key reads everything sent
// to that peer, and no signature notices — because it would be verifying
// against a key from the same liar. That is `pins.ts`'s job, and it is the
// reason a share cannot be created in this app without a pin check first.

import {
  concatBytes, fromBase64, toBase64, u16Prefixed, uuidBytes,
} from './bytes'

const encoder = new TextEncoder()

/** Mirrors the `alg` column on workspace_document_grants. */
export const GRANT_ALG_ECDH_P256 = 1

/** Mirrors `role`. Only VIEWER is accepted today; EDITOR is reserved. */
export const ROLE_VIEWER = 1
export const ROLE_EDITOR = 2

/** Mirrors `principal_type`. GROUP is reserved for folder/team sharing. */
export const PRINCIPAL_USER = 1
export const PRINCIPAL_GROUP = 2

const KEM_PARAMS = { name: 'ECDH', namedCurve: 'P-256' } as const
const SIG_PARAMS = { name: 'ECDSA', namedCurve: 'P-256' } as const
const SIG_ALGORITHM = { name: 'ECDSA', hash: 'SHA-256' } as const

const IV_LENGTH = 12
const WRAP_PREFIX = 'g1.'

// Three distinct domain strings. A byte sequence built for one of these can
// never be valid for another, which is what stops a key-schedule input from
// being reinterpreted as a signature transcript or vice versa.
const KDF_SALT = encoder.encode('avikeep-grant-kem-v1')
const KDF_LABEL = encoder.encode('avikeep-grant-schedule-v1')
const AAD_LABEL = encoder.encode('avikeep-grant-cek-v1')
const SIG_LABEL = encoder.encode('avikeep-grant-sig-v1')

const GRANT_VERSION = 1

/** Everything about a grant except the key material itself. */
export interface GrantContext {
  documentId: string
  /** Which generation of the document key this grant carries. */
  epoch: number
  senderId: string
  recipientId: string
  /** ROLE_VIEWER today. */
  role: number
  /** PRINCIPAL_USER today. */
  principalType: number
}

export interface CreateGrantOptions {
  /**
   * Permits a grant whose sender and recipient are the same account.
   *
   * There is exactly one legitimate reason to want that: claiming an
   * invitation. The claimer holds a document key that was sealed to a
   * throwaway identity carried in a URL, and re-seals it to their own account
   * so their access no longer depends on that link — see invite.ts.
   *
   * Everywhere else, sender === recipient means the caller has confused two
   * ids, which is why the check exists at all and why it stays on by default.
   * It is not a security boundary — signing a key to yourself gives you
   * nothing you did not already have — so making it opt-in costs nothing.
   */
  allowSelfIssued?: boolean
}

/** The three opaque values the server stores and routes. */
export interface GrantMaterial {
  /** SPKI, base64. The sender's throwaway public key for this grant. */
  ephemeralPub: string
  /** "g1." + base64(iv ‖ AES-256-GCM). */
  wrappedCEK: string
  /** base64 ECDSA P-256 / SHA-256 signature over the grant transcript. */
  signature: string
}

// ── Canonical byte encodings ─────────────────────────────────────────────────

/** version ‖ alg ‖ principalType ‖ role — the four one-byte fields, in order. */
function fixedFields(ctx: GrantContext): Uint8Array {
  return new Uint8Array([GRANT_VERSION, GRANT_ALG_ECDH_P256, ctx.principalType, ctx.role])
}

/** documentId(16) ‖ epoch(2) ‖ senderId(16) ‖ recipientId(16). */
function identifiers(ctx: GrantContext): Uint8Array {
  return concatBytes(
    uuidBytes(ctx.documentId),
    new Uint8Array([(ctx.epoch >> 8) & 0xff, ctx.epoch & 0xff]),
    uuidBytes(ctx.senderId),
    uuidBytes(ctx.recipientId),
  )
}

/**
 * The HKDF info. Binds the derived wrapping key to this document, this epoch,
 * this ephemeral key and this recipient — so the same shared secret can never
 * produce the same wrapping key in a different context.
 *
 * Sender and recipient ids are deliberately NOT here: the recipient's identity
 * is already pinned down by their public key, and the sender's is covered by
 * the signature. Both DO appear in the AEAD's additional data below.
 */
function keyScheduleInfo(ctx: GrantContext, pkE: Uint8Array, pkR: Uint8Array): Uint8Array {
  return concatBytes(
    KDF_LABEL, new Uint8Array([0x00]),
    new Uint8Array([GRANT_VERSION, GRANT_ALG_ECDH_P256]),
    uuidBytes(ctx.documentId),
    new Uint8Array([(ctx.epoch >> 8) & 0xff, ctx.epoch & 0xff]),
    u16Prefixed(pkE),
    u16Prefixed(pkR),
  )
}

/** AEAD additional data: what this grant is FOR and WHO it is between. */
function wrapAad(ctx: GrantContext): Uint8Array {
  return concatBytes(AAD_LABEL, new Uint8Array([0x00]), fixedFields(ctx), identifiers(ctx))
}

/**
 * The exact bytes that get signed.
 *
 * Every variable-length field is length-prefixed. Without that, two different
 * field splits can serialise to the same bytes and one signature would attest
 * to both readings — a classic canonicalisation bug.
 */
function signatureTranscript(
  ctx: GrantContext, pkE: Uint8Array, pkR: Uint8Array, wrapped: Uint8Array,
): Uint8Array {
  return concatBytes(
    SIG_LABEL, new Uint8Array([0x00]),
    fixedFields(ctx),
    identifiers(ctx),
    u16Prefixed(pkE),
    u16Prefixed(pkR),
    u16Prefixed(wrapped),
  )
}

// ── Key schedule ─────────────────────────────────────────────────────────────

async function deriveWrappingKey(
  privateKey: CryptoKey, publicKey: CryptoKey,
  ctx: GrantContext, pkE: Uint8Array, pkR: Uint8Array,
): Promise<CryptoKey> {
  // The P-256 x-coordinate. Raw DH output is never used as a key directly —
  // it is not uniformly distributed, which is the entire reason HKDF exists.
  const shared = new Uint8Array(
    await crypto.subtle.deriveBits({ name: 'ECDH', public: publicKey }, privateKey, 256),
  )
  const material = await crypto.subtle.importKey('raw', shared as BufferSource, { name: 'HKDF' }, false, ['deriveKey'])
  shared.fill(0)
  return crypto.subtle.deriveKey(
    {
      name: 'HKDF',
      hash: 'SHA-256',
      salt: KDF_SALT as BufferSource,
      info: keyScheduleInfo(ctx, pkE, pkR) as BufferSource,
    },
    material,
    { name: 'AES-GCM', length: 256 },
    false,
    ['encrypt', 'decrypt'],
  )
}

// ── Create ───────────────────────────────────────────────────────────────────

/**
 * Seals `contentKey` so that the holder of `recipientPublicKEM` — and nobody
 * else, including this server — can recover it.
 *
 * `contentKey` is raw bytes rather than a CryptoKey on purpose: wrapping a key
 * requires its bytes, and taking them explicitly keeps the caller responsible
 * for how briefly they exist. See WorkspaceKeyring.exportContentKey, which
 * unwraps a fresh copy for exactly this call rather than keeping an extractable
 * key cached.
 */
export async function createGrant(
  ctx: GrantContext,
  contentKey: Uint8Array,
  recipientPublicKEM: string,
  senderPrivateSig: CryptoKey,
  options?: CreateGrantOptions,
): Promise<GrantMaterial> {
  // Sharing with yourself is a mistake everywhere except one place, so the
  // guard stays on by default and the exception has to ask for it by name.
  if (ctx.senderId === ctx.recipientId && !options?.allowSelfIssued) {
    throw new Error('grant: cannot share with yourself')
  }
  const pkRBytes = fromBase64(recipientPublicKEM)
  const recipientKey = await crypto.subtle.importKey('spki', pkRBytes as BufferSource, KEM_PARAMS, false, [])

  const ephemeral = await crypto.subtle.generateKey(KEM_PARAMS, true, ['deriveBits'])
  const pkEBytes = new Uint8Array(await crypto.subtle.exportKey('spki', ephemeral.publicKey))

  const wrappingKey = await deriveWrappingKey(ephemeral.privateKey, recipientKey, ctx, pkEBytes, pkRBytes)

  const iv = crypto.getRandomValues(new Uint8Array(IV_LENGTH))
  const sealed = new Uint8Array(
    await crypto.subtle.encrypt(
      { name: 'AES-GCM', iv: iv as BufferSource, additionalData: wrapAad(ctx) as BufferSource },
      wrappingKey,
      contentKey as BufferSource,
    ),
  )
  const wrapped = concatBytes(iv, sealed)

  const signature = new Uint8Array(
    await crypto.subtle.sign(
      SIG_ALGORITHM, senderPrivateSig,
      signatureTranscript(ctx, pkEBytes, pkRBytes, wrapped) as BufferSource,
    ),
  )

  return {
    ephemeralPub: toBase64(pkEBytes),
    wrappedCEK: WRAP_PREFIX + toBase64(wrapped),
    signature: toBase64(signature),
  }
}

// ── Open ─────────────────────────────────────────────────────────────────────

export class GrantVerificationError extends Error {
  constructor(message: string) {
    super(message)
    this.name = 'GrantVerificationError'
  }
}

/**
 * Recovers the document's content key from a grant, after verifying that the
 * claimed sender really signed it.
 *
 * `recipientPublicKEM` MUST be the recipient's own published key, taken from
 * their own identity — never a copy handed back by the server alongside the
 * grant. It goes into the key schedule and the transcript, so using the
 * server's copy would let the server pick both sides of the check.
 *
 * `senderPublicSig` must have been through the pin check first. Verifying a
 * signature against a key the same server just supplied proves only that the
 * server can sign its own messages.
 *
 * Returns raw key bytes. The caller owns zeroing them.
 */
export async function openGrant(
  ctx: GrantContext,
  material: GrantMaterial,
  recipientPrivateKEM: CryptoKey,
  recipientPublicKEM: string,
  senderPublicSig: string,
): Promise<Uint8Array> {
  if (!material.wrappedCEK.startsWith(WRAP_PREFIX)) {
    throw new GrantVerificationError('grant: unrecognised wrapping format')
  }
  const pkEBytes = fromBase64(material.ephemeralPub)
  const pkRBytes = fromBase64(recipientPublicKEM)
  const wrapped = fromBase64(material.wrappedCEK.slice(WRAP_PREFIX.length))
  if (wrapped.length <= IV_LENGTH) {
    throw new GrantVerificationError('grant: truncated key material')
  }

  // Verify BEFORE decrypting. Decrypting first would mean doing work on behalf
  // of an unauthenticated party, and — more importantly — it would make it
  // possible to write a code path that uses the key and only checks the
  // signature afterwards.
  const verifyKey = await crypto.subtle.importKey(
    'spki', fromBase64(senderPublicSig) as BufferSource, SIG_PARAMS, false, ['verify'],
  )
  const ok = await crypto.subtle.verify(
    SIG_ALGORITHM, verifyKey, fromBase64(material.signature) as BufferSource,
    signatureTranscript(ctx, pkEBytes, pkRBytes, wrapped) as BufferSource,
  )
  if (!ok) {
    throw new GrantVerificationError('grant: signature does not match the claimed sender')
  }

  const ephemeralKey = await crypto.subtle.importKey('spki', pkEBytes as BufferSource, KEM_PARAMS, false, [])
  const wrappingKey = await deriveWrappingKey(recipientPrivateKEM, ephemeralKey, ctx, pkEBytes, pkRBytes)

  try {
    const raw = await crypto.subtle.decrypt(
      {
        name: 'AES-GCM',
        iv: wrapped.subarray(0, IV_LENGTH) as BufferSource,
        additionalData: wrapAad(ctx) as BufferSource,
      },
      wrappingKey,
      wrapped.subarray(IV_LENGTH) as BufferSource,
    )
    return new Uint8Array(raw)
  } catch {
    // Reaching here with a valid signature means the stored row disagrees with
    // what was signed — a tampered role, epoch or recipient id.
    throw new GrantVerificationError('grant: key material does not match the signed context')
  }
}
