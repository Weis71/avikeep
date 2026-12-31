// What anybody can ask: how the server is doing, whether it is set up yet, and
// messages to everybody.
import type { SealedKey } from '../utils/accountKey'
import type { PasswordInput } from '../utils/password'
import type { Announcement } from './admin'
import { api } from './http'

/** For the sign-in page. */
export interface SystemStatus {
  company: string
  maintenance: boolean
  maintenance_note: string
  /** A fresh server without an account (pages/Setup.tsx). */
  setup_required: boolean
  /** The check after repeated failures: Cloudflare Turnstile, or none. */
  captcha: '' | 'turnstile'
  /** Passkeys need a server with a host name. */
  passkeys: boolean
}

export interface ComponentHealth { id: string; status: 'operational' | 'degraded' | 'outage'; latency_ms: number; checked_at: string }
/** One UTC day. `expected`: how many checks it could have held since watching
 *  began; fewer checks mean that the server was not running all day. */
export interface HealthDay { date: string; checks: number; ok: number; degraded: number; outage: number; expected: number }
export interface ServiceStatusReport {
  /** major: a part that most of the app needs is down. */
  overall: 'operational' | 'degraded' | 'partial_outage' | 'major_outage' | 'maintenance'
  maintenance: boolean
  checked_at: string
  interval_sec: number
  history_days: number
  monitoring_since: string | null
  components: (ComponentHealth & { uptime_pct: number | null; history: HealthDay[] })[]
}

export const systemApi = {
  status: () => api.get<SystemStatus>('/system/status', { background: true }),
  health: () => api.get<ServiceStatusReport>('/status', { background: true }),
  announcements: () => api.get<{ announcements: Announcement[] }>('/announcements/active', { background: true }),
}

export const setupApi = {
  /** 404 as soon as the server has an owner. */
  status: () => api.get<{ open: boolean }>('/setup/status'),
  createOwner: (data: { code: string; company_name: string; full_name: string; email: string; password: PasswordInput } & SealedKey) =>
    api.post<{ email: string }>('/setup/owner', data),
}
