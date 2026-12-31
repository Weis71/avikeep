/**
 * Space Lens analysis: pure functions over the list of a space's files.
 *
 * Space Lens has two sources. The totals (insights) are counted in SQL over
 * every file and are exact: how much. The index lists every file's name, type,
 * size, folder and dates, up to 20,000 of them: where, and which ones. This
 * module turns the index into what the screens need (a folder tree with sizes,
 * duplicate sets, filtered lists, monthly totals) so they can show and act on
 * real files. Nothing here sees a byte of what is inside a file.
 *
 * The categories and the rule for duplicates are the server's, so a list
 * opened from a total holds the files that total counted.
 */
import type { IndexEntry, Insights } from '../api'
import { categoryOf, type FileCategory } from './fileTypes'

export type { FileCategory }

/** The fixed category order: the server's display order, and the order colours are assigned in. */
export const CATEGORY_ORDER: readonly FileCategory[] = ['images', 'videos', 'audio', 'documents', 'archives', 'code', 'other']

export const DAY_MS = 86_400_000

/** One file as Space Lens uses it. */
export interface LensFile {
  id: string
  name: string
  mime: string
  size: number
  folderId: string | null
  starred: boolean
  /** With somebody, or by a public link. */
  shared: boolean
  createdAt: string
  updatedAt: string
  category: FileCategory
  /** Lower-case extension without the dot ("pdf"); '' when there is none. */
  ext: string
  /** createdAt and updatedAt as epoch milliseconds (0 when unparseable). */
  created: number
  updated: number
}

/** One folder, with the size of everything inside it. */
export interface LensFolder {
  /** null is the top level ("All files"). */
  id: string | null
  name: string
  parentId: string | null
  /** Direct subfolders, largest first. */
  folders: LensFolder[]
  /** Files directly in this folder, largest first. */
  files: LensFile[]
  /** Bytes of the whole subtree. */
  bytes: number
  /** Files in the whole subtree. */
  fileCount: number
}

export interface LensIndex {
  /** Every indexed file, largest first. */
  files: LensFile[]
  root: LensFolder
  folder(id: string | null): LensFolder | undefined
  file(id: string): LensFile | undefined
  /** The folders from the top level down to `id`, `id` included; [] for the top level. */
  chain(id: string | null): LensFolder[]
  /** "Photos / 2024"; '' for the top level. */
  path(id: string | null): string
  /** The server cut the index at its limit: lists cover the most recently changed files only. */
  truncated: boolean
}

/** "report.final.PDF" → "pdf". Names starting with a dot (".env") and names without one have none. */
export function extensionOf(name: string): string {
  const dot = name.lastIndexOf('.')
  if (dot <= 0 || dot === name.length - 1) return ''
  const ext = name.slice(dot + 1).toLowerCase()
  // A "dot" inside a sentence-like name ("Meeting w. Anna") is not an extension.
  return /^[a-z0-9]{1,10}$/.test(ext) ? ext : ''
}

function toMs(iso: string): number {
  const ms = Date.parse(iso)
  return Number.isFinite(ms) ? ms : 0
}

const bySizeDesc = <T extends { size: number; id: string }>(a: T, b: T) => b.size - a.size || a.id.localeCompare(b.id)
const byBytesDesc = (a: LensFolder, b: LensFolder) => b.bytes - a.bytes || a.name.localeCompare(b.name)

/**
 * Builds the tree. Defensive about the data it is given: a folder whose parent
 * is missing, or that is its own ancestor, hangs from the top level instead of
 * vanishing (or looping forever), and so does a file whose folder is unknown.
 * Every indexed byte lands somewhere, so the top level's total is the index's.
 */
export function buildLensIndex(raw: { items: readonly IndexEntry[]; truncated: boolean }): LensIndex {
  const root: LensFolder = { id: null, name: '', parentId: null, folders: [], files: [], bytes: 0, fileCount: 0 }
  const folders = new Map<string, LensFolder>()
  for (const f of raw.items) {
    if (f.kind === 'folder') folders.set(f.id, { id: f.id, name: f.name, parentId: f.parent_id ?? null, folders: [], files: [], bytes: 0, fileCount: 0 })
  }

  // Re-parent the broken links before anything relies on them.
  for (const node of folders.values()) {
    if (node.parentId !== null && (!folders.has(node.parentId) || node.parentId === node.id)) node.parentId = null
  }
  for (const node of folders.values()) {
    const seen = new Set<string>()
    let cur: LensFolder | undefined = node
    while (cur && cur.parentId !== null) {
      if (seen.has(cur.id as string)) {
        // A loop. Cut it here: this folder now hangs from the top level, which
        // makes the rest of the loop a normal chain.
        cur.parentId = null
        break
      }
      seen.add(cur.id as string)
      cur = folders.get(cur.parentId)
    }
  }
  for (const node of folders.values()) {
    const parent = node.parentId === null ? root : folders.get(node.parentId) ?? root
    parent.folders.push(node)
  }

  const files: LensFile[] = raw.items.filter((f) => f.kind === 'file').map((f) => {
    const mime = f.mime || 'application/octet-stream'
    return {
      id: f.id,
      name: f.name,
      mime,
      size: Math.max(0, f.size || 0),
      folderId: f.parent_id && folders.has(f.parent_id) ? f.parent_id : null,
      starred: f.starred,
      shared: f.shared,
      createdAt: f.created_at,
      updatedAt: f.updated_at,
      category: categoryOf(mime),
      ext: extensionOf(f.name),
      created: toMs(f.created_at),
      updated: toMs(f.updated_at),
    }
  })
  files.sort(bySizeDesc)
  const fileById = new Map(files.map((f) => [f.id, f]))
  for (const f of files) (f.folderId === null ? root : folders.get(f.folderId)!).files.push(f)

  // Sizes, bottom-up, without recursion (a deep tree cannot overflow the stack).
  const order: LensFolder[] = []
  const stack: LensFolder[] = [root]
  while (stack.length) {
    const n = stack.pop()!
    order.push(n)
    for (const c of n.folders) stack.push(c)
  }
  for (let i = order.length - 1; i >= 0; i--) {
    const n = order[i]
    n.bytes = n.files.reduce((s, f) => s + f.size, 0) + n.folders.reduce((s, c) => s + c.bytes, 0)
    n.fileCount = n.files.length + n.folders.reduce((s, c) => s + c.fileCount, 0)
    n.folders.sort(byBytesDesc)
  }

  const folder = (id: string | null) => (id === null ? root : folders.get(id))
  const chain = (id: string | null): LensFolder[] => {
    const out: LensFolder[] = []
    let cur = id === null ? undefined : folders.get(id)
    while (cur) {
      out.unshift(cur)
      cur = cur.parentId === null ? undefined : folders.get(cur.parentId)
    }
    return out
  }
  return {
    files,
    root,
    folder,
    file: (id) => fileById.get(id),
    chain,
    path: (id) => chain(id).map((f) => f.name).join(' / '),
    truncated: raw.truncated,
  }
}

// ─── Duplicates ─────────────────────────────────────────────────────────────

/** Files that are probably the same: same name (any case) and same size, as
 *  the server counts them. The oldest comes first in each group. */
export function duplicateGroups<T extends { name: string; size: number; createdAt: string }>(files: readonly T[]): T[][] {
  const groups = new Map<string, T[]>()
  for (const f of files) {
    if (f.size <= 0) continue
    const key = `${f.name.toLowerCase()}\u0000${f.size}`
    const g = groups.get(key)
    if (g) g.push(f)
    else groups.set(key, [f])
  }
  return [...groups.values()]
    .filter((g) => g.length > 1)
    .map((g) => [...g].sort((a, b) => a.createdAt.localeCompare(b.createdAt)))
    .sort((a, b) => (b.length - 1) * b[0].size - (a.length - 1) * a[0].size)
}

export interface DuplicateSet {
  key: string
  name: string
  /** Bytes of one copy. */
  size: number
  /** Oldest first. */
  copies: LensFile[]
  /** The copy a review suggests keeping. */
  keep: string
  /**
   * The copies a review starts with ticked: all but the kept one, minus any
   * that are starred or shared. Someone chose to keep or share those, so Space
   * Lens never ticks them on its own.
   */
  suggested: string[]
  /** Bytes freed if every copy but one went: (copies - 1) × size. */
  reclaimable: number
}

/** Duplicate sets, largest saving first. Same rule as the server: same name (any case) and same size. */
export function duplicateSets(files: readonly LensFile[]): DuplicateSet[] {
  return duplicateGroups(files).map((copies) => {
    const keeper = copies.find((c) => c.starred) ?? copies.find((c) => c.shared) ?? copies[0]
    return {
      key: `${copies[0].name.toLowerCase()}\u0000${copies[0].size}`,
      name: copies[0].name,
      size: copies[0].size,
      copies,
      keep: keeper.id,
      suggested: copies.filter((c) => c.id !== keeper.id && !c.starred && !c.shared).map((c) => c.id),
      reclaimable: (copies.length - 1) * copies[0].size,
    }
  })
}

/** Sets in which every copy is selected: removing the selection would leave none of that file. */
export function setsLeftWithoutCopy(sets: readonly DuplicateSet[], selected: ReadonlySet<string>): DuplicateSet[] {
  return sets.filter((s) => s.copies.every((c) => selected.has(c.id)))
}

// ─── Lists ──────────────────────────────────────────────────────────────────

export type CategoryFilter = FileCategory | 'all'
export type SortMode = 'size' | 'oldest'

export function sortFiles(files: readonly LensFile[], mode: SortMode): LensFile[] {
  const out = [...files]
  if (mode === 'oldest') out.sort((a, b) => a.updated - b.updated || b.size - a.size)
  else out.sort(bySizeDesc)
  return out
}

/** Files of at least `minBytes`, optionally of one category. Keeps the input order. */
export function largeFiles(files: readonly LensFile[], minBytes: number, category: CategoryFilter = 'all'): LensFile[] {
  return files.filter((f) => f.size >= minBytes && (category === 'all' || f.category === category))
}

/** Files not changed for at least `days` days, optionally of one category. Keeps the input order. */
export function oldFiles(files: readonly LensFile[], days: number, now: number, category: CategoryFilter = 'all'): LensFile[] {
  const cutoff = now - days * DAY_MS
  return files.filter((f) => f.updated > 0 && f.updated < cutoff && (category === 'all' || f.category === category))
}

export interface Totals {
  count: number
  bytes: number
  starred: number
  shared: number
}

export function totals(files: readonly LensFile[]): Totals {
  const t: Totals = { count: 0, bytes: 0, starred: 0, shared: 0 }
  for (const f of files) {
    t.count += 1
    t.bytes += f.size
    if (f.starred) t.starred += 1
    if (f.shared) t.shared += 1
  }
  return t
}

// ─── Breakdowns ─────────────────────────────────────────────────────────────

export interface ExtensionStat {
  ext: string
  count: number
  bytes: number
  /** The category most of this format's bytes fall in. */
  category: FileCategory
}

/** File formats by the space they use, largest first. */
export function extensionStats(files: readonly LensFile[], limit = 8): ExtensionStat[] {
  const map = new Map<string, { count: number; bytes: number; byCat: Map<FileCategory, number> }>()
  for (const f of files) {
    let e = map.get(f.ext)
    if (!e) { e = { count: 0, bytes: 0, byCat: new Map() }; map.set(f.ext, e) }
    e.count += 1
    e.bytes += f.size
    e.byCat.set(f.category, (e.byCat.get(f.category) ?? 0) + f.size)
  }
  return [...map.entries()]
    .map(([ext, e]) => ({
      ext,
      count: e.count,
      bytes: e.bytes,
      category: [...e.byCat.entries()].sort((a, b) => b[1] - a[1] || CATEGORY_ORDER.indexOf(a[0]) - CATEGORY_ORDER.indexOf(b[0]))[0][0],
    }))
    .sort((a, b) => b.bytes - a.bytes || b.count - a.count || a.ext.localeCompare(b.ext))
    .slice(0, limit)
}

export interface MonthPoint {
  /** "YYYY-MM" in the reader's time zone. */
  key: string
  bytes: number
  count: number
}

/** The "YYYY-MM" key `n` months before `key` (n may be 0). */
export function shiftMonth(key: string, n: number): string {
  const [y, m] = key.split('-').map(Number)
  const total = y * 12 + (m - 1) - n
  const yy = Math.floor(total / 12)
  const mm = total - yy * 12 + 1
  return `${yy}-${String(mm).padStart(2, '0')}`
}

/**
 * Bytes added per month over the last `months` months, oldest first, counting
 * the files that still exist (deleted files leave no trace in the index).
 * `monthOf` maps an instant to "YYYY-MM" in the reader's zone, so a file
 * uploaded late on the 31st lands in the month the reader saw it in.
 */
export function monthlyAdditions(
  files: readonly LensFile[], months: number, now: number, monthOf: (ms: number) => string,
): MonthPoint[] {
  const last = monthOf(now)
  const points: MonthPoint[] = []
  const byKey = new Map<string, MonthPoint>()
  for (let i = months - 1; i >= 0; i--) {
    const p = { key: shiftMonth(last, i), bytes: 0, count: 0 }
    points.push(p)
    byKey.set(p.key, p)
  }
  for (const f of files) {
    if (!f.created) continue
    const p = byKey.get(monthOf(f.created))
    if (p) { p.bytes += f.size; p.count += 1 }
  }
  return points
}

/** Rows for the Largest folders list: the top-level folders and, as its own row, the files outside any folder. */
export function topLevelBreakdown(root: LensFolder): { folder: LensFolder | null; bytes: number; fileCount: number }[] {
  const rows: { folder: LensFolder | null; bytes: number; fileCount: number }[] = root.folders.map((f) => ({ folder: f, bytes: f.bytes, fileCount: f.fileCount }))
  const looseBytes = root.files.reduce((s, f) => s + f.size, 0)
  if (root.files.length) rows.push({ folder: null, bytes: looseBytes, fileCount: root.files.length })
  return rows.sort((a, b) => b.bytes - a.bytes)
}

// ─── Suggestions ────────────────────────────────────────────────────────────

/** Large files start here: big enough that a handful matter, small enough to be common. */
export const LARGE_FILE_BYTES = 100 * 1024 * 1024
/** The server's threshold (staleDays in backend/internal/db/insights.go), so the counts agree. */
export const OLD_FILE_DAYS = 180

export type SuggestionKind = 'trash' | 'duplicates' | 'large' | 'old'

export interface Suggestion {
  kind: SuggestionKind
  count: number
  bytes: number
}

/**
 * The cleanup suggestions, largest first. Trash, duplicates and old files come
 * from the report, which is exact over every file; large files need the index.
 * Overlap is possible (a large old duplicate counts in three rows), so the rows
 * are not summed anywhere: each one is a place to look, not a share of a total.
 */
export function suggestions(report: Insights, index: LensIndex | null): Suggestion[] {
  const out: Suggestion[] = [
    { kind: 'trash', count: report.trash_count, bytes: report.trash_size },
    { kind: 'duplicates', count: report.duplicate_extra_copies, bytes: report.duplicate_reclaimable },
    { kind: 'old', count: report.stale_count, bytes: report.stale_size },
  ]
  if (index) {
    const big = totals(largeFiles(index.files, LARGE_FILE_BYTES))
    out.push({ kind: 'large', count: big.count, bytes: big.bytes })
  }
  return out.filter((s) => s.count > 0).sort((a, b) => b.bytes - a.bytes)
}

// ─── CSV export ─────────────────────────────────────────────────────────────

/**
 * One CSV cell. Names are user data, so a cell that a spreadsheet would read as
 * a formula (=, +, -, @, or a tab/CR in front) is prefixed with an apostrophe:
 * opening the report must never run "=HYPERLINK(…)" from a file name.
 */
export function csvCell(value: string | number | boolean): string {
  let s = String(value)
  if (typeof value === 'string' && /^[=+\-@\t\r]/.test(s)) s = `'${s}`
  return /[",\r\n]|^\s|\s$/.test(s) ? `"${s.replace(/"/g, '""')}"` : s
}

export function toCsv(rows: readonly (readonly (string | number | boolean)[])[]): string {
  return rows.map((r) => r.map(csvCell).join(',')).join('\r\n') + '\r\n'
}
