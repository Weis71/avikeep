import test from 'node:test'
import assert from 'node:assert/strict'
import { createTitleCache } from '../src/components/home/titleCache'

// The cache behind Home's "Continue editing" and the search bar's documents
// (components/home/documentTitles.ts). Reads are fakes that count their calls;
// the clock is a number the test moves.

function deferred<T>() {
  let resolve!: (v: T) => void
  let reject!: (e: unknown) => void
  const promise = new Promise<T>((res, rej) => { resolve = res; reject = rej })
  return { promise, resolve, reject }
}

function setup(maxAgeMs = 30_000) {
  let clock = 1_000
  const cache = createTitleCache<string[]>(maxAgeMs, () => clock)
  return { cache, advance: (ms: number) => { clock += ms } }
}

test('a list read for an account is reused while it is fresh', async () => {
  const { cache, advance } = setup()
  let reads = 0
  const read = async () => { reads += 1; return ['Plan'] }
  assert.deepEqual(await cache.load('u1', read), ['Plan'])
  advance(29_999)
  assert.deepEqual(await cache.load('u1', read), ['Plan'])
  assert.equal(reads, 1)
})

test('after the time limit the list is read again', async () => {
  const { cache, advance } = setup()
  let reads = 0
  const read = async () => { reads += 1; return [`v${reads}`] }
  await cache.load('u1', read)
  advance(30_000)
  assert.deepEqual(await cache.load('u1', read), ['v2'])
  assert.equal(reads, 2)
})

test('forget makes the next load read again: a document created in the Workspace shows on Home at once', async () => {
  const { cache } = setup()
  let list: string[] = []
  let reads = 0
  const read = async () => { reads += 1; return [...list] }
  assert.deepEqual(await cache.load('u1', read), [], 'Home first saw no documents')
  list = ['Quarterly plan'] // created in the Workspace...
  cache.forget() // ...which forgets the cached list when its own list changes
  assert.deepEqual(await cache.load('u1', read), ['Quarterly plan'])
  assert.equal(reads, 2)
})

test('a read that started before forget cannot refill the cache with the old list', async () => {
  const { cache } = setup()
  const first = deferred<string[]>()
  let reads = 0
  const pending = cache.load('u1', () => { reads += 1; return first.promise })
  cache.forget() // the list changed while the old read was still running
  first.resolve(['old'])
  // The caller that asked still gets its answer...
  assert.deepEqual(await pending, ['old'])
  // ...but the next load does not get it from the cache.
  assert.deepEqual(await cache.load('u1', async () => { reads += 1; return ['new'] }), ['new'])
  assert.equal(reads, 2)
})

test('loads that overlap for the same account share one read', async () => {
  const { cache } = setup()
  const d = deferred<string[]>()
  let reads = 0
  const read = () => { reads += 1; return d.promise }
  const a = cache.load('u1', read)
  const b = cache.load('u1', read)
  d.resolve(['Plan'])
  assert.deepEqual(await a, ['Plan'])
  assert.deepEqual(await b, ['Plan'])
  assert.equal(reads, 1)
})

test("another account never gets the first account's list, cached or in flight", async () => {
  const { cache } = setup()
  await cache.load('u1', async () => ['secret of u1'])
  assert.deepEqual(await cache.load('u2', async () => ['u2 doc']), ['u2 doc'])

  const slow = deferred<string[]>()
  const p1 = cache.load('u3', () => slow.promise)
  const p2 = cache.load('u4', async () => ['u4 doc'])
  slow.resolve(['u3 doc'])
  assert.deepEqual(await p2, ['u4 doc'])
  assert.deepEqual(await p1, ['u3 doc'])
})

test('a failed read is not kept: the next load tries again', async () => {
  const { cache } = setup()
  let reads = 0
  await assert.rejects(cache.load('u1', async () => { reads += 1; throw new Error('locked') }), /locked/)
  assert.deepEqual(await cache.load('u1', async () => { reads += 1; return ['Plan'] }), ['Plan'])
  assert.equal(reads, 2)
})
