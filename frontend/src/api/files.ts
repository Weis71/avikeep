// Files and folders in the two kinds of ordinary space: everybody's own, and
// team folders. The server keeps them encrypted on its disks and holds the key:
// what must stay unreadable for administrators belongs in a confidential space
// (api/vault.ts).
import type { Device } from './account'
import { api } from './http'

/** What somebody may do: look, change, or change and decide who else may. */
export type AccessRole = 'viewer' | 'editor' | 'manager'

export interface Space {
  id: string
  kind: 'personal' | 'team'
  /** Of a team folder. */
  name: string
  description: string
  /** Of a personal space. */
  owner_id: string | null
  owner_name: string
  owner_email: string
  mine: boolean
  quota_bytes: number | null
  used_bytes: number
  /** Kept free for uploads that are under way. */
  reserved_bytes: number
  /** "" when only something inside was shared, not the space as a whole. */
  role: AccessRole | ''
  /** The visit of an administrator that opened it for this person. */
  visit: string | null
  created_at: string
}

export interface Item {
  id: string
  space_id: string
  parent_id: string | null
  kind: 'file' | 'folder'
  name: string
  mime?: string
  size: number
  version: number
  created_at: string
  updated_at: string
  /** A name; "" when the account is gone. */
  updated_by: string
  starred: boolean
  /** Somebody else was given access to this very item. */
  shared: boolean
  /** It has a public link. */
  linked: boolean
  role: AccessRole
  visit?: boolean
  /** Where it lies, in lists across spaces. */
  place?: {
    kind: 'personal' | 'team'
    /** The name of a team folder, or of the person whose space it is. */
    space: string
    mine: boolean
    /** "" at the top, and when they may not see the folder. */
    folder: string
  }
}

export interface Crumb { id: string; name: string }

export interface FolderListing { space: Space; folder: Item | null; path: Crumb[]; items: Item[]; more: boolean }

/** ask: the server answers NAME_TAKEN. */
export type OnConflict = 'ask' | 'rename' | 'merge' | 'version'

export interface TrashEntry {
  /** For restoring and deleting for good. */
  id: string
  item_id: string
  space_id: string
  kind: 'file' | 'folder'
  name: string
  mime?: string
  /** Where it was. */
  path: string
  items: number
  size: number
  deleted_by: string
  deleted_at: string
  purge_at: string
  role: AccessRole
}

export interface FileVersion { id: string; version: number; size: number; by: string; created_at: string }

export interface UploadInfo { space_id: string; parent_id: string | null; name: string; mime: string; size: number; conflict: OnConflict }
export interface UploadState extends Omit<UploadInfo, 'conflict'> { id: string; chunk_size: number; chunks: number; have: number[]; created_at: string }

/** The largest file POST /uploads/whole takes: larger ones go in pieces. */
export const WHOLE_UPLOAD_MOST = 8 * 1024 * 1024

export interface Person { id: string; name: string; email: string; avatar?: string }
export interface Group { id: string; name: string; description: string; members: number; spaces: number; created_at: string }

export interface AccessGrant {
  id: string
  user_id: string | null
  group_id: string | null
  everyone: boolean
  name: string
  email?: string
  avatar?: string
  /** Of a group. */
  members?: number
  role: AccessRole
  created_at: string
  /** The folder above it comes from; "" is the whole space. null: given right
   *  here. */
  from: string | null
}
export type GrantTo = { user_id: string } | { group_id: string } | { everyone: true }

export type LinkProblem = '' | 'links_off' | 'trashed' | 'expired' | 'used_up' | 'maker' | 'needs_password'

export interface PublicLink {
  id: string
  item_id: string
  item_name: string
  item_kind: 'file' | 'folder'
  space_id: string
  mine: boolean
  maker: string
  maker_email: string
  label: string
  may_download: boolean
  has_password: boolean
  expires_at: string | null
  max_downloads: number | null
  downloads: number
  state: 'pending' | 'active' | 'rejected'
  /** Of whoever decided about it. */
  note: string
  /** Why it does not open although it is active. */
  problem: LinkProblem
  created_at: string
  last_used_at: string | null
}
export interface LinkSettings {
  label: string
  may_download: boolean
  /** null keeps the password there is, "" removes it. */
  password: string | null
  expires_at: string | null
  max_downloads: number | null
}
export interface LinkEvent { kind: string; item: string; ip: string; location: string; device: Device; created_at: string }

export interface Visit {
  id: string
  space_id: string
  space: string
  kind: 'personal' | 'team'
  administrator: string
  reason: string
  created_at: string
  expires_at: string
  ended_at: string | null
}
export interface SpaceActivity {
  seq: number
  at: string
  /** An address; "" for a visitor of a public link, or the server itself. */
  who: string
  action: string
  result: string
  item_id: string
  item_name: string
  visit: boolean
  details: Record<string, unknown>
}

export type InsightCategory = 'images' | 'videos' | 'audio' | 'documents' | 'archives' | 'code' | 'other'
export interface InsightsFile { id: string; name: string; mime_type: string; size_bytes: number; created_at: string }
export interface CategoryStat { category: InsightCategory; count: number; size_bytes: number }
export interface GrowthPoint { date: string; bytes: number }
export interface Insights {
  /** null: no limit. */
  quota: number | null
  used: number
  reserved: number
  file_count: number
  folder_count: number
  categories: CategoryStat[]
  largest_files: InsightsFile[]
  growth: GrowthPoint[]
  duplicate_groups: number
  duplicate_extra_copies: number
  duplicate_reclaimable: number
  stale_count: number
  stale_size: number
  trash_count: number
  trash_size: number
  version_count: number
  version_size: number
  /** Folder backups, documents and saved conversations: 0 in a team folder. */
  backup_size: number
  document_size: number
  conversation_size: number
}
export interface IndexEntry {
  id: string
  parent_id?: string
  kind: 'file' | 'folder'
  name: string
  mime?: string
  size: number
  starred: boolean
  /** With somebody, or by a public link. */
  shared: boolean
  created_at: string
  updated_at: string
}

/** office: everything people write and calculate with, PDFs and plain text
 *  included. */
export type SearchType =
  | 'all' | 'file' | 'folder' | 'image' | 'video' | 'audio' | 'pdf' | 'text' | 'office' | 'document' | 'sheet' | 'slides' | 'archive'

const query = (params: Record<string, string | number | undefined>) => {
  const q = new URLSearchParams()
  for (const [k, v] of Object.entries(params)) if (v !== undefined && v !== '') q.set(k, String(v))
  const s = q.toString()
  return s && `?${s}`
}

export const spacesApi = {
  list: () => api.get<{ spaces: Space[] }>('/spaces'),
  get: (id: string) => api.get<Space>(`/spaces/${id}`),
  /** A folder; without `parent` the top of the space. */
  items: (id: string, o: { parent?: string | null; sort?: string; limit?: number; offset?: number; signal?: AbortSignal } = {}) =>
    api.get<FolderListing>(`/spaces/${id}/items${query({ parent: o.parent ?? undefined, sort: o.sort, limit: o.limit, offset: o.offset })}`, { signal: o.signal }),
  insights: (id: string) => api.get<Insights>(`/spaces/${id}/insights`),
  /** Every file and folder, for the map of the storage and for the assistant. */
  index: (id: string, limit?: number) => api.get<{ items: IndexEntry[]; truncated: boolean }>(`/spaces/${id}/index${query({ limit })}`),
  trash: (id: string, limit?: number, offset?: number) =>
    api.get<{ items: TrashEntry[]; more: boolean }>(`/spaces/${id}/trash${query({ limit, offset })}`),
  emptyTrash: (id: string) => api.delete<{ deleted: number }>(`/spaces/${id}/trash`),
  visits: (id: string) => api.get<{ visits: Visit[] }>(`/spaces/${id}/visits`),
  activity: (id: string, o: { item?: string; visit?: string; before?: number; limit?: number } = {}) =>
    api.get<{ entries: SpaceActivity[]; more: boolean }>(`/spaces/${id}/activity${query(o)}`),
  /** An administrator opens files that are not theirs. The owner is told. */
  startVisit: (id: string, reason: string, minutes: number) =>
    api.post<{ visit: string; until: string }>(`/spaces/${id}/visit`, { reason, minutes }),
  endVisit: (visit: string) => api.delete<void>(`/visits/${visit}`),
}

export const itemsApi = {
  recent: (limit?: number) => api.get<{ items: Item[] }>(`/items/recent${query({ limit })}`),
  starred: () => api.get<{ items: Item[] }>('/items/starred'),
  sharedWithMe: () => api.get<{ items: Item[] }>('/items/shared-with-me'),
  sharedByMe: () => api.get<{ items: Item[] }>('/items/shared-by-me'),
  /** By a part of the name: 2 to 200 characters. With a kind of file the text
   *  may be "": then it lists all of them, the latest first. */
  search: (q: string, type: SearchType = 'all', o: { limit?: number; offset?: number; signal?: AbortSignal } = {}) =>
    api.get<{ items: Item[]; more: boolean }>(`/search${query({ q, type, limit: o.limit, offset: o.offset })}`, { signal: o.signal }),
  get: (id: string) => api.get<{ item: Item; path: Crumb[] }>(`/items/${id}`),

  createFolder: (space_id: string, parent_id: string | null, name: string, conflict: OnConflict = 'ask') =>
    api.post<Item>('/folders', { space_id, parent_id, name, conflict }),
  rename: (id: string, name: string) => api.patch<Item>(`/items/${id}`, { name }),
  setStar: (id: string, starred: boolean) => (starred ? api.put<void>(`/items/${id}/star`) : api.delete<void>(`/items/${id}/star`)),
  move: (ids: string[], space_id: string, parent_id: string | null, conflict: 'ask' | 'rename' = 'ask') =>
    api.post<void>('/items/move', { ids, space_id, parent_id, conflict }),
  copy: (ids: string[], space_id: string, parent_id: string | null, conflict: 'ask' | 'rename' = 'rename') =>
    api.post<{ ids: string[] }>('/items/copy', { ids, space_id, parent_id, conflict }),
  /** Answers with the entries in the Trash, in the same order: `restore` takes them back. */
  trash: (ids: string[]) => api.post<{ entries: string[] }>('/items/trash', { ids }),
  /** These two take the ids of entries of the trash. */
  restore: (ids: string[]) => api.post<void>('/items/restore', { ids }),
  purge: (ids: string[]) => api.post<void>('/items/purge', { ids }),

  /** Addresses the browser opens by itself: pictures, players, downloads. */
  contentAddress: (id: string) => `/api/items/${id}/content`,
  downloadAddress: (id: string) => `/api/items/${id}/content?download=1`,
  archiveAddress: (ids: string[]) => `/api/archive?${ids.map((id) => `item=${id}`).join('&')}`,
  /** `most`: only the beginning, up to so many bytes. */
  content: (id: string, signal?: AbortSignal, most?: number) =>
    api.get<Blob>(`/items/${id}/content`, { responseType: 'blob', signal, headers: most ? { Range: `bytes=0-${most - 1}` } : undefined }),

  versions: (id: string) => api.get<{ item: Item; versions: FileVersion[] }>(`/items/${id}/versions`),
  versionAddress: (id: string, version: string) => `/api/items/${id}/versions/${version}/content?download=1`,
  restoreVersion: (id: string, version: string) => api.post<void>(`/items/${id}/versions/${version}/restore`),
  deleteVersion: (id: string, version: string) => api.delete<void>(`/items/${id}/versions/${version}`),
}

/** How much of the bytes left this browser. */
export type OnSent = (bytes: number) => void

export const uploadsApi = {
  list: () => api.get<{ uploads: UploadState[] }>('/uploads'),
  get: (id: string) => api.get<UploadState>(`/uploads/${id}`),
  start: (info: UploadInfo, signal?: AbortSignal) =>
    api.post<{ id: string; chunk_size: number; chunks: number }>('/uploads', info, { signal }),
  putChunk: (id: string, n: number, piece: Blob, onSent?: OnSent, signal?: AbortSignal) =>
    api.put<void>(`/uploads/${id}/chunks/${n}`, piece, {
      headers: { 'Content-Type': 'application/octet-stream' }, onUploadProgress: (e) => onSent?.(e.loaded), signal,
    }),
  /** `conflict` replaces the wish it began with: somebody may have taken the
   *  name meanwhile. */
  finish: (id: string, conflict: OnConflict, signal?: AbortSignal) => api.post<Item>(`/uploads/${id}/finish`, { conflict }, { signal }),
  /** A small file in one request. Its details travel in a header: base64,
   *  because a header takes no other alphabets. */
  whole: (info: UploadInfo, content: Blob, onSent?: OnSent, signal?: AbortSignal) =>
    api.post<Item>('/uploads/whole', content, {
      headers: { 'Content-Type': 'application/octet-stream', 'X-Upload': base64Text(JSON.stringify(info)) },
      onUploadProgress: (e) => onSent?.(e.loaded), signal,
    }),
  cancel: (id: string) => api.delete<void>(`/uploads/${id}`),
}

function base64Text(text: string): string {
  let bytes = ''
  for (const b of new TextEncoder().encode(text)) bytes += String.fromCharCode(b)
  return btoa(bytes)
}

// ── Sharing ─────────────────────────────────────────────────────────────────

export const peopleApi = {
  find: (q: string, signal?: AbortSignal) => api.get<{ people: Person[] }>(`/people${query({ q })}`, { signal }),
  groups: () => api.get<{ groups: Group[] }>('/groups'),
}

export const accessApi = {
  list: (what: 'space' | 'item', id: string) => api.get<{ space: Space; grants: AccessGrant[] }>(`/access/${what}/${id}`),
  give: (what: 'space' | 'item', id: string, to: GrantTo, role: AccessRole) => api.put<void>(`/access/${what}/${id}`, { ...to, role }),
  remove: (grant: string) => api.delete<void>(`/access/grants/${grant}`),
}

export const linksApi = {
  mine: () => api.get<{ links: PublicLink[] }>('/links'),
  ofItem: (item: string) => api.get<{ links: PublicLink[] }>(`/items/${item}/links`),
  create: (item_id: string, settings: LinkSettings) => api.post<{ link: PublicLink; address: string }>('/links', { item_id, ...settings }),
  change: (id: string, settings: LinkSettings) => api.patch<{ link: PublicLink }>(`/links/${id}`, settings),
  remove: (id: string) => api.delete<void>(`/links/${id}`),
  address: (id: string) => api.get<{ address: string }>(`/links/${id}/address`),
  history: (id: string) => api.get<{ link: PublicLink; events: LinkEvent[] }>(`/links/${id}/history`),
}

// ── For whoever has a public link, without an account ───────────────────────

export interface VisitorItem { id: string; kind: 'file' | 'folder'; name: string; mime?: string; size: number; updated_at: string }
export interface VisitorFolder { folder: VisitorItem; items: VisitorItem[]; more: boolean }
export interface OpenedLink {
  id: string
  label: string
  maker: string
  company: string
  may_download: boolean
  may_view: boolean
  /** null: as often as they like. */
  downloads_left: number | null
  expires_at: string | null
  item: VisitorItem
}

export const visitorApi = {
  /** The token stands behind the # of the address, which browsers do not send:
   *  it only ever travels in this request. */
  open: (token: string, password?: string) => api.post<OpenedLink>('/public/links/open', { token, password: password ?? '' }),
  get: (link: string) => api.get<OpenedLink>(`/public/links/${link}`),
  folder: (link: string, { folder, offset, limit, signal }: { folder?: string; offset?: number; limit?: number; signal?: AbortSignal } = {}) =>
    api.get<VisitorFolder>(`/public/links/${link}/items${query({ folder, offset, limit })}`, { signal }),
  contentAddress: (link: string, item: string) => `/api/public/links/${link}/items/${item}/content`,
  /** Only the beginning, up to `most` bytes. */
  begin: (link: string, item: string, most: number, signal?: AbortSignal) =>
    api.get<Blob>(`/public/links/${link}/items/${item}/content`, { responseType: 'blob', signal, headers: { Range: `bytes=0-${most - 1}` } }),
  downloadAddress: (link: string, item: string) => `/api/public/links/${link}/items/${item}/content?download=1`,
  archiveAddress: (link: string, folder?: string) => `/api/public/links/${link}/archive${query({ folder })}`,
}
