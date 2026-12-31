// AVIkeep as get.sh or get.ps1 left it on this computer, used the way its new
// owner uses it: the setup page, the first sign-in with a recovery key and
// two-factor, a file, a restart, and the file again. For the computer it runs
// on only ("--https local").
//
//   node e2e/one-command.mjs <the folder it was installed in> [--safari | --firefox]
//
// DOCKER="sudo docker" if docker needs it. The server must be new: this makes
// its first account. Nothing is removed at the end.
import { spawnSync } from 'node:child_process'
import { randomBytes } from 'node:crypto'
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import net from 'node:net'
import { networkInterfaces, tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { newPassword, totp } from './accounts.mjs'
import { launch } from './cdp.mjs'
import { sleep, T, user } from './suite.mjs'
import { launchOther } from './webdriver.mjs'

const FOLDER = resolve(process.argv[2] ?? '')
// Not Chrome or Edge, but this one.
const OTHER = ['safari', 'firefox'].find((b) => process.argv.includes(`--${b}`))
const settings = Object.fromEntries([...readFileSync(join(FOLDER, '.env'), 'utf8').matchAll(/^([A-Z_]+)=(.*)$/gm)].map((m) => [m[1], m[2]]))
const ORIGIN = settings.FRONTEND_ORIGIN
const TAG = `r${randomBytes(2).toString('hex')}x`
const SHOTS = process.env.E2E_OUT ?? join(tmpdir(), 'avikeep-e2e', `one-command-${TAG}`)
mkdirSync(SHOTS, { recursive: true })

const results = []
const check = (what, ok, detail = '') => { results.push(!!ok); console.log(`${ok ? 'PASS' : 'FAIL'} ${what}${!ok && detail !== '' ? ` - ${String(detail).slice(0, 400)}` : ''}`) }
const same = (what, got, want) => check(what, JSON.stringify(got) === JSON.stringify(want), `got ${JSON.stringify(got)}, not ${JSON.stringify(want)}`)

const [docker, ...first] = (process.env.DOCKER ?? 'docker').split(' ')
/** docker compose in the folder, without any of its settings in the environment. */
function compose(...args) {
  const env = Object.fromEntries(Object.entries(process.env).filter(([k]) => !(k.toUpperCase() in settings)))
  const r = spawnSync(docker, [...first, 'compose', ...args], { cwd: FOLDER, env, encoding: 'utf8', timeout: 300_000, maxBuffer: 64 << 20 })
  if (r.status !== 0) throw new Error(`docker compose ${args.join(' ')} failed: ${(r.stderr || r.stdout || String(r.error)).slice(-800)}`)
  return r.stdout.trim()
}
const healthy = async () => {
  for (let i = 0; i < 120; i++) {
    const r = await fetch(`${ORIGIN}/api/health`).catch(() => null)
    if (r?.status === 200) return
    await sleep(1000)
  }
  throw new Error('the server is not back after two minutes')
}
const reachable = (host) => new Promise((done) => {
  const s = net.connect({ host, port: Number(new URL(ORIGIN).port), timeout: 3000 })
  s.on('connect', () => { s.destroy(); done(true) }).on('timeout', () => { s.destroy(); done(false) }).on('error', () => done(false))
})

let u
const owner = { name: 'Ada Example', email: 'ada@example.com', password: newPassword() }
try {
  same('it is a server for this computer only', [settings.AVIKEEP_HTTPS_MODE, settings.AVIKEEP_BIND, new URL(ORIGIN).hostname], ['local', '127.0.0.1', 'localhost'])
  check('this computer reaches it', await reachable('127.0.0.1'))
  const others = Object.values(networkInterfaces()).flat().filter((a) => a.family === 'IPv4' && !a.internal).map((a) => a.address)
  const open = []
  for (const address of others) if (await reachable(address)) open.push(address)
  same('its network does not', [others.length > 0, open.length], [true, 0])

  const b = OTHER ? await launchOther(OTHER) : await launch()
  if (b.version) console.log(`     ${b.version}`)
  if (!OTHER) await b.send('Network.enable')
  u = user(b, 'Ada', { shots: SHOTS, part: () => 'one-command', base: ORIGIN })

  const code = [...compose('logs', '--no-log-prefix', 'backend').matchAll(/Setup code: ([0-9A-Z]{5}(?:-[0-9A-Z]{5}){3})/g)].at(-1)[1]
  await u.open('/')
  await u.shows('[data-testid=setup-form]', 30_000)
  check('the first visit leads to the setup page', true)
  for (const [field, text] of [['company', 'Example'], ['full-name', owner.name], ['email', owner.email], ['password', owner.password], ['confirm-password', owner.password], ['code', code]]) await u.fill(`#setup-${field}`, text)
  await u.shot('setup')
  await u.submit('#setup-code')
  await u.shows('[data-testid=setup-done]', 60_000)
  await u.click(T('setup.signIn'))
  await u.fill('#email', owner.email)
  await u.fill('#auth-password', owner.password)
  await u.submit('#auth-password')
  await u.shows('[data-testid=recovery-save]', 60_000)
  const recovery = (await u.text('#recovery-key')).replace(/\s/g, '')
  await u.click(T('account.recovery.saved'))
  await u.fill('#recovery-typed', recovery)
  await u.submit('#recovery-typed')
  await u.shows('[data-testid=two-factor-setup]', 40_000)
  owner.totpSecret = (await u.text('#totp-secret')).replace(/\s/g, '')
  await u.fill('#totp-code', await totp(owner.totpSecret))
  await u.submit('#totp-code')
  await u.shows('[data-testid=backup-codes]')
  await u.click(T('account.2fa.codesSaved'))
  await u.shows('#rail-administration', 40_000)
  await u.shot('home')
  check('the owner is made and signed in, with a recovery key and two-factor', true)

  const words = `Written on ${process.platform}, ${TAG}`
  writeFileSync(join(SHOTS, 'Hello.txt'), words)
  await u.go('/files')
  await u.shows('#new-folder-btn')
  if (OTHER) {
    await b.evaluate(`(() => {
      const input = document.querySelector('[data-testid=upload-files]'), given = new DataTransfer()
      given.items.add(new File([${JSON.stringify(words)}], 'Hello.txt', { type: 'text/plain' }))
      input.files = given.files
      input.dispatchEvent(new Event('change', { bubbles: true }))
    })()`)
  } else await u.files('[data-testid=upload-files]', [join(SHOTS, 'Hello.txt')])
  await u.shows('[data-item]', 40_000)
  await u.shot('files')
  const id = await u.attr('[data-item]', 'data-item')
  same('a file comes back as it went in', (await u.get(`/items/${id}/content`)).text, words)

  compose('stop')
  same('stopped, nothing answers', await reachable('127.0.0.1'), false)
  compose('start')
  await healthy()
  await u.open('/files')
  await u.shows('[data-item]', 40_000)
  same('started again: still signed in, and the file is there', (await u.get(`/items/${id}/content`)).text, words)
  const errors = b.logs.filter((l) => l.level === 'exception')
  if (!OTHER) check('no uncaught errors in the browser', errors.length === 0, errors[0]?.text)
} catch (e) {
  check(`the run reached its end (${e.message.split('\n')[0]})`, false)
  console.error(e.stack)
  if (u) await u.b.screenshot(join(SHOTS, 'zz-failure.png')).catch(() => {})
} finally {
  if (u) await u.b.close().catch(() => {})
}
console.log(`\n${results.filter(Boolean).length}/${results.length} checks passed; pictures in ${SHOTS}`)
process.exit(results.every(Boolean) ? 0 : 1)
