// workspace/formula.ts — the formulas of the Workspace's own spreadsheets.
//
// Arithmetic, parentheses, references (B7, $B$7), ranges (A1:B9) and the
// functions people reach for, with the meaning they have in every spreadsheet.
// It is a parser and never eval(): a formula can only give a number or an
// error. And a sheet may come from somebody else, so nothing in one can make
// the page hang: a long chain does not recurse, every result is kept, and there
// is an end to the work that one sheet may ask for.

export const SHEET_MOST_ROWS = 10_000
export const SHEET_MOST_COLS = 256

/** How many cells may be looked at before a sheet is given up: about a second. */
const MOST_WORK = 4_000_000

/** 0 → "A", 25 → "Z", 26 → "AA". */
export function columnName(col: number): string {
  let name = ''
  for (let i = col; i >= 0; i = Math.floor(i / 26) - 1) name = String.fromCharCode(65 + (i % 26)) + name
  return name
}

export const cellKey = (row: number, col: number): string => `${row},${col}`

export interface CellRef { row: number; col: number }

/** "B7" or "$B$7" → { row: 6, col: 1 }; null for what is not a cell of a sheet. */
export function parseRef(ref: string): CellRef | null {
  const m = /^\$?([A-Z]{1,3})\$?(\d{1,5})$/i.exec(ref)
  if (!m) return null
  let col = 0
  for (const letter of m[1].toUpperCase()) col = col * 26 + letter.charCodeAt(0) - 64
  const at = { row: Number(m[2]) - 1, col: col - 1 }
  return at.row >= 0 && at.row < SHEET_MOST_ROWS && at.col < SHEET_MOST_COLS ? at : null
}

/** How far a sheet is filled: the size of the rectangle that holds everything. */
export function usedSize(cells: Record<string, string>): { rows: number; cols: number } {
  let rows = 0
  let cols = 0
  for (const [key, value] of Object.entries(cells)) {
    if (!value) continue
    const comma = key.indexOf(',')
    rows = Math.max(rows, Number(key.slice(0, comma)) + 1)
    cols = Math.max(cols, Number(key.slice(comma + 1)) + 1)
  }
  return { rows, cols }
}

export type CellLookup = (row: number, col: number) => string | undefined

const CYCLE = '#CYCLE!'
const VALUE = '#VALUE!'
const NAME = '#NAME?'
const REF = '#REF!'
const DIVISION = '#DIV/0!'
const NUMBER = '#NUM!'
const LIMIT = '#LIMIT!'

export const isFormulaError = (shown: string): boolean => [CYCLE, VALUE, NAME, REF, DIVISION, NUMBER, LIMIT].includes(shown)

class FormulaError extends Error {}
const fail = (what: string): never => { throw new FormulaError(what) }

// ── Reading a formula ────────────────────────────────────────────────────────

type Token =
  | { t: 'number'; v: number }
  | { t: 'cells'; from: CellRef; to: CellRef; range: boolean }
  | { t: 'function'; v: string }
  | { t: 'sign'; v: string }

const CELL = '\\$?[A-Z]{1,3}\\$?\\d+'
const TOKEN = new RegExp(
  '\\s*(?:' + [
    '((?:\\d+\\.?\\d*|\\.\\d+)(?:E[-+]?\\d+)?)',
    `(${CELL})(?:\\s*:\\s*(${CELL}))?(?![A-Z0-9_.(])`,
    '([A-Z][A-Z0-9_.]*)\\s*(?=\\()',
    '([-+*/^%(),;])',
  ].join('|') + ')', 'y')

function tokensOf(formula: string): Token[] {
  const text = formula.trimEnd().toUpperCase()
  const out: Token[] = []
  let at = 0
  while (at < text.length) {
    TOKEN.lastIndex = at
    const m = TOKEN.exec(text)
    if (!m) return fail(VALUE)
    at = TOKEN.lastIndex
    const [, number, from, to, name, sign] = m
    if (number) out.push({ t: 'number', v: Number(number) })
    else if (from) out.push({ t: 'cells', from: parseRef(from) ?? fail(REF), to: parseRef(to ?? from) ?? fail(REF), range: !!to })
    else if (name) out.push({ t: 'function', v: name })
    else out.push({ t: 'sign', v: sign === ';' ? ',' : sign })
  }
  return out
}

function eachCell({ from, to }: { from: CellRef; to: CellRef }, visit: (row: number, col: number) => void) {
  const [top, bottom] = from.row < to.row ? [from.row, to.row] : [to.row, from.row]
  const [left, right] = from.col < to.col ? [from.col, to.col] : [to.col, from.col]
  for (let row = top; row <= bottom; row++) for (let col = left; col <= right; col++) visit(row, col)
}

// ── Working it out ───────────────────────────────────────────────────────────

const sum = (n: number[]) => n.reduce((a, b) => a + b, 0)

/** Over any number of cells. Cells that are empty or hold text do not count. */
const OVER: Record<string, (n: number[]) => number> = {
  SUM: sum,
  PRODUCT: (n) => (n.length ? n.reduce((a, b) => a * b, 1) : 0),
  AVERAGE: (n) => (n.length ? sum(n) / n.length : fail(DIVISION)),
  MIN: (n) => (n.length ? n.reduce((a, b) => Math.min(a, b)) : 0),
  MAX: (n) => (n.length ? n.reduce((a, b) => Math.max(a, b)) : 0),
  COUNT: (n) => n.length,
}
OVER.AVG = OVER.AVERAGE

const rounded = (value: number, digits = 0): number => {
  const by = 10 ** Math.trunc(digits)
  // Halves go away from zero; the hair makes 1.005 the half that it means.
  return Math.sign(value) * Math.round(Math.abs(value) * by * (1 + Number.EPSILON)) / by
}

/** Of so many numbers: the least, the most. */
const OF: Record<string, [least: number, most: number, (...n: number[]) => number]> = {
  ROUND: [1, 2, rounded],
  ABS: [1, 1, Math.abs],
  SQRT: [1, 1, Math.sqrt],
  POWER: [2, 2, (a, b) => a ** b],
  MOD: [2, 2, (a, b) => (b === 0 ? fail(DIVISION) : a - b * Math.floor(a / b))],
  INT: [1, 1, Math.floor],
}

/** What stands in a cell: a number, some other text, or nothing. */
type Value = number | string | null

function workOut(tokens: Token[], value: (row: number, col: number) => Value): number {
  let at = 0
  const is = (...signs: string[]) => {
    const next = tokens[at]
    return next?.t === 'sign' && signs.includes(next.v)
  }
  const take = (sign: string) => { if (!is(sign)) fail(VALUE); at++ }
  const sign = () => (tokens[at++] as { v: string }).v

  const added = (): number => {
    let v = multiplied()
    while (is('+', '-')) v = sign() === '+' ? v + multiplied() : v - multiplied()
    return v
  }
  const multiplied = (): number => {
    let v = raised()
    while (is('*', '/')) {
      if (sign() === '*') { v *= raised(); continue }
      const by = raised()
      v = by === 0 ? fail(DIVISION) : v / by
    }
    return v
  }
  // As in every spreadsheet: -2^2 is 4, and 2^3^2 is 64.
  const raised = (): number => {
    let v = signed()
    while (is('^')) { at++; v **= signed() }
    return v
  }
  const signed = (): number => (is('-', '+') ? (sign() === '-' ? -signed() : signed()) : percent())
  const percent = (): number => {
    let v = single()
    while (is('%')) { at++; v /= 100 }
    return v
  }
  const single = (): number => {
    const next = tokens[at++]
    if (!next) return fail(VALUE)
    if (next.t === 'number') return next.v
    if (next.t === 'cells') {
      const v = next.range ? fail(VALUE) : value(next.from.row, next.from.col)
      return typeof v === 'string' ? fail(VALUE) : v ?? 0
    }
    if (next.t === 'function') return called(next.v)
    if (next.v !== '(') return fail(VALUE)
    const v = added()
    take(')')
    return v
  }
  const called = (name: string): number => {
    const over = Object.hasOwn(OVER, name) ? OVER[name] : null
    const of = Object.hasOwn(OF, name) ? OF[name] : null
    if (!over && !of) fail(NAME)
    const args: number[] = []
    const argument = () => {
      const next = tokens[at]
      const after = tokens[at + 1]
      if (!over || next?.t !== 'cells' || after?.t !== 'sign' || (after.v !== ',' && after.v !== ')')) {
        args.push(added())
        return
      }
      at++
      eachCell(next, (row, col) => {
        const v = value(row, col)
        if (typeof v === 'number') args.push(v)
      })
    }
    take('(')
    if (!is(')')) {
      argument()
      while (is(',')) { at++; argument() }
    }
    take(')')
    if (over) return over(args)
    const [least, most, result] = of!
    return args.length < least || args.length > most ? fail(VALUE) : result(...args)
  }

  const v = added()
  if (at !== tokens.length) fail(VALUE)
  return Number.isFinite(v) ? v : fail(NUMBER)
}

/** Whether this app can work a formula out at all, whatever the cells hold. */
export function canCalculate(formula: string): boolean {
  try {
    workOut(tokensOf(formula), () => null)
    return true
  } catch (err) {
    return err instanceof FormulaError && [DIVISION, NUMBER].includes(err.message)
  }
}

const isFormula = (raw: string) => raw.length > 1 && raw.startsWith('=')
/** With zeros in front it is an article or a phone number: text, as in Office. */
const IS_NUMBER = /^\s*[-+]?(?!0\d)(\d+\.?\d*|\.\d+)(e[-+]?\d+)?\s*$/i

/**
 * What the cells of a sheet show: formulas as their result (or as an error, so
 * that one bad cell never takes the grid down), everything else as it is. Text
 * that only looks like a formula is kept with a ' in front, which is not shown.
 *
 * Results are kept, so make a new one whenever the sheet has changed.
 */
export function calculator(get: CellLookup): (row: number, col: number) => string {
  const done = new Map<string, number | FormulaError>()
  const open = new Map<string, Token[]>()
  let work = 0
  const look = (row: number, col: number): string | undefined => (++work > MOST_WORK ? fail(LIMIT) : get(row, col))

  const value = (row: number, col: number): Value => {
    const raw = look(row, col)
    if (!raw) return null
    if (isFormula(raw)) {
      const known = done.get(cellKey(row, col))
      if (typeof known === 'number') return known
      throw known ?? new FormulaError(CYCLE)
    }
    return IS_NUMBER.test(raw) ? Number(raw) : raw.trim() || null
  }

  /** Works a formula out, and before it whatever it needs. It keeps its own
   *  list: a running total is a chain as long as the sheet. */
  const settle = (start: CellRef) => {
    const todo = [start]
    while (todo.length) {
      const at = todo[todo.length - 1]
      const key = cellKey(at.row, at.col)
      const waiting = todo.length
      if (!done.has(key)) {
        try {
          let tokens = open.get(key)
          if (!tokens) {
            tokens = tokensOf((get(at.row, at.col) ?? '').slice(1))
            open.set(key, tokens)
            for (const token of tokens) {
              if (token.t !== 'cells') continue
              eachCell(token, (row, col) => {
                const raw = look(row, col)
                if (!raw || !isFormula(raw)) return
                const needed = cellKey(row, col)
                if (done.has(needed)) return
                // It is being worked out right now, and needs this one itself.
                if (open.has(needed)) fail(CYCLE)
                todo.push({ row, col })
              })
            }
            if (todo.length > waiting) continue
          }
          done.set(key, workOut(tokens, value))
        } catch (err) {
          done.set(key, err instanceof FormulaError ? err : new FormulaError(VALUE))
          todo.length = waiting
        }
      }
      todo.pop()
    }
  }

  return (row, col) => {
    const raw = get(row, col) ?? ''
    if (raw.startsWith("'=")) return raw.slice(1)
    if (!isFormula(raw)) return raw
    settle({ row, col })
    const result = done.get(cellKey(row, col))
    // 15 digits, as elsewhere: 0.1 + 0.2 is 0.3.
    return typeof result === 'number' ? String(Number(result.toPrecision(15))) : result?.message ?? VALUE
  }
}
