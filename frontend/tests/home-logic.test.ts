import test from 'node:test'
import assert from 'node:assert/strict'
import {
  checklistHiddenKey, checklistItems, firstName, greetingKey, protectionLevel,
  relativeParts, relativeTime, ringArcs, summarizeChecklist,
} from '../src/components/home/homeLogic'

// ── Greeting ──────────────────────────────────────────────────────────────────

test('the greeting follows the local hour: morning 5-11, afternoon 12-17, evening otherwise', () => {
  const at = (h: number) => greetingKey(h, true)
  assert.equal(at(5), 'home.greeting.morning')
  assert.equal(at(11), 'home.greeting.morning')
  assert.equal(at(12), 'home.greeting.afternoon')
  assert.equal(at(17), 'home.greeting.afternoon')
  assert.equal(at(18), 'home.greeting.evening')
  assert.equal(at(23), 'home.greeting.evening')
  // The small hours are still "evening": "Good night" is a goodbye.
  assert.equal(at(0), 'home.greeting.evening')
  assert.equal(at(4), 'home.greeting.evening')
  assert.equal(greetingKey(9, false), 'home.greeting.morningNoName')
})

test('the greeting uses the first word of the name, and nothing when there is none', () => {
  assert.equal(firstName('Alex Morgan'), 'Alex')
  assert.equal(firstName('  Alex   Morgan '), 'Alex')
  assert.equal(firstName(''), '')
  assert.equal(firstName('   '), '')
  assert.equal(firstName(undefined), '')
  assert.equal(firstName(null), '')
})

// ── Checklist ─────────────────────────────────────────────────────────────────

test('checklist states come from the facts; unknown facts are left out, never guessed', () => {
  const items = checklistItems({ totpEnabled: true, passkeyCount: 0, hasFiles: null, hasDocuments: false })
  assert.deepEqual(items, [
    { id: 'twoStep', state: 'done' },
    { id: 'passkey', state: 'todo' },
    { id: 'upload', state: 'unknown' },
    { id: 'document', state: 'todo' },
  ])
  const s = summarizeChecklist(items)
  assert.deepEqual(s.visible.map((i) => i.id), ['twoStep', 'passkey', 'document'])
  assert.equal(s.done, 1)
  assert.equal(s.total, 3)
  assert.equal(s.partial, true)
  assert.equal(s.complete, false)
})

test('the checklist is complete only when all four steps are known and done', () => {
  const all = summarizeChecklist(checklistItems({ totpEnabled: true, passkeyCount: 2, hasFiles: true, hasDocuments: true }))
  assert.equal(all.complete, true)
  assert.equal(all.done, 4)
  // Everything that loaded is done, but one fact is missing: not complete.
  const partial = summarizeChecklist(checklistItems({ totpEnabled: true, passkeyCount: null, hasFiles: true, hasDocuments: true }))
  assert.equal(partial.complete, false)
  assert.equal(partial.done, 3)
  assert.equal(partial.total, 3)
  // Nothing loaded: nothing to show, and certainly not "complete".
  const none = summarizeChecklist(checklistItems({ totpEnabled: undefined, passkeyCount: null, hasFiles: null, hasDocuments: null }))
  assert.equal(none.visible.length, 0)
  assert.equal(none.complete, false)
})

test('"Hide" is remembered per user', () => {
  assert.equal(checklistHiddenKey('u-1'), 'avikeep-home-checklist-hidden:u-1')
  assert.notEqual(checklistHiddenKey('u-1'), checklistHiddenKey('u-2'))
})

// ── Protection ────────────────────────────────────────────────────────────────

test('protection: a passkey counts as a second factor like an authenticator app', () => {
  assert.equal(protectionLevel(true, 1), 'strong')
  assert.equal(protectionLevel(true, 0), 'good')
  assert.equal(protectionLevel(false, 3), 'good')
  assert.equal(protectionLevel(false, 0), 'basic')
})

test('protection says nothing until both of its facts are known', () => {
  assert.equal(protectionLevel(undefined, 1), null)
  assert.equal(protectionLevel(true, null), null)
  assert.equal(protectionLevel(false, null), null)
})

// ── Storage ring ──────────────────────────────────────────────────────────────

const near = (a: number, b: number, eps = 1e-9) => Math.abs(a - b) < eps

test('ring arcs run clockwise from 0 and end exactly at used / quota', () => {
  const arcs = ringArcs([{ key: 'images', value: 300 }, { key: 'videos', value: 100 }, { key: 'other', value: 0 }], 400, 1000)
  assert.deepEqual(arcs.map((a) => a.key), ['images', 'videos'], 'empty parts are not drawn')
  assert.equal(arcs[0].start, 0)
  assert.ok(near(arcs[0].share, 0.3))
  assert.ok(near(arcs[1].start, 0.3))
  const last = arcs[arcs.length - 1]
  assert.ok(near(last.start + last.share, 0.4))
  // Each arc gives up the gap at its end.
  assert.ok(near(arcs[0].length, 0.3 - 0.006))
})

test('ring parts are scaled to "used" when the server counts bytes they do not cover', () => {
  // Parts sum to 50, but the account uses 100 of 200: together they fill half the ring.
  const arcs = ringArcs([{ key: 'images', value: 25 }, { key: 'documents', value: 25 }], 100, 200)
  const end = arcs[arcs.length - 1].start + arcs[arcs.length - 1].share
  assert.ok(near(end, 0.5))
  assert.ok(near(arcs[0].share, 0.25))
})

test('a tiny but real part stays visible; nothing is drawn for an empty account', () => {
  const arcs = ringArcs([{ key: 'images', value: 1 }, { key: 'videos', value: 999_999 }], 1_000_000, 10_000_000_000)
  assert.ok(arcs[0].length >= 0.004)
  assert.deepEqual(ringArcs([{ key: 'images', value: 0 }], 0, 1000), [])
  assert.deepEqual(ringArcs([], 500, 1000), [])
})

test('over quota, the ring is full and no further', () => {
  const arcs = ringArcs([{ key: 'images', value: 1500 }], 1500, 1000)
  assert.ok(near(arcs[0].start + arcs[0].share, 1))
})

// ── Time ──────────────────────────────────────────────────────────────────────

test('relative time picks a sensible unit', () => {
  const now = Date.parse('2026-12-09T15:00:00Z')
  const ago = (ms: number) => relativeParts(now - ms, now)
  assert.deepEqual(ago(30_000), { value: 0, unit: 'second' })
  assert.deepEqual(ago(5 * 60_000), { value: -5, unit: 'minute' })
  assert.deepEqual(ago(3 * 3_600_000), { value: -3, unit: 'hour' })
  assert.deepEqual(ago(2 * 86_400_000), { value: -2, unit: 'day' })
  assert.deepEqual(ago(60 * 86_400_000), { value: -2, unit: 'month' })
  assert.deepEqual(ago(400 * 86_400_000), { value: -1, unit: 'year' })
})

test('relative time is worded in the interface language', () => {
  const now = Date.parse('2026-12-09T15:00:00Z')
  assert.equal(relativeTime('2026-12-09T12:00:00Z', 'en', now), '3 hours ago')
  assert.equal(relativeTime('2026-12-08T15:00:00Z', 'en', now), 'yesterday')
  assert.equal(relativeTime('2026-12-09T14:59:50Z', 'en', now), 'now')
  assert.equal(relativeTime('2026-12-09T12:00:00Z', 'fr', now), 'il y a 3 heures')
  assert.equal(relativeTime('not a date', 'en', now), '')
})
