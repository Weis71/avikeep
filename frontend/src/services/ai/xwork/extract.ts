// services/ai/xwork/extract.ts — Word and Excel files as text XWork can read.
//
// The Workspace importer turns a Word file into a Workspace document and one
// sheet of an Excel file into a Workspace sheet. Both lose what matters when the
// point is to read a file: Workspace documents have no tables, and a Workspace
// sheet is only one. XWork needs the whole content, so it reads the packages
// directly:
//
//   • Word: headings, paragraphs (bold and italic kept), numbered and bulleted
//     lists with their real numbers, tables as Markdown tables, text boxes.
//   • Excel: every sheet, with cell references, dates shown as dates, and the
//     cached result of each formula.
//
// Nothing in a file is executed: macros, fields and embedded objects are data
// to be skipped, never run. No DOM is used, so this runs (and is tested) in Node.

import { columnName } from '../../../utils/workspace/formula'
import { isWorkbookPart, workbookSheets } from '../../../utils/workspace/readWorkbook'
import { attr, child, kids, parseXmlBytes, type XNode } from '../../../utils/workspace/slides/xml'
import { readZipEntries, ZipError } from '../../../utils/workspace/zip'

export const MAX_SHEET_ROWS = 5000
export const MAX_SHEET_COLS = 80

export class ExtractError extends Error {
  constructor(message: string) {
    super(message)
    this.name = 'ExtractError'
  }
}

async function entries(buffer: ArrayBuffer, want: (name: string) => boolean): Promise<Map<string, Uint8Array>> {
  try {
    return await readZipEntries(buffer, want)
  } catch (err) {
    if (err instanceof ZipError) throw new ExtractError(err.message)
    throw new ExtractError('This file could not be opened.')
  }
}

function isOn(node: XNode | null): boolean {
  if (!node) return false
  const v = attr(node, 'val')
  return v === null || !['0', 'false', 'off', 'none'].includes(v)
}

// ── Word ──────────────────────────────────────────────────────────────────────

interface Piece { text: string; b: boolean; i: boolean }

/** Heading level by paragraph style id, from the style's English name or its outline level. */
function headingStyles(styles: XNode | null): Map<string, number> {
  const out = new Map<string, number>()
  for (const s of kids(styles, 'style')) {
    if (attr(s, 'type') !== 'paragraph') continue
    const id = attr(s, 'styleId')
    if (!id) continue
    const name = (attr(child(s, 'name'), 'val') ?? '').trim().toLowerCase()
    const outline = attr(child(child(s, 'pPr'), 'outlineLvl'), 'val')
    const m = /^heading\s*([1-9])$/.exec(name)
    let level = 0
    if (m) level = Number(m[1])
    else if (name === 'title') level = 1
    else if (name === 'subtitle') level = 2
    else if (outline !== null && Number(outline) >= 0 && Number(outline) < 9) level = Number(outline) + 1
    if (level) out.set(id, Math.min(level, 6))
  }
  return out
}

/** Whether list level `ilvl` of list `numId` is numbered or bulleted. */
function listFormats(numbering: XNode | null): (numId: string, ilvl: number) => 'ordered' | 'bullet' {
  const abstract = new Map<string, Map<number, string>>()
  for (const a of kids(numbering, 'abstractNum')) {
    const levels = new Map<number, string>()
    for (const l of kids(a, 'lvl')) levels.set(Number(attr(l, 'ilvl') ?? 0), attr(child(l, 'numFmt'), 'val') ?? 'bullet')
    abstract.set(attr(a, 'abstractNumId') ?? '', levels)
  }
  const nums = new Map<string, string>()
  for (const n of kids(numbering, 'num')) nums.set(attr(n, 'numId') ?? '', attr(child(n, 'abstractNumId'), 'val') ?? '')
  return (numId, ilvl) => {
    const fmt = abstract.get(nums.get(numId) ?? '')?.get(ilvl) ?? 'bullet'
    return fmt === 'bullet' || fmt === 'none' ? 'bullet' : 'ordered'
  }
}

function collectRuns(node: XNode, out: Piece[]): void {
  for (const c of node.children) {
    switch (c.local) {
      case 'r': {
        const rPr = child(c, 'rPr')
        const b = isOn(child(rPr, 'b'))
        const i = isOn(child(rPr, 'i'))
        for (const rc of c.children) {
          if (rc.local === 't') out.push({ text: rc.text, b, i })
          else if (rc.local === 'tab') out.push({ text: '\t', b: false, i: false })
          else if (rc.local === 'br' || rc.local === 'cr') out.push({ text: '\n', b: false, i: false })
          else if (rc.local === 'noBreakHyphen') out.push({ text: '-', b, i })
          else if (rc.local === 'AlternateContent') {
            const pick = child(rc, 'Choice') ?? child(rc, 'Fallback')
            if (pick) collectRuns(pick, out)
          }
        }
        break
      }
      // Containers whose runs are part of the text. Deleted text (w:del,
      // w:moveFrom) is left out: it is not in the document any more.
      case 'hyperlink': case 'ins': case 'moveTo': case 'smartTag': case 'fldSimple': case 'customXml': case 'bdo': case 'dir':
        collectRuns(c, out)
        break
      case 'sdt':
        collectRuns(child(c, 'sdtContent') ?? c, out)
        break
      case 'AlternateContent': {
        const pick = child(c, 'Choice') ?? child(c, 'Fallback')
        if (pick) collectRuns(pick, out)
        break
      }
      default:
        break
    }
  }
}

function inlineMarkdown(pieces: Piece[], plain = false): string {
  // Join neighbours with the same style first, so "**a****b**" never appears.
  const merged: Piece[] = []
  for (const p of pieces) {
    const last = merged[merged.length - 1]
    if (last && last.b === p.b && last.i === p.i) last.text += p.text
    else merged.push({ ...p })
  }
  return merged.map((p) => {
    if (plain || (!p.b && !p.i) || !p.text.trim()) return p.text
    const lead = /^\s*/.exec(p.text)?.[0] ?? ''
    const trail = /\s*$/.exec(p.text)?.[0] ?? ''
    const mark = p.b && p.i ? '***' : p.b ? '**' : '*'
    return `${lead}${mark}${p.text.trim()}${mark}${trail}`
  }).join('')
}

/** Text boxes anchored in a paragraph (the Fallback copy of each is skipped). */
function textBoxes(node: XNode, out: XNode[]): void {
  for (const c of node.children) {
    if (c.local === 'Fallback') continue
    if (c.local === 'txbxContent') { out.push(c); continue }
    textBoxes(c, out)
  }
}

interface WordContext {
  headings: Map<string, number>
  listKind: (numId: string, ilvl: number) => 'ordered' | 'bullet'
  counters: Map<string, number>
  /** Inside a table cell: plain text, no emphasis markers (a bold header row says nothing the table does not). */
  plain?: boolean
}

interface Part { text: string; list: boolean }

function paragraph(p: XNode, ctx: WordContext, out: Part[]): void {
  const pPr = child(p, 'pPr')
  const styleId = attr(child(pPr, 'pStyle'), 'val') ?? ''
  const outline = attr(child(pPr, 'outlineLvl'), 'val')
  const level = ctx.headings.get(styleId) ?? (outline !== null && Number(outline) < 9 ? Number(outline) + 1 : 0)
  const pieces: Piece[] = []
  collectRuns(p, pieces)
  const text = inlineMarkdown(pieces, level > 0 || !!ctx.plain).replace(/\s+$/, '')
  const numPr = child(pPr, 'numPr')
  const numId = attr(child(numPr, 'numId'), 'val')
  if (text.trim()) {
    if (level) {
      out.push({ text: `${'#'.repeat(Math.min(level, 6))} ${text.trim().replace(/\n+/g, ' ')}`, list: false })
    } else if (numId && numId !== '0') {
      const ilvl = Math.min(8, Number(attr(child(numPr, 'ilvl'), 'val') ?? 0) || 0)
      const indent = '   '.repeat(ilvl)
      if (ctx.listKind(numId, ilvl) === 'ordered') {
        const key = `${numId}:${ilvl}`
        const n = (ctx.counters.get(key) ?? 0) + 1
        ctx.counters.set(key, n)
        for (let deeper = ilvl + 1; deeper <= 8; deeper += 1) ctx.counters.delete(`${numId}:${deeper}`)
        out.push({ text: `${indent}${n}. ${text.trim()}`, list: true })
      } else {
        out.push({ text: `${indent}- ${text.trim()}`, list: true })
      }
    } else {
      out.push({ text, list: false })
    }
  }
  const boxes: XNode[] = []
  textBoxes(p, boxes)
  for (const box of boxes) walkBody(box, ctx, out)
}

function cellText(tc: XNode, ctx: WordContext): string {
  const parts: Part[] = []
  walkBody(tc, { ...ctx, plain: true }, parts)
  return parts.map((x) => x.text.trim()).filter(Boolean).join(' / ')
    .replace(/\s*\n\s*/g, ' ').replace(/\|/g, '\\|')
}

function table(tbl: XNode, ctx: WordContext, out: Part[]): void {
  const rows: string[][] = []
  for (const tr of kids(tbl, 'tr')) {
    const row: string[] = []
    for (const tc of kids(tr, 'tc')) {
      row.push(cellText(tc, ctx))
      const span = Number(attr(child(child(tc, 'tcPr'), 'gridSpan'), 'val') ?? 1)
      for (let s = 1; s < Math.min(span, 50); s += 1) row.push('')
    }
    if (row.length) rows.push(row)
  }
  if (!rows.length) return
  const width = Math.max(...rows.map((r) => r.length))
  const line = (r: string[]) => `| ${Array.from({ length: width }, (_, i) => r[i] ?? '').join(' | ')} |`
  out.push({
    text: [line(rows[0]), `|${' --- |'.repeat(width)}`, ...rows.slice(1).map(line)].join('\n'),
    list: false,
  })
}

function walkBody(node: XNode, ctx: WordContext, out: Part[]): void {
  for (const c of node.children) {
    if (c.local === 'p') paragraph(c, ctx, out)
    else if (c.local === 'tbl') table(c, ctx, out)
    else if (c.local === 'sdt') walkBody(child(c, 'sdtContent') ?? c, ctx, out)
    else if (c.local === 'customXml' || c.local === 'ins' || c.local === 'moveTo') walkBody(c, ctx, out)
    else if (c.local === 'AlternateContent') {
      const pick = child(c, 'Choice') ?? child(c, 'Fallback')
      if (pick) walkBody(pick, ctx, out)
    }
  }
}

function joinParts(parts: Part[]): string {
  let s = ''
  parts.forEach((p, i) => {
    if (i > 0) s += p.list && parts[i - 1].list ? '\n' : '\n\n'
    s += p.text
  })
  return s
}

/** A .docx (or .docm: its macros are never run) as Markdown. */
export async function docxToMarkdown(buffer: ArrayBuffer): Promise<string> {
  const files = await entries(buffer, (n) => n === 'word/document.xml' || n === 'word/styles.xml' || n === 'word/numbering.xml')
  const doc = parseXmlBytes(files.get('word/document.xml'))
  const body = child(doc, 'body')
  if (!doc || !body) throw new ExtractError('This is not a Word document, or it is damaged.')
  const ctx: WordContext = {
    headings: headingStyles(parseXmlBytes(files.get('word/styles.xml'))),
    listKind: listFormats(parseXmlBytes(files.get('word/numbering.xml'))),
    counters: new Map(),
  }
  const parts: Part[] = []
  walkBody(body, ctx, parts)
  return joinParts(parts)
}

// ── Excel ─────────────────────────────────────────────────────────────────────

/** Every sheet of an .xlsx (or .xlsm: its macros are never run) as Markdown tables with cell references. */
export async function xlsxToText(buffer: ArrayBuffer): Promise<string> {
  const sheets = workbookSheets(await entries(buffer, isWorkbookPart))
  if (!sheets) throw new ExtractError('This is not an Excel workbook, or it is damaged.')
  if (!sheets.length) throw new ExtractError('This workbook has no sheets.')
  return sheets.map((sheet, index) => {
    const label = `## Sheet ${index + 1}: "${sheet.name}"${sheet.hidden ? ' (hidden)' : ''}`
    const grid = new Map<number, string[]>()
    let last = -1
    let truncated = false
    for (const { row, col, value, formula } of sheet.cells()) {
      if (row >= MAX_SHEET_ROWS) { truncated = true; break }
      if (col >= MAX_SHEET_COLS) { truncated = true; continue }
      const text = (value || (formula ? `=${formula}` : '')).replace(/\s*\n\s*/g, ' ').replace(/\|/g, '\\|').trim()
      if (!text) continue
      if (!grid.has(row)) grid.set(row, [])
      grid.get(row)![col] = text
      last = Math.max(last, col)
    }
    if (!grid.size) return `${label}\n\n(empty)`
    const cols = Array.from({ length: last + 1 }, (_, i) => i)
    const lines = [...grid].sort(([a], [b]) => a - b).map(([row, cells]) => `| ${row + 1} | ${cols.map((c) => cells[c] ?? '').join(' | ')} |`)
    const table = [`| Row | ${cols.map(columnName).join(' | ')} |`, `|${' --- |'.repeat(cols.length + 1)}`, ...lines].join('\n')
    const note = truncated ? `\n\n(Only the first ${MAX_SHEET_ROWS} rows and ${MAX_SHEET_COLS} columns are included.)` : ''
    return `${label} — ${lines.length} row(s) with data, columns A to ${columnName(last)}\n\n${table}${note}`
  }).join('\n\n')
}
