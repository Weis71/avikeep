import test from 'node:test'
import assert from 'node:assert/strict'
import { compileExcludes, SYSTEM_EXCLUDES, parsePatterns } from '../src/services/backup/exclude'
import { dueState, lastSlot, nextRun, overdueAfterMs } from '../src/services/backup/schedule'
import { snapshotsToPrune, type RetainInput } from '../src/services/backup/retention'
import { evaluateGuard, isRansomNote, hasRansomExtension, looksEncrypted, sniff, entropy } from '../src/services/backup/guard'
import {
  CHUNK_SIZE, ChunkIntegrityError, chunkId, decryptChunk, decryptManifest, deriveBackupRootKey, encryptChunk, encryptManifest,
  newPlanKey, openConfig, openPlanKey, planKeysFrom, sealConfig, sealPlanKey, type PlanKeys,
} from '../src/services/backup/crypto'
import { runBackup, type PreviousSnapshot } from '../src/services/backup/engine'
import { PacksMissingError, memoryJournal, type BackupPort, type JournalPort, type Source } from '../src/services/backup/ports'
import { memorySink, restoreFiles, safeRelativePath } from '../src/services/backup/restore'
import { pickSample, verifyFiles } from '../src/services/backup/verify'
import type { BackupSnapshotWire, GuardReport, Manifest, PlanConfig, RunProgress } from '../src/services/backup/types'

// ── Exclusions ────────────────────────────────────────────────────────────────

test('exclusions: names anywhere, rooted paths, folders only, globs, case-insensitive', () => {
  const ex = compileExcludes([...SYSTEM_EXCLUDES, 'Projects/build/', '*.ISO', 'secret?.txt', 'logs/**/*.log'])
  assert.equal(ex('Thumbs.db', false), true)
  assert.equal(ex('a/b/thumbs.DB', false), true, 'case-insensitive, any depth')
  assert.equal(ex('Docs/~$report.docx', false), true, 'Office lock files')
  assert.equal(ex('Docs/report.docx', false), false)
  assert.equal(ex('node_modules', true), true)
  assert.equal(ex('node_modules', false), false, 'a folder pattern does not match a file of that name')
  assert.equal(ex('Projects/build', true), true)
  assert.equal(ex('Other/Projects/build', true), false, 'a rooted pattern only matches from the root')
  assert.equal(ex('disk.iso', false), true)
  assert.equal(ex('secret1.txt', false), true)
  assert.equal(ex('secret12.txt', false), false)
  assert.equal(ex('logs/a/b/x.log', false), true)
  assert.equal(ex('logs/x.log', false), true, '**/ also matches zero folders')
  assert.deepEqual(parsePatterns(' *.tmp, build/\n\n# keep\n'), ['*.tmp', 'build/', '# keep'])
  assert.equal(compileExcludes(['# comment'])('# comment', false), false, 'comments are ignored')
})

// ── Schedule ──────────────────────────────────────────────────────────────────

test('schedule: daily and weekly slots, next runs and catch-up, in local time', () => {
  const created = new Date(2026, 10, 1, 9, 0)
  const daily = { kind: 'daily' as const, time: '12:30' }
  const morning = new Date(2026, 10, 30, 9, 0)
  assert.deepEqual(lastSlot(daily, morning), new Date(2026, 10, 29, 12, 30))
  assert.deepEqual(nextRun(daily, morning, null), new Date(2026, 10, 30, 12, 30))
  // Ran yesterday after the slot: nothing owed until 12:30 today.
  assert.equal(dueState(daily, morning, new Date(2026, 10, 29, 12, 31), created).due, false)
  // Did not run yesterday: owed now, as a catch-up.
  assert.deepEqual(dueState(daily, morning, new Date(2026, 10, 28, 12, 31), created), { due: true, catchUp: true })
  // Right at the slot: due, on time.
  assert.deepEqual(dueState(daily, new Date(2026, 10, 30, 12, 31), new Date(2026, 10, 29, 12, 31), created), { due: true, catchUp: false })
  // A plan created after today's slot does not run for it.
  assert.equal(dueState(daily, new Date(2026, 10, 30, 15, 0), null, new Date(2026, 10, 30, 14, 0)).due, false)

  const weekly = { kind: 'weekly' as const, time: '08:00', days: [1, 4] } // Monday, Thursday
  const sunday = new Date(2026, 10, 29, 10, 0) // 29 Nov 2026 is a Sunday
  assert.equal(sunday.getDay(), 0)
  assert.deepEqual(lastSlot(weekly, sunday), new Date(2026, 10, 26, 8, 0), 'Thursday 26th')
  assert.deepEqual(nextRun(weekly, sunday, null), new Date(2026, 10, 30, 8, 0), 'Monday 30th')

  const hourly = { kind: 'hourly' as const, everyHours: 4 }
  const last = new Date(2026, 10, 30, 8, 0)
  assert.equal(dueState(hourly, new Date(2026, 10, 30, 11, 0), last, created).due, false)
  assert.deepEqual(dueState(hourly, new Date(2026, 10, 30, 12, 0), last, created), { due: true, catchUp: false })
  assert.deepEqual(nextRun(hourly, new Date(2026, 10, 30, 9, 0), last), new Date(2026, 10, 30, 12, 0))
  assert.equal(dueState({ kind: 'manual' }, morning, null, created).due, false)
  assert.equal(nextRun({ kind: 'manual' }, morning, null), null)

  assert.equal(overdueAfterMs({ kind: 'daily', time: '12:30' }), 2 * 86_400_000)
  assert.equal(overdueAfterMs({ kind: 'weekly', days: [1, 4] }), 5 * 86_400_000, 'longest gap Thu→Mon is 4 days, plus one')
  assert.equal(overdueAfterMs({ kind: 'manual' }), null)
})

// ── Retention ─────────────────────────────────────────────────────────────────

test('retention: smart keeps recent history, then one per day/week/month; never the newest, pinned or locked', () => {
  const HOUR = 3_600_000
  const now = new Date(2026, 10, 30, 12, 0).getTime()
  const snaps: RetainInput[] = []
  // Every 6 hours for 120 days.
  for (let i = 0; i < 4 * 120; i++) snaps.push({ id: `s${i}`, createdAt: now - i * 6 * HOUR, pinned: false, lockedUntil: null })
  snaps[300].pinned = true
  snaps[301].lockedUntil = now + 86_400_000
  const drop = new Set(snapshotsToPrune(snaps, { kind: 'smart' }, now))
  const kept = snaps.filter((s) => !drop.has(s.id))
  assert.ok(!drop.has('s0'), 'newest kept')
  for (let i = 0; i <= 8; i++) assert.ok(!drop.has(`s${i}`), 'everything from the last 48 hours kept')
  assert.ok(!drop.has('s300') && !drop.has('s301'), 'pinned and locked kept')
  // Days 2–31: about one a day; weeks up to 13: one a week; older: one a month.
  const dayTier = kept.filter((s) => now - s.createdAt > 48 * HOUR && now - s.createdAt <= 31 * 86_400_000)
  assert.ok(dayTier.length >= 28 && dayTier.length <= 31, `one per day for a month (${dayTier.length})`)
  assert.ok(kept.length < 70, `history thinned out (${kept.length} kept of ${snaps.length})`)

  const few: RetainInput[] = [0, 1, 2, 3, 4].map((i) => ({ id: `c${i}`, createdAt: now - i * HOUR, pinned: i === 4, lockedUntil: null }))
  assert.deepEqual(snapshotsToPrune(few, { kind: 'count', count: 2 }, now), ['c2', 'c3'])
  assert.deepEqual(snapshotsToPrune(few, { kind: 'days', days: 1 }, now - 0), [])
  const old: RetainInput[] = [{ id: 'new', createdAt: now - 10 * 86_400_000, pinned: false, lockedUntil: null }, { id: 'old', createdAt: now - 20 * 86_400_000, pinned: false, lockedUntil: null }]
  assert.deepEqual(snapshotsToPrune(old, { kind: 'days', days: 5 }, now), ['old'], 'the newest stays even when it is older than the window')
  assert.deepEqual(snapshotsToPrune(few, { kind: 'forever' }, now), [])
})

// ── Ransomware guard ──────────────────────────────────────────────────────────

function randomBytes(n: number): Uint8Array {
  const out = new Uint8Array(n)
  for (let i = 0; i < n; i += 65536) crypto.getRandomValues(out.subarray(i, Math.min(n, i + 65536)))
  return out
}
const text = (s: string) => new TextEncoder().encode(s)
/**
 * What ransomware leaves: random bytes. The first byte is fixed so that the odd
 * random head which happens to look like a file signature (an MP3 frame, say,
 * about one in 5,500) cannot make a count in these tests come out one short.
 */
function encryptedLike(n: number): Uint8Array {
  const out = randomBytes(n)
  out[0] = 0x00
  return out
}

test('guard: recognises formats, text and encrypted-looking content', () => {
  assert.equal(sniff(text('%PDF-1.7\n...'), 100), 'pdf')
  assert.equal(sniff(new Uint8Array([0x50, 0x4b, 3, 4, 0, 0]), 100), 'zip')
  assert.equal(sniff(new Uint8Array([0xff, 0xd8, 0xff, 0xe0]), 100), 'jpeg')
  assert.equal(sniff(text('Meeting notes — été, café, 日本語\nline two\n'.repeat(20)), 1000), 'text')
  assert.equal(sniff(encryptedLike(65536), 65536), 'random')
  assert.equal(sniff(encryptedLike(300), 300), 'random', 'small samples are judged with the finite-sample bias in mind')
  assert.equal(sniff(new Uint8Array([0xff, 0xfb, 0x90, 0x64, 0, 0]), 100), 'mp3', 'a bare MPEG frame header')
  assert.equal(sniff(new Uint8Array([0xff, 0xff, 0xff, 0xff, ...encryptedLike(500)]), 504), 'random', 'sync bits with invalid fields are not MP3')
  // Over many random heads the classifier stays reliable. Seeded, so the
  // outcome is the same on every run.
  let seed = 0x9e3779b9
  const next = () => {
    seed ^= seed << 13; seed ^= seed >>> 17; seed ^= seed << 5
    return seed >>> 0
  }
  let misses = 0
  for (let i = 0; i < 2000; i++) {
    const head = new Uint8Array(4096)
    for (let k = 0; k < head.length; k += 4) {
      const v = next()
      head[k] = v & 0xff; head[k + 1] = (v >>> 8) & 0xff; head[k + 2] = (v >>> 16) & 0xff; head[k + 3] = v >>> 24
    }
    if (sniff(head, 4096) !== 'random') misses++
  }
  assert.ok(misses <= 3, `${misses} of 2000 random heads not recognised as random`)
  assert.equal(sniff(new Uint8Array(0), 0), 'empty')
  assert.ok(entropy(randomBytes(65536)) > 7.99)
  assert.equal(looksEncrypted('Docs/report.docx', 'random'), true, 'a .docx that is not a ZIP any more')
  assert.equal(looksEncrypted('Docs/notes.txt', 'random'), true)
  assert.equal(looksEncrypted('Vault/volume.hc', 'random'), false, 'random-looking by nature (encrypted container)')
  assert.equal(looksEncrypted('data.bin', 'random', 'pdf'), true, 'was a PDF last time, random now')
  assert.equal(looksEncrypted('Docs/report.docx', 'zip'), false)
  assert.equal(isRansomNote('Docs/HOW_TO_DECRYPT.txt'), true)
  assert.equal(isRansomNote('_readme.txt'), true)
  assert.equal(isRansomNote('Docs/RESTORE-MY-FILES.html'), true)
  assert.equal(isRansomNote('Docs/README.md'), false)
  assert.equal(isRansomNote('Docs/how to restore the database.docx'), false, 'not a note file type')
  assert.equal(hasRansomExtension('a/b/report.docx.lockbit'), true)
  assert.equal(hasRansomExtension('a/b/report.docx'), false)
})

test('guard: thresholds per level', () => {
  const paths = (n: number, f: (i: number) => string) => Array.from({ length: n }, (_, i) => f(i))
  const quiet = evaluateGuard({ previousFiles: 100, added: ['a.txt'], changed: paths(5, (i) => `c${i}.txt`), removed: [], encrypted: [] }, 'standard')
  assert.equal(quiet.tripped, false)
  const attack = evaluateGuard({ previousFiles: 100, added: [], changed: paths(40, (i) => `c${i}.docx`), removed: [], encrypted: paths(40, (i) => `c${i}.docx`) }, 'standard')
  assert.equal(attack.tripped, true)
  assert.equal(attack.findings[0].kind, 'encrypted')
  assert.equal(attack.findings[0].examples.length, 5)
  const fewEncrypted = { previousFiles: 100, added: [], changed: paths(40, (i) => `c${i}.docx`), removed: [], encrypted: paths(4, (i) => `c${i}.docx`) }
  assert.equal(evaluateGuard(fewEncrypted, 'standard').tripped, false, 'four odd files are not an attack')
  assert.equal(evaluateGuard(fewEncrypted, 'strict').tripped, true, 'strict is more sensitive')
  assert.equal(evaluateGuard({ ...fewEncrypted, encrypted: paths(60, (i) => `x${i}`) }, 'off').tripped, false)
  const wiped = evaluateGuard({ previousFiles: 200, added: [], changed: [], removed: paths(120, (i) => `r${i}`), encrypted: [] }, 'standard')
  assert.equal(wiped.tripped, true)
  assert.equal(wiped.findings[0].kind, 'deleted')
  const note = evaluateGuard({ previousFiles: 50, added: ['HOW_TO_DECRYPT.txt', ...paths(12, (i) => `n${i}.dat`)], changed: [], removed: [], encrypted: [] }, 'standard')
  assert.ok(note.findings.some((f) => f.kind === 'note'))
  const renamed = evaluateGuard({ previousFiles: 50, added: paths(12, (i) => `f${i}.pdf.lockbit`), changed: [], removed: paths(12, (i) => `f${i}.pdf`), encrypted: [] }, 'standard')
  assert.ok(renamed.findings.some((f) => f.kind === 'extension'))
})

// ── Crypto ────────────────────────────────────────────────────────────────────

const PLAN = '11111111-2222-4333-8444-555555555555'
const OTHER_PLAN = '99999999-2222-4333-8444-555555555555'

test('crypto: chunks round-trip, and any change to them is caught', async () => {
  const keys = await planKeysFrom(PLAN, newPlanKey())
  const data = randomBytes(5000)
  const id = await chunkId(keys, data)
  assert.equal(id.length, 43)
  assert.equal(await chunkId(keys, data), id, 'same content, same id')
  const sealed = await encryptChunk(keys, id, data)
  assert.equal(sealed.length, data.length + 28)
  assert.deepEqual(await decryptChunk(keys, id, sealed), data)

  const flipped = sealed.slice()
  flipped[100] ^= 1
  await assert.rejects(decryptChunk(keys, id, flipped), ChunkIntegrityError)
  const otherId = await chunkId(keys, randomBytes(10))
  await assert.rejects(decryptChunk(keys, otherId, sealed), ChunkIntegrityError, 'a chunk cannot pass as another one')
  const samePlanKeyOtherPlan: PlanKeys = { ...keys, planId: OTHER_PLAN }
  await assert.rejects(decryptChunk(samePlanKeyOtherPlan, id, sealed), ChunkIntegrityError, 'a chunk cannot move to another plan')
  const otherKeys = await planKeysFrom(PLAN, newPlanKey())
  assert.notEqual(await chunkId(otherKeys, data), id, 'ids are keyed: another plan key gives another id')
  // A chunk sealed under an id that is not its content's (a writer bug) is
  // caught on the way out, even though its tag is valid for that id.
  const mislabelled = await encryptChunk(keys, otherId, data)
  await assert.rejects(decryptChunk(keys, otherId, mislabelled), ChunkIntegrityError, 'content must match its id')
})

test('crypto: plan keys, settings and manifests are sealed to their own rows', async () => {
  const root = await deriveBackupRootKey(randomBytes(32))
  const planKey = newPlanKey()
  const keyEnc = await sealPlanKey(root, PLAN, planKey)
  assert.ok(keyEnc.startsWith('2.'))
  assert.deepEqual(await openPlanKey(root, PLAN, keyEnc), planKey)
  await assert.rejects(openPlanKey(root, OTHER_PLAN, keyEnc), 'a key sealed for one plan does not open for another')
  const config = makeConfig()
  const cfgEnc = await sealConfig(root, PLAN, config)
  assert.ok(!cfgEnc.includes('Documents'))
  assert.deepEqual(await openConfig(root, PLAN, cfgEnc), config)
  await assert.rejects(openConfig(await deriveBackupRootKey(randomBytes(32)), PLAN, cfgEnc), 'another account cannot open it')

  const keys = await planKeysFrom(PLAN, planKey)
  const manifest: Manifest = {
    v: 1, planId: PLAN, snapshotId: 'aaaaaaaa-bbbb-4ccc-8ddd-eeeeeeeeeeee', createdAt: new Date().toISOString(), folderName: 'Documents',
    packs: [], dirs: ['Private'], files: [{ p: 'Private/passwords.txt', s: 0, m: 0, c: [] }],
  }
  const sealed = await encryptManifest(keys, manifest)
  assert.ok(!new TextDecoder().decode(sealed).includes('passwords'))
  assert.deepEqual(await decryptManifest(keys, manifest.snapshotId, sealed), manifest)
  await assert.rejects(decryptManifest(keys, 'aaaaaaaa-bbbb-4ccc-8ddd-ffffffffffff', sealed), ChunkIntegrityError, 'a manifest is bound to its snapshot')
})

// ── The engine, end to end against an in-memory server ────────────────────────

function makeConfig(over: Partial<PlanConfig> = {}): PlanConfig {
  return {
    v: 1, name: 'Documents', folderName: 'Documents', deviceId: 'dev', deviceLabel: 'Test device',
    schedule: { kind: 'manual' }, paused: false, retention: { kind: 'forever' }, guard: 'standard',
    verifyAfterRun: true, skipSystemFiles: true, excludes: [], maxFileMB: 0, createdAt: '2026-11-01T00:00:00.000Z',
    ...over,
  }
}

interface StoredPack { bytes: Uint8Array; kind: 'data' | 'manifest'; committed: boolean }
interface StoredSnap { wire: BackupSnapshotWire; packs: Set<string> }

class FakeServer {
  packs = new Map<string, StoredPack>()
  snaps = new Map<string, StoredSnap>()
  lockDays = 0
  putCount = 0
  putBytes = 0
  dataPuts = 0
  constructor(private clock: () => number) {}

  private collect(): number {
    const used = new Set<string>()
    for (const s of this.snaps.values()) {
      used.add(s.wire.manifest_pack_id)
      for (const p of s.packs) used.add(p)
    }
    let freed = 0
    for (const [id, p] of this.packs) {
      if (p.committed && !used.has(id)) {
        freed += p.bytes.length
        this.packs.delete(id)
      }
    }
    return freed
  }

  port(failPutAfter = Infinity): BackupPort {
    return {
      putPack: async (id, kind, bytes) => {
        if (this.putCount >= failPutAfter) throw new Error('network down')
        this.putCount++
        this.putBytes += bytes.length
        if (kind === 'data') this.dataPuts++
        if (!this.packs.has(id)) this.packs.set(id, { bytes: bytes.slice(), kind, committed: false })
      },
      getPack: async (id) => {
        const p = this.packs.get(id)
        if (!p) throw Object.assign(new Error('not found'), { status: 404 })
        return p.bytes.slice()
      },
      listPacks: async () => [...this.packs].map(([id, p]) => ({ id, kind: p.kind, size_bytes: p.bytes.length, sha256: '', committed: p.committed, created_at: '' })),
      discardPacks: async (ids) => {
        let freed = 0
        const used = new Set<string>()
        for (const s of this.snaps.values()) { used.add(s.wire.manifest_pack_id); for (const p of s.packs) used.add(p) }
        for (const id of ids) {
          const p = this.packs.get(id)
          if (p && !p.committed && !used.has(id)) { freed += p.bytes.length; this.packs.delete(id) }
        }
        return freed
      },
      commitSnapshot: async (body) => {
        const existing = this.snaps.get(body.id)
        if (existing) return existing.wire
        const missing = body.pack_ids.filter((id) => this.packs.get(id)?.kind !== 'data')
        if (this.packs.get(body.manifest_pack_id)?.kind !== 'manifest') missing.push(body.manifest_pack_id)
        if (missing.length) throw new PacksMissingError(missing)
        const at = this.clock()
        const wire: BackupSnapshotWire = {
          id: body.id, manifest_pack_id: body.manifest_pack_id, summary_enc: body.summary_enc, stored_bytes: 0,
          pack_count: body.pack_ids.length, pinned: false, created_at: new Date(at).toISOString(),
          locked_until: this.lockDays ? new Date(at + this.lockDays * 86_400_000).toISOString() : null,
        }
        this.snaps.set(body.id, { wire, packs: new Set(body.pack_ids) })
        for (const id of [...body.pack_ids, body.manifest_pack_id]) this.packs.get(id)!.committed = true
        return wire
      },
      deleteSnapshots: async (ids) => {
        const deleted: string[] = []
        const locked: { id: string; locked_until: string }[] = []
        for (const id of ids) {
          const s = this.snaps.get(id)
          if (!s) continue
          if (s.wire.locked_until && Date.parse(s.wire.locked_until) > this.clock()) locked.push({ id, locked_until: s.wire.locked_until })
          else { this.snaps.delete(id); deleted.push(id) }
        }
        return { deleted, locked, freed_bytes: this.collect() }
      },
      updateSnapshot: async (id, body) => {
        const s = this.snaps.get(id)!
        if (body.pinned !== undefined) s.wire.pinned = body.pinned
        return s.wire
      },
    }
  }
}

interface MemFile { data: Uint8Array; mtime: number }

function memorySource(tree: Map<string, MemFile>, unreadable = new Set<string>()): Source {
  return {
    name: 'Documents',
    async scan(opts) {
      const files = []
      const dirs = new Set<string>()
      for (const [path, f] of tree) {
        if (opts.exclude(path, false)) continue
        const parts = path.split('/')
        for (let i = 1; i < parts.length; i++) dirs.add(parts.slice(0, i).join('/'))
        files.push({
          path, size: f.data.length, mtime: f.mtime,
          open: async () => {
            if (unreadable.has(path)) throw new DOMException('The file is in use', 'NotReadableError')
            return new File([f.data as BlobPart], parts[parts.length - 1], { lastModified: f.mtime })
          },
        })
      }
      return { files, dirs: [...dirs], skipped: [] }
    },
  }
}

interface Harness {
  server: FakeServer
  keys: PlanKeys
  root: CryptoKey
  journal: JournalPort
  tree: Map<string, MemFile>
  previous: PreviousSnapshot | null
  clock: { t: number }
}

async function harness(): Promise<Harness> {
  const clock = { t: Date.parse('2026-11-01T10:00:00Z') }
  return {
    server: new FakeServer(() => clock.t),
    keys: await planKeysFrom(PLAN, newPlanKey()),
    root: await deriveBackupRootKey(randomBytes(32)),
    journal: memoryJournal(),
    tree: new Map(),
    previous: null,
    clock,
  }
}

async function run(h: Harness, opts: {
  config?: Partial<PlanConfig>; guard?: 'keep' | 'discard'; signal?: AbortSignal; port?: BackupPort; unreadable?: Set<string>
  onProgress?: (p: RunProgress) => void; onGuard?: (r: GuardReport) => void
} = {}) {
  h.clock.t += 3_600_000
  const existing = [...h.server.snaps.values()].map((s) => ({
    id: s.wire.id, createdAt: Date.parse(s.wire.created_at), pinned: s.wire.pinned, lockedUntil: s.wire.locked_until ? Date.parse(s.wire.locked_until) : null,
  }))
  const out = await runBackup({
    planId: PLAN, config: makeConfig(opts.config), keys: h.keys, rootKey: h.root,
    port: opts.port ?? h.server.port(), journal: h.journal, source: memorySource(h.tree, opts.unreadable),
    previous: h.previous, existing, trigger: 'manual', signal: opts.signal ?? new AbortController().signal,
    onProgress: opts.onProgress,
    onGuard: async (r) => { opts.onGuard?.(r); return opts.guard ?? 'discard' },
    now: () => h.clock.t,
  })
  if (out.manifest) h.previous = { snapshotId: out.record.snapshotId!, manifest: out.manifest }
  return out
}

async function restoreAll(h: Harness, manifest: Manifest) {
  const sink = memorySink()
  const port = h.server.port()
  const report = await restoreFiles({ keys: h.keys, manifest, files: manifest.files, dirs: manifest.dirs, getPack: (id) => port.getPack(id), sink })
  return { report, files: sink.files }
}

function fillTree(h: Harness) {
  for (let i = 0; i < 30; i++) h.tree.set(`Notes/note-${i}.txt`, { data: text(`Note ${i}\n${'lorem ipsum dolor sit amet '.repeat(40 + i)}`), mtime: 1_000 + i })
  h.tree.set('Reports/annual.pdf', { data: new Uint8Array([...text('%PDF-1.7\n'), ...randomBytes(2_500_000)]), mtime: 5_000 })
  h.tree.set('Photos/big.jpg', { data: new Uint8Array([0xff, 0xd8, 0xff, 0xe0, ...randomBytes(3 * CHUNK_SIZE + 12345)]), mtime: 6_000 })
  h.tree.set('Empty/nothing.txt', { data: new Uint8Array(0), mtime: 7_000 })
  h.tree.set('Thumbs.db', { data: text('cache'), mtime: 8_000 })
}

test('engine: a first backup stores everything encrypted and restores byte for byte', async () => {
  const h = await harness()
  fillTree(h)
  const phases = new Set<string>()
  const { record, manifest } = await run(h, { onProgress: (p) => phases.add(p.phase) })
  assert.equal(record.status, 'success', record.error)
  assert.equal(record.files, 33, 'Thumbs.db is a system file and left out')
  assert.equal(record.added, 33)
  assert.ok(['scanning', 'uploading', 'saving', 'verifying'].every((p) => phases.has(p)), [...phases].join(','))
  assert.equal(record.verify?.failures.length, 0)
  assert.ok((record.verify?.files ?? 0) > 0)

  // Nothing readable reaches the server.
  for (const p of h.server.packs.values()) {
    const s = new TextDecoder('latin1').decode(p.bytes)
    assert.ok(!s.includes('lorem ipsum') && !s.includes('Notes/') && !s.includes('%PDF'), 'pack contains plaintext')
  }
  const { report, files } = await restoreAll(h, manifest!)
  assert.equal(report.failures.length, 0)
  assert.equal(report.files, 33)
  for (const [path, f] of h.tree) {
    if (path === 'Thumbs.db') continue
    assert.deepEqual(files.get(path), f.data, path)
  }
})

test('engine: later runs upload only what changed; renames and copies are free', async () => {
  const h = await harness()
  fillTree(h)
  await run(h)
  const afterFirst = h.server.putBytes

  // Nothing changed: no data, just the new file list.
  let out = await run(h)
  assert.equal(out.record.status, 'success')
  assert.equal(out.record.unchanged, 33)
  assert.equal(out.record.added, 0)
  assert.ok(h.server.putBytes - afterFirst < 20_000, `unchanged run uploaded ${h.server.putBytes - afterFirst} bytes`)

  // A renamed big file and a copied note: read again, but no new data stored.
  const big = h.tree.get('Photos/big.jpg')!
  h.tree.delete('Photos/big.jpg')
  h.tree.set('Photos/2026/big-renamed.jpg', { data: big.data, mtime: 9_000 })
  h.tree.set('Notes/copy.txt', { data: h.tree.get('Notes/note-3.txt')!.data, mtime: 9_100 })
  let before = h.server.putBytes
  let dataBefore = h.server.dataPuts
  out = await run(h)
  assert.equal(out.record.status, 'success')
  assert.equal(out.record.added, 2)
  assert.equal(out.record.removed, 1)
  assert.equal(h.server.dataPuts, dataBefore, 'no data pack uploaded for a rename and a copy')
  assert.ok(h.server.putBytes - before < 20_000)

  // One byte changed in the middle of a 3 MiB file: one chunk uploaded, not the file.
  const pdf = h.tree.get('Reports/annual.pdf')!
  const edited = pdf.data.slice()
  edited[CHUNK_SIZE + 10] ^= 0xff
  h.tree.set('Reports/annual.pdf', { data: edited, mtime: 10_000 })
  before = h.server.putBytes
  dataBefore = h.server.dataPuts
  out = await run(h)
  assert.equal(out.record.changed, 1)
  assert.equal(h.server.dataPuts - dataBefore, 1)
  const uploaded = h.server.putBytes - before
  assert.ok(uploaded > CHUNK_SIZE && uploaded < CHUNK_SIZE + 40_000, `uploaded ${uploaded} bytes for a one-chunk change`)

  const { report, files } = await restoreAll(h, out.manifest!)
  assert.equal(report.failures.length, 0)
  assert.deepEqual(files.get('Reports/annual.pdf'), edited)
  assert.deepEqual(files.get('Photos/2026/big-renamed.jpg'), big.data)
  assert.equal(files.has('Photos/big.jpg'), false, 'the latest snapshot reflects the rename')
})

test('engine: the ransomware guard stops a run before it is saved and protects the last good snapshot', async () => {
  const h = await harness()
  fillTree(h)
  const first = await run(h)
  const goodSnapshot = first.record.snapshotId!
  const packsBefore = h.server.packs.size

  // "Encrypt" every note in place, and drop a ransom note.
  for (let i = 0; i < 30; i++) h.tree.set(`Notes/note-${i}.txt`, { data: encryptedLike(2000 + i), mtime: 20_000 + i })
  h.tree.set('Notes/HOW_TO_DECRYPT.txt', { data: text('Pay us'), mtime: 20_100 })
  let seen: GuardReport | null = null
  const out = await run(h, { guard: 'discard', onGuard: (r) => { seen = r } })
  assert.equal(out.record.status, 'discarded')
  assert.ok(seen && (seen as GuardReport).findings.some((f) => f.kind === 'encrypted' && f.count === 30))
  assert.ok((seen as GuardReport).findings.some((f) => f.kind === 'note'))
  assert.equal(h.server.snaps.size, 1, 'nothing saved')
  assert.equal(h.server.packs.size, packsBefore, 'what the run uploaded was discarded')
  assert.equal(h.server.snaps.get(goodSnapshot)!.wire.pinned, true, 'the last good snapshot is pinned')
  assert.equal(h.previous!.snapshotId, goodSnapshot)

  // The person says the changes are theirs: saved, with the alarm on record.
  const kept = await run(h, { guard: 'keep' })
  assert.equal(kept.record.status, 'success')
  assert.ok(kept.record.guard?.tripped)
  assert.equal(h.server.snaps.size, 2)
})

test('engine: a stopped run is resumed without uploading the same data twice', async () => {
  const h = await harness()
  for (let i = 0; i < 6; i++) h.tree.set(`Video/clip-${i}.mp4`, { data: new Uint8Array([0, 0, 0, 0x18, ...text('ftyp'), ...randomBytes(4 * CHUNK_SIZE)]), mtime: i })
  // The network drops after two packs.
  const broken = await run(h, { port: h.server.port(2) })
  assert.equal(broken.record.status, 'failed')
  assert.equal(h.server.snaps.size, 0)
  const journaled = (await h.journal.load(PLAN)).length
  assert.ok(journaled > 0, 'the uploaded packs are remembered')
  const putBefore = h.server.putBytes

  const resumed = await run(h)
  assert.equal(resumed.record.status, 'success', resumed.record.error)
  assert.equal(resumed.record.resumedChunks, journaled)
  const total = 6 * (4 * CHUNK_SIZE + 8)
  assert.ok(h.server.putBytes - putBefore < total - 2 * 7 * CHUNK_SIZE, 'the second run did not upload everything again')
  assert.equal((await h.journal.load(PLAN)).length, 0, 'journal cleared after the commit')
  const { report, files } = await restoreAll(h, resumed.manifest!)
  assert.equal(report.failures.length, 0)
  assert.deepEqual(files.get('Video/clip-5.mp4'), h.tree.get('Video/clip-5.mp4')!.data)

  // Stopping by hand behaves the same way: stopped right after the first pack
  // of a new file is stored, nothing is saved and the pack is remembered.
  h.tree.set('Video/clip-new.mp4', { data: randomBytes(20 * CHUNK_SIZE), mtime: 99 })
  const ctl = new AbortController()
  const base = h.server.port()
  const stopping: BackupPort = { ...base, putPack: async (...args) => { await base.putPack(...args); ctl.abort() } }
  const snapsBefore = h.server.snaps.size
  const stopped = await run(h, { signal: ctl.signal, port: stopping })
  assert.equal(stopped.record.status, 'stopped')
  assert.equal(h.server.snaps.size, snapsBefore)
  assert.ok((await h.journal.load(PLAN)).length > 0)

  // Stopping after the snapshot is saved (during verification) leaves a saved backup.
  const late = new AbortController()
  const lateStop: BackupPort = { ...base, getPack: async (id) => { late.abort(); return base.getPack(id) } }
  const saved = await run(h, { signal: late.signal, port: lateStop })
  assert.equal(saved.record.status, 'success')
  assert.equal(saved.record.warning, 'stopped after the backup was saved')
  assert.equal(h.server.snaps.size, snapsBefore + 1)
})

test('engine: when packs a snapshot relies on are gone, the files are read again and the commit succeeds', async () => {
  const h = await harness()
  fillTree(h)
  const first = await run(h)
  // Simulate the server losing every pack of the first snapshot that holds a note
  // (as if that snapshot had been deleted from another device meanwhile).
  const notePacks = new Set(first.manifest!.files.filter((f) => f.p.startsWith('Notes/')).flatMap((f) => f.c.map(([pi]) => first.manifest!.packs[pi])))
  for (const id of notePacks) h.server.packs.delete(id)
  h.tree.set('Notes/new.txt', { data: text('fresh'), mtime: 50_000 })
  const out = await run(h)
  assert.equal(out.record.status, 'success', out.record.error)
  const { report, files } = await restoreAll(h, out.manifest!)
  assert.equal(report.failures.length, 0, JSON.stringify(report.failures))
  assert.deepEqual(files.get('Notes/note-7.txt'), h.tree.get('Notes/note-7.txt')!.data)
})

test('engine: an unreadable file keeps its previous version; retention thins history', async () => {
  const h = await harness()
  fillTree(h)
  await run(h, { config: { retention: { kind: 'count', count: 2 } } })
  const original = h.tree.get('Notes/note-1.txt')!.data
  h.tree.set('Notes/note-1.txt', { data: text('new content that cannot be read'), mtime: 77_777 })
  const out = await run(h, { unreadable: new Set(['Notes/note-1.txt']), config: { retention: { kind: 'count', count: 2 } } })
  assert.equal(out.record.status, 'success')
  assert.equal(out.record.skipped, 1)
  assert.match(out.record.skippedList![0].reason, /could not be read/)
  const entry = out.manifest!.files.find((f) => f.p === 'Notes/note-1.txt')!
  assert.equal(entry.k, 1)
  const { files } = await restoreAll(h, out.manifest!)
  assert.deepEqual(files.get('Notes/note-1.txt'), original, 'the last good copy is what restores')

  await run(h, { config: { retention: { kind: 'count', count: 2 } } })
  const third = await run(h, { config: { retention: { kind: 'count', count: 2 } } })
  assert.equal(third.record.pruned, 1)
  assert.equal(h.server.snaps.size, 2)
  const { report } = await restoreAll(h, third.manifest!)
  assert.equal(report.failures.length, 0, 'pruning never removes data the remaining snapshots use')
})

test('verification and restore report damage instead of writing wrong data', async () => {
  const h = await harness()
  fillTree(h)
  const { manifest } = await run(h)
  const target = manifest!.files.find((f) => f.p === 'Photos/big.jpg')!
  const packId = manifest!.packs[target.c[1][0]]
  const pack = h.server.packs.get(packId)!
  pack.bytes[target.c[1][1] + 40] ^= 0x01 // one bit, inside the second chunk

  const port = h.server.port()
  const v = await verifyFiles({ keys: h.keys, manifest: manifest!, files: manifest!.files, getPack: (id) => port.getPack(id) })
  assert.deepEqual(v.failures.map((f) => f.path), ['Photos/big.jpg'])
  assert.equal(v.failures[0].reason, 'its stored data is damaged')
  assert.equal(v.files, manifest!.files.length - 1)

  const { report, files } = await restoreAll(h, manifest!)
  assert.deepEqual(report.failures.map((f) => f.path), ['Photos/big.jpg'])
  assert.equal(files.has('Photos/big.jpg'), false, 'a damaged file is not written')
  assert.deepEqual(files.get('Notes/note-0.txt'), h.tree.get('Notes/note-0.txt')!.data, 'the rest is restored')

  const sample = pickSample(manifest!, new Set(manifest!.packs), () => 0.5)
  assert.ok(sample.length > 0 && sample.length <= 8)
  assert.equal(safeRelativePath('a/../b'), null)
  assert.equal(safeRelativePath('C:/x'), null)
  assert.equal(safeRelativePath('a/b.txt'), 'a/b.txt')
})
