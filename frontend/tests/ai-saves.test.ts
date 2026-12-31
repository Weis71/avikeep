// Saved conversations keep up with what is said, whatever happens on the way:
// src/services/ai/saves.ts and conversations.ts, against a played server.
import { beforeEach, mock, test } from 'node:test'
import assert from 'node:assert/strict'
import { server } from './lib/server'
import { Assistant } from './lib/assistant'
import { settle } from './lib/settle'
import type { Conversation } from '../src/services/ai/types'

const { deriveConversationKey, listConversations, loadConversation, sealConversation, sealTitle } = await import('../src/services/ai/conversations')
const { Saves } = await import('../src/services/ai/saves')

const key = await deriveConversationKey(new Uint8Array(32).fill(7))
const id = '11111111-1111-4111-8111-111111111111'
const other = '22222222-2222-4222-8222-222222222222'

const talk = (of = id): Conversation => ({
  v: 1, id: of, title: 'Trip', createdAt: '', updatedAt: '', modelId: 'm', mode: 'agent', language: 'en',
  transcript: [{ role: 'user', content: [{ type: 'text', text: 'one' }] }], meta: [{ at: '' }], tools: {}, access: { workspace: false, shareAll: false, sharedDocs: [] },
})
const say = (c: Conversation, text: string) => { c.transcript[0].content[0].text = text }

let there: Assistant
let saves: InstanceType<typeof Saves>
let told: string[]
let open: CryptoKey | null
/** What the server has of it, read as another device would. */
const stored = async (of = id) => (await loadConversation(key, of)).conversation.transcript[0].content[0].text
const pass = async (ms: number) => { mock.timers.tick(ms); await settle() }

beforeEach(() => {
  mock.timers.reset()
  mock.timers.enable({ apis: ['setTimeout'] })
  there = new Assistant()
  server(there.answer())
  told = []
  open = key
  saves = new Saves(() => open, (of) => { told.push(saves.state(of)) })
})

test('what is said is sent after a moment, sealed, and the last of it only', async () => {
  const c = talk()
  saves.keep(c, 0)
  assert.equal(saves.state(id), 'idle')
  for (const text of ['one', 'two', 'three']) { say(c, text); saves.later(id); await pass(500) }
  assert.deepEqual([there.log, saves.pending, saves.unsaved(id)], [[], true, c])
  await pass(100)
  assert.deepEqual(there.log, [`put ${id} 0`])
  assert.deepEqual(told, ['saving', 'saved'])
  assert.deepEqual([saves.state(id), saves.pending, saves.unsaved(id)], ['saved', false, null])
  assert.ok(!JSON.stringify([...there.rows]).includes('three') && !JSON.stringify([...there.rows]).includes('Trip'))
  assert.equal(await stored(), 'three')
  say(c, 'four'); saves.later(id)
  await pass(600)
  assert.equal(await stored(), 'four')
  assert.equal(there.rows.get(id)?.revision, 2)
})

test('one save at a time, and what is said meanwhile follows', async () => {
  let go = () => {}
  there.hold = new Promise((done) => { go = done })
  const c = talk()
  saves.keep(c, 0)
  saves.later(id, 0)
  await pass(0)
  assert.equal(saves.state(id), 'saving')
  say(c, 'two'); saves.later(id)
  await pass(600)
  assert.deepEqual(there.log, [`put ${id} 0`], 'the second waits for the first')
  assert.deepEqual(told, ['saving'])
  there.hold = null
  go()
  await settle()
  assert.deepEqual(told, ['saving', 'saving', 'saved'], 'never "saved" while something waits')
  assert.equal(await stored(), 'two')
})

test('no answer is not taken for a change from somewhere else, not even to the very first save', async () => {
  const c = talk()
  saves.keep(c, 0)
  there.trouble.push('lost')
  saves.later(id, 0)
  await pass(0)
  assert.deepEqual([saves.state(id), saves.pending, there.rows.get(id)?.revision], ['error', true, 1])
  say(c, 'two')
  // Twice in a row, too.
  there.trouble.push('lost')
  await pass(2000)
  assert.equal(saves.state(id), 'error')
  await pass(4000)
  assert.equal(saves.state(id), 'saved')
  assert.equal(await stored(), 'two')
  say(c, 'three'); saves.later(id)
  await pass(600)
  assert.equal(there.log.at(-1), `put ${id} 2`, 'the next one goes straight through')
})

test('what went on somewhere else is never overwritten', async () => {
  for (const lost of [false, true]) {
    there.rows.clear()
    const c = talk()
    saves.keep(c, 0)
    if (lost) there.trouble.push('lost')
    await (saves.later(id, 0), pass(0))
    const elsewhere = talk()
    say(elsewhere, 'from another tab')
    Object.assign(there.rows.get(id)!, await sealConversation(key, elsewhere), { revision: 9 })
    say(c, 'mine'); saves.later(id)
    await pass(2000)
    assert.equal(saves.state(id), 'conflict', lost ? 'after a lost answer' : 'after a good one')
    assert.equal(await stored(), 'from another tab')
    const sent = there.log.length
    saves.later(id); await pass(60_000); await saves.now(id)
    assert.equal(there.log.length, sent, 'and nothing more is tried')
    assert.equal(saves.pending, false)
  }
})

test('one deleted somewhere else does not come back', async () => {
  const c = talk()
  saves.keep(c, 0)
  saves.later(id, 0); await pass(0)
  there.rows.clear()
  say(c, 'two'); saves.later(id); await pass(60_000)
  assert.equal(saves.state(id), 'gone')
  assert.equal(there.rows.size, 0)
})

test('a server that does not take it is asked again, more and more seldom, and at once when somebody goes on', async () => {
  const c = talk()
  saves.keep(c, 0)
  there.trouble.push(...Array(8).fill([500, { code: 'SERVER_ERROR' }]))
  saves.later(id, 0); await pass(0)
  for (const [i, wait] of [2000, 4000, 8000, 15_000, 30_000, 30_000].entries()) {
    await pass(wait - 1)
    assert.equal(there.log.length, i + 1, `not before ${wait}`)
    await pass(1)
    assert.equal(there.log.length, i + 2)
    assert.equal(saves.state(id), 'error')
  }
  saves.later(id); await pass(600)
  assert.equal(there.log.length, 8, 'a change does not wait for the long pause')
  await pass(2000)
  assert.equal(saves.state(id), 'saved')
  there.trouble.push(null)
  saves.later(id, 0); await pass(0)
  assert.equal(saves.state(id), 'error')
  await saves.all() // the connection is back
  assert.equal(saves.state(id), 'saved')
})

test('what the server has a reason to refuse waits for the next change', async () => {
  const c = talk()
  saves.keep(c, 0)
  for (const [status, code, state] of [[413, 'TOO_LARGE', 'too_large'], [409, 'QUOTA_EXCEEDED', 'full'], [409, 'TOO_MANY', 'too_many']] as const) {
    there.trouble.push([status, { code }])
    const before = there.log.length
    saves.later(id); await pass(600)
    assert.equal(saves.state(id), state)
    await pass(120_000)
    assert.equal(there.log.length, before + 1, code)
    assert.ok(saves.pending, 'it would be lost with the page')
  }
  saves.later(id); await pass(600)
  assert.equal(saves.state(id), 'saved')
})

test('each conversation waits for itself', async () => {
  const [a, b] = [talk(), talk(other)]
  saves.keep(a, 0); saves.keep(b, 0)
  there.trouble.push([500], undefined as never)
  saves.later(id, 0); await pass(0)
  saves.later(other, 0); await pass(0)
  assert.deepEqual([saves.state(id), saves.state(other)], ['error', 'saved'])
  await saves.all()
  assert.deepEqual([...there.rows.keys()].sort(), [id, other])
})

test('a deleted conversation is not brought back by a save on its way, or by one that waits', async () => {
  let go = () => {}
  there.hold = new Promise((done) => { go = done })
  const c = talk()
  saves.keep(c, 0)
  saves.later(id, 0); await pass(0)
  say(c, 'two'); saves.later(id) // and one more is waiting
  const gone = saves.remove(id)
  await pass(600)
  there.hold = null
  go()
  await gone
  await pass(60_000)
  assert.deepEqual(there.log, [`put ${id} 0`, `delete ${id}`])
  assert.equal(there.rows.size, 0)
  assert.equal(saves.state(id), 'idle')
  // One that never reached the server can be thrown away, too.
  saves.keep(talk(other), 0)
  await saves.remove(other)
})

test('what changes while it is being deleted does not bring it back either', async () => {
  const c = talk()
  saves.keep(c, 0)
  saves.later(id, 0); await pass(0)
  let go = () => {}
  const asked = new Promise<void>((done) => { go = done })
  server(async (r) => { if (r.method === 'delete') await asked; return there.answer()(r) })
  const gone = saves.remove(id)
  saves.later(id)
  await pass(600)
  await saves.all()
  go()
  await gone
  await pass(60_000)
  assert.deepEqual(there.log, [`put ${id} 0`, `delete ${id}`])
})

test('a deletion the server refuses is said, and saving goes on', async () => {
  const c = talk()
  saves.keep(c, 0)
  saves.later(id, 0); await pass(0)
  server((r) => (r.method === 'delete' ? [500, { code: 'SERVER_ERROR' }] : there.answer()(r)))
  say(c, 'two'); saves.later(id)
  await assert.rejects(saves.remove(id))
  await pass(0)
  assert.equal(await stored(), 'two')
  assert.equal(saves.state(id), 'saved')
})

test('without the key nothing leaves, and with it everything does', async () => {
  saves.keep(talk(), 0)
  open = null
  saves.later(id); await pass(600)
  assert.deepEqual([there.log, saves.pending], [[], true])
  open = key
  await saves.all()
  assert.equal(await stored(), 'one')
})

test('when somebody else signs in, nothing of the last one is sent', async () => {
  saves.keep(talk(), 0)
  saves.later(id)
  saves.clear()
  await pass(60_000)
  assert.deepEqual([there.log, saves.pending], [[], false])
})

// ── Reading them again ────────────────────────────────────────────────────────

test('a new title counts although the text beside it still has the old one', async () => {
  there.rows.set(id, { ...(await sealConversation(key, talk())), revision: 1, pinned: false, updated_at: '' })
  there.rows.get(id)!.title_enc = await sealTitle(key, id, 'Trip to Rome')
  assert.equal((await loadConversation(key, id)).conversation.title, 'Trip to Rome')
  assert.deepEqual((await listConversations(key)).map((c) => c.title), ['Trip to Rome'])
})

test('nothing can be put in the place of something else', async () => {
  const mine = await sealConversation(key, talk())
  there.rows.set(id, { ...mine, revision: 1, pinned: false, updated_at: '' })
  there.rows.set(other, { ...mine, revision: 1, pinned: false, updated_at: '' })
  await assert.rejects(loadConversation(key, other), 'one conversation in the row of another')
  assert.equal((await listConversations(key)).find((c) => c.id === other)?.unreadable, true)
  Object.assign(there.rows.get(id)!, { body_enc: mine.title_enc })
  await assert.rejects(loadConversation(key, id), 'a title where the text belongs')
  const stranger = await deriveConversationKey(new Uint8Array(32).fill(8))
  there.rows.set(id, { ...mine, revision: 1, pinned: false, updated_at: '' })
  await assert.rejects(loadConversation(stranger, id))
})

test('a conversation left in the middle of a step can go on', async () => {
  const c = talk()
  c.updatedAt = '2026-06-01T10:00:00Z'
  c.transcript.push({ role: 'assistant', content: [{ type: 'text', text: 'Moving…' }, ...['done', 'failed', 'asking', 'unknown'].map((n) => ({ type: 'tool_use' as const, id: n, name: 'move_files', input: {} }))] })
  c.meta.push({ at: '' })
  const run = { name: 'move_files', input: {}, startedAt: 1 }
  c.tools = {
    done: { ...run, id: 'done', status: 'done', finishedAt: 2, output: 'Moved 3 of 3.' },
    failed: { ...run, id: 'failed', status: 'error', finishedAt: 2, output: 'No such folder.' },
    asking: { ...run, id: 'asking', status: 'awaiting' },
  }
  there.rows.set(id, { ...(await sealConversation(key, c)), revision: 1, pinned: false, updated_at: '' })
  const { conversation } = await loadConversation(key, id)
  const [, , last] = conversation.transcript
  assert.equal(last.role, 'user')
  assert.equal(conversation.meta.length, 3)
  assert.deepEqual(last.content.map((b) => [b.tool_use_id, b.is_error ?? false, b.content?.slice(0, 22)]), [
    ['done', false, 'Moved 3 of 3.'], ['failed', true, 'No such folder.'], ['asking', true, 'The page was closed be'], ['unknown', true, 'The page was closed be'],
  ])
  assert.equal(conversation.tools.asking.status, 'stopped')
  // Opened again without having gone on: nothing is added twice.
  there.rows.set(id, { ...(await sealConversation(key, conversation)), revision: 2, pinned: false, updated_at: '' })
  assert.equal((await loadConversation(key, id)).conversation.transcript.length, 3)
})
