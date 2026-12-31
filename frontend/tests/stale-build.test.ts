import test from 'node:test'
import assert from 'node:assert/strict'
import {
  RELOAD_LOOP_WINDOW_MS, buildId, canReloadForUpdate, isChunkLoadError, reloadForUpdate,
} from '../src/utils/staleBuild'

// ── A browser, as much of one as utils/staleBuild.ts touches ──────────────────
const KEY = 'avikeep-reloaded-for-update'
const store = new Map<string, string>()
let storageWorks = true
const reloads: number[] = []

Object.defineProperty(globalThis, 'sessionStorage', {
  configurable: true,
  get() {
    if (!storageWorks) throw new DOMException('The operation is insecure.', 'SecurityError')
    return {
      getItem: (k: string) => store.get(k) ?? null,
      setItem: (k: string, v: string) => { store.set(k, String(v)) },
      removeItem: (k: string) => { store.delete(k) },
    }
  },
})
let online = true
Object.defineProperty(globalThis, 'navigator', { configurable: true, get: () => ({ onLine: online }) })
Object.defineProperty(globalThis, 'window', {
  configurable: true,
  value: { location: { reload: () => { reloads.push(Date.now()) } } },
})

function reset() {
  store.clear()
  storageWorks = true
  online = true
}

test('the errors browsers raise for a part of the app that could not be loaded are recognised', () => {
  const chunk = [
    new TypeError('Failed to fetch dynamically imported module: http://localhost/assets/Dashboard-B9vnx_vm.js'),
    new TypeError('error loading dynamically imported module: https://cloud.example.com/assets/Settings-x1.js'),
    new TypeError('Importing a module script failed.'),
    new Error('Unable to preload CSS for /assets/index-a1.css'),
    new TypeError("'text/html' is not a valid JavaScript MIME type."),
    new TypeError('Failed to load module script: Expected a JavaScript-or-Wasm module script but the server responded with a MIME type of "text/html".'),
    Object.assign(new Error('Loading chunk 7 failed.'), { name: 'ChunkLoadError' }),
  ]
  for (const e of chunk) assert.ok(isChunkLoadError(e), e.message)
})

test('ordinary render errors and non-errors are not taken for a failed load', () => {
  const other = [
    new TypeError("Cannot read properties of undefined (reading 'map')"),
    new RangeError('Invalid time value'),
    new Error('Failed to fetch'), // a failed API call, not a module
    new Error('Network Error'),
  ]
  for (const e of other) assert.ok(!isChunkLoadError(e), e.message)
  for (const v of [null, undefined, 'Failed to fetch dynamically imported module', 42, {}]) assert.ok(!isChunkLoadError(v), String(v))
})

test('a reload is possible online, with storage, and when this tab has not just reloaded', () => {
  reset()
  const now = 1_800_000_000_000
  assert.ok(canReloadForUpdate(now), 'never reloaded')
  store.set(KEY, String(now - RELOAD_LOOP_WINDOW_MS - 1))
  assert.ok(canReloadForUpdate(now), 'reloaded over a minute ago')
  store.set(KEY, String(now - 5_000))
  assert.ok(!canReloadForUpdate(now), 'reloaded 5 s ago: reloading again would loop')
  store.set(KEY, String(now + 60_000))
  assert.ok(canReloadForUpdate(now), 'a timestamp in the future (the clock moved back) does not block for good')
  store.set(KEY, 'garbage')
  assert.ok(canReloadForUpdate(now), 'an unreadable timestamp counts as never')
})

test('never while offline, and never without sessionStorage (nothing would stop a loop)', () => {
  reset()
  online = false
  assert.ok(!canReloadForUpdate())
  online = true
  storageWorks = false
  assert.ok(!canReloadForUpdate())
})

// The module keeps "a reload is under way" for the rest of the page's life, so
// these steps run in order in one test.
test('reloadForUpdate reloads once, records it, and is refused inside the loop window', () => {
  reset()
  store.set(KEY, String(Date.now() - 1_000))
  assert.equal(reloadForUpdate(), false, 'refused: this tab reloaded a second ago')
  assert.equal(reloads.length, 0)

  online = false
  store.clear()
  assert.equal(reloadForUpdate(), false, 'refused: offline')
  assert.equal(reloads.length, 0)
  assert.equal(store.has(KEY), false, 'a refused reload records nothing')

  online = true
  const before = Date.now()
  assert.equal(reloadForUpdate(), true)
  assert.equal(reloads.length, 1, 'exactly one reload')
  const at = Number(store.get(KEY))
  assert.ok(at >= before && at <= Date.now(), 'the time of the reload is recorded for the loop guard')

  assert.equal(reloadForUpdate(), true, 'a second failure while the reload is under way says so')
  assert.equal(reloads.length, 1, 'and does not reload twice')
})

test('the build id comes from the entry file name, and is empty in development', () => {
  const doc = (srcs: string[]) => ({ querySelectorAll: () => srcs.map((src) => ({ src })) })
  Object.defineProperty(globalThis, 'document', { configurable: true, value: doc(['http://localhost/assets/index-B1F7C6ry.js']) })
  assert.equal(buildId(), 'B1F7C6ry')
  Object.defineProperty(globalThis, 'document', { configurable: true, value: doc(['https://x/assets/vendor-1.js', 'https://x/assets/index-Ab_9-z.js?v=2']) })
  assert.equal(buildId(), 'Ab_9-z')
  Object.defineProperty(globalThis, 'document', { configurable: true, value: doc(['http://localhost:5173/src/main.tsx']) })
  assert.equal(buildId(), '')
})
