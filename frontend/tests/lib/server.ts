// A browser and a server, as much of them as src/api/http.ts touches. Import
// this before anything of the app: axios looks around while it loads.
import { setMaxListeners } from 'node:events'
import { createRequire } from 'node:module'

const storage = () => {
  const store = new Map<string, string>()
  return {
    getItem: (k: string) => store.get(k) ?? null,
    setItem: (k: string, v: string) => { store.set(k, v) },
    removeItem: (k: string) => { store.delete(k) },
    clear: () => { store.clear() },
  }
}
/** What the app announced: the event's name, with its detail. */
export const events: string[] = []
export const cookies = { text: 'avikeep_csrf=token-1' }
const page = new EventTarget()
setMaxListeners(0, page)

Object.assign(globalThis, {
  require: createRequire(import.meta.url), // for the Node build of axios, inside this bundle
  document: { get cookie() { return cookies.text } },
  window: {
    location: { protocol: 'https:', host: 'cloud.example.com', origin: 'https://cloud.example.com', pathname: '/', search: '' },
    addEventListener: page.addEventListener.bind(page),
    removeEventListener: page.removeEventListener.bind(page),
    dispatchEvent: (e: CustomEvent) => { events.push([e.type, e.detail].filter(Boolean).join(' ')); return page.dispatchEvent(e) },
  },
  sessionStorage: storage(),
  localStorage: storage(),
})

const { default: axios, AxiosError } = await import('axios')

export interface Sent { method: string; url: string; params?: Record<string, unknown>; body: any; headers: Record<string, string> }
/** Status and body, or null for a request that gets no answer. */
export type Answer = readonly [status: number, body?: unknown, headers?: Record<string, string>] | null

export const sent: Sent[] = []
type Answering = (request: Sent) => Answer | Promise<Answer>
let answer: Answering = () => [200, {}]

/** Sets how the server answers, and forgets what was sent before. */
export function server(answers: Answering): void {
  answer = answers
  sent.length = 0
  events.length = 0
}
export const urls = () => sent.map((r) => r.url)

axios.defaults.adapter = async (config) => {
  const request: Sent = {
    method: config.method ?? 'get', url: config.url ?? '', params: config.params, headers: { ...config.headers } as Record<string, string>,
    body: typeof config.data === 'string' ? JSON.parse(config.data) : config.data ?? {},
  }
  sent.push(request)
  const said = await answer(request)
  if (!said) throw new AxiosError('Network Error', AxiosError.ERR_NETWORK, config)
  const [status, data = {}, headers = {}] = said
  const response = { status, data: structuredClone(data), statusText: '', headers, config }
  if (status < 400) return response
  throw new AxiosError('refused', AxiosError.ERR_BAD_REQUEST, config, null, response)
}
