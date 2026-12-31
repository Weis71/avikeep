// workspace/identity.ts — the keys an account shares with, and signs with.
//
// Everything a person keeps for themselves is sealed under one key that stays
// in their browser. Sharing needs more: something others can seal for this
// person (key agreement, ECDH) and something that shows who sealed it
// (signatures, ECDSA). Two pairs, because one key for two purposes weakens
// both. P-256, because every browser that can run this app has it.
//
// The private halves are stored on the server, sealed under a key made from
// the account key. Sealed along with them are the public halves: the server
// hands those out to everybody, and could hand out its own instead, also to
// their owner. What others seal, and what the Vault's signatures are checked
// against, has to be the person's own keys, so the ones in the sealed bundle
// count, and a server that says something else is caught here.

import { identityApi } from '../../api'
import type { IdentityKeysWire } from '../../api'
import { refusalOf } from '../refusal'
import { fromBase64, toBase64 } from './bytes'
import { open, seal } from './envelope'
import type { PublicKeys } from './fingerprint'

const encoder = new TextEncoder()
const decoder = new TextDecoder()

const IDENTITY_HKDF_INFO = 'avikeep-identity-v1'

/** The `alg` the server stores with the keys: P-256, twice. */
const ALG_P256 = 1

const KEM_PARAMS = { name: 'ECDH', namedCurve: 'P-256' } as const
const SIG_PARAMS = { name: 'ECDSA', namedCurve: 'P-256' } as const

/** The private keys can be used, and not be read out again. */
export interface Identity extends PublicKeys {
  privateKEM: CryptoKey
  privateSig: CryptoKey
  createdAt: string
}

/** The server lists other public keys for this account than the account's own. */
export class IdentityReplacedError extends Error {
  constructor() {
    super('identity: the server lists keys for this account that are not its own')
    this.name = 'IdentityReplacedError'
  }
}

/** What is sealed: the private halves (PKCS #8) and the public ones (SPKI), in base64. */
interface Bundle { kem: string; sig: string; publicKEM: string; publicSig: string }

async function deriveIdentityKey(accountKeyRaw: Uint8Array): Promise<CryptoKey> {
  const material = await crypto.subtle.importKey('raw', accountKeyRaw as BufferSource, { name: 'HKDF' }, false, ['deriveKey'])
  return crypto.subtle.deriveKey(
    { name: 'HKDF', hash: 'SHA-256', salt: new Uint8Array(0) as BufferSource, info: encoder.encode(IDENTITY_HKDF_INFO) as BufferSource },
    material, { name: 'AES-GCM', length: 256 }, false, ['encrypt', 'decrypt'],
  )
}

/** Makes both pairs and seals them, bound to the account's id. */
async function makeBundle(sealingKey: CryptoKey, userId: string): Promise<{ bundle: Bundle; sealed: string }> {
  const [kem, sig] = await Promise.all([
    crypto.subtle.generateKey(KEM_PARAMS, true, ['deriveBits']),
    crypto.subtle.generateKey(SIG_PARAMS, true, ['sign', 'verify']),
  ])
  const text = async (format: 'spki' | 'pkcs8', key: CryptoKey) => toBase64(new Uint8Array(await crypto.subtle.exportKey(format, key)))
  const [kemPrivate, sigPrivate, publicKEM, publicSig] = await Promise.all([
    text('pkcs8', kem.privateKey), text('pkcs8', sig.privateKey), text('spki', kem.publicKey), text('spki', sig.publicKey),
  ])
  const bundle: Bundle = { kem: kemPrivate, sig: sigPrivate, publicKEM, publicSig }
  return { bundle, sealed: await seal(sealingKey, 'identity', userId, 0, encoder.encode(JSON.stringify(bundle))) }
}

async function openBundle(sealingKey: CryptoKey, userId: string, stored: IdentityKeysWire): Promise<Bundle> {
  if (stored.alg !== ALG_P256) throw new Error(`identity: unknown algorithm ${stored.alg}`)
  const raw = await open(sealingKey, 'identity', userId, stored.wrapped_private)
  const bundle = JSON.parse(decoder.decode(raw)) as Partial<Bundle> | null
  raw.fill(0)
  if (!bundle || [bundle.kem, bundle.sig, bundle.publicKEM, bundle.publicSig].some((key) => typeof key !== 'string')) {
    throw new Error('identity: these are not the keys of an account')
  }
  if (bundle.publicKEM !== stored.public_kem || bundle.publicSig !== stored.public_sig) throw new IdentityReplacedError()
  return bundle as Bundle
}

/**
 * Loads the account's keys; the first time it makes them.
 *
 * Two tabs may do that at the same moment. The server keeps the pair that came
 * first and answers with it, and the other one is thrown away unused.
 */
export async function ensureIdentity(accountKeyRaw: Uint8Array, userId: string): Promise<Identity> {
  const sealingKey = await deriveIdentityKey(accountKeyRaw)
  let stored: IdentityKeysWire
  try {
    stored = (await identityApi.get()).data
  } catch (err) {
    // Only "there are none" means that some have to be made.
    if (refusalOf(err).code !== 'NO_IDENTITY') throw err
    const { bundle, sealed } = await makeBundle(sealingKey, userId)
    stored = (await identityApi.create({ public_kem: bundle.publicKEM, public_sig: bundle.publicSig, wrapped_private: sealed })).data
  }
  const own = await openBundle(sealingKey, userId, stored)
  const [privateKEM, privateSig] = await Promise.all([
    crypto.subtle.importKey('pkcs8', fromBase64(own.kem) as BufferSource, KEM_PARAMS, false, ['deriveBits']),
    crypto.subtle.importKey('pkcs8', fromBase64(own.sig) as BufferSource, SIG_PARAMS, false, ['sign']),
  ])
  return { publicKEM: own.publicKEM, publicSig: own.publicSig, privateKEM, privateSig, createdAt: stored.created_at }
}
