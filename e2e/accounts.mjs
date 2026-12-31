// Throwaway accounts through the real API, and a look at what they store.
//
// An Api keeps its own cookie jar and echoes the CSRF cookie the way the
// browser does, so every request goes through exactly the same checks a
// signed-in browser meets. createAccount makes an account as an administrator
// does (Administration > People > Add person) and then does what that person
// does at their first sign-in: a password of their own, their account key and a
// recovery key.
import { createHmac, randomBytes } from 'node:crypto'
import { readFileSync } from 'node:fs'
import { newAccountKey, newFirstPassword, newRecoveryKey, passwordKeys, sealUnderPassword, sealUnderRecoveryKey, stretchNew } from './account-keys.mjs'
import { ADMIN_FILE, BASE, lit, sql } from './stack.mjs'

const sleep = (ms) => new Promise((r) => setTimeout(r, ms))

export const must = (what, r, ...statuses) => {
  const fine = statuses.length ? statuses.includes(r.status) : r.status >= 200 && r.status < 300
  if (!fine) throw new Error(`${what}: ${r.status} ${r.data?.code ?? r.data?.error ?? ''}`)
  return r.data
}

export class Api {
  /** person ({ email, password, totpSecret }) answers "Confirm it's you" when
   *  the server asks; without one, a request it refuses stays refused. */
  constructor(person = null) {
    this.jar = new Map()
    this.person = person
  }

  headers(method, extra = {}) {
    const h = { Accept: 'application/json', ...extra }
    if (method !== 'GET') Object.assign(h, { Origin: BASE, 'X-CSRF-Token': this.jar.get('avikeep_csrf') ?? '' })
    if (this.jar.size) h.Cookie = [...this.jar].map(([k, v]) => `${k}=${v}`).join('; ')
    return h
  }

  keep(r) {
    for (const c of r.headers.getSetCookie()) {
      const [pair] = c.split(';')
      const i = pair.indexOf('=')
      const k = pair.slice(0, i).trim()
      const v = pair.slice(i + 1).trim()
      if (!v || /max-age=0|expires=thu, 01 jan 1970/i.test(c)) this.jar.delete(k)
      else this.jar.set(k, v)
    }
  }

  /** The answer: { status, data, headers }. `raw` gives data as a Buffer. */
  async send(method, path, { body, type, raw = false, headers = {} } = {}) {
    const r = await fetch(`${BASE}/api${path}`, { method, headers: this.headers(method, { ...(type && { 'Content-Type': type }), ...headers }), body })
    this.keep(r)
    const bytes = Buffer.from(await r.arrayBuffer())
    if (raw && r.ok) return { status: r.status, data: bytes, headers: r.headers }
    let data = {}
    try { data = bytes.length ? JSON.parse(bytes.toString('utf8')) : {} } catch { data = { _raw: bytes.toString('utf8').slice(0, 200) } }
    return { status: r.status, data, headers: r.headers }
  }

  async req(method, path, body, { confirm = true, ...more } = {}) {
    const ask = () => this.send(method, path, { ...more, ...(body !== undefined && { body: JSON.stringify(body), type: 'application/json' }) })
    const answer = await ask()
    if (answer.data.code !== 'REAUTH_REQUIRED' || !this.person || !confirm) return answer
    // What the app does here: "Confirm it's you", then the same request again.
    await this.confirm()
    return ask()
  }

  async confirm() {
    const { email, password, totpSecret } = this.person
    must('confirm it is them', await this.send('POST', '/auth/reauth', {
      type: 'application/json',
      body: JSON.stringify({ sign_in_key: (await keysOf(this, email, password)).signInKey, ...(totpSecret && { code: await nextCode(this.person) }) }),
    }))
  }
}

/** A strong random password. */
export const newPassword = () => 'Aa1!' + randomBytes(18).toString('base64url')

/** Both keys of a password, stretched the way the server says it was. */
export async function keysOf(api, email, password) {
  return passwordKeys(password, must('prelogin', await api.send('POST', '/auth/prelogin', { type: 'application/json', body: JSON.stringify({ email }) })))
}

// ── Authenticator codes (RFC 6238: SHA-1, 30 s, 6 digits) ─────────────────────
function base32(s) {
  const A = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567'
  let bits = ''
  for (const c of s.replace(/=+$/, '').toUpperCase()) { const v = A.indexOf(c); if (v >= 0) bits += v.toString(2).padStart(5, '0') }
  const out = []
  for (let i = 0; i + 8 <= bits.length; i += 8) out.push(parseInt(bits.slice(i, i + 8), 2))
  return Buffer.from(out)
}
/** The code of one half-minute (a step: half-minutes since 1970). */
export function totpAt(secret, step) {
  const counter = Buffer.alloc(8)
  counter.writeBigUInt64BE(BigInt(step))
  const h = createHmac('sha1', base32(secret)).update(counter).digest()
  const o = h[h.length - 1] & 0xf
  return ((h.readUInt32BE(o) & 0x7fffffff) % 1_000_000).toString().padStart(6, '0')
}
/**
 * A code the server takes. Each one works once, so after `lastStep` it has to
 * be a later one: the server takes the next half-minute's code early, and for
 * the one after that a person waits, and so does this.
 */
export async function totp(secret, lastStep = 0) {
  for (;;) {
    const seconds = Date.now() / 1000
    const now = Math.floor(seconds / 30)
    if (lastStep < now) return totpAt(secret, now)
    // Not in the first moments of a half-minute: the server's clock may still
    // be in the one before, and then this code would be two steps early.
    if (lastStep === now && seconds % 30 > 2) return totpAt(secret, now + 1)
    await sleep(250)
  }
}
/** The next code of this person the server takes, wherever it is asked for. */
export const nextCode = (p) => totp(p.totpSecret, Number(sql(`select totp_last_step from users where email = ${lit(p.email)}`)))

// ── Accounts ──────────────────────────────────────────────────────────────────

/** Signs in through the API, with the authenticator code when the account asks for one. */
export async function signInApi(person) {
  const { email, password, totpSecret } = person
  const api = new Api(person)
  const { signInKey } = await keysOf(api, email, password)
  let r = await api.req('POST', '/auth/login', { email, sign_in_key: signInKey })
  if (r.data.code === 'TOTP_REQUIRED' && totpSecret) r = await api.req('POST', '/auth/login', { email, sign_in_key: signInKey, code: await nextCode(person) })
  api.me = must(`sign in as ${email}`, r)
  return api
}

let administrator = null
/** The test server's owner (made by test-stack.mjs), signed in once per run. */
export async function ownerApi({ again = false } = {}) {
  if (again) administrator = null
  administrator ??= await signInApi(JSON.parse(readFileSync(ADMIN_FILE, 'utf8')))
  return administrator
}

/** Makes an example.com account as the server's owner does. The person has not signed in yet. */
export async function newAccount(prefix, name, { role = 'member', fullName = `Test ${name}` } = {}) {
  const email = `${prefix}-${name}@example.com`
  const firstPassword = newFirstPassword()
  const { person } = must(`create ${email}`, await (await ownerApi()).req('POST', '/admin/people', { email, name: fullName, role, password: stretchNew(firstPassword).password }))
  return { role, email, fullName, id: person.id, firstPassword, totpSecret: null }
}

/** The last step of a first sign-in: makes a recovery key for the account's key and returns it as the person sees it. */
export async function saveRecoveryKey(api, accountKey) {
  const shown = newRecoveryKey()
  must('save the recovery key', await api.req('POST', '/auth/recovery-key', sealUnderRecoveryKey(accountKey, shown)))
  return shown
}

/**
 * Makes an account and does what its person does at the first sign-in, up to
 * where the app opens: { …, password, accountKey, recoveryKey, api }.
 */
export async function createAccount(prefix, name, options) {
  const person = await newAccount(prefix, name, options)
  person.api = await signInApi({ email: person.email, password: person.firstPassword })
  person.password = newPassword()
  person.accountKey = newAccountKey()
  const { password, sealKey } = stretchNew(person.password)
  const same = (await keysOf(person.api, person.email, person.password)).signInKey
  must('choose a password', await person.api.req('POST', '/auth/first-password', { password, same_key: same, ...sealUnderPassword(person.accountKey, sealKey) }))
  person.api.person = person
  person.recoveryKey = await saveRecoveryKey(person.api, person.accountKey)
  if (person.role !== 'member') await enableTotp(person)
  return person
}

/** Gives an account an authenticator app, as Settings does. Returns what the QR code there holds. */
export async function enableTotp(person) {
  const { secret, address } = must('two-factor setup', await person.api.req('POST', '/auth/two-factor/setup'))
  person.backupCodes = must('two-factor authentication', await person.api.req('POST', '/auth/two-factor/enable', { code: await totp(secret) })).backup_codes
  person.totpSecret = secret
  return address
}

// ── The same steps in a page (cdp.mjs) ────────────────────────────────────────

/** Fills the sign-in form with the email address and the password, and sends it. */
export async function submitSignIn(b, person, { next = '', password = person.password } = {}) {
  await b.navigate(`${BASE}/login${next ? `?next=${encodeURIComponent(next)}` : ''}`)
  await b.waitFor('!!document.querySelector("#email") && !!document.querySelector("#auth-password")', { label: 'the sign-in form' })
  await b.type('#email', person.email)
  await b.type('#auth-password', password)
  await b.evaluate('document.querySelector("#auth-password").form.requestSubmit()')
}

/** After the password: waits for the six boxes and types the code into them as a person does. The sixth digit sends it. */
export async function submitSignInCode(b, code) {
  const boxes = `[...(document.querySelector('input[autocomplete=one-time-code]')?.parentElement?.querySelectorAll('input') ?? [])]`
  await b.waitFor(`${boxes}.length === 6`, { label: 'the boxes for the code' })
  for (const [i, digit] of [...code].entries()) {
    await b.evaluate(`${boxes}[${i}].focus()`)
    await b.send('Input.insertText', { text: digit })
    await b.waitFor(`${boxes}[${i}].value === ${JSON.stringify(digit)}`, { label: `digit ${i + 1} of the code` })
  }
}

/** Answers "Confirm it's you", which has to be on the page or about to come. */
export async function confirmInPage(b, person) {
  await b.waitFor('!!document.querySelector("[data-testid=reauth] #reauth-password")', { label: '"Confirm it’s you"' })
  await b.type('#reauth-password', person.password)
  if (await b.evaluate('!!document.querySelector("#reauth-code")')) await b.type('#reauth-code', await nextCode(person))
  await b.evaluate('document.querySelector("[data-testid=reauth]").requestSubmit()')
  await b.waitFor('!document.querySelector("[data-testid=reauth]")', { label: 'the confirmation accepted' })
}
