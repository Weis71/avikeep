// Administration: what owners, administrators and auditors see and do. The
// server asks for a permission on every one of these routes (api/account.ts
// lists them) and writes down whatever changes something.
import type { PasswordInput } from '../utils/password'
import type { Device, Role, Session, SignInEntry, SignInPlace } from './account'
import type { ComponentHealth } from './system'
import type { Person, PublicLink, Space, Visit } from './files'
import { api } from './http'

/** The parameters that say something; the address stays readable. */
function given(o: object): Record<string, unknown> {
  return Object.fromEntries(Object.entries(o).filter(([, v]) => v !== undefined && v !== null && v !== ''))
}

// ── Overview ────────────────────────────────────────────────────────────────

export interface Overview {
  owners: number
  admins: number
  auditors: number
  members: number
  suspended: number
  without_2fa: number
  active_today: number
  sessions: number
  files: number
  files_bytes: number
  versions_bytes: number
  trash_bytes: number
  /** Folder backups that people keep on this server. */
  backups_bytes: number
  confidential_spaces: number
  confidential_bytes: number
  stored_bytes: number
  team_folders: number
  links_open: number
  links_pending: number
  visits_open: number
  alerts_open: number
}
export interface DayValue { date: string; value: number }
/** `shortage`: how urgent it is to make room, in the words of an alert; "" while
 *  there is enough. */
export interface DiskSpace { total_bytes: number; free_bytes: number; shortage: '' | 'medium' | 'high' | 'critical' }
export interface StoragePlace { name: string; disk: DiskSpace | null; waiting_for_deletion?: number }
export interface BackupState {
  on: boolean
  last_good_at: string | null
  last: '' | 'running' | 'done' | 'failed'
  reason: string
  key_saved: boolean
  /** The last good one is too old. */
  late: boolean
}
export interface OverviewAnswer {
  now: Overview
  trends: { sign_ins: DayValue[]; failed_sign_ins: DayValue[]; added_bytes: DayValue[] }
  storage: StoragePlace
  backups: BackupState
  /** Open browser windows. */
  live: number
}
export interface SecurityDay {
  hours: { hour: string; success: number; failed: number }[]
  addresses: { ip: string; count: number; last_seen: string; location: string }[]
  actions: Record<string, number>
  open_alerts: Record<string, number>
  sessions: number
}
/** An address or account with too many failed sign-ins right now. */
export interface WatchedEntry { key: string; kind: 'ip' | 'email'; failures: number; locked: boolean; locked_until?: string }

/** The last 24 hours, and who is locked out or close to it now. */
export interface SecurityAnswer { day: SecurityDay; watched: WatchedEntry[] }

export const overviewApi = {
  get: () => api.get<OverviewAnswer>('/admin/overview'),
  security: () => api.get<SecurityAnswer>('/admin/security'),
}

// ── People and groups ───────────────────────────────────────────────────────

export interface StaffPerson {
  id: string
  email: string
  name: string
  avatar?: string
  role: Role
  status: 'active' | 'suspended'
  status_reason?: string
  created_at: string
  /** Still has the first password. */
  must_change_password: boolean
  password_expires_at: string | null
  recovery_key: boolean
  key_locked: boolean
  two_factor: boolean
  /** Bytes per second; null for no limit. */
  download_limit: number | null
  used_bytes: number
  quota_bytes: number | null
  last_seen: string | null
  sessions: number
  groups: string[]
  /** Whether the person asking may change this account. */
  may_manage: boolean
}
export interface PersonDetails {
  person: StaffPerson
  space_id: string
  groups: { id: string; name: string }[]
  passkeys: number
  /** Confidential spaces nobody else could look after. */
  confidential: { only_member: number; only_manager: number }
  open_sessions: Session[]
}
export interface StaffSession extends Session { user_id: string; email: string; full_name: string }

export const adminPeopleApi = {
  list: (o: { q?: string; role?: string; status?: string; group?: string; limit?: number; offset?: number } = {}) =>
    api.get<{ people: StaffPerson[]; total: number }>('/admin/people', { params: given(o) }),
  exportAddress: '/api/admin/people/export',
  get: (id: string) => api.get<PersonDetails>(`/admin/people/${id}`),
  signIns: (id: string, limit = 50, offset = 0) =>
    api.get<{ history: SignInEntry[]; places: SignInPlace[]; total: number }>(`/admin/people/${id}/sign-ins`, { params: { limit, offset } }),
  sessions: () => api.get<{ sessions: StaffSession[] }>('/admin/sessions'),

  // The first password is made and stretched in the administrator's browser;
  // the server never sees it.
  create: (data: { email: string; name: string; role: Role; password: PasswordInput; quota_bytes?: number | null; groups?: string[] }) =>
    api.post<PersonDetails>('/admin/people', data),
  change: (id: string, data: { name?: string; email?: string; quota_bytes?: number | null; download_limit?: number | null }) =>
    api.patch<PersonDetails>(`/admin/people/${id}`, data),
  setRole: (id: string, role: Role) => api.put<void>(`/admin/people/${id}/role`, { role }),
  suspend: (id: string, reason: string) => api.post<void>(`/admin/people/${id}/suspend`, { reason }),
  reactivate: (id: string) => api.post<void>(`/admin/people/${id}/reactivate`),
  signOut: (id: string) => api.post<void>(`/admin/people/${id}/sign-out`),
  renewPassword: (id: string, password: PasswordInput) => api.post<void>(`/admin/people/${id}/password`, { password }),
  removeTwoFactor: (id: string) => api.delete<void>(`/admin/people/${id}/two-factor`),
  /** `team_folder`: their files become a team folder of this name, looked after
   *  by `manager`. Without it they are deleted. */
  remove: (id: string, data: { confirm: string; team_folder?: string; manager?: string }) =>
    api.delete<void>(`/admin/people/${id}`, { data }),
  endSession: (session: string) => api.delete<void>(`/admin/sessions/${session}`),

  createGroup: (name: string, description: string) => api.post<{ id: string }>('/admin/groups', { name, description }),
  changeGroup: (id: string, name: string, description: string) => api.patch<void>(`/admin/groups/${id}`, { name, description }),
  deleteGroup: (id: string) => api.delete<void>(`/admin/groups/${id}`),
  groupMembers: (id: string) => api.get<{ people: Person[] }>(`/admin/groups/${id}/members`),
  setMember: (group: string, person: string, inside: boolean) =>
    inside ? api.put<void>(`/admin/groups/${group}/members/${person}`) : api.delete<void>(`/admin/groups/${group}/members/${person}`),
}

// ── Spaces, links, visits ───────────────────────────────────────────────────

export interface StaffSpace extends Space { files: number; trash_bytes: number; members: number }

export const adminSpacesApi = {
  list: (o: { kind?: 'personal' | 'team'; q?: string; limit?: number; offset?: number } = {}) =>
    api.get<{ spaces: StaffSpace[]; total: number }>('/admin/spaces', { params: given(o) }),
  create: (data: { name: string; description: string; quota_bytes: number | null; managers: string[] }) =>
    api.post<{ id: string }>('/admin/spaces', data),
  change: (id: string, data: { name?: string; description?: string; quota_bytes?: number | null }) =>
    api.patch<void>(`/admin/spaces/${id}`, data),
  /** A team folder with all that is in it; `confirm` is its name. */
  remove: (id: string, confirm: string) => api.delete<void>(`/admin/spaces/${id}`, { data: { confirm } }),
  visits: () => api.get<{ visits: Visit[] }>('/admin/visits'),
  links: (o: { state?: string; q?: string; limit?: number; offset?: number } = {}) =>
    api.get<{ links: PublicLink[]; more: boolean; waiting: number }>('/admin/links', { params: given(o) }),
  decideLink: (id: string, approve: boolean, note: string) => api.post<{ link: PublicLink }>(`/admin/links/${id}/decide`, { approve, note }),
  removeLink: (id: string) => api.delete<void>(`/admin/links/${id}`),
}

// ── The company's rules and settings ────────────────────────────────────────

export interface Policy {
  require_2fa: boolean
  session_idle_minutes: number | null
  ip_allowlist: string[]
  public_links: 'allowed' | 'approval' | 'disabled'
  link_max_days: number | null
  link_password_required: boolean
  /** Whether AI services of other companies may be used. */
  third_party_ai: boolean
  /** Whether administrators can open personal files (with a reason; the owner
   *  is told). */
  admins_open_personal: boolean
  default_quota_bytes: number | null
  confidential_quota_bytes: number | null
  confidential_creators: 'everyone' | 'administrators'
  trash_days: number
  versions_kept: number
  audit_keep_days: number | null
}
export interface Company { name: string; policy: Policy; maintenance: boolean; maintenance_note: string }
/** `your_address`: where the server sees this browser come from. */
export interface CompanyAnswer { company: Company; your_address: string }
export interface Settings {
  geolocation: boolean
  backups_on: boolean
  backup_hour: number
  backup_daily: number
  backup_weekly: number
  backup_monthly: number
  /** Whether the server has a file to look places up in (read only). */
  places_file: boolean
}
export interface Announcement { id: string; title: string; body: string; active: boolean; created_at: string; expires_at?: string }

export const companyApi = {
  get: () => api.get<CompanyAnswer>('/admin/company'),
  setPolicy: (policy: Policy) => api.put<CompanyAnswer>('/admin/company/policy', policy),
  rename: (name: string) => api.put<CompanyAnswer>('/admin/company/name', { name }),
  setMaintenance: (on: boolean, note: string) => api.put<CompanyAnswer>('/admin/company/maintenance', { on, note }),
  settings: () => api.get<Settings>('/admin/settings'),
  saveSettings: (settings: Settings) => api.put<Settings>('/admin/settings', settings),
  announcements: () => api.get<{ announcements: Announcement[] }>('/admin/announcements'),
  announce: (data: { title: string; body: string; expires_at: string | null }) => api.post<Announcement>('/admin/announcements', data),
  withdrawAnnouncement: (id: string) => api.delete<void>(`/admin/announcements/${id}`),
}

// ── Audit log and alerts ────────────────────────────────────────────────────

export interface AuditEntry {
  seq: number
  at: string
  actor_id: string
  actor_email: string
  actor_role: string
  action: string
  result: string
  target_type: string
  target_id: string
  target_label: string
  space_id: string
  visit_id: string
  ip: string
  location: string
  device: Device
  details: Record<string, unknown>
}
export interface AuditFilter {
  /** Who did it; `about`: whom it is about. */
  actor?: string
  about?: string
  space?: string
  visit?: string
  target?: string
  actions?: string
  result?: string
  q?: string
  from?: string
  to?: string
}
export interface AuditCheck {
  running: boolean
  /** report null: the check itself failed. */
  last: null | {
    at: string
    seconds: number
    report: null | { ok: boolean; checked: number; first_seq: number; last_seq: number; last_hash: string; reason?: string; at?: number }
  }
}

export type AlertSeverity = 'low' | 'medium' | 'high' | 'critical'
export interface Alert {
  id: string
  severity: AlertSeverity
  category: string
  ip?: string
  user_id?: string
  user_email?: string
  count: number
  metadata: Record<string, unknown>
  first_seen: string
  last_seen: string
  resolved_at?: string
  resolved_by?: string
}

export const auditApi = {
  /** Newest first; `before` is the number of the last entry one has. */
  list: (filter: AuditFilter, before?: number, limit = 50) =>
    api.get<{ entries: AuditEntry[]; more: boolean }>('/admin/audit', { params: given({ ...filter, before, limit }) }),
  actions: () => api.get<{ actions: string[] }>('/admin/audit/actions'),
  exportAddress: (format: 'csv' | 'jsonl', filter: AuditFilter) =>
    `/api/admin/audit/export?${new URLSearchParams(given({ ...filter, format }) as Record<string, string>)}`,
  // `background`: the page looks by itself, nobody is doing anything.
  lastCheck: (background = false) => api.get<AuditCheck>('/admin/audit/check', { background }),
  startCheck: () => api.post<void>('/admin/audit/check'),
}

export const alertsApi = {
  list: (o: { severity?: string; category?: string; open?: boolean; limit?: number; offset?: number } = {}) =>
    api.get<{ alerts: Alert[]; total: number }>('/admin/alerts', { params: given({ ...o, open: o.open ? 'true' : undefined }) }),
  resolve: (id: string) => api.post<void>(`/admin/alerts/${id}/resolve`),
}

// ── The server ──────────────────────────────────────────────────────────────

export interface LoadNow {
  timestamp: string
  available: boolean
  cpu_percent: number
  num_cpu: number
  load_1: number
  load_5: number
  load_15: number
  mem_total_bytes: number
  mem_used_bytes: number
  mem_available_bytes: number
  mem_percent: number
  heap_alloc_bytes: number
  heap_sys_bytes: number
  disk_total_bytes: number
  disk_used_bytes: number
  disk_free_bytes: number
  disk_percent: number
  net_rx_bytes_per_sec: number
  net_tx_bytes_per_sec: number
  goroutines: number
  uptime_seconds: number
}
export interface LoadPoint { t: string; cpu: number; mem: number; rx: number; tx: number }
export interface RequestStats {
  window_seconds: number
  total: number
  rps: number
  status_2xx: number
  status_3xx: number
  status_4xx: number
  status_5xx: number
  error_rate_pct: number
  avg_latency_ms: number
  p95_latency_ms: number
  max_latency_ms: number
  in_flight: number
  total_since_boot: number
  series: { t: number; count: number; errors: number }[]
  top_paths: { path: string; count: number; errors: number; avg_ms: number }[]
}
export interface SystemState {
  version: string
  go: string
  started_at: string
  load: LoadNow | null
  history: LoadPoint[]
  requests: RequestStats
  live: number
  storage: StoragePlace
  database: { size_bytes: number }
  mail: { delivers: boolean; how: string }
  passkeys: boolean
  captcha: string
  office: boolean
  components: ComponentHealth[]
}
export interface AIUse { model: string; agent: string; turns: number; failed_turns: number; input_tokens: number; output_tokens: number; cached_tokens: number }

export interface BackupRun {
  id: string
  name: string
  started_by: 'schedule' | 'administrator' | 'command'
  state: 'running' | 'done' | 'failed'
  started_at: string
  finished_at: string | null
  database_bytes: number
  files: number
  file_bytes: number
  /** Copied by this very run. */
  new_files: number
  new_bytes: number
  /** Files the storage could not give. */
  damaged: number
  /** Why it failed, one word; `error` is the same for somebody who knows
   *  servers. */
  reason: string
  error: string
  removed_at: string | null
}
export interface BackupKey { mark: string; made_at: string; retired_at: string | null; saved_at: string | null; saved_by: string; code?: string }
/** `name`: "" is a folder of this server, at `path`. */
export interface BackupPlace { name: string; path: string; disk: DiskSpace | null; same_disk: boolean; problem: string }

export interface Backups { place: BackupPlace; keys: BackupKey[]; runs: BackupRun[] }

export const serverApi = {
  state: (background = false) => api.get<SystemState>('/admin/system', { background }),
  testMail: () => api.post<void>('/admin/system/test-mail'),
  aiUse: () => api.get<{ days: number; models: AIUse[] }>('/admin/ai'),
  backups: (background = false) => api.get<Backups>('/admin/backups', { background }),
  startBackup: (new_place = false) => api.post<void>('/admin/backups', { new_place }),
  showBackupKeys: () => api.post<{ keys: BackupKey[] }>('/admin/backups/key/show'),
  newBackupKey: () => api.post<{ keys: BackupKey[] }>('/admin/backups/key/new'),
  /** Somebody wrote the key down. */
  backupKeySaved: (mark: string) => api.post<void>('/admin/backups/key/saved', { mark }),
}
