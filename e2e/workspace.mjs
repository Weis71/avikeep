// Private documents in a real browser: writing a text, a sheet and slides,
// sharing with a colleague, taking the access away, and an invitation for
// somebody who has no keys yet. What the server holds and what it was sent is
// searched for the texts.
//
//   node e2e/workspace.mjs            everything
//   node e2e/workspace.mjs sharing    one part
import { execFileSync } from 'node:child_process'
import { createAccount, ownerApi } from './accounts.mjs'
import { assertLocalStack, BACKEND_CONTAINER, lit, PG_CONTAINER, sql } from './stack.mjs'
import { suite, T } from './suite.mjs'

assertLocalStack()
const s = suite('workspace')
const { TAG, check, same } = s
const js = JSON.stringify
const NAMES = { anna: 'Anna Berg', ben: 'Ben Okoro', carl: 'Carl Lindt' }
const made = {}
const person = async (who) => (made[who] ??= await createAccount(TAG, who, { fullName: NAMES[who] }))

const inDatabase = (word) => Number(execFileSync('docker', ['exec', PG_CONTAINER, 'sh', '-c', `pg_dump -U avikeep -d avikeep --data-only 2>/dev/null | grep -ci -- '${word}' || true`], { encoding: 'utf8', maxBuffer: 1 << 26 }).trim())
const onDisk = (word) => Number(execFileSync('docker', ['exec', BACKEND_CONTAINER, 'sh', '-c', `grep -rl -- '${word}' /data/storage 2>/dev/null | wc -l`], { encoding: 'utf8' }).trim())
const secret = (what, word, ...users) => same(`${what} is nowhere on the server: database, disk, requests`, [inDatabase(word), onDisk(word), users.some((u) => u.sent.some((r) => r.path.includes(word) || r.body.includes(word)))], [0, 0, false])

const KIND = { document: 'workspace.kind.document', spreadsheet: 'workspace.kind.spreadsheet', presentation: 'workspace.kind.presentation' }
/** A new document with a name; its page is open afterwards. */
async function create(u, kind, name) {
  await u.go('/workspace')
  await u.tap('#workspace-new')
  await u.click(T(KIND[kind]), { exact: false, within: `document.querySelector('[role=menu]') ?? document.createElement('i')` })
  await u.fill('#document-name', name)
  await u.submit('#document-name')
  await u.shows('[data-testid=workspace-editor]', 30_000)
  return u.attr('[data-testid=workspace-editor]', 'data-document')
}
const saved = (u) => u.b.waitFor(`document.querySelector('[data-testid=save-state]')?.dataset.state === 'saved'`, { timeout: 30_000, label: `${u.who}: everything is saved` })
const PAGE = '.workspace-page[role=textbox]'
/** Writes at the end of the text. */
async function write(u, text) {
  await u.b.waitFor(`(() => {
    const e = document.querySelector(${js(PAGE)})
    if (e?.getAttribute('contenteditable') !== 'true') return false
    e.focus()
    const end = document.createRange()
    end.selectNodeContents(e)
    end.collapse(false)
    getSelection().removeAllRanges()
    getSelection().addRange(end)
    return document.activeElement === e
  })()`, { timeout: 30_000, label: `${u.who} can write` })
  await u.b.send('Input.insertText', { text })
}
async function cell(u, at, text) {
  await u.fill(`[data-cell="${at}"]`, text)
  await u.b.press('Enter', 'Enter', 13)
}
const value = (u, at) => u.b.evaluate(`document.querySelector('[data-cell="${at}"]')?.value ?? null`)

// ── Parts ───────────────────────────────────────────────────────────────────

async function documents() {
  const u = await s.browser('Anna')
  await u.signIn(await person('anna'))
  const title = `Letter-${TAG}`
  const line = `Dear reader of ${TAG}-text`
  const id = await create(u, 'document', title)
  same('it says that only its readers can open it', await u.attr('[data-testid=protection]', 'data-mode'), 'e2ee')
  await write(u, line)
  await saved(u)
  await u.shot('text')
  secret('the title', title, u)
  secret('the text', line, u)
  await u.go('/workspace')
  await u.see(title)
  await u.shot('home')
  await u.open(`/workspace/${id}`)
  await u.shows(PAGE, 30_000)
  await u.see(line)
  check('it is there again after loading the page anew', true)

  await create(u, 'spreadsheet', `Sheet-${TAG}`)
  await cell(u, '0,0', '12')
  await cell(u, '1,0', '30')
  await cell(u, '2,0', '=SUM(A1:A2)')
  await saved(u)
  same('a sheet calculates', await value(u, '2,0'), '42')
  await u.shot('sheet')

  await create(u, 'presentation', `Slides-${TAG}`)
  await u.shows('[data-el]', 30_000)
  await u.shot('slides')
  check('slides open in their editor', true)
}

async function sharing() {
  const [anna, ben] = [await person('anna'), await person('ben')]
  const b = await s.browser('Ben')
  await b.signIn(ben)
  await b.go('/workspace') // his keys are made when he is there for the first time
  await b.shows('#workspace-new')
  const a = await s.browser('Anna')
  await a.signIn(anna)
  const title = `Plan-${TAG}`
  const id = await create(a, 'document', title)
  await write(a, `First-${TAG} `)
  await saved(a)

  const share = async () => { await a.tap(`button[aria-label=${js(T('workspace.moreActions'))}]`); await a.pick(T('workspace.share.menuItem')) }
  await share()
  await a.pickPerson(T('workspace.share.who'), ben.email)
  await a.shows('[data-testid=share-with]')
  await a.shot('share')
  await a.clickInWindow(T('workspace.share.shareAction'))
  await a.shows(`[data-access=${js(ben.email)}]`)
  await b.tap(`#workspace-tab-shared, [id^=workspace-tab-][id*=hared]`)
  await b.shows(`[data-shared="${id}"]`, 30_000)
  await b.shot('offered')
  await b.click(T('workspace.share.accept'))
  await b.go(`/workspace/${id}`)
  await b.shows(PAGE, 30_000)
  await b.see(`First-${TAG}`)
  await b.see(T('workspace.share.viewOnly'))
  same('who may only read can’t type', await b.attr(PAGE, 'contenteditable'), 'false')
  same('and is told so', await b.has(T('workspace.share.viewOnly')), true)

  await a.choose(`[data-access=${js(ben.email)}] select`, '2')
  await a.shows(`[data-access=${js(ben.email)}][data-role="2"]`)
  await a.b.press('Escape', 'Escape', 27)
  await write(b, `and Ben-${TAG}`)
  await saved(b)
  await a.see(`Ben-${TAG}`, 30_000)
  check('what an editor writes appears at the owner', true)
  await a.shot('both')

  const epoch = () => Number(sql(`select max(epoch) from workspace_document_keys where document_id = ${lit(id)}`))
  const before = epoch()
  await share()
  await a.tap(`button[aria-label=${js(T('share.takeAway', { name: ben.fullName }))}]`)
  await a.shows('[data-testid=remove-access]')
  await a.shot('remove')
  await a.clickInWindow(T('workspace.share.removeAndRotate'))
  await a.see(T('share.taken', { name: ben.fullName }))
  await b.gone('[data-testid=workspace-editor]', 30_000)
  same('taken away, the server gives nothing more out', (await b.get(`/workspace/documents/${id}/content`)).status, 404)
  await b.shot('taken')
  await a.b.press('Escape', 'Escape', 27)
  await a.see(`First-${TAG}`)
  same('the owner goes on with a new key', epoch(), before + 1)
  secret('what both wrote', `Ben-${TAG}`, a, b)
}

async function invitation() {
  const [anna, carl] = [await person('anna'), await person('carl')]
  const a = await s.browser('Anna')
  await a.signIn(anna)
  const title = `Invited-${TAG}`
  const id = await create(a, 'document', title)
  await write(a, `For-Carl-${TAG}`)
  await saved(a)
  await a.tap(`button[aria-label=${js(T('workspace.moreActions'))}]`)
  await a.pick(T('workspace.share.menuItem'))
  await a.pickPerson(T('workspace.share.who'), carl.email) // he was never in the Workspace: no keys
  await a.shows('[data-testid=invite]')
  await a.clickInWindow(T('workspace.share.createInvite'))
  await a.shows('[data-testid=invited]')
  const link = await a.b.evaluate(`document.querySelector('[data-testid=invited] input').value`)
  await a.shot('link')
  const [address, part] = link.split('#')
  check('the secret of the invitation stands behind the #', !!part && part.length > 20, address)
  check('and never reached the server', !a.sent.some((r) => r.body.includes(part) || r.path.includes(part)))

  const c = await s.browser('Carl')
  await c.signIn(carl)
  await c.open(new URL(link).pathname + new URL(link).hash)
  await c.shows('[data-testid=invite-open]', 30_000)
  await c.shot('invitation')
  await c.click(T('invite.open'))
  await c.shows(PAGE, 40_000)
  await c.see(`For-Carl-${TAG}`)
  check('after a click he reads the document', true)
  await c.shot('claimed')
  same('the link works only once', sql(`select count(*) from workspace_invitations where document_id = ${lit(id)} and claimed_at is not null`), '1')
  same('the owner of the company can’t open it', (await (await ownerApi()).req('GET', `/workspace/documents/${id}/content`)).status, 404)
}

await s.run({ documents, sharing, invitation })
