// The server an E2E run talks to: its URL, its database (through the Postgres
// container) and its backend log.
//
// It is a server of the tests' own: the compose project "avikeep-test",
// which test-stack.mjs starts with an empty database next to whatever else runs
// on this computer. The scripts make throwaway accounts there and edit database
// rows to simulate what the UI cannot (an office network that changed, a
// tampered audit entry). assertLocalStack refuses any other project, so they
// can never do that to a server with somebody's files in it.
import { execFileSync, spawnSync } from 'node:child_process'
import dns from 'node:dns'
import { readFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

export const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..')
export const PROJECT = 'avikeep-test'
export const HOST = 'avikeep-test.localhost'
export const PORTS = {
  web: Number(process.env.E2E_PORT ?? 8190),
  backend: Number(process.env.E2E_BACKEND_PORT ?? 8191),
  db: Number(process.env.E2E_DB_PORT ?? 5533),
}
export const BASE = `http://${HOST}:${PORTS.web}`
export const PG_CONTAINER = `${PROJECT}-postgres`
export const BACKEND_CONTAINER = `${PROJECT}-backend`
// What test-stack.mjs writes: the server's settings, and its administrator.
// Throwaway secrets, in a folder git ignores; `test-stack.mjs down` deletes it.
export const STATE_DIR = join(ROOT, 'e2e', '.stack')
export const ENV_FILE = join(STATE_DIR, 'test.env')
export const ADMIN_FILE = join(STATE_DIR, 'admin.json')

// Browsers know that every *.localhost name is this machine (RFC 6761). The
// Windows resolver, which Node asks, does not, so fetch() could not reach the
// address people open.
const systemLookup = dns.lookup
dns.lookup = (host, ...rest) => systemLookup(/\.localhost$/i.test(host) ? 'localhost' : host, ...rest)

export const lit = (s) => `'${String(s).replace(/'/g, "''")}'`

/** Refuses to run against anything but the tests' own server, started and set up. */
export function assertLocalStack() {
  const inspect = (c, format) => spawnSync('docker', ['inspect', '-f', format, c], { encoding: 'utf8' })
  for (const c of [PG_CONTAINER, BACKEND_CONTAINER]) {
    const r = inspect(c, '{{index .Config.Labels "com.docker.compose.project"}} {{.State.Running}}')
    if (r.status !== 0 || r.stdout.trim() !== `${PROJECT} true`) throw new Error(`the test server is not running (${c}): start it with "node e2e/test-stack.mjs up"`)
  }
  const env = execFileSync('docker', ['exec', BACKEND_CONTAINER, 'sh', '-c', 'printf %s "$APP_ENV"'], { encoding: 'utf8' }).trim()
  if (env !== 'development') throw new Error(`${BACKEND_CONTAINER} runs with APP_ENV=${env}; refusing`)
  if (sql('select count(*) from users') === '0') throw new Error('the test server has no administrator yet: run "node e2e/test-stack.mjs up" again')
}

/**
 * This process's environment without the names the compose files read: compose
 * prefers a shell's variables to its settings file, and a shell may export some
 * of them (developer tools set ANTHROPIC_*). Nothing but the settings file
 * decides what the test server gets.
 */
export function composeEnv(files = [join(ROOT, 'docker-compose.yml')]) {
  const names = new Set()
  for (const f of files) for (const m of readFileSync(f, 'utf8').matchAll(/\$\{([A-Za-z_][A-Za-z0-9_]*)/g)) names.add(m[1].toUpperCase())
  const env = {}
  const left = []
  for (const [k, v] of Object.entries(process.env)) {
    if (names.has(k.toUpperCase()) || k.toUpperCase().startsWith('COMPOSE_')) left.push(k)
    else env[k] = v
  }
  return { env, left }
}

/** docker compose for the tests' own server. Returns { status, out }, or throws. */
export function compose(args, { env = {}, mayFail = false } = {}) {
  const r = spawnSync('docker', ['compose', '-p', PROJECT, '--project-directory', ROOT, '-f', join(ROOT, 'docker-compose.yml'), '--env-file', ENV_FILE, ...args],
    { cwd: ROOT, env: { ...composeEnv().env, ...env }, stdio: ['ignore', 'pipe', 'pipe'], encoding: 'utf8', maxBuffer: 256 << 20 })
  const out = `${r.stdout ?? ''}${r.stderr ?? ''}`
  if (r.status !== 0 && !mayFail) throw new Error(`docker compose ${args.join(' ')} failed:\n${out.slice(-3000)}`)
  return { status: r.status, out }
}

/**
 * Runs SQL in the test server's database and returns the bare output (tuples
 * only, unaligned, no command tags). The SQL goes in on stdin, so nothing in it
 * is read by a shell. vars become psql variables, for :'name' quoting.
 */
export function sql(q, vars = {}) {
  const args = Object.entries(vars).map(([k, v]) => `-v ${k}=${String(v).replace(/[^A-Za-z0-9@._:/-]/g, '')}`).join(' ')
  return execFileSync('docker', ['exec', '-i', PG_CONTAINER, 'sh', '-c',
    `psql -U "$POSTGRES_USER" -d "$POSTGRES_DB" -X -q -t -A -v ON_ERROR_STOP=1 ${args}`], { input: q, encoding: 'utf8' }).trim()
}

/**
 * The backend's log since an ISO time (development mode logs outgoing email
 * there). Go's logger writes to stderr, which `docker logs` reproduces on its
 * own stderr, so both streams are read.
 */
export function backendLogSince(since) {
  const r = spawnSync('docker', ['logs', '--since', since, BACKEND_CONTAINER], { encoding: 'utf8', maxBuffer: 64 << 20 })
  if (r.error) throw r.error
  return `${r.stdout ?? ''}${r.stderr ?? ''}`
}
