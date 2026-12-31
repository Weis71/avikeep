// services/ai/xwork/tools.ts — XWork's tools, and the one door they run through.
//
// XWork shares the Workspace and Files tools of the general agent (same gates,
// same validation, same undo) and adds its own for documents: reading any file
// in parts (PDFs and images given to the model as themselves), creating Word,
// Excel, PowerPoint, CSV, Markdown and text files, saving a new version of one,
// copying files, and exporting Workspace documents to Files.
//
// Everything still runs here, in the browser, and what the person has not
// shared never reaches Anthropic. App settings are not part of XWork at all.
//
// What changes without asking is decided by policy.ts, except for one thing:
// what other people get to see is always asked, and so is every step that takes
// a private text out of its end-to-end encryption (needApproval in ../tools).
// On top of that, one request never runs the same change twice and stops after
// a fixed number of changes, so a confused model cannot loop over the person's
// files.

import { decodeText } from '../../../utils/decodeText'
import { buildCsv, buildOfficeFile } from '../../../utils/workspace/office'
import type { DocumentBody, SpreadsheetBody } from '../../../utils/workspace/localProvider'
import type { TranslationKey } from '../../../i18n'
import {
  APP_DEFS, APP_RUNNERS, batchReport, comesInto, describeFile, folderLabel, mayChange, needFileShare, needFiles, pathOf, pickFiles, staysIn, where,
} from '../appTools'
import { readAttachment } from '../attachments'
import { documentToMarkdown } from '../docText'
import { WorkspaceError } from '../errors'
import { formatBytes, type DriveFile } from '../fileIndex'
import { validate, type Schema } from '../schema'
import {
  WORKSPACE_DEFS, WORKSPACE_READ_ONLY, WORKSPACE_RUNNERS, cleanTitle, date, fail, isOutcome, needApproval, needWorkspace, ok, stopped, workspaceFailure,
  type Input, type Runner, type ToolContext, type ToolDef, type ToolOutcome,
} from '../tools'
import type { WireTool } from '../types'
import { CONTENT_FIELD, MIME_OF, OUTPUT_FORMATS, buildFile, canReplace, extensionOf, versionFormat, withExtension, type FileContent, type OutputFormat } from './build'
import { ExtractError, docxToMarkdown, xlsxToText } from './extract'
import { MAX_WRITES_PER_REQUEST, fingerprint } from './policy'

// ── Limits ────────────────────────────────────────────────────────────────────

/** Largest PDF and image given to the model as the file itself. */
export const PDF_LIMIT = 10 * 1024 * 1024
export const IMAGE_LIMIT = 5 * 1024 * 1024
/** Largest file fetched to extract its text. */
const TEXT_SOURCE_LIMIT = 40 * 1024 * 1024
const DEFAULT_CHARS = 40_000
const MAX_CHARS = 100_000
const COPY_MOST = 200

// ── Reading: what kind of file is it? ─────────────────────────────────────────

type ReadKind = 'pdf' | 'image' | 'docx' | 'xlsx' | 'pptx' | 'text' | 'legacy' | 'unsupported'

const IMAGE_MIME: Record<string, string> = { png: 'image/png', jpg: 'image/jpeg', jpeg: 'image/jpeg', gif: 'image/gif', webp: 'image/webp' }
const TEXT_EXT = new Set([
  'txt', 'md', 'markdown', 'csv', 'tsv', 'json', 'xml', 'yaml', 'yml', 'toml', 'ini', 'log', 'html', 'htm', 'css', 'rtf',
  'js', 'jsx', 'ts', 'tsx', 'mjs', 'py', 'go', 'java', 'kt', 'c', 'h', 'cpp', 'hpp', 'cs', 'rs', 'rb', 'php', 'swift',
  'sql', 'sh', 'ps1', 'bat', 'r', 'scala', 'lua', 'dart', 'vue', 'svelte', 'tex', 'srt', 'vtt', 'eml', 'ics', 'vcf',
])

export function readKind(file: Pick<DriveFile, 'name' | 'mime'>): ReadKind {
  const ext = extensionOf(file.name)
  const mime = file.mime.toLowerCase()
  if (ext === 'pdf' || mime === 'application/pdf') return 'pdf'
  if (IMAGE_MIME[ext] || Object.values(IMAGE_MIME).includes(mime)) return 'image'
  if (ext === 'docx' || ext === 'docm') return 'docx'
  if (ext === 'xlsx' || ext === 'xlsm') return 'xlsx'
  if (ext === 'pptx') return 'pptx'
  if (ext === 'doc' || ext === 'xls' || ext === 'ppt') return 'legacy'
  if (TEXT_EXT.has(ext) || mime.startsWith('text/') || mime === 'application/json') return 'text'
  return 'unsupported'
}

export function bytesToBase64(bytes: Uint8Array): string {
  let binary = ''
  for (let i = 0; i < bytes.length; i += 0x8000) {
    binary += String.fromCharCode(...bytes.subarray(i, i + 0x8000))
  }
  return btoa(binary)
}

/** A file's contents as text, for the kinds that are read as text. */
export async function extractText(kind: ReadKind, file: Pick<DriveFile, 'name' | 'mime'>, blob: Blob): Promise<string> {
  switch (kind) {
    case 'docx': return docxToMarkdown(await blob.arrayBuffer())
    case 'xlsx': return xlsxToText(await blob.arrayBuffer())
    case 'pptx': {
      const read = await readAttachment(new File([blob], file.name, { type: file.mime }))
      if ('error' in read || read.block.data) throw new ExtractError('This presentation could not be read.')
      return read.block.text ?? ''
    }
    case 'text': {
      const text = decodeText(await blob.arrayBuffer())
      if (text.includes('\u0000')) throw new ExtractError('This file is not text.')
      return text
    }
    default:
      throw new ExtractError('This kind of file cannot be read as text.')
  }
}

// ── Definitions ───────────────────────────────────────────────────────────────

const idField: Schema = { type: 'string', minLength: 1, maxLength: 100, description: 'File id from list_files, search_files, find_duplicate_files, or a file the person selected.' }
const filesFolder: Schema = { type: 'string', maxLength: 500, description: 'A Files folder: its path like "Finance/2024", its id, or a name only one folder has. Omit or leave empty for the top level.' }
const rowsField: Schema = { type: 'array', maxItems: 5000, items: { type: 'array', maxItems: 100, items: { type: 'string', maxLength: 10_000 } } }
const contentFields: Record<string, Schema> = {
  markdown: { type: 'string', maxLength: 300_000, description: 'docx and md: the document in Markdown (headings, lists, tables, bold, italic, links).' },
  text: { type: 'string', maxLength: 300_000, description: 'txt: the plain text.' },
  sheets: {
    type: 'array', minItems: 1, maxItems: 20, description: 'xlsx: one entry per sheet. The first row of each sheet is its header.',
    items: { type: 'object', properties: { name: { type: 'string', maxLength: 31 }, rows: rowsField }, required: ['rows'], additionalProperties: false },
  },
  rows: { ...rowsField, description: 'csv (or a one-sheet xlsx): rows of cells, header first. Numbers as plain digits, dates as YYYY-MM-DD, formulas starting with "=".' },
  slides: {
    type: 'array', minItems: 1, maxItems: 100, description: 'pptx: each slide has a title and a body with one bullet per line.',
    items: { type: 'object', properties: { title: { type: 'string', maxLength: 300 }, body: { type: 'string', maxLength: 8000 } }, required: ['title'], additionalProperties: false },
  },
}

const XWORK_OWN_DEFS: ToolDef[] = [
  {
    name: 'get_file_details',
    description: 'Details of one file in Files: name, type, size, folder, when it was uploaded and changed, whether it is starred or shared, other files with the same name and size (likely copies), and whether XWork can read it. Never returns contents.',
    schema: { type: 'object', properties: { id: idField }, required: ['id'], additionalProperties: false },
  },
  {
    name: 'read_file',
    description: `Read a file in Files. The person is asked to share it with you first, unless they selected it. A PDF (up to ${PDF_LIMIT / 1024 / 1024} MB) or an image (PNG, JPEG, GIF or WebP, up to ${IMAGE_LIMIT / 1024 / 1024} MB) comes to you as the file itself, so you can read scanned pages. Word (tables included), Excel (every sheet, with cell references), PowerPoint, CSV, Markdown, text and code files come as text, in parts of up to max_chars characters: continue with the offset the result gives. Old binary formats (.doc, .xls, .ppt), audio, video and archives cannot be read.`,
    schema: {
      type: 'object',
      properties: {
        id: idField,
        offset: { type: 'integer', minimum: 0, maximum: 100_000_000, description: 'Character to start from (text only). Default 0.' },
        max_chars: { type: 'integer', minimum: 2000, maximum: MAX_CHARS, description: `Most characters to return (text only). Default ${DEFAULT_CHARS}.` },
      },
      required: ['id'],
      additionalProperties: false,
    },
  },
  {
    name: 'create_file',
    description: 'Create a new file in Files: Word (docx) or Markdown (md) from "markdown", Excel (xlsx) from "sheets" (or "rows" for one sheet), CSV from "rows", PowerPoint (pptx) from "slides", plain text (txt) from "text". An existing file with the same name is never overwritten (the new one gets a number). Give the name without worrying about the extension; it is set from the format. The file is created right away, unless other people can open the folder or private Workspace documents were shared in this conversation (files are not end-to-end encrypted, those documents are): then the person approves it first.',
    schema: {
      type: 'object',
      properties: {
        name: { type: 'string', minLength: 1, maxLength: 180 },
        format: { type: 'string', enum: OUTPUT_FORMATS },
        folder: filesFolder,
        ...contentFields,
      },
      required: ['name', 'format'],
      additionalProperties: false,
    },
  },
  {
    name: 'save_file_version',
    description: 'Save a changed version of a file you have read in this conversation (a correction, rewrite, translation, filled-in table…). Give the complete new content in the field for its format: Word, PDF and text documents are written from "markdown" (a PDF\'s new version is a Word document, since a PDF layout cannot be edited in place), Excel from "sheets" or "rows", CSV from "rows", PowerPoint from "slides". By default it is a NEW file in the same folder, named like the original and marked as revised, and the original stays as it is. With replace_original: true it becomes the content of the original itself, which keeps its name, place and shares, and what was in it stays in its version history; the person confirms that first. A PDF or a file in another format than its new version cannot be replaced like that: the new version is then saved beside it, and the result says so.',
    schema: {
      type: 'object',
      properties: {
        id: idField,
        name: { type: 'string', minLength: 1, maxLength: 180, description: 'Name for the new file, in the person\'s language. Optional; not used with replace_original.' },
        replace_original: { type: 'boolean' },
        ...contentFields,
      },
      required: ['id'],
      additionalProperties: false,
    },
  },
  {
    name: 'copy_files',
    description: `Copy files into a Files folder (or the same folder, where each copy gets a numbered name), at most ${COPY_MOST} per call. Up to 10 copies are made right away; more than that, and copies into a folder other people can open, are approved by the person first. Contents are not shared with you.`,
    schema: {
      type: 'object',
      properties: {
        file_ids: { type: 'array', minItems: 1, maxItems: COPY_MOST, items: { type: 'string', minLength: 1, maxLength: 100 } },
        folder: filesFolder,
      },
      required: ['file_ids'],
      additionalProperties: false,
    },
  },
  {
    name: 'export_document',
    description: 'Save a Workspace document, spreadsheet or presentation as a file in Files: Word (docx), Markdown (md) or text (txt) for a document, Excel (xlsx) or CSV for a spreadsheet, PowerPoint (pptx) for a presentation. Its contents are converted on the person\'s device and are not shared with you. The person always approves it first: the document is end-to-end encrypted, the file will not be.',
    schema: {
      type: 'object',
      properties: {
        id: { type: 'string', minLength: 1, maxLength: 100, description: 'Document id from list_workspace or search_workspace.' },
        format: { type: 'string', enum: OUTPUT_FORMATS },
        folder: filesFolder,
        name: { type: 'string', minLength: 1, maxLength: 180 },
      },
      required: ['id'],
      additionalProperties: false,
    },
  },
]

/** Shared tools whose descriptions say "the person approves it first": for XWork, the rule in policy.ts. */
const XWORK_DESCRIPTIONS: Record<string, string> = {
  create_document: 'Create a new Workspace document (word processor) from Markdown: headings, paragraphs, bold, italic, links, lists, quotes and code blocks. Workspace documents cannot hold tables: for a report with tables, use create_file with format docx instead. It is created right away.',
  create_spreadsheet: 'Create a new Workspace spreadsheet from rows of cells (usually a header row first). A cell holds text, a number, or a formula starting with "=" (SUM, PRODUCT, AVERAGE, MIN, MAX, COUNT, ROUND, ABS, SQRT, POWER, MOD, INT, arithmetic, A1 ranges). At most 500 rows and 52 columns. It is created right away.',
  create_presentation: 'Create a new Workspace presentation. Each slide has a title and a body with one bullet point per line. It is created right away.',
  rename_document: 'Rename a Workspace document, spreadsheet or presentation. Done right away, and the person can undo it; when other people have the document, the person approves it first.',
  move_document: 'Move a Workspace document, spreadsheet or presentation into a Workspace folder (by name or id), or to the top level with an empty folder. Done right away; the person can undo it.',
  create_workspace_folder: 'Create a Workspace folder, for documents, spreadsheets and presentations (Files folders are separate: create_file_folder). Done right away.',
  set_document_status: 'Set the status of a Workspace document: draft, in_review, final, or archived (archived hides it from the usual views; there is no delete). Done right away; the person can undo it.',
  set_document_tags: 'Replace the tags of a Workspace document, spreadsheet or presentation (at most 20 short tags). Done right away; the person can undo it.',
  create_file_folder: 'Create a folder in Files: at the top level, inside another Files folder, or in a team folder (Workspace documents use create_workspace_folder; new team folders are made by administrators). Done right away; where other people can open the folder it goes into, the person approves it first.',
  move_files: "Move files into a Files folder (path, id, or empty for the top level of the person's own files), up to 500 per call: use one call per destination. Moves of up to 10 files happen right away. Larger moves are shown to the person to approve first, and so is every move into, within or out of a folder other people can open: whoever can open the folder sees what is in it. Moving files between the person's own files and a team folder, or between two team folders, also ends their own shares and public links. Every move can be undone, except that ended shares stay ended.",
  rename_file: 'Rename a file in Files. Give the full new name; the extension is kept if you leave it out. Done right away, and the person can undo it; when other people can see the file, the person approves it first.',
  rename_file_folder: 'Rename a folder in Files (by path or id). Team folders themselves are renamed by administrators, not here. Done right away, and the person can undo it; when other people can open the folder, the person approves it first.',
  star_files: 'Star or unstar files in Files; only the person sees their stars. Up to 10 files right away; more are approved by the person first.',
}

const SHARED_APP_TOOLS = ['storage_overview', 'list_files', 'search_files', 'find_duplicate_files', 'create_file_folder', 'move_files', 'rename_file', 'rename_file_folder', 'trash_files', 'star_files']

export const XWORK_DEFS: ToolDef[] = [
  ...WORKSPACE_DEFS.map((d) => (XWORK_DESCRIPTIONS[d.name] ? { ...d, description: XWORK_DESCRIPTIONS[d.name] } : d)),
  ...APP_DEFS.filter((d) => SHARED_APP_TOOLS.includes(d.name)).map((d) => (XWORK_DESCRIPTIONS[d.name] ? { ...d, description: XWORK_DESCRIPTIONS[d.name] } : d)),
  ...XWORK_OWN_DEFS,
]

/** The tool list sent with every XWork request. Fixed, so the prompt cache holds. */
export const XWORK_TOOLS: WireTool[] = XWORK_DEFS.map((d) => ({
  name: d.name,
  description: d.description,
  input_schema: d.schema as unknown as Record<string, unknown>,
}))

/** XWork tools that only read: several may run at the same time. */
export const XWORK_READ_ONLY = new Set([
  ...WORKSPACE_READ_ONLY, 'storage_overview', 'list_files', 'search_files', 'find_duplicate_files', 'read_file', 'get_file_details',
])

export const XWORK_RUNNING_KEYS: Record<string, TranslationKey> = {
  get_file_details: 'xwork.run.get_file_details',
  read_file: 'xwork.run.read_file',
  create_file: 'xwork.run.create_file',
  save_file_version: 'xwork.run.save_file_version',
  copy_files: 'xwork.run.copy_files',
  export_document: 'xwork.run.export_document',
}

// ── Helpers ───────────────────────────────────────────────────────────────────

/** The person selected this file in the composer (or already shared it): no need to see all of Files to use it. */
function isShared(ctx: ToolContext, id: string): boolean {
  const a = ctx.conversation.access
  return !!(a.sharedFiles ?? []).includes(id)
}

async function gateFiles(ctx: ToolContext, ids: string[]): Promise<ToolOutcome | null> {
  if (ids.length && ids.every((id) => isShared(ctx, id))) return null
  return needFiles(ctx)
}

function resolveFilesFolder(ctx: ToolContext, ref: unknown): { id: string | null } | ToolOutcome {
  if (typeof ref !== 'string' || !ref.trim()) return { id: null }
  const f = ctx.files.resolveFolder(ref)
  if ('error' in f) return fail(f.error, ctx.t('ai.tool.folderMissing', { name: ref }))
  return f
}

function contentOf(input: Input): FileContent {
  return {
    ...(typeof input.markdown === 'string' ? { markdown: input.markdown } : {}),
    ...(typeof input.text === 'string' ? { text: input.text } : {}),
    ...(Array.isArray(input.sheets) ? { sheets: input.sheets as FileContent['sheets'] } : {}),
    ...(Array.isArray(input.rows) ? { rows: input.rows as string[][] } : {}),
    ...(Array.isArray(input.slides) ? { slides: input.slides as FileContent['slides'] } : {}),
  }
}

function fileReadKey(id: string): string {
  return `file:${id}`
}

/** The person shared private documents in this conversation, so what is written
 *  now may hold their text. Files are not end-to-end encrypted. */
function mayHoldPrivateText(ctx: ToolContext): { leavesE2EE?: true } {
  const { access, meta } = ctx.conversation
  const knows = access.shareAll || access.sharedDocs.length > 0 || meta.some((m) => m.attachments?.some((a) => a.kind === 'workspace'))
  return knows ? { leavesE2EE: true } : {}
}

/** What the person sees of a file before it is written. */
function contentPreview(content: FileContent) {
  const rows = content.rows ?? content.sheets?.find((s) => s.rows?.length)?.rows
  return {
    ...(content.markdown ?? content.text ? { markdown: content.markdown ?? content.text } : {}),
    ...(rows ? { rows: rows.slice(0, 60).map((r) => r.map((c) => String(c ?? ''))) } : {}),
    ...(content.slides ? { slides: content.slides.map((s) => ({ title: String(s.title ?? ''), body: String(s.body ?? '') })) } : {}),
  }
}

// ── Runners ───────────────────────────────────────────────────────────────────

async function getFileDetails(input: Input, ctx: ToolContext): Promise<ToolOutcome> {
  const id = String(input.id)
  const gate = await gateFiles(ctx, [id])
  if (gate) return gate
  await ctx.files.ensure(5_000)
  const picked = pickFiles(ctx, [id])
  if (isOutcome(picked)) return picked
  const f = picked[0]
  const kind = readKind(f)
  // Where other files lie is only told to whoever may see all of Files.
  const copies = !ctx.conversation.access.files ? [] : ctx.files.fileList.filter((x) => x.id !== f.id && x.size === f.size && x.name.toLowerCase() === f.name.toLowerCase())
  const out = {
    ...describeFile(ctx, f),
    mime_type: f.mime,
    size_bytes: f.size,
    uploaded: f.createdAt,
    changed: f.updatedAt,
    ...(copies.length ? { likely_copies: copies.map((c) => ({ id: c.id, folder: where(ctx, c.folderId) })) } : {}),
    xwork_can_read: kind === 'pdf' ? (f.size <= PDF_LIMIT ? 'yes, as a PDF' : `no: larger than ${PDF_LIMIT / 1024 / 1024} MB`)
      : kind === 'image' ? (f.size <= IMAGE_LIMIT ? 'yes, as an image' : `no: larger than ${IMAGE_LIMIT / 1024 / 1024} MB`)
        : kind === 'legacy' ? 'no: old binary Office format; the person can save it as .docx/.xlsx/.pptx'
          : kind === 'unsupported' ? 'no: not a document' : 'yes, as text',
  }
  return ok(JSON.stringify(out), ctx.t('xwork.tool.fileDetails', { name: f.name }))
}

async function readFile(input: Input, ctx: ToolContext): Promise<ToolOutcome> {
  const id = String(input.id)
  const gate = await gateFiles(ctx, [id])
  if (gate) return gate
  await ctx.files.ensure(5_000)
  const picked = pickFiles(ctx, [id])
  if (isOutcome(picked)) return picked
  const file = picked[0]
  const kind = readKind(file)
  const head = `"${file.name}" (${file.category}, ${formatBytes(file.size)}, folder: ${where(ctx, file.folderId)}, changed ${date(file.updatedAt)})`
  if (kind === 'legacy') return fail(`${head} is in an old binary Office format (.doc, .xls or .ppt), which cannot be read here. The person can open it and save it as .docx, .xlsx or .pptx.`, ctx.t('xwork.tool.unsupported', { name: file.name }))
  if (kind === 'unsupported') return fail(`${head} is not a document XWork can read (it reads PDFs, images, Word, Excel, PowerPoint, CSV, Markdown, text and code files).`, ctx.t('xwork.tool.unsupported', { name: file.name }))
  // PowerPoint goes through the Workspace importer, which takes files up to 25 MB.
  const limit = kind === 'pdf' ? PDF_LIMIT : kind === 'image' ? IMAGE_LIMIT : kind === 'pptx' ? 25 * 1024 * 1024 : TEXT_SOURCE_LIMIT
  if (file.size > limit) {
    return fail(`${head} is larger than ${limit / 1024 / 1024} MB, the most XWork can read${kind === 'pdf' ? ' as a PDF. The person can split it or attach the pages that matter' : ''}.`, ctx.t('xwork.tool.tooLarge', { name: file.name }))
  }

  const share = await needFileShare(ctx, file)
  if (share) return share

  try {
    if (kind === 'pdf' || kind === 'image') {
      const { blob, version } = await ctx.files.readBlob(file.id, limit, ctx.signal)
      if (ctx.signal.aborted) return stopped(ctx)
      const ext = extensionOf(file.name)
      const mediaType = kind === 'pdf' ? 'application/pdf' : IMAGE_MIME[ext] ?? file.mime
      if (kind === 'image' && !Object.values(IMAGE_MIME).includes(mediaType)) {
        return fail(`${head} is an image type XWork cannot see (it sees PNG, JPEG, GIF and WebP).`, ctx.t('xwork.tool.unsupported', { name: file.name }))
      }
      const data = bytesToBase64(new Uint8Array(await blob.arrayBuffer()))
      ctx.reads.set(fileReadKey(file.id), version)
      return {
        ...ok(`${head}. The ${kind === 'pdf' ? 'PDF' : 'image'} is attached to this result.`, ctx.t('ai.tool.fileRead', { name: file.name })),
        attachment: { mediaType, data, title: file.name },
      }
    }

    // Whoever goes on reading gets the same text as before, whoever begins gets
    // the file as it is now.
    let read = input.offset ? ctx.run.texts?.get(file.id) : undefined
    if (!read) {
      const { blob, version } = await ctx.files.readBlob(file.id, limit, ctx.signal)
      if (ctx.signal.aborted) return stopped(ctx)
      read = { text: await extractText(kind, file, blob), version }
      ctx.run.texts ??= new Map()
      ctx.run.texts.set(file.id, read)
    }
    const { text } = read
    ctx.reads.set(fileReadKey(file.id), read.version)
    if (!text.trim()) return ok(`${head} contains no text. If it is a scan, it may be an image or a PDF instead.`, ctx.t('ai.tool.fileRead', { name: file.name }))
    const offset = Math.min(typeof input.offset === 'number' ? input.offset : 0, text.length)
    const max = typeof input.max_chars === 'number' ? input.max_chars : DEFAULT_CHARS
    const end = Math.min(text.length, offset + max)
    const part = text.slice(offset, end)
    const whole = offset === 0 && end === text.length
    const range = whole ? `${text.length} characters` : `characters ${offset}–${end} of ${text.length}`
    const more = end < text.length ? `\n\n[More follows: call read_file with id "${file.id}" and offset ${end} to continue.]` : ''
    return ok(
      `${head}, ${range}:\n\n${part}${more}`,
      whole ? ctx.t('ai.tool.fileRead', { name: file.name }) : ctx.t('xwork.tool.fileReadPart', { name: file.name, from: offset, to: end, total: text.length }),
    )
  } catch (err) {
    if (ctx.signal.aborted) return stopped(ctx)
    if (err instanceof ExtractError) return fail(`${head} could not be read: ${err.message}`, ctx.t('ai.tool.readFailed'))
    return workspaceFailure(ctx, err, 'ai.tool.readFailed')
  }
}

async function createFile(input: Input, ctx: ToolContext): Promise<ToolOutcome> {
  const gate = await needFiles(ctx)
  if (gate) return gate
  await ctx.files.ensure()
  const format = input.format as OutputFormat
  const folder = resolveFilesFolder(ctx, input.folder)
  if (isOutcome(folder)) return folder
  const refused = mayChange(ctx, [folder.id])
  if (refused) return refused
  const content = contentOf(input)
  const built = buildFile(format, content, cleanTitle(input.name).replace(/\.[A-Za-z0-9]{1,8}$/, ''))
  if ('error' in built) return fail(`${built.error} Nothing was created.`, ctx.t('xwork.tool.createFailed'))
  const name = withExtension(cleanTitle(input.name), format)
  const approved = await needApproval(ctx, {
    type: 'create', kind: format, title: name, folder: pathOf(ctx, folder.id), ...contentPreview(content),
    others: comesInto(ctx, folder.id), ...mayHoldPrivateText(ctx),
  })
  if (approved) return approved
  try {
    const file = await ctx.files.upload(built.blob, name, folder.id, ctx.signal)
    return ok(
      `Created "${file.name}" (id ${file.id}, ${formatBytes(file.size)}) in ${folder.id ? `"${ctx.files.path(folder.id)}"` : 'the top level of Files'}.`,
      ctx.t('xwork.tool.created', { name: file.name, folder: folderLabel(ctx, folder.id) }),
      { kind: 'files-create', fileIds: [file.id] },
    )
  } catch (err) {
    if (ctx.signal.aborted) return stopped(ctx)
    return workspaceFailure(ctx, err, 'xwork.tool.createFailed')
  }
}

async function saveFileVersion(input: Input, ctx: ToolContext): Promise<ToolOutcome> {
  const id = String(input.id)
  const gate = await gateFiles(ctx, [id])
  if (gate) return gate
  await ctx.files.ensure()
  const picked = pickFiles(ctx, [id])
  if (isOutcome(picked)) return picked
  const original = picked[0]
  const read = ctx.reads.get(fileReadKey(original.id))
  if (read === undefined) {
    return fail(`Read "${original.name}" with read_file in this conversation before saving a new version of it.`, ctx.t('xwork.tool.readFirst', { name: original.name }))
  }
  const refused = mayChange(ctx, [original.folderId])
  if (refused) return refused
  const format = versionFormat(original.name)
  if (!format) return fail(`"${original.name}" is not a document XWork can write a new version of. Use create_file for a new file instead.`, ctx.t('xwork.tool.versionFailed'))
  const content = contentOf(input)
  const base = original.name.replace(/\.[A-Za-z0-9]{1,8}$/, '')
  const built = buildFile(format, content, base)
  if ('error' in built) {
    return fail(`${built.error} For "${original.name}" the new version is a ${format} file, written from "${CONTENT_FIELD[format]}". Nothing was saved.`, ctx.t('xwork.tool.versionFailed'))
  }

  const wish = input.replace_original === true
  const kept = ctx.files.versionsKept
  if (wish && canReplace(original.name) && kept > 0) return replaceContent(ctx, original, built.blob, read, content)

  const name = withExtension(typeof input.name === 'string' && cleanTitle(input.name) ? cleanTitle(input.name) : `${base} (${ctx.t('xwork.versionSuffix')})`, format)
  const approved = await needApproval(ctx, {
    type: 'create', kind: format, title: name, folder: pathOf(ctx, original.folderId), ...contentPreview(content),
    others: comesInto(ctx, original.folderId), ...mayHoldPrivateText(ctx),
  })
  if (approved) return approved
  try {
    const file = await ctx.files.upload(built.blob, name, original.folderId, ctx.signal)
    const why = !wish ? ''
      : canReplace(original.name) ? ' It did not replace the original, because this server keeps no earlier versions of files and the original would have been lost.'
        : ` It did not replace the original, because it is a ${format} file and the original is not. If the original is no longer needed, trash_files can move it to the Trash.`
    return ok(
      `Saved "${file.name}" (id ${file.id}) beside "${original.name}", which is unchanged.${why}`,
      ctx.t('xwork.tool.versionSaved', { name: file.name, original: original.name }),
      { kind: 'files-create', fileIds: [file.id] },
    )
  } catch (err) {
    if (ctx.signal.aborted) return stopped(ctx)
    return workspaceFailure(ctx, err, 'xwork.tool.versionFailed')
  }
}

/** The file stays what it is, with its place, shares and links, and gets new content. `read` is the content the model knows. */
async function replaceContent(ctx: ToolContext, original: DriveFile, blob: Blob, read: number, content: FileContent): Promise<ToolOutcome> {
  const approved = await needApproval(ctx, {
    type: 'replace-original', original: original.name, before: original.size, size: blob.size, folder: pathOf(ctx, original.folderId), ...contentPreview(content),
    others: staysIn(ctx, original.folderId, original.shared), ...mayHoldPrivateText(ctx),
  })
  if (approved) return approved
  try {
    const { file, version } = await ctx.files.newVersion(original.id, blob, read, ctx.signal)
    if (file.id !== original.id) {
      return ok(
        `"${original.name}" was renamed or moved by somebody at that very moment, so the new version was saved as a file of its own: "${file.name}" (id ${file.id}).`,
        ctx.t('xwork.tool.versionSaved', { name: file.name, original: original.name }),
        { kind: 'files-create', fileIds: [file.id] },
      )
    }
    ctx.reads.set(fileReadKey(file.id), version)
    ctx.run.texts?.delete(file.id)
    return ok(
      `"${file.name}" has the new content now. What was in it before is in its version history.`,
      ctx.t('xwork.tool.versionReplaced', { name: file.name }),
      { kind: 'file-version', fileIds: [file.id], version },
    )
  } catch (err) {
    if (ctx.signal.aborted) return stopped(ctx)
    if (err instanceof WorkspaceError && err.code === 'conflict') {
      ctx.reads.delete(fileReadKey(original.id))
      return fail(err.message, ctx.t('ai.tool.changedSinceRead', { name: original.name }))
    }
    return workspaceFailure(ctx, err, 'xwork.tool.versionFailed')
  }
}

async function copyFiles(input: Input, ctx: ToolContext): Promise<ToolOutcome> {
  const gate = await needFiles(ctx)
  if (gate) return gate
  await ctx.files.ensure()
  const picked = pickFiles(ctx, input.file_ids as string[])
  if (isOutcome(picked)) return picked
  const target = resolveFilesFolder(ctx, input.folder)
  if (isOutcome(target)) return target
  const refused = mayChange(ctx, [target.id])
  if (refused) return refused
  const approved = await needApproval(ctx, {
    type: 'files-copy', target: pathOf(ctx, target.id), count: picked.length, others: comesInto(ctx, target.id),
    files: picked.slice(0, 40).map((f) => ({ name: f.name, size: f.size })),
  })
  if (approved) return approved
  const { files: made, failed } = await ctx.files.copy(picked.map((f) => f.id), target.id, ctx.signal)
  const dest = target.id ? `"${ctx.files.path(target.id)}"` : 'the top level'
  const content = `Copied ${made.length} of ${picked.length} file(s) to ${dest}: ${made.map((c) => `"${c.name}" (id ${c.id})`).join(', ') || 'none'}.${batchReport(made.length, failed)}`
  if (!made.length) return fail(content, ctx.t('xwork.tool.copyFailed'))
  return ok(content, ctx.t('xwork.tool.copied', { count: made.length, folder: folderLabel(ctx, target.id) }), { kind: 'files-create', fileIds: made.map((c) => c.id) })
}

const EXPORTS: Record<string, OutputFormat[]> = {
  document: ['docx', 'md', 'txt'],
  spreadsheet: ['xlsx', 'csv'],
  presentation: ['pptx'],
}

async function exportDocument(input: Input, ctx: ToolContext): Promise<ToolOutcome> {
  const gate = (await needWorkspace(ctx)) ?? (await needFiles(ctx))
  if (gate) return gate
  await Promise.all([ctx.access.ensure(), ctx.files.ensure()])
  const doc = ctx.access.doc(String(input.id))
  if (!doc) return fail(`No Workspace document has the id "${String(input.id)}". Use an id from list_workspace or search_workspace.`, ctx.t('ai.tool.notFound'))
  if (doc.editMode === 'collaborative') return fail(`"${doc.title}" is in collaborative editing mode, where its content is kept by the document server; it cannot be exported here.`, ctx.t('ai.tool.collaborative', { name: doc.title }))
  const allowed = EXPORTS[doc.kind] ?? []
  const format = (typeof input.format === 'string' ? input.format : allowed[0]) as OutputFormat
  if (!allowed.includes(format)) return fail(`A ${doc.kind} can be exported as ${allowed.join(', ')}, not ${format}.`, ctx.t('xwork.tool.exportFailed'))
  const folder = resolveFilesFolder(ctx, input.folder)
  if (isOutcome(folder)) return folder
  const refused = mayChange(ctx, [folder.id])
  if (refused) return refused
  const name = withExtension(typeof input.name === 'string' && cleanTitle(input.name) ? cleanTitle(input.name) : doc.title || ctx.t('ai.untitled'), format)
  const approved = await needApproval(ctx, {
    type: 'create', kind: format, title: name, folder: pathOf(ctx, folder.id), others: comesInto(ctx, folder.id), leavesE2EE: true,
  })
  if (approved) return approved
  try {
    const { model } = await ctx.access.read(doc.id)
    let blob: Blob
    if (format === 'md' || format === 'txt') {
      blob = new Blob([documentToMarkdown((model as DocumentBody).html)], { type: MIME_OF[format] })
    } else {
      blob = format === 'csv' ? buildCsv(model as SpreadsheetBody) : buildOfficeFile(doc.kind, model).blob
    }
    const file = await ctx.files.upload(new Blob([blob], { type: MIME_OF[format] }), name, folder.id, ctx.signal)
    return ok(
      `Exported "${doc.title}" as "${file.name}" (id ${file.id}) in ${folder.id ? `"${ctx.files.path(folder.id)}"` : 'the top level of Files'}.`,
      ctx.t('xwork.tool.exported', { name: file.name }),
      { kind: 'files-create', fileIds: [file.id] },
    )
  } catch (err) {
    if (ctx.signal.aborted) return stopped(ctx)
    return workspaceFailure(ctx, err, 'xwork.tool.exportFailed')
  }
}

const XWORK_OWN_RUNNERS: Record<string, Runner> = {
  get_file_details: getFileDetails,
  read_file: readFile,
  create_file: createFile,
  save_file_version: saveFileVersion,
  copy_files: copyFiles,
  export_document: exportDocument,
}

const RUNNERS: Record<string, Runner> = {
  ...WORKSPACE_RUNNERS,
  ...Object.fromEntries(SHARED_APP_TOOLS.map((n) => [n, APP_RUNNERS[n]])),
  ...XWORK_OWN_RUNNERS,
}


/**
 * Runs one XWork tool call: validated against its schema, never twice in one
 * request, and within the request's change limit.
 */
export async function runXWorkTool(name: string, input: unknown, invalidJson: string | undefined, ctx: ToolContext): Promise<ToolOutcome> {
  if (ctx.signal.aborted) return stopped(ctx)
  const def = XWORK_DEFS.find((d) => d.name === name)
  const runner = RUNNERS[name]
  if (!def || !runner) return fail(`There is no tool named "${name}".`, ctx.t('ai.tool.unknown', { name }))
  if (invalidJson !== undefined) {
    return fail('The input for this call was not complete JSON (it may have been cut off because it was too long). Nothing was done. Make the call again with complete input; for a long file, write less per call.', ctx.t('ai.tool.badInput'))
  }
  const errors = validate(input, def.schema)
  if (errors.length) {
    return fail(`The input does not match the tool's schema, so nothing was done:\n- ${errors.slice(0, 8).join('\n- ')}`, ctx.t('ai.tool.badInput'))
  }
  const write = !XWORK_READ_ONLY.has(name)
  const key = write ? fingerprint(name, input) : ''
  if (write) {
    if (!ctx.run.done) ctx.run.done = new Map()
    const earlier = ctx.run.done.get(key)
    if (earlier !== undefined) {
      return ok(`This exact change was already made in this request, so it was not made again. What it did: ${earlier}`, ctx.t('xwork.tool.duplicate'))
    }
    if (ctx.run.done.size >= MAX_WRITES_PER_REQUEST) {
      return fail(`This request has made ${MAX_WRITES_PER_REQUEST} changes, the most one request may make. Stop here, report what was done, and let the person ask you to continue.`, ctx.t('xwork.tool.limit', { count: MAX_WRITES_PER_REQUEST }))
    }
  }
  let outcome: ToolOutcome
  try {
    outcome = await runner(input as Input, ctx)
  } catch (err) {
    if (ctx.signal.aborted) return stopped(ctx)
    outcome = workspaceFailure(ctx, err, 'ai.tool.failed')
  }
  if (write && outcome.status === 'done' && outcome.change) ctx.run.done?.set(key, outcome.content.slice(0, 400))
  return outcome
}
