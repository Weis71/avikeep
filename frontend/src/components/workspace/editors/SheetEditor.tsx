import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import type { ClipboardEvent, KeyboardEvent } from 'react'
import { cn } from '../../ui'
import { useLanguage } from '../../../context/LanguageContext'
import type { SpreadsheetBody } from '../../../utils/workspace/localProvider'
import { SHEET_MOST_COLS, SHEET_MOST_ROWS, calculator, cellKey, columnName, isFormulaError, usedSize } from '../../../utils/workspace/formula'
import { parseCsv } from '../../../utils/workspace/officeImport'

/**
 * A spreadsheet. A cell shows its result, and what was typed while it is being
 * edited, as people know it from every other one.
 *
 * A sheet may have thousands of rows, so only the cells one can see are on the
 * page, with a few around them.
 */

const ROW = 33
const COL = 120
const SIDE = 52
/** Rows and columns that are ready beyond what one sees. */
const AROUND = 4
/** What is typed counts after this long, also before one leaves the cell. */
const PAUSE = 800

interface Cell { row: number; col: number }
interface Part { top: number; bottom: number; left: number; right: number }

export default function SheetEditor({ body, readOnly, onChange }: {
  body: SpreadsheetBody
  readOnly: boolean
  onChange: (next: SpreadsheetBody) => void
}) {
  const { t } = useLanguage()
  const [active, setActive] = useState<Cell | null>(null)
  const [draft, setDraft] = useState('')
  /** What the cell held before it was edited, for Escape. */
  const before = useRef('')
  /** What it holds now, as far as this editor knows. */
  const known = useRef('')
  const box = useRef<HTMLDivElement>(null)
  const [part, setPart] = useState<Part>({ top: 0, bottom: 0, left: 0, right: 0 })

  // There is always some empty room below and to the right.
  const used = useMemo(() => usedSize(body.cells), [body.cells])
  const rows = Math.min(SHEET_MOST_ROWS, Math.max(body.rows, used.rows + 20))
  const cols = Math.min(SHEET_MOST_COLS, Math.max(body.cols, used.cols + 4))

  const show = useMemo(() => calculator((r, c) => body.cells[cellKey(r, c)]), [body.cells])

  // ── What is on the page ──

  const look = useCallback(() => {
    const el = box.current
    if (!el) return
    const next: Part = {
      top: Math.max(0, Math.floor(el.scrollTop / ROW) - AROUND),
      bottom: Math.min(rows, Math.ceil((el.scrollTop + el.clientHeight) / ROW) + AROUND),
      left: Math.max(0, Math.floor(el.scrollLeft / COL) - AROUND),
      right: Math.min(cols, Math.ceil((el.scrollLeft + el.clientWidth) / COL) + AROUND),
    }
    setPart((p) => (p.top === next.top && p.bottom === next.bottom && p.left === next.left && p.right === next.right ? p : next))
  }, [rows, cols])

  useLayoutEffect(() => {
    look()
    const size = new ResizeObserver(look)
    if (box.current) size.observe(box.current)
    return () => size.disconnect()
  }, [look])

  // ── Editing ──

  const fill = useCallback((from: Cell, values: string[][]) => {
    const cells = { ...body.cells }
    let changed = false
    let bottom = body.rows
    let right = body.cols
    values.forEach((line, r) => line.forEach((value, c) => {
      const [row, col] = [from.row + r, from.col + c]
      const key = cellKey(row, col)
      if (row >= SHEET_MOST_ROWS || col >= SHEET_MOST_COLS || (cells[key] ?? '') === value) return
      if (value) cells[key] = value
      else delete cells[key]
      changed = true
      bottom = Math.max(bottom, row + 1)
      right = Math.max(right, col + 1)
    }))
    if (!changed) return
    if (active) known.current = cells[cellKey(active.row, active.col)] ?? ''
    onChange({ ...body, rows: bottom, cols: right, cells })
  }, [active, body, onChange])

  const put = useCallback((cell: Cell, value: string) => { if (!readOnly) fill(cell, [[value]]) }, [fill, readOnly])

  // Somebody else changed the cell one is in. It shows that, or the old text
  // would go back over theirs after a moment.
  const there = active ? body.cells[cellKey(active.row, active.col)] ?? '' : ''
  useLayoutEffect(() => {
    if (!active || there === known.current) return
    if (draft === known.current) setDraft(there)
    known.current = before.current = there
  }, [active, there, draft])

  useEffect(() => {
    if (!active || readOnly) return
    const later = setTimeout(() => put(active, draft), PAUSE)
    return () => clearTimeout(later)
  }, [active, draft, put, readOnly])

  // A cell that scrolls away takes nothing with it.
  useEffect(() => {
    if (!active) return
    if (active.row >= part.top && active.row < part.bottom && active.col >= part.left && active.col < part.right) return
    put(active, draft)
    setActive(null)
  }, [active, draft, part, put])

  const goTo = (row: number, col: number) => {
    const el = box.current?.querySelector<HTMLInputElement>(`[data-cell="${row},${col}"]`)
    el?.focus()
    el?.select()
  }

  const onKeyDown = (e: KeyboardEvent<HTMLInputElement>, row: number, col: number) => {
    if (e.nativeEvent.isComposing) return
    let next: Cell
    switch (e.key) {
      // Left and right stay with the text one is in.
      case 'Enter': next = { row: row + (e.shiftKey ? -1 : 1), col }; break
      case 'Tab': next = { row, col: col + (e.shiftKey ? -1 : 1) }; break
      case 'ArrowUp': next = { row: row - 1, col }; break
      case 'ArrowDown': next = { row: row + 1, col }; break
      case 'Escape':
        if (draft === before.current) return
        e.stopPropagation()
        put({ row, col }, before.current)
        setDraft(before.current)
        return
      case 's':
        if (e.ctrlKey || e.metaKey) put({ row, col }, draft)
        return
      default: return
    }
    // Out of the sheet, Tab leaves it as it leaves any other field.
    if (e.key === 'Tab' && (next.col < 0 || next.col >= cols)) return
    e.preventDefault()
    goTo(Math.max(0, Math.min(rows - 1, next.row)), next.col)
  }

  /** Cells copied from another spreadsheet arrive as lines with tabs. */
  const onPaste = (e: ClipboardEvent<HTMLInputElement>, cell: Cell) => {
    const text = e.clipboardData.getData('text/plain').replace(/\r?\n$/, '')
    if (readOnly || !/[\t\n]/.test(text)) return
    e.preventDefault()
    const values = parseCsv(text, '\t')
    fill(cell, values)
    before.current = values[0]?.[0] ?? ''
    setDraft(before.current)
  }

  const visible = (from: number, to: number) => Array.from({ length: Math.max(0, to - from) }, (_, i) => from + i)
  const shownCols = visible(part.left, part.right)
  const head = 'flex shrink-0 items-center justify-center border-b border-r border-line bg-surface-elevated text-2xs font-semibold tabular-nums'

  return (
    <div className="flex h-full min-h-0 min-w-0 flex-1 flex-col bg-surface-base">
      <div className="flex shrink-0 items-center gap-3 border-b border-line bg-surface px-4 py-2">
        <span className="min-w-[56px] rounded-md border border-line bg-surface-elevated px-2 py-1 text-center text-xs font-semibold tabular-nums text-content">
          {active ? `${columnName(active.col)}${active.row + 1}` : '—'}
        </span>
        <span className="select-none font-mono text-sm text-content-tertiary" aria-hidden="true">fx</span>
        <span className="min-w-0 flex-1 truncate font-mono text-sm text-content-secondary">
          {active ? (draft || t('workspace.sheet.emptyCell')) : t('workspace.sheet.selectCell')}
        </span>
      </div>

      <div ref={box} onScroll={look} className="min-h-0 flex-1 overflow-auto">
        <div
          role="grid"
          aria-label={t('workspace.kind.spreadsheet')}
          aria-rowcount={rows + 1}
          aria-colcount={cols + 1}
          aria-readonly={readOnly}
          className="relative"
          style={{ width: SIDE + cols * COL, height: (rows + 1) * ROW }}
        >
          <div role="row" aria-rowindex={1} className="sticky top-0 z-20 flex" style={{ height: ROW }}>
            <span aria-hidden="true" className={cn(head, 'sticky left-0 z-10')} style={{ width: SIDE }} />
            <span aria-hidden="true" className="shrink-0" style={{ width: part.left * COL }} />
            {shownCols.map((c) => (
              <span key={c} role="columnheader" aria-colindex={c + 2} className={cn(head, active?.col === c ? 'text-content' : 'text-content-tertiary')} style={{ width: COL }}>
                {columnName(c)}
              </span>
            ))}
          </div>
          {visible(part.top, part.bottom).map((r) => (
            <div key={r} role="row" aria-rowindex={r + 2} className="absolute inset-x-0 flex" style={{ top: (r + 1) * ROW, height: ROW }}>
              <span role="rowheader" aria-colindex={1} className={cn(head, 'sticky left-0 z-10', active?.row === r ? 'text-content' : 'text-content-tertiary')} style={{ width: SIDE }}>
                {r + 1}
              </span>
              <span aria-hidden="true" className="shrink-0" style={{ width: part.left * COL }} />
              {shownCols.map((c) => {
                const editing = active?.row === r && active.col === c
                const shown = show(r, c)
                return (
                  <div key={c} role="gridcell" aria-colindex={c + 2} className="shrink-0 border-b border-r border-line" style={{ width: COL }}>
                    <input
                      data-cell={`${r},${c}`}
                      aria-label={`${columnName(c)}${r + 1}`}
                      readOnly={readOnly}
                      value={editing ? draft : shown}
                      onFocus={() => {
                        known.current = before.current = body.cells[cellKey(r, c)] ?? ''
                        setActive({ row: r, col: c })
                        setDraft(before.current)
                      }}
                      onChange={(e) => setDraft(e.target.value)}
                      onBlur={() => {
                        if (!editing) return
                        put({ row: r, col: c }, draft)
                        setActive(null)
                      }}
                      onKeyDown={(e) => onKeyDown(e, r, c)}
                      onPaste={(e) => onPaste(e, { row: r, col: c })}
                      style={{ scrollMarginTop: ROW, scrollMarginLeft: SIDE }}
                      className={cn(
                        'h-full w-full bg-transparent px-2 text-sm text-content outline-none transition-colors duration-fast ease-out focus-visible:shadow-none',
                        // Numbers right, text left: a column of figures can be read.
                        !editing && /^-?[\d.,]+$/.test(shown) ? 'text-right tabular-nums' : 'text-left',
                        !editing && isFormulaError(shown) && 'font-medium !text-danger',
                        editing ? 'bg-surface ring-2 ring-inset ring-[var(--color-accent)]' : 'hover:bg-surface-elevated',
                      )}
                    />
                  </div>
                )
              })}
            </div>
          ))}
        </div>
      </div>

      <p className="shrink-0 border-t border-line bg-surface px-4 py-1.5 text-2xs text-content-tertiary">{t('workspace.sheet.hint')}</p>
    </div>
  )
}
