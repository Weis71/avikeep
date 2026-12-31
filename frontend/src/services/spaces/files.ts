// The files and folders of a confidential space. The server sees a flat list of
// sealed descriptions; names, folders, types and the keys of the contents are
// inside them, so all of this happens in the browser.
import type { Content } from '../../utils/spaces/content'
import { localRefusal } from '../../utils/refusal'

export interface Entry {
  id: string
  kind: 'file' | 'folder'
  name: string
  /** null: at the top. */
  parent: string | null
  mime?: string
  /** Of a file: what it holds now, and before that. */
  content?: Content
  earlier?: Content[]
  /** In the Trash since then. What is inside a folder goes with it. */
  deleted?: { at: string; by: string }
}
export type Entries = ReadonlyMap<string, Entry>

/** What is still to be done. Worked out again when somebody else was faster, so
 *  it has to be empty once it is done. */
export interface Edit { put: Entry[]; remove: string[] }
export type Plan = (entries: Entries) => Edit | null

/** The earlier versions that are kept. */
export const EARLIER_MOST = 50
const NAME_MOST = 255

const isText = (x: unknown): x is string => typeof x === 'string'
const isContent = (x: unknown): x is Content => {
  const c = x as Content | null
  return !!c && isText(c.id) && isText(c.key) && isText(c.digest) && isText(c.by) && isText(c.at) && Number.isSafeInteger(c.size) && c.size >= 0
}

export const describe = ({ id: _, ...rest }: Entry): string => JSON.stringify(rest)

/** Reads a description; null when it makes no sense. Another member's browser
 *  wrote it. */
export function readEntry(id: string, text: string): Entry | null {
  let d: Partial<Entry> | null
  try { d = JSON.parse(text) } catch { return null }
  const file = d?.kind === 'file'
  if (!d || !(file || d.kind === 'folder') || !isText(d.name) || !(d.parent === null || isText(d.parent)) || (file && !isContent(d.content))) return null
  return {
    id, kind: d.kind!, name: d.name || '?', parent: d.parent,
    ...(file && { mime: isText(d.mime) ? d.mime : undefined, content: d.content, earlier: Array.isArray(d.earlier) ? d.earlier.filter(isContent) : [] }),
    ...(d.deleted && isText(d.deleted.at) && isText(d.deleted.by) && { deleted: { at: d.deleted.at, by: d.deleted.by } }),
  }
}

/** The ids of everything an entry needs on the server. */
export const contentsOf = (e: Entry): string[] => (e.content ? [e.content, ...(e.earlier ?? [])].map((c) => c.id) : [])

const sameName = (a: string, b: string) => a.normalize('NFC').toLocaleLowerCase() === b.normalize('NFC').toLocaleLowerCase()

const byName = new Intl.Collator(undefined, { numeric: true, sensitivity: 'base' })
export const inOrder = (a: Entry, b: Entry) => (a.kind === b.kind ? byName.compare(a.name, b.name) : a.kind === 'folder' ? -1 : 1)

/** The folder something is in. Whatever has lost its folder is at the top. */
function folderOf(entries: Entries, e: Entry): Entry | null {
  const p = e.parent ? entries.get(e.parent) : undefined
  return p?.kind === 'folder' ? p : null
}

/** The folders something is in, the outermost first. */
export function above(entries: Entries, e: Entry): Entry[] {
  const path: Entry[] = []
  const seen = new Set([e.id])
  for (let p = folderOf(entries, e); p && !seen.has(p.id); p = folderOf(entries, p)) { path.unshift(p); seen.add(p.id) }
  return path
}

export const inTrash = (entries: Entries, e: Entry): boolean => !!e.deleted || above(entries, e).some((p) => p.deleted)

/** Everything inside some entries and these themselves, the innermost first. */
export function withContents(entries: Entries, ids: readonly string[]): Entry[] {
  const inside = new Map<string, Entry[]>()
  for (const e of entries.values()) if (e.parent) inside.set(e.parent, [...(inside.get(e.parent) ?? []), e])
  const found = new Map<string, Entry>()
  const take = (e: Entry) => {
    if (found.has(e.id)) return
    found.set(e.id, e)
    for (const child of inside.get(e.id) ?? []) take(child)
  }
  for (const id of ids) { const e = entries.get(id); if (e) take(e) }
  return [...found.values()].reverse()
}

/** What is directly in a folder and not in the Trash. */
export const listIn = (entries: Entries, folder: string | null): Entry[] =>
  [...entries.values()].filter((e) => !e.deleted && (folderOf(entries, e)?.id ?? null) === folder)

/** What was put in the Trash itself, the last first. */
export const trashed = (entries: Entries): Entry[] =>
  [...entries.values()].filter((e) => e.deleted).sort((a, b) => b.deleted!.at.localeCompare(a.deleted!.at))

// ── Names ───────────────────────────────────────────────────────────────────

/** Makes sure that a name can also be one on a computer. */
export function goodName(name: string): string {
  const n = name.normalize('NFC').trim()
  // eslint-disable-next-line no-control-regex
  if (!n || n.length > NAME_MOST || n === '.' || n === '..' || /[/\\\u0000-\u001f]/.test(n)) throw localRefusal('BAD_NAME')
  return n
}

/** "Plan.pdf", or "Plan (2).pdf" when that is taken. */
export function freeName(name: string, taken: readonly string[]): string {
  if (!taken.some((t) => sameName(t, name))) return name
  const dot = name.lastIndexOf('.')
  const [stem, end] = dot > 0 ? [name.slice(0, dot), name.slice(dot)] : [name, '']
  for (let n = 2; ; n++) {
    const next = `${stem.slice(0, NAME_MOST - end.length - 7)} (${n})${end}`
    if (!taken.some((t) => sameName(t, next))) return next
  }
}

const namesIn = (entries: Entries, folder: string | null, but?: string) => listIn(entries, folder).filter((e) => e.id !== but).map((e) => e.name)

// ── What can be done ────────────────────────────────────────────────────────

const edit = (put: Entry[], remove: string[] = []): Edit | null => (put.length + remove.length ? { put, remove } : null)

/** A folder that can be put into, or else the top. */
function usable(entries: Entries, folder: string | null): string | null {
  const f = folder ? entries.get(folder) : undefined
  return f?.kind === 'folder' && !inTrash(entries, f) ? f.id : null
}

export const makeFolder = (id: string, parent: string | null, name: string): Plan => (entries) => {
  if (entries.has(id)) return null
  const to = usable(entries, parent)
  if (namesIn(entries, to).some((n) => sameName(n, name))) throw localRefusal('NAME_TAKEN')
  return edit([{ id, kind: 'folder', name: goodName(name), parent: to }])
}

/** Finds the folders of these paths below a folder, or null where one is missing. */
export function folderAt(entries: Entries, base: string | null, path: readonly string[]): string | null | undefined {
  let at = base
  for (const name of path) {
    const next = listIn(entries, at).find((e) => e.kind === 'folder' && sameName(e.name, name))
    if (!next) return undefined
    at = next.id
  }
  return at
}

/** Makes the folders of an upload. Those that are there are used. */
export const makeFolders = (base: string | null, paths: readonly string[][]): Plan => {
  const ids = new Map<string, string>()
  return (entries) => {
    const now = new Map(entries)
    const put: Entry[] = []
    for (const path of paths) {
      path.forEach((name, i) => {
        const way = path.slice(0, i + 1)
        if (folderAt(now, usable(now, base), way) !== undefined) return
        const key = JSON.stringify(way)
        if (!ids.has(key)) ids.set(key, crypto.randomUUID())
        const parent = folderAt(now, usable(now, base), path.slice(0, i)) ?? null
        const folder: Entry = { id: ids.get(key)!, kind: 'folder', name: freeName(name, namesIn(now, parent)), parent }
        now.set(folder.id, folder)
        put.push(folder)
      })
    }
    return edit(put)
  }
}

export interface NewFile { id: string; parent: string | null; name: string; mime: string; content: Content }

/** Puts new files in their places. A name that is taken gets a number: nothing
 *  is replaced. */
export const addFiles = (files: readonly NewFile[]): Plan => (entries) => {
  const now = new Map(entries)
  const put: Entry[] = []
  for (const f of files) {
    if (now.has(f.id)) continue
    const parent = usable(now, f.parent)
    const e: Entry = { id: f.id, kind: 'file', name: freeName(f.name, namesIn(now, parent)), parent, mime: f.mime, content: f.content, earlier: [] }
    now.set(e.id, e)
    put.push(e)
  }
  return edit(put)
}

/** The content a file had becomes an earlier version. */
export const newVersion = (id: string, content: Content, mime?: string): Plan => (entries) => {
  const e = entries.get(id)
  if (!e?.content) throw localRefusal('NOT_FOUND')
  if (contentsOf(e).includes(content.id)) return null
  return edit([{ ...e, mime: mime ?? e.mime, content, earlier: [e.content, ...(e.earlier ?? [])].slice(0, EARLIER_MOST) }])
}

/** An earlier version becomes the current one; nothing is lost by it. */
export const bringBack = (id: string, content: string): Plan => (entries) => {
  const e = entries.get(id)
  if (!e?.content) throw localRefusal('NOT_FOUND')
  if (e.content.id === content) return null
  const old = (e.earlier ?? []).find((c) => c.id === content)
  if (!old) throw localRefusal('NOT_FOUND')
  return edit([{ ...e, content: old, earlier: [e.content, ...(e.earlier ?? []).filter((c) => c !== old)] }])
}

export const dropVersion = (id: string, content: string): Plan => (entries) => {
  const e = entries.get(id)
  return e?.earlier?.some((c) => c.id === content) ? edit([{ ...e, earlier: e.earlier.filter((c) => c.id !== content) }]) : null
}

export const rename = (id: string, name: string): Plan => {
  const wanted = goodName(name)
  return (entries) => {
    const e = entries.get(id)
    if (!e) throw localRefusal('NOT_FOUND')
    if (e.name === wanted) return null
    if (namesIn(entries, folderOf(entries, e)?.id ?? null, id).some((n) => sameName(n, wanted))) throw localRefusal('NAME_TAKEN')
    return edit([{ ...e, name: wanted }])
  }
}

export const moveTo = (ids: readonly string[], folder: string | null): Plan => (entries) => {
  if (folder && usable(entries, folder) !== folder) throw localRefusal('FOLDER_GONE')
  const way = folder ? [folder, ...above(entries, entries.get(folder)!).map((e) => e.id)] : []
  if (ids.some((id) => way.includes(id))) throw localRefusal('BAD_PLACE')
  const now = new Map(entries)
  const put: Entry[] = []
  for (const id of ids) {
    const e = now.get(id)
    if (!e || (folderOf(now, e)?.id ?? null) === folder) continue
    const moved = { ...e, parent: folder, name: freeName(e.name, namesIn(now, folder)) }
    now.set(id, moved)
    put.push(moved)
  }
  return edit(put)
}

export const toTrash = (ids: readonly string[], by: string, at = new Date().toISOString()): Plan => (entries) =>
  edit(ids.flatMap((id) => { const e = entries.get(id); return e && !e.deleted ? [{ ...e, deleted: { at, by } }] : [] }))

/** Back to where it was, or to the top when that is gone. */
export const restore = (ids: readonly string[]): Plan => (entries) => {
  const now = new Map(entries)
  const put: Entry[] = []
  for (const id of ids) {
    const e = now.get(id)
    if (!e?.deleted) continue
    const { deleted: _, ...rest } = e
    const parent = usable(now, e.parent)
    const back: Entry = { ...rest, parent, name: freeName(e.name, namesIn(now, parent)) }
    now.set(id, back)
    put.push(back)
  }
  return edit(put)
}

export const deleteForGood = (ids: readonly string[]): Plan => (entries) => edit([], withContents(entries, ids).map((e) => e.id))
