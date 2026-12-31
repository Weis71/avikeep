// services/ai/xwork/build.ts — the files XWork can produce, built in the browser.
//
// The model writes content (Markdown, rows, slides, text) and never file bytes:
// each format is produced here by a writer that is ours and tested, then the
// result is uploaded like any other file.

import { buildOfficeFile } from '../../../utils/workspace/office'
import { buildWorkbook, resolveFormulas, rowsToCsv, type SheetInput } from '../../../utils/workspace/writeWorkbook'
import { slidesToDeck } from '../deck'
import { markdownToDocx } from './docx'

export const OUTPUT_FORMATS = ['docx', 'xlsx', 'csv', 'pptx', 'md', 'txt'] as const
export type OutputFormat = typeof OUTPUT_FORMATS[number]

export const MIME_OF: Record<OutputFormat, string> = {
  docx: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  xlsx: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  csv: 'text/csv',
  pptx: 'application/vnd.openxmlformats-officedocument.presentationml.presentation',
  md: 'text/markdown',
  txt: 'text/plain',
}

/** What the model gives for a file. Which fields count depends on the format. */
export interface FileContent {
  markdown?: string
  text?: string
  sheets?: SheetInput[]
  rows?: string[][]
  slides?: { title?: string; body?: string }[]
}

/** The field each format is written from, for messages to the model. */
export const CONTENT_FIELD: Record<OutputFormat, string> = {
  docx: 'markdown', md: 'markdown', txt: 'text', xlsx: 'sheets (or rows)', csv: 'rows', pptx: 'slides',
}

export function buildFile(format: OutputFormat, content: FileContent, title: string): { blob: Blob } | { error: string } {
  switch (format) {
    case 'docx':
    case 'md': {
      if (typeof content.markdown !== 'string' || !content.markdown.trim()) return { error: `A ${format} file is written from "markdown", which is missing or empty.` }
      return { blob: format === 'docx' ? markdownToDocx(content.markdown, title) : new Blob([content.markdown], { type: MIME_OF.md }) }
    }
    case 'txt': {
      const text = content.text ?? content.markdown
      if (typeof text !== 'string' || !text.trim()) return { error: 'A txt file is written from "text", which is missing or empty.' }
      return { blob: new Blob([text], { type: MIME_OF.txt }) }
    }
    case 'xlsx': {
      const sheets = content.sheets?.length ? content.sheets : content.rows?.length ? [{ rows: content.rows }] : []
      if (!sheets.some((s) => s.rows?.length)) return { error: 'An xlsx file is written from "sheets" (or "rows"), which is missing or empty.' }
      return { blob: buildWorkbook(sheets) }
    }
    case 'csv': {
      const rows = content.rows?.length ? content.rows : content.sheets?.[0]?.rows ?? []
      if (!rows.length) return { error: 'A csv file is written from "rows", which is missing or empty.' }
      return { blob: new Blob([rowsToCsv(resolveFormulas(rows))], { type: MIME_OF.csv }) }
    }
    case 'pptx': {
      const slides = (content.slides ?? []).map((s) => ({ title: String(s.title ?? ''), body: String(s.body ?? '') }))
      if (!slides.length) return { error: 'A pptx file is written from "slides", which is missing or empty.' }
      return { blob: buildOfficeFile('presentation', slidesToDeck(slides)).blob }
    }
    default:
      return { error: `"${String(format)}" is not a format XWork can create.` }
  }
}

/** The extension of a file name, lower case, without the dot. */
export function extensionOf(name: string): string {
  const m = /\.([A-Za-z0-9]{1,8})$/.exec(name)
  return m ? m[1].toLowerCase() : ''
}

/** A file name for the format: the extension is set (or replaced) to match. */
export function withExtension(name: string, format: OutputFormat): string {
  // eslint-disable-next-line no-control-regex
  const clean = name.replace(/[\u0000-\u001f\\/]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 180) || 'Untitled'
  const ext = extensionOf(clean)
  if (ext === format) return clean
  if (ext && (OUTPUT_FORMATS as readonly string[]).includes(ext)) return `${clean.slice(0, -ext.length - 1)}.${format}`
  return `${clean}.${format}`
}

/** The format a new version of a file is written in: the same, except a PDF or legacy Office file. */
export function versionFormat(name: string): OutputFormat | null {
  const ext = extensionOf(name)
  if (ext === 'docx' || ext === 'docm' || ext === 'doc' || ext === 'pdf' || ext === 'rtf' || ext === 'odt') return 'docx'
  if (ext === 'xlsx' || ext === 'xlsm' || ext === 'xls' || ext === 'ods') return 'xlsx'
  if (ext === 'pptx' || ext === 'ppt' || ext === 'odp') return 'pptx'
  if (ext === 'csv' || ext === 'tsv') return 'csv'
  if (ext === 'md' || ext === 'markdown') return 'md'
  if (ext === 'txt' || ext === 'log' || ext === '') return 'txt'
  return null
}

/** Whether that version can be the new content of the file itself. Not when it is of another kind: a PDF's is a Word document. */
export function canReplace(name: string): boolean {
  const ext = extensionOf(name)
  return ext === versionFormat(name) || ext === 'markdown' || ext === 'log' || ext === ''
}
