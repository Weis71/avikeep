// services/ai/sheet.ts — spreadsheets as the agent reads and edits them.
//
// A Workspace spreadsheet is a sparse map of "row,col" → raw input (a formula
// keeps its leading "="). The agent sees it in A1 notation, with each formula's
// computed value beside it, and changes it cell by cell. Pure functions: the
// same evaluator the grid uses (utils/workspace/formula.ts), no DOM.

import { SHEET_MOST_COLS, SHEET_MOST_ROWS, calculator, cellKey, columnName, parseRef, usedSize } from '../../utils/workspace/formula'
import type { SpreadsheetBody } from '../../utils/workspace/localProvider'

/** What one read hands the model at most; a bigger sheet is summarised as truncated. */
const MAX_READ_CELLS = 4000
const MAX_READ_CHARS = 150_000
/** How many cells one range in an edit may name. */
const MAX_RANGE = 30_000

const a1 = (row: number, col: number): string => `${columnName(col)}${row + 1}`

function quoteCell(s: string): string {
  return /[|\n]/.test(s) ? JSON.stringify(s) : s
}

/** The sheet as text: a grid of values, then every formula with its result. */
export function sheetToText(body: SpreadsheetBody): string {
  const { rows, cols } = usedSize(body.cells)
  if (rows === 0) return 'The spreadsheet is empty.'
  const show = calculator((r, c) => body.cells[cellKey(r, c)])
  const lines: string[] = [`Used range A1:${a1(rows - 1, cols - 1)} (${rows} rows × ${cols} columns). Values are shown computed; formulas are listed after the grid.`]
  lines.push(['', ...Array.from({ length: cols }, (_, c) => columnName(c))].join(' | '))
  let shown = 0
  let size = 0
  let truncated = false
  const formulas: string[] = []
  for (let r = 0; r < rows; r++) {
    const cells: string[] = [String(r + 1)]
    // Empty rows are left out, and so is what is empty at the end of one.
    for (let c = 0; c < cols; c++) {
      const raw = body.cells[cellKey(r, c)]
      if (!raw) continue
      if (raw.startsWith('=')) formulas.push(`${a1(r, c)}: ${raw} → ${show(r, c)}`)
      while (cells.length <= c) cells.push('')
      cells.push(quoteCell(show(r, c)))
      shown++
    }
    if (cells.length === 1) continue
    const line = cells.join(' | ')
    lines.push(line)
    size += line.length
    if (shown >= MAX_READ_CELLS || size >= MAX_READ_CHARS) { truncated = r + 1 < rows; break }
  }
  if (truncated) lines.push(`(Truncated: only the first ${shown} filled cells are shown.)`)
  if (formulas.length) lines.push('', 'Formulas:', ...formulas.slice(0, 500))
  return lines.join('\n')
}

/** Rows of text → a new spreadsheet. The first row is usually the header. */
export function rowsToSheet(rows: string[][]): SpreadsheetBody {
  const cells: Record<string, string> = {}
  let cols = 0
  rows.slice(0, SHEET_MOST_ROWS).forEach((row, r) => {
    row.slice(0, SHEET_MOST_COLS).forEach((v, c) => {
      const s = String(v ?? '')
      if (s) cells[cellKey(r, c)] = s
      cols = Math.max(cols, c + 1)
    })
  })
  return {
    schema: 1,
    kind: 'spreadsheet',
    rows: Math.max(100, Math.min(SHEET_MOST_ROWS, rows.length + 20)),
    cols: Math.max(26, Math.min(SHEET_MOST_COLS, cols)),
    cells,
  }
}

export interface SheetEdit {
  set_cells?: { cell: string; value: string }[]
  clear?: string[]
  append_rows?: string[][]
}

export interface CellChange { cell: string; before: string; after: string }

/** Expands "B2" or "B2:D9" to cell keys. Null when it is not a valid reference. */
export function expandRange(ref: string): { row: number; col: number }[] | null {
  const [a, b] = ref.toUpperCase().split(':')
  const start = parseRef(a.trim())
  const end = b ? parseRef(b.trim()) : start
  if (!start || !end || (Math.abs(start.row - end.row) + 1) * (Math.abs(start.col - end.col) + 1) > MAX_RANGE) return null
  const out: { row: number; col: number }[] = []
  for (let r = Math.min(start.row, end.row); r <= Math.max(start.row, end.row); r++) {
    for (let c = Math.min(start.col, end.col); c <= Math.max(start.col, end.col); c++) out.push({ row: r, col: c })
  }
  return out
}

/**
 * Applies an edit to a copy of the sheet. Returns the new sheet and every cell
 * that actually changes, or an error message written for the model.
 */
export function applySheetEdit(body: SpreadsheetBody, edit: SheetEdit): { body: SpreadsheetBody; changes: CellChange[] } | { error: string } {
  const cells = { ...body.cells }
  let rows = body.rows
  let cols = body.cols
  const changes = new Map<string, CellChange>()
  const put = (row: number, col: number, value: string) => {
    if (row >= SHEET_MOST_ROWS || col >= SHEET_MOST_COLS) return false
    const key = cellKey(row, col)
    const before = changes.get(key)?.before ?? (cells[key] ?? '')
    if (value) cells[key] = value
    else delete cells[key]
    rows = Math.max(rows, row + 1)
    cols = Math.max(cols, col + 1)
    if (before !== value) changes.set(key, { cell: a1(row, col), before, after: value })
    else changes.delete(key)
    return true
  }

  for (const ref of edit.clear ?? []) {
    const range = expandRange(ref)
    if (!range) return { error: `"${ref}" is not a cell or a range like A1:C9 of at most ${MAX_RANGE} cells.` }
    for (const { row, col } of range) put(row, col, '')
  }
  for (const { cell, value } of edit.set_cells ?? []) {
    const ref = parseRef(cell.trim())
    if (!ref) return { error: `"${cell}" is not a cell reference like B2.` }
    if (!put(ref.row, ref.col, String(value ?? ''))) return { error: `${cell} is outside the largest sheet size (${SHEET_MOST_COLS} columns × ${SHEET_MOST_ROWS} rows).` }
  }
  if (edit.append_rows?.length) {
    let next = usedSize(cells).rows
    for (const row of edit.append_rows) {
      if (next >= SHEET_MOST_ROWS) return { error: `The sheet would exceed ${SHEET_MOST_ROWS} rows.` }
      row.slice(0, SHEET_MOST_COLS).forEach((v, c) => put(next, c, String(v ?? '')))
      next++
    }
  }
  return {
    body: { schema: 1, kind: 'spreadsheet', rows: Math.min(rows, SHEET_MOST_ROWS), cols: Math.min(cols, SHEET_MOST_COLS), cells },
    changes: [...changes.values()],
  }
}
