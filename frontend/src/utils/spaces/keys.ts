// spaces/keys.ts — the keys of confidential spaces.
//
// Everybody who opens their Vault for this the first time gets two key pairs
// (P-256): one that others seal space keys for, one that signs. The private
// halves are sealed under the Vault's key, together with the public ones, so a
// server that lists other public keys for somebody is caught by that person's
// own browser.
//
// A space has 32 random bytes as its key, new ones (another epoch) whenever
// somebody is taken out. They are never used directly: one key made of them
// seals names, descriptions and notes, and a second value, the check, stands in
// the signed log. So nobody can be handed another key than the others use,
// whoever sealed it for them.
import type { VaultIdentityWire } from '../../api/vault'
import { concatBytes, fromBase64, toBase64, toHex } from '../workspace/bytes'
import { openVaultBytes, sealVaultBytes, wipe } from '../vaultCrypto'
import { identityText, isIdentity, publicKey, sign, type PublicIdentity } from './texts'

const encoder = new TextEncoder()
const decoder = new TextDecoder()

const PREFIX = 'x1.'
const POINT = 65
const NONCE = 12
const KEY = 32
const TAG = 16
/** What precedes the point in the SPKI form of a P-256 key. */
const SPKI_HEAD = 26

async function hkdf(secret: Uint8Array, salt: Uint8Array, info: string): Promise<Uint8Array> {
  const material = await crypto.subtle.importKey('raw', secret as BufferSource, 'HKDF', false, ['deriveBits'])
  return new Uint8Array(await crypto.subtle.deriveBits(
    { name: 'HKDF', hash: 'SHA-256', salt: salt as BufferSource, info: encoder.encode(info) }, material, 256,
  ))
}

const aesKey = (raw: Uint8Array, uses: KeyUsage[]) => crypto.subtle.importKey('raw', raw as BufferSource, 'AES-GCM', false, uses)

// ── A person's own keys ─────────────────────────────────────────────────────

export interface VaultIdentity extends PublicIdentity { privateKEM: CryptoKey; privateSig: CryptoKey }

/** The server lists other public keys for this person than their own. */
export class VaultIdentityReplacedError extends Error {
  constructor() {
    super('confidential spaces: the server lists keys for this account that are not its own')
    this.name = 'VaultIdentityReplacedError'
  }
}

/** What is sealed: the private halves (PKCS #8) and the public ones (SPKI). */
interface Bundle { kem: string; sig: string; publicKEM: string; publicSig: string }

const identityAAD = (userId: string) => encoder.encode(`avikeep-vault-identity-v1|${userId}`)

export async function newVaultIdentity(vaultKey: CryptoKey, user: string): Promise<Omit<VaultIdentityWire, 'created_at'>> {
  const [kem, sig] = await Promise.all([
    crypto.subtle.generateKey({ name: 'ECDH', namedCurve: 'P-256' }, true, ['deriveBits']),
    crypto.subtle.generateKey({ name: 'ECDSA', namedCurve: 'P-256' }, true, ['sign', 'verify']),
  ])
  const text = async (form: 'spki' | 'pkcs8', key: CryptoKey) => toBase64(new Uint8Array(await crypto.subtle.exportKey(form, key)))
  const bundle: Bundle = {
    kem: await text('pkcs8', kem.privateKey), sig: await text('pkcs8', sig.privateKey),
    publicKEM: await text('spki', kem.publicKey), publicSig: await text('spki', sig.publicKey),
  }
  return {
    public_kem: bundle.publicKEM,
    public_sig: bundle.publicSig,
    proof: await sign(sig.privateKey, identityText({ user, kem: bundle.publicKEM, sig: bundle.publicSig })),
    private_enc: await sealVaultBytes(vaultKey, identityAAD(user), encoder.encode(JSON.stringify(bundle))),
  }
}

export async function openVaultIdentity(vaultKey: CryptoKey, user: string, stored: VaultIdentityWire): Promise<VaultIdentity> {
  const raw = await openVaultBytes(vaultKey, identityAAD(user), stored.private_enc)
  const own = JSON.parse(decoder.decode(raw)) as Bundle
  wipe(raw)
  const me = { user, kem: own.publicKEM, sig: own.publicSig }
  if (own.publicKEM !== stored.public_kem || own.publicSig !== stored.public_sig || !await isIdentity(me, stored.proof)) throw new VaultIdentityReplacedError()
  const [privateKEM, privateSig] = await Promise.all([
    crypto.subtle.importKey('pkcs8', fromBase64(own.kem) as BufferSource, { name: 'ECDH', namedCurve: 'P-256' }, false, ['deriveBits']),
    crypto.subtle.importKey('pkcs8', fromBase64(own.sig) as BufferSource, { name: 'ECDSA', namedCurve: 'P-256' }, false, ['sign']),
  ])
  return { ...me, privateKEM, privateSig }
}

// ── A space's key ───────────────────────────────────────────────────────────

export interface SpaceKey {
  epoch: number
  /** Kept to seal it for others, and under the key that follows. */
  raw: Uint8Array
  /** Seals names, descriptions, notes and the key before. */
  seal: CryptoKey
  /** What the log says about it. */
  check: string
}

export async function spaceKey(epoch: number, raw: Uint8Array): Promise<SpaceKey> {
  if (raw.length !== KEY) throw new Error('confidential space: not a key')
  const none = new Uint8Array(0)
  const [seal, check] = await Promise.all([hkdf(raw, none, 'avikeep/space-seal/v1'), hkdf(raw, none, 'avikeep/space-check/v1')])
  const key = { epoch, raw, seal: await aesKey(seal, ['encrypt', 'decrypt']), check: toHex(check) }
  wipe(seal)
  return key
}

export const newSpaceKey = (epoch: number) => spaceKey(epoch, crypto.getRandomValues(new Uint8Array(KEY)))

/** The key that carries a space's key to one person: of a one-time key and
 *  theirs, bound to the space, the epoch and the person. */
async function carrier(privateKey: CryptoKey, other: CryptoKey, once: Uint8Array, theirs: Uint8Array, space: string, epoch: number, person: string): Promise<CryptoKey> {
  const secret = new Uint8Array(await crypto.subtle.deriveBits({ name: 'ECDH', public: other }, privateKey, 256))
  const salt = new Uint8Array(await crypto.subtle.digest('SHA-256', concatBytes(once, theirs) as BufferSource))
  const raw = await hkdf(secret, salt, `avikeep/space-key/v1|${space}|${epoch}|${person}`)
  const key = await aesKey(raw, ['encrypt', 'decrypt'])
  wipe(secret, raw)
  return key
}

/** "x1." and the base64 of the one-time key, a nonce, and the sealed key. */
export async function sealSpaceKey(key: SpaceKey, space: string, to: Pick<PublicIdentity, 'user' | 'kem'>): Promise<string> {
  const pair = await crypto.subtle.generateKey({ name: 'ECDH', namedCurve: 'P-256' }, false, ['deriveBits'])
  const once = new Uint8Array(await crypto.subtle.exportKey('raw', pair.publicKey))
  const theirs = fromBase64(to.kem).subarray(SPKI_HEAD)
  const by = await carrier(pair.privateKey, await publicKey(to.kem, 'agree'), once, theirs, space, key.epoch, to.user)
  const iv = crypto.getRandomValues(new Uint8Array(NONCE))
  const sealed = new Uint8Array(await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, by, key.raw as BufferSource))
  return PREFIX + toBase64(concatBytes(once, iv, sealed))
}

export async function openSpaceKey(sealed: string, space: string, epoch: number, me: VaultIdentity): Promise<SpaceKey> {
  const bytes = sealed.startsWith(PREFIX) ? fromBase64(sealed.slice(PREFIX.length)) : new Uint8Array(0)
  if (bytes.length !== POINT + NONCE + KEY + TAG) throw new Error('confidential space: not a sealed key')
  const once = bytes.subarray(0, POINT)
  const other = await crypto.subtle.importKey('raw', once as BufferSource, { name: 'ECDH', namedCurve: 'P-256' }, false, [])
  const by = await carrier(me.privateKEM, other, once, fromBase64(me.kem).subarray(SPKI_HEAD), space, epoch, me.user)
  const iv = bytes.subarray(POINT, POINT + NONCE)
  return spaceKey(epoch, new Uint8Array(await crypto.subtle.decrypt({ name: 'AES-GCM', iv: iv as BufferSource }, by, bytes.subarray(POINT + NONCE) as BufferSource)))
}
