// One's own account in a real browser: a forgotten password and a lost phone,
// each put right with the recovery key; a changed password, the other devices,
// and a new email address that counts only once it is confirmed. After each step
// it is checked that what only this person can read still opens: the account
// key stays the same.
//
//   node e2e/account.mjs            everything
//   node e2e/account.mjs email      one part
import { createHash } from 'node:crypto'
import { Api, createAccount, enableTotp, keysOf, newPassword, submitSignIn } from './accounts.mjs'
import { assertLocalStack, backendLogSince, lit, sql } from './stack.mjs'
import { suite, T } from './suite.mjs'

assertLocalStack()
const s = suite('account')
const { TAG, check, same } = s
const js = JSON.stringify

const user = (p) => { const [key_check, recovery, two_factor, sessions, email] = sql(`select coalesce(master_key_check, '') || '|' || (recovery_verifier is not null) || '|' || totp_enabled || '|' || (select count(*) from sessions where user_id = users.id) || '|' || email from users where id = ${lit(p.id)}`).split('|'); return { key_check, recovery: recovery === 'true', two_factor: two_factor === 'true', sessions: Number(sessions), email } }
/** The account key in a tab, as a hash: enough to see whether it is the same. */
const keyIn = async (u) => { const key = await u.key(); return key && createHash('sha256').update(key).digest('hex') }
/** What signing in with an address and a password answers. */
const tryPassword = async (email, password) => { const api = new Api(); return (await api.req('POST', '/auth/login', { email, sign_in_key: (await keysOf(api, email, password)).signInKey })).status }

async function password() {
  const mia = await createAccount(TAG, 'mia', { fullName: 'Mia Sand' })
  const home = await s.browser('Mia at home')
  await home.signIn(mia)
  const [before, key] = [user(mia), await keyIn(home)]
  const old = mia.password

  const u = await s.browser('Mia at work')
  await u.open('/login')
  await u.click(T('login.forgotPassword'))
  await u.shows('#recover-key')
  await u.fill('#recover-email', mia.email)
  mia.password = newPassword()
  await u.fill('#recover-password', mia.password)
  const wrong = `${mia.recoveryKey.slice(0, 5)}${mia.recoveryKey[5] === '7' ? '8' : '7'}${mia.recoveryKey.slice(6)}`
  await u.fill('#recover-key', wrong)
  await u.submit('#recover-key')
  check('a mistyped recovery key changes nothing', !!(await u.alert()) && user(mia).sessions === before.sessions)
  await u.shot('mistyped')
  await u.fill('#recover-key', mia.recoveryKey)
  await u.submit('#recover-key')
  await u.see(T('login.resetSuccess'), 60_000)
  await u.shot('new-password')
  check('neither password nor recovery key was sent to the server', !u.sent.some((r) => [mia.password, mia.recoveryKey, mia.recoveryKey.replaceAll('-', '')].some((x) => r.body.includes(x))))
  await home.see(T('login.signedOut.ended'))
  same('every other device is signed out', user(mia).sessions, 0)
  same('the old password is over', await tryPassword(mia.email, old), 401)
  await u.signIn(mia)
  same('the account key is the same, so everything opens', [await keyIn(u), user(mia).key_check], [key, before.key_check])
  check('the recovery key stays', user(mia).recovery)

  // In Settings, with the password one knows.
  await home.signIn(mia)
  await u.go('/settings?section=security')
  await u.shows('[data-testid=change-password]')
  const next = newPassword()
  await u.fill('#current-password', 'not my password')
  await u.fill('#new-password', next)
  await u.submit('#current-password')
  check('a wrong current password changes nothing', !!(await u.alert()))
  await u.fill('#current-password', mia.password)
  await u.submit('#current-password')
  await u.see(T('account.password.changed'), 60_000)
  mia.password = next
  await home.see(T('login.signedOut.ended'))
  same('this device goes on, the others are signed out', user(mia).sessions, 1)
  await home.signIn(mia)
  same('and the key is still the same', await keyIn(home), key)

  // The other devices, from the list in Settings.
  await u.go('/settings?section=privacy')
  await u.go('/settings?section=security')
  await u.shows('[data-testid=sessions]')
  await u.click(T('sec.endOthers'))
  await u.see(T('sec.othersEnded'))
  await home.see(T('login.signedOut.ended'))
  same('“Sign out everywhere else” leaves this one', user(mia).sessions, 1)
}

async function phone() {
  const noah = await createAccount(TAG, 'noah', { fullName: 'Noah Reed' })
  await enableTotp(noah)
  const before = user(noah)
  const u = await s.browser('Noah')
  const withCode = async (code) => {
    await submitSignIn(u.b, noah)
    await u.click(T('login.useBackupCode'), { timeout: 40_000 })
    await u.fill(`input[aria-label=${js(T('account.code.backup'))}]`, code)
    await u.submit('#auth-password')
  }
  const [code] = noah.backupCodes
  await withCode(code)
  await u.shows('#rail-settings', 40_000)
  check('a backup code signs in without the phone', true)
  await u.forget()
  const { sessions } = user(noah)
  await withCode(code)
  await u.see(T('account.err.wrong'), 40_000)
  same('and works only once', user(noah).sessions, sessions)

  await u.click(T('login.lostPhone.link'))
  await u.shows('#recover-current-password')
  await u.shot('lost-phone')
  await u.fill('#recover-email', noah.email)
  await u.fill('#recover-current-password', noah.password)
  await u.fill('#recover-key', noah.recoveryKey)
  await u.submit('#recover-key')
  await u.see(T('login.lostPhone.done'), 60_000)
  same('two-factor is off, and every device signed out', [user(noah).two_factor, user(noah).sessions], [false, 0])
  noah.totpSecret = null
  await u.signIn(noah)
  await u.shows('#rail-settings')
  same('the password alone is enough now, and the key is the same', user(noah).key_check, before.key_check)
  same('and it is written down', sql(`select count(*) from audit_log where target_id = ${lit(noah.id)} and action = '2fa.removed'`), '1')
}

async function email() {
  const lena = await createAccount(TAG, 'lena', { fullName: 'Lena Hart' })
  const taken = await createAccount(TAG, 'olaf', { fullName: 'Olaf Berg' })
  const u = await s.browser('Lena')
  await u.signIn(lena)
  await u.go('/settings?section=profile')
  const ask = async (address) => { await u.fill('#profile-email', address); await u.submit('#profile-email') }
  await ask(lena.email.toUpperCase())
  await u.see(T('emailChange.same'))
  await ask(taken.email)
  await u.see(T('emailChange.taken'))
  const next = `${TAG}-lena.new@example.com`
  const since = new Date().toISOString()
  await ask(next)
  await u.see(T('emailChange.inLog', { email: next }))
  await u.shot('waiting')
  same('the address stays until the new one is confirmed', user(lena).email, lena.email)
  same('and still signs in', await tryPassword(lena.email, lena.password), 200)
  const code = (() => { const log = backendLogSince(since); return log.slice(log.lastIndexOf(`To: ${next}`) + `To: ${next}`.length).match(/\b\d{6}\b/)?.[0] ?? '' })()
  if (!code) throw new Error('the server\'s log has no code for the new address')
  const field = 'input[name=email-change-code]'
  await u.fill(field, code === '000000' ? '111111' : '000000')
  await u.submit(field)
  await u.b.waitFor(`document.querySelector('[aria-live=polite] .text-danger')?.innerText ?? ''`, { label: 'the wrong code is refused' })
  same('a wrong code changes nothing', user(lena).email, lena.email)
  await u.fill(field, code)
  await u.submit(field)
  await u.see(T('emailChange.done'))
  await u.shot('changed')
  same('the new address counts', user(lena).email, next)
  same('the old one no longer signs in', await tryPassword(lena.email, lena.password), 401)
  same('the new one does', await tryPassword(next, lena.password), 200)
  await u.forget()
  await u.signIn({ ...lena, email: next })
  check('and everything opens as before', !!(await u.key()))
}

await s.run({ password, phone, email })
