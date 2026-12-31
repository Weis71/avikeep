// Files and folders of this computer: chosen with the browser's folder picker, or
// dropped into the window.
import type { ImportSource, ScannedSource, SourceEntry } from '../types'

export interface PickedFile {
  file: File
  /** "Folder/sub/name.ext", as the browser says it. */
  relativePath: string
}

/** What operating systems leave lying about in folders. */
const SYSTEM_FILES = new Set(['.ds_store', 'thumbs.db', 'desktop.ini', '.localized', 'ehthumbs.db'])

export const isSystemPath = (path: string[]): boolean =>
  path[0] === '__MACOSX' || SYSTEM_FILES.has((path[path.length - 1] ?? '').toLowerCase())

/** The folder everything lies in, if there is one: its content is imported, not
 *  a folder in a folder. */
function commonFolder(paths: string[][]): string | null {
  const first = paths[0]?.[0]
  return first !== undefined && paths.every((p) => p.length > 1 && p[0] === first) ? first : null
}

/** `emptyFolders`: paths of folders that no file tells about. */
export function folderFromFiles(picked: PickedFile[], emptyFolders: string[][] = []): ScannedSource {
  const files = picked.map((p) => ({ file: p.file, path: p.relativePath.split('/').filter((part) => part !== '') })).filter((f) => f.path.length > 0)
  const root = commonFolder([...files.map((f) => f.path), ...emptyFolders])
  const inside = (path: string[]) => (root === null ? path : path.slice(1))

  const entries: SourceEntry[] = files.map(({ file, path: whole }, i) => {
    const path = inside(whole)
    return {
      id: String(i), path: path.slice(0, -1), name: path[path.length - 1], kind: 'file', size: file.size,
      ...(isSystemPath(path) && { skip: 'system' as const }),
    }
  })
  for (const whole of emptyFolders) {
    const path = inside(whole)
    if (path.length) entries.push({ id: `folder ${path.join('/')}`, path: path.slice(0, -1), name: path[path.length - 1], kind: 'folder', size: 0 })
  }

  const source: ImportSource = { id: 'folder', open: async (entry) => files[Number(entry.id)].file }
  return { source, entries, label: root ?? (files.length === 1 ? files[0].file.name : null) }
}

// ── Dropped ─────────────────────────────────────────────────────────────────

/** A directory's entries, which come a hundred at a time. */
async function entriesOf(directory: FileSystemDirectoryEntry): Promise<FileSystemEntry[]> {
  const reader = directory.createReader()
  const all: FileSystemEntry[] = []
  for (;;) {
    const some = await new Promise<FileSystemEntry[]>((resolve, reject) => reader.readEntries(resolve, reject))
    if (some.length === 0) return all
    all.push(...some)
  }
}

const fileOf = (entry: FileSystemFileEntry) => new Promise<File>((resolve, reject) => entry.file(resolve, reject))

/** Everything that was dropped, folders with all they hold. To be called while
 *  the drop is being handled: the list is empty afterwards. */
export async function collectDropped(items: DataTransferItemList): Promise<{ picked: PickedFile[]; emptyFolders: string[][] }> {
  const dropped = [...items].flatMap((item) => item.webkitGetAsEntry?.() ?? [])
  const picked: PickedFile[] = []
  const emptyFolders: string[][] = []

  const walk = async (entry: FileSystemEntry, above: string[]): Promise<void> => {
    const path = [...above, entry.name]
    if (entry.isFile) {
      picked.push({ file: await fileOf(entry as FileSystemFileEntry), relativePath: path.join('/') })
      return
    }
    const inside = await entriesOf(entry as FileSystemDirectoryEntry)
    if (inside.length === 0) emptyFolders.push(path)
    for (const child of inside) await walk(child, path)
  }
  for (const entry of dropped) await walk(entry, [])
  return { picked, emptyFolders }
}
