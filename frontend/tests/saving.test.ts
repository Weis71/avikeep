// What somebody types reaches the server, whatever happens on the way:
// src/components/workspace/saving.ts, against a server played here.
import { beforeEach, mock, test } from 'node:test'
import assert from 'node:assert/strict'
import { Saving } from '../src/components/workspace/saving'
import type { DocumentModel } from '../src/utils/workspace/provider'

const html = (text: string) => ({ schema: 1, kind: 'document', html: text }) as DocumentModel
const json = (text: string) => JSON.stringify(html(text))
const refusal = (status: number, code: string, more: object = {}) => ({ isAxiosError: true, response: { status, data: { code, ...more }, headers: {} } })
const noAnswer = { isAxiosError: true }

/** One document on a server, and what goes wrong with the next saves. */
class Server {
  text = json('start')
  revision = 7
  writes: { text: string; revision: number; restored: boolean }[] = []
  /** Taken in turn: 'lost' stores the text and gives no answer. */
  trouble: unknown[] = []
  busy = 0
  most = 0
  reads = 0
  attempts = 0
  hold: Promise<void> | null = null
  holdAnswer: Promise<void> | null = null
  holdRead: Promise<void> | null = null

  read = async () => {
    this.reads++
    const answer = { text: this.text, revision: this.revision }
    await this.holdRead
    return answer
  }
  write = async (text: string, revision: number, restored = false) => {
    this.attempts++
    this.most = Math.max(this.most, ++this.busy)
    try {
      await this.hold
      const trouble = this.trouble.shift()
      if (trouble && trouble !== 'lost') throw trouble
      if (revision && revision !== this.revision) throw refusal(409, 'REVISION_CONFLICT', { server_revision: this.revision })
      this.writes.push({ text, revision, restored })
      this.text = text
      const answer = ++this.revision
      await this.holdAnswer
      if (trouble) throw noAnswer
      return answer
    } finally {
      this.busy--
    }
  }
  /** Somebody else saves. */
  other(text: string) { this.text = json(text); return ++this.revision }
}

let clock = 0
let server: Server
let saving: Saving
let shown: string[]

/** Lets everything run that does not wait for a time. */
// Encryption works in other threads. How long it takes depends on what else the
// computer does, so it is waited for and not guessed.
let working = 0
for (const name of ['encrypt', 'decrypt', 'digest', 'importKey', 'exportKey', 'generateKey', 'deriveKey', 'deriveBits', 'sign', 'verify'] as const) {
  const real = (crypto.subtle[name] as (...args: unknown[]) => Promise<unknown>).bind(crypto.subtle)
  Object.defineProperty(crypto.subtle, name, { value: (...args: unknown[]) => { working++; return real(...args).finally(() => { working-- }) } })
}
const settle = async () => { for (let quiet = 0; quiet < 40; quiet = working ? 0 : quiet + 1) await new Promise((go) => setImmediate(go)) }
const pass = async (ms: number) => { clock += ms; mock.timers.tick(ms); await settle() }

beforeEach(async () => {
  mock.reset()
  mock.timers.reset()
  mock.timers.enable({ apis: ['setTimeout'] })
  mock.method(performance, 'now', () => clock)
  server = new Server()
  shown = []
  const opened = await Saving.open(server)
  assert.equal(opened.text, json('start'))
  saving = opened.saving
  saving.onText = (text) => { shown.push(text) }
})

test('what is typed is saved once somebody pauses, the newest text only', async () => {
  assert.equal(saving.get().is, 'idle')
  for (const text of ['a', 'ab', 'abc']) { saving.changed(html(text)); await pass(300) }
  assert.equal(saving.get().is, 'unsaved')
  assert.deepEqual(saving.pending, html('abc'))
  await pass(1200)
  assert.deepEqual(server.writes, [{ text: json('abc'), revision: 7, restored: false }])
  assert.equal(saving.get().is, 'saved')
  assert.equal(saving.pending, null)
  assert.equal(saving.at, 8)
})

test('somebody who does not pause is saved every ten seconds all the same', async () => {
  for (let i = 0; i < 25; i++) { saving.changed(html(`word ${i}`)); await pass(500) }
  assert.equal(server.writes.length, 1)
  await pass(1200)
  assert.equal(server.text, json('word 24'))
})

test('one save at a time; what is typed meanwhile follows', async () => {
  let go = () => {}
  server.hold = new Promise((done) => { go = done })
  saving.changed(html('one'))
  await pass(1200)
  assert.equal(saving.get().is, 'saving')
  saving.changed(html('two'))
  saving.changed(html('three'))
  await pass(5000)
  assert.equal(server.most, 1)
  assert.deepEqual(saving.pending, html('three'))
  server.hold = null
  go()
  await settle()
  assert.equal(saving.get().is, 'unsaved')
  await pass(1200)
  assert.deepEqual(server.writes.map((w) => w.text), [json('one'), json('three')])
  assert.equal(server.most, 1)
  assert.equal(saving.get().is, 'saved')
})

test('a save that fails late does not bring back the older text', async () => {
  let go = () => {}
  server.hold = new Promise((done) => { go = done })
  server.trouble = [noAnswer]
  saving.changed(html('older'))
  await pass(1200)
  saving.changed(html('newer'))
  server.hold = null
  go()
  await settle()
  assert.equal(saving.get().is, 'failed')
  assert.deepEqual(saving.pending, html('newer'))
  await pass(2000)
  assert.deepEqual(server.writes.map((w) => w.text), [json('newer')])
})

test('saving at once, twice, is still one save at a time', async () => {
  let go = () => {}
  server.hold = new Promise((done) => { go = done })
  saving.changed(html('one'))
  let done = 0
  const both = Promise.all([saving.now(), saving.now()].map(async (one) => { const good = await one; done++; return good }))
  await settle()
  assert.equal(done, 0) // neither says so before it is true
  saving.changed(html('two'))
  await pass(1200)
  assert.equal(server.most, 1)
  server.hold = null
  go()
  assert.deepEqual(await both, [true, true])
  assert.equal(server.most, 1)
  assert.equal(server.text, json('two'))
})

test('typed and taken back is nothing to send', async () => {
  saving.changed(html('x'))
  saving.changed(html('start'))
  await pass(1200)
  assert.equal(server.writes.length, 0)
  assert.equal(saving.get().is, 'saved')
})

test('without a connection it goes on trying, with the newest text', async () => {
  server.trouble = [noAnswer, noAnswer, refusal(503, 'UNAVAILABLE')]
  saving.changed(html('old'))
  await pass(1200)
  assert.equal(saving.get().is, 'failed')
  assert.deepEqual(saving.pending, html('old'))
  saving.changed(html('new'))
  assert.equal(saving.get().is, 'failed')
  await pass(2000)
  assert.deepEqual(saving.pending, html('new')) // never the older one again
  await pass(4000)
  assert.equal(server.writes.length, 0)
  await pass(8000)
  assert.deepEqual(server.writes.map((w) => w.text), [json('new')])
  assert.equal(saving.get().is, 'saved')
  // A server that is away for long is asked less and less often.
  server.trouble = Array(100).fill(noAnswer)
  server.attempts = 0
  saving.changed(html('newer'))
  for (let i = 0; i < 60; i++) await pass(1000)
  assert.equal(server.attempts, 5)
  await pass(30_000)
  assert.equal(server.attempts, 6)
})

test('a server that says when to come back is not asked before', async () => {
  server.trouble = [refusal(429, 'RATE_LIMITED', { retry_after: 20 })]
  saving.changed(html('x'))
  await pass(1200)
  await pass(19_000)
  assert.equal(server.writes.length, 0)
  await pass(1000)
  assert.equal(server.writes.length, 1)
})

test('a save whose answer was lost is no change by somebody else', async () => {
  server.trouble = ['lost']
  saving.changed(html('mine'))
  await pass(1200)
  assert.equal(saving.get().is, 'failed')
  saving.changed(html('mine, and more'))
  await pass(2000)
  assert.equal(saving.get().is, 'saved')
  assert.equal(server.text, json('mine, and more'))
  assert.deepEqual(shown, [])
})

test('the same text under a new key is no change either', async () => {
  saving.changed(html('mine'))
  server.revision++ // sealed again: another revision, the same text
  await pass(1200)
  assert.equal(saving.get().is, 'saved')
  assert.equal(server.text, json('mine'))
  // The same when the server says so before anything is saved.
  saving.changed(html('mine 2'))
  saving.heard(++server.revision)
  await settle()
  assert.equal(saving.get().is, 'unsaved')
  await pass(1200)
  assert.equal(server.text, json('mine 2'))
  assert.equal(server.writes.at(-1)!.revision, server.revision - 1)
})

test('two different texts are the person’s decision, and nothing is lost meanwhile', async () => {
  saving.changed(html('mine'))
  server.other('theirs')
  await pass(1200)
  assert.equal(saving.get().is, 'conflict')
  saving.changed(html('mine, still typing'))
  await pass(60_000)
  assert.equal(server.text, json('theirs'))
  assert.deepEqual(saving.pending, html('mine, still typing'))
  assert.equal(await saving.now(), false)

  assert.equal(await saving.keepMine(), true)
  assert.equal(server.text, json('mine, still typing'))
  assert.equal(server.writes.at(-1)!.revision, 0) // the server keeps theirs as a version
  assert.equal(saving.get().is, 'saved')
  saving.changed(html('later'))
  await pass(1200)
  assert.equal(server.writes.at(-1)!.revision, server.revision - 1) // and no longer over anything
})

test('taking the other text shows it and saves nothing', async () => {
  saving.changed(html('mine'))
  server.other('theirs')
  await pass(1200)
  await saving.takeTheirs()
  assert.deepEqual(shown, [json('theirs')])
  assert.equal(saving.pending, null)
  assert.equal(server.writes.length, 0)
  saving.changed(html('on top of theirs'))
  await pass(1200)
  assert.equal(server.text, json('on top of theirs'))
})

test('somebody else’s text is shown when nothing waits here, and is no reason to save', async () => {
  saving.heard(server.other('theirs'))
  await settle()
  assert.deepEqual(shown, [json('theirs')])
  await pass(60_000)
  assert.equal(server.writes.length, 0)
  const reads = server.reads
  saving.heard(server.revision) // the same news once more, or of one's own save
  await pass(1000)
  assert.equal(server.reads, reads)
})

test('an answer from before one’s own save does not bring back what was', async () => {
  let go = () => {}
  server.holdRead = new Promise((done) => { go = done })
  void saving.look()
  await settle()
  saving.changed(html('mine'))
  await pass(1200)
  assert.equal(saving.get().is, 'saved')
  server.holdRead = null
  go()
  await settle()
  assert.deepEqual(shown, [])
  saving.changed(html('mine, and more'))
  await pass(1200)
  assert.equal(saving.get().is, 'saved')
  assert.equal(server.writes.at(-1)!.revision, server.revision - 1)
})

test('news that come while a save is under way are looked at after it', async () => {
  let go = () => {}
  server.holdAnswer = new Promise((done) => { go = done })
  saving.changed(html('mine'))
  await pass(1200)
  assert.equal(server.text, json('mine')) // there, but no answer yet
  saving.heard(server.other('mine, and theirs'))
  await settle()
  assert.deepEqual(shown, [])
  server.holdAnswer = null
  go()
  await settle()
  assert.deepEqual(shown, [json('mine, and theirs')])
  assert.equal(saving.get().is, 'saved')
})

test('news about another text while somebody types asks at once', async () => {
  saving.changed(html('mine'))
  saving.heard(server.other('theirs'))
  await settle()
  assert.equal(saving.get().is, 'conflict')
  assert.deepEqual(shown, [])
  await pass(60_000)
  assert.equal(server.text, json('theirs'))
})

test('what can never be saved from here is not tried again, and stays', async () => {
  for (const err of [refusal(404, 'NOT_FOUND'), refusal(403, 'READ_ONLY'), refusal(409, 'ALREADY_COLLABORATIVE')]) {
    const { saving: one } = await Saving.open(server)
    server.trouble = [err]
    one.changed(html('mine'))
    await pass(1200)
    assert.equal(one.get().is, 'stopped')
    one.changed(html('mine, too'))
    await pass(120_000)
    assert.deepEqual(one.pending, html('mine, too'))
    assert.equal(await one.now(), false)
  }
  assert.equal(server.writes.length, 0)
})

test('a text that is too large waits for another text', async () => {
  server.trouble = [refusal(413, 'TOO_LARGE')]
  saving.changed(html('long'))
  await pass(1200)
  assert.equal(saving.get().is, 'failed')
  await pass(120_000)
  assert.equal(server.writes.length, 0)
  saving.changed(html('short'))
  await pass(1200)
  assert.equal(server.text, json('short'))
})

test('an earlier version comes back after what was typed is safe', async () => {
  saving.changed(html('mine'))
  await saving.restore(json('long ago'))
  assert.deepEqual(server.writes, [
    { text: json('mine'), revision: 7, restored: false },
    { text: json('long ago'), revision: 8, restored: true },
  ])
  assert.deepEqual(shown, [json('long ago')])
  assert.equal(saving.get().is, 'saved')
  // What is typed while it comes back does not race it.
  let go = () => {}
  server.hold = new Promise((done) => { go = done })
  server.most = 0
  const back = saving.restore(json('longer ago'))
  await settle()
  saving.changed(html('typed into the text that goes'))
  await pass(5000)
  assert.equal(server.most, 1)
  server.hold = null
  go()
  await back
  await pass(5000)
  assert.equal(server.text, json('longer ago'))
  assert.equal(shown.at(-1), json('longer ago'))
  // With a conflict open, nothing is put back over it.
  saving.changed(html('more'))
  server.other('theirs')
  await pass(1200)
  await assert.rejects(saving.restore(json('long ago')))
  assert.equal(server.text, json('theirs'))
})

test('what was given up is not sent any more', async () => {
  saving.changed(html('mine'))
  saving.giveUp()
  await pass(60_000)
  assert.equal(server.writes.length, 0)
  assert.equal(saving.pending, null)
})
