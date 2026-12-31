// services/ai/tools.ts — what the agent can do in the Workspace, and the rules.
//
// Three gates stand in front of every tool, enforced here rather than left to
// the model's good behaviour (the system prompt tells the model to expect them,
// but nothing depends on it listening):
//
//   1. Seeing the Workspace at all (names, folders, details): the person allows
//      it once per conversation.
//   2. Reading a document's contents: the person shares each document (or all of
//      them for this conversation). Until then its contents never leave this
//      browser.
//   3. Changing anything: the person sees a preview of exactly what will change
//      and approves it (or approves every change for the rest of this request).
//      What other people see of a change is asked about every time, also in
//      XWork and also after "approve all": a text that was read may try to make
//      the model hand something out.
//
// There is deliberately no delete. Deleting a Workspace document is permanent
// (content, keys and history go together), so the agent can archive instead, and
// the person deletes things themselves.
//
// Every input is validated against the tool's schema before any of this runs.

import { sanitizeDocumentHtml, type DocumentBody, type PresentationBody, type SpreadsheetBody } from '../../utils/workspace/localProvider'
import type { WorkspaceFolderColor, WorkspaceStatus } from '../../api'
import type { TranslationKey } from '../../i18n'
import { applyDeckOps, deckToText, slidesToDeck, type DeckOp } from './deck'
import { applyDocumentOps, documentBlocks, documentToText, type DocOp } from './docText'
import { countTables, markdownToDocumentHtml } from './markdown'
import type { Schema } from './schema'
import { applySheetEdit, rowsToSheet, sheetToText, type SheetEdit } from './sheet'
import type {
  AIModel, AppliedChange, ChangePreview, Conversation, DocRef, Interaction, InteractionAnswer, ToolRunStatus,
} from './types'
import type { AppControls } from './appSettings'
import { WorkspaceError } from './errors'
import type { FilesPort } from './fileIndex'
import type { WorkspaceAccess, WsDoc } from './workspace'

export type Translate = (key: TranslationKey, params?: Record<string, string | number>) => string

/** State shared by the tool calls of one request (one press of Send). */
export interface RunState {
  /** The person chose "approve all" for this request. */
  autoApprove: boolean
  /** XWork: changes made in this request, and what each one did, so the same change is never run twice. */
  done?: Map<string, string>
  /** XWork: the text of files read in this request, so that a long one, read in parts, is fetched and converted once. */
  texts?: Map<string, { text: string; version: number }>
}

export interface ToolContext {
  access: WorkspaceAccess
  /** The person's own files, and the team folders they can open. */
  files: FilesPort
  /** App preferences, registered by the view; null when it is not mounted. */
  settings: AppControls | null
  conversation: Conversation
  model: AIModel
  run: RunState
  /** What the model last read in this conversation: the revision of each document, and the number of each file's content. */
  reads: Map<string, number>
  ask: (interaction: Interaction) => Promise<InteractionAnswer>
  t: Translate
  signal: AbortSignal
  /** Which changes go ahead without asking (XWork). Without it, every change is approved first. */
  policy?: (preview: ChangePreview) => 'auto' | 'ask'
}

export interface ToolOutcome {
  /** What the model is told. */
  content: string
  isError: boolean
  status: ToolRunStatus
  /** One line for the person. */
  summary: string
  change?: AppliedChange
  /** XWork: a file given to the model with the result (a PDF or an image, base64). */
  attachment?: { mediaType: string; data: string; title?: string }
}

const KINDS = ['document', 'spreadsheet', 'presentation'] as const
const STATUSES = ['draft', 'in_review', 'final', 'archived'] as const
const COLORS = ['slate', 'blue', 'green', 'amber', 'violet', 'rose'] as const
const MAX_OUTPUT = 120_000

// ── Definitions ───────────────────────────────────────────────────────────────

export interface ToolDef {
  name: string
  description: string
  schema: Schema
}

const folderField: Schema = { type: 'string', maxLength: 200, description: 'Workspace folder name or id (not a Files folder). Omit for the top level.' }
const idField: Schema = { type: 'string', minLength: 1, maxLength: 100, description: 'Document id from list_workspace, search_workspace or a create tool.' }

export const WORKSPACE_DEFS: ToolDef[] = [
  {
    name: 'update_plan',
    description: 'Show the person your plan for a task with more than two steps, and keep it current: call it before the first step, and again when a step finishes or the plan changes. It changes nothing in the Workspace.',
    schema: {
      type: 'object',
      properties: {
        steps: {
          type: 'array', minItems: 1, maxItems: 12,
          items: {
            type: 'object',
            properties: {
              title: { type: 'string', minLength: 1, maxLength: 140 },
              status: { type: 'string', enum: ['pending', 'in_progress', 'done'] },
            },
            required: ['title', 'status'],
            additionalProperties: false,
          },
        },
        note: { type: 'string', maxLength: 300, description: 'Optional one-line note shown under the plan.' },
      },
      required: ['steps'],
      additionalProperties: false,
    },
  },
  {
    name: 'list_workspace',
    description: "List the person's AVIkeep Workspace: folders, and documents, spreadsheets and presentations with their ids, titles, folder, status, tags and when they were last changed. Never returns contents. Filter by folder, kind or status. The person is asked once per conversation whether you may see their Workspace.",
    schema: {
      type: 'object',
      properties: {
        folder: folderField,
        kind: { type: 'string', enum: KINDS },
        status: { type: 'string', enum: STATUSES },
        limit: { type: 'integer', minimum: 1, maximum: 200 },
      },
      additionalProperties: false,
    },
  },
  {
    name: 'search_workspace',
    description: 'Find documents by words in their titles, tags and folder names. Documents whose contents the person has shared in this conversation are also searched in full, with matching excerpts. Returns ids for the other tools.',
    schema: {
      type: 'object',
      properties: {
        query: { type: 'string', minLength: 1, maxLength: 200 },
        kind: { type: 'string', enum: KINDS },
        limit: { type: 'integer', minimum: 1, maximum: 50 },
      },
      required: ['query'],
      additionalProperties: false,
    },
  },
  {
    name: 'read_document',
    description: 'Read the contents of a document, spreadsheet or presentation. The person is asked to share it with you first; if they decline, do not ask again for the same item. A document comes back as numbered blocks (the numbers are what edit_document uses), a spreadsheet as a grid in A1 notation with its formulas, a presentation as numbered slides.',
    schema: { type: 'object', properties: { id: idField }, required: ['id'], additionalProperties: false },
  },
  {
    name: 'create_document',
    description: 'Create a new Workspace document (word processor) from Markdown: headings (#, ##, ###), paragraphs, bold, italic, strikethrough, inline code, links, bulleted, numbered and nested lists, quotes and code blocks. Documents cannot hold tables; put tabular data in a spreadsheet or a list. The person sees a preview and decides.',
    schema: {
      type: 'object',
      properties: {
        title: { type: 'string', minLength: 1, maxLength: 200 },
        markdown: { type: 'string', maxLength: 400_000 },
        folder: folderField,
      },
      required: ['title', 'markdown'],
      additionalProperties: false,
    },
  },
  {
    name: 'create_spreadsheet',
    description: 'Create a new spreadsheet from rows of cells (usually a header row first). A cell holds text, a number, or a formula starting with "=": arithmetic, A1 references and ranges, SUM, PRODUCT, AVERAGE, MIN, MAX, COUNT, ROUND, ABS, SQRT, POWER, MOD, INT. At most 500 rows and 52 columns. The person sees a preview and decides.',
    schema: {
      type: 'object',
      properties: {
        title: { type: 'string', minLength: 1, maxLength: 200 },
        rows: { type: 'array', minItems: 1, maxItems: 500, items: { type: 'array', maxItems: 52, items: { type: 'string', maxLength: 5000 } } },
        folder: folderField,
      },
      required: ['title', 'rows'],
      additionalProperties: false,
    },
  },
  {
    name: 'create_presentation',
    description: 'Create a new presentation. Each slide has a title and a body with one bullet point per line. The person sees a preview and decides.',
    schema: {
      type: 'object',
      properties: {
        title: { type: 'string', minLength: 1, maxLength: 200 },
        slides: {
          type: 'array', minItems: 1, maxItems: 100,
          items: {
            type: 'object',
            properties: { title: { type: 'string', maxLength: 300 }, body: { type: 'string', maxLength: 8000 } },
            required: ['title'],
            additionalProperties: false,
          },
        },
        folder: folderField,
      },
      required: ['title', 'slides'],
      additionalProperties: false,
    },
  },
  {
    name: 'edit_document',
    description: 'Change a document you have read in this conversation, using the block numbers from read_document (they refer to the version you read). Operations: "replace" a block with Markdown; "insert_after" a block (0 = at the start); "delete" a block; "append" Markdown at the end; "replace_text" to change an exact phrase ("all": true for every occurrence); "replace_all" to rewrite the whole document, only when that is what was asked. Blocks you do not name stay exactly as they are. The person sees the changes and decides.',
    schema: {
      type: 'object',
      properties: {
        id: idField,
        operations: {
          type: 'array', minItems: 1, maxItems: 60,
          items: {
            type: 'object',
            properties: {
              op: { type: 'string', enum: ['replace', 'insert_after', 'delete', 'append', 'replace_text', 'replace_all'] },
              block: { type: 'integer', minimum: 0, maximum: 100_000 },
              markdown: { type: 'string', maxLength: 400_000 },
              find: { type: 'string', maxLength: 2000 },
              replace: { type: 'string', maxLength: 20_000 },
              all: { type: 'boolean' },
            },
            required: ['op'],
            additionalProperties: false,
          },
        },
      },
      required: ['id', 'operations'],
      additionalProperties: false,
    },
  },
  {
    name: 'edit_spreadsheet',
    description: 'Change a spreadsheet you have read in this conversation: "set_cells" writes values or formulas (A1 notation), "clear" empties cells or ranges like B2:D9, "append_rows" adds rows after the last used row. The person sees every changed cell and decides.',
    schema: {
      type: 'object',
      properties: {
        id: idField,
        set_cells: {
          type: 'array', maxItems: 3000,
          items: {
            type: 'object',
            properties: { cell: { type: 'string', minLength: 2, maxLength: 8 }, value: { type: 'string', maxLength: 5000 } },
            required: ['cell', 'value'],
            additionalProperties: false,
          },
        },
        clear: { type: 'array', maxItems: 50, items: { type: 'string', minLength: 2, maxLength: 20 } },
        append_rows: { type: 'array', maxItems: 500, items: { type: 'array', maxItems: 52, items: { type: 'string', maxLength: 5000 } } },
      },
      required: ['id'],
      additionalProperties: false,
    },
  },
  {
    name: 'edit_presentation',
    description: 'Change a presentation you have read in this conversation, by slide number from read_document: "replace" a slide\'s title and/or body, "insert_after" a slide (0 = before the first), "delete" a slide, "append" a slide at the end. Slides imported with a designed layout cannot be rewritten. The person sees the changes and decides.',
    schema: {
      type: 'object',
      properties: {
        id: idField,
        operations: {
          type: 'array', minItems: 1, maxItems: 60,
          items: {
            type: 'object',
            properties: {
              op: { type: 'string', enum: ['replace', 'insert_after', 'delete', 'append'] },
              slide: { type: 'integer', minimum: 0, maximum: 1000 },
              title: { type: 'string', maxLength: 300 },
              body: { type: 'string', maxLength: 8000 },
            },
            required: ['op'],
            additionalProperties: false,
          },
        },
      },
      required: ['id', 'operations'],
      additionalProperties: false,
    },
  },
  {
    name: 'rename_document',
    description: 'Rename a document, spreadsheet or presentation. The person approves it first.',
    schema: { type: 'object', properties: { id: idField, title: { type: 'string', minLength: 1, maxLength: 200 } }, required: ['id', 'title'], additionalProperties: false },
  },
  {
    name: 'move_document',
    description: 'Move a document, spreadsheet or presentation into a folder (by name or id), or to the top level with an empty folder. The person approves it first.',
    schema: { type: 'object', properties: { id: idField, folder: { type: 'string', maxLength: 200 } }, required: ['id', 'folder'], additionalProperties: false },
  },
  {
    name: 'create_workspace_folder',
    description: 'Create a folder in the Workspace, for documents, spreadsheets and presentations. (Folders for uploaded files are separate: create_file_folder.) The person approves it first.',
    schema: { type: 'object', properties: { name: { type: 'string', minLength: 1, maxLength: 120 }, color: { type: 'string', enum: COLORS } }, required: ['name'], additionalProperties: false },
  },
  {
    name: 'set_document_status',
    description: 'Set the status of a document, spreadsheet or presentation: draft, in_review, final, or archived (archived hides it from the usual views and can be undone; there is no delete). The person approves it first.',
    schema: { type: 'object', properties: { id: idField, status: { type: 'string', enum: STATUSES } }, required: ['id', 'status'], additionalProperties: false },
  },
  {
    name: 'set_document_tags',
    description: 'Replace the tags of a document, spreadsheet or presentation (at most 20 short tags). The person approves it first.',
    schema: {
      type: 'object',
      properties: { id: idField, tags: { type: 'array', maxItems: 20, items: { type: 'string', minLength: 1, maxLength: 40 } } },
      required: ['id', 'tags'],
      additionalProperties: false,
    },
  },
]

// ── Helpers (shared with appTools.ts) ─────────────────────────────────────────

const STATUS_KEY: Record<WorkspaceStatus, TranslationKey> = {
  draft: 'workspace.status.draft', in_review: 'workspace.status.inReview', final: 'workspace.status.final', archived: 'workspace.status.archived',
}

export function ok(content: string, summary: string, change?: AppliedChange): ToolOutcome {
  return { content: clip(content), isError: false, status: 'done', summary, change }
}

export function fail(content: string, summary: string): ToolOutcome {
  return { content: clip(content), isError: true, status: 'error', summary }
}

export function clip(s: string): string {
  return s.length > MAX_OUTPUT ? `${s.slice(0, MAX_OUTPUT)}\n… (truncated: the rest was not sent)` : s
}

export function date(iso: string): string {
  const d = new Date(iso)
  return Number.isNaN(d.getTime()) ? '' : d.toISOString().slice(0, 16).replace('T', ' ')
}

function vendorOf(model: AIModel): string {
  return model.local ? 'AVIkeep' : model.vendor
}

function refOf(doc: WsDoc): DocRef {
  return { id: doc.id, title: doc.title, kind: doc.kind, ...(doc.shared ? { shared: true } : {}) }
}

export function stopped(ctx: ToolContext): ToolOutcome {
  return { content: 'The person stopped the run before this step ran.', isError: true, status: 'stopped', summary: ctx.t('ai.tool.stopped') }
}

function titleOf(ctx: ToolContext, doc: { title: string }): string {
  return doc.title.trim() || ctx.t('ai.untitled')
}

export async function needWorkspace(ctx: ToolContext): Promise<ToolOutcome | null> {
  if (ctx.conversation.access.workspace) return null
  const answer = await ctx.ask({ kind: 'workspace' })
  if (answer === 'allow') {
    ctx.conversation.access.workspace = true
    return null
  }
  if (answer === 'stopped') return stopped(ctx)
  return {
    content: 'The person did not allow access to their Workspace in this conversation. Do not ask again; continue without it and say what you could not do.',
    isError: false, status: 'declined', summary: ctx.t('ai.tool.workspaceDeclined'),
  }
}

async function needShare(ctx: ToolContext, doc: WsDoc): Promise<ToolOutcome | null> {
  const a = ctx.conversation.access
  if (a.shareAll || a.sharedDocs.includes(doc.id)) return null
  const answer = await ctx.ask({ kind: 'share', docs: [refOf(doc)] })
  if (answer === 'allow') { a.sharedDocs = [...a.sharedDocs, doc.id]; return null }
  if (answer === 'allow_all') { a.shareAll = true; return null }
  if (answer === 'stopped') return stopped(ctx)
  return {
    content: `The person chose not to share "${titleOf(ctx, doc)}" (${doc.id}). Do not ask for it again; continue with what you have.`,
    isError: false, status: 'declined', summary: ctx.t('ai.tool.shareDeclined', { name: titleOf(ctx, doc) }),
  }
}

/** Whether other people see what a change does, or a private text stops being private. */
export function concernsOthers(p: ChangePreview): boolean {
  if ('others' in p && p.others) return true
  if ('leavesE2EE' in p && p.leavesE2EE) return true
  return (p.type === 'edit-document' || p.type === 'edit-spreadsheet' || p.type === 'edit-presentation' || p.type === 'rename') && !!p.doc.shared
}

export async function needApproval(ctx: ToolContext, preview: ChangePreview): Promise<ToolOutcome | null> {
  if (!concernsOthers(preview) && (ctx.run.autoApprove || ctx.policy?.(preview) === 'auto')) return null
  const answer = await ctx.ask({ kind: 'approve', preview })
  if (answer === 'approve') return null
  if (answer === 'approve_all') { ctx.run.autoApprove = true; return null }
  if (answer === 'stopped') return stopped(ctx)
  return {
    content: 'The person declined this change, so nothing was changed. Adapt, or ask what they would prefer.',
    isError: false, status: 'declined', summary: ctx.t('ai.tool.changeDeclined'),
  }
}

export function workspaceFailure(ctx: ToolContext, err: unknown, summaryKey: TranslationKey): ToolOutcome {
  return fail(err instanceof WorkspaceError ? err.message : 'Something went wrong while doing this.', ctx.t(summaryKey))
}

async function findDoc(ctx: ToolContext, id: string): Promise<WsDoc | ToolOutcome> {
  await ctx.access.ensure()
  const doc = ctx.access.doc(id)
  if (!doc) return fail(`No document has the id "${id}". Use an id returned by list_workspace or search_workspace.`, ctx.t('ai.tool.notFound'))
  return doc
}

export function isOutcome(x: unknown): x is ToolOutcome {
  return !!x && typeof x === 'object' && 'status' in x && 'content' in x
}

function describeDoc(ctx: ToolContext, doc: WsDoc) {
  return {
    id: doc.id,
    title: doc.title || '(untitled)',
    kind: doc.kind,
    folder: ctx.access.folderName(doc.folderId),
    status: doc.status,
    ...(doc.starred ? { starred: true } : {}),
    ...(doc.tags.length ? { tags: doc.tags } : {}),
    ...(doc.shared ? { shared: 'other people have this document' } : {}),
    modified: date(doc.updatedAt),
    ...(doc.editMode === 'collaborative' ? { note: 'collaborative mode: the assistant cannot read or change it' } : {}),
  }
}

// ── Execution ─────────────────────────────────────────────────────────────────

export type Input = Record<string, unknown>

async function listWorkspace(input: Input, ctx: ToolContext): Promise<ToolOutcome> {
  const gate = await needWorkspace(ctx)
  if (gate) return gate
  await ctx.access.ensure(5_000)
  let docs = [...ctx.access.documents]
  if (typeof input.folder === 'string' && input.folder.trim()) {
    const f = ctx.access.resolveFolder(input.folder)
    if ('error' in f) return fail(f.error, ctx.t('ai.tool.folderMissing', { name: input.folder }))
    docs = docs.filter((d) => d.folderId === f.id)
  }
  if (typeof input.kind === 'string') docs = docs.filter((d) => d.kind === input.kind)
  if (typeof input.status === 'string') docs = docs.filter((d) => d.status === input.status)
  docs.sort((a, b) => b.updatedAt.localeCompare(a.updatedAt))
  const limit = typeof input.limit === 'number' ? input.limit : 100
  const shown = docs.slice(0, limit)
  const folders = ctx.access.folderList.map((f) => ({
    id: f.id, name: f.name || '(unnamed)', documents: ctx.access.documents.filter((d) => d.folderId === f.id).length,
  }))
  const out = {
    folders,
    documents: shown.map((d) => describeDoc(ctx, d)),
    total: docs.length,
    ...(docs.length > shown.length ? { truncated: `showing ${shown.length} of ${docs.length}; filter or raise the limit` } : {}),
  }
  return ok(JSON.stringify(out), ctx.t('ai.tool.listed', { docs: docs.length, folders: folders.length }))
}

async function searchWorkspace(input: Input, ctx: ToolContext): Promise<ToolOutcome> {
  const gate = await needWorkspace(ctx)
  if (gate) return gate
  await ctx.access.ensure(5_000)
  const query = String(input.query).trim()
  const words = query.toLowerCase().split(/\s+/).filter(Boolean)
  const kind = typeof input.kind === 'string' ? input.kind : null
  const limit = typeof input.limit === 'number' ? input.limit : 20
  const a = ctx.conversation.access
  const results: { doc: WsDoc; score: number; excerpts?: string[] }[] = []

  for (const doc of ctx.access.documents) {
    if (kind && doc.kind !== kind) continue
    const hay = [doc.title, ...doc.tags, ctx.access.folderName(doc.folderId) ?? ''].join(' ').toLowerCase()
    let score = words.filter((w) => hay.includes(w)).length * 3
    let excerpts: string[] | undefined
    const shared = a.shareAll || a.sharedDocs.includes(doc.id)
    if (shared && doc.editMode === 'e2ee') {
      try {
        const { model } = await ctx.access.read(doc.id)
        const text = contentText(model)
        const lower = text.toLowerCase()
        const hits = words.filter((w) => lower.includes(w))
        if (hits.length) {
          score += hits.length
          excerpts = excerptsFor(text, hits[0], 3)
        }
      } catch { /* unreadable: metadata match only */ }
    }
    if (score > 0) results.push({ doc, score, excerpts })
  }
  results.sort((x, y) => y.score - x.score || y.doc.updatedAt.localeCompare(x.doc.updatedAt))
  const top = results.slice(0, limit)
  const out = {
    query,
    results: top.map((r) => ({ ...describeDoc(ctx, r.doc), ...(r.excerpts ? { excerpts: r.excerpts } : {}) })),
    note: a.shareAll ? 'All documents were searched in full.' : 'Titles, tags and folders were searched; contents only of documents shared in this conversation.',
  }
  return ok(JSON.stringify(out), ctx.t('ai.tool.searched', { count: top.length, query }))
}

function contentText(model: unknown): string {
  const m = model as { kind?: string }
  if (m.kind === 'document') return documentBlocks((model as DocumentBody).html).map((b) => b.markdown).join('\n')
  if (m.kind === 'spreadsheet') return Object.values((model as SpreadsheetBody).cells).join('\n')
  if (m.kind === 'presentation') return deckToText(model as PresentationBody)
  return ''
}

function excerptsFor(text: string, word: string, max: number): string[] {
  const out: string[] = []
  const lower = text.toLowerCase()
  let from = 0
  while (out.length < max) {
    const at = lower.indexOf(word, from)
    if (at < 0) break
    const start = Math.max(0, at - 80)
    out.push(`${start > 0 ? '…' : ''}${text.slice(start, at + word.length + 80).replace(/\s+/g, ' ').trim()}…`)
    from = at + word.length + 80
  }
  return out
}

async function readDocument(input: Input, ctx: ToolContext): Promise<ToolOutcome> {
  const found = await findDoc(ctx, String(input.id))
  if (isOutcome(found)) return found
  const doc = found
  if (doc.editMode === 'collaborative') {
    return fail(`"${titleOf(ctx, doc)}" is in collaborative editing mode, where its content is kept by the document server. The assistant cannot read it.`, ctx.t('ai.tool.collaborative', { name: titleOf(ctx, doc) }))
  }
  const gate = await needShare(ctx, doc)
  if (gate) return gate
  try {
    const { model, revision } = await ctx.access.read(doc.id)
    ctx.reads.set(doc.id, revision)
    const head = `"${titleOf(ctx, doc)}" (${doc.kind}, id ${doc.id}, folder: ${ctx.access.folderName(doc.folderId) ?? 'top level'}, status: ${doc.status}, modified ${date(doc.updatedAt)})`
    let body = ''
    if (model.kind === 'document') body = documentToText(documentBlocks((model as DocumentBody).html))
    else if (model.kind === 'spreadsheet') body = sheetToText(model as SpreadsheetBody)
    else body = deckToText(model as PresentationBody)
    return ok(`${head}\n\n${body}`, ctx.t('ai.tool.read', { name: titleOf(ctx, doc) }))
  } catch (err) {
    return workspaceFailure(ctx, err, 'ai.tool.readFailed')
  }
}

export function cleanTitle(s: unknown): string {
  // eslint-disable-next-line no-control-regex
  return String(s ?? '').replace(/[\u0000-\u001f]/g, ' ').trim().slice(0, 200)
}

async function folderFor(ctx: ToolContext, ref: unknown): Promise<{ id: string | null } | ToolOutcome> {
  await ctx.access.ensure()
  const f = ctx.access.resolveFolder(typeof ref === 'string' ? ref : '')
  if ('error' in f) return fail(f.error, ctx.t('ai.tool.folderMissing', { name: String(ref) }))
  return f
}

async function createItem(kind: 'document' | 'spreadsheet' | 'presentation', input: Input, ctx: ToolContext): Promise<ToolOutcome> {
  const gate = await needWorkspace(ctx)
  if (gate) return gate
  const title = cleanTitle(input.title)
  if (!title) return fail('The title is empty.', ctx.t('ai.tool.createFailed'))
  const folder = await folderFor(ctx, input.folder)
  if (isOutcome(folder)) return folder
  const folderName = ctx.access.folderName(folder.id)

  let model: DocumentBody | SpreadsheetBody | PresentationBody
  let preview: ChangePreview
  if (kind === 'document') {
    const markdown = String(input.markdown ?? '')
    model = { schema: 1, kind: 'document', html: sanitizeDocumentHtml(markdownToDocumentHtml(markdown)) }
    preview = { type: 'create', kind, title, folder: folderName, markdown }
  } else if (kind === 'spreadsheet') {
    const rows = (input.rows as unknown[][]).map((r) => r.map((c) => String(c ?? '')))
    model = rowsToSheet(rows)
    preview = { type: 'create', kind, title, folder: folderName, rows: rows.slice(0, 60) }
  } else {
    const slides = (input.slides as { title?: string; body?: string }[]).map((s) => ({ title: String(s.title ?? ''), body: String(s.body ?? '') }))
    model = slidesToDeck(slides)
    preview = { type: 'create', kind, title, folder: folderName, slides }
  }
  const approved = await needApproval(ctx, preview)
  if (approved) return approved
  try {
    const doc = await ctx.access.create(kind, title, folder.id, model)
    const tables = kind === 'document' ? countTables(String(input.markdown ?? '')) : 0
    const note = tables ? ` ${tables} table(s) were written as lists, because documents have no tables.` : ''
    return ok(
      `Created ${kind} "${title}" with id ${doc.id} in ${folderName ? `folder "${folderName}"` : 'the top level'}.${note} To change it, read it first.`,
      ctx.t('ai.tool.created', { name: title, folder: folderName ?? ctx.t('ai.topLevel') }),
      { kind: 'create', documentId: doc.id },
    )
  } catch (err) {
    return workspaceFailure(ctx, err, 'ai.tool.createFailed')
  }
}

/** The common start of every edit: the item exists, was read, has not changed since, and is still shared. */
async function prepareEdit(ctx: ToolContext, id: string, kind: WsDoc['kind']) {
  const found = await findDoc(ctx, id)
  if (isOutcome(found)) return found
  const doc = found
  if (doc.kind !== kind) {
    const tool = doc.kind === 'document' ? 'edit_document' : doc.kind === 'spreadsheet' ? 'edit_spreadsheet' : 'edit_presentation'
    return fail(`"${titleOf(ctx, doc)}" is a ${doc.kind}; use ${tool}.`, ctx.t('ai.tool.editFailed'))
  }
  const readAt = ctx.reads.get(doc.id)
  if (readAt === undefined) return fail(`Read "${titleOf(ctx, doc)}" with read_document before changing it.`, ctx.t('ai.tool.readFirst', { name: titleOf(ctx, doc) }))
  const gate = await needShare(ctx, doc)
  if (gate) return gate
  try {
    const fresh = await ctx.access.read(doc.id)
    if (fresh.revision !== readAt) {
      ctx.reads.delete(doc.id)
      return fail(`"${titleOf(ctx, doc)}" changed after you read it (it is now at revision ${fresh.revision}). Read it again, then make your change.`, ctx.t('ai.tool.changedSinceRead', { name: titleOf(ctx, doc) }))
    }
    return fresh
  } catch (err) {
    return workspaceFailure(ctx, err, 'ai.tool.editFailed')
  }
}

/** After a change the old numbering is stale: hand back the new one for small items, or ask for a fresh read. */
function afterEdit(ctx: ToolContext, doc: WsDoc, revision: number, text: string): string {
  if (text.length <= 20_000) {
    ctx.reads.set(doc.id, revision)
    return `Saved. "${titleOf(ctx, doc)}" now reads:\n\n${text}`
  }
  ctx.reads.delete(doc.id)
  return `Saved. Block and slide numbers have changed; read "${titleOf(ctx, doc)}" again before another edit.`
}

async function editDocument(input: Input, ctx: ToolContext): Promise<ToolOutcome> {
  const prep = await prepareEdit(ctx, String(input.id), 'document')
  if (isOutcome(prep)) return prep
  const { doc, model, revision } = prep
  const ops = input.operations as Input[]
  for (const [i, op] of ops.entries()) {
    const need = op.op === 'replace' || op.op === 'insert_after' ? ['block', 'markdown']
      : op.op === 'delete' ? ['block'] : op.op === 'append' || op.op === 'replace_all' ? ['markdown'] : ['find', 'replace']
    const missing = need.filter((k) => op[k] === undefined)
    if (missing.length) return fail(`operations[${i}] (${String(op.op)}) needs ${missing.join(' and ')}.`, ctx.t('ai.tool.editFailed'))
  }
  const result = applyDocumentOps((model as DocumentBody).html, ops as unknown as DocOp[])
  if ('error' in result) return fail(result.error, ctx.t('ai.tool.editFailed'))
  const html = sanitizeDocumentHtml(result.html)
  const approved = await needApproval(ctx, { type: 'edit-document', doc: refOf(doc), changes: result.changes })
  if (approved) return approved
  try {
    const next = await ctx.access.save(doc.id, { schema: 1, kind: 'document', html }, revision)
    return ok(
      afterEdit(ctx, doc, next, documentToText(documentBlocks(html))),
      ctx.t('ai.tool.edited', { name: titleOf(ctx, doc), count: result.changes.length }),
      { kind: 'edit', documentId: doc.id, before: model, revisionAfter: next },
    )
  } catch (err) {
    return workspaceFailure(ctx, err, 'ai.tool.editFailed')
  }
}

async function editSpreadsheet(input: Input, ctx: ToolContext): Promise<ToolOutcome> {
  const prep = await prepareEdit(ctx, String(input.id), 'spreadsheet')
  if (isOutcome(prep)) return prep
  const { doc, model, revision } = prep
  const edit = input as SheetEdit
  if (!edit.set_cells?.length && !edit.clear?.length && !edit.append_rows?.length) {
    return fail('Nothing to change: give set_cells, clear or append_rows.', ctx.t('ai.tool.editFailed'))
  }
  const result = applySheetEdit(model as SpreadsheetBody, edit)
  if ('error' in result) return fail(result.error, ctx.t('ai.tool.editFailed'))
  if (!result.changes.length) return ok('Nothing changed: every cell already had that value.', ctx.t('ai.tool.noChange', { name: titleOf(ctx, doc) }))
  const approved = await needApproval(ctx, { type: 'edit-spreadsheet', doc: refOf(doc), cells: result.changes })
  if (approved) return approved
  try {
    const next = await ctx.access.save(doc.id, result.body, revision)
    return ok(
      afterEdit(ctx, doc, next, sheetToText(result.body)),
      ctx.t('ai.tool.editedCells', { name: titleOf(ctx, doc), count: result.changes.length }),
      { kind: 'edit', documentId: doc.id, before: model, revisionAfter: next },
    )
  } catch (err) {
    return workspaceFailure(ctx, err, 'ai.tool.editFailed')
  }
}

async function editPresentation(input: Input, ctx: ToolContext): Promise<ToolOutcome> {
  const prep = await prepareEdit(ctx, String(input.id), 'presentation')
  if (isOutcome(prep)) return prep
  const { doc, model, revision } = prep
  const result = applyDeckOps(model as PresentationBody, input.operations as DeckOp[])
  if ('error' in result) return fail(result.error, ctx.t('ai.tool.editFailed'))
  const approved = await needApproval(ctx, { type: 'edit-presentation', doc: refOf(doc), changes: result.changes })
  if (approved) return approved
  try {
    const next = await ctx.access.save(doc.id, result.body, revision)
    return ok(
      afterEdit(ctx, doc, next, deckToText(result.body)),
      ctx.t('ai.tool.edited', { name: titleOf(ctx, doc), count: result.changes.length }),
      { kind: 'edit', documentId: doc.id, before: model, revisionAfter: next },
    )
  } catch (err) {
    return workspaceFailure(ctx, err, 'ai.tool.editFailed')
  }
}

async function metaChange(input: Input, ctx: ToolContext, apply: (doc: WsDoc) => Promise<ToolOutcome>): Promise<ToolOutcome> {
  const gate = await needWorkspace(ctx)
  if (gate) return gate
  const found = await findDoc(ctx, String(input.id))
  if (isOutcome(found)) return found
  return apply(found)
}

async function renameDocument(input: Input, ctx: ToolContext): Promise<ToolOutcome> {
  return metaChange(input, ctx, async (doc) => {
    const title = cleanTitle(input.title)
    if (!title) return fail('The new title is empty.', ctx.t('ai.tool.renameFailed'))
    const before = doc.title
    if (title === before) return ok('It already has that title.', ctx.t('ai.tool.noChange', { name: title }))
    const approved = await needApproval(ctx, { type: 'rename', doc: refOf(doc), before, after: title })
    if (approved) return approved
    try {
      await ctx.access.rename(doc.id, title)
      return ok(`Renamed to "${title}".`, ctx.t('ai.tool.renamed', { from: before || ctx.t('ai.untitled'), to: title }), { kind: 'rename', documentId: doc.id, previous: before })
    } catch (err) {
      return workspaceFailure(ctx, err, 'ai.tool.renameFailed')
    }
  })
}

async function moveDocument(input: Input, ctx: ToolContext): Promise<ToolOutcome> {
  return metaChange(input, ctx, async (doc) => {
    const target = await folderFor(ctx, input.folder)
    if (isOutcome(target)) return target
    if (target.id === doc.folderId) return ok('It is already there.', ctx.t('ai.tool.noChange', { name: titleOf(ctx, doc) }))
    const before = ctx.access.folderName(doc.folderId)
    const after = ctx.access.folderName(target.id)
    const approved = await needApproval(ctx, { type: 'move', doc: refOf(doc), before, after })
    if (approved) return approved
    const previous = doc.folderId
    try {
      await ctx.access.move(doc.id, target.id)
      return ok(`Moved to ${after ? `folder "${after}"` : 'the top level'}.`, ctx.t('ai.tool.moved', { name: titleOf(ctx, doc), folder: after ?? ctx.t('ai.topLevel') }), { kind: 'move', documentId: doc.id, previous })
    } catch (err) {
      return workspaceFailure(ctx, err, 'ai.tool.moveFailed')
    }
  })
}

async function createFolder(input: Input, ctx: ToolContext): Promise<ToolOutcome> {
  const gate = await needWorkspace(ctx)
  if (gate) return gate
  const name = cleanTitle(input.name).slice(0, 120)
  if (!name) return fail('The folder name is empty.', ctx.t('ai.tool.folderFailed'))
  await ctx.access.ensure()
  const existing = ctx.access.folderList.find((f) => f.name.trim().toLowerCase() === name.toLowerCase())
  if (existing) return ok(`A folder named "${existing.name}" already exists (id ${existing.id}); use it.`, ctx.t('ai.tool.folderExists', { name: existing.name }))
  const approved = await needApproval(ctx, { type: 'folder', name })
  if (approved) return approved
  try {
    const folder = await ctx.access.createFolder(name, (input.color as WorkspaceFolderColor) ?? 'slate')
    return ok(`Created folder "${name}" with id ${folder.id}.`, ctx.t('ai.tool.folderCreated', { name }), { kind: 'folder', folderId: folder.id })
  } catch (err) {
    return workspaceFailure(ctx, err, 'ai.tool.folderFailed')
  }
}

async function setStatus(input: Input, ctx: ToolContext): Promise<ToolOutcome> {
  return metaChange(input, ctx, async (doc) => {
    const status = input.status as WorkspaceStatus
    if (status === doc.status) return ok(`It is already ${status}.`, ctx.t('ai.tool.noChange', { name: titleOf(ctx, doc) }))
    const approved = await needApproval(ctx, { type: 'status', doc: refOf(doc), before: doc.status, after: status })
    if (approved) return approved
    const previous = doc.status
    try {
      await ctx.access.setStatus(doc.id, status)
      return ok(`Status set to ${status}.`, ctx.t('ai.tool.statusSet', { name: titleOf(ctx, doc), status: ctx.t(STATUS_KEY[status]) }), { kind: 'status', documentId: doc.id, previous })
    } catch (err) {
      return workspaceFailure(ctx, err, 'ai.tool.statusFailed')
    }
  })
}

async function setTags(input: Input, ctx: ToolContext): Promise<ToolOutcome> {
  return metaChange(input, ctx, async (doc) => {
    const tags = [...new Set((input.tags as string[]).map((s) => s.trim()).filter(Boolean))].slice(0, 20)
    const before = doc.tags
    if (JSON.stringify(tags) === JSON.stringify(before)) return ok('The tags are unchanged.', ctx.t('ai.tool.noChange', { name: titleOf(ctx, doc) }))
    const approved = await needApproval(ctx, { type: 'tags', doc: refOf(doc), before, after: tags })
    if (approved) return approved
    try {
      await ctx.access.setTags(doc.id, tags)
      return ok(`Tags set to: ${tags.join(', ') || '(none)'}.`, ctx.t('ai.tool.tagsSet', { name: titleOf(ctx, doc) }), { kind: 'tags', documentId: doc.id, previous: before })
    } catch (err) {
      return workspaceFailure(ctx, err, 'ai.tool.tagsFailed')
    }
  })
}

function updatePlan(input: Input, ctx: ToolContext): ToolOutcome {
  const steps = input.steps as { title: string; status: string }[]
  const done = steps.filter((s) => s.status === 'done').length
  return ok('Plan shown to the person.', ctx.t('ai.tool.plan', { done, total: steps.length }))
}

export type Runner = (input: Input, ctx: ToolContext) => Promise<ToolOutcome> | ToolOutcome

export const WORKSPACE_RUNNERS: Record<string, Runner> = {
  update_plan: updatePlan,
  list_workspace: listWorkspace,
  search_workspace: searchWorkspace,
  read_document: readDocument,
  create_document: (i, c) => createItem('document', i, c),
  create_spreadsheet: (i, c) => createItem('spreadsheet', i, c),
  create_presentation: (i, c) => createItem('presentation', i, c),
  edit_document: editDocument,
  edit_spreadsheet: editSpreadsheet,
  edit_presentation: editPresentation,
  rename_document: renameDocument,
  move_document: moveDocument,
  create_workspace_folder: createFolder,
  set_document_status: setStatus,
  set_document_tags: setTags,
}

/** Workspace tools that only read: several of these may run at the same time. */
export const WORKSPACE_READ_ONLY = ['update_plan', 'list_workspace', 'search_workspace', 'read_document']

/** For consent texts: who receives what is shared. */
export function recipientLabel(model: AIModel): string {
  return model.local ? model.label : `${vendorOf(model)} (${model.label})`
}
