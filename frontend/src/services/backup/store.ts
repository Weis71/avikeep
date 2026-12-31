// services/backup/store.ts — AVIkeep Backup's state, outside React.
//
// Like the import and AI stores, it lives outside React so a run keeps going
// while the person moves around the app. BackupRunner attaches it once signed
// in; from then on it:
//
//   - keeps the plan list (decrypting settings and history in the browser),
//   - runs the scheduler: every 30 seconds, and whenever the tab becomes
//     visible, plans of THIS device that are due start on their own,
//   - runs backups, at most one per plan across every tab of this browser
//     (Web Locks), and holds a run at the ransomware guard until the person
//     decides,
//   - restores and verifies snapshots.
//
// Requests are paced (services/gate.ts) below the server's
// limit so a long backup never starves the rest of the app.

import { backupApi } from '../../api/backups'
import { refusalOf } from '../../utils/refusal'
import { RateGate, paced, rateLimitDelayMs } from '../gate'
import {
  decryptManifest, deriveBackupRootKey, newPlanKey, openConfig, openPlanKey, openState, openSummary, planKeysFrom,
  sealConfig, sealPlanKey, sealState, type PlanKeys,
} from './crypto'
import { isAbort, runBackup } from './engine'
import { lastSettledRun, planHealth, retryDelayMs, type FolderAccess, type HealthKind } from './health'
import {
  canKeepFolders, deviceId, deviceLabel, directorySource, fileListSource, folderPermission, forgetFolder, idbJournal,
  loadFolder, requestFolderPermission, saveFolder,
} from './local'
import { PacksMissingError, QuotaExceededError, type BackupPort, type Source } from './ports'
import { restoreFiles, type RestoreReport, type RestoreSink } from './restore'
import { dueState, nextRun } from './schedule'
import {
  RUN_HISTORY, type BackupPlanWire, type BackupSnapshotWire, type GuardReport, type Manifest, type ManifestFile, type PlanConfig,
  type PlanState, type RunProgress, type RunRecord, type RunTrigger, type SnapshotSummary, type VerifyResult,
} from './types'
import { verifyFiles } from './verify'
import { registerBackupStopper } from './lifecycle'

export interface PlanView {
  id: string
  wire: BackupPlanWire
  config: PlanConfig | null
  state: PlanState
  onThisDevice: boolean
  folder: FolderAccess
  health: HealthKind
  nextRunAt: number | null
  lastSnapshotAt: number | null
}

export interface ActiveRun {
  planId: string
  trigger: RunTrigger
  startedAt: number
  progress: RunProgress
  guard: GuardReport | null
  stopping: boolean
}

export interface SnapshotView {
  id: string
  wire: BackupSnapshotWire
  createdAt: number
  summary: SnapshotSummary | null
  pinned: boolean
  lockedUntil: number | null
}

export interface TaskState {
  kind: 'restore' | 'verify'
  planId: string
  snapshotId: string
  done: number
  total: number
  currentPath: string
  finished: boolean
  restore?: RestoreReport & { target: string }
  verify?: VerifyResult
  error?: string
}

export interface FileVersion {
  snapshotId: string
  createdAt: number
  file: ManifestFile
  manifest: Manifest
}

export interface BackupState {
  status: 'idle' | 'loading' | 'ready' | 'error'
  error: string | null
  plans: PlanView[]
  storedBytes: number
  runs: Record<string, ActiveRun>
  snapshots: Record<string, SnapshotView[]>
  task: TaskState | null
  lastFinished: { planId: string; record: RunRecord; seq: number } | null
  rateLimitedUntil: number
  canKeepFolders: boolean
  /** The plan whose ransomware-guard question is on screen, if any. */
  guardPrompt: string | null
}

export class BackupLockedError extends Error {
  constructor(readonly lockedUntil: string) {
    super('locked')
    this.name = 'BackupLockedError'
  }
}

export class PlanChangedError extends Error {
  constructor() {
    super('changed elsewhere')
    this.name = 'PlanChangedError'
  }
}

const TICK_MS = 30_000
const EMPTY_STATE: PlanState = { v: 1, runs: [] }
const MANIFEST_CACHE = 6

function emptyState(): BackupState {
  return {
    status: 'idle', error: null, plans: [], storedBytes: 0, runs: {}, snapshots: {}, task: null,
    lastFinished: null, rateLimitedUntil: 0, canKeepFolders: canKeepFolders(), guardPrompt: null,
  }
}

/** What `runErrorText` puts into words. */
function errorMessage(err: unknown): string {
  const { status, code, message } = refusalOf(err)
  if (status === 0) return 'network'
  if (status > 0) return code === 'QUOTA_EXCEEDED' ? 'quota' : code === 'DISK_FULL' ? 'disk' : message || `HTTP ${status}`
  return err instanceof Error ? err.message : String(err)
}

const isStopped = (err: unknown) => (err as { code?: string } | null)?.code === 'ERR_CANCELED'

/** A transient failure worth one more try (the call is idempotent). */
const isTransient = (err: unknown) => !isStopped(err) && [0, 502, 503, 504].includes(refusalOf(err).status)

export class BackupStore {
  private state: BackupState = emptyState()
  private readonly listeners = new Set<() => void>()
  private getAccountKey: (() => Uint8Array | null) | null = null
  private root: { master: Uint8Array; key: Promise<CryptoKey> } | null = null
  private readonly planKeys = new Map<string, Promise<PlanKeys>>()
  private readonly manifests = new Map<string, Manifest>()
  private readonly controllers = new Map<string, AbortController>()
  private readonly guardResolvers = new Map<string, (d: 'keep' | 'discard') => void>()
  private timer: ReturnType<typeof setInterval> | null = null
  private ticking = false
  private seq = 0
  private readonly gate = new RateGate(2.5)
  private readonly downloadGate = new RateGate(8)
  private readonly onVisible = () => {
    if (document.visibilityState === 'visible') void this.refresh().then(() => this.tick())
  }

  // ── Subscription ────────────────────────────────────────────────────────────

  subscribe = (listener: () => void): (() => void) => {
    this.listeners.add(listener)
    return () => this.listeners.delete(listener)
  }

  getSnapshot = (): BackupState => this.state

  private set(patch: Partial<BackupState>): void {
    this.state = { ...this.state, ...patch }
    for (const l of this.listeners) l()
  }

  // ── Lifecycle ───────────────────────────────────────────────────────────────

  /**
   * Starts the store for a signed-in, unlocked session. Called from the
   * Dashboard (after every sign-in gate has passed) and idempotent: moving to
   * another page does not stop a running backup; only the session ending does
   * (lifecycle.ts › stopBackups).
   */
  attach(getAccountKey: () => Uint8Array | null): void {
    this.getAccountKey = getAccountKey
    registerBackupStopper(() => this.detach())
    if (this.timer) return
    void this.refresh().then(() => this.tick())
    this.timer = setInterval(() => void this.tick(), TICK_MS)
    document.addEventListener('visibilitychange', this.onVisible)
  }

  detach(): void {
    if (this.timer) clearInterval(this.timer)
    this.timer = null
    document.removeEventListener('visibilitychange', this.onVisible)
    for (const c of this.controllers.values()) c.abort()
    for (const r of this.guardResolvers.values()) r('discard')
    this.controllers.clear()
    this.guardResolvers.clear()
    this.planKeys.clear()
    this.manifests.clear()
    this.root = null
    this.getAccountKey = null
    this.state = emptyState()
    for (const l of this.listeners) l()
  }

  // ── Keys ────────────────────────────────────────────────────────────────────

  private rootKey(): Promise<CryptoKey> {
    const master = this.getAccountKey?.()
    if (!master) return Promise.reject(new Error('locked'))
    if (!this.root || this.root.master !== master) {
      this.root = { master, key: deriveBackupRootKey(master) }
      this.planKeys.clear()
    }
    return this.root.key
  }

  private keysFor(plan: { id: string; key_enc: string }): Promise<PlanKeys> {
    let p = this.planKeys.get(plan.id)
    if (!p) {
      p = this.rootKey().then(async (root) => planKeysFrom(plan.id, await openPlanKey(root, plan.id, plan.key_enc)))
      p.catch(() => this.planKeys.delete(plan.id))
      this.planKeys.set(plan.id, p)
    }
    return p
  }

  // ── Plans ───────────────────────────────────────────────────────────────────

  async refresh(): Promise<void> {
    if (!this.getAccountKey?.()) return
    if (this.state.status === 'idle') this.set({ status: 'loading' })
    try {
      const { data } = await paced(this.gate, () => backupApi.listPlans())
      const root = await this.rootKey()
      const me = deviceId()
      const plans: PlanView[] = []
      for (const wire of data.plans) {
        let config: PlanConfig | null = null
        let state: PlanState = EMPTY_STATE
        try { config = await openConfig(root, wire.id, wire.config_enc) } catch { /* shown as unreadable */ }
        if (wire.state_enc) {
          try { state = await openState(root, wire.id, wire.state_enc) } catch { /* history unreadable: start over */ }
        }
        const onThisDevice = !!config && config.deviceId === me
        let folder: FolderAccess = 'other-device'
        if (onThisDevice) {
          const handle = await loadFolder(wire.id)
          folder = handle ? await folderPermission(handle) : 'missing'
        }
        plans.push(this.view(wire, config, state, onThisDevice, folder))
      }
      this.set({ status: 'ready', error: null, plans, storedBytes: data.stored_bytes })
    } catch (err) {
      this.set({ status: this.state.plans.length ? 'ready' : 'error', error: errorMessage(err) })
    }
  }

  private view(wire: BackupPlanWire, config: PlanConfig | null, state: PlanState, onThisDevice: boolean, folder: FolderAccess): PlanView {
    const now = Date.now()
    const lastSnapshotAt = wire.last_snapshot_at ? Date.parse(wire.last_snapshot_at) : null
    const run = this.state.runs[wire.id]
    const health = planHealth({ config, state, lastSnapshotAt, folder, running: !!run, guardWaiting: !!run?.guard }, now)
    let nextRunAt: number | null = null
    if (config && onThisDevice && !config.paused) {
      const next = nextRun(config.schedule, new Date(now), lastSettledRun(state))
      nextRunAt = next ? next.getTime() : null
    }
    return { id: wire.id, wire, config, state, onThisDevice, folder, health, nextRunAt, lastSnapshotAt }
  }

  /** Re-derives health after a run starts, stops or waits. */
  private recompute(): void {
    this.set({ plans: this.state.plans.map((p) => this.view(p.wire, p.config, p.state, p.onThisDevice, p.folder)) })
  }

  plan(id: string): PlanView | undefined {
    return this.state.plans.find((p) => p.id === id)
  }

  async createPlan(input: {
    config: Omit<PlanConfig, 'v' | 'deviceId' | 'deviceLabel' | 'createdAt'>
    folder: FileSystemDirectoryHandle | null
    lockDays: number
  }): Promise<string> {
    const root = await this.rootKey()
    const id = crypto.randomUUID()
    const config: PlanConfig = {
      ...input.config, v: 1, deviceId: deviceId(), deviceLabel: deviceLabel(), createdAt: new Date().toISOString(),
    }
    const planKey = newPlanKey()
    await paced(this.gate, async () => backupApi.createPlan({
      id,
      key_enc: await sealPlanKey(root, id, planKey),
      config_enc: await sealConfig(root, id, config),
      lock_days: input.lockDays,
    }))
    planKey.fill(0)
    if (input.folder) await saveFolder(id, input.folder)
    await this.refresh()
    return id
  }

  async updateConfig(planId: string, patch: Partial<PlanConfig>): Promise<void> {
    const p = this.plan(planId)
    if (!p?.config) throw new Error('unreadable')
    const root = await this.rootKey()
    const config: PlanConfig = { ...p.config, ...patch, v: 1 }
    try {
      await paced(this.gate, async () => backupApi.updatePlan(planId, {
        config_enc: await sealConfig(root, planId, config), revision: p.wire.revision,
      }))
    } catch (err) {
      if (refusalOf(err).code === 'REVISION_CONFLICT') {
        await this.refresh()
        throw new PlanChangedError()
      }
      throw err
    }
    await this.refresh()
  }

  async setLockDays(planId: string, days: number): Promise<void> {
    await paced(this.gate, () => backupApi.updatePlan(planId, { lock_days: days }))
    await this.refresh()
  }

  /** Makes this device the plan's device, backing up `handle` from now on. */
  async useFolder(planId: string, handle: FileSystemDirectoryHandle): Promise<void> {
    await saveFolder(planId, handle)
    await this.updateConfig(planId, { deviceId: deviceId(), deviceLabel: deviceLabel(), folderName: handle.name })
  }

  /** Asks for access to the kept folder again. Call from a click. */
  async allowAccess(planId: string): Promise<boolean> {
    const handle = await loadFolder(planId)
    if (!handle) return false
    const ok = await requestFolderPermission(handle)
    await this.refresh()
    return ok
  }

  async deletePlan(planId: string): Promise<number> {
    try {
      const { data } = await paced(this.gate, () => backupApi.deletePlan(planId))
      await forgetFolder(planId).catch(() => undefined)
      this.planKeys.delete(planId)
      const snapshots = { ...this.state.snapshots }
      delete snapshots[planId]
      this.set({ snapshots })
      await this.refresh()
      return data.freed_bytes
    } catch (err) {
      const { code, data } = refusalOf(err)
      if (code === 'BACKUP_LOCKED') throw new BackupLockedError(String(data.locked_until ?? ''))
      throw err
    }
  }

  // ── The server, paced, for the engine ──────────────────────────────────────

  private noteWait = (ms: number) => this.set({ rateLimitedUntil: Date.now() + ms })

  private port(planId: string): BackupPort {
    const call = <T>(fn: () => Promise<T>, signal?: AbortSignal) =>
      paced(this.gate, fn, { signal, onWait: this.noteWait, maxRateLimitWaits: 10 })
    const mapped = async <T>(fn: () => Promise<T>): Promise<T> => {
      try {
        return await fn()
      } catch (err) {
        if (rateLimitDelayMs(err) !== null) throw err // paced() waits these out
        if (isStopped(err)) throw new DOMException('Stopped', 'AbortError')
        const { status, code, data } = refusalOf(err)
        if (code === 'QUOTA_EXCEEDED') throw new QuotaExceededError()
        if (code === 'PACKS_MISSING') throw new PacksMissingError((data.missing as string[] | undefined) ?? [])
        throw status < 0 ? err : new Error(errorMessage(err))
      }
    }
    return {
      putPack: async (packId, kind, bytes, signal) => {
        // A pack upload is idempotent (same id, same bytes), so a dropped
        // connection is retried twice, visibly slower, before the run fails.
        for (let attempt = 0; ; attempt++) {
          try {
            await call(() => backupApi.putPack(planId, packId, kind, bytes, signal), signal)
            return
          } catch (err) {
            if (attempt < 2 && isTransient(err) && !signal?.aborted) {
              await new Promise((r) => setTimeout(r, attempt === 0 ? 2000 : 6000))
              continue
            }
            await mapped(() => Promise.reject(err))
          }
        }
      },
      getPack: (packId, signal) => mapped(() =>
        paced(this.downloadGate, () => backupApi.getPack(planId, packId, signal), { signal, onWait: this.noteWait })),
      listPacks: () => mapped(() => call(() => backupApi.listPacks(planId)).then((r) => r.data.packs)),
      discardPacks: (ids) => mapped(() => call(() => backupApi.discardPacks(planId, ids)).then((r) => r.data.freed_bytes)),
      commitSnapshot: (body) => mapped(() => call(() => backupApi.commitSnapshot(planId, body)).then((r) => r.data.snapshot)),
      deleteSnapshots: (ids) => mapped(() => call(() => backupApi.deleteSnapshots(planId, ids)).then((r) => r.data)),
      updateSnapshot: (id, body) => mapped(() => call(() => backupApi.updateSnapshot(planId, id, body)).then((r) => r.data.snapshot)),
    }
  }

  // ── Runs ────────────────────────────────────────────────────────────────────

  private async tick(): Promise<void> {
    if (this.ticking || !this.getAccountKey?.() || this.state.status !== 'ready') return
    this.ticking = true
    try {
      const now = new Date()
      for (const p of this.state.plans) {
        if (!p.config || !p.onThisDevice || p.config.paused || this.state.runs[p.id]) continue
        if (p.folder !== 'granted') continue // the plan shows "needs access"; a click fixes it
        const lastAttempt = p.state.runs[0] ? new Date(p.state.runs[0].startedAt) : null
        if (lastAttempt && now.getTime() - lastAttempt.getTime() < retryDelayMs(p.state)) continue
        const due = dueState(p.config.schedule, now, lastSettledRun(p.state), new Date(p.config.createdAt))
        if (!due.due) continue
        void this.start(p.id, due.catchUp ? 'catchup' : 'schedule')
      }
    } finally {
      this.ticking = false
    }
  }

  /**
   * Starts a backup now. `files` is the folder picked by hand where folders
   * cannot be kept. 'busy' means another tab of this browser is running it.
   */
  runNow(planId: string, files?: File[]): Promise<'done' | 'busy'> {
    return this.start(planId, 'manual', files)
  }

  private async start(planId: string, trigger: RunTrigger, files?: File[]): Promise<'done' | 'busy'> {
    if (this.state.runs[planId]) return 'busy'
    let ran = false
    const exec = async () => {
      if (this.state.runs[planId]) return
      ran = true
      const controller = new AbortController()
      this.controllers.set(planId, controller)
      const progress: RunProgress = {
        phase: 'preparing', scanned: 0, filesTotal: 0, filesDone: 0, bytesTotal: 0, bytesDone: 0, uploadedBytes: 0, currentPath: '', waitingMs: 0,
      }
      const startedAt = Date.now()
      this.set({ runs: { ...this.state.runs, [planId]: { planId, trigger, startedAt, progress, guard: null, stopping: false } } })
      this.recompute()
      let record: RunRecord | null = null
      try {
        record = await this.execute(planId, trigger, controller, files)
      } catch (err) {
        const message = isAbort(err) ? '' : errorMessage(err)
        record = {
          id: crypto.randomUUID(), trigger, status: isAbort(err) ? 'stopped' : 'failed',
          startedAt: new Date(startedAt).toISOString(),
          finishedAt: new Date().toISOString(), ...(message ? { error: message } : {}),
        }
      } finally {
        this.controllers.delete(planId)
        this.guardResolvers.delete(planId)
        const runs = { ...this.state.runs }
        delete runs[planId]
        this.set({ runs })
      }
      try {
        await this.appendRun(planId, record)
      } catch { /* the history could not be saved; the backup itself is unaffected */ }
      this.set({ lastFinished: { planId, record, seq: ++this.seq } })
      await this.refresh()
      if (this.state.snapshots[planId]) await this.loadSnapshots(planId).catch(() => undefined)
    }
    const locks = (navigator as Navigator & { locks?: LockManager }).locks
    if (locks?.request) {
      await locks.request(`avikeep-backup:${planId}`, { ifAvailable: true }, async (lock) => {
        if (lock) await exec()
      })
    } else {
      await exec()
    }
    return ran ? 'done' : 'busy'
  }

  private async execute(planId: string, trigger: RunTrigger, controller: AbortController, files?: File[]): Promise<RunRecord> {
    const p = this.plan(planId)
    if (!p?.config) throw new Error('unreadable')
    let source: Source
    if (files) {
      source = fileListSource(files)
    } else {
      const handle = await loadFolder(planId)
      if (!handle) throw new Error('folder')
      if ((await folderPermission(handle)) !== 'granted') throw new Error('access')
      source = directorySource(handle)
    }
    const root = await this.rootKey()
    const keys = await this.keysFor(p.wire)
    const snaps = await this.loadSnapshots(planId)
    const latest = snaps[0]
    const previous = latest ? { snapshotId: latest.id, manifest: await this.openManifest(planId, latest.id) } : null
    const outcome = await runBackup({
      planId,
      config: p.config,
      keys,
      rootKey: root,
      port: this.port(planId),
      journal: idbJournal,
      source,
      previous,
      existing: snaps.map((s) => ({ id: s.id, createdAt: s.createdAt, pinned: s.pinned, lockedUntil: s.lockedUntil })),
      trigger,
      signal: controller.signal,
      onProgress: (progress) => {
        const run = this.state.runs[planId]
        if (run) this.set({ runs: { ...this.state.runs, [planId]: { ...run, progress } } })
      },
      onGuard: (report) => new Promise((resolve) => {
        this.guardResolvers.set(planId, resolve)
        const run = this.state.runs[planId]
        if (run) this.set({ runs: { ...this.state.runs, [planId]: { ...run, guard: report } }, guardPrompt: planId })
        this.recompute()
      }),
    })
    if (outcome.manifest && outcome.record.snapshotId) this.remember(outcome.record.snapshotId, outcome.manifest)
    return outcome.record
  }

  stop(planId: string): void {
    const run = this.state.runs[planId]
    if (!run) return
    this.set({
      runs: { ...this.state.runs, [planId]: { ...run, stopping: true } },
      guardPrompt: this.state.guardPrompt === planId ? null : this.state.guardPrompt,
    })
    this.controllers.get(planId)?.abort()
    this.guardResolvers.get(planId)?.('discard')
  }

  resolveGuard(planId: string, decision: 'keep' | 'discard'): void {
    const resolve = this.guardResolvers.get(planId)
    if (!resolve) return
    this.guardResolvers.delete(planId)
    const run = this.state.runs[planId]
    if (run) this.set({ runs: { ...this.state.runs, [planId]: { ...run, guard: null } }, guardPrompt: null })
    resolve(decision)
    this.recompute()
  }

  /** Shows the guard's question again for a run that is waiting on it. */
  openGuard(planId: string): void {
    if (this.state.runs[planId]?.guard) this.set({ guardPrompt: planId })
  }

  /** Hides the question without answering it: the run keeps waiting. */
  closeGuard(): void {
    this.set({ guardPrompt: null })
  }

  private async appendRun(planId: string, record: RunRecord, verify?: VerifyResult): Promise<void> {
    const root = await this.rootKey()
    // Read the newest history first: another tab may have added to it.
    const { data } = await paced(this.gate, () => backupApi.listPlans())
    const wire = data.plans.find((w) => w.id === planId)
    if (!wire) return
    let state: PlanState = { v: 1, runs: [] }
    if (wire.state_enc) {
      try { state = await openState(root, planId, wire.state_enc) } catch { /* unreadable: start over */ }
    }
    const runs = record.id && !state.runs.some((r) => r.id === record.id) ? [record, ...state.runs] : state.runs
    const next: PlanState = {
      v: 1,
      runs: runs.slice(0, RUN_HISTORY),
      lastVerify: verify ?? record.verify ?? state.lastVerify,
    }
    await paced(this.gate, async () => backupApi.updatePlan(planId, { state_enc: await sealState(root, planId, next) }))
  }

  // ── Snapshots ───────────────────────────────────────────────────────────────

  async loadSnapshots(planId: string): Promise<SnapshotView[]> {
    const root = await this.rootKey()
    const { data } = await paced(this.gate, () => backupApi.listSnapshots(planId))
    const views: SnapshotView[] = []
    for (const s of data.snapshots) {
      let summary: SnapshotSummary | null = null
      try { summary = await openSummary(root, s.id, s.summary_enc) } catch { /* shown without figures */ }
      views.push({
        id: s.id, wire: s, createdAt: Date.parse(s.created_at), summary, pinned: s.pinned,
        lockedUntil: s.locked_until ? Date.parse(s.locked_until) : null,
      })
    }
    this.set({ snapshots: { ...this.state.snapshots, [planId]: views } })
    return views
  }

  async setPinned(planId: string, snapshotId: string, pinned: boolean): Promise<void> {
    await paced(this.gate, () => backupApi.updateSnapshot(planId, snapshotId, { pinned }))
    await this.loadSnapshots(planId)
  }

  async extendLock(planId: string, snapshotId: string, days: number): Promise<void> {
    await paced(this.gate, () => backupApi.updateSnapshot(planId, snapshotId, { lock_days: days }))
    await this.loadSnapshots(planId)
    await this.refresh()
  }

  async deleteSnapshots(planId: string, ids: string[]): Promise<{ deleted: number; locked: number; freed: number }> {
    const { data } = await paced(this.gate, () => backupApi.deleteSnapshots(planId, ids))
    for (const id of data.deleted) this.manifests.delete(id)
    await this.loadSnapshots(planId)
    await this.refresh()
    return { deleted: data.deleted.length, locked: data.locked.length, freed: data.freed_bytes }
  }

  private remember(snapshotId: string, manifest: Manifest): void {
    this.manifests.delete(snapshotId)
    this.manifests.set(snapshotId, manifest)
    while (this.manifests.size > MANIFEST_CACHE) this.manifests.delete(this.manifests.keys().next().value as string)
  }

  async openManifest(planId: string, snapshotId: string): Promise<Manifest> {
    const hit = this.manifests.get(snapshotId)
    if (hit) {
      this.remember(snapshotId, hit)
      return hit
    }
    const p = this.plan(planId)
    if (!p) throw new Error('unknown plan')
    const snap = (this.state.snapshots[planId] ?? (await this.loadSnapshots(planId))).find((s) => s.id === snapshotId)
    if (!snap) throw new Error('unknown snapshot')
    const keys = await this.keysFor(p.wire)
    const bytes = await paced(this.downloadGate, () => backupApi.getPack(planId, snap.wire.manifest_pack_id), { onWait: this.noteWait })
    const manifest = await decryptManifest(keys, snapshotId, bytes)
    this.remember(snapshotId, manifest)
    return manifest
  }

  /** Every version of one file, newest first (consecutive identical versions collapsed). */
  async fileHistory(planId: string, path: string, limit = 40): Promise<FileVersion[]> {
    const snaps = this.state.snapshots[planId] ?? (await this.loadSnapshots(planId))
    const out: FileVersion[] = []
    for (const s of snaps.slice(0, limit)) {
      const manifest = await this.openManifest(planId, s.id)
      const file = manifest.files.find((f) => f.p === path)
      if (!file) continue
      const prev = out[out.length - 1]
      const same = prev && prev.file.s === file.s && prev.file.c.length === file.c.length && prev.file.c.every((c, i) => c[3] === file.c[i][3])
      if (same) continue
      out.push({ snapshotId: s.id, createdAt: s.createdAt, file, manifest })
    }
    return out
  }

  private packGetter(planId: string, signal: AbortSignal) {
    return (packId: string) => paced(this.downloadGate, () => backupApi.getPack(planId, packId, signal), { signal, onWait: this.noteWait })
  }

  private taskController: AbortController | null = null

  /** Restores files of a snapshot into `sink` (see local.ts for the targets). */
  async restore(planId: string, snapshotId: string, manifest: Manifest, files: ManifestFile[], sink: RestoreSink, target: string, opts: { dirs?: string[]; stripPrefix?: string } = {}): Promise<RestoreReport> {
    const p = this.plan(planId)
    if (!p) throw new Error('unknown plan')
    const keys = await this.keysFor(p.wire)
    const controller = new AbortController()
    this.taskController = controller
    const total = files.reduce((n, f) => n + f.s, 0)
    this.set({ task: { kind: 'restore', planId, snapshotId, done: 0, total, currentPath: '', finished: false } })
    try {
      const report = await restoreFiles({
        keys, manifest, files, dirs: opts.dirs, stripPrefix: opts.stripPrefix,
        getPack: this.packGetter(planId, controller.signal), sink, signal: controller.signal,
        onProgress: (pr) => {
          const t = this.state.task
          if (t) this.set({ task: { ...t, done: pr.bytesDone, currentPath: pr.currentPath } })
        },
      })
      this.set({ task: { kind: 'restore', planId, snapshotId, done: total, total, currentPath: '', finished: true, restore: { ...report, target } } })
      return report
    } catch (err) {
      this.set({ task: { kind: 'restore', planId, snapshotId, done: 0, total, currentPath: '', finished: true, error: isAbort(err) ? 'stopped' : errorMessage(err) } })
      throw err
    } finally {
      this.taskController = null
    }
  }

  /** Test-restores every file of a snapshot, and records the result in the plan's history. */
  async verifySnapshot(planId: string, snapshotId: string): Promise<VerifyResult> {
    const p = this.plan(planId)
    if (!p) throw new Error('unknown plan')
    const keys = await this.keysFor(p.wire)
    const controller = new AbortController()
    this.taskController = controller
    this.set({ task: { kind: 'verify', planId, snapshotId, done: 0, total: 1, currentPath: '', finished: false } })
    try {
      const manifest = await this.openManifest(planId, snapshotId)
      const outcome = await verifyFiles({
        keys, manifest, files: manifest.files, getPack: this.packGetter(planId, controller.signal), signal: controller.signal,
        onProgress: (done, total) => {
          const t = this.state.task
          if (t) this.set({ task: { ...t, done, total } })
        },
      })
      const result: VerifyResult = { at: new Date().toISOString(), snapshotId, scope: 'full', ...outcome }
      this.set({ task: { kind: 'verify', planId, snapshotId, done: 1, total: 1, currentPath: '', finished: true, verify: result } })
      // Recorded as the plan's latest verification (no run is added to the history).
      await this.appendRun(planId, { id: '', trigger: 'manual', status: 'success', startedAt: '', finishedAt: '' }, result).catch(() => undefined)
      await this.refresh()
      return result
    } catch (err) {
      this.set({ task: { kind: 'verify', planId, snapshotId, done: 0, total: 1, currentPath: '', finished: true, error: isAbort(err) ? 'stopped' : errorMessage(err) } })
      throw err
    } finally {
      this.taskController = null
    }
  }

  stopTask(): void {
    this.taskController?.abort()
  }

  clearTask(): void {
    if (this.state.task?.finished) this.set({ task: null })
  }
}

export const backupStore = new BackupStore()
