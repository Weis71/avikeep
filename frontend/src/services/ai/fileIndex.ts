// services/ai/fileIndex.ts — what the assistant knows about somebody's files,
// and the questions its tools ask about them. No network, so that the tools can
// be tested without a server.
//
// Folder ids: null is the top of one's own files. A team folder stands beside
// one's own folders, under the id of its space.

import type { AccessRole, Insights } from '../../api'
import { categoryOf, type FileCategory } from '../../utils/fileTypes'
import { formatBytes as bytes } from '../../utils/format'
import { duplicateGroups } from '../../utils/spaceLensAnalysis'

export { categoryOf, duplicateGroups, type FileCategory }

export const formatBytes = (n: number) => bytes(n, 1)

export interface DriveFile {
  id: string
  name: string
  mime: string
  size: number
  folderId: string | null
  starred: boolean
  /** Others were given this very file, by name or by a public link. */
  shared: boolean
  createdAt: string
  updatedAt: string
  category: FileCategory
}

export interface DriveFolder {
  id: string
  name: string
  parentId: string | null
  createdAt: string
  shared?: boolean
  /** It is a team folder, and this is what the person may do in it. */
  team?: AccessRole
}

export interface FileTree {
  readonly fileList: readonly DriveFile[]
  readonly folderList: readonly DriveFolder[]
  file(id: string): DriveFile | undefined
  folder(id: string): DriveFolder | undefined
  path(folderId: string | null): string
  subtree(folderId: string | null): Set<string | null>
  /** The team folder a folder belongs to; null: it is one of one's own. */
  teamOf(folderId: string | null): DriveFolder | null
  /** The folders through which others see what lies here, the nearest first. */
  openTo(folderId: string | null): DriveFolder[]
}

export interface BatchResult {
  done: string[]
  failed: { id: string; reason: string }[]
}

/** Everything the tools do with files. FilesAccess is the real one; tests use a fake. */
export interface FilesPort extends FileTree {
  /** Some places hold more files than one list; the latest are in it. */
  truncated: boolean
  /** Team folders that could not be read just now. */
  unread: readonly string[]
  /** The company's rules: days in the Trash, and earlier contents kept per file. */
  readonly trashDays: number
  readonly versionsKept: number
  ensure(maxAgeMs?: number): Promise<void>
  resolveFolder(ref: string | null | undefined): { id: string | null } | { error: string }
  storage(): Promise<{ mine: Insights; teams: { name: string; role: string; used: number; quota: number | null }[] }>
  createFolder(name: string, parentId: string | null): Promise<DriveFolder>
  move(ids: string[], folderId: string | null, signal?: AbortSignal): Promise<BatchResult>
  /** Puts each file back where it was. */
  moveEach(placements: Record<string, string | null>, signal?: AbortSignal): Promise<BatchResult>
  /** Of a file or a folder. */
  rename(id: string, name: string): Promise<void>
  /** `entries`: what `restore` takes back. */
  trash(ids: string[], signal?: AbortSignal): Promise<BatchResult & { entries: string[] }>
  restore(entries: string[], signal?: AbortSignal): Promise<BatchResult>
  setStarred(ids: string[], starred: boolean, signal?: AbortSignal): Promise<BatchResult>
  readText(id: string, signal?: AbortSignal): Promise<{ file: DriveFile; text: string }>
  /** A whole file, unless it is larger than maxBytes, and the number of its content. */
  readBlob(id: string, maxBytes: number, signal?: AbortSignal): Promise<{ file: DriveFile; blob: Blob; version: number }>
  /** A new file. When the name is taken, it gets a number: the answer has the name it got. */
  upload(blob: Blob, name: string, folderId: string | null, signal?: AbortSignal): Promise<DriveFile>
  /** Gives a file new content, as long as `version` is still the one it has. The present one goes into its history. */
  newVersion(id: string, blob: Blob, version: number, signal?: AbortSignal): Promise<{ file: DriveFile; version: number }>
  /** Takes the content before `version` back, as long as nothing newer is there. */
  undoVersion(id: string, version: number): Promise<void>
  copy(ids: string[], folderId: string | null, signal?: AbortSignal): Promise<{ files: DriveFile[]; failed: BatchResult['failed'] }>
}

/** The answer from last time, as long as the list is the same. */
function remembered<T, R>(list: () => readonly T[], work: (all: readonly T[]) => R): () => R {
  let of: readonly T[] | null = null
  let length = -1
  let answer: R
  return () => {
    const all = list()
    if (all !== of || all.length !== length) {
      answer = work(all)
      of = all
      length = all.length
    }
    return answer
  }
}

/** Builds these questions over plain arrays (used by FilesAccess and by tests). */
export function treeHelpers(files: () => readonly DriveFile[], folders: () => readonly DriveFolder[]) {
  const filesById = remembered(files, (all) => new Map(all.map((f) => [f.id, f])))
  const foldersById = remembered(folders, (all) => new Map(all.map((f) => [f.id, f])))
  const folder = (id: string) => foldersById().get(id)
  /** From a folder up to the top. */
  const chain = (folderId: string | null): DriveFolder[] => {
    const found: DriveFolder[] = []
    for (let id = folderId; id;) {
      const f = folder(id)
      if (!f || found.includes(f)) break
      found.push(f)
      id = f.parentId
    }
    return found
  }
  const path = (folderId: string | null) => chain(folderId).reverse().map((f) => f.name).join('/')
  const childrenOf = (parentId: string | null) => folders().filter((f) => f.parentId === parentId)
  const subtree = (folderId: string | null): Set<string | null> => {
    const inside = new Map<string | null, string[]>()
    for (const f of folders()) {
      const beside = inside.get(f.parentId)
      if (beside) beside.push(f.id)
      else inside.set(f.parentId, [f.id])
    }
    const out = new Set<string | null>([folderId])
    for (const id of out) for (const child of inside.get(id) ?? []) out.add(child) // the set grows while it is walked
    return out
  }
  const named = (f: DriveFolder) => `"${path(f.id)}" (${f.team ? 'team folder, ' : ''}${f.id})`
  const resolveFolder = (ref: string | null | undefined): { id: string | null } | { error: string } => {
    const r = (ref ?? '').trim().replace(/^\/+|\/+$/g, '')
    if (!r || /^(root|top|top level|my files|files)$/i.test(r)) return { id: null }
    const byId = folder(r)
    if (byId) return { id: byId.id }
    const lower = r.toLowerCase()
    const byPath = folders().filter((f) => path(f.id).toLowerCase() === lower)
    if (byPath.length === 1) return { id: byPath[0].id }
    const byName = byPath.length ? byPath : folders().filter((f) => f.name.trim().toLowerCase() === lower)
    if (byName.length === 1) return { id: byName[0].id }
    if (byName.length > 1) {
      return { error: `More than one folder is named "${r}": ${byName.map(named).join(', ')}. Use the full path or the id.` }
    }
    return { error: `There is no folder "${r}" in Files. Create it with create_file_folder, or use a path from list_files.` }
  }
  return {
    file: (id: string) => filesById().get(id),
    folder, path, childrenOf, subtree, resolveFolder,
    teamOf: (folderId: string | null) => chain(folderId).find((f) => f.team) ?? null,
    openTo: (folderId: string | null) => chain(folderId).filter((f) => f.team || f.shared),
  }
}
