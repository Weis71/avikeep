// services/backup/engine.ts — one backup run, start to finish.
//
//   1. remember what is already stored: every chunk of the previous snapshot,
//      plus whatever an interrupted run uploaded (the journal)
//   2. list the folder
//   3. compare with the previous snapshot: a file with the same path, size and
//      date is unchanged and is not even read
//   4. read new and changed files in 1 MiB chunks; a chunk whose id is already
//      stored is referenced, not uploaded (this is what makes renamed, moved
//      and copied files free); new chunks are encrypted into ~8 MiB packs and
//      uploaded, two at a time
//   5. the ransomware guard looks at the result before anything is saved
//   6. the manifest is encrypted and uploaded, and the snapshot committed; if
//      the server says some packs it relies on are gone, the affected files
//      are read again and the commit retried
//   7. retention thins out old snapshots
//   8. a sample of files is test-restored (verify.ts)
//
// Stopping a run (or losing the tab) keeps what was uploaded: the journal
// records it, and the next run uses it instead of uploading it again. Packs no
// snapshot ever uses are removed by the server after a week.

import { CHUNK_SIZE, chunkId, encryptChunk, encryptManifest, sealSummary, type PlanKeys, decryptManifest } from './crypto'
import { compileExcludes, SYSTEM_EXCLUDES } from './exclude'
import { evaluateGuard, looksEncrypted, sniff } from './guard'
import { PacksMissingError, QuotaExceededError, type BackupPort, type JournalEntry, type JournalPort, type Source, type SourceFile } from './ports'
import { snapshotsToPrune, type RetainInput } from './retention'
import type {
  GuardReport, Manifest, ManifestFile, PlanConfig, RunProgress, RunRecord, RunTrigger, SnapshotSummary,
} from './types'
import { pickSample, verifyFiles } from './verify'

export const PACK_TARGET = 8 * 1024 * 1024
const MAX_UPLOADS_IN_FLIGHT = 2
const MAX_COMMIT_ROUNDS = 3
const MB = 1024 * 1024
const SKIPPED_KEPT = 20

interface Loc {
  packId: string
  off: number
  len: number
}

interface WorkRef extends Loc {
  id: string
}

interface WorkFile {
  p: string
  s: number
  m: number
  refs: WorkRef[]
  g?: string
  k?: 1
}

export interface PreviousSnapshot {
  snapshotId: string
  manifest: Manifest
}

export interface RunContext {
  planId: string
  config: PlanConfig
  keys: PlanKeys
  rootKey: CryptoKey
  port: BackupPort
  journal: JournalPort
  source: Source
  previous: PreviousSnapshot | null
  /** The plan's snapshots before this run, for retention. */
  existing: RetainInput[]
  trigger: RunTrigger
  signal: AbortSignal
  onProgress?: (p: RunProgress) => void
  /** Called when the guard stops the run; resolves with the person's decision. */
  onGuard: (report: GuardReport) => Promise<'keep' | 'discard'>
  now?: () => number
  uuid?: () => string
  random?: () => number
}

export interface RunOutcome {
  record: RunRecord
  /** The new snapshot's manifest, when one was saved (callers cache it for the next run). */
  manifest?: Manifest
}

function abortError(): DOMException {
  return new DOMException('Stopped', 'AbortError')
}

export function isAbort(err: unknown): boolean {
  return (err as { name?: string } | null)?.name === 'AbortError'
}

function messageOf(err: unknown): string {
  if (err instanceof QuotaExceededError) return 'quota'
  if (err instanceof Error && err.message) return err.message
  return String(err)
}

function concat(parts: Uint8Array[], size: number): Uint8Array {
  const out = new Uint8Array(size)
  let o = 0
  for (const p of parts) {
    out.set(p, o)
    o += p.length
  }
  return out
}

/** Collects encrypted chunks into packs and uploads them, at most two at a time. */
class Packer {
  private parts: Uint8Array[] = []
  private size = 0
  private entries: [string, number, number][] = []
  private packId: string
  private readonly inflight = new Set<Promise<void>>()
  private error: unknown = null

  constructor(
    private readonly port: BackupPort,
    private readonly journal: JournalPort,
    private readonly planId: string,
    private readonly uuid: () => string,
    private readonly signal: AbortSignal,
    private readonly onUploaded: (packId: string, bytes: number) => void,
  ) {
    this.packId = uuid()
  }

  check(): void {
    if (this.error) throw this.error
    if (this.signal.aborted) throw abortError()
  }

  async add(id: string, enc: Uint8Array): Promise<Loc> {
    this.check()
    const loc = { packId: this.packId, off: this.size, len: enc.length }
    this.parts.push(enc)
    this.size += enc.length
    this.entries.push([id, loc.off, loc.len])
    if (this.size >= PACK_TARGET) await this.seal()
    return loc
  }

  private async seal(): Promise<void> {
    if (this.size === 0) return
    const bytes = concat(this.parts, this.size)
    const packId = this.packId
    const entries = this.entries
    this.parts = []
    this.size = 0
    this.entries = []
    this.packId = this.uuid()
    while (this.inflight.size >= MAX_UPLOADS_IN_FLIGHT) await Promise.race(this.inflight)
    this.check()
    const task: Promise<void> = (async () => {
      await this.port.putPack(packId, 'data', bytes, this.signal)
      await this.journal.append(this.planId, entries.map(([id, off, len]): JournalEntry => [id, packId, off, len]))
      this.onUploaded(packId, bytes.length)
    })().then(
      () => { this.inflight.delete(task) },
      (err) => {
        this.inflight.delete(task)
        if (!this.error) this.error = err
      },
    )
    this.inflight.add(task)
  }

  /** Uploads what is left and waits for every upload; throws the first failure. */
  async finish(): Promise<void> {
    this.check()
    await this.seal()
    while (this.inflight.size > 0) await Promise.race(this.inflight)
    this.check()
  }

  /** Waits for uploads already started, ignoring their outcome (used when a run ends early). */
  async settle(): Promise<void> {
    while (this.inflight.size > 0) await Promise.race(this.inflight)
  }
}

export async function runBackup(ctx: RunContext): Promise<RunOutcome> {
  const now = ctx.now ?? Date.now
  const uuid = ctx.uuid ?? (() => crypto.randomUUID())
  const { config, keys, port, signal } = ctx
  const startedAt = now()
  const record: RunRecord = {
    id: uuid(), trigger: ctx.trigger, status: 'failed', startedAt: new Date(startedAt).toISOString(), finishedAt: '',
  }
  const progress: RunProgress = {
    phase: 'preparing', scanned: 0, filesTotal: 0, filesDone: 0, bytesTotal: 0, bytesDone: 0, uploadedBytes: 0, currentPath: '', waitingMs: 0,
  }
  let lastEmit = 0
  const emit = (force = false) => {
    const t = now()
    if (!force && t - lastEmit < 100) return
    lastEmit = t
    ctx.onProgress?.({ ...progress })
  }
  const phase = (p: RunProgress['phase']) => {
    progress.phase = p
    progress.currentPath = ''
    emit(true)
  }
  const checkAbort = () => {
    if (signal.aborted) throw abortError()
  }

  const uploadedPacks: string[] = []
  const packer = new Packer(port, ctx.journal, ctx.planId, uuid, signal, (packId, bytes) => {
    uploadedPacks.push(packId)
    progress.uploadedBytes += bytes
    emit()
  })
  let outcomeManifest: Manifest | undefined
  // Once the snapshot is committed the backup exists: nothing after that
  // (retention, verification, being stopped) can turn it into a failed run.
  let saved = false

  try {
    // 1. What is already stored.
    phase('preparing')
    const known = new Map<string, Loc>()
    const prev = ctx.previous?.manifest ?? null
    if (prev) {
      for (const f of prev.files) {
        for (const [pi, off, len, id] of f.c) {
          if (!known.has(id) && prev.packs[pi] !== undefined) known.set(id, { packId: prev.packs[pi], off, len })
        }
      }
    }
    const journal = await ctx.journal.load(ctx.planId)
    if (journal.length > 0) {
      const alive = new Set((await port.listPacks()).filter((p) => p.kind === 'data').map((p) => p.id))
      const keep = journal.filter((e) => alive.has(e[1]))
      for (const [id, packId, off, len] of keep) if (!known.has(id)) known.set(id, { packId, off, len })
      if (keep.length !== journal.length) {
        await ctx.journal.clear(ctx.planId)
        if (keep.length) await ctx.journal.append(ctx.planId, keep)
      }
      if (keep.length) record.resumedChunks = keep.length
    }
    checkAbort()

    // 2. List the folder.
    phase('scanning')
    const exclude = compileExcludes([...(config.skipSystemFiles ? SYSTEM_EXCLUDES : []), ...config.excludes])
    const scan = await ctx.source.scan({
      exclude,
      maxFileBytes: config.maxFileMB > 0 ? config.maxFileMB * MB : 0,
      signal,
      onCount: (n) => {
        progress.scanned = n
        emit()
      },
    })
    progress.scanned = scan.files.length
    checkAbort()

    // 3. Compare with the previous snapshot.
    const prevByPath = new Map<string, ManifestFile>(prev ? prev.files.map((f) => [f.p, f]) : [])
    const toWork = (f: ManifestFile): WorkFile => ({
      p: f.p, s: f.s, m: f.m, g: f.g, ...(f.k ? { k: 1 as const } : {}),
      refs: f.c.map(([pi, off, len, id]) => ({ packId: prev!.packs[pi], off, len, id })),
    })
    const scanned = new Map<string, SourceFile>()
    const unchanged: WorkFile[] = []
    const toRead: { src: SourceFile; prev?: ManifestFile }[] = []
    for (const f of scan.files) {
      scanned.set(f.path, f)
      const p = prevByPath.get(f.path)
      if (p && !p.k && p.s === f.size && p.m === f.mtime && p.c.every(([pi]) => prev!.packs[pi] !== undefined)) {
        unchanged.push(toWork(p))
      } else {
        toRead.push({ src: f, prev: p })
      }
    }
    const removed = prev ? prev.files.filter((f) => !scanned.has(f.p)).map((f) => f.p) : []
    toRead.sort((a, b) => (a.src.path < b.src.path ? -1 : a.src.path > b.src.path ? 1 : 0))

    // 4. Read, deduplicate, encrypt, upload.
    phase('uploading')
    progress.filesTotal = toRead.length
    progress.bytesTotal = toRead.reduce((n, x) => n + x.src.size, 0)
    const skipped = scan.skipped.slice()
    const added: string[] = []
    const changed: string[] = []
    const encrypted: string[] = []
    const fresh: WorkFile[] = []
    const carried: WorkFile[] = []

    const readFile = async (src: SourceFile): Promise<WorkFile> => {
      const blob = await src.open()
      const size = blob.size
      const mtime = typeof blob.lastModified === 'number' ? blob.lastModified : src.mtime
      const refs: WorkRef[] = []
      let cls = sniff(new Uint8Array(0), size)
      for (let off = 0; off < size; off += CHUNK_SIZE) {
        checkAbort()
        const bytes = new Uint8Array(await blob.slice(off, Math.min(size, off + CHUNK_SIZE)).arrayBuffer())
        if (off === 0) cls = sniff(bytes, size)
        const id = await chunkId(keys, bytes)
        let loc = known.get(id)
        if (!loc) {
          loc = await packer.add(id, await encryptChunk(keys, id, bytes))
          known.set(id, loc)
        }
        refs.push({ ...loc, id })
        progress.bytesDone += bytes.length
        emit()
      }
      return { p: src.path, s: size, m: mtime, refs, g: cls }
    }

    for (const item of toRead) {
      checkAbort()
      progress.currentPath = item.src.path
      emit()
      const before = progress.bytesDone
      try {
        const work = await readFile(item.src)
        fresh.push(work)
        ;(item.prev ? changed : added).push(work.p)
        if (looksEncrypted(work.p, work.g as ReturnType<typeof sniff>, item.prev?.g)) encrypted.push(work.p)
      } catch (err) {
        if (isAbort(err) || err instanceof QuotaExceededError) throw err
        packer.check() // an upload failure surfaces here rather than as a skipped file
        progress.bytesDone = before + item.src.size
        const reason = (err as Error)?.name === 'NotFoundError' ? 'deleted while the backup was running' : 'could not be read (in use or changed while reading)'
        skipped.push({ path: item.src.path, reason })
        if (item.prev) carried.push({ ...toWork(item.prev), k: 1 })
      }
      progress.filesDone++
      emit()
    }
    progress.currentPath = ''
    await packer.finish()

    // 5. The ransomware guard.
    const report = evaluateGuard({ previousFiles: prev?.files.length ?? 0, added, changed, removed, encrypted }, config.guard)
    let guardOverride: GuardReport | undefined
    if (report.tripped) {
      phase('guard')
      record.guard = report
      let pinnedPrevious = false
      if (ctx.previous) {
        try {
          await port.updateSnapshot(ctx.previous.snapshotId, { pinned: true })
          pinnedPrevious = true
        } catch { /* best effort: the decision below still protects the history */ }
      }
      if (pinnedPrevious) {
        const p = ctx.existing.find((s) => s.id === ctx.previous!.snapshotId)
        if (p) p.pinned = true
      }
      const decision = await ctx.onGuard(report)
      // Stopping while the guard waits counts as discarding: resuming later
      // would only bring the same suspicious changes back.
      if (decision === 'discard' || signal.aborted) {
        if (uploadedPacks.length) await port.discardPacks(uploadedPacks)
        await ctx.journal.clear(ctx.planId)
        record.status = 'discarded'
        record.finishedAt = new Date(now()).toISOString()
        return { record }
      }
      guardOverride = report
    }

    // 6. Manifest and commit.
    phase('saving')
    const snapshotId = uuid()
    let files = [...unchanged, ...fresh, ...carried]
    let committed: Awaited<ReturnType<BackupPort['commitSnapshot']>> | null = null
    let manifest: Manifest | null = null
    let manifestPackId = ''
    for (let round = 0; !committed; round++) {
      manifest = buildManifest(ctx.planId, snapshotId, config.folderName, scan.dirs, files, now())
      const sealedManifest = await encryptManifest(keys, manifest)
      manifestPackId = uuid()
      await port.putPack(manifestPackId, 'manifest', sealedManifest, signal)
      progress.uploadedBytes += sealedManifest.length
      const summary: SnapshotSummary = {
        v: 1,
        files: manifest.files.length,
        dirs: manifest.dirs.length,
        bytes: manifest.files.reduce((n, f) => n + f.s, 0),
        added: added.length,
        changed: changed.length,
        removed: removed.length,
        unchanged: unchanged.length,
        uploadedBytes: progress.uploadedBytes,
        skipped: skipped.length,
        durationMs: now() - startedAt,
        trigger: ctx.trigger,
        deviceLabel: config.deviceLabel,
        ...(guardOverride ? { guardOverride } : {}),
      }
      try {
        committed = await port.commitSnapshot({
          id: snapshotId,
          manifest_pack_id: manifestPackId,
          pack_ids: manifest.packs,
          summary_enc: await sealSummary(ctx.rootKey, snapshotId, summary),
        })
      } catch (err) {
        if (!(err instanceof PacksMissingError) || round >= MAX_COMMIT_ROUNDS - 1) throw err
        // Data this snapshot relied on is gone from the server (a snapshot was
        // deleted elsewhere meanwhile). Forget it and read the affected files again.
        await port.discardPacks([manifestPackId]).catch(() => 0)
        const missing = new Set(err.missing)
        for (const [id, loc] of known) if (missing.has(loc.packId)) known.delete(id)
        const next: WorkFile[] = []
        for (const f of files) {
          if (!f.refs.some((r) => missing.has(r.packId))) {
            next.push(f)
            continue
          }
          const src = scanned.get(f.p)
          if (!src) {
            skipped.push({ path: f.p, reason: 'its earlier copy is no longer stored' })
            continue
          }
          try {
            next.push(await readFile(src))
          } catch (readErr) {
            if (isAbort(readErr) || readErr instanceof QuotaExceededError) throw readErr
            packer.check()
            skipped.push({ path: f.p, reason: 'could not be read again' })
          }
        }
        await packer.finish()
        files = next
      }
    }
    saved = true
    await ctx.journal.clear(ctx.planId)
    outcomeManifest = manifest!
    // Packs this run uploaded that the snapshot does not use after all (files
    // read again after a missing-pack retry) are freed now rather than in a week.
    const used = new Set(manifest!.packs)
    const unused = uploadedPacks.filter((id) => !used.has(id))
    if (unused.length) await port.discardPacks(unused).catch(() => 0)

    record.snapshotId = committed.id
    record.files = manifest!.files.length
    record.bytes = manifest!.files.reduce((n, f) => n + f.s, 0)
    record.added = added.length
    record.changed = changed.length
    record.removed = removed.length
    record.unchanged = unchanged.length
    record.uploadedBytes = progress.uploadedBytes
    record.skipped = skipped.length
    if (skipped.length) record.skippedList = skipped.slice(0, SKIPPED_KEPT)

    // 7. Retention.
    phase('cleaning')
    const all: RetainInput[] = [
      ...ctx.existing,
      {
        id: committed.id,
        createdAt: Date.parse(committed.created_at),
        pinned: committed.pinned,
        lockedUntil: committed.locked_until ? Date.parse(committed.locked_until) : null,
      },
    ]
    const drop = snapshotsToPrune(all, config.retention, now())
    if (drop.length) {
      const res = await port.deleteSnapshots(drop)
      record.pruned = res.deleted.length
      record.freedBytes = res.freed_bytes
    }

    // 8. Test-restore a sample.
    if (config.verifyAfterRun) {
      phase('verifying')
      const sample = pickSample(manifest!, new Set(uploadedPacks), ctx.random)
      const outcome = await verifyFiles({ keys, manifest: manifest!, files: sample, getPack: (id) => port.getPack(id, signal), signal })
      // The stored file list itself must open too: it is what every restore starts from.
      try {
        const stored = await decryptManifest(keys, committed.id, await port.getPack(manifestPackId, signal))
        if (stored.files.length !== manifest!.files.length) outcome.failures.push({ path: '', reason: 'the stored file list does not match' })
      } catch (err) {
        if (isAbort(err)) throw err
        outcome.failures.push({ path: '', reason: 'the stored file list could not be opened' })
      }
      record.verify = { at: new Date(now()).toISOString(), snapshotId: committed.id, scope: 'sample', ...outcome }
    }
    record.status = 'success'
  } catch (err) {
    await packer.settle()
    if (saved) {
      record.status = 'success'
      record.warning = isAbort(err) ? 'stopped after the backup was saved' : messageOf(err)
    } else if (isAbort(err)) {
      record.status = 'stopped'
    } else {
      record.status = 'failed'
      record.error = messageOf(err)
    }
  }
  record.finishedAt = new Date(now()).toISOString()
  return { record, ...(outcomeManifest ? { manifest: outcomeManifest } : {}) }
}

/** Turns the run's working list into the stored manifest (packs by index). */
export function buildManifest(
  planId: string, snapshotId: string, folderName: string, dirs: string[], files: WorkFile[], at: number,
): Manifest {
  const packs: string[] = []
  const index = new Map<string, number>()
  const sorted = files.slice().sort((a, b) => (a.p < b.p ? -1 : a.p > b.p ? 1 : 0))
  const out: ManifestFile[] = sorted.map((f) => ({
    p: f.p,
    s: f.s,
    m: f.m,
    c: f.refs.map((r) => {
      let i = index.get(r.packId)
      if (i === undefined) {
        i = packs.length
        index.set(r.packId, i)
        packs.push(r.packId)
      }
      return [i, r.off, r.len, r.id]
    }),
    ...(f.g ? { g: f.g } : {}),
    ...(f.k ? { k: 1 as const } : {}),
  }))
  return {
    v: 1, planId, snapshotId, createdAt: new Date(at).toISOString(), folderName,
    packs, dirs: dirs.slice().sort(), files: out,
  }
}
