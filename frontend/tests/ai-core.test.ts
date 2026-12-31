import test from 'node:test'
import assert from 'node:assert/strict'
import { markdownToDocumentHtml, parseInline, parseMarkdown, safeHref, countTables } from '../src/services/ai/markdown'
import { TurnAssembler } from '../src/services/ai/assemble'
import { validate, type Schema } from '../src/services/ai/schema'
import { applySheetEdit, expandRange, rowsToSheet, sheetToText } from '../src/services/ai/sheet'
import { applyDeckOps, deckToText, slidesToDeck } from '../src/services/ai/deck'
import { AGENT_TOOLS } from '../src/services/ai/agentTools'

// ── Markdown ────────────────────────────────────────────────────────────────────

test('document HTML uses only the tags the document sanitizer allows', () => {
  const md = [
    '# Report', '', 'Revenue grew **12%** and *costs* fell ~~2%~~. See `q3.csv` and [the plan](https://example.com/p).',
    '', '## Details', '', '- one', '- two', '  - nested', '', '1. first', '2. second', '', '> quoted', '', '```js', 'const x = 1 < 2', '```',
    '', '#### deep heading', '', '---', '', '- [x] done', '- [ ] todo',
  ].join('\n')
  const html = markdownToDocumentHtml(md)
  const tags = new Set([...html.matchAll(/<\/?([a-z0-9]+)/gi)].map((m) => m[1].toUpperCase()))
  const allowed = new Set(['P', 'BR', 'B', 'STRONG', 'I', 'EM', 'U', 'S', 'H1', 'H2', 'H3', 'UL', 'OL', 'LI', 'BLOCKQUOTE', 'CODE', 'PRE', 'A', 'SPAN', 'DIV'])
  for (const tag of tags) assert.ok(allowed.has(tag), `unexpected tag <${tag}>`)
  assert.match(html, /<h1>Report<\/h1>/)
  assert.match(html, /<strong>12%<\/strong>/)
  assert.match(html, /<s>2%<\/s>/)
  assert.match(html, /<a href="https:\/\/example.com\/p">the plan<\/a>/)
  assert.match(html, /<ul><li>one<\/li><li>two<ul><li>nested<\/li><\/ul><\/li><\/ul>/)
  assert.match(html, /<ol><li>first<\/li><li>second<\/li><\/ol>/)
  assert.match(html, /<pre><code>const x = 1 &lt; 2<\/code><\/pre>/)
  assert.match(html, /<h3>deep heading<\/h3>/, 'h4 and below become h3')
  assert.match(html, /☑ done/)
  assert.match(html, /☐ todo/)
})

test('nothing in Markdown becomes markup it did not ask for', () => {
  const html = markdownToDocumentHtml('<script>alert(1)</script>\n\n<img src=x onerror=alert(1)>\n\n[x](javascript:alert(1)) [y](data:text/html,hi) "quote"')
  assert.ok(!html.includes('<script'), html)
  assert.ok(!html.includes('<img'), html)
  assert.ok(!html.includes('javascript:') && !html.includes('data:text'), html)
  assert.match(html, /&lt;script&gt;/)
  assert.match(html, /&quot;quote&quot;/)
  assert.equal(safeHref('javascript:alert(1)'), null)
  assert.equal(safeHref('https://ok.example/a?b=1'), 'https://ok.example/a?b=1')
  assert.equal(safeHref('https://bad.example/"onmouseover'), null)
})

test('tables become labelled lists in documents, and are counted', () => {
  const md = '| Name | Amount |\n|---|---:|\n| Rent | 1200 |\n| Food | 300 |'
  const blocks = parseMarkdown(md)
  assert.equal(blocks[0].t, 'table')
  if (blocks[0].t === 'table') assert.deepEqual(blocks[0].align, [null, 'right'])
  const html = markdownToDocumentHtml(md)
  assert.equal(html, '<ul><li><strong>Name:</strong> Rent; <strong>Amount:</strong> 1200</li><li><strong>Name:</strong> Food; <strong>Amount:</strong> 300</li></ul>')
  assert.equal(countTables(md + '\n\n- a'), 1)
})

test('inline parsing handles the awkward cases', () => {
  assert.deepEqual(parseInline('snake_case_name stays'), [{ t: 'text', v: 'snake_case_name stays' }])
  assert.deepEqual(parseInline('a * b * c'), [{ t: 'text', v: 'a * b * c' }])
  const url = parseInline('see https://example.com/x.')
  assert.equal(url[1].t, 'link')
  if (url[1].t === 'link') assert.equal(url[1].href, 'https://example.com/x')
  assert.deepEqual(parseInline('\\*not em\\*'), [{ t: 'text', v: '*not em*' }])
  const hard = parseInline('line one  \nline two')
  assert.equal(hard[1].t, 'br')
})

test('an unfinished fence while streaming still renders as code', () => {
  const blocks = parseMarkdown('Here:\n\n```python\nprint("hi")')
  assert.equal(blocks[1].t, 'code')
})

// ── Assembling a streamed turn ──────────────────────────────────────────────────

test('a streamed turn becomes the blocks to send back, in order', () => {
  const a = new TurnAssembler(0)
  a.apply({ type: 'start', model: 'anthropic/claude-opus-5-5', provider: 'anthropic' }, 0)
  a.apply({ type: 'thinking', index: 0, text: 'Plan the ' }, 100)
  a.apply({ type: 'thinking', index: 0, text: 'answer.' }, 200)
  a.apply({ type: 'text', index: 1, text: 'Looking ' }, 3_000)
  a.apply({ type: 'text', index: 1, text: 'now.' }, 3_100)
  a.apply({ type: 'tool_use_start', index: 2, id: 'toolu_1', name: 'list_workspace' }, 3_200)
  a.apply({ type: 'tool_use', index: 2, id: 'toolu_1', name: 'list_workspace', input: { kind: 'document' } }, 3_300)
  a.apply({ type: 'block', index: 0, block: { type: 'thinking', thinking: 'Plan the answer.', signature: 'sig', meta: { provider: 'anthropic' } } }, 3_400)
  a.apply({ type: 'done', stop_reason: 'tool_use' }, 3_500)
  const blocks = a.finalBlocks()
  assert.deepEqual(blocks.map((b) => b.type), ['thinking', 'text', 'tool_use'])
  assert.equal(blocks[0].signature, 'sig')
  assert.equal(blocks[1].text, 'Looking now.')
  assert.deepEqual(blocks[2].input, { kind: 'document' })
  assert.equal(a.thinkingText(), 'Plan the answer.')
  assert.equal(a.thoughtSeconds(), 3)
  assert.equal(a.stopReason, 'tool_use')
})

test('a provisional tool call that never completes is never sent or run', () => {
  const a = new TurnAssembler(0)
  a.apply({ type: 'tool_use_start', index: 0, id: 'toolu_declined', name: 'edit_document' })
  a.apply({ type: 'block', index: 1, block: { type: 'fallback', meta: { provider: 'anthropic', from: 'a', to: 'b' } } })
  a.apply({ type: 'text', index: 2, text: 'Answer from the fallback model.' })
  a.apply({ type: 'done', stop_reason: 'end_turn' })
  assert.deepEqual(a.finalBlocks().map((b) => b.type), ['fallback', 'text'])
  assert.equal(a.toolCalls().length, 0)
})

test('an interrupted turn keeps only its text; cut-off tool input is flagged', () => {
  const a = new TurnAssembler(0)
  a.apply({ type: 'text', index: 0, text: 'Half an answer' })
  a.apply({ type: 'tool_use', index: 1, id: 'c1', name: 'create_document', invalid_json: '{"title":"x","markdown":"abc' })
  assert.deepEqual(a.finalBlocks({ stopped: true }), [{ type: 'text', text: 'Half an answer' }])
  assert.equal(a.invalidInputs.get('c1'), '{"title":"x","markdown":"abc')
  assert.deepEqual(a.finalBlocks()[1].input, {}, 'an unparsable input is sent back as an empty object, never as text')
})

// ── Schema validation ───────────────────────────────────────────────────────────

test('tool inputs are checked against their schemas', () => {
  const schema: Schema = {
    type: 'object',
    properties: {
      id: { type: 'string', minLength: 1 },
      ops: { type: 'array', maxItems: 2, items: { type: 'object', properties: { op: { type: 'string', enum: ['a', 'b'] }, n: { type: 'integer', minimum: 0 } }, required: ['op'], additionalProperties: false } },
    },
    required: ['id', 'ops'],
    additionalProperties: false,
  }
  assert.deepEqual(validate({ id: 'x', ops: [{ op: 'a', n: 1 }] }, schema), [])
  assert.ok(validate({ ops: [] }, schema).some((e) => e.includes('input.id is required')))
  assert.ok(validate({ id: 'x', ops: [{ op: 'c' }] }, schema).some((e) => e.includes('must be one of')))
  assert.ok(validate({ id: 'x', ops: [{ op: 'a', n: 1.5 }] }, schema).some((e) => e.includes('whole number')))
  assert.ok(validate({ id: 'x', ops: [{ op: 'a' }, { op: 'a' }, { op: 'b' }] }, schema).some((e) => e.includes('at most 2')))
  assert.ok(validate({ id: 'x', ops: [], extra: 1 }, schema).some((e) => e.includes('input.extra is not a known field')))
  assert.ok(validate('nope', schema)[0].includes('must be an object'))
})

test('every agent tool has a valid, closed object schema', () => {
  assert.ok(AGENT_TOOLS.length >= 10)
  const names = new Set<string>()
  for (const tool of AGENT_TOOLS) {
    assert.match(tool.name, /^[a-zA-Z0-9_-]{1,64}$/)
    assert.ok(!names.has(tool.name), `duplicate ${tool.name}`)
    names.add(tool.name)
    assert.equal(tool.input_schema.type, 'object')
    assert.equal(tool.input_schema.additionalProperties, false, `${tool.name} must reject unknown fields`)
    assert.ok(tool.description.length > 40)
    assert.ok(JSON.stringify(tool.input_schema).length < 16 * 1024, 'the gateway rejects schemas over 16 KB')
  }
  assert.ok(!names.has('delete_document'), 'deleting is permanent in Workspace, so the agent has no delete')
})

// ── Spreadsheets ────────────────────────────────────────────────────────────────

test('a sheet reads as a grid with computed formulas', () => {
  const sheet = rowsToSheet([['Item', 'Cost'], ['Rent', '1200'], ['Food', '300'], ['Total', '=SUM(B2:B3)']])
  const text = sheetToText(sheet)
  assert.match(text, /Used range A1:B4/)
  assert.match(text, /4 \| Total \| 1500/)
  assert.match(text, /B4: =SUM\(B2:B3\) → 1500/)
})

test('sheet edits report exactly the cells that change', () => {
  const sheet = rowsToSheet([['a', '1'], ['b', '2']])
  const r = applySheetEdit(sheet, { set_cells: [{ cell: 'B2', value: '20' }, { cell: 'A1', value: 'a' }], clear: ['B1'], append_rows: [['c', '3']] })
  assert.ok(!('error' in r))
  if ('error' in r) return
  assert.deepEqual(r.changes.map((c) => `${c.cell}:${c.before}->${c.after}`).sort(), ['A3:->c', 'B1:1->', 'B2:2->20', 'B3:->3'])
  assert.equal(sheet.cells['1,1'], '2', 'the original is not modified')
  assert.ok('error' in applySheetEdit(sheet, { set_cells: [{ cell: 'ZZ9', value: 'x' }] }))
  assert.ok('error' in applySheetEdit(sheet, { clear: ['not a range'] }))
  assert.equal(expandRange('A1:B2')?.length, 4)
})

// ── Presentations ───────────────────────────────────────────────────────────────

test('deck operations use the numbering from before the edit', () => {
  const deck = slidesToDeck([{ title: 'One' }, { title: 'Two', body: 'a\nb' }, { title: 'Three' }])
  const r = applyDeckOps(deck, [
    { op: 'delete', slide: 1 },
    { op: 'replace', slide: 3, title: 'Third' },
    { op: 'insert_after', slide: 2, title: 'Two and a half' },
    { op: 'insert_after', slide: 0, title: 'Cover' },
    { op: 'append', title: 'End' },
  ])
  assert.ok(!('error' in r))
  if ('error' in r) return
  assert.deepEqual(r.body.slides.map((s) => s.title), ['Cover', 'Two', 'Two and a half', 'Third', 'End'])
  assert.match(deckToText(r.body), /Slide 2: Two\na\nb/)
  assert.ok('error' in applyDeckOps(deck, [{ op: 'replace', slide: 9, title: 'x' }]))
  assert.ok('error' in applyDeckOps(deck, [{ op: 'delete', slide: 1 }, { op: 'delete', slide: 2 }, { op: 'delete', slide: 3 }]))
})

test('a designed (imported) slide is read-only to the agent', () => {
  const deck = slidesToDeck([{ title: 'Designed' }])
  deck.slides[0].elements = [{ id: 'e1', type: 'shape', x: 0, y: 0, w: 100, h: 40, geom: { preset: 'rect' }, fill: { kind: 'none' }, text: { paragraphs: [{ runs: [{ text: 'Big words' }] }] } }]
  assert.match(deckToText(deck), /designed layout: read-only/)
  assert.match(deckToText(deck), /Big words/)
  const r = applyDeckOps(deck, [{ op: 'replace', slide: 1, title: 'New' }])
  assert.ok('error' in r && /designed layout/.test(r.error))
})
