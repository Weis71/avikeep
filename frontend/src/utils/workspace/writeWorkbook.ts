// workspace/writeWorkbook.ts — rows to a real Excel workbook, and rows to CSV.
//
// Several named sheets, if wanted with a bold header row that stays visible
// while scrolling, column widths that fit the content, numbers as numbers, ISO
// dates as real dates, and formulas that Excel calculates on opening. The one
// writer for a Workspace sheet that goes to the Office editor or to a file, and
// for the workbooks the assistant makes.
// Pure string building: it runs (and is tested) in Node.

import { writeZip, xmlEscape } from './docx'
import { SHEET_MOST_COLS, calculator, columnName } from './formula'

const MIME = 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'
export const MAX_ROWS = 20_000
export const MAX_COLS = SHEET_MOST_COLS

export interface SheetInput {
  name?: string
  rows: string[][]
  /** The first row is a header (bold, frozen). Default true. */
  header?: boolean
}

const NUMBER = /^-?(\d+\.?\d*|\.\d+)([eE][-+]?\d+)?$/
const ISO_DATE = /^(\d{4})-(\d{2})-(\d{2})$/

/** Days since 1899-12-30, Excel's date serial, for a valid ISO date. */
function dateSerial(v: string): number | null {
  const m = ISO_DATE.exec(v)
  if (!m) return null
  const t = Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3]))
  const d = new Date(t)
  if (d.getUTCFullYear() !== Number(m[1]) || d.getUTCMonth() !== Number(m[2]) - 1 || d.getUTCDate() !== Number(m[3])) return null
  return Math.round((t - Date.UTC(1899, 11, 30)) / 86_400_000)
}

/** Excel's rules for a sheet name: 1-31 characters, none of []:*?/\, unique regardless of case. */
export function sheetNames(wanted: (string | undefined)[]): string[] {
  const used = new Set<string>()
  return wanted.map((w, i) => {
    let base = String(w ?? '').replace(/[[\]:*?/\\]/g, ' ').replace(/^'+|'+$/g, '').replace(/\s+/g, ' ').trim().slice(0, 31) || `Sheet${i + 1}`
    if (base.toLowerCase() === 'history') base = 'History 1'
    let name = base
    for (let n = 2; used.has(name.toLowerCase()); n += 1) {
      const suffix = ` (${n})`
      name = `${base.slice(0, 31 - suffix.length)}${suffix}`
    }
    used.add(name.toLowerCase())
    return name
  })
}

// Formulas are written as formulas only when every function in them is a
// calculation. What a document says can reach the model, so a formula that
// could call out (WEBSERVICE, HYPERLINK, IMPORTDATA…), reach another workbook
// ("[book.xlsx]") or start a DDE link ("|") is written as plain text instead.
const SAFE_FUNCTIONS = new Set([
  'SUM', 'SUMIF', 'SUMIFS', 'SUMPRODUCT', 'AVERAGE', 'AVERAGEIF', 'AVERAGEIFS', 'MIN', 'MAX', 'MINIFS', 'MAXIFS', 'COUNT',
  'COUNTA', 'COUNTBLANK', 'COUNTIF', 'COUNTIFS', 'MEDIAN', 'MODE', 'STDEV', 'STDEV.S', 'STDEV.P', 'VAR', 'VAR.S', 'VAR.P',
  'ROUND', 'ROUNDUP', 'ROUNDDOWN', 'INT', 'TRUNC', 'MOD', 'ABS', 'SQRT', 'POWER', 'PRODUCT', 'EXP', 'LN', 'LOG', 'LOG10',
  'CEILING', 'FLOOR', 'SIGN', 'PI', 'IF', 'IFS', 'IFERROR', 'IFNA', 'AND', 'OR', 'NOT', 'XOR', 'TRUE', 'FALSE', 'SWITCH',
  'CONCAT', 'CONCATENATE', 'TEXTJOIN', 'TEXT', 'VALUE', 'LEFT', 'RIGHT', 'MID', 'LEN', 'UPPER', 'LOWER', 'PROPER', 'TRIM',
  'SUBSTITUTE', 'REPLACE', 'FIND', 'SEARCH', 'REPT', 'EXACT', 'DATE', 'DATEVALUE', 'YEAR', 'MONTH', 'DAY', 'WEEKDAY',
  'WEEKNUM', 'EDATE', 'EOMONTH', 'DATEDIF', 'DAYS', 'NETWORKDAYS', 'WORKDAY', 'TODAY', 'NOW', 'HOUR', 'MINUTE', 'SECOND',
  'TIME', 'VLOOKUP', 'HLOOKUP', 'XLOOKUP', 'LOOKUP', 'INDEX', 'MATCH', 'XMATCH', 'CHOOSE', 'ROW', 'ROWS', 'COLUMN', 'COLUMNS',
  'ISBLANK', 'ISNUMBER', 'ISTEXT', 'ISERROR', 'ISNA', 'N', 'RANK', 'RANK.EQ', 'LARGE', 'SMALL', 'PERCENTILE', 'QUARTILE',
  'UNIQUE', 'SORT', 'FILTER', 'SEQUENCE', 'PMT', 'FV', 'PV', 'NPV', 'IRR', 'RATE', 'NPER',
])

export function isSafeFormula(formula: string): boolean {
  if (/[[\]|]/.test(formula)) return false
  const names = formula.replace(/"[^"]*"/g, '""').match(/[A-Za-z_][A-Za-z0-9_.]*(?=\s*\()/g) ?? []
  return names.every((n) => SAFE_FUNCTIONS.has(n.toUpperCase()))
}

/**
 * Text goes in one shared-strings table, as Excel itself writes it. Inline
 * strings are valid OOXML too, but not every reader handles them: ONLYOFFICE's
 * converter, for one, drops them when it exports a sheet to CSV.
 */
class SharedStrings {
  private readonly ids = new Map<string, number>()
  readonly list: string[] = []
  uses = 0

  id(s: string): number {
    this.uses += 1
    let i = this.ids.get(s)
    if (i === undefined) {
      i = this.list.length
      this.list.push(s)
      this.ids.set(s, i)
    }
    return i
  }

  xml(): string {
    return '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n'
      + `<sst xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" count="${this.uses}" uniqueCount="${this.list.length}">`
      + this.list.map((s) => `<si><t xml:space="preserve">${xmlEscape(s)}</t></si>`).join('')
      + '</sst>'
  }
}

/**
 * The values of the formulas in these rows, as far as the Workspace's own
 * calculator can work them out. Null otherwise: then nothing is guessed, and
 * Excel or the Office editor calculates it when the file is opened (the
 * workbook asks for a full calculation on load).
 */
function valuesOf(rows: string[][]): (row: number, col: number) => string | null {
  const show = calculator((r, c) => rows[r]?.[c])
  return (row, col) => {
    const value = rows[row][col].startsWith('=') ? show(row, col) : ''
    return NUMBER.test(value) ? value : null
  }
}

const asText = (rows: string[][]): string[][] => rows.map((r) => r.map((v) => String(v ?? '')))

/** For CSV: formulas replaced by their values where they can be computed (the rest stays as text, neutralised). */
export function resolveFormulas(rows: string[][]): string[][] {
  const texts = asText(rows)
  const value = valuesOf(texts)
  return texts.map((r, ri) => r.map((v, ci) => value(ri, ci) ?? v))
}

function cellXml(ref: string, raw: string, header: boolean, strings: SharedStrings, cached: string | null): string {
  // A formula that is only to be read has a ' in front of it.
  const v = raw.replace(/\r\n?/g, '\n').replace(/^'=/, '=')
  if (header || raw.startsWith("'=")) return `<c r="${ref}"${header ? ' s="1"' : ''} t="s"><v>${strings.id(v)}</v></c>`
  if (v.startsWith('=') && v.length > 1 && isSafeFormula(v.slice(1))) {
    return `<c r="${ref}"><f>${xmlEscape(v.slice(1))}</f>${cached !== null ? `<v>${cached}</v>` : ''}</c>`
  }
  if (NUMBER.test(v) && !/^-?0\d/.test(v)) return `<c r="${ref}"><v>${v}</v></c>`
  const serial = dateSerial(v)
  if (serial !== null) return `<c r="${ref}" s="2"><v>${serial}</v></c>`
  return `<c r="${ref}" t="s"><v>${strings.id(v)}</v></c>`
}

function sheetXml(sheet: SheetInput, strings: SharedStrings): string {
  const rows = asText(sheet.rows.slice(0, MAX_ROWS).map((r) => r.slice(0, MAX_COLS)))
  const value = valuesOf(rows)
  const header = sheet.header !== false && rows.length > 1
  const cols = Math.max(1, ...rows.map((r) => r.length))
  const widths = Array.from({ length: cols }, (_, c) => {
    const longest = Math.max(0, ...rows.slice(0, 500).map((r) => Math.max(0, ...(r[c] ?? '').split('\n').map((l) => l.length))))
    return Math.min(60, Math.max(8, longest + 2))
  })
  const data = rows.map((r, ri) => {
    const cells = r.map((v, ci) => (v === '' ? '' : cellXml(
      `${columnName(ci)}${ri + 1}`, v, header && ri === 0, strings, value(ri, ci),
    ))).join('')
    return `<row r="${ri + 1}">${cells}</row>`
  }).join('')
  const view = header
    ? '<sheetViews><sheetView workbookViewId="0"><pane ySplit="1" topLeftCell="A2" activePane="bottomLeft" state="frozen"/></sheetView></sheetViews>'
    : '<sheetViews><sheetView workbookViewId="0"/></sheetViews>'
  const last = rows.length ? `${columnName(cols - 1)}${rows.length}` : 'A1'
  return '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n'
    + '<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships">'
    + `<dimension ref="A1:${last}"/>${view}<sheetFormatPr defaultRowHeight="15"/>`
    + `<cols>${widths.map((w, i) => `<col min="${i + 1}" max="${i + 1}" width="${w}" customWidth="1"/>`).join('')}</cols>`
    + `<sheetData>${data}</sheetData></worksheet>`
}

const STYLES = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n'
  + '<styleSheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">'
  + '<fonts count="2"><font><sz val="11"/><name val="Calibri"/><family val="2"/></font><font><b/><sz val="11"/><name val="Calibri"/><family val="2"/></font></fonts>'
  + '<fills count="3"><fill><patternFill patternType="none"/></fill><fill><patternFill patternType="gray125"/></fill>'
  + '<fill><patternFill patternType="solid"><fgColor rgb="FFEEF0F3"/><bgColor indexed="64"/></patternFill></fill></fills>'
  + '<borders count="1"><border><left/><right/><top/><bottom/><diagonal/></border></borders>'
  + '<cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs>'
  + '<cellXfs count="3"><xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0"/>'
  + '<xf numFmtId="0" fontId="1" fillId="2" borderId="0" xfId="0" applyFont="1" applyFill="1"/>'
  + '<xf numFmtId="14" fontId="0" fillId="0" borderId="0" xfId="0" applyNumberFormat="1"/></cellXfs>'
  + '<cellStyles count="1"><cellStyle name="Normal" xfId="0" builtinId="0"/></cellStyles>'
  + '</styleSheet>'

/** Builds an .xlsx with one sheet per entry. */
export function buildWorkbook(sheets: SheetInput[]): Blob {
  const list = sheets.length ? sheets : [{ rows: [] }]
  const names = sheetNames(list.map((s) => s.name))
  const strings = new SharedStrings()
  const sheetParts = list.map((s, i) => ({ name: `xl/worksheets/sheet${i + 1}.xml`, text: sheetXml(s, strings) }))
  const workbook = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n'
    + '<workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships">'
    + `<sheets>${names.map((n, i) => `<sheet name="${xmlEscape(n)}" sheetId="${i + 1}" r:id="rId${i + 1}"/>`).join('')}</sheets>`
    + '<calcPr calcId="191029" fullCalcOnLoad="1"/></workbook>'
  const rels = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n'
    + '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">'
    + names.map((_, i) => `<Relationship Id="rId${i + 1}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet${i + 1}.xml"/>`).join('')
    + `<Relationship Id="rId${names.length + 1}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/>`
    + `<Relationship Id="rId${names.length + 2}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/sharedStrings" Target="sharedStrings.xml"/>`
    + '</Relationships>'
  const types = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n'
    + '<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">'
    + '<Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/>'
    + '<Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/>'
    + '<Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/>'
    + '<Override PartName="/xl/sharedStrings.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sharedStrings+xml"/>'
    + names.map((_, i) => `<Override PartName="/xl/worksheets/sheet${i + 1}.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>`).join('')
    + '</Types>'
  return writeZip([
    { name: '[Content_Types].xml', text: types },
    { name: '_rels/.rels', text: '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/></Relationships>' },
    { name: 'xl/workbook.xml', text: workbook },
    { name: 'xl/_rels/workbook.xml.rels', text: rels },
    { name: 'xl/styles.xml', text: STYLES },
    { name: 'xl/sharedStrings.xml', text: strings.xml() },
    ...sheetParts,
  ], MIME)
}

/** Rows as CSV (RFC 4180 quoting, CRLF), with a BOM so Excel reads it as UTF-8. */
export function rowsToCsv(rows: string[][]): string {
  const cell = (v: string) => {
    const s = String(v ?? '').replace(/^'=/, '=')
    // A leading =, +, - or @ would be run as a formula by spreadsheet apps.
    const safe = /^[=+\-@\t\r]/.test(s) && !NUMBER.test(s) ? `'${s}` : s
    return /[",\r\n]/.test(safe) ? `"${safe.replace(/"/g, '""')}"` : safe
  }
  return `﻿${rows.map((r) => r.map(cell).join(',')).join('\r\n')}\r\n`
}
