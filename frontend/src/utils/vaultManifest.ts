// vaultManifest.ts — the Vault's signed manifest (tamper detection).
//
// Each item's encryption is bound to its own id and type, so the server can't
// swap two items or forge one. It could still put back an older copy of an
// item, flip a favourite, move an item between folders, delete a row,
// re-insert a deleted one, or roll the whole vault back. The manifest closes
// that gap:
//
//   * It lists every item (id, type, folder, favourite, SHA-256 of its
//     ciphertext) and every folder (id, SHA-256 of its encrypted name), with a
//     sequence number. This page signs it with the account's ECDSA P-256
//     identity key (utils/workspace/identity.ts), whose private half is sealed
//     under the account key and never reaches the server.
//   * Every write sends the next number, the SHA-256 of the manifest this page
//     expects once the write is done, and the signature (the X-Vault-Manifest
//     header). The server applies the write and stores the manifest only if
//     its rows then give exactly that hash (backend internal/db/vault_items.go), in
//     one transaction.
//   * Every open checks the signature, compares the manifest with the rows,
//     and checks the number is not lower than the last one this device saw.
//
// The key that checks the signature comes out of the same sealed bundle as the
// one that makes it (utils/workspace/identity.ts), never from the server's list
// of public keys.
//
// The canonical text must stay byte-identical to BuildVaultManifest in the
// backend; tests/vaultManifest.test.ts and the Go test share a vector.

import type { VaultManifestWire } from '../api/vault'
import { fromBase64, toBase64 } from './workspace/bytes'

export const MANIFEST_FIRST_LINE = 'avikeep-vault-manifest v1'

const SIG_ALG = { name: 'ECDSA', hash: 'SHA-256' } as const
const encoder = new TextEncoder()

export interface LedgerItem {
  id: string
  type: string
  /** null: no folder. */
  folder: string | null
  favorite: boolean
  /** hex SHA-256 of the item's ciphertext as stored. */
  hash: string
}

export interface LedgerFolder {
  id: string
  /** hex SHA-256 of the folder's encrypted name as stored. */
  hash: string
}

/** What this page knows the vault holds, as of manifest number `seq`. */
export interface Ledger {
  seq: number
  items: Map<string, LedgerItem>
  folders: Map<string, LedgerFolder>
}


export async function sha256Hex(text: string): Promise<string> {
  const digest = new Uint8Array(await crypto.subtle.digest('SHA-256', encoder.encode(text) as BufferSource))
  let hex = ''
  for (const b of digest) hex += b.toString(16).padStart(2, '0')
  return hex
}

const byId = <T extends { id: string }>(a: T, b: T) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0)

/** The canonical manifest text: one line per entry, items then folders, each sorted by id. */
export function manifestBody(userId: string, seq: number, items: Iterable<LedgerItem>, folders: Iterable<LedgerFolder>): string {
  const lines = [MANIFEST_FIRST_LINE, `user ${userId}`, `seq ${seq}`]
  for (const it of [...items].sort(byId)) {
    lines.push(`item ${it.id} ${it.type} ${it.folder ?? '-'} ${it.favorite ? 1 : 0} ${it.hash}`)
  }
  for (const f of [...folders].sort(byId)) lines.push(`folder ${f.id} ${f.hash}`)
  return lines.join('\n')
}

export async function ledgerItem(id: string, type: string, folder: string | null | undefined, favorite: boolean, data: string): Promise<LedgerItem> {
  return { id: id.toLowerCase(), type, folder: folder ? folder.toLowerCase() : null, favorite, hash: await sha256Hex(data) }
}

export async function ledgerFolder(id: string, nameEnc: string): Promise<LedgerFolder> {
  return { id: id.toLowerCase(), hash: await sha256Hex(nameEnc) }
}

/** The ledger of the rows the server just listed. */
export async function ledgerFromWire(
  seq: number,
  items: { id: string; item_type: string; folder_id?: string | null; favorite: boolean; data: string }[],
  folders: { id: string; name_enc: string }[],
): Promise<Ledger> {
  const [its, fos] = await Promise.all([
    Promise.all(items.map((w) => ledgerItem(w.id, w.item_type, w.folder_id, w.favorite, w.data))),
    Promise.all(folders.map((f) => ledgerFolder(f.id, f.name_enc))),
  ])
  return { seq, items: new Map(its.map((i) => [i.id, i])), folders: new Map(fos.map((f) => [f.id, f])) }
}

// ── Changes (pure: a write's ledger is applied only once the server took it) ──

export function withItem(l: Ledger, it: LedgerItem): Ledger {
  const items = new Map(l.items)
  items.set(it.id, it)
  return { ...l, items }
}

export function withoutItem(l: Ledger, id: string): Ledger {
  const items = new Map(l.items)
  items.delete(id.toLowerCase())
  return { ...l, items }
}

export function withFolder(l: Ledger, f: LedgerFolder): Ledger {
  const folders = new Map(l.folders)
  folders.set(f.id, f)
  return { ...l, folders }
}

/** A deleted folder's items fall back to no folder, as the database does. */
export function withoutFolder(l: Ledger, id: string): Ledger {
  const key = id.toLowerCase()
  const folders = new Map(l.folders)
  folders.delete(key)
  const items = new Map(l.items)
  for (const [k, it] of items) if (it.folder === key) items.set(k, { ...it, folder: null })
  return { ...l, folders, items }
}

// ── Keys ──

export interface ManifestKeys { sign: CryptoKey; verify: CryptoKey }

/** The identity's signing key, and the key that checks what it signs. Throws
 *  when the two are no pair. */
export async function manifestKeys(identity: { privateSig: CryptoKey; publicSig: string }): Promise<ManifestKeys> {
  const verify = await crypto.subtle.importKey(
    'spki', fromBase64(identity.publicSig) as BufferSource, { name: 'ECDSA', namedCurve: 'P-256' }, false, ['verify'],
  )
  const probe = crypto.getRandomValues(new Uint8Array(32))
  const sig = await crypto.subtle.sign(SIG_ALG, identity.privateSig, probe as BufferSource)
  if (!(await crypto.subtle.verify(SIG_ALG, verify, sig, probe as BufferSource))) {
    throw new Error('vault manifest: the signing keys do not belong together')
  }
  return { sign: identity.privateSig, verify }
}

/** The X-Vault-Manifest header for a ledger: "<seq>.<root>.<signature>". */
export async function manifestProof(userId: string, ledger: Ledger, signKey: CryptoKey): Promise<string> {
  const body = manifestBody(userId, ledger.seq, ledger.items.values(), ledger.folders.values())
  const [root, sig] = await Promise.all([
    sha256Hex(body),
    crypto.subtle.sign(SIG_ALG, signKey, encoder.encode(body) as BufferSource),
  ])
  return `${ledger.seq}.${root}.${toBase64(new Uint8Array(sig))}`
}

// ── Checking ──

export interface ParsedManifest {
  userId: string
  seq: number
  items: Map<string, LedgerItem>
  folders: Map<string, LedgerFolder>
}

const UUID = '[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}'
const ITEM_LINE = new RegExp(`^item (${UUID}) ([a-z]{1,24}) (${UUID}|-) ([01]) ([0-9a-f]{64})$`)
const FOLDER_LINE = new RegExp(`^folder (${UUID}) ([0-9a-f]{64})$`)

export function parseManifestBody(body: string): ParsedManifest | null {
  const lines = body.split('\n')
  const user = new RegExp(`^user (${UUID})$`).exec(lines[1] ?? '')
  const seq = /^seq ([1-9]\d{0,15})$/.exec(lines[2] ?? '')
  if (lines[0] !== MANIFEST_FIRST_LINE || !user || !seq) return null
  const items = new Map<string, LedgerItem>()
  const folders = new Map<string, LedgerFolder>()
  for (const line of lines.slice(3)) {
    let m = ITEM_LINE.exec(line)
    if (m) {
      items.set(m[1], { id: m[1], type: m[2], folder: m[3] === '-' ? null : m[3], favorite: m[4] === '1', hash: m[5] })
      continue
    }
    m = FOLDER_LINE.exec(line)
    if (!m) return null
    folders.set(m[1], { id: m[1], hash: m[2] })
  }
  return { userId: user[1], seq: Number(seq[1]), items, folders }
}

export type IntegrityProblem = 'signature' | 'rollback' | 'contents'

export interface IntegrityReport {
  problem: IntegrityProblem
  /** Items whose ciphertext, type, folder or favourite flag differ. */
  changed: string[]
  /** Items the manifest lists that are gone. */
  missing: string[]
  /** Items that are not in the manifest. */
  extra: string[]
  /** Folders changed, gone or not in the manifest. */
  folders: number
}

/**
 * Checks the stored manifest against the rows (`live`). Returns null when all
 * is well, or when there is nothing to check yet (a vault never signed, on a
 * device that never saw it signed: the caller signs it now).
 */
export async function checkManifest(opts: {
  userId: string
  verifyKey: CryptoKey
  stored: Pick<VaultManifestWire, 'seq' | 'body' | 'sig'> | null
  live: Ledger
  lastSeen: number
}): Promise<IntegrityReport | null> {
  const { stored, live } = opts
  const report = (problem: IntegrityProblem, changed: string[] = [], missing: string[] = [], extra: string[] = [], folders = 0): IntegrityReport =>
    ({ problem, changed, missing, extra, folders })
  if (!stored) return opts.lastSeen > 0 ? report('rollback') : null

  let sig: Uint8Array
  try {
    sig = fromBase64(stored.sig)
  } catch {
    return report('signature')
  }
  const valid = await crypto.subtle.verify(SIG_ALG, opts.verifyKey, sig as BufferSource, encoder.encode(stored.body) as BufferSource)
    .catch(() => false)
  const signed = valid ? parseManifestBody(stored.body) : null
  if (!signed || signed.userId !== opts.userId.toLowerCase() || signed.seq !== stored.seq) return report('signature')

  const changed: string[] = []
  const missing: string[] = []
  const extra: string[] = []
  for (const [id, want] of signed.items) {
    const got = live.items.get(id)
    if (!got) missing.push(id)
    else if (got.type !== want.type || got.folder !== want.folder || got.favorite !== want.favorite || got.hash !== want.hash) changed.push(id)
  }
  for (const id of live.items.keys()) if (!signed.items.has(id)) extra.push(id)
  let folders = 0
  for (const [id, want] of signed.folders) if (live.folders.get(id)?.hash !== want.hash) folders++
  for (const id of live.folders.keys()) if (!signed.folders.has(id)) folders++

  if (stored.seq < opts.lastSeen) return report('rollback', changed, missing, extra, folders)
  if (changed.length || missing.length || extra.length || folders) return report('contents', changed, missing, extra, folders)
  return null
}

// ── The last number this device saw (a rollback below it is caught) ──

const seenKey = (userId: string) => `avikeep.vault.manifestSeq.${userId}`

export function lastSeenSeq(userId: string): number {
  try {
    const n = Number(localStorage.getItem(seenKey(userId)))
    return Number.isSafeInteger(n) && n > 0 ? n : 0
  } catch {
    return 0
  }
}

/** Raises the number this device saw; `force` sets it (the owner accepted an older vault). */
export function rememberSeq(userId: string, seq: number, force = false): void {
  try {
    if (force || seq > lastSeenSeq(userId)) localStorage.setItem(seenKey(userId), String(seq))
  } catch { /* storage unavailable: rollback checks only within this page */ }
}
