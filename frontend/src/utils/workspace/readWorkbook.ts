// workspace/readWorkbook.ts — the sheets of an Excel workbook, and what their
// cells show. One reader for opening a workbook as a Workspace document and for
// showing one to the assistant. Nothing in a workbook is run: macros, links and
// embedded files are not even unpacked. No DOM, so that it runs in tests.

import { attr, child, kids, parseXmlBytes } from './slides/xml'
import type { XNode } from './slides/xml'

export interface WorkbookCell {
  row: number
  col: number
  /** What it showed when the workbook was saved, dates as 2024-03-01. Empty
   *  when a formula was never worked out. */
  value: string
  /** Its formula without the "="; empty when that stands in another cell;
   *  undefined when it has none. */
  formula: string | undefined
  /** The value is text, whatever it looks like. */
  text: boolean
}

export interface WorkbookSheet {
  name: string
  hidden: boolean
  /** Its cells, row by row; read while they are asked for. */
  cells: () => Generator<WorkbookCell>
}

/** The parts of the package that are needed; everything else stays packed. */
export const isWorkbookPart = (name: string): boolean =>
  ['xl/workbook.xml', 'xl/_rels/workbook.xml.rels', 'xl/sharedStrings.xml', 'xl/styles.xml'].includes(name)
  || /^xl\/worksheets\/[^/]+\.xml$/.test(name)

const BUILTIN_DATE_FORMATS = new Set([14, 15, 16, 17, 18, 19, 20, 21, 22, 27, 28, 29, 30, 31, 32, 33, 34, 35, 36, 45, 46, 47, 50, 51, 52, 53, 54, 55, 56, 57, 58])

export function isDateFormat(id: number, code: string | undefined): boolean {
  if (BUILTIN_DATE_FORMATS.has(id)) return true
  if (!code) return false
  const bare = code.replace(/"[^"]*"/g, '').replace(/\[[^\]]*\]/g, '').replace(/\\./g, '')
  return /[dmyhs]/i.test(bare) && !/^general$/i.test(bare.trim())
}

/** An Excel serial date as text: "2024-03-01", or with the time when it has one. */
export function serialToDate(serial: number, date1904 = false): string {
  const base = date1904 ? Date.UTC(1904, 0, 1) : Date.UTC(1899, 11, 30)
  const d = new Date(base + Math.round(serial * 86_400_000))
  if (Number.isNaN(d.getTime())) return String(serial)
  const iso = d.toISOString()
  const hasTime = Math.abs(serial - Math.trunc(serial)) > 1e-9
  if (serial < 1 && hasTime) return iso.slice(11, 16)
  return hasTime ? `${iso.slice(0, 10)} ${iso.slice(11, 16)}` : iso.slice(0, 10)
}

function cleanNumber(v: string): string {
  const n = Number(v)
  if (!Number.isFinite(n)) return v
  return String(parseFloat(n.toPrecision(15)))
}

function richText(node: XNode | null): string {
  if (!node) return ''
  const t = child(node, 't')
  if (t) return t.text
  return kids(node, 'r').map((r) => child(r, 't')?.text ?? '').join('')
}

/** "B7" → its place. Files may go far beyond what a sheet here can hold. */
function placeOf(ref: string | null): { row: number; col: number } | null {
  const m = /^\$?([A-Z]{1,3})\$?(\d{1,7})$/.exec(ref ?? '')
  if (!m) return null
  let col = 0
  for (const letter of m[1]) col = col * 26 + letter.charCodeAt(0) - 64
  return { row: Number(m[2]) - 1, col: col - 1 }
}

/** The sheets in the order of their tabs, or null when this is no workbook. */
export function workbookSheets(parts: Map<string, Uint8Array>): WorkbookSheet[] | null {
  const workbook = parseXmlBytes(parts.get('xl/workbook.xml'))
  if (!workbook) return null
  const date1904 = ['1', 'true'].includes(attr(child(workbook, 'workbookPr'), 'date1904') ?? '')

  const targets = new Map<string, string>()
  for (const rel of kids(parseXmlBytes(parts.get('xl/_rels/workbook.xml.rels')), 'Relationship')) {
    const target = attr(rel, 'Target') ?? ''
    targets.set(attr(rel, 'Id') ?? '', target.startsWith('/') ? target.slice(1) : `xl/${target.replace(/^\.\//, '')}`)
  }

  const shared = kids(parseXmlBytes(parts.get('xl/sharedStrings.xml')), 'si').map(richText)
  const styles = parseXmlBytes(parts.get('xl/styles.xml'))
  const formats = new Map<number, string>()
  for (const f of kids(child(styles, 'numFmts'), 'numFmt')) formats.set(Number(attr(f, 'numFmtId')), attr(f, 'formatCode') ?? '')
  const isDate = kids(child(styles, 'cellXfs'), 'xf').map((x) => {
    const id = Number(attr(x, 'numFmtId') ?? 0)
    return isDateFormat(id, formats.get(id))
  })

  const shown = (cell: XNode): Pick<WorkbookCell, 'value' | 'text'> => {
    const v = child(cell, 'v')?.text ?? ''
    switch (attr(cell, 't')) {
      case 's': return { value: shared[Number(v)] ?? '', text: true }
      case 'inlineStr': return { value: richText(child(cell, 'is')), text: true }
      case 'str': return { value: v, text: true }
      case 'b': return { value: v === '1' ? 'TRUE' : 'FALSE', text: false }
      case 'e': return { value: v || '#ERROR', text: false }
      case 'd': return { value: v, text: false }
    }
    if (!v) return { value: '', text: false }
    return { value: isDate[Number(attr(cell, 's') ?? 0)] ? serialToDate(Number(v), date1904) : cleanNumber(v), text: false }
  }

  function* cellsOf(part: string): Generator<WorkbookCell> {
    let nextRow = 0
    for (const line of kids(child(parseXmlBytes(parts.get(part)), 'sheetData'), 'row')) {
      const row = (Number(attr(line, 'r')) || nextRow + 1) - 1
      nextRow = row + 1
      let nextCol = 0
      for (const cell of kids(line, 'c')) {
        const col = placeOf(attr(cell, 'r'))?.col ?? nextCol
        nextCol = col + 1
        yield { row, col, formula: child(cell, 'f')?.text.trim(), ...shown(cell) }
      }
    }
  }

  return kids(child(workbook, 'sheets'), 'sheet').map((s, i) => {
    const part = targets.get(attr(s, 'id') ?? '') ?? `xl/worksheets/sheet${i + 1}.xml`
    return {
      name: attr(s, 'name') ?? `Sheet${i + 1}`,
      hidden: (attr(s, 'state') ?? 'visible') !== 'visible',
      cells: () => cellsOf(part),
    }
  })
}
