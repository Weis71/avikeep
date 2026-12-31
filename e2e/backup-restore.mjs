// A backup, and the server lost: what somebody does who follows "Restoring" in
// SELF-HOSTING.md. A backup is made and its key written down on the page, the
// server is removed with everything in it, and a new one, with other secrets,
// gets the backup. Then everybody signs in as before and finds their things:
// files, sharing, the Vault, a confidential space. What was made after the
// backup is gone, and the browsers say so.
//
// This replaces the tests' own server. What other suites left on it before the
// backup is still there afterwards.
//
//   node e2e/backup-restore.mjs
import { execFileSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { createAccount, must, ownerApi } from './accounts.mjs'
import { ADMIN_FILE, assertLocalStack, BACKEND_CONTAINER, BASE, compose, lit, ROOT, sql } from './stack.mjs'
import { suite, T } from './suite.mjs'

assertLocalStack()
const s = suite('backup-restore')
const { TAG, check, same } = s
const js = JSON.stringify
const OWNER = readFileSync(ADMIN_FILE, 'utf8')
const COPY = join(s.SHOTS, 'backups') // the disk elsewhere
const PIN = '730492'

const sha = (data) => createHash('sha256').update(data).digest('hex')
const tests = (...args) => execFileSync(process.execPath, [join(ROOT, 'e2e/test-stack.mjs'), ...args], { stdio: ['ignore', 'ignore', 'inherit'] })
const docker = (...args) => execFileSync('docker', args, { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] })
/** What must be the same afterwards, for everybody on the server. */
const counted = () => sql(`select (select count(*) from users) || ' people, ' || (select count(*) from items) || ' files and folders, ' || (select count(*) from grants) || ' shares, ' || (select count(*) from links) || ' links, ' || (select count(*) from groups) || ' groups, ' || (select count(*) from workspace_documents) || ' documents, ' || (select count(*) from vault_items) || ' Vault entries, ' || (select count(*) from vault_space_items) || ' confidential files'`)

async function putFile(p, name, text) {
  const space = sql(`select id from spaces where owner_id = ${lit(p.id)}`)
  const about = Buffer.from(js({ space_id: space, parent_id: null, name, size: Buffer.byteLength(text), mime: 'text/plain', conflict: 'ask' })).toString('base64')
  must('upload', await p.api.send('POST', '/uploads/whole', { type: 'application/octet-stream', headers: { 'X-Upload': about }, body: Buffer.from(text) }))
  return sql(`select id from items where space_id = ${lit(space)} and name = ${lit(name)}`)
}

// ── In the Vault ────────────────────────────────────────────────────────────
async function openVault(u, first = false) {
  await u.go('/vault')
  await u.fill(first ? '#vault-new-pin' : '#vault-pin', PIN)
  if (first) await u.fill('#vault-new-pin-again', PIN)
  await u.click(T(first ? 'vaultx.newPin.save' : 'vault.pin.unlockAction'))
  await u.shows('#vault-tab-spaces', 40_000)
}
async function addNote(u, name) {
  await u.click(T('vault.addItem'))
  await u.pick(T('vault.itemNote'))
  await u.b.waitFor(`(() => { const l = [...document.querySelectorAll('[role=dialog] label')].find((e) => e.innerText.replace('*', '').trim() === ${js(T('vault.name'))}); const f = l?.parentElement?.querySelector('input'); f?.focus(); return !!f && document.activeElement === f })()`, { label: 'the name of the note' })
  await u.b.send('Input.insertText', { text: name })
  await u.clickInWindow(T('common.create'))
  await u.gone('[role=dialog]')
  await u.see(name)
}
const entry = (u, name) => u.b.waitFor(`[...document.querySelectorAll('[data-entry]')].find((e) => e.querySelector('button[title]')?.title === ${js(name)})?.dataset.entry ?? ''`, { timeout: 40_000, label: `${name} in the space` })

async function restoring() {
  const ida = await createAccount(TAG, 'ida', { fullName: 'Ida Lund' })
  const jan = await createAccount(TAG, 'jan', { fullName: 'Jan Vos' })
  const plan = `The plan of ${TAG}.\n`
  const planId = await putFile(ida, 'Plan.txt', plan)
  must('share', await ida.api.req('PUT', `/access/item/${planId}`, { user_id: jan.id, role: 'viewer' }))

  const u = await s.browser('Ida')
  await u.signIn(ida)
  await openVault(u, true)
  const [kept, lost] = [`Kept-${TAG}`, `Lost-${TAG}`]
  await addNote(u, kept)
  await u.tap('#vault-tab-spaces')
  await u.tap('#new-confidential')
  await u.fill('#ask-name-field', `Salaries-${TAG}`)
  await u.submit('#ask-name-field')
  await u.shows('[data-space-open]', 30_000)
  const space = await u.attr('[data-space-open]', 'data-space-open')
  const secret = s.file(`Salaries-${TAG}.txt`, `Ida earns 4711 (${TAG})\n`)
  await u.files('[data-testid=space-files]', [secret.path])
  const secretId = await entry(u, secret.name)

  // ── The backup, and its key on paper ──
  const o = await s.browser('Owner')
  await o.signIn(JSON.parse(OWNER))
  await o.go('/administration/backups')
  await o.tap('#show-backup-key')
  await o.clickInWindow(T('admin.backup.keyShow'))
  await o.shows('[data-testid=backup-key-code]')
  const key = (await o.text('[data-testid=backup-key-code]')).trim()
  check('the page shows the backup key to write down', /^BACK(-[0-9A-Z]{4}){7}$/.test(key))
  // (A server that was restored knows already that somebody has it.)
  if (await o.count('#backup-key-saved')) await o.tap('#backup-key-saved')
  await o.see(T('admin.backup.keyKept'))
  await o.clickInWindow(T('common.close'))
  await o.gone('[role=dialog]')
  const before = counted()
  const restoredBefore = Number(sql(`select count(*) from audit_log where action = 'server.restored'`))
  const earlier = await o.b.evaluate(`[...document.querySelectorAll('[data-backup]')].map((r) => r.dataset.backup)`)
  await o.tap('#backup-now')
  const name = await o.b.waitFor(`[...document.querySelectorAll('[data-backup][data-state=done]')].map((r) => r.dataset.backup).find((n) => !${js(earlier)}.includes(n)) ?? ''`, { timeout: 120_000, label: 'the new backup is done' })
  await o.shot('done')
  docker('cp', `${BACKEND_CONTAINER}:/data/backups`, COPY)
  const copied = readdirSync(COPY, { recursive: true, withFileTypes: true }).filter((f) => f.isFile()).map((f) => readFileSync(join(f.parentPath, f.name)))
  same('nobody can read anything in the copy without the key', [copied.length > 2, copied.some((data) => ['Plan.txt', TAG, 'example.com'].some((word) => data.includes(word)))], [true, false])

  // ── Life goes on, and then the server is lost ──
  await putFile(ida, 'Later.txt', 'made after the backup')
  await u.tap('#vault-tab-items')
  await addNote(u, lost)
  await u.tap('#vault-tab-spaces')
  await u.tap(`[data-confidential="${space}"]`)
  await entry(u, secret.name)
  await u.files('[data-testid=space-files]', [s.file(`Late-${TAG}.txt`, 'made after the backup').path])
  await entry(u, `Late-${TAG}.txt`)
  for (const x of [u, o]) await x.b.navigate('about:blank')
  tests('down')

  // ── A new one: other secrets, empty, not set up ──
  tests('up', '--no-admin')
  same('the new server knows nobody', sql('select count(*) from users'), '0')
  docker('cp', `${COPY}/.`, `${BACKEND_CONTAINER}:/data/backups/`)
  docker('exec', '-u', 'root', BACKEND_CONTAINER, 'sh', '-c', 'chown -R avikeep:avikeep /data/backups')
  compose(['stop', 'backend', 'frontend'])
  const command = (args, code) => compose(['run', '--rm', '-T', '-e', 'BACKUP_KEY', 'backend', './avikeep', ...args], { env: { BACKUP_KEY: code }, mayFail: true })
  const wrong = command(['restore'], `BACK-${'0000-'.repeat(6)}0000`)
  check('with a wrong key nothing is restored', wrong.status !== 0 && sql('select count(*) from users') === '0', wrong.out.trim().split('\n').at(-1))
  const list = command(['backups'], key)
  check('the backup is found in the list', list.status === 0 && list.out.includes(name))
  const restored = command(['restore', name], key)
  writeFileSync(join(s.SHOTS, 'restore.log'), restored.out)
  same('and is restored', restored.status, 0)
  if (restored.status !== 0) throw new Error(restored.out.slice(-1500))
  const twice = command(['restore', name], key)
  check('a second time is refused: nothing that exists is overwritten', twice.status !== 0, twice.out.trim().split('\n').at(-1))
  writeFileSync(ADMIN_FILE, OWNER)
  compose(['up', '-d'])
  for (let i = 0; i < 90; i++) { if (await fetch(`${BASE}/api/system/status`).then((r) => r.ok, () => false)) break; await new Promise((r) => setTimeout(r, 1000)) }

  // ── Everybody is back ──
  same('everybody and everything of that day is there', counted(), before)
  same('nobody is signed in any more', (await (await ownerApi()).req('GET', '/auth/me')).status, 401)
  const api = await ownerApi({ again: true })
  same('the owner signs in with their password and their authenticator', [(await api.req('GET', '/auth/me')).status, sql(`select count(*) from sessions where second_factor`)], [200, '1'])
  must('check the log', await api.req('POST', '/admin/audit/check'))
  const intact = await (async () => { for (;;) { const { data } = await api.req('GET', '/admin/audit/check'); if (!data.running) return data.last.report.ok; await new Promise((r) => setTimeout(r, 300)) } })()
  same('the audit log is intact, and says that the server was restored', [intact, Number(sql(`select count(*) from audit_log where action = 'server.restored'`))], [true, restoredBefore + 1])

  await u.signIn(ida)
  await u.go('/files')
  await u.see('Plan.txt')
  same('a file has the same contents', (await u.get(`/items/${planId}/content`)).sha256, sha(plan))
  check('what was made after the backup is gone', sql(`select count(*) from items where name = 'Later.txt' and space_id = (select id from spaces where owner_id = ${lit(ida.id)})`) === '0')
  const j = await s.browser('Jan')
  await j.signIn(jan)
  same('whoever it was shared with still reads it', (await j.get(`/items/${planId}/content`)).sha256, sha(plan))

  await openVault(u)
  await u.shows('[data-testid=vault-integrity][data-problem=rollback]')
  await u.see(kept)
  check('the Vault opens with the same PIN, and says that it is older than before', await u.has(kept) && !(await u.has(lost)))
  await u.shot('vault-older')
  await u.tap('[data-testid=vault-integrity-accept]')
  await u.tap('[data-testid=vault-integrity-confirm]')
  await u.gone('[data-testid=vault-integrity]')
  await addNote(u, `Next-${TAG}`)
  check('accepted once, it goes on', true)
  await u.tap('#vault-tab-spaces')
  await u.tap(`[data-confidential="${space}"]`)
  await u.see(T('vs.older.title'), 30_000)
  await u.shot('space-older')
  await u.choose('#older-sure', true)
  await u.tap('#accept-older')
  await u.shows('#space-upload', 30_000)
  same('so does the confidential space', await entry(u, secret.name), secretId)
  await u.tap(`[data-entry="${secretId}"] button[title]`)
  await u.see(`Ida earns 4711 (${TAG})`)
  check('and its file can be read', true)
}

await s.run({ restoring })
rmSync(COPY, { recursive: true, force: true })
