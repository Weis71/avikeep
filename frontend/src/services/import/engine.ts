import { refusalOf, type Refusal } from '../../utils/refusal'
import type { Streamed } from '../uploads'
import type { ImportEvent, ImportPlan, ImportSource, ImportSummary, PlannedFile, StopReason } from './types'

/** What an import does at the server (engineDeps.ts). Tests have their own. */
export interface ImportDeps {
  /** merge: or takes the folder that is there. */
  makeFolder(parent: string | null, name: string, how: 'merge' | 'rename', signal: AbortSignal): Promise<{ id: string; name: string }>
  /** The files in a folder. */
  filesIn(folder: string | null, signal: AbortSignal): Promise<{ name: string; size: number }[]>
  send(file: { folder: string | null; name: string; content: Blob | Streamed; signal: AbortSignal; onSent: (bytes: number) => void }): Promise<void>
}

export interface RunImportOptions {
  plan: ImportPlan
  source: ImportSource
  /** The folder it goes into; null is the top of the space. */
  folder: string | null
  /** A new folder in it for the import. null: straight into `folder`. Folders that
   *  are there are used then, and files with the same name and size left out, so
   *  that the same import can be done twice. */
  rootName: string | null
  deps: ImportDeps
  signal: AbortSignal
  onEvent: (e: ImportEvent) => void
}

const FILES_AT_ONCE = 3
/** So many files in a row that fail for the same reason end the import. */
const ALIKE_MOST = 5

/** Refusals that every other file would get too. */
function endsAll(why: Refusal): StopReason | null {
  if (why.code === 'QUOTA_EXCEEDED') return 'quota'
  return why.code === 'DISK_FULL' || [401, 403, 429, 503].includes(why.status) ? 'error' : null
}

/**
 * Brings the files of a plan to the server.
 *
 * A file that fails is noted and the others go on, unless they would all fail.
 * Broken connections are waited out below (services/uploads.ts), so what arrives
 * here is final. It never throws: how it ended is in the summary.
 */
export async function runImport({ plan, source, folder, rootName, deps, signal, onEvent }: RunImportOptions): Promise<ImportSummary> {
  const summary: ImportSummary = {
    stopped: 'done', why: null, imported: 0, importedBytes: 0, failures: [], skipped: [...plan.skipped], rest: [], restFolders: [], rootFolder: null,
  }
  const over = new Set<PlannedFile>() // imported, or there already
  const made = new Set<string>()
  let halt: { stopped: StopReason; why: Refusal } | null = null

  // Every folder is made when something first needs it.
  const folders = new Map<string, Promise<string | null>>()
  const folderAt = (path: string[]): Promise<string | null> => {
    const key = JSON.stringify(path)
    const known = folders.get(key)
    if (known) return known
    const id = folderAt(path.slice(0, -1))
      .then((parent) => deps.makeFolder(parent, path[path.length - 1], 'merge', signal))
      .then((f) => { made.add(key); return f.id })
    folders.set(key, id)
    id.catch(() => folders.delete(key)) // the next file tries again
    return id
  }

  // What lies in a folder already: by name, the sizes.
  const contents = new Map<string | null, Promise<Map<string, number>>>()
  const sizesIn = (id: string | null) => {
    let sizes = contents.get(id)
    if (!sizes) {
      sizes = deps.filesIn(id, signal).then((files) => new Map(files.map((f) => [f.name.toLowerCase(), f.size])))
      contents.set(id, sizes)
      sizes.catch(() => contents.delete(id))
    }
    return sizes
  }

  let alike = 0
  let last = ''

  async function bring(index: number): Promise<void> {
    const file = plan.files[index]
    const { entry, name } = file
    onEvent({ type: 'file-start', index, name, size: entry.size })
    try {
      const into = await folderAt(file.path)
      if (rootName === null && (await sizesIn(into)).get(name.toLowerCase()) === entry.size) {
        over.add(file)
        summary.skipped.push({ entry, reason: 'exists' })
        onEvent({ type: 'file-skip', index, size: entry.size })
        return
      }
      const content = await source.open(entry, signal)
      await deps.send({ folder: into, name, content, signal, onSent: (bytes) => onEvent({ type: 'file-progress', index, loadedBytes: Math.min(bytes, entry.size) }) })
      over.add(file)
      summary.imported++
      summary.importedBytes += entry.size
      alike = 0
      onEvent({ type: 'file-done', index, size: entry.size })
    } catch (err) {
      if (signal.aborted) return
      const why = refusalOf(err)
      const stopped = endsAll(why)
      if (stopped) {
        halt ??= { stopped, why }
        return
      }
      summary.failures.push({ file, why })
      onEvent({ type: 'file-fail', index, size: entry.size })
      if (why.status < 0) return // about this one file, on this computer
      const what = `${why.status} ${why.code}`
      alike = what === last ? alike + 1 : 1
      last = what
      if (alike >= ALIKE_MOST) halt ??= { stopped: 'error', why }
    }
  }

  try {
    if (rootName !== null) {
      const root = await deps.makeFolder(folder, rootName, 'rename', signal)
      summary.rootFolder = { id: root.id, name: root.name }
      onEvent({ type: 'root' })
    }
    folders.set('[]', Promise.resolve(summary.rootFolder?.id ?? folder))
    let next = 0
    const work = async () => {
      while (!halt && !signal.aborted && next < plan.files.length) await bring(next++)
    }
    await Promise.all(Array.from({ length: FILES_AT_ONCE }, work))
    // Folders with nothing in them, and those whose files all failed.
    for (const path of plan.folders) {
      if (halt || signal.aborted) break
      await folderAt(path)
    }
  } catch (err) {
    halt ??= { stopped: 'error', why: refusalOf(err) }
  }

  if (signal.aborted) summary.stopped = 'cancelled'
  else if (halt) ({ stopped: summary.stopped, why: summary.why } = halt)
  summary.rest = plan.files.filter((f) => !over.has(f))
  summary.restFolders = plan.folders.filter((path) => !made.has(JSON.stringify(path)))
  return summary
}
