// The tests' own server: starts it, sets it up, removes it.
//
//   node e2e/test-stack.mjs up      builds this checkout and starts it (run it
//                                   again after a code change)
//   node e2e/test-stack.mjs up --no-admin   leaves it as a new server is, with
//                                   its setup page open, to look at by hand
//   node e2e/test-stack.mjs up --office     with the Office service as well, for
//                                   office.mjs (an image of about 5 GB)
//   node e2e/test-stack.mjs down    removes it with everything in it
//
// "up" runs docker-compose.yml as the project "avikeep-test", on ports of
// its own (E2E_PORT, E2E_BACKEND_PORT, E2E_DB_PORT), with fresh secrets and an
// empty database. The first time it also does what a person does with a new
// server, through the same API: the one-time code from the log, the owner with
// their account key and recovery key, and two-factor authentication. The
// scripts then make their accounts as that owner (accounts.mjs).
import { execFileSync, spawnSync } from 'node:child_process'
import { randomBytes } from 'node:crypto'
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { newAccountKey, sealUnderPassword, stretchNew } from './account-keys.mjs'
import { Api, enableTotp, must, newPassword, saveRecoveryKey, signInApi } from './accounts.mjs'
import { ADMIN_FILE, backendLogSince, BASE, compose, ENV_FILE, HOST, PORTS, PROJECT, ROOT, STATE_DIR } from './stack.mjs'

const sleep = (ms) => new Promise((r) => setTimeout(r, ms))

/** The settings: the template a developer copies, with this server's own address, ports and secrets. */
function writeSettings() {
  const own = {
    APP_URL: BASE,
    FRONTEND_ORIGIN: BASE,
    FRONTEND_PORT: PORTS.web,
    BACKEND_PORT: PORTS.backend,
    DB_PORT: PORTS.db,
    DB_PASSWORD: randomBytes(24).toString('hex'),
    SERVER_KEYS: `t${randomBytes(4).toString('hex')}:${randomBytes(32).toString('base64')}`, // a name of its own, as the installer gives: a restore needs that
    WEBAUTHN_RP_ID: HOST,
    WEBAUTHN_RP_ORIGINS: BASE,
  }
  let text = readFileSync(join(ROOT, '.env.example'), 'utf8')
  for (const [k, v] of Object.entries(own)) {
    const line = new RegExp(`^${k}=.*$`, 'm')
    if (!line.test(text)) throw new Error(`.env.example has no ${k}`)
    text = text.replace(line, () => `${k}=${v}`)
  }
  mkdirSync(STATE_DIR, { recursive: true })
  writeFileSync(ENV_FILE, `${text}\nAVIKEEP_STACK=${PROJECT}\nAVIKEEP_ENV_FILE=e2e/.stack/test.env\n`)
}

/** Adds the Office service to the settings: its secret, and the profile that starts it. */
function addOffice() {
  const text = readFileSync(ENV_FILE, 'utf8')
  if (!/^ONLYOFFICE_JWT_SECRET=$/m.test(text)) return
  writeFileSync(ENV_FILE, `${text.replace(/^ONLYOFFICE_JWT_SECRET=$/m, `ONLYOFFICE_JWT_SECRET=${randomBytes(32).toString('hex')}`)}COMPOSE_PROFILES=onlyoffice\n`)
}

/** It answers early, then makes its fonts and starts its two parts again: only after that is it ready. */
async function waitForOffice() {
  console.log('waiting for the Office service...')
  const docker = (...args) => { const r = spawnSync('docker', args, { encoding: 'utf8' }); return `${r.stdout}${r.stderr}`.trim() }
  const service = `${PROJECT}-onlyoffice`
  for (let i = 0; i < 300; i++) {
    const [health, started] = docker('inspect', '-f', '{{.State.Health.Status}} {{.State.StartedAt}}', service).split(' ')
    if (health === 'healthy' && docker('logs', '--since', started, service).includes('ds:converter: started')) return
    await sleep(1000)
  }
  throw new Error(`the Office service did not get ready in 5 minutes; look at: docker logs ${PROJECT}-onlyoffice`)
}

async function waitForServer() {
  for (let i = 0; i < 120; i++) {
    try { const r = await fetch(`${BASE}/api/system/status`); if (r.ok) return await r.json() } catch { /* not yet */ }
    await sleep(1000)
  }
  throw new Error(`no answer from ${BASE} after 2 minutes; look at: docker logs ${PROJECT}-backend`)
}

async function setUp() {
  // The last code in the log: a restart makes a new one.
  const code = [...backendLogSince('1h').matchAll(/Setup code: ([0-9A-Z]{5}(?:-[0-9A-Z]{5}){3})/g)].at(-1)?.[1]
  if (!code) throw new Error('the backend log has no setup code')
  const owner = { email: 'administrator@example.com', password: newPassword(), totpSecret: '' }
  const accountKey = newAccountKey()
  const { password, sealKey } = stretchNew(owner.password)
  must('create the owner', await new Api().req('POST', '/setup/owner', {
    code, company_name: 'E2E tests', full_name: 'Test Administrator', email: owner.email, password, ...sealUnderPassword(accountKey, sealKey),
  }))
  owner.api = await signInApi(owner)
  await saveRecoveryKey(owner.api, accountKey)
  await enableTotp(owner)
  writeFileSync(ADMIN_FILE, JSON.stringify({ email: owner.email, password: owner.password, totpSecret: owner.totpSecret }))
}

async function up(withAdministrator, withOffice) {
  if (!existsSync(ENV_FILE)) writeSettings()
  if (withOffice) addOffice()
  // One image at a time: two builds at once can exhaust a small Docker VM.
  for (const service of ['backend', 'frontend']) {
    console.log(`building the ${service} image...`)
    compose(['build', service])
  }
  compose(['up', '-d', '--remove-orphans'])
  if (withOffice) await waitForOffice()
  const status = await waitForServer()
  if (status.setup_required && !withAdministrator) {
    console.log(`a new server is ready at ${BASE}/setup; its one-time code: docker logs ${PROJECT}-backend`)
    return
  }
  if (status.setup_required) await setUp()
  else if (!existsSync(ADMIN_FILE)) throw new Error('this server is set up, but its administrator is not in e2e/.stack: run "down", then "up"')
  console.log(`the test server is ready at ${BASE}`)
}

/** Removes everything Docker labels as this project, by name, and nothing else. */
function down() {
  const list = (args) => execFileSync('docker', args, { encoding: 'utf8' }).split('\n').filter(Boolean)
  const label = `label=com.docker.compose.project=${PROJECT}`
  const remove = (what, args) => { if (what.length) execFileSync('docker', [...args, ...what], { stdio: 'ignore' }) }
  remove(list(['ps', '-aq', '--filter', label]), ['rm', '-f', '-v'])
  remove(list(['volume', 'ls', '-q', '--filter', label]), ['volume', 'rm'])
  remove(list(['network', 'ls', '-q', '--filter', label]), ['network', 'rm'])
  remove([...new Set(list(['images', '-aq', '--filter', label]))], ['rmi', '-f'])
  rmSync(STATE_DIR, { recursive: true, force: true })
  console.log('the test server is removed')
}

const command = process.argv[2]
const flags = process.argv.slice(3)
if (command === 'up' && flags.every((f) => ['--no-admin', '--office'].includes(f))) await up(!flags.includes('--no-admin'), flags.includes('--office'))
else if (command === 'down') down()
else { console.error('usage: node e2e/test-stack.mjs up [--no-admin] [--office] | down'); process.exitCode = 2 }
