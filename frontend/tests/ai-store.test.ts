// The assistant as a whole: its store, its loop, its real access to files and
// its saving, against a played server and a model that follows a script.
import { beforeEach, test } from 'node:test'
import assert from 'node:assert/strict'
import { events, sent, server } from './lib/server'
import { Assistant } from './lib/assistant'
import { Drive } from './lib/drive'
import type { AIModel, AgentInfo, ChatRequest, StreamEvent } from '../src/services/ai/types'
import type { AttachOptions } from '../src/services/ai/store'

const { realClock } = await import('../src/services/gate')
realClock.sleep = async () => {} // what spaces requests out has tests of its own
const { AIStore } = await import('../src/services/ai/store')
const { inUse } = await import('../src/utils/inUse')
const { announceLeaving, lastThings } = await import('../src/utils/leaving')

const MODEL: AIModel = { id: 'openai/x', provider: 'openai', name: 'x', label: 'X', vendor: 'OpenAI', tools: true, vision: true, pdf: true, local: false, default: true }
const XWORK: AgentInfo = { id: 'xwork', label: 'XWork', model: 'claude-haiku-5-5', model_label: 'Claude Haiku 5.5', vendor: 'Anthropic', available: true }
const accountKey = new Uint8Array(32).fill(7)

let there: Assistant
let drive: Drive
const options = (more: Partial<AttachOptions> = {}): AttachOptions => ({
  userId: 'ann', getAccountKey: () => accountKey.slice(), language: 'en', rules: { trashDays: 30, versionsKept: 10 },
  t: ((k: string, p?: object) => (p ? `${k} ${JSON.stringify(p)}` : k)) as AttachOptions['t'], ...more,
})
const until = async (ready: () => boolean, what = String(ready)) => {
  for (let i = 0; i < 2000; i++) { if (ready()) return; await new Promise((go) => setImmediate(go)) }
  assert.fail(`never came: ${what}`)
}
/** The app in one tab. */
async function tab(more?: Partial<AttachOptions>) {
  const store = new AIStore()
  store.attach(options(more))
  await until(() => store.getState().phase === 'ready' && store.getState().models.length > 0)
  return store
}
type Store = InstanceType<typeof AIStore>
const words = (store: Store) => store.getState().active?.transcript.map((m) => m.content.map((b) => b.text ?? b.type).join(' | '))
const rest = (store: Store) => until(() => !store.getState().running)
const saved = (store: Store) => until(() => store.getState().save === 'saved', 'saved')

const says = (text: string): StreamEvent[] => [{ type: 'text', index: 0, text }, { type: 'done', stop_reason: 'end_turn' }]
let calls = 0
const uses = (name: string, input: object): StreamEvent[] => [{ type: 'tool_use', index: 0, id: `call${++calls}`, name, input }, { type: 'done', stop_reason: 'tool_use' }]

beforeEach(() => {
  there = new Assistant()
  there.models = [MODEL]
  there.agents = [XWORK]
  drive = new Drive().folder('fin', 'Finance').file('a', 'a.txt', 'alpha').file('b', 'b.txt', 'beta').team('mkt', 'Marketing', 'editor')
  server(there.answer(drive.answer))
  localStorage.setItem('avikeep-ai-prefs:ann', '{}')
})

test('a request: asked, answered, done, saved, and there again in another tab', async () => {
  const store = await tab()
  there.script.push(uses('move_files', { file_ids: ['a'], folder: 'Finance' }), says('It is in Finance now.'))
  const over = store.send('  Put a.txt into Finance\nplease ', [])
  await until(() => store.getState().pending.length === 1)
  assert.equal(store.getState().pending[0].interaction.kind, 'files')
  store.answer(store.getState().pending[0].toolId, 'allow')
  await until(() => store.getState().pending[0]?.interaction.kind === 'approve')
  assert.equal(drive.whereIs('a'), 'a.txt', 'nothing before the yes')
  store.answer(store.getState().pending[0].toolId, 'approve')
  await over
  assert.equal(drive.whereIs('a'), 'Finance/a.txt')
  assert.deepEqual(words(store), ['Put a.txt into Finance\nplease', 'tool_use', 'tool_result', 'It is in Finance now.'])
  assert.deepEqual([store.getState().turnStatus, store.getState().list[0].title], ['done', 'Put a.txt into Finance'])
  await saved(store)

  const second = await tab()
  const { id } = second.getState().list[0]
  await second.open(id)
  assert.deepEqual(words(second), words(store))
  assert.equal(second.getState().active?.access.files, true)
  assert.ok(!JSON.stringify([...there.rows]).includes('Finance'), 'the server cannot read any of it')

  // And back.
  const tool = Object.keys(second.getState().active!.tools)[0]
  assert.deepEqual(await second.undo(tool), { ok: true })
  assert.equal(drive.whereIs('a'), 'a.txt')
  assert.deepEqual(await second.undo(tool), { ok: false, reason: 'failed' }, 'only once')
})

test('an answer that broke off is asked for again, and the words are there once', async () => {
  const store = await tab()
  there.script.push([{ type: 'text', index: 0, text: 'Half' }, { type: 'error', code: 'unavailable', message: 'busy' }], says('Whole.'))
  await store.send('Hello', [])
  assert.deepEqual([store.getState().turnStatus, store.getState().turnError?.code, words(store)], ['error', 'unavailable', ['Hello']])
  await store.retry()
  assert.deepEqual(words(store), ['Hello', 'Whole.'])
  // Somebody who writes on instead of asking again: one message, not two in a row.
  there.script.push([{ type: 'error', code: 'unavailable', message: 'busy' }], says('Yes.'))
  await store.send('And now?', [])
  await store.send('Are you there?', [])
  assert.deepEqual(words(store), ['Hello', 'Whole.', 'And now? | Are you there?', 'Yes.'])
})

test('a page closed in the middle of a step: opened again, the conversation goes on', async () => {
  const store = await tab()
  there.script.push(uses('move_files', { file_ids: ['a'], folder: 'Finance' }))
  void store.send('Move it', [])
  await until(() => store.getState().pending.length === 1)
  await lastThings() // as far as it got; the tab is gone now
  const second = await tab()
  await second.open(second.getState().list[0].id)
  assert.deepEqual(words(second), ['Move it', 'tool_use', 'tool_result'])
  there.script.push(says('Shall I do it again?'))
  await second.retry() // the played server refuses a call without a result, like the real one
  assert.equal(second.getState().turnError, null)
  assert.match(there.requests.at(-1)!.messages[2].content[0].content!, /look before you do it again/)
  assert.deepEqual(words(second)?.at(-1), 'Shall I do it again?')
  store.stop()
  await rest(store)
})

test('stopping ends the question, the request, and what was asked for', async () => {
  const store = await tab()
  there.script.push(uses('move_files', { file_ids: ['a'], folder: 'Finance' }))
  const over = store.send('Move it', [])
  await until(() => store.getState().pending.length === 1)
  assert.ok(!inUse(), 'it waits for the person, who may have left')
  store.stop()
  await over
  assert.deepEqual([store.getState().running, store.getState().pending, store.getState().turnStatus], [false, [], 'stopped'])
  assert.equal(drive.whereIs('a'), 'a.txt')

  let given: AbortSignal | undefined
  there.script.push((_r: ChatRequest, signal: AbortSignal) => { given = signal; return new Promise(() => {}) })
  void store.send('Go on', [])
  await until(() => !!given)
  assert.ok(inUse(), 'somebody waits for it')
  announceLeaving() // the session is over
  assert.ok(given!.aborted)
})

test('a conversation keeps its new name, and gets the old one back when the server refuses', async () => {
  const store = await tab()
  there.script.push(says('Hi.'), says('Yes.'))
  await store.send('First words', [])
  await saved(store)
  const { id } = store.getState().list[0]
  await store.rename(id, '  A   better name ')
  assert.deepEqual([store.getState().list[0].title, store.getState().active?.title], ['A better name', 'A better name'])
  const second = await tab()
  await second.open(id)
  assert.equal(second.getState().active?.title, 'A better name', 'not the one in the text')
  await second.send('Go on', [])
  await saved(second)
  assert.equal((await tab()).getState().list[0].title, 'A better name', 'and it stays when the conversation goes on')

  server((r) => (r.method === 'patch' ? [500, { code: 'SERVER_ERROR' }] : there.answer(drive.answer)(r)))
  await assert.rejects(second.rename(id, 'Another'))
  await assert.rejects(second.togglePin(id))
  const [row] = second.getState().list
  assert.deepEqual([row.title, row.pinned, second.getState().active?.title], ['A better name', false, 'A better name'])
  server(there.answer(drive.answer))
  // One the server has not got yet can be named, too.
  there.trouble.push([500])
  second.newConversation()
  await second.send('Unnamed', [])
  await until(() => second.getState().save === 'error')
  await second.rename(second.getState().activeId!, 'Named')
  assert.equal(second.getState().save, 'saved')
  await second.togglePin(id)
  assert.deepEqual([second.getState().list[0].pinned, there.rows.get(id)?.pinned], [true, true])
})

test('two tabs: the one that is behind does not write over the other', async () => {
  const first = await tab()
  there.script.push(says('One.'))
  await first.send('Hello', [])
  await saved(first)
  const { id } = first.getState().list[0]
  const second = await tab()
  await second.open(id)
  there.script.push(says('Two.'), says('Three.'))
  await second.send('From the second tab', [])
  await saved(second)
  await first.loadList() // the list says there is something newer; the text here is as old as before
  await first.send('From the first tab', [])
  await until(() => first.getState().save === 'conflict')
  await first.send('Once more', [])
  assert.ok(!words(first)?.includes('Once more'), 'what could not be saved is not taken')
  await first.reloadActive()
  assert.deepEqual(words(first), ['Hello', 'One.', 'From the second tab', 'Two.'])
  there.script.push(says('Four.'))
  await first.send('Now it fits', [])
  await saved(first)
  assert.deepEqual([first.getState().save, there.rows.size], ['saved', 1])
})

test('another conversation can be opened while the last one is not saved yet', async () => {
  const store = await tab()
  there.script.push(says('A.'), says('B.'))
  await store.send('First', [])
  await saved(store)
  const first = store.getState().activeId!
  there.trouble.push([500], [500], [500])
  store.newConversation()
  assert.equal(store.getState().save, 'idle')
  await store.send('Second', [])
  await until(() => store.getState().save === 'error')
  const second = store.getState().activeId!
  await store.open(first)
  assert.deepEqual([store.getState().save, words(store)?.[0]], ['idle', 'First'])
  const rows = () => store.getState().list.map((c) => [c.title, !!c.unsaved])
  assert.deepEqual(rows(), [['Second', true], ['First', false]])
  await store.loadList()
  assert.deepEqual(rows(), [['Second', true], ['First', false]], 'one the server does not know yet stays in the list')
  await store.open(second)
  assert.deepEqual([words(store), store.getState().save], [['Second', 'B.'], 'error'], 'it goes on from here')
  there.trouble.length = 0
  await lastThings()
  assert.deepEqual(rows(), [['Second', false], ['First', false]])
  there.rows.delete(first)
  await store.loadList()
  assert.deepEqual(rows(), [['Second', false]], 'one that was deleted somewhere else goes')
})

test('deleting: what cannot be deleted stays, what is deleted stays away', async () => {
  const store = await tab()
  there.script.push(says('Hi.'))
  await store.send('Hello', [])
  const { id } = store.getState().list[0]
  server((r) => (r.method === 'delete' ? [500, { code: 'SERVER_ERROR' }] : there.answer(drive.answer)(r)))
  await assert.rejects(store.remove(id))
  assert.equal(store.getState().list.length, 1)
  server(there.answer(drive.answer))
  await store.remove(id)
  await lastThings()
  assert.deepEqual([store.getState().list, store.getState().active, there.rows.size], [[], null, 0])
})

test('somebody else at the same page finds nothing of the last person', async () => {
  const store = await tab()
  store.draft = 'half a sentence'
  there.script.push(says('Hi.'))
  await store.send('Hello', [])
  there.rows.clear()
  sent.length = 0
  const bob = options({ userId: 'bob', getAccountKey: () => new Uint8Array(32).fill(9) })
  store.attach(bob)
  await until(() => store.getState().phase === 'ready')
  await lastThings()
  assert.deepEqual([store.getState().active, store.getState().list, store.draft], [null, [], ''])
  assert.ok(!sent.some((r) => r.method === 'put'), 'and nothing of theirs is saved in this account')
  there.script.push(says('Hi, Bob.'))
  await store.send('Me now', [])
  await saved(store)
  const again = await tab(bob)
  await again.open(again.getState().list[0].id)
  assert.deepEqual(words(again), ['Me now', 'Hi, Bob.'], 'sealed with their own key, not with the one before')
})

test('without the account key there is nothing to read and nothing is written', async () => {
  const store = new AIStore()
  store.attach(options({ getAccountKey: () => null }))
  await until(() => store.getState().phase === 'locked' && store.getState().models.length > 0)
  await store.send('Hello', [])
  assert.deepEqual([there.requests, there.log, store.getState().active], [[], [], null])
  // It opens by itself once the key is there.
  store.attach(options())
  await until(() => store.getState().phase === 'ready')
})

test('closing the page is questioned only while something would be lost', async () => {
  const store = await tab()
  const asks = () => {
    const e = new Event('beforeunload', { cancelable: true })
    window.dispatchEvent(e)
    return e.defaultPrevented
  }
  assert.equal(asks(), false)
  there.trouble.push([500])
  there.script.push(says('Hi.'))
  await store.send('Hello', [])
  await until(() => store.getState().save === 'error')
  assert.equal(asks(), true)
  window.dispatchEvent(new Event('online')) // tried again at once
  await saved(store)
  assert.equal(asks(), false)
  events.length = 0
})

test('XWork: its own model, its own tools, nothing asked for its own small changes', async () => {
  const store = await tab()
  store.setAgent('xwork')
  assert.equal(store.currentModel()?.name, 'claude-haiku-5-5')
  there.script.push(uses('create_file', { name: 'plan', format: 'txt', text: 'v1' }), says('Done.'))
  const over = store.send('Write a plan', [])
  await until(() => store.getState().pending.length === 1)
  store.answer(store.getState().pending[0].toolId, 'allow') // seeing the files, nothing else
  await over
  await drive.settled()
  assert.equal(drive.textOf('new1'), 'v1')
  assert.deepEqual([there.requests[0].agent, there.requests.length], ['xwork', 2])
  const [tool] = Object.keys(store.getState().active!.tools)
  assert.deepEqual(await store.undo(tool), { ok: true })
  assert.equal(drive.thing('new1'), undefined)
  assert.equal(drive.trash.length, 1, 'in the Trash, not gone')

  XWORK.available = false
  await store.loadModels()
  XWORK.available = true
  assert.equal(store.currentModel(), undefined, 'and nobody else answers in its place')
  assert.equal(store.agentInfo()?.available, false)
})

test('undo leaves alone what was changed again since', async () => {
  const store = await tab()
  store.setAgent('xwork')
  there.script.push(uses('read_file', { id: 'a' }), uses('save_file_version', { id: 'a', markdown: 'alpha 2', replace_original: true }), says('Done.'))
  const over = store.send('Improve it', [{ key: 'k', info: { name: 'a.txt', size: 5, kind: 'file', fileId: 'a' }, block: { type: 'text', text: 'a.txt (a)' } }])
  await until(() => store.getState().pending.length === 1)
  assert.equal(store.getState().pending[0].interaction.kind, 'approve', 'a file they picked themselves is read without another question')
  store.answer(store.getState().pending[0].toolId, 'approve')
  await over
  await drive.settled()
  assert.equal(drive.textOf('a'), 'alpha 2')
  const tool = Object.values(store.getState().active!.tools).find((x) => x.change)!
  Object.assign(drive.thing('a')!, { version: 3, content: new TextEncoder().encode('somebody else') })
  assert.deepEqual(await store.undo(tool.id), { ok: false, reason: 'conflict' })
  assert.equal(drive.textOf('a'), 'somebody else')
  drive.thing('a')!.version = 2
  assert.deepEqual(await store.undo(tool.id), { ok: true })
  assert.equal(drive.textOf('a'), 'alpha')
})
