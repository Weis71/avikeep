import { inUseWhile } from '../../utils/inUse'
import { onLeaving } from '../../utils/leaving'
import { refusalOf, type Refusal } from '../../utils/refusal'
import { filesChanged } from '../fileChanges'
import type { Target } from '../transfers'
import { runImport, type ImportDeps } from './engine'
import { buildPlan } from './plan'
import { folderFromFiles, type PickedFile } from './sources/folder'
import type { ImportEvent, ImportPlan, ImportSummary, ScannedSource } from './types'

// The one import under way. It lives outside of React: whoever closes the window
// and goes to another page finds it at work when they come back. Loading the page
// anew ends it, and the browser asks first.

export type Phase = 'idle' | 'scanning' | 'review' | 'running' | 'done'

export interface ActiveFile { index: number; name: string; size: number; loadedBytes: number }

export interface ImportState {
  phase: Phase
  /** What the source is called. */
  label: string
  /** Why it could not be read. */
  scanError: Refusal | null
  plan: ImportPlan | null

  /** Where it goes: into a new folder there, or straight into it. */
  target: Target
  intoNewFolder: boolean
  rootName: string

  startedAt: number
  doneFiles: number
  failedFiles: number
  alreadyThere: number
  /** Bytes that were sent, for the speed. */
  doneBytes: number
  /** Bytes that are dealt with in any way, for the bar. */
  settledBytes: number
  active: ActiveFile[]

  /** How it ended. After "Import the rest", of all runs together. */
  summary: ImportSummary | null
}

const NOWHERE: Target = { space: '', folder: null, name: '' }

const initial = (): ImportState => ({
  phase: 'idle', label: '', scanError: null, plan: null, target: NOWHERE, intoNewFolder: true, rootName: '',
  startedAt: 0, doneFiles: 0, failedFiles: 0, alreadyThere: 0, doneBytes: 0, settledBytes: 0, active: [], summary: null,
})

/** The day as the person's calendar has it. */
function today(): string {
  const now = new Date()
  const two = (n: number) => String(n).padStart(2, '0')
  return `${now.getFullYear()}-${two(now.getMonth() + 1)}-${two(now.getDate())}`
}

export interface ScanOptions {
  target: Target
  /** The largest file the server takes. */
  largest: number
  /** What several things dropped together are called. */
  unnamed: string
}

type Deps = ImportDeps & { forget?(): void }

export interface StartOptions {
  /** For tests. */
  deps?: Deps
  onFinished?: (summary: ImportSummary) => void
}

export class ImportStore {
  private state = initial()
  private readonly listeners = new Set<() => void>()
  private scanned: ScannedSource | null = null
  private deps: Deps | null = null
  private abort: AbortController | null = null
  /** A slow read that ends after somebody has moved on counts for nothing. */
  private round = 0

  subscribe = (listener: () => void): (() => void) => {
    this.listeners.add(listener)
    return () => { this.listeners.delete(listener) }
  }

  getState = (): ImportState => this.state

  private set(change: Partial<ImportState>): void {
    this.state = { ...this.state, ...change }
    for (const tell of [...this.listeners]) tell()
  }

  /** Back to the beginning. One that runs has to be stopped first. */
  reset(): void {
    if (this.state.phase === 'running') return
    this.round++
    this.scanned = null
    this.deps?.forget?.()
    this.deps = null
    this.set(initial())
  }

  // ── Reading a source ──────────────────────────────────────────────────────

  private async scan(name: string, read: () => Promise<ScannedSource>, { target, largest, unnamed }: ScanOptions): Promise<void> {
    if (this.state.phase === 'running') return
    this.reset()
    const round = ++this.round
    this.set({ phase: 'scanning', target, label: name || unnamed })
    try {
      const scanned = await read()
      if (round !== this.round) return
      const label = scanned.label ?? unnamed
      this.scanned = scanned
      this.set({ phase: 'review', label, plan: buildPlan(scanned.entries, largest), rootName: `${label} · ${today()}` })
    } catch (err) {
      if (round !== this.round) return
      this.set({ phase: 'idle', label: '', scanError: refusalOf(err) })
    }
  }

  /** `name` is shown while it is being read. */
  scanFolder(name: string, load: () => Promise<{ picked: PickedFile[]; emptyFolders: string[][] }>, options: ScanOptions): Promise<void> {
    return this.scan(name, async () => {
      const { picked, emptyFolders } = await load()
      return folderFromFiles(picked, emptyFolders)
    }, options)
  }

  scanZip(file: File, options: ScanOptions): Promise<void> {
    return this.scan(file.name, async () => (await import('./sources/zip')).zipFromFile(file), options)
  }

  setRootName(rootName: string): void { this.set({ rootName }) }
  setIntoNewFolder(intoNewFolder: boolean): void { this.set({ intoNewFolder }) }

  // ── Doing it ──────────────────────────────────────────────────────────────

  private onEvent = (e: ImportEvent): void => {
    if (e.type === 'root') return filesChanged()
    const s = this.state
    const others = s.active.filter((a) => a.index !== e.index)
    const sentOfIt = s.active.find((a) => a.index === e.index)?.loadedBytes ?? 0
    switch (e.type) {
      case 'file-start':
        this.set({ active: [...others, { index: e.index, name: e.name, size: e.size, loadedBytes: 0 }] })
        break
      case 'file-progress': {
        const more = e.loadedBytes - sentOfIt
        this.set({
          active: s.active.map((a) => (a.index === e.index ? { ...a, loadedBytes: e.loadedBytes } : a)),
          doneBytes: s.doneBytes + more, settledBytes: s.settledBytes + more,
        })
        break
      }
      case 'file-done': {
        const more = e.size - sentOfIt
        this.set({ active: others, doneFiles: s.doneFiles + 1, doneBytes: s.doneBytes + more, settledBytes: s.settledBytes + more })
        break
      }
      case 'file-fail':
        this.set({ active: others, failedFiles: s.failedFiles + 1, doneBytes: s.doneBytes - sentOfIt, settledBytes: s.settledBytes + e.size - sentOfIt })
        break
      case 'file-skip':
        this.set({ active: others, alreadyThere: s.alreadyThere + 1, settledBytes: s.settledBytes + e.size })
        break
    }
  }

  private async run(plan: ImportPlan, target: Target, rootName: string | null, before: ImportSummary | null, { deps, onFinished }: StartOptions): Promise<void> {
    const { scanned } = this
    if (!scanned) return
    const abort = new AbortController()
    this.abort = abort
    this.set({
      phase: 'running', plan, startedAt: Date.now(), summary: null,
      doneFiles: 0, failedFiles: 0, alreadyThere: 0, doneBytes: 0, settledBytes: 0, active: [],
    })
    // Loaded now, so that a test of the store needs no server.
    this.deps ??= deps ?? (await import('./engineDeps')).serverDeps(target.space)
    const now = await runImport({ plan, source: scanned.source, folder: target.folder, rootName, deps: this.deps, signal: abort.signal, onEvent: this.onEvent })
    if (this.abort !== abort) return // somebody else signed in meanwhile
    this.abort = null
    const summary = before
      ? { ...now, imported: before.imported + now.imported, importedBytes: before.importedBytes + now.importedBytes, skipped: [...before.skipped, ...now.skipped], rootFolder: before.rootFolder ?? now.rootFolder }
      : now
    this.set({ phase: 'done', summary, active: [] })
    filesChanged()
    onFinished?.(summary)
  }

  async start(options: StartOptions = {}): Promise<void> {
    const { phase, plan, intoNewFolder, rootName, label, target } = this.state
    if (phase !== 'review' || !plan) return
    await this.run(plan, target, intoNewFolder ? rootName.trim() || label : null, null, options)
  }

  /** What failed and what was never started, to where the rest already is. */
  async importRest(options: StartOptions = {}): Promise<void> {
    const { phase, summary, intoNewFolder, rootName, label, target } = this.state
    if (phase !== 'done' || !summary || summary.rest.length + summary.restFolders.length === 0) return
    const plan: ImportPlan = {
      files: summary.rest, folders: summary.restFolders, skipped: [], totalBytes: summary.rest.reduce((n, f) => n + f.entry.size, 0),
    }
    const root = summary.rootFolder
    if (root) await this.run(plan, { ...target, folder: root.id }, null, summary, options)
    else await this.run(plan, target, intoNewFolder ? rootName.trim() || label : null, summary, options)
  }

  cancel(): void {
    this.abort?.abort()
  }

  /** The session is over: nothing of it may stay. */
  leave(): void {
    this.abort?.abort()
    this.abort = null
    this.round++
    this.scanned = null
    this.deps = null
    this.set(initial())
  }
}

export const importStore = new ImportStore()

const running = () => importStore.getState().phase === 'running'
inUseWhile(running)
onLeaving(() => importStore.leave())
if (typeof window !== 'undefined') {
  window.addEventListener('beforeunload', (e) => { if (running()) e.preventDefault() })
}
