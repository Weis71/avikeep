// The Vault and the confidential spaces inside it. Everything that says
// something is ciphertext made in the browser (utils/vault*, utils/spaces/*):
// the server stores and orders it, and cannot read it. All routes but the lock
// itself answer 423 VAULT_LOCKED until /vault/unlock opened a Vault session for
// this browser.
import { api, openStream } from './http'

// ── The lock ────────────────────────────────────────────────────────────────

export interface AutoLock { autolock_minutes: number; lock_on_hide: boolean }

export interface VaultState extends AutoLock {
  exists: true
  pin: { salt: string; iterations: number }
  /** Too many wrong attempts: only the password brings it back. */
  pin_disabled: boolean
  attempts_left: number
  retry_after_seconds: number
  /** Whether opening it takes a code now, and whether its owner wants that. It
   *  pauses while two-factor authentication is off. */
  asks_for_code: boolean
  code_wanted: boolean
  two_factor: boolean
}
export interface NoVault { exists: false; two_factor: boolean }

export interface PinInput { salt: string; iterations: number; proof: string; share: string }
export interface VaultUnlocked extends AutoLock { share: string; key_pin_wrap: string; fresh_for_seconds: number }

export const vaultLockApi = {
  state: () => api.get<VaultState | NoVault>('/vault/state'),
  /** Counts only, never contents; also while it is locked. */
  summary: () => api.get<{ total: number; by_type: Record<string, number>; folders: number }>('/vault/summary'),
  setUp: (data: { pin: PinInput; key_pin_wrap: string; key_account_wrap: string }) => api.post<VaultState>('/vault/setup', data),
  unlock: (proof: string, code?: string) => api.post<VaultUnlocked>('/vault/unlock', { proof, code: code ?? '' }),
  lock: () => api.post<void>('/vault/lock'),
  lockAll: () => api.post<{ ended: number }>('/vault/lock-all'),
  /** An open Vault says that somebody is there. */
  touch: () => api.post<void>('/vault/touch', undefined, { background: true }),
  /** The account's password, and code, for one new PIN. */
  forgotPin: (sign_in_key: string, code?: string) =>
    api.post<{ grant: string; expires_in_seconds: number; key_account_wrap: string }>('/vault/forgot-pin', { sign_in_key, code: code ?? '' }),
  resetPin: (grant: string, pin: PinInput, key_pin_wrap: string) => api.post<VaultState>('/vault/pin/reset', { grant, pin, key_pin_wrap }),
  changePin: (pin: PinInput, key_pin_wrap: string) => api.post<void>('/vault/pin/change', { pin, key_pin_wrap }),
  saveAutoLock: (s: AutoLock) => api.put<AutoLock>('/vault/settings', s),
  /** Ask for the authenticator's code to open it. */
  askForCode: (on: boolean, code?: string) => api.put<void>('/vault/code', { on, code: code ?? '' }),
}

// ── What is in it ───────────────────────────────────────────────────────────

/** trust: the keys of people one shares confidential spaces with. It belongs
 *  to the app and appears in no list. */
export type VaultItemType = 'login' | 'note' | 'apikey' | 'totp' | 'file' | 'recovery' | 'trust'

export interface VaultItemWire {
  id: string
  item_type: VaultItemType
  folder_id?: string | null
  favorite: boolean
  data: string
  rev: number
  created_at: string
  updated_at: string
}
export interface VaultFolderWire { id: string; name_enc: string; rev: number; created_at: string }
export interface VaultManifestWire { seq: number; body: string; sig: string; at: string }
export interface VaultItemInput { id: string; item_type: VaultItemType; folder_id: string | null; favorite: boolean; data: string }
export interface VaultStamp { id: string; created_at: string; updated_at: string }

// Every write carries the signed list of the Vault as the write leaves it
// (utils/vaultManifest.ts). The server stores the two together or not at all.
const signed = (manifest: string) => ({ headers: { 'X-Vault-Manifest': manifest } })

export const vaultApi = {
  list: () => api.get<{ items: VaultItemWire[]; folders: VaultFolderWire[]; manifest: VaultManifestWire | null }>('/vault/items'),
  /** New folders and items, at most 500 items and 8 MiB in one go. */
  add: (data: { folders: { id: string; name_enc: string }[]; items: VaultItemInput[] }, manifest: string) =>
    api.post<{ items: VaultStamp[]; folders: VaultStamp[] }>('/vault/items', data, signed(manifest)),
  change: (id: string, data: { folder_id: string | null; favorite: boolean; data: string }, manifest: string) =>
    api.put<void>(`/vault/items/${id}`, data, signed(manifest)),
  star: (id: string, starred: boolean, manifest: string) =>
    starred ? api.put<void>(`/vault/items/${id}/star`, undefined, signed(manifest)) : api.delete<void>(`/vault/items/${id}/star`, signed(manifest)),
  remove: (id: string, manifest: string) => api.delete<void>(`/vault/items/${id}`, signed(manifest)),
  renameFolder: (id: string, name_enc: string, manifest: string) => api.put<void>(`/vault/folders/${id}`, { name_enc }, signed(manifest)),
  removeFolder: (id: string, manifest: string) => api.delete<void>(`/vault/folders/${id}`, signed(manifest)),
  /** Signs the Vault as it stands: the first list, or accepting it after a
   *  warning. */
  sign: (manifest: string) => api.put<void>('/vault/manifest', undefined, signed(manifest)),
  report: (data: { problem: 'signature' | 'rollback' | 'contents'; changed: number; missing: number; extra: number }) =>
    api.post<{ notified: boolean }>('/vault/integrity-alert', data),
}

// ── Confidential spaces ─────────────────────────────────────────────────────
// Whoever is not a member gets 404, owners of the company too.

export type SpaceRole = 'viewer' | 'editor' | 'manager'

export interface VaultIdentityWire { public_kem: string; public_sig: string; proof: string; private_enc: string; created_at: string }
export interface VaultPersonWire { id: string; name: string; email: string; avatar: string; public_kem: string; public_sig: string; proof: string }

export interface ConfidentialSpaceWire {
  id: string
  name_enc: string
  epoch: number
  log_seq: number
  state_seq: number
  changed_at: string
  used_bytes: number
  reserved_bytes: number
  quota_bytes: number | null
  /** Somebody left: their key opens what is there until a manager renews it. */
  renew_since: string | null
  created_at: string
  /** The space's key, sealed for this person. */
  key_enc: string
  added_at: string
  opened_at: string | null
  members: number
  managers: number
  items: number
  role: SpaceRole
}
export interface SpaceMemberWire {
  id: string
  name: string
  email: string
  avatar: string
  active: boolean
  role: SpaceRole
  added_at: string
  opened_at: string | null
}
export interface SpaceItemWire {
  id: string
  rev: number
  meta_enc: string
  created_by: string | null
  updated_by: string | null
  created_at: string
  updated_at: string
}
export interface SpaceStatementWire { seq: number; body: string; signature: string; created_at: string }
export interface OpenSpaceWire {
  space: ConfidentialSpaceWire
  state: { seq: number; by: string; signature: string }
  log: SpaceStatementWire[]
  epochs: { epoch: number; previous_enc: string }[]
  members: SpaceMemberWire[]
  items: SpaceItemWire[]
  /** With `have`: only what changed since then. First take away what is
   *  gone, then put the items. since 0: this is all there is. */
  gone: string[]
  since: number
}
export interface SignedState { seq: number; signature: string }
export interface MembershipChange {
  statement: string
  signature: string
  keys: { user_id: string; key_enc: string }[]
  name_enc: string
  previous_enc: string
  state: SignedState
}
export interface SpaceChanges {
  put: { id: string; meta_enc: string; contents: string[] }[]
  delete: string[]
  /** "" leaves the name. */
  name_enc: string
  /** What managers read in the history. */
  note_enc: string | null
  state: SignedState
}
export interface SpaceEventWire {
  id: number
  at: string
  kind: string
  actor_id: string | null
  actor: string
  person_id: string | null
  person: string
  content_id: string | null
  details: Record<string, unknown>
  note_enc: string | null
}

const at = (space: string) => `/vault/spaces/${space}`

export const confidentialApi = {
  identity: () => api.get<VaultIdentityWire>('/vault/identity'),
  /** Answers with the identity that counts, also when another tab was faster. */
  makeIdentity: (data: { public_kem: string; public_sig: string; proof: string; private_enc: string }) =>
    api.post<VaultIdentityWire>('/vault/identity', data),
  person: (id: string) => api.get<VaultPersonWire>(`/vault/people/${id}`),

  list: () => api.get<{ spaces: ConfidentialSpaceWire[]; may_create: boolean }>('/vault/spaces'),
  create: (data: { id: string } & Omit<MembershipChange, 'previous_enc'>) => api.post<{ id: string }>('/vault/spaces', data),
  open: (id: string, have = 0) => api.get<OpenSpaceWire>(`${at(id)}${have ? `?have=${have}` : ''}`),
  remove: (id: string) => api.delete<void>(at(id)),
  change: (id: string, data: SpaceChanges) => api.post<void>(`${at(id)}/changes`, data),
  changeMembers: (id: string, data: MembershipChange) => api.post<void>(`${at(id)}/members`, data),
  leave: (id: string) => api.post<void>(`${at(id)}/leave`),
  history: (id: string, before?: number, limit = 50) =>
    api.get<{ events: SpaceEventWire[]; more: boolean }>(`${at(id)}/history`, { params: { before, limit } }),
  report: (id: string, problem: 'signature' | 'rollback' | 'contents') => api.post<{ notified: boolean }>(`${at(id)}/integrity-alert`, { problem }),

  // Contents: sealed in the browser, moved like files.
  startUpload: (space: string, id: string, size: number, signal?: AbortSignal) =>
    api.post<{ chunk_size: number; chunks: number }>(`${at(space)}/uploads`, { id, size }, { signal }),
  putChunk: (space: string, id: string, n: number, piece: Blob, onSent?: (bytes: number) => void, signal?: AbortSignal) =>
    api.put<void>(`${at(space)}/uploads/${id}/chunks/${n}`, piece, {
      headers: { 'Content-Type': 'application/octet-stream' }, onUploadProgress: (e) => onSent?.(e.loaded), signal,
    }),
  /** At most one piece, in one request. */
  putWhole: (space: string, id: string, content: Blob, onSent?: (bytes: number) => void, signal?: AbortSignal) =>
    api.put<void>(`${at(space)}/uploads/${id}`, content, {
      headers: { 'Content-Type': 'application/octet-stream' }, onUploadProgress: (e) => onSent?.(e.loaded), signal,
    }),
  cancelUpload: (space: string, id: string) => api.delete<void>(`${at(space)}/uploads/${id}`),
  content: (space: string, id: string, signal?: AbortSignal) => openStream(`${at(space)}/contents/${id}`, signal),
}
