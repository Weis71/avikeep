// The standard storage in a real browser: files and folders, sharing between
// colleagues, public links, team folders, and what administrators can and can't
// do with other people's files. What the page shows is compared with the
// database and with what lies on the disk.
//
//   node e2e/standard-storage.mjs            everything
//   node e2e/standard-storage.mjs links      one part
import { execFileSync } from 'node:child_process'
import { randomBytes } from 'node:crypto'
import { createAccount, must, ownerApi } from './accounts.mjs'
import { readFileSync } from 'node:fs'
import { ADMIN_FILE, assertLocalStack, BACKEND_CONTAINER, BASE, lit, sql } from './stack.mjs'
import { sleep, suite, T } from './suite.mjs'

assertLocalStack()
const s = suite('standard-storage')
const { TAG, check, same } = s
const js = JSON.stringify

// ── People ──────────────────────────────────────────────────────────────────
const NAMES = { anna: 'Anna Berg', ben: 'Ben Okoro', carl: 'Carl Lindt' }
const made = {}
/** One account of this run; made when it is first needed, one at a time. */
const person = async (who, options) => (made[who] ??= await createAccount(TAG, who, { fullName: NAMES[who] ?? who, ...options }))
const owner = () => JSON.parse(readFileSync(ADMIN_FILE, 'utf8'))
const spaceOf = (p) => sql(`select id from spaces where owner_id = ${lit(p.id)}`)

// ── What lies on the server ─────────────────────────────────────────────────
const inBackend = (script) => execFileSync('docker', ['exec', BACKEND_CONTAINER, 'sh', '-c', script], { encoding: 'utf8' }).trim()
/** How many files under the server's storage hold this text. */
const readableOnDisk = (text) => Number(inBackend(`grep -rl -- '${text}' /data/storage 2>/dev/null | wc -l`))
/** How many files of a stored content there are. */
const partsOf = (blob) => Number(inBackend(`find /data/storage/blobs -path '*${blob}*' -type f | wc -l`))
const itemRow = (id) => { const [kind, name, parent, version, blob, size] = sql(`select kind || '|' || name || '|' || coalesce(parent_id::text, '') || '|' || version || '|' || coalesce(blob_id::text, '') || '|' || size_bytes from items where id = ${lit(id)}`).split('|'); return { kind, name, parent, version: Number(version), blob, size: Number(size) } }
const audited = (who, action) => Number(sql(`select count(*) from audit_log where actor_email = ${lit(who.email)} and action = ${lit(action)}`))

// ── The list of files ───────────────────────────────────────────────────────
/** The id of the row with this name, once it is there. */
const row = (u, name) => u.b.waitFor(`[...document.querySelectorAll('[data-testid=files] [data-item]')].find((e) => [...e.querySelectorAll('button, a')].some((x) => x.innerText.trim() === ${js(name)}))?.dataset.item ?? ''`, { timeout: 30_000, label: `${u.who} sees ${name} in the list` })
const openRow = async (u, name) => u.tap(`[data-item="${await row(u, name)}"] :is(a, button)[title=${js(name)}]`)
const act = async (u, name, action) => { await row(u, name); await u.tap(`button[aria-label=${js(T('fileList.moreFor', { name }))}]`); await u.pick(T(action)) }
const answerName = async (u, name) => { await u.fill('#ask-name-field', name); await u.submit('#ask-name-field'); await u.gone('#ask-name-field') }
const windowButton = (u, text) => u.b.click(text, { exact: false, within: `[...document.querySelectorAll('[role=dialog], [role=alertdialog]')].at(-1) ?? document` })
const closeWindow = async (u) => { await u.b.press('Escape', 'Escape', 27); await u.gone('[role=dialog]') }
/** Leaves the page and comes back: what others changed is read anew. */
const again = async (u, path) => { await u.go('/'); await u.gone('[data-testid=files]'); await u.go(path) }
const upload = async (u, ...files) => {
  await u.shows('#new-folder-btn') // the folder's page, and it takes files (Home has an upload button too)
  await u.files('[data-testid=upload-files]', files.map((f) => f.path))
}

// ── Parts ───────────────────────────────────────────────────────────────────

async function files() {
  const MARK = `readable-${TAG}-files`
  const anna = await person('anna')
  const u = await s.browser('Anna')
  await u.signIn(anna)
  await u.go('/files')
  await u.shows('[data-testid=files]')

  const note = s.file('Note.txt', `${MARK}\nThe first version.\n`)
  const big = s.file('Plans.bin', randomBytes(20 * 1024 * 1024))
  await upload(u, note, big)
  const noteId = await row(u, 'Note.txt')
  const bigId = await row(u, 'Plans.bin')
  await u.shot('uploaded')
  same('a small file comes back as it was', (await u.get(`/items/${noteId}/content`)).sha256, note.sha256)
  same('20 MB, sent in parts, come back as they were', (await u.get(`/items/${bigId}/content`)).sha256, big.sha256)
  check('on the disk the contents are encrypted', partsOf(itemRow(noteId).blob) > 0 && readableOnDisk(MARK) === 0)

  await u.click(T('files.newFolder'))
  await u.shows('#ask-name-field')
  await u.shot('new-folder')
  await answerName(u, 'Archive')
  const folder = await row(u, 'Archive')
  await act(u, 'Note.txt', 'files.moveTo')
  await u.shows('[role=dialog]')
  await u.clickInWindow('Archive')
  await u.shot('move')
  await u.clickInWindow(T('files.moveHere'))
  await u.see(T('files.moved', { what: T('common.quoted', { name: 'Note.txt' }), place: 'Archive' }))
  same('the file lies in the folder now', itemRow(noteId).parent, folder)

  await openRow(u, 'Archive')
  await row(u, 'Note.txt')
  check('the address names the folder', (await u.path()).endsWith(`/${folder}`), await u.path())
  await act(u, 'Note.txt', 'action.rename')
  await answerName(u, 'Minutes.txt')
  await row(u, 'Minutes.txt')
  same('the new name is stored', itemRow(noteId).name, 'Minutes.txt')

  const second = s.file('Minutes.txt', `${MARK}\nThe second version.\n`)
  await upload(u, second)
  await u.see(T('upload.takenTitle', { name: 'Minutes.txt' }))
  await u.shot('taken')
  same('nothing is replaced before the answer', itemRow(noteId).version, 1)
  await windowButton(u, T('upload.replace'))
  await u.b.waitFor(`document.querySelector('[data-testid=transfers] [data-state=done]') && !document.querySelector('[role=dialog]')`, { label: 'the replacement is uploaded' })
  same('the new contents are there', (await u.get(`/items/${noteId}/content`)).sha256, second.sha256)
  same('as a second version', itemRow(noteId).version, 2)

  await act(u, 'Minutes.txt', 'files.details')
  await u.clickInWindow(T('files.versions'))
  await u.see(T('files.version', { n: 1 }))
  await u.shot('versions')
  await u.tap(`button[aria-label=${js(T('files.versionRestore', { n: 1 }))}]`)
  await u.see(T('files.versionRestored', { n: 1 }))
  same('the first version can be brought back', (await u.get(`/items/${noteId}/content`)).sha256, note.sha256)
  await closeWindow(u)

  await openRow(u, 'Minutes.txt')
  await u.see('The first version.')
  await u.shot('preview')
  await closeWindow(u)

  await u.tap(`button[aria-label=${js(T('files.starNamed', { name: 'Minutes.txt' }))}]`)
  await u.b.waitFor(`!!document.querySelector(${js(`button[aria-label=${js(T('files.unstarNamed', { name: 'Minutes.txt' }))}]`)})`, { label: 'the star is set' })
  await u.go('/files/starred')
  same('it is among the favorites', await row(u, 'Minutes.txt'), noteId)

  await u.go(`/files/search#${encodeURIComponent('minut')}`)
  same('and found by a part of its name', await row(u, 'Minutes.txt'), noteId)

  await act(u, 'Minutes.txt', 'files.toTrash')
  await u.clickInWindow(T('files.toTrash'))
  await u.see(T('files.trashed', { what: T('common.quoted', { name: 'Minutes.txt' }) }))
  same('in the Trash it can’t be opened', (await u.get(`/items/${noteId}/content`)).status, 404)
  await u.go('/files/trash')
  await u.shows('[data-trash]')
  await u.shot('trash')
  await u.tap(`button[aria-label=${js(T('files.restoreNamed', { name: 'Minutes.txt' }))}]`)
  await u.gone('[data-trash]')
  same('restored, it lies where it was', itemRow(noteId).parent, folder)

  const blobs = sql(`select blob_id from items where id = ${lit(noteId)} union select blob_id from file_versions where item_id = ${lit(noteId)}`).split('\n')
  await u.go(`/files/${spaceOf(anna)}/${folder}`)
  await act(u, 'Minutes.txt', 'files.toTrash')
  await u.clickInWindow(T('files.toTrash'))
  await u.see(T('files.trashed', { what: T('common.quoted', { name: 'Minutes.txt' }) }))
  await u.go('/files/trash')
  await u.tap(`button[aria-label=${js(T('files.purgeNamed', { name: 'Minutes.txt' }))}]`)
  await u.see(T('files.purgeHint'))
  await u.clickInWindow(T('files.deleteForGood'))
  await u.gone('[data-trash]')
  same('deleted for good, it is gone from the database', sql(`select count(*) from items where id = ${lit(noteId)}`), '0')
  // What lies on the disk waits ten minutes, for downloads that are running;
  // without its key nobody can read it any more.
  const list = blobs.map(lit).join(', ')
  same('the keys of every version are gone at once', [blobs.length, sql(`select count(*) from blobs where id in (${list})`)], [2, '0'])
  same('and the encrypted contents go ten minutes later', sql(`select count(*) from blob_deletions where blob_id in (${list}) and not_before = created_at + interval '10 minutes'`), '2')
  sql(`update blob_deletions set not_before = now() where blob_id in (${list})`)
  const until = Date.now() + 75_000
  while (blobs.some((b) => partsOf(b) > 0) && Date.now() < until) await sleep(2000)
  check('by themselves', blobs.every((b) => partsOf(b) === 0))
  check('what was done is in the audit log', ['file.uploaded', 'file.version_restored', 'item.trashed', 'item.purged'].every((a) => audited(anna, a) > 0), sql(`select string_agg(distinct action, ' ' order by action) from audit_log where actor_email = ${lit(anna.email)}`))
}

async function sharing() {
  const [anna, ben, carl] = [await person('anna'), await person('ben'), await person('carl')]
  const home = spaceOf(anna)
  const folder = must('a folder', await anna.api.req('POST', '/folders', { space_id: home, parent_id: null, name: 'Project', conflict: 'ask' })).id
  const a = await s.browser('Anna')
  await a.signIn(anna)
  await a.go(`/files/${home}/${folder}`)
  const plan = s.file('Plan.txt', `the plan of ${TAG}\n`)
  await a.shows('[data-testid=files]')
  await upload(a, plan)
  const planId = await row(a, 'Plan.txt')

  const b = await s.browser('Ben')
  await b.signIn(ben)
  await b.go('/files/shared')
  await b.see(T('files.noneWithMe'))
  same('before sharing, a colleague gets nothing', (await b.get(`/items/${planId}/content`)).status, 404)

  await a.click(T('action.share'))
  await a.pickPerson(T('share.find'), ben.email)
  await a.see(T('share.given', { name: ben.fullName }))
  await a.shot('share-people')
  await row(b, 'Project')
  check('the colleague’s page shows it by itself', true)
  await b.shot('shared-with-me')
  await openRow(b, 'Project')
  await b.see(T('files.lookOnly'))
  same('a viewer can read it', (await b.get(`/items/${planId}/content`)).sha256, plan.sha256)
  check('a viewer is offered no upload', !(await b.has(T('files.newFolder'))))
  same('and the server refuses changes', (await ben.api.req('PATCH', `/items/${planId}`, { name: 'Taken.txt' })).data.code, 'READ_ONLY')
  same('somebody else still gets nothing', [(await carl.api.req('GET', `/items/${planId}`)).status, (await carl.api.req('GET', `/spaces/${home}/items?parent=${folder}`)).status], [404, 404])

  const access = `select[aria-label=${js(T('share.mayNamed', { name: ben.fullName }))}]`
  await a.choose(access, 'editor')
  await a.see(T('share.changed', { name: ben.fullName }))
  await again(b, `/files/${home}/${folder}`)
  await upload(b, s.file('From Ben.txt', 'hello'))
  await row(b, 'From Ben.txt')
  await closeWindow(a)
  await again(a, `/files/${home}/${folder}`)
  await row(a, 'From Ben.txt')
  check('an editor can add files, and the owner sees them', true)
  const passedOn = await ben.api.req('PUT', `/access/item/${folder}`, { user_id: carl.id, role: 'viewer' })
  same('an editor can’t pass access on', [passedOn.status, passedOn.data.code, (await carl.api.req('GET', `/items/${folder}`)).status], [403, 'READ_ONLY', 404])
  same('nor make public links', (await ben.api.req('POST', '/links', { item_id: planId, label: '', may_download: true, password: '', expires_at: null, max_downloads: null })).status, 403)

  await a.click(T('action.share'))
  await a.tap(`button[aria-label=${js(T('share.takeAway', { name: ben.fullName }))}]`)
  await a.see(T('share.taken', { name: ben.fullName }))
  await again(b, `/files/${home}/${folder}`)
  await b.see(T('files.gone'))
  same('taken away, it is closed at once', [(await b.get(`/items/${planId}/content`)).status, (await b.get(`/items/${planId}`)).status], [404, 404])
  same('no grant is left', sql(`select count(*) from grants where item_id = ${lit(folder)}`), '0')
  check('access given, changed and taken are in the audit log', ['access.granted', 'access.changed', 'access.removed'].every((x) => audited(anna, x) > 0), sql(`select string_agg(distinct action, ' ') from audit_log where actor_email = ${lit(anna.email)} and action like 'access.%'`))
}

async function links() {
  const anna = await person('anna')
  const home = spaceOf(anna)
  const MARK = `for the visitor ${TAG}`
  const a = await s.browser('Anna')
  await a.signIn(anna)
  await a.go('/files')
  await a.shows('[data-testid=files]')
  const offer = s.file('Offer.txt', `${MARK}\n`)
  await upload(a, offer, s.file('Private.txt', 'not for visitors'))
  const id = await row(a, 'Offer.txt')
  const other = await row(a, 'Private.txt')

  await act(a, 'Offer.txt', 'action.share')
  await a.clickInWindow(T('share.links'))
  await a.clickInWindow(T('share.link.new'))
  await a.shows('#link-password')
  await a.tap('#link-password')
  await a.fill(`input[aria-label=${js(T('share.form.password'))}]`, 'Visitors-2026')
  await a.shot('link-form')
  await a.clickInWindow(T('share.form.create'))
  await a.see(T('share.link.made'))
  const address = await a.b.evaluate(`document.querySelector(${js(`input[aria-label=${js(T('share.link.address'))}]`)}).value`)
  await a.shot('link-made')
  check('the secret of the link stands behind the #', /^http:\/\/[^/]+\/s#[\w-]{20,}$/.test(address), address.replace(/#.*/, '#…'))
  const secret = address.split('#')[1]
  same('the database does not hold it readable', sql(`select count(*) from links l where l::text like ${lit(`%${secret}%`)}`), '0')

  const v = await s.browser('Visitor')
  await v.b.navigate(address)
  await v.shows('[data-testid=link-password]')
  await v.fill('#link-password-field', 'wrong-one-1')
  await v.submit('#link-password-field')
  same('a wrong password is refused', await v.alert(), T('link.password.wrong'))
  await v.shot('password')
  await v.fill('#link-password-field', 'Visitors-2026')
  await v.submit('#link-password-field')
  await v.shows('[data-testid=open-link]')
  await v.see('Offer.txt')
  await v.see(MARK)
  await v.shot('open')
  const link = sql(`select id from links where item_id = ${lit(id)}`)
  same('the visitor gets the file', (await v.get(`/public/links/${link}/items/${id}/content`)).sha256, offer.sha256)
  same('but nothing else of the server', [(await v.get(`/public/links/${link}/items/${other}/content`)).status, (await v.get(`/items/${id}`)).status, (await v.get('/people')).status], [404, 401, 401])
  check('the secret never stands in an address the server gets', v.sent.length > 0 && !v.sent.some((r) => r.path.includes(secret)))
  check('uses are recorded', Number(sql(`select count(*) from link_events where link_id = ${lit(link)} and kind = 'open'`)) === 1, sql(`select string_agg(kind, ' ' order by id) from link_events where link_id = ${lit(link)}`))

  await a.tap(`button[aria-label=${js(T('share.link.remove'))}]`)
  await a.see(T('share.link.removeAsk'))
  await a.shot('link-remove')
  await a.b.click(T('share.link.remove'), { within: `[...document.querySelectorAll('[role=alertdialog], [role=dialog]')].at(-1)` })
  await a.see(T('share.link.removed'))
  await v.b.navigate('about:blank')
  await v.b.navigate(address)
  await v.shows('[data-testid^=link-]')
  same('removed, the link opens nothing', [await v.count('[data-testid=open-link]'), (await v.get(`/public/links/${link}/items/${id}/content`)).status >= 400], [0, true])

  const once = must('a link for one download', await anna.api.req('POST', '/links', { item_id: id, label: 'Once', may_download: true, password: '', expires_at: null, max_downloads: 1 }))
  await v.b.navigate(once.address)
  await v.shows('[data-testid=open-link]')
  same('one download is allowed', (await v.get(`/public/links/${once.link.id}/items/${id}/content?download=1`)).status, 200)
  check('the second is refused', (await v.get(`/public/links/${once.link.id}/items/${id}/content?download=1`)).status >= 400)
  await v.b.navigate('about:blank')
  await v.b.navigate(once.address)
  await v.shows('[data-testid=link-used_up]')
  await v.shot('used-up')
}

async function team() {
  const [anna, ben, carl] = [await person('anna'), await person('ben'), await person('carl')]
  const name = `Team ${TAG}`
  const o = await s.browser('Owner')
  await o.signIn(owner())
  await o.go('/administration/team-folders')
  await o.tap('#add-space')
  await o.fill('#space-name', name)
  await o.fill('#space-quota', '0.001')
  await o.pickPerson(T('admin.findPerson'), anna.email)
  await o.see(anna.fullName)
  await o.shot('make')
  await o.clickInWindow(T('common.create'))
  await o.see(name)
  const space = sql(`select id from spaces where name = ${lit(name)}`)
  try {
    same('the limit is stored', sql(`select quota_bytes from spaces where id = ${lit(space)}`), String(Math.round(0.001 * 2 ** 30)))
    const a = await s.browser('Anna')
    await a.signIn(anna)
    await a.go('/files')
    await a.tap(`#nav-space-${space}`)
    await a.see(T('files.emptyTitle'))
    const fits = s.file('Fits.bin', randomBytes(200_000))
    await upload(a, fits)
    const id = await row(a, 'Fits.bin')
    await upload(a, s.file('Too much.bin', randomBytes(2_000_000)))
    await a.see(T('files.err.full'))
    await a.shot('full')
    same('the limit of the team folder holds', sql(`select count(*) from items where space_id = ${lit(space)}`), '1')

    same('who is not in it does not see it', [(await carl.api.req('GET', `/spaces/${space}/items`)).status, (await carl.api.req('GET', '/spaces')).data.spaces.some((x) => x.id === space)], [404, false])
    await a.click(T('action.share'))
    await a.pickPerson(T('share.find'), ben.email)
    await a.see(T('share.given', { name: ben.fullName }))
    const b = await s.browser('Ben')
    await b.signIn(ben)
    await b.go(`/files/${space}`)
    same('its manager can let somebody in', await row(b, 'Fits.bin'), id)
    same('who only may look can’t delete', (await ben.api.req('POST', '/items/trash', { ids: [id] })).data.code, 'READ_ONLY')
    same('the owner of the company is no member by that', (await (await ownerApi()).req('GET', `/spaces/${space}/items`)).status, 404)
  } finally {
    must('the team folder is deleted', await (await ownerApi()).req('DELETE', `/admin/spaces/${space}`, { confirm: name }))
  }
}

async function visit() {
  const [anna, carl] = [await person('anna'), await person('carl')]
  const auditor = await person('auditor', { role: 'auditor', fullName: 'Ada Auditor' })
  const home = spaceOf(anna)
  const a = await s.browser('Anna')
  await a.signIn(anna)
  await a.go('/files')
  await a.shows('[data-testid=files]')
  await upload(a, s.file('Diary.txt', `dear diary ${TAG}`))
  const id = await row(a, 'Diary.txt')

  const o = await s.browser('Owner')
  await o.signIn(owner())
  same('without a reason nobody opens personal files, the owner neither', (await o.get(`/items/${id}/content`)).status, 404)
  await o.go(`/administration/people/${anna.id}`)
  await o.tap('#open-files')
  await o.shows('#visit-reason')
  await o.fill('#visit-reason', 'odd')
  await o.shot('reason')
  same('a reason has to say something', await o.b.evaluate(`[...document.querySelectorAll('[role=dialog] button, [role=alertdialog] button')].find((e) => e.innerText.trim() === ${js(T('admin.open'))})?.disabled`), true)
  const reason = `Handover while Anna is away, ${TAG}`
  await o.fill('#visit-reason', reason)
  await o.clickInWindow(T('admin.open'))
  await o.shows('[data-testid=visit-banner]')
  await row(o, 'Diary.txt')
  await o.shot('visit')
  same('then they can be read', (await o.get(`/items/${id}/content`)).text, `dear diary ${TAG}`)
  same('the reason is recorded', sql(`select reason from admin_visits where space_id = ${lit(home)} order by created_at desc limit 1`), reason)
  await a.b.waitFor(`[...document.querySelectorAll('#rail-notifications')].some((e) => /[1-9]/.test(e.innerText))`, { label: 'Anna is told' })
  await a.tap('#rail-notifications')
  await a.see(owner().fullName ?? 'Test Administrator')
  await a.shot('told')
  same('she was told at once', sql(`select count(*) from notifications where user_id = ${lit(anna.id)} and kind like '%visit%'`), '1')
  check('and what was read is in the audit log, with the visit', Number(sql(`select count(*) from audit_log where visit_id is not null and target_id = ${lit(id)}`)) > 0)
  await o.click(T('files.visitEnd'))
  await o.see(T('files.visitEnded'))
  same('afterwards they are closed again', (await o.get(`/items/${id}/content`)).status, 404)

  const start = { reason: 'I would like to look', minutes: 60 }
  same('an auditor sees the audit log', (await auditor.api.req('GET', '/admin/audit')).status, 200)
  same('but can’t open files', (await auditor.api.req('POST', `/spaces/${home}/visits`, start)).status, 404)
  same('for a member there is no administration at all', [(await carl.api.req('GET', '/admin/people')).status, (await carl.api.req('GET', '/admin/audit')).status, (await carl.api.req('POST', `/spaces/${home}/visits`, start)).status], [404, 404, 404])
}

await s.run({ files, sharing, links, team, visit })
