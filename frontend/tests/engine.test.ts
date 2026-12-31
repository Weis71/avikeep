import test from 'node:test'
import assert from 'node:assert/strict'
import { runImport, type ImportDeps } from '../src/services/import/engine'
import { buildPlan } from '../src/services/import/plan'
import type { ImportEvent, ImportSource, SourceEntry } from '../src/services/import/types'
import { localRefusal } from '../src/utils/refusal'

let n = 0
const file = (path: string[], name: string, size = 2500): SourceEntry => ({ id: `f${n++}`, path, name, kind: 'file', size })
const folder = (path: string[], name: string): SourceEntry => ({ id: `d${n++}`, path, name, kind: 'folder', size: 0 })
const many = (count: number) => Array.from({ length: count }, (_, i) => file([], `f${i}.bin`))

const source: ImportSource = { id: 'folder', open: async (entry) => new Blob([new Uint8Array(entry.size)]) }
const refused = (status: number, code = '') => Object.assign(new Error(code), { isAxiosError: true, response: { status, data: { code } } })
/** A request that got no answer. */
const noAnswer = () => Object.assign(new Error('Network Error'), { isAxiosError: true })
const soon = () => new Promise((r) => setTimeout(r, 1))

/** Folders and files as a server has them. `fail` says why something is refused. */
function world(fail: (what: string, name: string) => Error | undefined = () => undefined) {
  const folders: { id: string; parent: string | null; name: string }[] = []
  const files: { folder: string | null; name: string; size: number }[] = []
  const seen = { asked: [] as string[], listed: 0, atOnce: 0, most: 0 }
  const deps: ImportDeps = {
    async makeFolder(parent, name, how) {
      seen.asked.push(`folder ${name}`)
      await soon()
      const why = fail('folder', name)
      if (why) throw why
      const there = how === 'merge' && folders.find((f) => f.parent === parent && f.name.toLowerCase() === name.toLowerCase())
      if (there) return there
      const made = { id: `folder-${folders.length + 1}`, parent, name }
      folders.push(made)
      return made
    },
    async filesIn(id) {
      seen.listed++
      await soon()
      return files.filter((f) => f.folder === id)
    },
    async send({ folder: into, name, content, signal, onSent }) {
      seen.asked.push(name)
      seen.most = Math.max(seen.most, ++seen.atOnce)
      try {
        onSent(1000)
        await soon()
        signal.throwIfAborted()
        const why = fail('file', name)
        if (why) throw why
        files.push({ folder: into, name, size: content.size })
      } finally {
        seen.atOnce--
      }
    },
  }
  /** "Trip/sub/a.jpg" of everything there. */
  const tree = () => {
    const where = (id: string | null): string => { const f = folders.find((x) => x.id === id); return f ? `${where(f.parent)}${f.name}/` : '' }
    return [...folders.map((f) => where(f.id)), ...files.map((f) => where(f.folder) + f.name)].sort()
  }
  return { deps, folders, files, seen, tree }
}

async function run(w: ReturnType<typeof world>, entries: SourceEntry[], more: Partial<Parameters<typeof runImport>[0]> = {}) {
  const events: ImportEvent[] = []
  const summary = await runImport({
    plan: buildPlan(entries, 1e9), source, folder: null, rootName: 'New', deps: w.deps, signal: new AbortController().signal, onEvent: (e) => events.push(e), ...more,
  })
  return { summary, events }
}

test('everything arrives in its place, below a new folder', async () => {
  const w = world()
  const { summary, events } = await run(w, [file(['a', 'b'], 'deep.txt'), file(['a'], 'mid.txt'), file([], 'top.txt', 0), folder([], 'empty')])
  assert.deepEqual(w.tree(), ['New/', 'New/a/', 'New/a/b/', 'New/a/b/deep.txt', 'New/a/mid.txt', 'New/empty/', 'New/top.txt'])
  assert.deepEqual(summary, {
    stopped: 'done', why: null, imported: 3, importedBytes: 5000, failures: [], skipped: [], rest: [], restFolders: [], rootFolder: { id: 'folder-1', name: 'New' },
  })
  assert.equal(events[0].type, 'root')
  assert.equal(events.filter((e) => e.type === 'file-done').length, 3)
  assert.equal(w.seen.listed, 0, 'nothing can be in a new folder')
})

test('three files at once, and a folder is asked for once however many files need it', async () => {
  const w = world()
  await run(w, Array.from({ length: 10 }, (_, i) => file(['same'], `${i}`)))
  assert.equal(w.seen.most, 3)
  assert.equal(w.seen.asked.filter((a) => a === 'folder same').length, 1)
})

test('one file that fails is noted, and the others go on', async () => {
  const w = world((_, name) => (name === 'bad.txt' ? refused(500, 'SERVER_ERROR') : undefined))
  const { summary } = await run(w, [file([], 'a.txt'), file([], 'bad.txt'), file([], 'c.txt')])
  assert.equal(summary.stopped, 'done')
  assert.equal(summary.imported, 2)
  assert.deepEqual(summary.failures.map((f) => [f.file.name, f.why.code]), [['bad.txt', 'SERVER_ERROR']])
  assert.deepEqual(summary.rest.map((f) => f.name), ['bad.txt'])
})

for (const [name, why, stopped] of [
  ['a full space', refused(409, 'QUOTA_EXCEEDED'), 'quota'],
  ['a full disk', refused(507, 'DISK_FULL'), 'error'],
  ['the end of the session', refused(401, 'SIGNED_OUT'), 'error'],
  ['the loss of the right to write there', refused(403, 'READ_ONLY'), 'error'],
  ['a server under maintenance', refused(503, 'MAINTENANCE_MODE'), 'error'],
  ['too many requests, after all patience', refused(429, 'RATE_LIMITED'), 'error'],
] as const) {
  test(`${name} ends it, and what was not done can be done later`, async () => {
    let sent = 0
    const w = world((what) => (what === 'file' && ++sent > 2 ? why : undefined))
    const { summary } = await run(w, many(9))
    assert.equal(summary.stopped, stopped)
    assert.equal(summary.why?.code, why.message)
    assert.equal(summary.imported, 2)
    assert.deepEqual(summary.failures, [], 'it is not about single files')
    assert.equal(summary.rest.length, 7)
    assert.ok(w.seen.asked.length < 9, 'nothing new begins afterwards')
  })
}

test('five files in a row that fail for one reason end it; files that cannot be read here do not', async () => {
  const cut = world((what) => (what === 'file' ? noAnswer() : undefined))
  const { summary } = await run(cut, many(20))
  assert.equal(summary.stopped, 'error')
  assert.equal(summary.why?.status, 0)
  assert.ok(summary.failures.length >= 5 && summary.failures.length < 9, `${summary.failures.length}`)
  assert.equal(summary.rest.length, 20)

  const gone = world((what) => (what === 'file' ? localRefusal('SOURCE_GONE') : undefined))
  const all = await run(gone, many(20))
  assert.equal(all.summary.stopped, 'done')
  assert.equal(all.summary.failures.length, 20)

  let i = 0
  const mixed = world((what) => (what === 'file' ? refused(...(++i % 2 ? [500, 'SERVER_ERROR'] as const : [409, 'NAME_TAKEN'] as const)) : undefined))
  assert.equal((await run(mixed, many(20))).summary.stopped, 'done', 'different reasons are about the files')
})

test('stopping it leaves what is there and starts nothing new', async () => {
  const w = world()
  const stop = new AbortController()
  const { summary } = await run(w, many(9), { signal: stop.signal, onEvent: (e) => { if (e.type === 'file-done') stop.abort() } })
  assert.equal(summary.stopped, 'cancelled')
  assert.equal(summary.why, null)
  assert.deepEqual(summary.failures, [])
  assert.equal(summary.imported, w.files.length)
  assert.equal(summary.rest.length, 9 - w.files.length)
  assert.ok(w.files.length < 9)
})

test('no root folder, no import', async () => {
  const w = world((what) => (what === 'folder' ? refused(403, 'READ_ONLY') : undefined))
  const { summary } = await run(w, [file(['a'], 'x.txt'), folder([], 'empty')])
  assert.equal(summary.stopped, 'error')
  assert.equal(summary.why?.code, 'READ_ONLY')
  assert.deepEqual(w.seen.asked, ['folder New'])
  assert.equal(summary.rest.length, 1)
  assert.deepEqual(summary.restFolders, [['a'], ['empty']])
})

test('a folder that could not be made is tried again by the next file', async () => {
  let tries = 0
  const w = world((what, name) => (what === 'folder' && name === 'a' && ++tries === 1 ? refused(500, 'SERVER_ERROR') : undefined))
  const { summary } = await run(w, Array.from({ length: 6 }, (_, i) => file(['a'], `${i}`)))
  assert.ok(summary.failures.length >= 1 && summary.failures.length <= 3, 'those that waited for it')
  assert.equal(summary.imported, 6 - summary.failures.length)
  assert.deepEqual(summary.restFolders, [])
})

test('into a folder that is there: its folders are used, what is there stays out, the same again changes nothing', async () => {
  const w = world()
  w.folders.push({ id: 'here', parent: null, name: 'Here' }, { id: 'old', parent: 'here', name: 'A' })
  w.files.push({ folder: 'here', name: 'keep.txt', size: 2500 }, { folder: 'here', name: 'other.txt', size: 5 })
  const entries = [file(['a'], 'x.txt'), file([], 'KEEP.txt'), file([], 'other.txt'), folder([], 'empty')]
  const first = await run(w, entries, { folder: 'here', rootName: null })
  assert.deepEqual(w.tree(), ['Here/', 'Here/A/', 'Here/A/x.txt', 'Here/empty/', 'Here/keep.txt', 'Here/other.txt', 'Here/other.txt'])
  assert.deepEqual(first.summary.skipped.map((s) => [s.entry.name, s.reason]), [['KEEP.txt', 'exists']])
  assert.deepEqual(first.summary.rest, [])
  assert.equal(first.summary.rootFolder, null)
  assert.equal(w.seen.listed, 2, 'each folder is looked at once')

  const before = w.tree()
  const again = await run(w, [file(['a'], 'x.txt'), file([], 'keep.txt')], { folder: 'here', rootName: null })
  assert.equal(again.summary.imported, 0)
  assert.equal(again.summary.skipped.length, 2)
  assert.deepEqual(w.tree(), before)
})

test('nothing to do ends well', async () => {
  const { summary } = await run(world(), [])
  assert.equal(summary.stopped, 'done')
  assert.equal(summary.imported, 0)
})
