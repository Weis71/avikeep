// AVIkeep installed the way somebody installs it, on a throwaway stack of its
// own: scripts/install.sh writes the settings, builds the images from this
// checkout and starts docker-compose.selfhost.yml with HTTPS, a folder for the
// files and one for the backups. The certificates come from Pebble, Let's
// Encrypt's own test server (e2e/selfhost/). At the end everything is removed;
// E2E_KEEP=1 keeps it for a look.
//
// What it proves:
//   * one command, fresh secrets, a second run changes nothing
//   * HTTPS: the certificate, plain HTTP sent there, the security headers, and
//     the home-network mode with the server's own certificate authority
//   * without the code nobody makes an account; with it exactly one
//   * a visitor's address is recorded right, also behind a proxy, and nobody
//     can forge it
//   * the first sign-in, live updates, a file and a backup, both encrypted in
//     the folders chosen at install
//   * the server asks nobody outside: its network has no way out
//
//   node e2e/selfhost-setup.mjs
import { execFileSync, spawnSync } from 'node:child_process'
import { createHash, randomBytes, X509Certificate } from 'node:crypto'
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import http from 'node:http'
import https from 'node:https'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import tls from 'node:tls'
import { newAccountKey, sealUnderPassword, stretchNew } from './account-keys.mjs'
import { newPassword, totp } from './accounts.mjs'
import { launch } from './cdp.mjs'
import { lit, ROOT } from './stack.mjs'
import { sleep, T, user } from './suite.mjs'

const PROJECT = 'avikeep-selftest'
const DOMAIN = 'avikeep.test'
const HTTP_PORT = Number(process.env.E2E_SELFHOST_HTTP_PORT ?? 28080)
const HTTPS_PORT = Number(process.env.E2E_SELFHOST_HTTPS_PORT ?? 28443)
const PEBBLE_PORT = Number(process.env.E2E_PEBBLE_PORT ?? 25000)
const ORIGIN = `https://${DOMAIN}:${HTTPS_PORT}`
const RUN_DIR = join(ROOT, 'e2e/selfhost/.run')
const ENV_REL = 'e2e/selfhost/.run/test.env'
const ENV_FILE = join(ROOT, ENV_REL)
const TAG = `r${randomBytes(2).toString('hex')}x`
const SHOTS = process.env.E2E_OUT ?? join(tmpdir(), 'avikeep-e2e', `selfhost-${TAG}`)
// Chosen at install, as Docker sees them.
const [FILES_DIR, BACKUP_DIR] = ['files', 'backups'].map((n) => join(tmpdir(), 'avikeep-e2e', `selfhost-${n}-${TAG}`).replaceAll('\\', '/'))
const BASH = process.env.E2E_BASH ?? (process.platform === 'win32' ? 'C:/Program Files/Git/bin/bash.exe' : 'bash')
// The installer copies the certificate authority of the home-network mode here,
// and so does this test: never over a real installation's.
const CA_COPY = join(ROOT, 'selfhost/avikeep-root-ca.crt')
const js = JSON.stringify
const plain = (s) => String(s ?? '').replace(/\x1b\[[0-9;]*m/g, '')

if (BASH !== 'bash' && !existsSync(BASH)) throw new Error(`no bash at ${BASH}; set E2E_BASH (Git Bash on Windows)`)
if (existsSync(CA_COPY)) throw new Error(`${CA_COPY} exists (a real installation's?): move it away first, this test writes that file`)
mkdirSync(SHOTS, { recursive: true })
mkdirSync(dirname(FILES_DIR), { recursive: true }) // Docker would make it as root's, and only root could tidy up
mkdirSync(RUN_DIR, { recursive: true })
console.log(`run ${TAG}: a new installation at ${ORIGIN}; screenshots in ${SHOTS}`)

const results = []
const check = (what, ok, detail = '') => { results.push(!!ok); console.log(`${ok ? 'PASS' : 'FAIL'} ${what}${!ok && detail !== '' ? ` - ${String(detail).slice(0, 400)}` : ''}`) }
const same = (what, got, want) => check(what, js(got) === js(want), `got ${js(got)}, not ${js(want)}`)

// ── The installation ────────────────────────────────────────────────────────

/** The environment without anything the settings file sets, or compose reads. */
function environment(extra = {}) {
  const set = existsSync(ENV_FILE) ? [...readFileSync(ENV_FILE, 'utf8').matchAll(/^([A-Za-z_][A-Za-z0-9_]*)=/gm)].map((m) => m[1].toUpperCase()) : []
  const env = Object.fromEntries(Object.entries(process.env).filter(([k]) => !set.includes(k.toUpperCase()) && !k.toUpperCase().startsWith('COMPOSE_')))
  return { ...env, E2E_PEBBLE_PORT: String(PEBBLE_PORT), ...extra }
}
function dc(args, { extra = {}, input, mayFail = false } = {}) {
  const r = spawnSync('docker', ['compose', '--project-directory', ROOT, '--env-file', ENV_FILE, ...args],
    { env: environment({ AVIKEEP_ENV_FILE: ENV_REL, ...extra }), encoding: 'utf8', input, timeout: 300_000, maxBuffer: 256 << 20 })
  if (r.status !== 0 && !mayFail) throw new Error(`docker compose ${args.join(' ')} failed: ${plain(r.stderr || r.stdout).slice(-1500)}`)
  return { status: r.status, stdout: r.stdout ?? '', all: plain(`${r.stdout ?? ''}${r.stderr ?? ''}`) }
}
function install(...args) {
  const r = spawnSync(BASH, ['scripts/install.sh', '--env-file', ENV_REL, '--yes', ...args], { cwd: ROOT, encoding: 'utf8', input: '', timeout: 1_800_000, maxBuffer: 64 << 20, env: environment() })
  const out = plain(`${r.stdout ?? ''}${r.stderr ?? ''}`)
  if (r.status !== 0) throw new Error(`install.sh ${args.join(' ')} failed:\n${out.slice(-2500)}`)
  return out
}
/** Removes everything Docker labels as this project, and nothing else. */
function removeProject() {
  const label = `label=com.docker.compose.project=${PROJECT}`
  const list = (...args) => [...new Set(execFileSync('docker', [...args, '--filter', label], { encoding: 'utf8' }).split('\n').filter(Boolean))]
  for (const [found, remove] of [[['ps', '-aq'], ['rm', '-f', '-v']], [['volume', 'ls', '-q'], ['volume', 'rm']], [['network', 'ls', '-q'], ['network', 'rm']], [['images', '-aq'], ['rmi', '-f']]]) {
    const what = list(...found)
    if (what.length) execFileSync('docker', [...remove, ...what], { stdio: 'ignore' })
  }
  return [list('ps', '-aq'), list('volume', 'ls', '-q'), list('network', 'ls', '-q')].flat().length
}
const sql = (q) => dc(['exec', '-T', 'postgres', 'sh', '-c', 'psql -U "$POSTGRES_USER" -d "$POSTGRES_DB" -X -q -t -A -v ON_ERROR_STOP=1'], { input: q }).stdout.trim()
const people = () => sql('select count(*) from users')
const running = (service) => execFileSync('docker', ['inspect', '-f', '{{.Id}} {{.State.StartedAt}}', dc(['ps', '-q', service]).stdout.trim()], { encoding: 'utf8' }).trim()
const addresses = (service) => execFileSync('docker', ['inspect', '-f', '{{range .NetworkSettings.Networks}}{{.IPAddress}} {{end}}', dc(['ps', '-q', service]).stdout.trim()], { encoding: 'utf8' }).trim().split(/\s+/)
/** What lies in a folder of this computer, as root sees it: on Linux the server's files are for its own user only. */
function filesIn(folder) {
  const image = execFileSync('docker', ['inspect', '-f', '{{.Image}}', dc(['ps', '-q', 'backend']).stdout.trim()], { encoding: 'utf8' }).trim()
  const look = (command) => execFileSync('docker', ['run', '--rm', '--network', 'none', '--user', 'root', '--entrypoint', 'sh', '-v', `${folder}:/look:ro`, image, '-c', command], { maxBuffer: 256 << 20 })
  // An archive, not compressed: it has the names as well as the contents.
  return { count: Number(look('find /look -type f | wc -l').toString()), all: look('tar -c -f - -C /look .') }
}

// ── Asking it ───────────────────────────────────────────────────────────────

let root = null // Pebble's certificate authority
/** A request over HTTPS (the chain checked against `ca`), or over plain HTTP. */
function ask(method, path, { body, headers = {}, ca = root, secure = true } = {}) {
  return new Promise((resolve, reject) => {
    const data = body === undefined ? undefined : js(body)
    const options = {
      method, path, agent: false,
      headers: { Host: secure ? `${DOMAIN}:${HTTPS_PORT}` : DOMAIN, ...(data ? { 'Content-Type': 'application/json', 'Content-Length': Buffer.byteLength(data) } : {}), ...headers },
      ...(secure ? { host: '127.0.0.1', port: HTTPS_PORT, servername: DOMAIN, ca } : { host: '127.0.0.1', port: HTTP_PORT }),
    }
    const req = (secure ? https : http).request(options, (res) => {
      const chunks = []
      res.on('data', (c) => chunks.push(c))
      res.on('end', () => {
        const text = Buffer.concat(chunks).toString('utf8')
        let json = {}
        try { json = JSON.parse(text) } catch { /* a page */ }
        resolve({ status: res.statusCode, headers: res.headers, text, json })
      })
    })
    req.on('error', reject)
    req.setTimeout(20_000, () => req.destroy(new Error(`${method} ${path}: no answer`)))
    req.end(data)
  })
}
/** Sets the server up, or tries to; again after a rest if it says "too many". */
async function setUp(change, options) {
  const { password, sealKey } = stretchNew(owner.password)
  const body = { code: '', company_name: owner.company, full_name: owner.name, email: owner.email, password, ...sealUnderPassword(newAccountKey(), sealKey), ...change }
  for (;;) {
    const r = await ask('POST', '/api/setup/owner', { body, ...options })
    if (r.status !== 429) return r
    await sleep(1000 * Number(r.headers['retry-after'] ?? 5))
  }
}
/** The certificate a browser would get; `authorized` when it chains to `ca`. */
const certificate = (ca) => new Promise((resolve, reject) => {
  const socket = tls.connect({ host: '127.0.0.1', port: HTTPS_PORT, servername: DOMAIN, ca }, () => {
    const cert = socket.getPeerCertificate(true)
    let top = cert
    while (top.issuerCertificate && top.issuerCertificate.fingerprint256 !== top.fingerprint256) top = top.issuerCertificate
    resolve({ authorized: socket.authorized, cert, top: top.fingerprint256 })
    socket.end()
  })
  socket.on('error', reject)
  socket.setTimeout(8000, () => socket.destroy(new Error('no TLS')))
})
async function waitFor(what, ask, seconds = 180) {
  let last = ''
  for (const end = Date.now() + seconds * 1000; Date.now() < end; await sleep(1000)) {
    try { const r = await ask(); if (r) return r } catch (e) { last = e.message }
  }
  throw new Error(`${what}: not within ${seconds} seconds (${last})\n${dc(['logs', '--tail', '30', 'caddy'], { mayFail: true }).all}`)
}

const owner = { company: `Installation ${TAG}`, name: 'Ada Owner', email: `ada-${TAG}@${DOMAIN}`, password: newPassword() }
let u = null

try {
  // ═══ Installing ═════════════════════════════════════════════════════════════
  removeProject() // what an earlier run left, if it was stopped half-way
  rmSync(ENV_FILE, { force: true })
  install('--https', 'letsencrypt', '--domain', DOMAIN, '--email', `admin@${DOMAIN}`, '--http-port', String(HTTP_PORT), '--https-port', String(HTTPS_PORT), '--bind', '127.0.0.1', '--files-dir', FILES_DIR, '--backup-dir', BACKUP_DIR, '--no-start')
  const settings = readFileSync(ENV_FILE, 'utf8')
  check('the settings are written with fresh secrets',
    /^SERVER_KEYS=[A-Za-z0-9][\w-]*:[A-Za-z0-9+/_-]{43}=?$/m.test(settings) && /^DB_PASSWORD=\S{32,}$/m.test(settings) && settings.includes(`\nFRONTEND_ORIGIN=${ORIGIN}\n`)
      && settings.includes(`\nAVIKEEP_FILES_DIR=${FILES_DIR}\n`) && settings.includes(`\nBACKUP_DIR=${BACKUP_DIR}\n`), settings.replace(/^((?:SERVER_KEYS|DB_PASSWORD)=).*$/gm, '$1…').slice(-900))
  // This test's own: its project name, Pebble, and a network range of its own.
  writeFileSync(ENV_FILE, settings
    .replace(/^COMPOSE_FILE=(.*)$/m, (_, v) => `COMPOSE_FILE=${v}:e2e/selfhost/compose.pebble.yml`)
    .replace(/^AVIKEEP_SUBNET=.*$/m, 'AVIKEEP_SUBNET=172.31.241.0/24')
    .concat(`\nCOMPOSE_PROJECT_NAME=${PROJECT}\n`))
  const secrets = readFileSync(ENV_FILE, 'utf8')
  console.log('installing: this builds the images (several minutes the first time)...')
  let out = install()
  writeFileSync(join(SHOTS, 'install.log'), out)
  const code = /Setup code:\s+([0-9A-Z]{5}(?:-[0-9A-Z]{5}){3})/.exec(out)?.[1]
  same('one command starts the server, and shows where to go on and the code', [!!code, out.includes(`${ORIGIN}/setup`), dc(['ps', '--status', 'running', '--services']).stdout.split('\n').filter(Boolean).sort()], [true, true, ['backend', 'caddy', 'frontend', 'pebble', 'postgres']])
  const before = running('backend')
  out = install()
  same('a second time it shows the same code, keeps the secrets and restarts nothing', [out.includes(code), readFileSync(ENV_FILE, 'utf8') === secrets, out.includes('Building the images'), running('backend') === before], [true, true, false, true])

  // ═══ HTTPS ══════════════════════════════════════════════════════════════════
  dc(['cp', 'pebble:/test/certs/pebble.minica.pem', join(RUN_DIR, 'pebble-minica.pem')])
  root = await new Promise((resolve, reject) => https.get({ host: '127.0.0.1', port: PEBBLE_PORT, path: '/roots/0', ca: readFileSync(join(RUN_DIR, 'pebble-minica.pem')), servername: 'localhost', agent: false }, (res) => {
    let text = ''
    res.on('data', (c) => { text += c })
    res.on('end', () => resolve(text))
  }).on('error', reject))
  const peer = await waitFor('a certificate', async () => { const p = await certificate(root); return p.authorized && p })
  same('the certificate is for this name, from the authority that was asked', [peer.cert.subjectaltname, peer.top], [`DNS:${DOMAIN}`, new X509Certificate(root).fingerprint256])
  const moved = await ask('GET', '/files?from=e2e', { secure: false })
  same('plain HTTP is sent to HTTPS', [[301, 308].includes(moved.status), moved.headers.location], [true, `https://${DOMAIN}/files?from=e2e`])
  const rules = /\n\s*location \/ \{[^}]*?add_header Content-Security-Policy "([^"]+)" always;/.exec(readFileSync(join(ROOT, 'frontend/nginx.conf'), 'utf8'))[1].replaceAll('$http_host', `${DOMAIN}:${HTTPS_PORT}`)
  const page = (await ask('GET', '/login')).headers
  same('the page has its security headers, and the server doesn’t say what it runs on',
    [page['strict-transport-security'], page['content-security-policy'], page['x-content-type-options'], page['x-frame-options'], page['referrer-policy'], page['permissions-policy'], page['cross-origin-opener-policy'], page.server],
    ['max-age=63072000', rules, 'nosniff', 'DENY', 'strict-origin-when-cross-origin', 'camera=(), microphone=(), geolocation=(), payment=()', 'same-origin', undefined])

  // ═══ Nobody without the code ════════════════════════════════════════════════
  const wrong = code === 'ABCDE-FGHJK-MNPQR-STVWX' ? '0BCDE-FGHJK-MNPQR-STVWX' : 'ABCDE-FGHJK-MNPQR-STVWX'
  const status = await ask('GET', '/api/system/status')
  same('the server says that it is new, but not the code', [status.json.setup_required, status.text.includes(code.slice(0, 5))], [true, false])
  const refused = [await setUp({}), await setUp({ code: wrong }), await setUp({ code: wrong }, { headers: { 'X-Forwarded-For': '6.6.6.6', 'X-Real-IP': '7.7.7.7', 'CF-Connecting-IP': '8.8.4.4' } })]
  same('without the code, or with a wrong one, nothing is made', [refused.map((r) => `${r.status} ${r.json.code}`), people()], [Array(3).fill('403 SETUP_CODE_INVALID'), '0'])
  const seen = () => sql(`select ip from audit_log where action = 'server.setup_refused' order by seq`).split('\n')
  const [first, second, forged] = seen()
  check('a visitor can’t forge the address that is recorded', first === second && second === forged && ![...addresses('caddy'), ...addresses('frontend')].includes(forged), seen().join(', '))
  // Behind a proxy of one's own (this computer plays it): the visitor typed
  // 6.6.6.6, and the proxy added the address it really saw.
  dc(['up', '-d', '--no-deps', 'caddy'], { extra: { AVIKEEP_HTTPS_MODE: 'behind-proxy' } })
  const proxied = { secure: false, headers: { 'X-Forwarded-For': '6.6.6.6, 203.0.113.9', 'X-Forwarded-Proto': 'https' } }
  await waitFor('the mode behind a proxy', async () => (await ask('GET', '/api/setup/status', proxied)).status === 200, 60)
  await setUp({ code: wrong }, proxied)
  same('behind a proxy the visitor’s real address is recorded', seen().at(-1), '203.0.113.9')
  dc(['up', '-d', '--no-deps', 'caddy'])
  await waitFor('the certificate again', async () => (await certificate(root)).authorized)

  // ═══ The first account, in a browser ════════════════════════════════════════
  const pin = createHash('sha256').update(new X509Certificate(peer.cert.raw).publicKey.export({ type: 'spki', format: 'der' })).digest('base64')
  const b = await launch({ args: [`--host-resolver-rules=MAP ${DOMAIN} 127.0.0.1`, `--ignore-certificate-errors-spki-list=${pin}`] })
  u = user(b, 'owner', { shots: SHOTS, part: () => 'installed', base: ORIGIN })
  await b.send('Network.enable')
  let live = 0
  b.on('Network.webSocketHandshakeResponseReceived', (e) => { live = e.response.status })
  await u.open('/login')
  // An antivirus that scans HTTPS shows a page of its own here, because no
  // computer trusts the test's certificate.
  const instead = await b.evaluate('document.getElementById("root") ? "" : `${document.title} | ${document.body?.innerText ?? ""}`.slice(0, 240)')
  if (instead) throw new Error(`the browser was shown another page (an antivirus that scans HTTPS?): ${instead}`)
  await u.shows('[data-testid=setup-form]', 30_000)
  for (const [field, text] of [['company', owner.company], ['full-name', owner.name], ['email', owner.email], ['password', owner.password], ['confirm-password', owner.password], ['code', code.toLowerCase().replaceAll('-', ' ').replaceAll('0', 'o')]]) await u.fill(`#setup-${field}`, text)
  await u.shot('setup')
  await u.submit('#setup-code')
  await u.shows('[data-testid=setup-done]', 40_000)
  same('the code makes one account: the owner', sql(`select role || ' ' || status || ' ' || email from users`), `owner active ${owner.email}`)
  same('the company has its name, and the log its first entries', [sql('select name from company'), sql(`select count(*) from audit_log where action = 'server.set_up'`)], [owner.company, '1'])
  const again = await setUp({ code, email: `second-${TAG}@${DOMAIN}` })
  same('afterwards the code does nothing, and nobody can sign up', [again.status, (await ask('GET', '/api/setup/status')).status, (await ask('POST', '/api/auth/register', { body: {} })).status, people()], [404, 404, 404, '1'])

  await u.open('/login')
  await u.see(T('login.privateServer'))
  await u.fill('#email', owner.email)
  await u.fill('#auth-password', owner.password)
  await u.submit('#auth-password')
  await u.shows('[data-testid=recovery-save]', 40_000)
  const recovery = await u.text('#recovery-key')
  await u.click(T('account.recovery.saved'))
  await u.fill('#recovery-typed', recovery)
  await u.submit('#recovery-typed')
  await u.shows('[data-testid=two-factor-setup]', 40_000)
  await u.fill('#totp-code', await totp((await u.text('#totp-secret')).replace(/\s/g, '')))
  await u.submit('#totp-code')
  await u.shows('[data-testid=backup-codes]')
  await u.click(T('account.2fa.codesSaved'))
  await u.shows('#rail-administration', 40_000)
  await u.shot('home')
  same('the owner is in, with a recovery key and two-factor', sql(`select (recovery_verifier is not null) || ' ' || totp_enabled from users`), 'true true')
  await waitFor('the live connection', async () => live !== 0, 30)
  same('live updates work through both web servers', live, 101)

  // ═══ A file and a backup ════════════════════════════════════════════════════
  const words = `Nobody reads this on the disk ${TAG}`
  writeFileSync(join(SHOTS, `Contract-${TAG}.txt`), words)
  await u.go('/files')
  await u.shows('#new-folder-btn') // the folder's page (Home has an upload button too)
  await u.files('[data-testid=upload-files]', [join(SHOTS, `Contract-${TAG}.txt`)])
  await u.shows(`[data-item]`, 40_000)
  await u.shot('uploaded')
  const item = sql(`select id from items where name = ${lit(`Contract-${TAG}.txt`)}`)
  same('a file comes back as it went in', (await u.get(`/items/${item}/content`)).text, words)
  const stored = filesIn(FILES_DIR)
  same('and lies encrypted in the folder chosen at install', [stored.count > 0, stored.all.includes(TAG) || stored.all.includes('Nobody reads')], [true, false])
  const backup = dc(['exec', '-T', 'backend', './avikeep', 'backup'], { mayFail: true })
  const copies = filesIn(BACKUP_DIR)
  same('a backup is made in the other folder, encrypted too', [backup.status, copies.count > 1, copies.all.includes(TAG) || copies.all.includes(DOMAIN)], [0, true, false])
  if (backup.status !== 0) console.log(backup.all.slice(-600))

  // ═══ What it needs, and whom it asks ════════════════════════════════════════
  // "What you need" in SELF-HOSTING.md: well under 1 GB while it runs.
  const units = { B: 1, KiB: 1024, MiB: 1024 ** 2, GiB: 1024 ** 3 }
  const memory = execFileSync('docker', ['stats', '--no-stream', '--format', '{{.Name}} {{.MemUsage}}', ...dc(['ps', '-q']).stdout.trim().split(/\s+/)], { encoding: 'utf8' }).split('\n').filter((l) => l && !l.includes('pebble'))
    .reduce((sum, l) => { const [, n, unit] = /\s([\d.]+)([KMG]?i?B)\s*\//.exec(l); return sum + n * units[unit] }, 0)
  check('all of it runs in less than 750 MB of memory', memory > 0 && memory < 750 * 1024 ** 2)
  console.log(`     it uses ${Math.round(memory / 1024 ** 2)} MB`)
  const log = plain(dc(['logs', '--no-log-prefix', 'backend']).all).split('\n')
  const outside = log.filter((l) => /dial tcp|no such host|i\/o timeout|TLS handshake|network is unreachable|\.com\b/i.test(l) && !l.includes(DOMAIN))
  same('the server asked nobody outside', [execFileSync('docker', ['network', 'inspect', '-f', '{{.Internal}}', `${PROJECT}_avikeep`], { encoding: 'utf8' }).trim(), outside], ['true', []])
  const answers = log.map((l) => / (?:GET|POST|PUT|PATCH|DELETE|HEAD) (\S+) (\d{3}) /.exec(l)).filter(Boolean)
  same('no request ended in an error of the server, and none of the app’s was one too many',
    [answers.length > 20, answers.filter(([, path, code_]) => code_ >= '500' || (code_ === '429' && path !== '/api/setup/owner')).map((a) => a[0])], [true, []])
  const errors = b.logs.filter((l) => l.level === 'exception' || (l.level === 'error' && !/Failed to load resource|\b(40[0-9]|429)\b/i.test(l.text)))
  if (errors.length) writeFileSync(join(SHOTS, 'browser-errors.txt'), errors.map((l) => `${l.level}: ${l.text}`).join('\n'))
  check('no unexpected errors in the browser', errors.length === 0, `${errors.length}, ${errors.filter((l) => /kaspersky/i.test(l.text)).length} of them from an antivirus: ${errors[0]?.text}`)

  // ═══ At home: the server's own certificate authority ════════════════════════
  writeFileSync(ENV_FILE, readFileSync(ENV_FILE, 'utf8').replace(/^AVIKEEP_HTTPS_MODE=.*$/m, 'AVIKEEP_HTTPS_MODE=local-ca'))
  out = install()
  writeFileSync(join(SHOTS, 'install-local-ca.log'), out)
  check('run again, the installer says that the first account exists', out.includes(`The first account exists. Sign in at ${ORIGIN}`), out.slice(-400))
  const own = readFileSync(CA_COPY, 'utf8')
  const home = await waitFor('the certificate of the home network', async () => { const p = await certificate(own); return p.authorized && p })
  same('it hands out the server’s own authority with its true fingerprint', [/SHA-256 fingerprint there: ([0-9A-F:]{95})/.exec(out)?.[1], home.cert.subjectaltname], [new X509Certificate(own).fingerprint256, `DNS:${DOMAIN}`])
  same('and the page is there', (await ask('GET', '/login', { ca: own })).status, 200)
} catch (e) {
  check(`the run reached its end (${e.message.split('\n')[0]})`, false)
  console.error(e)
  if (u) await u.b.screenshot(join(SHOTS, 'zz-failure.png')).catch(() => {})
  for (const service of ['backend', 'caddy']) writeFileSync(join(SHOTS, `${service}.log`), dc(['logs', service], { mayFail: true }).all)
} finally {
  if (u) await u.b.close().catch(() => {})
  if (process.env.E2E_KEEP === '1') console.log(`kept as the project ${PROJECT}; another run removes it`)
  else {
    // The folders belong to the server's user; on Linux only root may empty them.
    try { dc(['run', '--rm', '--no-deps', '-T', '--user', 'root', '--entrypoint', 'sh', 'backend', '-c', 'find /data/storage /data/backups -mindepth 1 -delete; chmod 777 /data/storage /data/backups'], { mayFail: true }) } catch { /* nothing was installed */ }
    const left = removeProject()
    for (const what of [RUN_DIR, CA_COPY, FILES_DIR, BACKUP_DIR]) rmSync(what, { recursive: true, force: true })
    same('nothing of it is left', [left, [RUN_DIR, CA_COPY, FILES_DIR, BACKUP_DIR].filter((p) => existsSync(p))], [0, []])
  }
  const passed = results.filter(Boolean).length
  console.log(`\n${passed}/${results.length} checks passed`)
  process.exitCode = passed === results.length ? 0 : 1
}
