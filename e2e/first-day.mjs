// End-to-end test of a server's first day, through the real pages: the owner is
// made on the setup page with the one-time code from the log, saves a recovery
// key and connects an authenticator app; then they add a colleague, who signs in
// with the first password, chooses their own and gets to the app.
//
// It needs a server without accounts, and leaves its owner in e2e/.stack for
// the other tests:
//
//   node e2e/test-stack.mjs up --no-admin
//   node e2e/first-day.mjs
import { existsSync, readFileSync, writeFileSync } from 'node:fs'
import { newPassword, totp } from './accounts.mjs'
import { ACCOUNT_KEY, suite, T } from './suite.mjs'
import { ADMIN_FILE, backendLogSince, BASE, lit, sql } from './stack.mjs'

const s = suite('first-day')
const { check, same } = s
let owner = null
let atOwner = null

/** Saves the recovery key the page shows, and returns it. */
async function keepRecoveryKey(u) {
  await u.shows('[data-testid=recovery-save]', 40_000)
  await u.shot('recovery-key')
  const shown = (await u.text('#recovery-key')).replace(/\s/g, '')
  check(`${u.who}: the recovery key is eight groups of four characters`, /^([0-9A-Z]{4}-){7}[0-9A-Z]{4}$/.test(shown), `${shown.length} characters`)
  await u.click(T('account.recovery.saved'))
  await u.fill('#recovery-typed', `${shown.slice(0, -1)}${shown.at(-1) === '7' ? '8' : '7'}`)
  await u.submit('#recovery-typed')
  await u.alert()
  check(`${u.who}: a mistyped recovery key is noticed`, await u.count('[data-testid=recovery-check]') === 1)
  await u.fill('#recovery-typed', shown.toLowerCase())
  await u.submit('#recovery-typed')
  await u.gone('[data-testid=recovery-check]')
  return shown
}

async function partSetup() {
  if (sql('select count(*) from users') !== '0') throw new Error('this server has accounts already; run "node e2e/test-stack.mjs down", then "up --no-admin"')
  if (existsSync(ADMIN_FILE)) throw new Error(`${ADMIN_FILE} belongs to another server; run "node e2e/test-stack.mjs down"`)
  owner = { email: 'administrator@example.com', password: newPassword(), totpSecret: '' }
  const o = await s.browser('owner')
  await o.open('/')
  await o.b.waitFor(`location.pathname !== '/'`, { label: 'somewhere to begin' })
  await o.shot('first-visit')
  await o.open('/setup')
  await o.shows('[data-testid=setup-form]')
  await o.shot('setup')
  await o.fill('#setup-company', 'E2E tests')
  await o.fill('#setup-full-name', 'Test Administrator')
  await o.fill('#setup-email', owner.email)
  await o.fill('#setup-password', 'summer2026')
  await o.fill('#setup-confirm-password', 'summer2026')
  await o.fill('#setup-code', '00000-00000-00000-00000')
  await o.submit('#setup-code')
  check('an easy password is refused', !!(await o.alert()), await o.alert())
  await o.fill('#setup-password', owner.password)
  await o.fill('#setup-confirm-password', owner.password)
  await o.submit('#setup-code')
  await o.see(T('setup.err.code'), 40_000)
  await o.shot('wrong-code')
  same('with a wrong code there is no account', sql('select count(*) from users'), '0')
  const code = [...backendLogSince('24h').matchAll(/Setup code: ([0-9A-Z]{5}(?:-[0-9A-Z]{5}){3})/g)].at(-1)[1]
  await o.fill('#setup-code', code.toLowerCase())
  await o.submit('#setup-code')
  await o.shows('[data-testid=setup-done]', 40_000)
  await o.shot('done')
  same('the owner is made', sql(`select role || ' ' || status from users where email = ${lit(owner.email)}`), 'owner active')
  const asked = o.sent.filter((r) => r.path === '/setup/owner').at(-1).body
  check('the password never left the browser', !asked.includes(owner.password) && !o.sent.some((r) => r.body.includes(owner.password)))

  await o.click(T('setup.signIn'))
  await o.shows('#auth-password')
  await o.shot('sign-in')
  await o.fill('#email', owner.email)
  await o.fill('#auth-password', owner.password)
  await o.submit('#auth-password')
  await keepRecoveryKey(o)

  await o.shows('[data-testid=two-factor-setup]')
  await o.shot('two-factor')
  owner.totpSecret = (await o.text('#totp-secret')).replace(/\s/g, '')
  await o.fill('#totp-code', await totp(owner.totpSecret))
  await o.submit('#totp-code')
  await o.shows('[data-testid=backup-codes]')
  await o.shot('backup-codes')
  const codes = (await o.text('[data-testid=backup-codes] > div')).split(/\s+/)
  check('there are backup codes to write down', codes.length >= 8 && codes.every((c) => /^[0-9A-F]{5}-[0-9A-F]{5}$/.test(c)), `${codes.length} codes`)
  writeFileSync(ADMIN_FILE, JSON.stringify(owner))
  await o.click(T('account.2fa.codesSaved'))
  await o.shows('#rail-settings')
  await o.see(T('home.check.title'))
  await o.shot('home')
  same('the app is open at Home', await o.path(), '/')
  check('the account key is in this tab only', !!(await o.key()) && !(await o.b.evaluate(`Object.keys(localStorage).some((k) => /key/i.test(k) && localStorage.getItem(k)?.length > 30)`)))
  await o.open('/setup')
  await o.shows('[data-testid=setup-closed]')
  check('the setup page is closed for good', true)
  atOwner = o
}

async function partColleague() {
  const o = atOwner ?? await s.browser('owner')
  if (!atOwner) {
    owner = JSON.parse(readFileSync(ADMIN_FILE, 'utf8'))
    await o.signIn(owner)
  }
  const email = `${s.TAG}-alex@example.com`
  await o.open('/administration/people')
  await o.shows('#add-person')
  await o.shot('people')
  await o.tap('#add-person')
  await o.fill('#person-name', 'Alex Example')
  await o.fill('#person-email', email)
  await o.shot('add-person')
  await o.submit('#person-email')
  await o.shows('[data-testid=first-password]', 40_000)
  await o.shot('hand-over')
  const first = (await o.b.evaluate(`document.querySelector('[data-testid=first-password]').innerText`)).match(/[0-9A-Z]{5}(?:-[0-9A-Z]{5}){3}/)?.[0]
  check('the administrator sees a first password to hand over', !!first)
  check('the server never saw it', !o.sent.some((r) => r.body.includes(first)))

  const a = await s.browser('Alex')
  await a.open('/login')
  await a.fill('#email', email)
  await a.fill('#auth-password', first)
  await a.submit('#auth-password')
  await a.shows('[data-testid=own-password-gate]', 40_000)
  await a.shot('own-password')
  const mine = newPassword()
  await a.fill('#own-password', mine)
  await a.fill('#own-password-again', mine)
  await a.submit('#own-password')
  await keepRecoveryKey(a)
  await a.shows('#rail-settings')
  await a.shot('home')
  check('a member is not asked for two-factor', await a.count('[data-testid=two-factor-gate]') === 0)
  same('and has no Administration', await a.count('#rail-administration'), 0)
  await a.open('/administration/people')
  await a.shows('[data-testid=no-such-page], [data-testid=not-found]')
  await a.shot('no-administration')
  same('the server says the same', sql(`select role || ' ' || status || ' ' || (recovery_verifier is not null) from users where email = ${lit(email)}`), 'member active true')
}

await s.run({ setup: partSetup, colleague: partColleague })
