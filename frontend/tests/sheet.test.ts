import assert from 'node:assert/strict'
import { test } from 'node:test'
import { applySheetEdit, sheetToText } from '../src/services/ai/sheet'
import { SHEET_MOST_COLS, SHEET_MOST_ROWS, calculator, canCalculate, cellKey, columnName, isFormulaError, parseRef } from '../src/utils/workspace/formula'
import type { SpreadsheetBody } from '../src/utils/workspace/localProvider'
import { delimiterOf, importOfficeFile, sheetOfText } from '../src/utils/workspace/officeImport'
import { buildCsv, buildOfficeFile } from '../src/utils/workspace/office'
import { writeZip } from '../src/utils/workspace/docx'

/** A sheet from rows of text, and what its cells show by their names. */
function sheet(rows: string[][]) {
  const cells: Record<string, string> = {}
  rows.forEach((row, r) => row.forEach((v, c) => { if (v) cells[cellKey(r, c)] = v }))
  const show = calculator((r, c) => cells[cellKey(r, c)])
  return (name: string) => { const at = parseRef(name)!; return show(at.row, at.col) }
}
const result = (formula: string, ...rows: string[][]) => sheet([[`=${formula}`], ...rows])('A1')

test('columns have the names every spreadsheet gives them', () => {
  assert.deepEqual([0, 25, 26, 51, 52, 255].map(columnName), ['A', 'Z', 'AA', 'AZ', 'BA', 'IV'])
  for (let col = 0; col < SHEET_MOST_COLS; col++) assert.deepEqual(parseRef(`$${columnName(col)}$7`), { row: 6, col })
  assert.deepEqual(parseRef(`A${SHEET_MOST_ROWS}`), { row: SHEET_MOST_ROWS - 1, col: 0 })
  for (const none of ['A0', `A${SHEET_MOST_ROWS + 1}`, 'IW1', 'A', '7', 'A1B', '']) assert.equal(parseRef(none), null, none)
})

test('arithmetic follows the order that every spreadsheet follows', () => {
  for (const [formula, wanted] of Object.entries({
    '1+2*3': '7', '(1+2)*3': '9', '10-4-3': '3', '2^3^2': '64', '-2^2': '4', '8/4/2': '1',
    '10%': '0.1', '200*10%': '20', '10%-5': '-4.9', '-50%': '-0.5', '0.1+0.2': '0.3', '1.5e3+1': '1501', '+4--3': '7',
  })) assert.equal(result(formula), wanted, formula)
})

test('empty cells and text do not count in sums, averages and the like', () => {
  const cells = [['4', 'text', '', '-2']]
  for (const [formula, wanted] of Object.entries({
    'SUM(A2:D2)': '2', 'AVERAGE(A2:D2)': '1', 'MIN(A2:D2)': '-2', 'MAX(A2:D2)': '4', 'COUNT(A2:D2)': '2', 'PRODUCT(A2:D2)': '-8',
    'AVERAGE(A2,C2)': '4', 'SUM(A2;10;D2:D2)': '12', 'MIN(B2:C2)': '0', 'SUM(B2:C2)': '0', 'AVERAGE(B2:C2)': '#DIV/0!',
    'MAX(A2:A2)+1': '5', 'SUM(A2:A2*2)': '#VALUE!',
  })) assert.equal(result(formula, ...cells), wanted, formula)
  assert.equal(result('A2+C2', ...cells), '4', 'an empty cell is 0 in arithmetic')
  assert.equal(result('A2+B2', ...cells), '#VALUE!', 'text is not')
})

test('functions of single numbers', () => {
  for (const [formula, wanted] of Object.entries({
    'ROUND(2.5)': '3', 'ROUND(-2.5)': '-3', 'ROUND(1.005,2)': '1.01', 'ROUND(1234,-2)': '1200', 'ABS(-3)': '3', 'SQRT(16)': '4',
    'POWER(2,10)': '1024', 'MOD(-1,3)': '2', 'MOD(5,0)': '#DIV/0!', 'INT(-1.5)': '-2', 'SQRT(-1)': '#NUM!', 'ROUND()': '#VALUE!', 'ABS(1,2)': '#VALUE!',
  })) assert.equal(result(formula), wanted, formula)
})

test('errors say what is wrong, and spread to what builds on them', () => {
  assert.equal(result('1/0'), '#DIV/0!')
  assert.equal(result('NOPE(1)'), '#NAME?')
  assert.equal(result('constructor(1)'), '#NAME?')
  assert.equal(result('A20000'), '#REF!')
  for (const broken of ['1+', '(1', '1)', 'A1:A3', '"a"', 'SUM(1', 'SUM 1', '1 2', '', ',', 'SUM(,)']) assert.equal(result(`${broken} `).startsWith('#'), true, broken)
  assert.equal(result('A2+1', ['=1/0']), '#DIV/0!')
  assert.equal(result('SUM(A2:A3)', ['=1/0'], ['3']), '#DIV/0!')
  for (const e of ['#DIV/0!', '#NAME?', '#CYCLE!']) assert.ok(isFormulaError(e))
  assert.ok(!isFormulaError('#1'))
})

test('cells that need each other are an error, and only they and what builds on them', () => {
  const s = sheet([['=B1', '=C1', '=A1', '=A1+1', '5', '=E1*2'], ['=A2'], ['=SUM(A3:B3)', '1']])
  for (const name of ['A1', 'B1', 'C1', 'D1', 'A2', 'A3']) assert.equal(s(name), '#CYCLE!', name)
  assert.equal(s('F1'), '10')
  // Whichever is asked for first.
  assert.equal(sheet([['=B1', '=C1', '=A1']])('C1'), '#CYCLE!')
  // The same cell needed twice is no circle.
  assert.equal(sheet([['=B1+C1', '=C1', '=D1', '2']])('A1'), '4')
})

test('a running total over the whole sheet, asked for from its end', () => {
  const rows = Array.from({ length: SHEET_MOST_ROWS }, (_, r) => ['1', r ? `=B${r}+A${r + 1}` : '=A1'])
  assert.equal(sheet(rows)(`B${SHEET_MOST_ROWS}`), String(SHEET_MOST_ROWS))
})

test('a sheet cannot keep the page busy for ever', () => {
  // Every cell uses the one above twice: without keeping results, 2^200 steps.
  const doubling = Array.from({ length: 200 }, (_, r) => [r ? `=A${r}+A${r}` : '=1'])
  assert.equal(sheet(doubling)('A200'), String(Number((2 ** 199).toPrecision(15))))
  // And a sheet that asks for the largest range again and again is given up.
  const greedy = Array.from({ length: 60 }, () => Array.from({ length: 20 }, () => `=SUM(A100:IV${SHEET_MOST_ROWS})`))
  const s = sheet(greedy)
  const begun = performance.now()
  const shown = greedy.map((_, r) => s(`T${r + 1}`))
  assert.ok(shown.includes('#LIMIT!'))
  assert.ok(performance.now() - begun < 5_000, `${performance.now() - begun} ms`)
})

test('text that looks like a formula stays text, and its mark is not shown', () => {
  assert.equal(sheet([["'=1+1"]])('A1'), '=1+1')
  assert.equal(sheet([["'s-Hertogenbosch"]])('A1'), "'s-Hertogenbosch")
  assert.equal(sheet([['007']])('A1'), '007')
})

test('which formulas can be worked out here at all', () => {
  for (const f of ['A1+1', 'SUM(A1:A9)/COUNT(A1:A9)', '1/A1', '$A$1*10%']) assert.ok(canCalculate(f), f)
  for (const f of ['VLOOKUP(A1,B1:C9,2)', 'Sheet2!A1', 'A1&"x"', 'IF(A1>1,2,3)', 'TAXRATE*2', 'A1:A3']) assert.ok(!canCalculate(f), f)
})

const xml = (s: string) => `<?xml version="1.0"?>${s}`
const NS = 'xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"'
const workbook = (sheets: string, parts: { name: string; text: string }[]) => writeZip([
  { name: 'xl/workbook.xml', text: xml(`<workbook ${NS}><sheets>${sheets}</sheets></workbook>`) },
  { name: 'xl/_rels/workbook.xml.rels', text: xml('<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Target="worksheets/sheet1.xml"/><Relationship Id="rId2" Target="worksheets/sheet2.xml"/><Relationship Id="rId3" Target="worksheets/sheet3.xml"/></Relationships>') },
  { name: 'xl/styles.xml', text: xml(`<styleSheet ${NS}><cellXfs><xf numFmtId="0"/><xf numFmtId="14"/></cellXfs></styleSheet>`) },
  ...parts,
], 'application/zip').arrayBuffer()
const page = (n: number, rows: string) => ({ name: `xl/worksheets/sheet${n}.xml`, text: xml(`<worksheet ${NS}><sheetData>${rows}</sheetData></worksheet>`) })

test('importing a workbook: the first tab one can see, dates as dates, and only formulas that work here', async () => {
  // The tabs were moved: the first one is not sheet1.xml, and one is hidden.
  const file = await workbook(
    '<sheet name="Secret" sheetId="1" state="hidden" r:id="rId3"/><sheet name="Main" sheetId="2" r:id="rId2"/><sheet name="Old" sheetId="3" r:id="rId1"/>',
    [
      page(1, '<row r="1"><c r="A1"><v>1</v></c></row>'),
      page(2, '<row r="1"><c r="A1" s="1"><v>46082</v></c><c r="B1"><f>SUM(C1:D1)</f><v>7</v></c><c r="C1"><f>VLOOKUP(A1,X1:Y9,2)</f><v>5</v></c><c r="D1"><v>2</v></c>'
        + '<c r="E1" t="str"><f>CONCAT("a","b")</f><v>ab</v></c><c r="F1" t="inlineStr"><is><t>=1+1</t></is></c><c r="G1"><f t="shared" si="0"/><v>9</v></c><c r="H1"><f>NOW()</f></c></row>'),
      page(3, '<row r="1"><c r="A1"><v>99</v></c></row>'),
    ],
  )
  const { model, dropped } = await importOfficeFile('xlsx', file)
  assert.deepEqual((model as SpreadsheetBody).cells, {
    '0,0': '2026-03-01', '0,1': '=SUM(C1:D1)', '0,2': '5', '0,3': '2', '0,4': 'ab', '0,5': "'=1+1", '0,6': '9', '0,7': '=NOW()',
  })
  assert.deepEqual(dropped, [{ what: 'sheet', count: 2 }, { what: 'formula', count: 3 }])
})

test('what lies beyond the largest sheet is counted, not lost in silence', async () => {
  const file = await workbook('<sheet name="A" sheetId="1" r:id="rId1"/>', [
    page(1, `<row r="1"><c r="A1"><v>1</v></c><c r="IZ1"><v>2</v></c></row><row r="${SHEET_MOST_ROWS + 25}"><c r="A${SHEET_MOST_ROWS + 25}"><v>3</v></c></row>`),
  ])
  const { model, dropped } = await importOfficeFile('xlsx', file)
  const body = model as SpreadsheetBody
  assert.deepEqual([body.rows, body.cols, Object.keys(body.cells).length], [SHEET_MOST_ROWS, SHEET_MOST_COLS, 1])
  assert.deepEqual(dropped, [{ what: 'row', count: 25 }, { what: 'column', count: 4 }])
  await assert.rejects(importOfficeFile('xlsx', await writeZip([{ name: 'a.txt', text: 'x' }], 'application/zip').arrayBuffer()))
})

test('text files: the separator is found, quotes and breaks inside a field are kept, formulas are not live', () => {
  assert.deepEqual(['a,b', 'a;b;c,d', 'a\tb', '"x;y;z",1', '', 'one'].map(delimiterOf), [',', ';', '\t', ',', ',', ','])
  const { model } = sheetOfText('\uFEFFName;Betrag;Notiz\r\n"Müller; Söhne";1,5;"zwei\nZeilen"\r\n\r\n=1+1; "x" ;"sagt ""ja"""\r\n')
  assert.deepEqual((model as SpreadsheetBody).cells, {
    '0,0': 'Name', '0,1': 'Betrag', '0,2': 'Notiz', '1,0': 'Müller; Söhne', '1,1': '1,5', '1,2': 'zwei\nZeilen', '3,0': "'=1+1", '3,1': 'x', '3,2': 'sagt "ja"',
  })
})

test('a sheet that goes to an Office file and back is the same sheet', async () => {
  const cells = { '0,0': 'Item', '0,1': '007', '1,0': "'=not a formula", '1,1': '12.5', '2,1': '=SUM(B1:B2)', '2,3': '2026-03-01', '9,0': 'far <&> "away"' }
  const body: SpreadsheetBody = { schema: 1, kind: 'spreadsheet', rows: 100, cols: 26, cells }
  const { blob, format } = buildOfficeFile('spreadsheet', body)
  const back = await importOfficeFile(format, await blob.arrayBuffer())
  assert.deepEqual(back, { model: body, dropped: [] })
  const csv = await buildCsv(body).text()
  assert.match(csv, /^\uFEFF?Item,007,,\r\n'=not a formula,12\.5,,\r\n,12\.5,,2026-03-01\r\n/, 'an article number is no amount')
})

test('the assistant reads and changes large sheets without drowning in empty cells', () => {
  const body: SpreadsheetBody = { schema: 1, kind: 'spreadsheet', rows: 100, cols: 26, cells: { '0,0': 'a', '9999,2': '=1+1' } }
  const text = sheetToText(body)
  assert.match(text, /Used range A1:C10000/)
  assert.match(text, /\n1 \| a\n10000 \|  \|  \| 2\n/)
  assert.ok(text.length < 400)
  const r = applySheetEdit(body, { set_cells: [{ cell: 'IV2', value: 'x' }] })
  assert.ok(!('error' in r) && r.body.cols === SHEET_MOST_COLS)
  assert.ok('error' in applySheetEdit(body, { clear: ['A1:IV10000'] }))
})
