// workspace/importFile.ts — a file from this device as a Workspace document.
//
// Everything happens in this browser: the file is read here and goes the same
// way as a document typed by hand, so the server gets none of it readable.
// Office files are read by utils/workspace/officeImport.ts, text by what is
// below. A formula in a text file stays text: somebody else wrote it.

import type { DocumentModel, WorkspaceKind } from '../../utils/workspace/provider'
import { selectProvider } from '../../utils/workspace/provider'
import { WORKSPACE_PROVIDERS } from '../../utils/workspace/localProvider'
import type { DocumentBody } from '../../utils/workspace/localProvider'
import type { Dropped } from '../../utils/workspace/dropped'
import { importOfficeFile, sheetOfText } from '../../utils/workspace/officeImport'
import type { OfficeFormat } from '../../utils/workspace/office'
import { decodeText } from '../../utils/decodeText'

export interface ImportResult {
  kind: WorkspaceKind
  title: string
  model: DocumentModel
  dropped: Dropped[]
}

/**
 * Why an import could not proceed. A single "unsupported" for every case is
 * what produced the old one-line alert; the UI can only be specific if this is.
 */
export type ImportFailure =
  | { reason: 'unsupported'; ext: string }
  /** .doc/.xls/.ppt — the pre-2007 binary formats, which are not OOXML. */
  | { reason: 'legacy'; ext: string }
  | { reason: 'tooLarge'; limitBytes: number }
  | { reason: 'unreadable' }
  | { reason: 'empty' }

export type ImportOutcome =
  | { ok: true; result: ImportResult }
  | { ok: false; failure: ImportFailure }

/** 5 MB of text is already an enormous document. */
const MAX_TEXT_BYTES = 5 * 1024 * 1024
/**
 * Office files carry fonts, themes and images, so the same 5 MB ceiling would
 * reject ordinary real-world decks. Still bounded: the whole file is read into
 * memory and parsed on the main thread.
 */
const MAX_OFFICE_BYTES = 25 * 1024 * 1024

/** Extension → what we do with it. The single source of truth for Import. */
const TEXT_DOC_EXT = ['txt', 'md', 'markdown'] as const
const TEXT_SHEET_EXT = ['csv', 'tsv'] as const
const OFFICE_EXT = { docx: 'document', xlsx: 'spreadsheet', pptx: 'presentation' } as const
/** Pre-OOXML binaries. Named so they get a real explanation, not "unsupported". */
const LEGACY_EXT = ['doc', 'xls', 'ppt'] as const

/**
 * The file picker's `accept`. Exported so the two Import buttons cannot drift
 * apart again — they previously carried two hand-maintained copies of this
 * string, which is how one of them ended up missing every Office format.
 *
 * Extensions AND MIME types: some platforms filter on one, some the other, and
 * OOXML MIME strings are long enough that omitting them silently greys out
 * valid files on Windows.
 */
export const IMPORT_ACCEPT = [
  '.txt', '.md', '.markdown', '.csv', '.tsv',
  '.docx', '.xlsx', '.pptx',
  'text/plain', 'text/markdown', 'text/csv', 'text/tab-separated-values',
  'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  'application/vnd.openxmlformats-officedocument.presentationml.presentation',
].join(',')

function extensionOf(name: string): string {
  const m = /\.([^.]+)$/.exec(name.toLowerCase())
  return m ? m[1] : ''
}

/**
 * What an Office file is, or null for anything else. Only these can be offered
 * the Office editor, which opens the file as it is.
 */
export function officeFileOf(file: File): { kind: WorkspaceKind; format: OfficeFormat } | null {
  if (file.size === 0 || file.size > MAX_OFFICE_BYTES) return null
  const format = extensionOf(file.name)
  const kind = (OFFICE_EXT as Record<string, WorkspaceKind>)[format]
  return kind ? { kind, format: format as OfficeFormat } : null
}

function escapeHtml(s: string): string {
  return s
    .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;').replace(/'/g, '&#39;')
}

/**
 * Minimal markdown → HTML. Headings, bullets and paragraphs only, matching
 * exactly what the document editor's sanitizer allows through — anything
 * richer would be stripped on the next open, so producing it would be a lie.
 */
function markdownToHtml(text: string): string {
  const lines = text.replace(/\r\n?/g, '\n').split('\n')
  const out: string[] = []
  let inList = false

  const closeList = () => { if (inList) { out.push('</ul>'); inList = false } }

  for (const line of lines) {
    const trimmed = line.trim()
    if (!trimmed) { closeList(); continue }

    const heading = /^(#{1,3})\s+(.*)$/.exec(trimmed)
    if (heading) {
      closeList()
      const level = heading[1].length
      out.push(`<h${level}>${escapeHtml(heading[2])}</h${level}>`)
      continue
    }
    const bullet = /^[-*+]\s+(.*)$/.exec(trimmed)
    if (bullet) {
      if (!inList) { out.push('<ul>'); inList = true }
      out.push(`<li>${escapeHtml(bullet[1])}</li>`)
      continue
    }
    closeList()
    // Inline bold/italic, applied after escaping so the markers can't inject.
    const inline = escapeHtml(trimmed)
      .replace(/\*\*(.+?)\*\*/g, '<b>$1</b>')
      .replace(/(^|\W)\*(?!\s)(.+?)(?<!\s)\*(?=\W|$)/g, '$1<i>$2</i>')
    out.push(`<p>${inline}</p>`)
  }
  closeList()
  return out.join('')
}

/**
 * A display title from the filename.
 *
 * The extension goes, and so does any directory component: a picker on some
 * platforms hands back a relative path, and "folder/notes" is not a title.
 * Trimmed and capped, but otherwise left alone — spaces and accents are
 * perfectly good in a title, and the value is encrypted before it is stored.
 */
export function titleFromFilename(name: string): string {
  const base = name.split(/[/\\]/).pop() ?? name
  return base.replace(/\.[^.]+$/, '').trim().slice(0, 120)
}

/** Turns a picked file into a ready-to-create document, or says why it can't. */
export async function importFileToModel(file: File): Promise<ImportOutcome> {
  const ext = extensionOf(file.name)
  const title = titleFromFilename(file.name)

  if (file.size === 0) return { ok: false, failure: { reason: 'empty' } }

  if ((LEGACY_EXT as readonly string[]).includes(ext)) {
    return { ok: false, failure: { reason: 'legacy', ext } }
  }

  // ── Office (OOXML) ─────────────────────────────────────────────────────────
  const officeKind = (OFFICE_EXT as Record<string, WorkspaceKind>)[ext]
  if (officeKind) {
    if (file.size > MAX_OFFICE_BYTES) {
      return { ok: false, failure: { reason: 'tooLarge', limitBytes: MAX_OFFICE_BYTES } }
    }
    try {
      const buf = await file.arrayBuffer()
      const parsed = await importOfficeFile(ext, buf)
      return { ok: true, result: { kind: officeKind, title, model: parsed.model, dropped: parsed.dropped } }
    } catch {
      // A truncated download, a password-protected file, or something merely
      // named .docx. All of them are "we could not read this", not a crash.
      return { ok: false, failure: { reason: 'unreadable' } }
    }
  }

  // ── Text family ───────────────────────────────────────────────────────────
  const isSheet = (TEXT_SHEET_EXT as readonly string[]).includes(ext)
  const isText = (TEXT_DOC_EXT as readonly string[]).includes(ext)
  if (!isSheet && !isText) return { ok: false, failure: { reason: 'unsupported', ext } }

  if (file.size > MAX_TEXT_BYTES) {
    return { ok: false, failure: { reason: 'tooLarge', limitBytes: MAX_TEXT_BYTES } }
  }

  const bytes = await file.arrayBuffer().catch(() => null)
  if (!bytes) return { ok: false, failure: { reason: 'unreadable' } }
  const text = decodeText(bytes)
  if (isSheet) return { ok: true, result: { kind: 'spreadsheet', title, ...sheetOfText(text) } }

  const html = ext === 'txt'
    ? text.replace(/\r\n?/g, '\n').split('\n\n')
        .filter((p) => p.trim())
        .map((p) => `<p>${escapeHtml(p.trim()).replace(/\n/g, '<br>')}</p>`)
        .join('')
    : markdownToHtml(text)

  const provider = selectProvider(WORKSPACE_PROVIDERS, 'document')
  const base = provider.createEmptyModel('document') as DocumentBody
  return { ok: true, result: { kind: 'document', title, model: { ...base, html }, dropped: [] } }
}
