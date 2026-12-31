// services/backup/crypto.ts — every key and cipher AVIkeep Backup uses.
//
// KEYS
//   backup root key  = HKDF(account key, "avikeep-backup-v1")      account-level
//   plan key         = 32 random bytes per plan, sealed under the root key
//                      (envelope purpose "backup-key", bound to the plan id)
//   chunk key        = HKDF(plan key, "avikeep-backup-chunk-v1")    AES-256-GCM
//   id key           = HKDF(plan key, "avikeep-backup-id-v1")       HMAC-SHA-256
//   manifest key     = HKDF(plan key, "avikeep-backup-manifest-v1") AES-256-GCM
//
// Plan settings, run history and snapshot summaries are sealed under the root
// key in the Workspace envelope format (utils/workspace/envelope.ts), each bound
// to its row's id, so the server can neither read them nor move them between
// rows.
//
// CHUNKS
// A file is cut into 1 MiB chunks. A chunk's id is HMAC(id key, plaintext):
// the same content always gets the same id, which is what lets a run skip
// everything already backed up (renamed, moved and copied files included)
// without the server ever seeing a fingerprint it could compare with anything,
// because the HMAC key never leaves the browser.
//
//   encrypted chunk = iv(12) ‖ AES-GCM(chunk key, plaintext, aad) ‖ tag(16)
//   aad             = "avikeep-backup-chunk-v1" ‖ 0x00 ‖ plan id(16) ‖ chunk id(32)
//
// Binding the chunk id into the AAD means a chunk cannot be passed off as
// another one, and binding the plan id means it cannot be moved between plans.
// After decrypting, restore and verification also recompute the HMAC and
// compare it with the id: the content is exactly what was backed up, or the
// file is reported as damaged, never silently wrong.
//
// MANIFESTS
//   encrypted manifest = iv(12) ‖ AES-GCM(manifest key, gzip(JSON), aad) ‖ tag
//   aad                = "avikeep-backup-manifest-v1" ‖ 0x00 ‖ plan id ‖ snapshot id

import { openText, sealText, seal, open } from '../../utils/workspace/envelope'
import { uuidBytes } from '../../utils/workspace/bytes'
import type { Manifest, PlanConfig, PlanState, SnapshotSummary } from './types'

export const CHUNK_SIZE = 1024 * 1024
export const CHUNK_OVERHEAD = 28
const IV_LENGTH = 12

const encoder = new TextEncoder()
const decoder = new TextDecoder()

async function hkdfKey(
  secret: Uint8Array,
  info: string,
  algorithm: AesKeyGenParams | HmacImportParams & { length?: number },
  usages: KeyUsage[],
): Promise<CryptoKey> {
  const material = await crypto.subtle.importKey('raw', secret as BufferSource, { name: 'HKDF' }, false, ['deriveKey'])
  return crypto.subtle.deriveKey(
    { name: 'HKDF', hash: 'SHA-256', salt: new Uint8Array(0) as BufferSource, info: encoder.encode(info) as BufferSource },
    material,
    algorithm,
    false,
    usages,
  )
}

/** The account-level backup key, derived from the account key. */
export function deriveBackupRootKey(accountKey: Uint8Array): Promise<CryptoKey> {
  return hkdfKey(accountKey, 'avikeep-backup-v1', { name: 'AES-GCM', length: 256 }, ['encrypt', 'decrypt'])
}

export interface PlanKeys {
  planId: string
  chunk: CryptoKey
  id: CryptoKey
  manifest: CryptoKey
}

export function newPlanKey(): Uint8Array {
  return crypto.getRandomValues(new Uint8Array(32))
}

export async function planKeysFrom(planId: string, planKey: Uint8Array): Promise<PlanKeys> {
  const [chunk, id, manifest] = await Promise.all([
    hkdfKey(planKey, 'avikeep-backup-chunk-v1', { name: 'AES-GCM', length: 256 }, ['encrypt', 'decrypt']),
    hkdfKey(planKey, 'avikeep-backup-id-v1', { name: 'HMAC', hash: 'SHA-256', length: 256 }, ['sign']),
    hkdfKey(planKey, 'avikeep-backup-manifest-v1', { name: 'AES-GCM', length: 256 }, ['encrypt', 'decrypt']),
  ])
  return { planId, chunk, id, manifest }
}

export function sealPlanKey(root: CryptoKey, planId: string, planKey: Uint8Array): Promise<string> {
  return seal(root, 'backup-key', planId, 0, planKey)
}

export async function openPlanKey(root: CryptoKey, planId: string, keyEnc: string): Promise<Uint8Array> {
  const key = await open(root, 'backup-key', planId, keyEnc)
  if (key.length !== 32) throw new Error('backup plan key has the wrong length')
  return key
}

export function sealConfig(root: CryptoKey, planId: string, config: PlanConfig): Promise<string> {
  return sealText(root, 'backup-config', planId, 0, JSON.stringify(config))
}

export async function openConfig(root: CryptoKey, planId: string, blob: string): Promise<PlanConfig> {
  return JSON.parse(await openText(root, 'backup-config', planId, blob)) as PlanConfig
}

export function sealState(root: CryptoKey, planId: string, state: PlanState): Promise<string> {
  return sealText(root, 'backup-state', planId, 0, JSON.stringify(state))
}

export async function openState(root: CryptoKey, planId: string, blob: string): Promise<PlanState> {
  return JSON.parse(await openText(root, 'backup-state', planId, blob)) as PlanState
}

export function sealSummary(root: CryptoKey, snapshotId: string, summary: SnapshotSummary): Promise<string> {
  return sealText(root, 'backup-summary', snapshotId, 0, JSON.stringify(summary))
}

export async function openSummary(root: CryptoKey, snapshotId: string, blob: string): Promise<SnapshotSummary> {
  return JSON.parse(await openText(root, 'backup-summary', snapshotId, blob)) as SnapshotSummary
}

// ── Chunks ────────────────────────────────────────────────────────────────────

function toBase64Url(bytes: Uint8Array): string {
  let bin = ''
  for (let i = 0; i < bytes.length; i++) bin += String.fromCharCode(bytes[i])
  return btoa(bin).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '')
}

function fromBase64Url(s: string): Uint8Array {
  const b64 = s.replace(/-/g, '+').replace(/_/g, '/') + '==='.slice((s.length + 3) % 4)
  const bin = atob(b64)
  const out = new Uint8Array(bin.length)
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i)
  return out
}

/** The chunk's id: base64url(HMAC-SHA-256(id key, plaintext)), 43 characters. */
export async function chunkId(keys: PlanKeys, plaintext: Uint8Array): Promise<string> {
  const mac = await crypto.subtle.sign('HMAC', keys.id, plaintext as BufferSource)
  return toBase64Url(new Uint8Array(mac))
}

function labelled(label: string, ...parts: Uint8Array[]): Uint8Array {
  const head = encoder.encode(label)
  const total = head.length + 1 + parts.reduce((n, p) => n + p.length, 0)
  const out = new Uint8Array(total)
  out.set(head, 0)
  out[head.length] = 0
  let o = head.length + 1
  for (const p of parts) {
    out.set(p, o)
    o += p.length
  }
  return out
}

function chunkAad(keys: PlanKeys, id: string): Uint8Array {
  const idBytes = fromBase64Url(id)
  if (idBytes.length !== 32) throw new Error('backup: malformed chunk id')
  return labelled('avikeep-backup-chunk-v1', uuidBytes(keys.planId), idBytes)
}

export async function encryptChunk(keys: PlanKeys, id: string, plaintext: Uint8Array): Promise<Uint8Array> {
  const iv = crypto.getRandomValues(new Uint8Array(IV_LENGTH))
  const ct = new Uint8Array(await crypto.subtle.encrypt(
    { name: 'AES-GCM', iv: iv as BufferSource, additionalData: chunkAad(keys, id) as BufferSource },
    keys.chunk,
    plaintext as BufferSource,
  ))
  const out = new Uint8Array(IV_LENGTH + ct.length)
  out.set(iv, 0)
  out.set(ct, IV_LENGTH)
  return out
}

export class ChunkIntegrityError extends Error {
  constructor(message: string) {
    super(message)
    this.name = 'ChunkIntegrityError'
  }
}

/**
 * Decrypts one chunk and proves it is the content that was backed up: the GCM
 * tag covers the ciphertext and its id, and the recomputed HMAC must equal the id.
 */
export async function decryptChunk(keys: PlanKeys, id: string, sealed: Uint8Array): Promise<Uint8Array> {
  if (sealed.length < CHUNK_OVERHEAD) throw new ChunkIntegrityError('chunk is truncated')
  let pt: Uint8Array
  try {
    pt = new Uint8Array(await crypto.subtle.decrypt(
      { name: 'AES-GCM', iv: sealed.subarray(0, IV_LENGTH) as BufferSource, additionalData: chunkAad(keys, id) as BufferSource },
      keys.chunk,
      sealed.subarray(IV_LENGTH) as BufferSource,
    ))
  } catch {
    throw new ChunkIntegrityError('chunk failed authentication')
  }
  if ((await chunkId(keys, pt)) !== id) throw new ChunkIntegrityError('chunk content does not match its id')
  return pt
}

// ── Manifests ─────────────────────────────────────────────────────────────────

async function pipeThrough(bytes: Uint8Array, stream: GenericTransformStream): Promise<Uint8Array> {
  const out = new Response(new Blob([bytes as BlobPart]).stream().pipeThrough(stream as unknown as ReadableWritablePair<Uint8Array, Uint8Array>))
  return new Uint8Array(await out.arrayBuffer())
}

function manifestAad(planId: string, snapshotId: string): Uint8Array {
  return labelled('avikeep-backup-manifest-v1', uuidBytes(planId), uuidBytes(snapshotId))
}

export async function encryptManifest(keys: PlanKeys, manifest: Manifest): Promise<Uint8Array> {
  const gz = await pipeThrough(encoder.encode(JSON.stringify(manifest)), new CompressionStream('gzip'))
  const iv = crypto.getRandomValues(new Uint8Array(IV_LENGTH))
  const ct = new Uint8Array(await crypto.subtle.encrypt(
    { name: 'AES-GCM', iv: iv as BufferSource, additionalData: manifestAad(manifest.planId, manifest.snapshotId) as BufferSource },
    keys.manifest,
    gz as BufferSource,
  ))
  const out = new Uint8Array(IV_LENGTH + ct.length)
  out.set(iv, 0)
  out.set(ct, IV_LENGTH)
  return out
}

export async function decryptManifest(keys: PlanKeys, snapshotId: string, sealed: Uint8Array): Promise<Manifest> {
  let gz: Uint8Array
  try {
    gz = new Uint8Array(await crypto.subtle.decrypt(
      { name: 'AES-GCM', iv: sealed.subarray(0, IV_LENGTH) as BufferSource, additionalData: manifestAad(keys.planId, snapshotId) as BufferSource },
      keys.manifest,
      sealed.subarray(IV_LENGTH) as BufferSource,
    ))
  } catch {
    throw new ChunkIntegrityError('the snapshot’s file list failed authentication')
  }
  const manifest = JSON.parse(decoder.decode(await pipeThrough(gz, new DecompressionStream('gzip')))) as Manifest
  if (manifest.snapshotId !== snapshotId || manifest.planId !== keys.planId) {
    throw new ChunkIntegrityError('the snapshot’s file list belongs to another snapshot')
  }
  return manifest
}
