import test from 'node:test'
import assert from 'node:assert/strict'
import {
  buildLensIndex, csvCell, duplicateSets, extensionOf, extensionStats, largeFiles,
  monthlyAdditions, oldFiles, setsLeftWithoutCopy, shiftMonth, sortFiles, suggestions, toCsv,
  topLevelBreakdown, totals, DAY_MS, LARGE_FILE_BYTES,
} from '../src/utils/spaceLensAnalysis'
import { foldSmall, squarify } from '../src/utils/treemap'
import { inBatches } from '../src/utils/batch'
import { forecastStorage, freeBytes, reclaimableTotal, restParts, storageParts } from '../src/utils/spaceLens'
import { formatDayKey, formatMonthKey, monthKey, type Preferences } from '../src/utils/datetime'
import { bytes, inDays, partFill, percent } from '../src/components/spacelens/format'
import { buildReportCsv } from '../src/components/spacelens/csv'
import { partName } from '../src/components/spacelens/partName'
import type { IndexEntry, Insights } from '../src/api'

const MB = 1024 * 1024
const NOW = Date.parse('2026-12-08T12:00:00Z')
const iso = (ms: number) => new Date(ms).toISOString()

let seq = 0
function rf(p: Partial<IndexEntry> & { name: string }): IndexEntry {
  seq += 1
  return {
    id: `f${seq}`,
    parent_id: null,
    kind: 'file',
    mime: 'application/octet-stream',
    size: 1,
    starred: false,
    shared: false,
    created_at: iso(NOW - 10 * DAY_MS),
    updated_at: iso(NOW - 10 * DAY_MS),
    ...p,
  }
}
const folder = (id: string, parent: string | null, name = id): IndexEntry =>
  ({ id, parent_id: parent, kind: 'folder', name, size: 0, starred: false, shared: false, created_at: iso(NOW), updated_at: iso(NOW) })
const idxOf = (items: IndexEntry[]) => buildLensIndex({ items, truncated: false })

// ─── Index ──────────────────────────────────────────────────────────────────

test('buildLensIndex sums sizes bottom-up and sorts largest first', () => {
  const idx = idxOf([
    folder('A', null, 'Photos'), folder('B', 'A', '2024'), folder('C', null, 'Docs'),
    
      rf({ id: 'a1', parent_id: 'A', name: 'x.jpg', size: 10 }),
      rf({ id: 'b1', parent_id: 'B', name: 'y.jpg', size: 100 }),
      rf({ id: 'b2', parent_id: 'B', name: 'z.jpg', size: 5 }),
      rf({ id: 'c1', parent_id: 'C', name: 'd.pdf', size: 30 }),
      rf({ id: 'r1', name: 'loose.txt', size: 7 }),
  ])
  assert.equal(idx.root.bytes, 152)
  assert.equal(idx.root.fileCount, 5)
  assert.equal(idx.folder('A')!.bytes, 115)
  assert.equal(idx.folder('A')!.fileCount, 3)
  assert.equal(idx.folder('B')!.bytes, 105)
  assert.deepEqual(idx.root.folders.map((f) => f.id), ['A', 'C'])
  assert.deepEqual(idx.folder('B')!.files.map((f) => f.id), ['b1', 'b2'])
  assert.deepEqual(idx.files.map((f) => f.id), ['b1', 'c1', 'a1', 'r1', 'b2'])
  assert.equal(idx.path('B'), 'Photos / 2024')
  assert.equal(idx.path(null), '')
  assert.deepEqual(idx.chain('B').map((f) => f.id), ['A', 'B'])
  assert.deepEqual(idx.chain(null), [])
  assert.equal(idx.file('r1')!.folderId, null)
})

test('buildLensIndex survives broken trees: missing parents, self-parents and cycles hang from the top', () => {
  const idx = idxOf([
    folder('orphan', 'gone'),
      folder('self', 'self'),
      folder('p', 'q'),
      folder('q', 'p'),
      folder('child', 'p'),
    
      rf({ id: 'f-o', parent_id: 'orphan', name: 'o', size: 1 }),
      rf({ id: 'f-s', parent_id: 'self', name: 's', size: 2 }),
      rf({ id: 'f-p', parent_id: 'p', name: 'p', size: 4 }),
      rf({ id: 'f-q', parent_id: 'q', name: 'q', size: 8 }),
      rf({ id: 'f-c', parent_id: 'child', name: 'c', size: 16 }),
      rf({ id: 'f-x', parent_id: 'unknown-folder', name: 'x', size: 32 }),
  ])
  // Every byte is still counted exactly once.
  assert.equal(idx.root.bytes, 63)
  assert.equal(idx.root.fileCount, 6)
  // The orphan and the self-parent hang from the top level.
  assert.equal(idx.folder('orphan')!.parentId, null)
  assert.equal(idx.folder('self')!.parentId, null)
  // The p/q loop was cut at one point, so exactly one of them is now top-level.
  const top = [idx.folder('p')!.parentId, idx.folder('q')!.parentId].filter((x) => x === null).length
  assert.equal(top, 1)
  // A file in an unknown folder lands at the top level.
  assert.equal(idx.file('f-x')!.folderId, null)
  // chain() terminates for every folder.
  for (const id of ['orphan', 'self', 'p', 'q', 'child']) assert.ok(idx.chain(id).length >= 1)
})

test('extensionOf', () => {
  assert.equal(extensionOf('report.final.PDF'), 'pdf')
  assert.equal(extensionOf('archive.tar.gz'), 'gz')
  assert.equal(extensionOf('.env'), '')
  assert.equal(extensionOf('README'), '')
  assert.equal(extensionOf('trailing.'), '')
  assert.equal(extensionOf('Meeting w. Anna'), '')
  assert.equal(extensionOf('x.abcdefghijk'), '')
})

// ─── Duplicates ─────────────────────────────────────────────────────────────

test('duplicateSets: same name (any case) and size, keeper rules, safe suggestions', () => {
  const idx = idxOf([
    rf({ id: 'old', name: 'Photo.JPG', size: 5 * MB, created_at: iso(NOW - 30 * DAY_MS) }),
    rf({ id: 'mid', name: 'photo.jpg', size: 5 * MB, created_at: iso(NOW - 20 * DAY_MS) }),
    rf({ id: 'new', name: 'PHOTO.jpg', size: 5 * MB, created_at: iso(NOW - 10 * DAY_MS) }),
    rf({ id: 'other-size', name: 'photo.jpg', size: 4 * MB }),
    rf({ id: 'z1', name: 'empty.txt', size: 0 }),
    rf({ id: 'z2', name: 'empty.txt', size: 0 }),
    rf({ id: 's1', name: 'small.txt', size: 10 }),
    rf({ id: 's2', name: 'small.txt', size: 10 }),
  ])
  const sets = duplicateSets(idx.files)
  assert.equal(sets.length, 2, 'zero-byte files are never duplicates; a different size is a different file')
  const [photo, small] = sets
  assert.deepEqual(photo.copies.map((c) => c.id), ['old', 'mid', 'new'], 'oldest first')
  assert.equal(photo.keep, 'old')
  assert.deepEqual(photo.suggested, ['mid', 'new'])
  assert.equal(photo.reclaimable, 10 * MB)
  assert.equal(small.reclaimable, 10)
  assert.ok(sets[0].reclaimable >= sets[1].reclaimable, 'largest saving first')
})

test('duplicateSets never suggests a starred or shared copy, and keeps the starred one', () => {
  const idx = idxOf([
    rf({ id: 'a', name: 'r.pdf', size: 9, created_at: iso(NOW - 5 * DAY_MS) }),
    rf({ id: 'b', name: 'r.pdf', size: 9, created_at: iso(NOW - 4 * DAY_MS), starred: true }),
    rf({ id: 'd', name: 'r.pdf', size: 9, created_at: iso(NOW - 2 * DAY_MS), shared: true }),
    rf({ id: 'e', name: 'r.pdf', size: 9, created_at: iso(NOW - 1 * DAY_MS) }),
  ])
  const [set] = duplicateSets(idx.files)
  assert.equal(set.keep, 'b')
  assert.deepEqual(set.suggested, ['a', 'e'])
  // Shared beats oldest when nothing is starred.
  const idx2 = idxOf([
    rf({ id: 'p', name: 'q.bin', size: 3, created_at: iso(NOW - 9 * DAY_MS) }),
    rf({ id: 'q', name: 'q.bin', size: 3, created_at: iso(NOW - 8 * DAY_MS), shared: true }),
  ])
  assert.equal(duplicateSets(idx2.files)[0].keep, 'q')
})

test('setsLeftWithoutCopy flags only sets whose every copy is selected', () => {
  const idx = idxOf([
    rf({ id: 'a1', name: 'a', size: 2 }), rf({ id: 'a2', name: 'a', size: 2 }),
    rf({ id: 'b1', name: 'b', size: 3 }), rf({ id: 'b2', name: 'b', size: 3 }),
  ])
  const sets = duplicateSets(idx.files)
  assert.equal(setsLeftWithoutCopy(sets, new Set(['a2', 'b1'])).length, 0)
  assert.deepEqual(setsLeftWithoutCopy(sets, new Set(['a1', 'a2', 'b1'])).map((s) => s.name), ['a'])
})

// ─── Lists ──────────────────────────────────────────────────────────────────

test('largeFiles, oldFiles, sortFiles and totals', () => {
  const idx = idxOf([
    rf({ id: 'big', name: 'v.mp4', mime: 'video/mp4', size: 200 * MB, updated_at: iso(NOW - 400 * DAY_MS) }),
    rf({ id: 'edge', name: 'w.mp4', mime: 'video/mp4', size: LARGE_FILE_BYTES, updated_at: iso(NOW - 10 * DAY_MS) }),
    rf({ id: 'small', name: 'a.png', mime: 'image/png', size: MB, updated_at: iso(NOW - 200 * DAY_MS), starred: true, shared: true }),
    rf({ id: 'nodate', name: 'n.png', mime: 'image/png', size: MB, updated_at: 'not a date' }),
  ])
  assert.deepEqual(largeFiles(idx.files, LARGE_FILE_BYTES).map((f) => f.id), ['big', 'edge'], 'the threshold is inclusive')
  assert.deepEqual(largeFiles(idx.files, 0, 'images').map((f) => f.id).sort(), ['nodate', 'small'])
  assert.deepEqual(oldFiles(idx.files, 180, NOW).map((f) => f.id), ['big', 'small'], 'an unreadable date is never "old"')
  assert.deepEqual(oldFiles(idx.files, 365, NOW).map((f) => f.id), ['big'])
  assert.deepEqual(oldFiles(idx.files, 180, NOW, 'videos').map((f) => f.id), ['big'])
  assert.deepEqual(sortFiles(oldFiles(idx.files, 180, NOW), 'oldest').map((f) => f.id), ['big', 'small'])
  assert.deepEqual(sortFiles(idx.files.filter((f) => f.id !== 'nodate'), 'size').map((f) => f.id), ['big', 'edge', 'small'])
  const tt = totals(idx.files)
  assert.equal(tt.count, 4)
  assert.equal(tt.bytes, 200 * MB + LARGE_FILE_BYTES + 2 * MB)
  assert.equal(tt.starred, 1)
  assert.equal(tt.shared, 1)
})

test('extensionStats groups formats and names the category most of their bytes fall in', () => {
  const idx = idxOf([
    rf({ name: 'a.pdf', mime: 'application/pdf', size: 50 }),
    rf({ name: 'b.PDF', mime: 'application/pdf', size: 30 }),
    rf({ name: 'c.jpg', mime: 'image/jpeg', size: 60 }),
    rf({ name: 'README', size: 5 }),
    rf({ name: 'odd.pdf', mime: 'application/octet-stream', size: 1 }),
  ])
  const stats = extensionStats(idx.files)
  assert.deepEqual(stats.map((s) => s.ext), ['pdf', 'jpg', ''])
  assert.equal(stats[0].count, 3)
  assert.equal(stats[0].bytes, 81)
  assert.equal(stats[0].category, 'documents')
  assert.equal(extensionStats(idx.files, 1).length, 1)
})

test('shiftMonth and monthlyAdditions cross the year boundary and ignore files outside the window', () => {
  assert.equal(shiftMonth('2026-01', 1), '2025-12')
  assert.equal(shiftMonth('2026-12', 11), '2026-01')
  assert.equal(shiftMonth('2026-03', 0), '2026-03')
  assert.equal(shiftMonth('2026-03', -10), '2027-01')
  const monthOf = (ms: number) => new Date(ms).toISOString().slice(0, 7)
  const idx = idxOf([
    rf({ name: 'a', size: 10, created_at: '2026-12-01T00:00:00Z' }),
    rf({ name: 'b', size: 5, created_at: '2026-01-15T00:00:00Z' }),
    rf({ name: 'c', size: 7, created_at: '2025-12-31T23:00:00Z' }),
    rf({ name: 'd', size: 1, created_at: 'nonsense' }),
  ])
  const months = monthlyAdditions(idx.files, 12, NOW, monthOf)
  assert.equal(months.length, 12)
  assert.equal(months[0].key, '2026-01')
  assert.equal(months[11].key, '2026-12')
  assert.equal(months[11].bytes, 10)
  assert.equal(months[0].bytes, 5)
  assert.equal(months.reduce((s, m) => s + m.count, 0), 2)
})

test('topLevelBreakdown lists files outside folders as their own row', () => {
  const idx = idxOf([
    folder('A', null), folder('B', null),
    rf({ parent_id: 'A', name: 'a', size: 5 }), rf({ parent_id: 'B', name: 'b', size: 50 }), rf({ name: 'c', size: 20 }),
  ])
  const rows = topLevelBreakdown(idx.root)
  assert.deepEqual(rows.map((r) => r.folder?.id ?? null), ['B', null, 'A'])
  assert.equal(rows[1].bytes, 20)
})

// ─── Report-level figures ───────────────────────────────────────────────────

function report(p: Partial<Insights> = {}): Insights {
  return {
    quota: 10 * 1024 * MB, used: 0, reserved: 0, file_count: 0, folder_count: 0,
    categories: [], largest_files: [], growth: [],
    duplicate_groups: 0, duplicate_extra_copies: 0, duplicate_reclaimable: 0,
    stale_count: 0, stale_size: 0, trash_count: 0, trash_size: 0,
    version_count: 0, version_size: 0, backup_size: 0, document_size: 0, conversation_size: 0, ...p,
  }
}

test('storageParts: everything that counts, always in the same order, each part with its own fill', () => {
  const r = report({
    categories: [{ category: 'images', count: 2, size_bytes: 40 }, { category: 'documents', count: 1, size_bytes: 5 }],
    trash_size: 7, version_size: 3, backup_size: 20, conversation_size: 1,
  })
  const parts = storageParts(r)
  assert.deepEqual(parts.map((p) => p.key), ['images', 'videos', 'audio', 'documents', 'archives', 'code', 'other', 'trash', 'rest'])
  assert.equal(parts.reduce((s, p) => s + p.bytes, 0), 40 + 5 + 7 + 3 + 20 + 1)
  assert.deepEqual(restParts(r), [{ key: 'versions', bytes: 3 }, { key: 'backups', bytes: 20 }, { key: 'conversations', bytes: 1 }])
  assert.equal(new Set(parts.map((p) => partFill(p.key))).size, parts.length, 'no two parts look the same')
  // Alone, it is called what it is.
  const t = (k: string) => k
  assert.equal(partName('rest', r, t as never), 'lens.rest')
  assert.equal(partName('rest', report({ version_size: 3 }), t as never), 'lens.rest.versions')
  assert.equal(partName('trash', r, t as never), 'lens.clean.trash')
})

test('free space and the forecast without a limit', () => {
  assert.equal(freeBytes({ quota: null, used: 5, reserved: 0 }), null)
  assert.equal(freeBytes({ quota: 100, used: 30, reserved: 20 }), 50, 'uploads under way have their room already')
  assert.equal(freeBytes({ quota: 100, used: 130, reserved: 0 }), 0)
  const growth = Array.from({ length: 30 }, (_, i) => ({ date: `2026-11-${String(i + 1).padStart(2, '0')}`, bytes: (i + 1) * MB }))
  assert.equal(forecastStorage(growth, 30 * MB, 0).daysToFull, null)
  assert.ok((forecastStorage(growth, 30 * MB, 60 * MB).daysToFull ?? 0) > 0)
})

test('reclaimable is Trash plus duplicate copies, never old files', () => {
  assert.equal(reclaimableTotal(report({ trash_size: 100, duplicate_reclaimable: 50, stale_size: 9999 })), 150)
})

test('suggestions: only non-empty rows, largest first, large files only with an index', () => {
  const r = report({ trash_count: 2, trash_size: 10, duplicate_extra_copies: 1, duplicate_reclaimable: 500, stale_count: 0, stale_size: 0 })
  assert.deepEqual(suggestions(r, null).map((s) => s.kind), ['duplicates', 'trash'])
  const idx = idxOf([rf({ name: 'big.iso', size: 300 * MB })])
  assert.deepEqual(suggestions(r, idx).map((s) => s.kind), ['large', 'duplicates', 'trash'])
  assert.deepEqual(suggestions(report(), idxOf([rf({ name: 'tiny', size: 1 })])), [])
})

// ─── CSV ────────────────────────────────────────────────────────────────────

test('csvCell neutralises spreadsheet formulas and quotes what needs quoting', () => {
  assert.equal(csvCell('=HYPERLINK("http://x")'), `"'=HYPERLINK(""http://x"")"`)
  assert.equal(csvCell('+1'), "'+1")
  assert.equal(csvCell('-cmd'), "'-cmd")
  assert.equal(csvCell('@SUM(A1)'), "'@SUM(A1)")
  assert.equal(csvCell('\tx'), "'\tx")
  assert.equal(csvCell('a,b'), '"a,b"')
  assert.equal(csvCell('line\nbreak'), '"line\nbreak"')
  assert.equal(csvCell(' padded'), '" padded"')
  assert.equal(csvCell(-5), '-5', 'numbers are numbers, not formulas')
  assert.equal(csvCell(true), 'true')
  assert.equal(toCsv([['a', 1], ['b', 2]]), 'a,1\r\nb,2\r\n')
})

test('buildReportCsv: one row per file, translated header, safe names, folder paths', () => {
  const idx = idxOf([
    folder('A', null, 'Photos'),
    
      rf({ id: 'x', parent_id: 'A', name: '=cmd|calc.jpg', mime: 'image/jpeg', size: 2048, starred: true }),
      rf({ id: 'y', name: 'notes.txt', mime: 'text/plain', size: 10 }),
  ])
  const t = (k: string) => (k === 'lens.map.root' ? 'All files' : k === 'lens.csv.yes' ? 'Yes' : k === 'lens.csv.no' ? 'No' : k)
  const csv = buildReportCsv(idx, t as never)
  const lines = csv.trimEnd().split('\r\n')
  assert.equal(lines.length, 3)
  assert.ok(lines[0].startsWith('lens.csv.path,lens.csv.name,'))
  assert.ok(lines[1].startsWith("Photos,'=cmd|calc.jpg,lens.cat.images,jpg,2048,"), lines[1])
  assert.ok(lines[1].endsWith(',Yes,No'), lines[1])
  assert.ok(lines[2].startsWith('All files,notes.txt,'), lines[2])
})

// ─── Treemap ────────────────────────────────────────────────────────────────

test('squarify: tiles fill the box, never overlap, and are sized by value', () => {
  const values = [500, 300, 120, 80, 60, 30, 20, 9, 1, 0, -4]
  const items = values.map((v, i) => ({ id: `i${i}`, value: v }))
  const W = 640
  const H = 360
  const rects = squarify(items, W, H)
  assert.equal(rects.length, 9, 'zero and negative values get no tile')
  const total = values.filter((v) => v > 0).reduce((s, v) => s + v, 0)
  let area = 0
  for (const r of rects) {
    assert.ok(r.x >= -1e-6 && r.y >= -1e-6 && r.x + r.w <= W + 1e-6 && r.y + r.h <= H + 1e-6, `inside: ${JSON.stringify(r)}`)
    const expected = (r.value / total) * W * H
    assert.ok(Math.abs(r.w * r.h - expected) < 1e-6 * W * H + 1e-3, `area of ${r.id}`)
    area += r.w * r.h
  }
  assert.ok(Math.abs(area - W * H) < 1e-3)
  for (let i = 0; i < rects.length; i++) {
    for (let j = i + 1; j < rects.length; j++) {
      const a = rects[i]
      const b = rects[j]
      const ox = Math.min(a.x + a.w, b.x + b.w) - Math.max(a.x, b.x)
      const oy = Math.min(a.y + a.h, b.y + b.h) - Math.max(a.y, b.y)
      assert.ok(!(ox > 1e-6 && oy > 1e-6), `${a.id} overlaps ${b.id}`)
    }
  }
  assert.deepEqual(squarify([], W, H), [])
  assert.deepEqual(squarify(items, 0, H), [])
})

test('foldSmall keeps big items, folds the tail, and never folds a lone leftover', () => {
  const items = [100, 50, 20, 1, 1, 1].map((v, i) => ({ id: `i${i}`, value: v }))
  const a = foldSmall(items, 0.05, 36)
  assert.deepEqual(a.shown.map((i) => i.id), ['i0', 'i1', 'i2'])
  assert.equal(a.rest.length, 3)
  const b = foldSmall(items, 0, 3)
  assert.equal(b.shown.length, 2, 'one slot is kept for the "smaller items" tile')
  assert.equal(b.rest.length, 4)
  const c = foldSmall([{ id: 'x', value: 100 }, { id: 'y', value: 1 }], 0.05, 36)
  assert.deepEqual(c.shown.map((i) => i.id), ['x', 'y'])
  assert.equal(c.rest.length, 0)
  assert.deepEqual(foldSmall([{ id: 'z', value: 0 }], 0.1, 5), { shown: [], rest: [] })
})

// ─── Batches ────────────────────────────────────────────────────────────────

const refused = (status: number) => ({ isAxiosError: true, response: { status, data: {} } })

test('inBatches: what one request cannot do does not hold up the rest', async () => {
  const ids = Array.from({ length: 23 }, (_, i) => `id${i}`)
  const gone = new Set(['id3', 'id17'])
  const sent: number[] = []
  const progress: number[] = []
  const res = await inBatches(ids, async (some) => {
    sent.push(some.length)
    if (some.some((id) => gone.has(id))) throw refused(404)
    return some.join()
  }, (done, total) => { assert.equal(total, 23); progress.push(done) }, 10)
  assert.deepEqual(res.failed, ['id3', 'id17'])
  assert.deepEqual(res.ok, ids.filter((id) => !gone.has(id)), 'in the order given')
  assert.deepEqual(res.answers.join().split(','), res.ok, 'every answer belongs to what was done')
  assert.ok(sent.every((n) => n <= 10))
  assert.equal(progress.at(-1), 23)
  assert.deepEqual([...progress].sort((x, y) => x - y), progress, 'progress never goes back')
  assert.deepEqual(await inBatches([], async () => 1), { ok: [], failed: [], why: new Map(), answers: [] })
})

test('inBatches: a server that is not there is not asked again for every single thing', async () => {
  let asked = 0
  const res = await inBatches(['a', 'b', 'c', 'd'], async () => { asked += 1; throw refused(503) }, undefined, 2)
  assert.equal(asked, 2)
  assert.deepEqual(res.failed, ['a', 'b', 'c', 'd'])
})

// ─── Formatting ─────────────────────────────────────────────────────────────

test('percent never rounds something to 0 or nearly-all to 100', () => {
  assert.equal(percent(0, 100), '0')
  assert.equal(percent(1, 1000), '<1')
  assert.equal(percent(995, 1000), '>99')
  assert.equal(percent(1000, 1000), '100')
  assert.equal(percent(345, 1000), '35')
  assert.equal(percent(5, 0), '0')
  assert.equal(bytes(0), '0 B')
  assert.equal(bytes(-1), '0 B')
  assert.equal(bytes(1536), '1.5 KB')
})

test('inDays speaks the interface language at a sensible grain', () => {
  assert.equal(inDays(1, 'en'), 'tomorrow')
  assert.equal(inDays(3, 'en'), 'in 3 days')
  assert.equal(inDays(21, 'en'), 'in 3 weeks')
  assert.equal(inDays(91, 'en'), 'in 3 months')
  assert.equal(inDays(800, 'en'), 'in 2 years')
  assert.equal(inDays(21, 'fr'), 'dans 3 semaines')
  assert.equal(inDays(3, 'de'), 'in 3 Tagen')
  assert.equal(inDays(0.2, 'en'), 'tomorrow', 'never "in 0 days"')
})

test('month and day keys follow the chosen time zone and locale', () => {
  const p = (tz: string, loc = 'en-US'): Preferences => ({ timezone: tz, locale_region: loc, time_format: 'auto', date_format: 'auto', week_start: 'auto' })
  const lateDec31Utc = '2026-12-31T20:00:00Z'
  assert.equal(monthKey(lateDec31Utc, p('UTC')), '2026-12')
  assert.equal(monthKey(lateDec31Utc, p('Pacific/Auckland')), '2027-01')
  assert.equal(formatMonthKey('2026-12', p('UTC')), 'Dec')
  assert.equal(formatMonthKey('2026-12', p('Pacific/Honolulu'), 'long'), 'December 2026')
  assert.equal(formatDayKey('2026-12-08', p('Pacific/Kiritimati')), 'Dec 8')
  assert.equal(formatMonthKey('2026-03', p('UTC', 'fr-FR'), 'long'), 'mars 2026')
})
