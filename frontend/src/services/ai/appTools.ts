// services/ai/appTools.ts — the agent's tools for Files, storage and app settings.
//
// Same three gates as the Workspace tools (tools.ts):
//   1. seeing Files (names, folders, sizes, storage figures) or the app's
//      settings is allowed by the person once per conversation, per area;
//   2. a file's contents are shared only after the person shares that file;
//   3. every change is previewed and approved, and can be undone afterwards.
//
// And the same refusal to destroy: files go to the Trash, folders are not
// removed, and security settings are not reachable at all.

import type { TranslationKey } from '../../i18n'
import {
  ACCENTS, CORNERS, DATE_FORMATS, DENSITIES, EDITABLE_NOTIFICATIONS, FONT_SIZES, LANGUAGES, THEMES, TIME_FORMATS, WEEK_STARTS,
  diffSettings, inversePatch, isValidTimeZone, type SettingsPatch,
} from './appSettings'
import { duplicateGroups, formatBytes, type DriveFile, type DriveFolder } from './fileIndex'
import type { Schema } from './schema'
import {
  cleanTitle, date, fail, isOutcome, needApproval, ok, stopped, workspaceFailure,
  type Input, type Runner, type ToolContext, type ToolDef, type ToolOutcome,
} from './tools'
import type { ForOthers } from './types'

const CATEGORIES = ['images', 'videos', 'audio', 'documents', 'archives', 'code', 'other'] as const
const MAX_BATCH = 500

const fileIds: Schema = { type: 'array', minItems: 1, maxItems: MAX_BATCH, items: { type: 'string', minLength: 1, maxLength: 100 }, description: 'File ids from list_files, search_files or find_duplicate_files.' }
const folderRef: Schema = { type: 'string', maxLength: 500, description: 'A Files folder: its path like "Photos/2024" or "Marketing/Drafts" (Marketing being a team folder), its id, or a name only one folder has. Empty for the top level of the person\'s own files.' }

export const APP_DEFS: ToolDef[] = [
  {
    name: 'storage_overview',
    description: "How much storage the person's own files take and on what: used and total space, file and folder counts, space by type (images, videos, audio, documents, archives, code, other), the largest files, likely duplicates, files untouched for 180 days, earlier versions, the Trash, and what was added in the last 30 days. Also how full the team folders are that they can open. The person is asked once per conversation whether you may see their Files.",
    schema: { type: 'object', properties: {}, additionalProperties: false },
  },
  {
    name: 'list_files',
    description: 'List the person\'s Files and folders, with ids, folder paths, types, sizes and dates. Team folders stand at the top level beside their own folders, marked "team_folder", with the person\'s access to it: viewer (look), editor (also change) or manager (also decide who gets in). Whoever has access to a team folder sees everything in it; "shared" marks other files and folders that people were given by name or by a public link. Not in the list: single files others shared with them, and confidential spaces. Never returns contents. Lists one folder (default the top level), or with recursive: true everything below it. Filter by type, age, size, name or starred.',
    schema: {
      type: 'object',
      properties: {
        folder: folderRef,
        recursive: { type: 'boolean' },
        category: { type: 'string', enum: CATEGORIES },
        older_than_days: { type: 'integer', minimum: 1, maximum: 36500, description: 'Only files not changed for this many days.' },
        larger_than_mb: { type: 'number', minimum: 0, maximum: 1_000_000 },
        name_contains: { type: 'string', maxLength: 200 },
        starred: { type: 'boolean' },
        limit: { type: 'integer', minimum: 1, maximum: 500 },
      },
      additionalProperties: false,
    },
  },
  {
    name: 'search_files',
    description: "Find files whose name or folder contains all the given words, in the person's own files and in the team folders they can open. Returns ids, folder paths, types and sizes.",
    schema: {
      type: 'object',
      properties: { query: { type: 'string', minLength: 1, maxLength: 200 }, limit: { type: 'integer', minimum: 1, maximum: 200 } },
      required: ['query'],
      additionalProperties: false,
    },
  },
  {
    name: 'find_duplicate_files',
    description: "Find likely duplicate files: same name and same size (contents are not compared), looked for within the person's own files and within each team folder they may change, never across them. Each group lists every copy with its id, folder and date, oldest first, and the space the extra copies take.",
    schema: { type: 'object', properties: { limit: { type: 'integer', minimum: 1, maximum: 100, description: 'Most groups to return (largest waste first).' } }, additionalProperties: false },
  },
  {
    name: 'read_file',
    description: 'Read the contents of a file in Files: text, Markdown, CSV, code, or Word, Excel and PowerPoint files. The person is asked to share it with you first. Pictures, PDFs, audio and video cannot be read this way (the person can attach them to a message instead).',
    schema: { type: 'object', properties: { id: { type: 'string', minLength: 1, maxLength: 100 } }, required: ['id'], additionalProperties: false },
  },
  {
    name: 'create_file_folder',
    description: 'Create a folder in Files: at the top level, inside another Files folder, or in a team folder. Workspace documents cannot go in it: they use create_workspace_folder. (New team folders are made by administrators.) The person approves it first.',
    schema: {
      type: 'object',
      properties: { name: { type: 'string', minLength: 1, maxLength: 120 }, parent: folderRef },
      required: ['name'],
      additionalProperties: false,
    },
  },
  {
    name: 'move_files',
    description: "Move one or more files into a Files folder (path, id, or empty for the top level of the person's own files). Up to 500 files per call. What goes into a team folder can be seen by everybody with access to it. When files go from the person's own files into a team folder, back, or from one team folder to another, their own shares and public links end. The person approves it first and can undo it.",
    schema: { type: 'object', properties: { file_ids: fileIds, folder: folderRef }, required: ['file_ids', 'folder'], additionalProperties: false },
  },
  {
    name: 'rename_file',
    description: 'Rename a file in Files. Give the full new name; the extension is kept if you leave it out. The person approves it first.',
    schema: { type: 'object', properties: { id: { type: 'string', minLength: 1, maxLength: 100 }, name: { type: 'string', minLength: 1, maxLength: 200 } }, required: ['id', 'name'], additionalProperties: false },
  },
  {
    name: 'rename_file_folder',
    description: 'Rename a folder in Files (by path or id). Team folders themselves are renamed by administrators, not here. The person approves it first.',
    schema: { type: 'object', properties: { folder: folderRef, name: { type: 'string', minLength: 1, maxLength: 120 } }, required: ['folder', 'name'], additionalProperties: false },
  },
  {
    name: 'trash_files',
    description: 'Move files to the Trash, for example extra copies of duplicates. They can be restored from there until it is emptied or the time the company keeps them for is over (the result says how long), and the person can undo it here. Nothing is deleted for good, and folders cannot be removed. The person approves it first.',
    schema: { type: 'object', properties: { file_ids: fileIds }, required: ['file_ids'], additionalProperties: false },
  },
  {
    name: 'star_files',
    description: 'Star or unstar files in Files, so they show under Starred. Only the person sees their stars. The person approves it first.',
    schema: { type: 'object', properties: { file_ids: fileIds, starred: { type: 'boolean' } }, required: ['file_ids', 'starred'], additionalProperties: false },
  },
  {
    name: 'get_app_settings',
    description: "Read the app's settings: theme, accent colour, density, text size, corner style, animations, language, time zone, date and time formats, first day of the week, and which notification emails are on. Security settings are never available. The person is asked once per conversation whether you may see them.",
    schema: { type: 'object', properties: {}, additionalProperties: false },
  },
  {
    name: 'update_app_settings',
    description: 'Change app settings. Give only what should change. theme: light, dark, midnight (pure black) or system; accent: the highlight colour; density: comfortable or compact; font_size; corners: how rounded the interface is; animations: on or off; language: interface language; timezone: an IANA zone like "Europe/Paris" or "auto"; date_format: dmy, mdy, ymd or auto; time_format: 12h, 24h or auto; week_start; notifications: emails when something is shared with the person, and when their storage fills up (sign-in alerts cannot be changed here). The person approves it first and can undo it.',
    schema: {
      type: 'object',
      properties: {
        theme: { type: 'string', enum: THEMES },
        accent: { type: 'string', enum: ACCENTS },
        density: { type: 'string', enum: DENSITIES },
        font_size: { type: 'string', enum: FONT_SIZES },
        corners: { type: 'string', enum: CORNERS },
        animations: { type: 'boolean' },
        language: { type: 'string', enum: LANGUAGES },
        timezone: { type: 'string', minLength: 1, maxLength: 64 },
        date_format: { type: 'string', enum: DATE_FORMATS },
        time_format: { type: 'string', enum: TIME_FORMATS },
        week_start: { type: 'string', enum: WEEK_STARTS },
        notifications: {
          type: 'object',
          properties: Object.fromEntries(EDITABLE_NOTIFICATIONS.map((k) => [k, { type: 'boolean' } as Schema])),
          additionalProperties: false,
        },
      },
      additionalProperties: false,
    },
  },
]

export const APP_READ_ONLY = ['storage_overview', 'list_files', 'search_files', 'find_duplicate_files', 'read_file', 'get_app_settings']

// ── Gates ─────────────────────────────────────────────────────────────────────

export async function needFiles(ctx: ToolContext): Promise<ToolOutcome | null> {
  if (ctx.conversation.access.files) return null
  const answer = await ctx.ask({ kind: 'files' })
  if (answer === 'allow') { ctx.conversation.access.files = true; return null }
  if (answer === 'stopped') return stopped(ctx)
  return {
    content: 'The person did not allow access to their Files in this conversation. Do not ask again; continue without it and say what you could not do.',
    isError: false, status: 'declined', summary: ctx.t('ai.tool.filesDeclined'),
  }
}

async function needSettings(ctx: ToolContext): Promise<ToolOutcome | null> {
  if (ctx.conversation.access.settings) return null
  const answer = await ctx.ask({ kind: 'settings' })
  if (answer === 'allow') { ctx.conversation.access.settings = true; return null }
  if (answer === 'stopped') return stopped(ctx)
  return {
    content: 'The person did not allow you to see their settings. You can still propose a change with update_app_settings, which they approve or decline.',
    isError: false, status: 'declined', summary: ctx.t('ai.tool.settingsDeclined'),
  }
}

export async function needFileShare(ctx: ToolContext, file: DriveFile): Promise<ToolOutcome | null> {
  const a = ctx.conversation.access
  if (a.shareAllFiles || (a.sharedFiles ?? []).includes(file.id)) return null
  const answer = await ctx.ask({ kind: 'share', docs: [{ id: file.id, title: file.name, kind: 'file' }] })
  if (answer === 'allow_all') a.shareAllFiles = true
  if (answer === 'allow' || answer === 'allow_all') { a.sharedFiles = [...(a.sharedFiles ?? []), file.id]; return null }
  if (answer === 'stopped') return stopped(ctx)
  return {
    content: `The person chose not to share "${file.name}" (${file.id}). Do not ask for it again; continue with what you have.`,
    isError: false, status: 'declined', summary: ctx.t('ai.tool.shareDeclined', { name: file.name }),
  }
}

/** Changes in a team folder need more than the right to look at it. The server
 *  would refuse; this says it before the person is asked. */
export function mayChange(ctx: ToolContext, folderIds: Iterable<string | null>): ToolOutcome | null {
  for (const id of new Set(folderIds)) {
    const team = ctx.files.teamOf(id)
    if (team?.team === 'viewer') {
      return fail(`The person may only look at the team folder "${team.name}", not change anything in it. Nothing was done.`, ctx.t('ai.tool.onlyLook', { name: team.name }))
    }
  }
  return null
}

// ── What a change means for other people ──────────────────────────────────────

const namesOf = (ctx: ToolContext, folders: Iterable<DriveFolder>) => {
  const paths = [...new Set(folders)].map((f) => ctx.files.path(f.id))
  return paths.length > 3 ? `${paths.slice(0, 3).join(', ')}, …` : paths.join(', ')
}

/** Something new comes into this folder. */
export function comesInto(ctx: ToolContext, folderId: string | null): ForOthers | undefined {
  const [open] = ctx.files.openTo(folderId)
  return open && { into: ctx.files.path(open.id) }
}

/** Something changes where it lies. `given`: others have the very file. */
export function staysIn(ctx: ToolContext, folderId: string | null, given = false): ForOthers | undefined {
  const [open] = ctx.files.openTo(folderId)
  if (!open && !given) return undefined
  return { ...(open ? { within: ctx.files.path(open.id) } : {}), ...(given ? { given } : {}) }
}

function moved(ctx: ToolContext, files: readonly DriveFile[], to: string | null): ForOthers | undefined {
  const there = ctx.files.openTo(to)
  const into: DriveFolder[] = []
  const outOf: DriveFolder[] = []
  const within: DriveFolder[] = []
  let sharesEnd = false
  for (const f of files) {
    const here = ctx.files.openTo(f.folderId)
    const gained = there.find((o) => !here.includes(o))
    const lost = here.find((o) => !there.includes(o))
    if (gained) into.push(gained)
    if (lost) outOf.push(lost)
    if (!gained && !lost && there[0]) within.push(there[0])
    if (f.shared && ctx.files.teamOf(f.folderId) !== ctx.files.teamOf(to)) sharesEnd = true
  }
  if (!into.length && !outOf.length && !within.length && !sharesEnd) return undefined
  return {
    ...(into.length ? { into: namesOf(ctx, into) } : {}),
    ...(outOf.length ? { outOf: namesOf(ctx, outOf) } : {}),
    ...(within.length ? { within: namesOf(ctx, within) } : {}),
    ...(sharesEnd ? { sharesEnd } : {}),
  }
}

function gone(ctx: ToolContext, files: readonly DriveFile[]): ForOthers | undefined {
  const outOf = files.flatMap((f) => ctx.files.openTo(f.folderId).slice(0, 1))
  const given = files.some((f) => f.shared)
  if (!outOf.length && !given) return undefined
  return { ...(outOf.length ? { outOf: namesOf(ctx, outOf) } : {}), ...(given ? { given } : {}) }
}

// ── Helpers ───────────────────────────────────────────────────────────────────

export function where(ctx: ToolContext, folderId: string | null): string {
  return folderId ? ctx.files.path(folderId) || '(unknown folder)' : '(top level)'
}

/** For a preview: null is the top level. */
export const pathOf = (ctx: ToolContext, folderId: string | null) => (folderId ? ctx.files.path(folderId) : null)

export function describeFile(ctx: ToolContext, f: DriveFile) {
  return {
    id: f.id,
    name: f.name,
    folder: where(ctx, f.folderId),
    type: f.category,
    size: formatBytes(f.size),
    modified: date(f.updatedAt),
    ...(f.starred ? { starred: true } : {}),
    ...(f.shared ? { shared: true } : {}),
  }
}

export function folderLabel(ctx: ToolContext, id: string | null): string {
  return id ? ctx.files.path(id) : ctx.t('ai.topLevelName')
}

/** Known files for the given ids, or an error naming the ones that are not. */
export function pickFiles(ctx: ToolContext, ids: string[]): DriveFile[] | ToolOutcome {
  const unique = [...new Set(ids)]
  const found = unique.map((id) => ctx.files.file(id)).filter((f): f is DriveFile => !!f)
  const missing = unique.filter((id) => !ctx.files.file(id))
  if (missing.length) {
    return fail(`No file has the id${missing.length > 1 ? 's' : ''} ${missing.slice(0, 10).join(', ')}. Use ids from list_files, search_files or find_duplicate_files (the list may have changed: list again).`, ctx.t('ai.tool.notFound'))
  }
  return found
}

export function batchReport(done: number, failed: { id: string; reason: string }[]): string {
  if (!failed.length) return ''
  const sample = failed.slice(0, 5).map((f) => `${f.id}: ${f.reason}`).join('; ')
  return ` ${failed.length} could not be done (${sample}${failed.length > 5 ? '; …' : ''}).${done === 0 ? ' Nothing was changed.' : ''}`
}

/** What a list does not show, so that nobody takes it for everything. */
function gaps(ctx: ToolContext) {
  return {
    ...(ctx.files.truncated ? { note: 'There are more files than one listing holds; the most recently changed ones are included.' } : {}),
    ...(ctx.files.unread.length ? { team_folders_not_read: `These could not be read just now, so nothing of them is in this answer: ${ctx.files.unread.join(', ')}` } : {}),
  }
}

// ── Files ─────────────────────────────────────────────────────────────────────

async function storageOverview(_input: Input, ctx: ToolContext): Promise<ToolOutcome> {
  const gate = await needFiles(ctx)
  if (gate) return gate
  try {
    await ctx.files.ensure(0)
    const { mine: s, teams } = await ctx.files.storage()
    const added = s.growth.reduce((n, g) => n + g.bytes, 0)
    const percent = s.quota ? Math.round((s.used / s.quota) * 1000) / 10 : 0
    const out = {
      used: formatBytes(s.used),
      ...(s.quota === null
        ? { total: 'no limit' }
        : { total: formatBytes(s.quota), percent_used: percent, free: formatBytes(Math.max(0, s.quota - s.used - s.reserved)) }),
      files: s.file_count,
      folders: s.folder_count,
      by_type: s.categories.filter((c) => c.count > 0).sort((a, b) => b.size_bytes - a.size_bytes)
        .map((c) => ({ type: c.category, files: c.count, size: formatBytes(c.size_bytes) })),
      largest_files: s.largest_files.map((f) => {
        const known = ctx.files.file(f.id)
        return { id: f.id, name: f.name, size: formatBytes(f.size_bytes), folder: known ? where(ctx, known.folderId) : '' }
      }),
      likely_duplicates: { groups: s.duplicate_groups, extra_copies: s.duplicate_extra_copies, reclaimable: formatBytes(s.duplicate_reclaimable) },
      untouched_for_180_days: { files: s.stale_count, size: formatBytes(s.stale_size) },
      earlier_versions: { count: s.version_count, size: formatBytes(s.version_size) },
      trash: { files: s.trash_count, size: formatBytes(s.trash_size), note: `counts toward storage until it is emptied; what lies in it is deleted for good after ${ctx.files.trashDays} days` },
      also_counted: { folder_backups: formatBytes(s.backup_size), workspace_documents: formatBytes(s.document_size), assistant_conversations: formatBytes(s.conversation_size) },
      added_in_last_30_days: formatBytes(added),
      ...(teams.length ? { team_folders: teams.map((f) => ({ name: f.name, access: f.role, used: formatBytes(f.used), total: f.quota === null ? 'no limit' : formatBytes(f.quota) })) } : {}),
    }
    return ok(JSON.stringify(out), s.quota === null
      ? ctx.t('ai.tool.storageNoLimit', { used: out.used })
      : ctx.t('ai.tool.storage', { used: out.used, total: out.total, percent }))
  } catch (err) {
    return workspaceFailure(ctx, err, 'ai.tool.storageFailed')
  }
}

async function listFiles(input: Input, ctx: ToolContext): Promise<ToolOutcome> {
  const gate = await needFiles(ctx)
  if (gate) return gate
  await ctx.files.ensure(5_000)
  let folderId: string | null = null
  if (typeof input.folder === 'string' && input.folder.trim()) {
    const f = ctx.files.resolveFolder(input.folder)
    if ('error' in f) return fail(f.error, ctx.t('ai.tool.folderMissing', { name: input.folder }))
    folderId = f.id
  }
  const recursive = input.recursive === true
  const scope = recursive ? ctx.files.subtree(folderId) : new Set<string | null>([folderId])
  const now = Date.now()
  const words = typeof input.name_contains === 'string' ? input.name_contains.toLowerCase().split(/\s+/).filter(Boolean) : []
  let files = ctx.files.fileList.filter((f) => scope.has(f.folderId))
  if (typeof input.category === 'string') files = files.filter((f) => f.category === input.category)
  if (typeof input.older_than_days === 'number') files = files.filter((f) => now - new Date(f.updatedAt).getTime() > (input.older_than_days as number) * 86_400_000)
  if (typeof input.larger_than_mb === 'number') files = files.filter((f) => f.size > (input.larger_than_mb as number) * 1024 * 1024)
  if (words.length) files = files.filter((f) => words.every((w) => f.name.toLowerCase().includes(w)))
  if (typeof input.starred === 'boolean') files = files.filter((f) => f.starred === input.starred)
  files = [...files].sort((a, b) => b.updatedAt.localeCompare(a.updatedAt))
  const limit = typeof input.limit === 'number' ? input.limit : 100
  const inside = new Map<string | null, number>()
  for (const f of ctx.files.fileList) inside.set(f.folderId, (inside.get(f.folderId) ?? 0) + 1)
  const folders = ctx.files.folderList
    .filter((f) => (recursive ? scope.has(f.id) && f.id !== folderId : f.parentId === folderId))
    .map((f) => ({
      id: f.id, path: ctx.files.path(f.id), files: inside.get(f.id) ?? 0,
      ...(f.team ? { team_folder: true, access: f.team } : {}), ...(f.shared ? { shared: true } : {}),
    }))
  const out = {
    folder: where(ctx, folderId),
    ...(recursive ? { recursive: true } : {}),
    folders,
    files: files.slice(0, limit).map((f) => describeFile(ctx, f)),
    total_files: files.length,
    ...(files.length > limit ? { truncated: `showing ${limit} of ${files.length}; filter, or raise the limit up to 500` } : {}),
    ...gaps(ctx),
  }
  return ok(JSON.stringify(out), ctx.t('ai.tool.filesListed', { count: files.length, folder: folderLabel(ctx, folderId) }))
}

async function searchFiles(input: Input, ctx: ToolContext): Promise<ToolOutcome> {
  const gate = await needFiles(ctx)
  if (gate) return gate
  await ctx.files.ensure(5_000)
  const query = String(input.query).trim()
  const words = query.toLowerCase().split(/\s+/).filter(Boolean)
  const limit = typeof input.limit === 'number' ? input.limit : 50
  const hits = ctx.files.fileList
    .filter((f) => words.every((w) => f.name.toLowerCase().includes(w) || where(ctx, f.folderId).toLowerCase().includes(w)))
    .sort((a, b) => b.updatedAt.localeCompare(a.updatedAt))
  return ok(
    JSON.stringify({ query, results: hits.slice(0, limit).map((f) => describeFile(ctx, f)), total: hits.length, ...gaps(ctx) }),
    ctx.t('ai.tool.filesFound', { count: hits.length, query }),
  )
}

async function findDuplicates(input: Input, ctx: ToolContext): Promise<ToolOutcome> {
  const gate = await needFiles(ctx)
  if (gate) return gate
  await ctx.files.ensure(0)
  // Each space for itself: what a team has is not a spare copy of what lies in
  // somebody's own files, even when it is the same.
  const spaces = new Map<string | null, DriveFile[]>()
  for (const f of ctx.files.fileList) {
    const team = ctx.files.teamOf(f.folderId)
    if (team?.team === 'viewer') continue
    const files = spaces.get(team?.id ?? null)
    if (files) files.push(f)
    else spaces.set(team?.id ?? null, [f])
  }
  const waste = (g: DriveFile[]) => (g.length - 1) * g[0].size
  const groups = [...spaces.values()].flatMap((files) => duplicateGroups(files)).sort((a, b) => waste(b) - waste(a))
  const limit = typeof input.limit === 'number' ? input.limit : 30
  const reclaim = groups.reduce((n, g) => n + waste(g), 0)
  const out = {
    groups: groups.slice(0, limit).map((g) => ({
      name: g[0].name,
      size_each: formatBytes(g[0].size),
      // Full timestamps and explicit flags: copies are often uploaded within the
      // same minute, and "keep the oldest" must not come down to a guess.
      copies: g.map((f, i) => ({
        id: f.id, folder: where(ctx, f.folderId), uploaded: f.createdAt,
        ...(i === 0 ? { oldest: true } : {}), ...(i === g.length - 1 ? { newest: true } : {}),
        ...(f.starred ? { starred: true } : {}), ...(f.shared ? { shared: true } : {}),
      })),
    })),
    total_groups: groups.length,
    reclaimable_if_extra_copies_go: formatBytes(reclaim),
    note: 'Same name and size; the contents were not compared. To clean up, keep one copy of each (usually the oldest, a shared or starred one, or the one in the best folder) and move the others to the Trash with trash_files, after the person agrees.',
    ...gaps(ctx),
  }
  return ok(JSON.stringify(out), ctx.t('ai.tool.duplicates', { groups: groups.length, size: formatBytes(reclaim) }))
}

async function readFile(input: Input, ctx: ToolContext): Promise<ToolOutcome> {
  const gate = await needFiles(ctx)
  if (gate) return gate
  await ctx.files.ensure(5_000)
  const picked = pickFiles(ctx, [String(input.id)])
  if (isOutcome(picked)) return picked
  const file = picked[0]
  const share = await needFileShare(ctx, file)
  if (share) return share
  try {
    const { text } = await ctx.files.readText(file.id, ctx.signal)
    return ok(`"${file.name}" (${file.category}, ${formatBytes(file.size)}, folder: ${where(ctx, file.folderId)})\n\n${text}`, ctx.t('ai.tool.fileRead', { name: file.name }))
  } catch (err) {
    return workspaceFailure(ctx, err, 'ai.tool.readFailed')
  }
}

const cleanName = (name: unknown) => cleanTitle(name).replace(/[\\/]/g, '-')

async function createFileFolder(input: Input, ctx: ToolContext): Promise<ToolOutcome> {
  const gate = await needFiles(ctx)
  if (gate) return gate
  await ctx.files.ensure()
  const name = cleanName(input.name).slice(0, 120)
  if (!name) return fail('The folder name is empty.', ctx.t('ai.tool.folderFailed'))
  const parent = ctx.files.resolveFolder(input.parent as string | undefined)
  if ('error' in parent) return fail(parent.error, ctx.t('ai.tool.folderMissing', { name: String(input.parent) }))
  const existing = ctx.files.folderList.find((f) => f.parentId === parent.id && f.name.trim().toLowerCase() === name.toLowerCase())
  if (existing) return ok(`A folder "${ctx.files.path(existing.id)}" already exists (id ${existing.id}); use it.`, ctx.t('ai.tool.folderExists', { name: existing.name }))
  const refused = mayChange(ctx, [parent.id])
  if (refused) return refused
  const approved = await needApproval(ctx, { type: 'file-folder', name, parent: pathOf(ctx, parent.id), others: comesInto(ctx, parent.id) })
  if (approved) return approved
  try {
    const folder = await ctx.files.createFolder(name, parent.id)
    return ok(`Created the folder "${ctx.files.path(folder.id)}" with id ${folder.id}.`, ctx.t('ai.tool.folderCreated', { name }), { kind: 'file-folder', folderId: folder.id })
  } catch (err) {
    return workspaceFailure(ctx, err, 'ai.tool.folderFailed')
  }
}

async function moveFiles(input: Input, ctx: ToolContext): Promise<ToolOutcome> {
  const gate = await needFiles(ctx)
  if (gate) return gate
  await ctx.files.ensure()
  const picked = pickFiles(ctx, input.file_ids as string[])
  if (isOutcome(picked)) return picked
  const target = ctx.files.resolveFolder(input.folder as string)
  if ('error' in target) return fail(target.error, ctx.t('ai.tool.folderMissing', { name: String(input.folder) }))
  const moving = picked.filter((f) => f.folderId !== target.id)
  if (!moving.length) return ok('Those files are already there.', ctx.t('ai.tool.filesAlreadyThere'))
  const refused = mayChange(ctx, [target.id, ...moving.map((f) => f.folderId)])
  if (refused) return refused
  const others = moved(ctx, moving, target.id)
  const approved = await needApproval(ctx, {
    type: 'files-move', target: pathOf(ctx, target.id), count: moving.length, others,
    files: moving.slice(0, 40).map((f) => ({ name: f.name, from: pathOf(ctx, f.folderId) })),
  })
  if (approved) return approved
  const before = new Map(moving.map((f) => [f.id, f.folderId]))
  const r = await ctx.files.move([...before.keys()], target.id, ctx.signal)
  const placements = Object.fromEntries(r.done.map((id) => [id, before.get(id) ?? null]))
  const dest = target.id ? `"${ctx.files.path(target.id)}"` : 'the top level'
  const ended = others?.sharesEnd ? ' Their own shares and public links ended with it, and undoing the move does not bring them back.' : ''
  const content = `Moved ${r.done.length} of ${moving.length} file(s) to ${dest}.${ended}${batchReport(r.done.length, r.failed)}`
  if (!r.done.length) return fail(content, ctx.t('ai.tool.moveFailed'))
  return ok(content, ctx.t('ai.tool.filesMoved', { count: r.done.length, folder: folderLabel(ctx, target.id) }), { kind: 'files-move', placements, fileIds: r.done })
}

async function renameFile(input: Input, ctx: ToolContext): Promise<ToolOutcome> {
  const gate = await needFiles(ctx)
  if (gate) return gate
  await ctx.files.ensure()
  const picked = pickFiles(ctx, [String(input.id)])
  if (isOutcome(picked)) return picked
  const file = picked[0]
  let name = cleanName(input.name)
  if (!name) return fail('The new name is empty.', ctx.t('ai.tool.renameFailed'))
  const ext = /\.[A-Za-z0-9]{1,8}$/.exec(file.name)?.[0]
  if (ext && !/\.[A-Za-z0-9]{1,8}$/.test(name)) name += ext
  if (name === file.name) return ok('It already has that name.', ctx.t('ai.tool.noChange', { name }))
  const refused = mayChange(ctx, [file.folderId])
  if (refused) return refused
  const previous = file.name
  const approved = await needApproval(ctx, { type: 'file-rename', before: previous, after: name, others: staysIn(ctx, file.folderId, file.shared) })
  if (approved) return approved
  try {
    await ctx.files.rename(file.id, name)
    return ok(`Renamed to "${name}".`, ctx.t('ai.tool.renamed', { from: previous, to: name }), { kind: 'file-rename', fileIds: [file.id], previous })
  } catch (err) {
    return workspaceFailure(ctx, err, 'ai.tool.renameFailed')
  }
}

async function renameFileFolder(input: Input, ctx: ToolContext): Promise<ToolOutcome> {
  const gate = await needFiles(ctx)
  if (gate) return gate
  await ctx.files.ensure()
  const f = ctx.files.resolveFolder(input.folder as string)
  if ('error' in f) return fail(f.error, ctx.t('ai.tool.folderMissing', { name: String(input.folder) }))
  const folder = f.id ? ctx.files.folder(f.id) : undefined
  if (!folder) return fail('The top level cannot be renamed.', ctx.t('ai.tool.renameFailed'))
  if (folder.team) return fail(`"${folder.name}" is a team folder: an administrator renames it in Administration.`, ctx.t('ai.tool.renameFailed'))
  const name = cleanName(input.name).slice(0, 120)
  if (!name) return fail('The new name is empty.', ctx.t('ai.tool.renameFailed'))
  if (name === folder.name) return ok('It already has that name.', ctx.t('ai.tool.noChange', { name }))
  const refused = mayChange(ctx, [folder.id])
  if (refused) return refused
  const approved = await needApproval(ctx, { type: 'folder-rename', before: ctx.files.path(folder.id), after: name, others: staysIn(ctx, folder.id) })
  if (approved) return approved
  const previous = folder.name
  try {
    await ctx.files.rename(folder.id, name)
    return ok(`Renamed the folder to "${name}".`, ctx.t('ai.tool.renamed', { from: previous, to: name }), { kind: 'folder-rename', folderId: folder.id, previous })
  } catch (err) {
    return workspaceFailure(ctx, err, 'ai.tool.renameFailed')
  }
}

async function trashFiles(input: Input, ctx: ToolContext): Promise<ToolOutcome> {
  const gate = await needFiles(ctx)
  if (gate) return gate
  await ctx.files.ensure()
  const picked = pickFiles(ctx, input.file_ids as string[])
  if (isOutcome(picked)) return picked
  const refused = mayChange(ctx, picked.map((f) => f.folderId))
  if (refused) return refused
  const days = ctx.files.trashDays
  const approved = await needApproval(ctx, {
    type: 'files-trash', count: picked.length, totalSize: picked.reduce((n, f) => n + f.size, 0), days, others: gone(ctx, picked),
    files: picked.slice(0, 40).map((f) => ({ name: f.name, folder: pathOf(ctx, f.folderId), size: f.size })),
  })
  if (approved) return approved
  const r = await ctx.files.trash(picked.map((f) => f.id), ctx.signal)
  const content = `Moved ${r.done.length} of ${picked.length} file(s) to the Trash; they can be restored for ${days} days, unless the Trash is emptied before.${batchReport(r.done.length, r.failed)}`
  if (!r.done.length) return fail(content, ctx.t('ai.tool.trashFailed'))
  return ok(content, ctx.t('ai.tool.trashed', { count: r.done.length }), { kind: 'files-trash', fileIds: r.done, entries: r.entries })
}

async function starFiles(input: Input, ctx: ToolContext): Promise<ToolOutcome> {
  const gate = await needFiles(ctx)
  if (gate) return gate
  await ctx.files.ensure()
  const picked = pickFiles(ctx, input.file_ids as string[])
  if (isOutcome(picked)) return picked
  const starred = input.starred === true
  const changing = picked.filter((f) => f.starred !== starred)
  if (!changing.length) return ok(`They are already ${starred ? 'starred' : 'not starred'}.`, ctx.t('ai.tool.filesAlreadyThere'))
  const approved = await needApproval(ctx, { type: 'files-star', starred, count: changing.length, files: changing.slice(0, 40).map((f) => ({ name: f.name })) })
  if (approved) return approved
  const r = await ctx.files.setStarred(changing.map((f) => f.id), starred, ctx.signal)
  const content = `${starred ? 'Starred' : 'Unstarred'} ${r.done.length} file(s).${batchReport(r.done.length, r.failed)}`
  if (!r.done.length) return fail(content, ctx.t('ai.tool.starFailed'))
  return ok(content, ctx.t(starred ? 'ai.tool.starred' : 'ai.tool.unstarred', { count: r.done.length }), { kind: 'files-star', fileIds: r.done, starred })
}

// ── Settings ──────────────────────────────────────────────────────────────────

async function getAppSettings(_input: Input, ctx: ToolContext): Promise<ToolOutcome> {
  if (!ctx.settings) return fail('Settings are not available right now.', ctx.t('ai.tool.settingsUnavailable'))
  const gate = await needSettings(ctx)
  if (gate) return gate
  try {
    const s = await ctx.settings.read()
    const out = {
      appearance: { theme: s.theme, accent: s.accent, density: s.density, font_size: s.font_size, corners: s.corners, animations: s.animations },
      language: s.language,
      region: { timezone: s.timezone, date_format: s.date_format, time_format: s.time_format, week_start: s.week_start },
      notifications: s.notifications ?? 'could not be loaded',
      note: 'Appearance and language apply to this device. Security settings (password, two-factor, passkeys, recovery, sessions) are not available to the assistant, and sign-in alerts can only be changed in Settings.',
    }
    return ok(JSON.stringify(out), ctx.t('ai.tool.settingsRead'))
  } catch (err) {
    return workspaceFailure(ctx, err, 'ai.tool.settingsFailed')
  }
}

const SETTING_KEYS = ['theme', 'accent', 'density', 'font_size', 'corners', 'animations', 'language', 'timezone', 'date_format', 'time_format', 'week_start'] as const

async function updateAppSettings(input: Input, ctx: ToolContext): Promise<ToolOutcome> {
  if (!ctx.settings) return fail('Settings are not available right now.', ctx.t('ai.tool.settingsUnavailable'))
  const patch: SettingsPatch = {}
  for (const key of SETTING_KEYS) if (input[key] !== undefined) (patch as Record<string, unknown>)[key] = input[key]
  if (input.notifications && typeof input.notifications === 'object') patch.notifications = input.notifications as SettingsPatch['notifications']
  if (!Object.keys(patch).length) return fail('Nothing to change: give at least one setting.', ctx.t('ai.tool.badInput'))
  if (patch.timezone !== undefined && !isValidTimeZone(patch.timezone)) {
    return fail(`"${patch.timezone}" is not a time zone this browser knows. Use an IANA name such as "Europe/Paris" or "America/New_York", or "auto".`, ctx.t('ai.tool.badInput'))
  }
  try {
    const current = await ctx.settings.read()
    if (patch.notifications && !current.notifications) return fail('Notification settings could not be loaded, so they were not changed.', ctx.t('ai.tool.settingsFailed'))
    const changes = diffSettings(current, patch)
    if (!changes.length) return ok('Those settings already have those values.', ctx.t('ai.tool.settingsSame'))
    const approved = await needApproval(ctx, { type: 'settings', changes })
    if (approved) return approved
    const back = inversePatch(current, patch)
    await ctx.settings.apply(patch)
    return ok(
      `Changed: ${changes.map((c) => `${c.key} ${c.before} → ${c.after}`).join(', ')}.`,
      ctx.t('ai.tool.settingsChanged', { count: changes.length }),
      { kind: 'settings', settingsBefore: back as Record<string, unknown> },
    )
  } catch (err) {
    return workspaceFailure(ctx, err, 'ai.tool.settingsFailed')
  }
}

export const APP_RUNNERS: Record<string, Runner> = {
  storage_overview: storageOverview,
  list_files: listFiles,
  search_files: searchFiles,
  find_duplicate_files: findDuplicates,
  read_file: readFile,
  create_file_folder: createFileFolder,
  move_files: moveFiles,
  rename_file: renameFile,
  rename_file_folder: renameFileFolder,
  trash_files: trashFiles,
  star_files: starFiles,
  get_app_settings: getAppSettings,
  update_app_settings: updateAppSettings,
}

/** Running labels for the activity list, by tool. */
export const APP_RUNNING_KEYS: Record<string, TranslationKey> = {
  storage_overview: 'ai.run.storage_overview',
  list_files: 'ai.run.list_files',
  search_files: 'ai.run.search_files',
  find_duplicate_files: 'ai.run.find_duplicate_files',
  read_file: 'ai.run.read_file',
  create_file_folder: 'ai.run.create_folder',
  move_files: 'ai.run.move_files',
  rename_file: 'ai.run.rename_file',
  rename_file_folder: 'ai.run.rename_file',
  trash_files: 'ai.run.trash_files',
  star_files: 'ai.run.star_files',
  get_app_settings: 'ai.run.get_app_settings',
  update_app_settings: 'ai.run.update_app_settings',
}
