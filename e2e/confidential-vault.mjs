// The confidential storage in a real browser: one person's Vault, and spaces
// that only their members can open. What the server holds and what it was sent
// is searched for everything that must stay secret: names, contents, the PIN.
// An owner of the company, somebody who was removed, and whoever changes the
// database directly get no further than they should.
//
//   node e2e/confidential-vault.mjs            everything
//   node e2e/confidential-vault.mjs space      one part
import { execFileSync } from 'node:child_process'
import { createHash, randomBytes, randomUUID } from 'node:crypto'
import { readFileSync } from 'node:fs'
import { createAccount, ownerApi } from './accounts.mjs'
import { ADMIN_FILE, assertLocalStack, BACKEND_CONTAINER, lit, PG_CONTAINER, sql } from './stack.mjs'
import { suite, T } from './suite.mjs'

assertLocalStack()
const s = suite('confidential-vault')
const { TAG, check, same } = s
const js = JSON.stringify

// ── People ──────────────────────────────────────────────────────────────────
const NAMES = { anna: 'Anna Berg', ben: 'Ben Okoro', carl: 'Carl Lindt' }
const PIN = { anna: '730492', ben: '918264' }
const made = {}
/** One account of this run; made when it is first needed, one at a time. */
const person = async (who) => (made[who] ??= await createAccount(TAG, who, { fullName: NAMES[who] }))
const owner = () => JSON.parse(readFileSync(ADMIN_FILE, 'utf8'))

// ── What the server knows ───────────────────────────────────────────────────
/** Whether a word stands anywhere in the whole database. */
const inDatabase = (word) => Number(execFileSync('docker', ['exec', PG_CONTAINER, 'sh', '-c', `pg_dump -U avikeep -d avikeep --data-only 2>/dev/null | grep -ci -- '${word}' || true`], { encoding: 'utf8', maxBuffer: 1 << 26 }).trim())
const onDisk = (word) => Number(execFileSync('docker', ['exec', BACKEND_CONTAINER, 'sh', '-c', `grep -rl -- '${word}' /data/storage 2>/dev/null | wc -l`], { encoding: 'utf8' }).trim())
const inLog = (word) => { const out = execFileSync('docker', ['logs', '--since', '15m', BACKEND_CONTAINER], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'], maxBuffer: 1 << 26 }); return out.includes(word) }
const secret = (what, word, ...users) => same(`${what} is nowhere on the server: database, disk, log, requests`, [inDatabase(word), onDisk(word), inLog(word), users.some((u) => u.sent.some((r) => r.path.includes(word) || r.body.includes(word)))], [0, 0, false, false])

/** Opens the Vault of somebody who is no member of anything, through the API:
 *  whoever has none gets one with keys that open nothing. */
async function withOpenVault(api, who) {
  const of = (what, size) => createHash('sha512').update(`${who} ${what}`).digest().subarray(0, size).toString('base64')
  const proof = of('proof', 32)
  const { data } = await api.req('GET', '/vault/state')
  const answer = data.exists ? await api.req('POST', '/vault/unlock', { proof, code: '' })
    : await api.req('POST', '/vault/setup', { pin: { salt: of('salt', 32), iterations: 600_000, proof, share: of('share', 32) }, key_pin_wrap: of('pin wrap', 60), key_account_wrap: of('account wrap', 60) })
  if (answer.status !== 200) throw new Error(`${who}: no open Vault (${answer.status} ${answer.data.code})`)
  return api
}

// ── In the Vault ────────────────────────────────────────────────────────────
const windowOnTop = `[...document.querySelectorAll('[role=dialog], [role=alertdialog]')].at(-1) ?? document`
const type = async (u, label, text) => {
  await u.b.waitFor(`(() => {
    const l = [...(${windowOnTop}).querySelectorAll('label')].find((e) => e.innerText.replace('*', '').trim() === ${js(label)})
    const f = l?.parentElement?.querySelector('input, textarea')
    if (!f) return false
    f.focus()
    f.select?.()
    return document.activeElement === f
  })()`, { timeout: 10_000, label: `${u.who}: the field ${label}` })
  await u.b.send('Input.insertText', { text })
}
async function openVault(u, pin, { first = false } = {}) {
  await u.go('/vault')
  if (first) {
    await u.fill('#vault-new-pin', pin)
    await u.fill('#vault-new-pin-again', pin)
    await u.click(T('vaultx.newPin.save'))
  } else {
    await u.fill('#vault-pin', pin)
    await u.click(T('vault.pin.unlockAction'))
  }
  await u.shows('#vault-tab-spaces', 40_000)
}
/** The id of an entry of the space with this name, once it is there. */
const entry = (u, name) => u.b.waitFor(`[...document.querySelectorAll('[data-entry]')].find((e) => e.querySelector('button[title]')?.title === ${js(name)})?.dataset.entry ?? ''`, { timeout: 40_000, label: `${u.who} sees ${name} in the space` })
const act = async (u, name, action) => { await entry(u, name); await u.tap(`button[aria-label=${js(T('fileList.moreFor', { name }))}]`); await u.pick(action) }
const part = (u, name) => u.tap(`#space-tab-${name}`)
const answerName = async (u, name) => { await u.fill('#ask-name-field', name); await u.submit('#ask-name-field'); await u.gone('#ask-name-field') }
const memberRow = (p) => `[data-space-member=${js(p.email)}]`
const numberShown = (u) => u.b.waitFor(`(${windowOnTop}).innerText.match(/(?:[0-9A-F]{4}\\s+){7}[0-9A-F]{4}/)?.[0].replace(/\\s+/g, ' ').trim() ?? ''`, { timeout: 15_000, label: `${u.who} sees the security number` })

// ── Parts ───────────────────────────────────────────────────────────────────

async function vault() {
  const anna = await person('anna')
  const u = await s.browser('Anna')
  await u.signIn(anna)
  await u.go('/vault')
  await u.fill('#vault-new-pin', '123456')
  await u.fill('#vault-new-pin-again', '123456')
  await u.click(T('vaultx.newPin.save'))
  same('a PIN everybody tries first is refused', await u.alert(), T('vaultx.newPin.easy'))
  await openVault(u, PIN.anna, { first: true })
  await u.shot('empty')

  const site = `Payroll-${TAG}`
  const login = `anna-login-${TAG}`
  const word = `Secret-${TAG}-Word!`
  await u.click(T('vault.addItem'))
  await u.pick(T('vault.itemLogin'))
  await type(u, T('vault.name'), site)
  await type(u, T('vault.username'), login)
  await type(u, T('vault.password'), word)
  await u.shot('item')
  await u.clickInWindow(T('common.create'))
  await u.gone('[role=dialog]')
  await u.see(site)
  await u.shot('list')
  secret('the name of an entry', site, u)
  secret('its user name', login, u)
  secret('its password', word, u)
  check('and the PIN never leaves the browser', !u.sent.some((r) => r.body.includes(PIN.anna)))

  await u.tap('#vault-lock-btn')
  await u.shows('#vault-pin')
  same('locked, the server gives nothing out', (await u.get('/vault/items')).status, 423)
  await u.fill('#vault-pin', '111119')
  await u.click(T('vault.pin.unlockAction'))
  same('a wrong PIN is refused', await u.alert(), T('vaultx.unlock.wrong'))
  await u.shot('locked')
  same('and counted on the server', sql(`select pin_failures from vault_keyrings where user_id = ${lit(anna.id)}`), '1')
  await openVault(u, PIN.anna)
  await u.see(site)
  check('the right one opens it again', true)

  await u.go('/settings?section=privacy')
  await u.see(T('privacy.exportTitle'))
  const summary = JSON.parse((await u.get('/vault/summary')).text)
  same('what the server can count is one entry', [summary.total, summary.by_type], [1, { login: 1 }])
}

async function space() {
  const [anna, ben, carl] = [await person('anna'), await person('ben'), await person('carl')]
  const title = `Salaries-${TAG}`
  const folder = `Q4-bonuses-${TAG}`
  const line = `Anna earns 4711 ${TAG}`
  const a = await s.browser('Anna')
  await a.signIn(anna)
  await openVault(a, PIN.anna, { first: !sql(`select 1 from vault_keyrings where user_id = ${lit(anna.id)}`) })
  const b = await s.browser('Ben')
  await b.signIn(ben)
  await openVault(b, PIN.ben, { first: true })
  await b.tap('#vault-tab-spaces')
  await b.see(T('vs.emptyTitle'))

  await a.tap('#vault-tab-spaces')
  await a.see(T('vs.emptyTitle'))
  await a.shot('none')
  await a.tap('#new-confidential')
  await answerName(a, title)
  await a.shows('[data-space-open]', 30_000)
  const id = await a.attr('[data-space-open]', 'data-space-open')
  await a.see(T('vs.onlyManager'))

  await a.tap('#space-new-folder')
  await answerName(a, folder)
  await entry(a, folder)
  const list = s.file(`Salaries-list-${TAG}.txt`, `${line}\n`)
  const big = s.file(`Contracts-${TAG}.bin`, randomBytes(12 * 1024 * 1024))
  await a.files('[data-testid=space-files]', [list.path, big.path])
  const fileId = await entry(a, list.name)
  await entry(a, big.name)
  await a.shot('files')
  for (const [what, word] of [['the name of the space', title], ['the name of a folder in it', folder], ['the name of a file in it', `Salaries-list-${TAG}`], ['what stands in the file', line]]) secret(what, word, a)

  // ── Letting somebody in ──
  await part(a, 'people')
  await a.tap('#space-add-person')
  await a.pickPerson(T('vs.who'), ben.email)
  await a.shows('[data-testid=space-newcomer]')
  const number = await numberShown(a)
  await a.shot('add')
  await a.tap('#space-add-confirm')
  await a.see(T('vs.added', { name: ben.fullName }))
  await a.shows(memberRow(ben))
  await a.shot('people')

  await b.shows(`[data-confidential="${id}"]`)
  await b.see(title)
  await b.shot('new')
  await b.tap(`[data-confidential="${id}"]`)
  await entry(b, list.name)
  await part(b, 'people')
  await b.b.click(T('vs.compare'))
  same('both see the same security number', await numberShown(b), number)
  await b.shot('number')
  await b.clickInWindow(T('vs.markCompared'))
  await b.see(T('vs.compared'))
  await part(b, 'files')
  await b.tap(`[data-entry="${fileId}"] button[title]`)
  await b.see(line)
  await b.shot('read')
  await b.b.press('Escape', 'Escape', 27)
  await b.gone('[role=dialog]')
  check('who may only look is offered no changes', (await b.count('#space-upload')) === 0 && (await b.count('#space-new-folder')) === 0)
  same('and the server refuses them', await b.put('POST', `/vault/spaces/${id}/uploads`, { id: randomUUID(), size: 100 }), { status: 403, code: 'READ_ONLY' })

  // ── Who is not in it ──
  const boss = await ownerApi()
  same('without an open Vault of their own nobody gets anything', (await carl.api.req('GET', `/vault/spaces/${id}`)).status, 423)
  await withOpenVault(boss, 'owner of the tests')
  await withOpenVault(carl.api, 'carl')
  same('the owner of the company can’t open it, a colleague neither', [(await boss.req('GET', `/vault/spaces/${id}`)).status, (await carl.api.req('GET', `/vault/spaces/${id}`)).status, (await boss.req('GET', `/vault/spaces/${id}/history`)).status], [404, 404, 404])
  same('nor find it in a list', [(await boss.req('GET', '/vault/spaces')).data.spaces.some((x) => x.id === id), (await boss.req('GET', '/admin/spaces')).data.spaces.some((x) => x.id === id)], [false, false])
  const o = await s.browser('Owner')
  await o.signIn(owner())
  await o.go('/administration')
  await o.see(T('admin.num.confidentialHint'))
  await o.go(`/administration/people/${anna.id}`)
  await o.shows('[data-testid=person-account]')
  check('Administration shows that there are such spaces, not what they are called', !(await o.has(title)))

  // ── Working together ──
  await part(a, 'people')
  await a.choose(`${memberRow(ben)} select`, 'editor')
  await a.see(T('vs.roleChanged', { name: ben.fullName }))
  await b.shows('#space-upload')
  const fromBen = s.file(`From-Ben-${TAG}.txt`, 'hello Anna')
  await b.files('[data-testid=space-files]', [fromBen.path])
  await entry(b, fromBen.name)
  await part(a, 'files')
  await entry(a, fromBen.name)
  check('an editor’s file appears at the others by itself', true)
  await act(a, fromBen.name, T('action.rename'))
  await answerName(a, `Renamed-${TAG}.txt`)
  await entry(b, `Renamed-${TAG}.txt`)
  await act(b, `Renamed-${TAG}.txt`, T('files.toTrash'))
  await part(b, 'trash')
  await b.shows('[data-trashed]')
  await b.shot('trash')
  await part(a, 'history')
  await a.see(T('vs.did.trash', { who: ben.fullName, what: `“Renamed-${TAG}.txt”` }))
  await a.shot('history')

  // ── Taking somebody out ──
  const epochs = () => Number(sql(`select count(*) from vault_space_epochs where space_id = ${lit(id)}`))
  const before = epochs()
  await part(a, 'people')
  await a.tap(`button[aria-label=${js(T('vs.removeNamed', { name: ben.fullName }))}]`)
  await a.see(T('vs.removeHint'))
  await a.clickInWindow(T('common.remove'))
  await a.see(T('vs.removed', { name: ben.fullName }))
  await b.see(T('vs.gone'))
  await b.shot('removed')
  same('who was removed is out at once', [(await b.get(`/vault/spaces/${id}`)).status, (await b.get(`/vault/spaces/${id}/contents/${fileId}`)).status], [404, 404])
  same('and the space has a new key', epochs(), before + 1)
  await part(a, 'files')
  const after = s.file(`After-${TAG}.txt`, 'only Anna')
  await a.files('[data-testid=space-files]', [after.path])
  await entry(a, after.name)
  same('nothing of it is wrong for who stayed', await a.attr('[data-space-open]', 'data-problem'), '')
  s.spaceId = id
}

async function tampering() {
  const id = s.spaceId
  if (!id) return check('the part "space" ran before this one', false)
  const anna = made.anna
  const a = await s.browser('Anna, new computer')
  await a.signIn(anna)
  await openVault(a, PIN.anna)
  await a.tap('#vault-tab-spaces')
  await a.tap(`[data-confidential="${id}"]`)
  await entry(a, `After-${TAG}.txt`)
  same('at a new computer everything is right', await a.attr('[data-space-open]', 'data-problem'), '')

  // Somebody with the database at hand takes a file away.
  const gone = await entry(a, `After-${TAG}.txt`)
  await a.go('/files')
  sql(`delete from vault_space_items where id = ${lit(gone)}`)
  await openVault(a, PIN.anna).catch(() => {})
  await a.tap('#vault-tab-spaces')
  await a.tap(`[data-confidential="${id}"]`)
  await a.b.waitFor(`document.querySelector('[data-space-open]')?.dataset.problem === 'contents'`, { timeout: 30_000, label: 'the missing file is noticed' })
  await a.shot('missing')
  check('a file that was taken out of the database is noticed', true)
  same('nothing can be changed until somebody decided', await a.count('#space-upload'), 0)
  await a.choose('#contents-sure', true)
  await a.tap('#accept-contents')
  await a.shows('#space-upload', 30_000)
  same('accepted by its manager, work goes on', await a.attr('[data-space-open]', 'data-problem'), '')
  check('the managers are told', Number(sql(`select count(*) from vault_space_events where space_id = ${lit(id)} and kind in ('differs', 'accepted')`)) >= 2)
}

await s.run({ vault, space, tampering })
