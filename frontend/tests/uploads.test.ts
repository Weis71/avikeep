import test from 'node:test'
import assert from 'node:assert/strict'
import { sent, server, type Answer, type Sent } from './lib/server'

const { makeFolder, sendFile } = await import('../src/services/uploads')
const { refusalOf } = await import('../src/utils/refusal')

const MB = 1024 * 1024
const CHUNK = 8 * MB
const bytes = (n: number, seed = 1) => new Uint8Array(n).map((_, i) => ((i + seed) * 2654435761) >>> 24)
const to = { space: 'S', folder: null, name: 'film.mp4', conflict: 'rename' as const }

/** A server that puts the pieces together. */
function store(more: (r: Sent) => Answer | undefined = () => undefined) {
  const pieces = new Map<number, Blob>()
  let size = 0
  const names: string[] = []
  server((r) => {
    names.push(`${r.method} ${r.url}`)
    const own = more(r)
    if (own !== undefined) return own
    if (r.url === '/uploads/whole') { pieces.set(0, r.body); return [200, { id: 'item' }] }
    if (r.url === '/uploads') { size = r.body.size; return [200, { id: 'u1', chunk_size: CHUNK, chunks: Math.ceil(size / CHUNK) }] }
    const piece = r.url.match(/^\/uploads\/u1\/chunks\/(\d+)$/)
    if (piece) { pieces.set(Number(piece[1]), r.body); return [204] }
    if (r.url === '/uploads/u1/finish') return [200, { id: 'item' }]
    return [404, { code: 'NOT_FOUND' }]
  })
  const whole = async () => new Uint8Array(await new Blob([...pieces.keys()].sort((a, b) => a - b).map((n) => pieces.get(n)!)).arrayBuffer())
  return { pieces, whole, names }
}
const same = (a: Uint8Array, b: Uint8Array) => Buffer.compare(a, b) === 0
const info = (r: Sent) => JSON.parse(Buffer.from(r.headers['X-Upload'], 'base64').toString('utf8'))
/** A stream that hands out parts of odd sizes, and what it does at the end. */
const flowing = (data: Uint8Array, end: (c: ReadableStreamDefaultController<Uint8Array>) => void = (c) => c.close(), step = 3 * MB + 17) => {
  let at = 0
  return new ReadableStream<Uint8Array>({ pull(c) { if (at >= data.length) return end(c); c.enqueue(data.slice(at, at += step)) } })
}

test('a small file goes in one request, with its details in a header', async () => {
  const s = store()
  const item = await sendFile({ ...to, name: 'Отчёт 会议.txt', content: new Blob([bytes(1000)]) })
  assert.equal(item?.id, 'item')
  assert.deepEqual(s.names, ['post /uploads/whole'])
  assert.deepEqual(info(sent[0]), { space_id: 'S', parent_id: null, name: 'Отчёт 会议.txt', mime: 'text/plain', size: 1000, conflict: 'rename' })
  assert.ok(same(await s.whole(), bytes(1000)))
})

test('a large one goes in pieces that make the same file again', async () => {
  const data = bytes(3 * CHUNK + 5)
  const s = store()
  let most = 0
  await sendFile({ ...to, content: new File([data], 'film.mp4', { type: 'video/mp4' }), onSent: (n) => { most = Math.max(most, n) } })
  assert.equal(s.pieces.size, 4)
  assert.ok(same(await s.whole(), data))
  assert.equal(most, data.length)
  assert.equal(s.names.at(-1), 'post /uploads/u1/finish')
})

test('content that is made on the way arrives whole, small and large', async () => {
  for (const size of [0, 1, 1000, CHUNK, CHUNK + 1, 5 * CHUNK + 123]) {
    const data = bytes(size, size)
    const s = store()
    await sendFile({ ...to, content: { size, stream: flowing(data) } })
    assert.ok(same(await s.whole(), data), `${size}`)
  }
})

test('content that is not what it said, or fails at the end, is never finished', async () => {
  for (const size of [1000, 2 * CHUNK]) {
    const wrongEnds: [string, number, (c: ReadableStreamDefaultController<Uint8Array>) => void][] = [
      ['shorter', size + 1, (c) => c.close()],
      ['longer', size - 1, (c) => c.close()],
      ['a wrong check sum', size, (c) => c.error(new Error('check sum'))],
    ]
    for (const [what, said, end] of wrongEnds) {
      const s = store()
      await assert.rejects(sendFile({ ...to, content: { size: said, stream: flowing(bytes(size), end) } }), undefined, what)
      assert.ok(!s.names.includes('post /uploads/u1/finish') && !s.names.includes('post /uploads/whole'), `${what}: ${s.names}`)
    }
  }
})

test('only what is missing is sent again', async () => {
  const data = bytes(4 * CHUNK)
  const s = store((r) => (r.method === 'get' && r.url === '/uploads/u1' ? [200, { id: 'u1', chunk_size: CHUNK, chunks: 4, have: [0, 2] }] : undefined))
  await sendFile({ ...to, content: new Blob([data]), began: 'u1' })
  assert.deepEqual([...s.pieces.keys()].sort(), [1, 3])
  assert.ok(!s.names.includes('post /uploads'), 'no second upload begins')
})

test('a file that is gone from the disk is not mistaken for a broken connection', async () => {
  store(() => null)
  const gone = new File([bytes(10)], 'gone.txt')
  const slice = gone.slice.bind(gone)
  gone.slice = (...where) => Object.assign(slice(...where), { slice: () => ({ arrayBuffer: () => Promise.reject(new DOMException('gone', 'NotFoundError')) }) }) as Blob
  await assert.rejects(sendFile({ ...to, content: gone }), (err) => refusalOf(err).code === 'SOURCE_GONE')
  assert.equal(sent.length, 1)
})

test('stopping it sends nothing more', async () => {
  const stop = new AbortController()
  const s = store((r) => { if (r.url.endsWith('/chunks/0')) stop.abort(); return undefined })
  await assert.rejects(sendFile({ ...to, content: new Blob([bytes(12 * CHUNK)]), signal: stop.signal }))
  assert.ok(s.names.length < 8, `${s.names.length}`)
  assert.ok(!s.names.includes('post /uploads/u1/finish'))
})

test('a folder is used when it is there, and numbered when a file has the name', async () => {
  server((r) => (r.body.conflict === 'merge' ? [200, { id: 'there' }] : [500]))
  assert.equal((await makeFolder('S', null, 'Plans')).id, 'there')
  server((r) => (r.body.conflict === 'merge' ? [409, { code: 'NAME_TAKEN' }] : [200, { id: 'new', name: 'Plans (2)' }]))
  assert.equal((await makeFolder('S', null, 'Plans')).name, 'Plans (2)')
  assert.deepEqual(sent.map((r) => r.body.conflict), ['merge', 'rename'])
  server((r) => [200, { id: r.body.conflict }])
  assert.equal((await makeFolder('S', 'P', 'Plans', 'rename')).id, 'rename')
})
