// The Office editor in a real browser. It is optional and needs the Office
// service (an image of about 5 GB): a private document is opened for working
// together, two people write in it at once, the server keeps what they wrote,
// and the document becomes private again. The editor is somebody else's program,
// so it is also checked that it can't reach the app around it.
//
//   node e2e/test-stack.mjs up --office
//   node e2e/office.mjs
import { inflateRawSync } from 'node:zlib'
import { createAccount } from './accounts.mjs'
import { assertLocalStack, lit, sql } from './stack.mjs'
import { sleep, suite, T } from './suite.mjs'

assertLocalStack()
const s = suite('office', { foreign: /\/onlyoffice\/\S*$/ })
const { TAG, check, same } = s
const js = JSON.stringify
const EDITOR = '[data-testid=office-editor]'
const PAGE = '.workspace-page[role=textbox]'

/** The words of a .docx: word/document.xml, found through the list at the end of the archive. */
function wordsOf(docx) {
  const end = docx.lastIndexOf(Buffer.from('PK\x05\x06', 'latin1'))
  if (end < 0) return ''
  for (let at = docx.readUInt32LE(end + 16), left = docx.readUInt16LE(end + 10); left > 0; left--) {
    const [method, size, name, extra, comment, start] = [docx.readUInt16LE(at + 10), docx.readUInt32LE(at + 20), docx.readUInt16LE(at + 28), docx.readUInt16LE(at + 30), docx.readUInt16LE(at + 32), docx.readUInt32LE(at + 42)]
    if (docx.toString('utf8', at + 46, at + 46 + name) === 'word/document.xml') {
      const from = start + 30 + docx.readUInt16LE(start + 26) + docx.readUInt16LE(start + 28)
      const raw = docx.subarray(from, from + size)
      return (method === 8 ? inflateRawSync(raw) : raw).toString('utf8').replace(/<[^>]+>/g, '')
    }
    at += 46 + name + extra + comment
  }
  return ''
}
/** What the server has of the document now. */
async function kept(person, id) {
  const r = await person.api.send('GET', `/workspace/documents/${id}/collab/content`, { raw: true })
  return r.status === 200 ? wordsOf(r.data) : `status ${r.status}`
}
async function keeps(person, id, ...words) {
  let found = ''
  for (const until = Date.now() + 150_000; Date.now() < until; await sleep(3000)) {
    found = await kept(person, id)
    if (words.every((w) => found.includes(w))) return true
  }
  console.log(`NOTE the server has: ${found.slice(0, 200)}`)
  return false
}
const opened = (u) => u.shows(`${EDITOR}[data-phase=open]`, 180_000)
/** Types at the end of the text, as a keyboard does: the page is a drawing. */
async function type(u, text) {
  const [x, y] = await u.b.evaluate(`(() => { const r = document.querySelector('${EDITOR} iframe').getBoundingClientRect(); return [r.x + r.width / 2, r.y + r.height / 2] })()`)
  for (const kind of ['mousePressed', 'mouseReleased']) await u.b.send('Input.dispatchMouseEvent', { type: kind, x, y, button: 'left', clickCount: 1 })
  await sleep(500)
  await u.b.send('Input.dispatchKeyEvent', { type: 'rawKeyDown', key: 'End', code: 'End', windowsVirtualKeyCode: 35, modifiers: 2 })
  await u.b.send('Input.dispatchKeyEvent', { type: 'keyUp', key: 'End', code: 'End', windowsVirtualKeyCode: 35, modifiers: 2 })
  for (const ch of ` ${text}`) {
    const key = { key: ch, windowsVirtualKeyCode: ch.toUpperCase().charCodeAt(0) }
    await u.b.send('Input.dispatchKeyEvent', { type: 'keyDown', text: ch, unmodifiedText: ch, ...key })
    await u.b.send('Input.dispatchKeyEvent', { type: 'keyUp', ...key })
  }
}

async function together() {
  const anna = await createAccount(TAG, 'anna', { fullName: 'Anna Berg' })
  const ben = await createAccount(TAG, 'ben', { fullName: 'Ben Okoro' })
  const b = await s.browser('Ben')
  await b.signIn(ben)
  await b.go('/workspace') // his keys are made when he is there for the first time
  await b.shows('#workspace-new')
  const a = await s.browser('Anna')
  await a.signIn(anna)

  await a.go('/workspace')
  await a.tap('#workspace-new')
  await a.click(T('workspace.kind.document'), { exact: false, within: `document.querySelector('[role=menu]') ?? document.createElement('i')` })
  await a.fill('#document-name', `Minutes-${TAG}`)
  await a.submit('#document-name')
  await a.shows(PAGE, 30_000)
  const id = await a.attr('[data-testid=workspace-editor]', 'data-document')
  await a.b.evaluate(`document.querySelector('${PAGE}').focus()`)
  await a.b.send('Input.insertText', { text: `First${TAG}` })
  await a.b.waitFor(`document.querySelector('[data-testid=save-state]')?.dataset.state === 'saved'`, { timeout: 30_000, label: 'everything is saved' })

  await a.tap(`button[aria-label=${js(T('workspace.moreActions'))}]`)
  await a.pick(T('workspace.share.menuItem'))
  await a.pickPerson(T('workspace.share.who'), ben.email)
  await a.shows('[data-testid=share-with]')
  await a.clickInWindow(T('workspace.share.shareAction'))
  await a.choose(`[data-access=${js(ben.email)}] select`, '2')
  await a.shows(`[data-access=${js(ben.email)}][data-role="2"]`)
  await a.b.press('Escape', 'Escape', 27)
  await b.tap('[id^=workspace-tab-][id*=hared]')
  await b.shows(`[data-shared="${id}"]`, 30_000)
  await b.click(T('workspace.share.accept'))

  await a.click(T('workspace.collab.openIn'))
  await a.shows('#collab-agree')
  await a.shot('warning')
  await a.tap('#collab-agree')
  await a.clickInWindow(T('workspace.collab.convertConfirm'))
  await opened(a)
  await a.shot('open')
  check('the document is open in the Office editor', true)
  same('the page says that the server can read it', await a.attr('[data-testid=protection]', 'data-mode'), 'server')
  check('and so it is', (await kept(anna, id)).includes(`First${TAG}`))
  same('the editor can’t reach the app: the browser keeps the two apart', await a.b.evaluate(`(() => {
    const f = document.querySelector('${EDITOR} iframe')
    let inside = 'open to the app'
    try { void f.contentWindow.document } catch (e) { inside = e.name }
    return [f.contentDocument === null, inside]
  })()`), [true, 'SecurityError'])

  await b.go(`/workspace/${id}`)
  await opened(b)
  await type(a, `Anna${TAG}`)
  check('the server keeps what is written while the editor stays open', await keeps(anna, id, `First${TAG}`, `Anna${TAG}`))
  await type(b, `Ben${TAG}`)
  check('from both of them', await keeps(ben, id, `Anna${TAG}`, `Ben${TAG}`))
  await a.shot('both-anna')
  await b.shot('both-ben')

  await a.click(T('workspace.collab.returnE2ee'))
  await a.clickInWindow(T('workspace.collab.returnConfirm'))
  await a.shows(PAGE, 120_000)
  await a.see(`Ben${TAG}`)
  same('private again, with everything both wrote', [(await a.text(PAGE)).includes(`First${TAG}`), (await a.text(PAGE)).includes(`Anna${TAG}`), await a.attr('[data-testid=protection]', 'data-mode')], [true, true, 'e2ee'])
  await a.shot('private')
  await b.shows(PAGE, 60_000)
  await b.see(`Anna${TAG}`)
  check('and Ben goes on in the private editor', true)
  same('the server’s copy is gone', [await kept(anna, id), sql(`select edit_mode from workspace_documents where id = ${lit(id)}`)], ['status 409', 'e2ee'])
}

await s.run({ together })
