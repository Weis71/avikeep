import test from 'node:test'
import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { BlobWriter, Uint8ArrayReader, ZipWriter } from '@zip.js/zip.js'
import { folderFromFiles, isSystemPath } from '../src/services/import/sources/folder'
import { zipFromFile } from '../src/services/import/sources/zip'
import type { ImportSource, SourceEntry } from '../src/services/import/types'
import { refusalOf } from '../src/utils/refusal'

const MB = 1024 * 1024
const sha = (b: Uint8Array) => createHash('sha256').update(b).digest('hex')
const bytes = (n: number, seed = 1) => Uint8Array.from({ length: n }, (_, i) => (i * 7 + seed) & 0xff)
const picked = (relativePath: string, size = 10) => ({ file: new File([bytes(size)], relativePath.split('/').pop()!), relativePath })
const signal = new AbortController().signal

async function read(source: ImportSource, entry: SourceEntry, by = signal): Promise<Uint8Array> {
  const content = await source.open(entry, by)
  if (content instanceof Blob) return new Uint8Array(await content.arrayBuffer())
  assert.equal(content.size, entry.size)
  return new Uint8Array(await new Response(content.stream as ReadableStream).arrayBuffer())
}

// ── A folder ────────────────────────────────────────────────────────────────

test('the folder everything lies in gives the import its name and is not repeated inside', async () => {
  const { source, entries, label } = folderFromFiles([picked('Photos/2024/a.jpg', 10), picked('Photos/b.jpg', 20), picked('Photos/2024/trip/c.jpg', 30)])
  assert.equal(label, 'Photos')
  assert.deepEqual(entries.map((e) => [e.path, e.name, e.size]), [[['2024'], 'a.jpg', 10], [[], 'b.jpg', 20], [['2024', 'trip'], 'c.jpg', 30]])
  assert.deepEqual(await read(source, entries[1]), bytes(20))
})

test('several things dropped together keep their folders and have no name; one file has its own', () => {
  const several = folderFromFiles([picked('a/x.txt'), picked('b/y.txt'), picked('z.txt')])
  assert.equal(several.label, null)
  assert.deepEqual(several.entries.map((e) => e.path), [['a'], ['b'], []])
  assert.equal(folderFromFiles([picked('report.pdf')]).label, 'report.pdf')
})

test('what operating systems leave behind stays out', () => {
  assert.ok(isSystemPath(['x', '.DS_Store']) && isSystemPath(['__MACOSX', 'a', '._b']) && isSystemPath(['docs', 'Thumbs.db']))
  assert.ok(!isSystemPath(['docs', 'notes.txt']) && !isSystemPath([]))
  const { entries } = folderFromFiles([picked('R/.DS_Store'), picked('R/keep.txt'), picked('R/__MACOSX/._keep.txt')])
  assert.deepEqual(entries.map((e) => [e.name, e.skip]), [['.DS_Store', 'system'], ['keep.txt', undefined], ['._keep.txt', 'system']])
})

test('empty folders of a drop come along', () => {
  const { entries, label } = folderFromFiles([picked('Top/a.txt')], [['Top', 'empty', 'deeper']])
  assert.equal(label, 'Top')
  assert.deepEqual(entries.filter((e) => e.kind === 'folder').map((f) => [f.path, f.name]), [[['empty'], 'deeper']])
  assert.equal(folderFromFiles([], [['Nothing', 'in it']]).label, 'Nothing')
  assert.deepEqual(folderFromFiles([], [['Alone']]).entries.map((e) => e.name), ['Alone'], 'a single empty folder is still a folder')
})

// ── A ZIP file ──────────────────────────────────────────────────────────────

async function zip(add: Record<string, Uint8Array | null | [Uint8Array, Record<string, unknown>]>, name = 'Takeout 2026.zip'): Promise<File> {
  const writer = new ZipWriter(new BlobWriter('application/zip'))
  for (const [path, what] of Object.entries(add)) {
    const [data, options] = Array.isArray(what) ? what : [what, {}]
    await writer.add(path, data ? new Uint8ArrayReader(data) : undefined, { directory: !data, ...options })
  }
  return new File([await writer.close()], name)
}
const changed = async (file: File, change: (raw: Uint8Array) => void) => {
  const raw = new Uint8Array(await file.arrayBuffer())
  change(raw)
  return new File([raw], file.name)
}

test('a ZIP file is listed with its folders, names of any alphabet and sizes', async () => {
  const { entries, label } = await zipFromFile(await zip({ 'Docs/': null, 'Docs/report.pdf': bytes(1000), 'Docs/Отчёт 会议.txt': bytes(40), 'Empty folder/': null, 'top.txt': bytes(5) }))
  assert.equal(label, 'Takeout 2026')
  assert.deepEqual(entries.filter((e) => e.kind === 'file').map((e) => [e.path, e.name, e.size]), [
    [['Docs'], 'report.pdf', 1000], [['Docs'], 'Отчёт 会议.txt', 40], [[], 'top.txt', 5],
  ])
  assert.deepEqual(entries.filter((e) => e.kind === 'folder').map((e) => e.name), ['Docs', 'Empty folder'])
})

test('an entry comes out exactly as it went in: stored, packed, small, large, empty', async () => {
  const large = new Uint8Array(12 * MB + 77).map((_, i) => ((i * 2654435761) >>> 13) & 0xff) // packs badly
  const what = { 'stored.bin': bytes(3000, 3), 'large.bin': large, 'text.txt': new TextEncoder().encode('pack me '.repeat(50_000)), 'empty.txt': new Uint8Array(0) }
  const { source, entries } = await zipFromFile(await zip({ 'stored.bin': [what['stored.bin'], { level: 0 }], 'large.bin': [large, { level: 1 }], 'text.txt': [what['text.txt'], { level: 6 }], 'empty.txt': [what['empty.txt'], { directory: false }] }))
  assert.equal(entries.length, 4)
  for (const entry of entries) assert.equal(sha(await read(source, entry)), sha(what[entry.name as keyof typeof what]), entry.name)
})

test('entries with a password, paths that climb out and leftovers are named, not imported', async () => {
  // The library does not write "../": the names are changed afterwards, as somebody
  // with bad intentions would do it.
  const hostile = await changed(await zip({
    'ok.txt': bytes(10), 'secret.txt': [bytes(10), { password: 'hunter2' }], 'QQ/escape.txt': bytes(10), 'a/QQ/QQ/escape2.txt': bytes(10),
    '__MACOSX/._ok.txt': bytes(10), 'folder/.DS_Store': bytes(10),
  }), (raw) => { for (let i = 0; i < raw.length - 1; i++) if (raw[i] === 0x51 && raw[i + 1] === 0x51) raw[i] = raw[i + 1] = 0x2e })
  const { entries } = await zipFromFile(hostile)
  assert.deepEqual(Object.fromEntries(entries.map((e) => [e.name, e.skip])), {
    'ok.txt': undefined, 'secret.txt': 'encrypted', '../escape.txt': 'unsafe-path', 'a/../../escape2.txt': 'unsafe-path', '._ok.txt': 'system', '.DS_Store': 'system',
  })
})

const damaged = (err: unknown) => refusalOf(err).code === 'SOURCE_DAMAGED'
/** Where the content of the first entry begins. */
const contentAt = (name: string) => 30 + name.length

test('one wrong byte in an entry is noticed', async () => {
  const file = await changed(await zip({ 'victim.bin': [bytes(4000, 5), { level: 0, extendedTimestamp: false }] }), (raw) => { raw[contentAt('victim.bin') + 100] ^= 0xff })
  const { source, entries } = await zipFromFile(file)
  await assert.rejects(read(source, entries[0]), damaged)
})

test('a way of packing that this browser does not know is named', async () => {
  const file = await changed(await zip({ 'odd.bin': bytes(100) }), (raw) => {
    const view = new DataView(raw.buffer)
    for (let i = 0; i < raw.length - 4; i++) if (view.getUint32(i, true) === 0x02014b50) view.setUint16(i + 10, 14, true) // LZMA
  })
  assert.equal((await zipFromFile(file)).entries[0].skip, 'unsupported')
})

test('stopping it stops the unpacking', async () => {
  const { source, entries } = await zipFromFile(await zip({ 'large.bin': [bytes(8 * MB), { level: 0 }] }))
  const stop = new AbortController()
  const content = await source.open(entries[0], stop.signal)
  assert.ok(!(content instanceof Blob))
  const from = content.stream.getReader()
  await from.read()
  stop.abort()
  await assert.rejects(async () => { while (!(await from.read()).done); })
})

test('what is no ZIP file is refused, and so is a file that is not there any more', async () => {
  await assert.rejects(zipFromFile(new File([bytes(500)], 'notes.zip')), (err) => refusalOf(err).code === 'ZIP_UNREADABLE')
  const gone = new File([bytes(500)], 'gone.zip')
  gone.slice = () => ({ arrayBuffer: () => Promise.reject(new DOMException('gone', 'NotFoundError')) }) as unknown as Blob
  await assert.rejects(zipFromFile(gone), (err) => refusalOf(err).code === 'SOURCE_GONE')
})
