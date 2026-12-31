// The person who is signed in: signing in, what protects the account, sessions,
// notifications and preferences.
import type { SealedKey } from '../utils/accountKey'
import type { PasswordInput, Stretching } from '../utils/password'
import type { RecoveryKeyRecord } from '../utils/recoveryKey'
import { api } from './http'

export type Role = 'owner' | 'admin' | 'auditor' | 'member'

/** One thing Administration lets somebody do (backend/internal/company). The
 *  server checks every request again; here they decide what is shown. */
export type Permission =
  | 'overview.view' | 'people.view' | 'people.manage' | 'groups.manage' | 'spaces.view' | 'spaces.manage' | 'files.open'
  | 'links.view' | 'links.manage' | 'policies.view' | 'policies.manage' | 'audit.view' | 'alerts.view' | 'alerts.manage'
  | 'announcements.manage' | 'system.view' | 'settings.manage' | 'backups.manage'

export interface User {
  id: string
  email: string
  full_name: string
  role: Role
  status: 'active' | 'suspended'
  status_reason?: string
  created_at: string
  totp_enabled: boolean
  /** Still has the first password an administrator made. */
  must_change_password: boolean
  password_expires_at?: string | null
  /** An administrator reset the password: the account key is still sealed
   *  under the one before. */
  key_locked: boolean
  recovery_key_set_at: string | null
  /** An address on this server, or "". */
  avatar: string
}

/** What the company's rules mean for this person. */
export interface CompanyInfo {
  name: string
  maintenance: boolean
  maintenance_note: string
  two_factor_required: boolean
  public_links: 'allowed' | 'approval' | 'disabled'
  link_max_days: number | null
  link_password_required: boolean
  third_party_ai: boolean
  admins_open_personal: boolean
  may_create_confidential: boolean
  office_editor: boolean
  trash_days: number
  versions_kept: number
  /** The largest file the server takes. */
  max_file_bytes: number
}

export interface Me {
  user: User
  /** The fingerprint of the account key; "" while there is none. */
  key_check: string
  /** What is still to be done before the app opens. */
  step: '' | 'password' | 'recovery_key' | 'two_factor'
  /** The server's code when the rules refuse this person right now. */
  blocked: '' | 'MAINTENANCE_MODE' | 'NETWORK_BLOCKED'
  permissions: Permission[]
  storage: { space_id: string; quota_bytes: number | null; used_bytes: number; reserved_bytes: number }
  session_id: string
  /** Signed out after this long without activity; 0 for no such rule. */
  idle_seconds: number
  company: CompanyInfo
}

export interface Device { browser: string; os: string; device: string }

export interface Session {
  id: string
  ip: string
  location: string
  device: Device
  second_factor: boolean
  created_at: string
  last_activity: string
  current: boolean
}

export interface SignInEntry { at: string; action: string; details: Record<string, unknown>; ip: string; location: string; device: Device }
export interface SignInPlace { ip: string; location: string; first_seen: string; last_seen: string; count: number; last_action: string; device: Device }

/** What somebody wants to hear about. Messages about what protects the account
 *  or the Vault are not among these: they always come. */
export interface NotificationPreferences {
  login_alerts: boolean
  share_alerts: boolean
  storage_alerts: boolean
}

/** How dates and times are shown; every one can be "auto". */
export interface UserPreferences {
  /** IANA name, like "Europe/Paris". */
  timezone: string
  /** BCP-47 tag, like "en-GB". */
  locale_region: string
  time_format: 'auto' | '12h' | '24h'
  date_format: 'auto' | 'dmy' | 'mdy' | 'ymd'
  week_start: 'auto' | 'sat' | 'sun' | 'mon'
}

/** A new address that waits for the code sent to it. */
export interface EmailChange {
  new_email: string
  expires_at: string
  /** Seconds until another code may be sent. */
  resend_in: number
  /** A development server without mail: the code is in its log. */
  code_in_log: boolean
  send_failed?: boolean
}

export const authApi = {
  /** How the password of an address is stretched. An address without an
   *  account gets an answer that looks the same. */
  prelogin: (email: string) => api.post<Stretching>('/auth/prelogin', { email }),
  login: (data: { email: string; sign_in_key: string; code?: string; captcha_token?: string }) =>
    api.post<Me & { wrapped_key: string }>('/auth/login', data),
  logout: () => api.post<void>('/auth/logout'),
  me: () => api.get<Me>('/auth/me', { background: true }),
  /** Somebody is in front of the screen, although they ask for nothing. */
  stillHere: () => api.get<Me>('/auth/me'),
  /** Shows that it is really them; good for the next ten minutes. */
  reauth: (data: { sign_in_key: string; code?: string }) => api.post<{ fresh_for_seconds: number }>('/auth/reauth', data),

  /** The account key as it is sealed under the password. wrapped_key is ""
   *  while there is only a first password. */
  key: () => api.get<Stretching & SealedKey>('/auth/key'),
  /** A password is only ever set together with the account key sealed under
   *  it, so nothing encrypted can stay behind an old one. */
  changePassword: (data: { current_key: string; code?: string; password: PasswordInput } & SealedKey) =>
    api.post<void>('/auth/password', data),
  /** In place of the first password. same_key: the new password stretched like
   *  the first one, which shows somebody who chooses the same again.
   *  start_over gives up what an earlier key opened. */
  setOwnPassword: (data: { password: PasswordInput; same_key: string; start_over?: boolean } & SealedKey) =>
    api.post<void>('/auth/first-password', data),
  /** After an administrator's reset: the key is still sealed under the password
   *  before, and under the recovery key. */
  lockedKey: () => api.get<Stretching & { key_check: string }>('/auth/locked-key'),
  openLockedKey: (old_key: string) => api.post<SealedKey>('/auth/locked-key', { old_key }),
  openLockedKeyWithRecovery: (recovery_proof: string) =>
    api.post<{ recovery_wrapped_key: string; key_check: string }>('/auth/locked-key', { recovery_proof }),

  // The recovery key stays in the browser. What belongs to a new one goes to
  // the server in one request, all of it or nothing.
  setRecoveryKey: (data: RecoveryKeyRecord) => api.post<{ replaced: boolean }>('/auth/recovery-key', data),
  recoverKey: (data: { email: string; recovery_proof: string }) =>
    api.post<{ recovery_wrapped_key: string }>('/auth/recover/key', data),
  recoverPassword: (data: { email: string; recovery_proof: string; password: PasswordInput } & SealedKey) =>
    api.post<void>('/auth/recover/password', data),
  recoverTwoFactor: (data: { email: string; sign_in_key: string; recovery_proof: string; captcha_token?: string }) =>
    api.post<void>('/auth/recover/two-factor', data),

  setName: (full_name: string) => api.put<void>('/auth/name', { full_name }),
  getEmailChange: () => api.get<{ email_change: EmailChange | null }>('/auth/email-change'),
  startEmailChange: (email: string) => api.post<{ email_change: EmailChange }>('/auth/email-change', { email }),
  confirmEmailChange: (code: string) => api.post<{ email: string }>('/auth/email-change/confirm', { code }),
  resendEmailChange: () => api.post<{ email_change: EmailChange }>('/auth/email-change/resend'),
  cancelEmailChange: () => api.delete<void>('/auth/email-change'),
  setAvatar: (picture: Blob) => api.put<{ avatar: string }>('/auth/avatar', picture, { headers: { 'Content-Type': picture.type } }),
  removeAvatar: () => api.delete<void>('/auth/avatar'),

  sessions: () => api.get<{ sessions: Session[] }>('/auth/sessions'),
  endSession: (id: string) => api.delete<void>(`/auth/sessions/${id}`),
  endOtherSessions: () => api.delete<void>('/auth/sessions'),
  signIns: (limit = 50, offset = 0) =>
    api.get<{ history: SignInEntry[]; places: SignInPlace[]; total: number }>('/auth/sign-ins', { params: { limit, offset } }),

  getPreferences: () => api.get<UserPreferences>('/auth/preferences', { background: true }),
  setPreferences: (data: UserPreferences) => api.put<UserPreferences>('/auth/preferences', data),
  getNotificationPreferences: () => api.get<NotificationPreferences>('/auth/notifications'),
  setNotificationPreferences: (data: NotificationPreferences) => api.put<NotificationPreferences>('/auth/notifications', data),
}

export const twoFactorApi = {
  setup: () => api.post<{ secret: string; address: string; expires_in: number }>('/auth/two-factor/setup'),
  enable: (code: string) => api.post<{ backup_codes: string[] }>('/auth/two-factor/enable', { code }),
  disable: () => api.post<void>('/auth/two-factor/disable'),
  backupCodesLeft: () => api.get<{ left: number }>('/auth/two-factor/backup-codes'),
  renewBackupCodes: () => api.post<{ backup_codes: string[] }>('/auth/two-factor/backup-codes'),
}

// ── Passkeys ────────────────────────────────────────────────────────────────

export interface Passkey {
  id: string
  name: string
  created_at: string
  last_used_at: string | null
  /** Its counter went backwards, so there may be a copy: it signs nobody in. */
  locked: boolean
  /** Kept in a cloud account of its owner, not only on one device. */
  synced: boolean
  /** Can unlock the account key, and whether it does. */
  key_capable: boolean
  linked: boolean
}

// What the server gets of a finished ceremony: the signed answer and none of
// the browser's extension outputs. One of them is the passkey's PRF secret,
// which opens the account key: it never goes over the network.
const signedAnswer = (credential: object): object => ({ ...credential, clientExtensionResults: {} })

export const passkeysApi = {
  signInBegin: () => api.post<{ publicKey: object }>('/auth/passkeys/sign-in/begin'),
  signInFinish: (credential: object) =>
    api.post<Me & { passkey_id: string; passkey_wrapped_key: string }>('/auth/passkeys/sign-in/finish', signedAnswer(credential)),
  list: () => api.get<{ passkeys: Passkey[]; most: number }>('/auth/passkeys'),
  remove: (id: string) => api.delete<void>(`/auth/passkeys/${id}`),
  addBegin: () => api.post<{ publicKey: object }>('/auth/passkeys/register/begin'),
  addFinish: (credential: object, name: string, key_capable: boolean) =>
    api.post<Passkey>('/auth/passkeys/register/finish', { credential: signedAnswer(credential), name, key_capable }),
  linkBegin: (id: string) => api.post<{ publicKey: object }>(`/auth/passkeys/${id}/link/begin`),
  linkFinish: (id: string, credential: object, wrapped_key: string) =>
    api.post<void>(`/auth/passkeys/${id}/link/finish`, { credential: signedAnswer(credential), wrapped_key }),
}

// ── Notifications ───────────────────────────────────────────────────────────

export interface Notice {
  id: string
  /** What happened; utils/notices.ts has the words. */
  kind: string
  data: Record<string, unknown>
  read_at: string | null
  created_at: string
}

export const notificationsApi = {
  list: () => api.get<{ notifications: Notice[]; unread: number }>('/notifications', { background: true }),
  unread: () => api.get<{ unread: number }>('/notifications/unread', { background: true }),
  /** Without ids: all of them. */
  markRead: (ids?: string[]) => api.post<{ marked: number }>('/notifications/read', { ids: ids ?? [] }),
}
