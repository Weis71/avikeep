import test from 'node:test'
import assert from 'node:assert/strict'
import type { ImportDeps } from '../src/services/import/engine'
import { buildReport, countByReason } from '../src/services/import/report'
import { ImportStore } from '../src/services/import/store'
import type { ImportSummary, SkipReason } from '../src/services/import/types'
import { refusalOf } from '../src/utils/refusal'

const into = { target: { space: 'space', folder: 'P', name: 'Plans' }, largest: 1e9, unnamed: 'Dropped files' }
const pick = (path: string, size: number) => ({ file: new File([new Uint8Array(size)], path.split('/').pop()!), relativePath: path })
const trip = [pick('Trip/a.jpg', 3000), pick('Trip/sub/b.jpg', 2000), pick('Trip/sub/c.jpg', 1000)]
const refused = (status: number, code: string) => Object.assign(new Error(code), { response: { status, data: { code } } })

/** A server that remembers. */
function fakeServer() {
  const folders: { id: string; parent: string | null; name: string }[] = []
  const files: { folder: string | null; name: string; size: number }[] = []
  const state = { bad: new Map<string, Error>(), forgotten: 0 }
  const deps: ImportDeps & { forget(): void } = {
    async makeFolder(parent, name, how) {
      const there = how === 'merge' && folders.find((f) => f.parent === parent && f.name === name)
      if (there) return there
      const made = { id: `f${folders.length + 1}`, parent, name }
      folders.push(made)
      return made
    },
    filesIn: async (id) => files.filter((f) => f.folder === id),
    async send({ folder, name, content, signal, onSent }) {
      onSent(500)
      await new Promise((r) => setTimeout(r, 1))
      signal.throwIfAborted()
      const why = state.bad.get(name)
      if (why) throw why
      files.push({ folder, name, size: content.size })
    },
    forget() { state.forgotten++ },
  }
  return { deps, folders, files, state }
}

async function reviewed(picked = trip) {
  const store = new ImportStore()
  await store.scanFolder('Trip', async () => ({ picked, emptyFolders: [] }), into)
  return store
}

test('reading a folder leads to the plan, with a name for the new folder', async () => {
  const store = new ImportStore()
  assert.equal(store.getState().phase, 'idle')
  const reading = store.scanFolder('Trip', async () => ({ picked: trip, emptyFolders: [] }), into)
  assert.equal(store.getState().phase, 'scanning')
  assert.equal(store.getState().label, 'Trip')
  await reading
  const s = store.getState()
  assert.equal(s.phase, 'review')
  assert.deepEqual(s.target, into.target)
  assert.equal(s.plan?.files.length, 3)
  assert.equal(s.plan?.totalBytes, 6000)
  assert.equal(s.intoNewFolder, true)
  const now = new Date()
  assert.equal(s.rootName, `Trip · ${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`, 'the day here, not in Greenwich')
})

test('several things dropped together are called what the page says', async () => {
  const store = await reviewed([pick('a.txt', 1), pick('b.txt', 1)])
  assert.equal(store.getState().label, 'Dropped files')
})

test('a whole run, and progress that adds up', async () => {
  const store = await reviewed()
  store.setRootName('  My trip ')
  const phases: string[] = []
  let highest = 0
  store.subscribe(() => {
    const s = store.getState()
    if (phases[phases.length - 1] !== s.phase) phases.push(s.phase)
    highest = Math.max(highest, s.settledBytes)
  })
  const server = fakeServer()
  const ends: ImportSummary[] = []
  await store.start({ deps: server.deps, onFinished: (s) => ends.push(s) })
  const s = store.getState()
  assert.deepEqual(phases, ['running', 'done'])
  assert.equal(s.summary?.stopped, 'done')
  assert.equal(s.summary?.imported, 3)
  assert.deepEqual([s.doneFiles, s.doneBytes, s.settledBytes, highest], [3, 6000, 6000, 6000])
  assert.deepEqual(s.active, [])
  assert.deepEqual(server.folders.map((f) => [f.name, f.parent]), [['My trip', 'P'], ['sub', 'f1']])
  assert.deepEqual(ends, [s.summary])
})

test('starting twice imports once', async () => {
  const store = await reviewed()
  const server = fakeServer()
  await Promise.all([store.start({ deps: server.deps }), store.start({ deps: server.deps })])
  assert.equal(server.files.length, 3)
})

test('stopping it, and importing the rest into the same folder', async () => {
  const store = await reviewed(Array.from({ length: 8 }, (_, i) => pick(`Big/f${i}.bin`, 2000)))
  const server = fakeServer()
  const off = store.subscribe(() => { if (store.getState().doneFiles > 0) store.cancel() })
  await store.start({ deps: server.deps })
  off()
  const stopped = store.getState().summary!
  assert.equal(stopped.stopped, 'cancelled')
  assert.equal(stopped.imported + stopped.rest.length, 8)
  assert.ok(stopped.rest.length > 0)

  await store.importRest()
  const s = store.getState()
  assert.equal(s.summary?.stopped, 'done')
  assert.equal(s.summary?.imported, 8, 'both runs together')
  assert.equal(s.summary?.importedBytes, 16_000)
  assert.deepEqual(s.summary?.rest, [])
  assert.equal(s.summary?.rootFolder?.id, 'f1', 'it is still known which folder it is')
  assert.equal(server.folders.length, 1)
  assert.deepEqual(new Set(server.files.map((f) => f.name)).size, 8)
  assert.equal(server.files.length, 8, 'none twice')
})

test('a file that failed comes with the rest, in its folder, under its name', async () => {
  const store = await reviewed()
  const server = fakeServer()
  server.state.bad.set('b.jpg', refused(500, 'SERVER_ERROR'))
  await store.start({ deps: server.deps })
  const s = store.getState()
  assert.equal(s.failedFiles, 1)
  assert.equal(s.doneBytes, 4000, 'what was sent of it does not count')
  assert.equal(s.settledBytes, 6000, 'but the bar is full')

  server.state.bad.clear()
  await store.importRest()
  assert.equal(store.getState().plan?.files.length, 1, 'only that one')
  assert.equal(store.getState().summary?.imported, 3)
  const b = server.files.filter((f) => f.name === 'b.jpg')
  assert.equal(b.length, 1)
  assert.equal(server.folders.find((f) => f.id === b[0].folder)?.name, 'sub')
  assert.equal(server.folders.length, 2)
})

test('when not even the new folder could be made, the rest is everything', async () => {
  const store = await reviewed()
  const server = fakeServer()
  const { makeFolder } = server.deps
  server.deps.makeFolder = async () => { throw refused(403, 'READ_ONLY') }
  await store.start({ deps: server.deps })
  assert.equal(store.getState().summary?.stopped, 'error')
  assert.equal(store.getState().summary?.rest.length, 3)
  server.deps.makeFolder = makeFolder
  await store.importRest()
  assert.equal(server.files.length, 3)
  assert.equal(server.folders[0].parent, 'P')
  assert.match(server.folders[0].name, /^Trip · /)
})

test('straight into the folder: the same import again brings nothing twice', async () => {
  const server = fakeServer()
  for (const [imported, there] of [[3, 0], [0, 3]]) {
    const store = await reviewed()
    store.setIntoNewFolder(false)
    await store.start({ deps: server.deps })
    const s = store.getState()
    assert.equal(s.summary?.imported, imported)
    assert.equal(s.alreadyThere, there)
    assert.equal(s.settledBytes, 6000)
    assert.equal(s.doneBytes, imported * 2000, 'the speed counts what was sent')
    assert.equal(server.files.length, 3)
  }
})

test('beginning again waits for the end, and gives up what was begun at the server', async () => {
  const store = await reviewed()
  const server = fakeServer()
  const running = store.start({ deps: server.deps })
  store.reset()
  assert.equal(store.getState().phase, 'running')
  await running
  assert.equal(server.state.forgotten, 0)
  store.reset()
  assert.equal(store.getState().phase, 'idle')
  assert.equal(server.state.forgotten, 1)
})

test('leaving stops it at once and forgets everything', async () => {
  const store = await reviewed()
  const server = fakeServer()
  let finished = 0
  const running = store.start({ deps: server.deps, onFinished: () => finished++ })
  await new Promise((r) => setTimeout(r, 0))
  store.leave()
  assert.equal(store.getState().phase, 'idle')
  await running
  assert.equal(store.getState().phase, 'idle', 'its end brings nothing back')
  assert.equal(store.getState().summary, null)
  assert.equal(finished, 0)
  assert.equal(server.files.length, 0)
})

test('what was read after the window was closed, or something else was chosen, counts for nothing', async () => {
  const store = new ImportStore()
  const load = (name: string) => async () => ({ picked: [pick(`${name}/a.jpg`, 10)], emptyFolders: [] })
  const reading = store.scanFolder('Trip', load('Trip'), into)
  store.reset()
  await reading
  assert.equal(store.getState().phase, 'idle')
  assert.equal(store.getState().plan, null)
  await Promise.all([store.scanFolder('Old', load('Old'), into), store.scanFolder('New', load('New'), into)])
  assert.equal(store.getState().label, 'New')
})

test('what cannot be read says why', async () => {
  const store = new ImportStore()
  await store.scanZip(new File([new Uint8Array(300)], 'nope.zip'), into)
  assert.equal(store.getState().phase, 'idle')
  assert.equal(store.getState().scanError?.code, 'ZIP_UNREADABLE')
  await store.scanFolder('x', async () => { throw new DOMException('gone', 'NotFoundError') }, into)
  assert.equal(store.getState().scanError?.status, -1)
  store.reset()
  assert.equal(store.getState().scanError, null)
})

test('the report names what did not come across, and why', () => {
  const entry = (name: string) => ({ id: name, path: ['sub'], name, kind: 'file' as const, size: 9 })
  const file = (name: string) => ({ entry: entry(name), path: ['sub'], name })
  const failed = file('b.jpg')
  const text = buildReport({
    source: 'Trip', when: 'today', result: 'Stopped', bytes: (n) => `${n} B`, why: (r) => `because ${r.code}`,
    summary: {
      stopped: 'quota', why: refusalOf(refused(409, 'QUOTA_EXCEEDED')), imported: 2, importedBytes: 5000, rootFolder: null, restFolders: [],
      failures: [{ file: failed, why: refusalOf(refused(500, 'SERVER_ERROR')) }], rest: [failed, file('later.jpg')],
      skipped: [{ entry: entry('huge.iso'), reason: 'too-large' }],
    },
  }, {
    title: 'Import report', source: 'Source', date: 'Date', result: 'Result', imported: 'Imported', skipped: 'Left out', failed: 'Failed', notStarted: 'Not started',
    reasons: new Proxy({} as Record<SkipReason, string>, { get: (_, reason) => `reason ${String(reason)}` }),
  })
  assert.equal(text, [
    'Import report', '', 'Source: Trip', 'Date: today', 'Result: Stopped (because QUOTA_EXCEEDED)', 'Imported: 2 (5000 B)',
    '', 'Failed: 1', '  sub/b.jpg: because SERVER_ERROR',
    '', 'Not started: 1', '  sub/later.jpg',
    '', 'Left out: 1', '  sub/huge.iso: reason too-large', '',
  ].join('\n'))
  assert.deepEqual(countByReason([{ entry: entry('a'), reason: 'system' }, { entry: entry('b'), reason: 'system' }]), { system: 2 })
})
