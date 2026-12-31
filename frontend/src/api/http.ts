// http.ts — how the app talks to its server.
//
// The session is a cookie no script can read; the browser sends it along by
// itself. Everything else that belongs to every request is here: the proof
// that it comes from this app, "confirm it's you", and what happens when the
// session, the Vault or the account is not open any more.
import axios, { type AxiosError, type InternalAxiosRequestConfig } from 'axios'

declare module 'axios' {
  interface AxiosRequestConfig {
    /** The app asks by itself, nobody did anything. Such a request does not
     *  count as using the app, or an open tab would never be signed out. */
    background?: boolean
  }
}

type Sent = InternalAxiosRequestConfig & { _confirmed?: boolean; _waited?: number }

export const api = axios.create({ baseURL: '/api' })

// ── Requests that change something ──────────────────────────────────────────
// They need a second token, which belongs to the session and is in a cookie
// this app can read. Another website can neither read it nor send the header.
const CSRF_COOKIE = 'avikeep_csrf'
const CSRF_HEADER = 'X-CSRF-Token'
const BACKGROUND_HEADER = 'X-Background'

function csrfToken(): string {
  return new RegExp(`(?:^|; )${CSRF_COOKIE}=([^;]*)`).exec(document.cookie)?.[1] ?? ''
}

/** The headers for a request that axios does not send: an answer that is read
 *  while it is written, or a last word while the page closes. */
export function writeHeaders(): Record<string, string> {
  return { [CSRF_HEADER]: csrfToken() }
}

api.interceptors.request.use((config) => {
  if (!['get', 'head', 'options'].includes((config.method ?? 'get').toLowerCase())) config.headers.set(CSRF_HEADER, csrfToken())
  if (config.background) config.headers.set(BACKGROUND_HEADER, '1')
  return config
})

// ── Events ──────────────────────────────────────────────────────────────────
// Any request can be the first to find out that something is over. It says so
// here; AuthContext and the Vault listen.

/** The session is over. The detail is a SignOutReason. */
export const SIGNED_OUT_EVENT = 'avikeep:signed-out'
/** Something stands between the person and the app: /auth/me says what. */
export const HELD_BACK_EVENT = 'avikeep:held-back'
/** The Vault is locked on the server (idle limit, "Lock on all devices", a
 *  changed PIN). An open Vault drops what it decrypted. */
export const VAULT_LOCKED_EVENT = 'avikeep:vault-locked'

/** idle: signed out after a time without activity. suspended: an administrator
 *  suspended the account. ended: from another device, by an administrator, or
 *  because the password changed. */
export type SignOutReason = 'idle' | 'suspended' | 'ended'

const SESSION_OVER: Record<string, SignOutReason> = {
  SIGNED_OUT: 'ended', SESSION_TIMEOUT: 'idle', ACCOUNT_DISABLED: 'suspended',
}
const HELD_BACK = new Set([
  'MAINTENANCE_MODE', 'NETWORK_BLOCKED', 'OWN_PASSWORD_REQUIRED', 'RECOVERY_KEY_REQUIRED', 'TWO_FACTOR_REQUIRED',
])

/** Tells the app when this answer means that something is over. The sign-in
 *  page gets some of the same codes; there nobody is signed in and nobody
 *  listens. */
export function announce(code: string): void {
  if (code in SESSION_OVER) window.dispatchEvent(new CustomEvent<SignOutReason>(SIGNED_OUT_EVENT, { detail: SESSION_OVER[code] }))
  else if (HELD_BACK.has(code)) window.dispatchEvent(new CustomEvent(HELD_BACK_EVENT))
  else if (code === 'VAULT_LOCKED') window.dispatchEvent(new CustomEvent(VAULT_LOCKED_EVENT))
}

// ── "Confirm it's you" ──────────────────────────────────────────────────────
// What could take an account away from its owner, or reach into other people's,
// needs a proof of the last ten minutes: an open browser is not enough. The
// server answers REAUTH_REQUIRED until then. ReauthDialog asks for the password,
// and the request that was refused goes out again, once. Requests refused while
// the window is open wait for the same answer.
export type ReauthAnswer = { confirmed: true } | { confirmed: false; message: string }
type ReauthPrompt = (codeRequired: boolean) => Promise<ReauthAnswer>
let reauthPrompt: ReauthPrompt | null = null
let reauthAnswer: Promise<ReauthAnswer> | null = null

/** Sets who asks. Returns the way to take it back. */
export function registerReauthPrompt(prompt: ReauthPrompt): () => void {
  reauthPrompt = prompt
  return () => { if (reauthPrompt === prompt) reauthPrompt = null }
}

// ── A server with its hands full ────────────────────────────────────────────
// Large requests share a budget of memory. One that found no room was not
// looked at (503 BUSY), so sending it again is safe.
const BUSY_TRIES = 4

const pause = (seconds: number) => new Promise<void>((resolve) => { setTimeout(resolve, seconds * 1000) })

api.interceptors.response.use(undefined, async (error: AxiosError<{ code?: unknown; error?: string; code_required?: boolean }>) => {
  const request = error.config as Sent | undefined
  const answer = error.response
  const code = typeof answer?.data?.code === 'string' ? answer.data.code : ''

  announce(code)

  if (code === 'BUSY' && request && (request._waited ?? 0) < BUSY_TRIES) {
    request._waited = (request._waited ?? 0) + 1
    await pause(Math.min(Number(answer?.headers['retry-after']) || 3, 15))
    if (!request.signal?.aborted) return api(request)
  }

  if (code === 'REAUTH_REQUIRED' && answer && request && !request._confirmed && reauthPrompt) {
    reauthAnswer ??= reauthPrompt(answer.data.code_required === true).finally(() => { reauthAnswer = null })
    const said = await reauthAnswer
    if (said.confirmed) {
      request._confirmed = true
      return api(request)
    }
    // The window was closed: nothing was sent, and the page can say so.
    answer.data = { code: 'REAUTH_CANCELLED', error: said.message }
  }
  return Promise.reject(error)
})

/** Opens content that is read while it arrives. Whoever is refused gets the
 *  same as from axios. */
export async function openStream(path: string, signal?: AbortSignal): Promise<ReadableStream<Uint8Array>> {
  const res = await fetch(`/api${path}`, { signal }).catch((err) => {
    throw signal?.aborted ? err : Object.assign(new Error('no answer'), { isAxiosError: true })
  })
  if (res.ok && res.body) return res.body
  const data = await res.json().catch(() => ({})) as { code?: string }
  announce(data.code ?? '')
  throw Object.assign(new Error(`refused (${res.status})`), {
    isAxiosError: true, response: { status: res.status, data, headers: { 'retry-after': res.headers.get('Retry-After') } },
  })
}

/** The address of the live connection. */
export function socketAddress(path: string): string {
  return `${window.location.protocol === 'https:' ? 'wss:' : 'ws:'}//${window.location.host}/api${path}`
}
