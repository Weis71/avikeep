import test from 'node:test'
import assert from 'node:assert/strict'
import './lib/server'
import type { TurnDeps } from '../src/services/ai/agent'
import type { RunState, ToolContext } from '../src/services/ai/tools'
import type { AIModel, ChatRequest, Conversation, Interaction, InteractionAnswer, StreamEvent, WireBlock } from '../src/services/ai/types'
import type { WorkspaceAccess, WsDoc, WsFolder } from '../src/services/ai/workspace'
import type { SpreadsheetBody } from '../src/utils/workspace/localProvider'

const { adaptMessages, buildRequest, MAX_STEPS, runTurn } = await import('../src/services/ai/agent')
const { runTool } = await import('../src/services/ai/agentTools')
const { WorkspaceError } = await import('../src/services/ai/errors')
const { rowsToSheet } = await import('../src/services/ai/sheet')

const MODEL: AIModel = { id: 'gemini/gemini-3.6-flash', provider: 'gemini', name: 'gemini-3.6-flash', label: 'Gemini 3.6 Flash', vendor: 'Google', tools: true, vision: true, pdf: true, local: false, default: true }
const t = (key: string, params?: Record<string, string | number>) => (params ? `${key} ${JSON.stringify(params)}` : key)

function conversation(text = 'hello', mode: 'chat' | 'agent' = 'agent'): Conversation {
  return {
    v: 1, id: '00000000-0000-4000-8000-000000000001', title: 't', createdAt: '', updatedAt: '', modelId: MODEL.id, mode, language: 'en',
    transcript: [{ role: 'user', content: [{ type: 'text', text }] }], meta: [{ at: '' }], tools: {},
    access: { workspace: false, shareAll: false, sharedDocs: [] },
  }
}

// ── The loop ────────────────────────────────────────────────────────────────────

function scripted(turns: ((req: ChatRequest, emit: (e: StreamEvent) => void, signal: AbortSignal) => void | Promise<void>)[]) {
  const requests: ChatRequest[] = []
  let n = 0
  const deps: TurnDeps & { requests: ChatRequest[]; commits: number } = {
    requests,
    commits: 0,
    async stream(req, emit, signal) {
      requests.push(JSON.parse(JSON.stringify(req)))
      const turn = turns[Math.min(n++, turns.length - 1)]
      await turn(req, emit, signal)
    },
    async executeTools(calls) {
      return calls.map((c): WireBlock => ({ type: 'tool_result', tool_use_id: c.id, content: `ran ${c.name}` }))
    },
    onLive() {},
    onCommit() { deps.commits++ },
  }
  return deps
}

test('a tool call is run and its result sent back until the model answers', async () => {
  const conv = conversation('What is in my Workspace?')
  const deps = scripted([
    (_r, emit) => {
      emit({ type: 'start', model: MODEL.id, provider: 'gemini' })
      emit({ type: 'tool_use', index: 0, id: 'call_1', name: 'list_workspace', input: {}, meta: { provider: 'gemini', gemini_signature: 'c2ln' } })
      emit({ type: 'done', stop_reason: 'tool_use' })
    },
    (_r, emit) => {
      emit({ type: 'text', index: 0, text: 'You have two documents.' })
      emit({ type: 'usage', usage: { input_tokens: 10, output_tokens: 5 } })
      emit({ type: 'done', stop_reason: 'end_turn' })
    },
  ])
  const outcome = await runTurn(conv, MODEL, deps, new AbortController().signal)
  assert.equal(outcome.status, 'done')
  assert.deepEqual(conv.transcript.map((m) => `${m.role}:${m.content.map((b) => b.type).join('+')}`), ['user:text', 'assistant:tool_use', 'user:tool_result', 'assistant:text'])
  assert.equal(conv.meta.length, conv.transcript.length, 'meta stays parallel to the transcript')
  assert.equal(conv.transcript[1].content[0].meta?.gemini_signature, 'c2ln', 'provider bookkeeping travels back with the call')
  assert.equal(deps.requests.length, 2)
  assert.equal(deps.requests[0].mode, 'agent')
  assert.ok(deps.requests[0].tools?.some((tool) => tool.name === 'read_document'))
  assert.equal(deps.requests[1].messages[2].content[0].type, 'tool_result')
  assert.equal(conv.meta[3].usage?.output_tokens, 5)
  assert.ok(deps.commits >= 3)
})

test('a turn that fails is not appended, so it can be retried as it was', async () => {
  const conv = conversation()
  const deps = scripted([(_r, emit) => emit({ type: 'error', code: 'unavailable', message: 'busy' })])
  const outcome = await runTurn(conv, MODEL, deps, new AbortController().signal)
  assert.equal(outcome.status, 'error')
  assert.equal(outcome.error?.message, 'busy')
  assert.equal(conv.transcript.length, 1)
  const thrown = scripted([() => { throw Object.assign(new Error('Too many'), { name: 'AIRequestError', status: 429, code: 'quota', retryAfter: 0 }) }])
  const second = await runTurn(conv, MODEL, thrown, new AbortController().signal)
  assert.equal(second.error?.code, 'quota')
  assert.equal(conv.transcript.length, 1)
})

test('a stream that ends without a stop reason is an error, not an answer', async () => {
  const conv = conversation()
  const outcome = await runTurn(conv, MODEL, scripted([(_r, emit) => emit({ type: 'text', index: 0, text: 'Partial' })]), new AbortController().signal)
  assert.equal(outcome.status, 'error')
  assert.equal(conv.transcript.length, 1)
})

test('stopping keeps the text already shown and nothing else', async () => {
  const conv = conversation()
  const abort = new AbortController()
  const deps = scripted([(_r, emit, signal) => {
    emit({ type: 'text', index: 0, text: 'Half of ' })
    emit({ type: 'tool_use', index: 1, id: 'x', name: 'create_document', input: { title: 'a', markdown: 'b' } })
    abort.abort()
    if (signal.aborted) throw Object.assign(new Error('aborted'), { name: 'AbortError' })
  }])
  const outcome = await runTurn(conv, MODEL, deps, abort.signal)
  assert.equal(outcome.status, 'stopped')
  assert.deepEqual(conv.transcript[1], { role: 'assistant', content: [{ type: 'text', text: 'Half of ' }] })
  assert.equal(conv.meta[1].stopped, true)
})

test('after a refusal nothing the model started is run', async () => {
  const conv = conversation()
  let ran = false
  const deps = scripted([(_r, emit) => {
    emit({ type: 'text', index: 0, text: 'I will' })
    emit({ type: 'tool_use', index: 1, id: 'x', name: 'list_workspace', input: {} })
    emit({ type: 'notice', code: 'refusal', message: 'cyber' })
    emit({ type: 'done', stop_reason: 'refusal' })
  }])
  deps.executeTools = async () => { ran = true; return [] }
  const outcome = await runTurn(conv, MODEL, deps, new AbortController().signal)
  assert.equal(outcome.status, 'refused')
  assert.equal(ran, false)
  assert.deepEqual(conv.transcript[1].content.map((b) => b.type), ['text'])
  assert.equal(conv.meta[1].notices?.[0].message, 'cyber')
})

test('the loop pauses after MAX_STEPS model turns', async () => {
  const conv = conversation()
  let n = 0
  const deps = scripted([(_r, emit) => {
    emit({ type: 'tool_use', index: 0, id: `c${n++}`, name: 'update_plan', input: { steps: [{ title: 'x', status: 'pending' }] } })
    emit({ type: 'done', stop_reason: 'tool_use' })
  }])
  const outcome = await runTurn(conv, MODEL, deps, new AbortController().signal)
  assert.equal(outcome.status, 'step_limit')
  assert.equal(deps.requests.length, MAX_STEPS)
  assert.equal(conv.transcript[conv.transcript.length - 1].role, 'user', 'it pauses with results sent, so Continue can resume')
})

test('requests are adapted to the model; the stored transcript never is', () => {
  const conv = conversation('look')
  conv.transcript[0].content.unshift({ type: 'image', media_type: 'image/png', data: 'AAAA' }, { type: 'document', title: 'a.pdf', media_type: 'application/pdf', data: 'AAAA' })
  conv.transcript.push(
    { role: 'assistant', content: [{ type: 'text', text: 'Checking' }, { type: 'tool_use', id: 't1', name: 'read_document', input: { id: 'd' } }] },
    { role: 'user', content: [{ type: 'tool_result', tool_use_id: 't1', content: 'secret plan' }] },
    { role: 'user', content: [{ type: 'text', text: 'and?' }] },
  )
  const before = JSON.stringify(conv.transcript)
  const textOnly: AIModel = { ...MODEL, vision: false, pdf: false, tools: false }
  const req = buildRequest(conv, textOnly)
  assert.equal(req.mode, 'chat', 'a model without tools gets a chat request even in an agent conversation')
  assert.equal(req.tools, undefined)
  const flat = JSON.stringify(req.messages)
  assert.ok(!flat.includes('"image"') && !flat.includes('application/pdf'))
  assert.ok(flat.includes('[Used the tool read_document]'))
  assert.ok(flat.includes('Result of read_document: secret plan'))
  assert.equal(req.messages[req.messages.length - 1].role, 'user')
  assert.ok(req.messages.every((m, i) => i === 0 || m.role !== req.messages[i - 1].role), 'no two messages in a row from the same side')
  assert.equal(JSON.stringify(conv.transcript), before)
  const agentReq = adaptMessages(conv.transcript, MODEL, true)
  assert.equal(agentReq[2].content[0].type, 'tool_result')
  assert.equal(agentReq[2].content[1].type, 'text', 'a message sent after tool results joins them')
})

// ── The tools' gates ────────────────────────────────────────────────────────────

function fakeWorkspace() {
  const now = new Date().toISOString()
  const docs: WsDoc[] = [
    { id: 'd1', kind: 'spreadsheet', title: 'Budget', folderId: 'f1', status: 'draft', tags: ['money'], starred: false, shared: false, createdAt: now, updatedAt: now, sizeBytes: 10, editMode: 'e2ee' },
    { id: 'd2', kind: 'spreadsheet', title: 'Live sheet', folderId: null, status: 'draft', tags: [], starred: false, shared: false, createdAt: now, updatedAt: now, sizeBytes: 10, editMode: 'collaborative' },
  ]
  const folders: WsFolder[] = [{ id: 'f1', name: 'Finance', color: 'blue' }]
  const bodies = new Map<string, { model: SpreadsheetBody; revision: number }>([
    ['d1', { model: rowsToSheet([['Item', 'Cost'], ['Rent', '1200']]), revision: 3 }],
  ])
  const calls: string[] = []
  const access = {
    async ensure() {},
    get documents() { return docs },
    get folderList() { return folders },
    doc: (id: string) => docs.find((d) => d.id === id),
    folderName: (id: string | null) => folders.find((f) => f.id === id)?.name ?? null,
    resolveFolder(ref: string | null | undefined) {
      const r = (ref ?? '').trim()
      if (!r) return { id: null }
      const f = folders.find((x) => x.id === r || x.name.toLowerCase() === r.toLowerCase())
      return f ? { id: f.id } : { error: `There is no folder named "${r}". Create it with create_workspace_folder first.` }
    },
    async read(id: string) {
      calls.push(`read:${id}`)
      const b = bodies.get(id)
      if (!b) throw new WorkspaceError('not_found', 'gone')
      return { doc: docs.find((d) => d.id === id) as WsDoc, model: structuredClone(b.model), revision: b.revision }
    },
    async save(id: string, model: SpreadsheetBody, revision: number) {
      calls.push(`save:${id}@${revision}`)
      const b = bodies.get(id) as { model: SpreadsheetBody; revision: number }
      if (b.revision !== revision) throw new WorkspaceError('conflict', 'changed')
      bodies.set(id, { model, revision: revision + 1 })
      return revision + 1
    },
    async create(kind: string, title: string, folderId: string | null) {
      calls.push(`create:${kind}:${title}:${folderId}`)
      const doc: WsDoc = { ...docs[0], id: 'new1', kind: kind as WsDoc['kind'], title, folderId }
      docs.push(doc)
      return doc
    },
    async rename(id: string, title: string) { calls.push(`rename:${id}:${title}`) },
    async move(id: string, folderId: string | null) { calls.push(`move:${id}:${folderId}`) },
  }
  return { access: access as unknown as WorkspaceAccess, calls, bodies, docs }
}

function context(ws: ReturnType<typeof fakeWorkspace>, answers: InteractionAnswer[], conv = conversation()) {
  const asked: Interaction[] = []
  const run: RunState = { autoApprove: false }
  const ctx: ToolContext = {
    access: ws.access, files: {} as ToolContext['files'], settings: null, conversation: conv, model: MODEL, run, reads: new Map(), t: t as ToolContext['t'], signal: new AbortController().signal,
    ask: async (i) => { asked.push(i); return answers.shift() ?? 'deny' },
  }
  return { ctx, asked, run, conv }
}

test('nothing about the Workspace is visible until the person allows it, once per conversation', async () => {
  const ws = fakeWorkspace()
  const { ctx, asked, conv } = context(ws, ['deny'])
  const denied = await runTool('list_workspace', {}, undefined, ctx)
  assert.equal(denied.status, 'declined')
  assert.ok(!denied.content.includes('Budget'), 'a declined listing reveals no names')
  assert.equal(conv.access.workspace, false)

  const allowed = context(ws, ['allow'])
  const out = await runTool('list_workspace', {}, undefined, allowed.ctx)
  assert.equal(out.status, 'done')
  assert.ok(out.content.includes('Budget') && out.content.includes('Finance'))
  assert.ok(!out.content.includes('1200'), 'a listing never contains contents')
  assert.equal(allowed.conv.access.workspace, true)
  await runTool('search_workspace', { query: 'budget' }, undefined, allowed.ctx)
  assert.equal(allowed.asked.length, 1, 'asked once for the conversation')
  assert.equal(asked.length, 1)
  assert.ok(!ws.calls.some((c) => c.startsWith('read:')), 'search of unshared documents reads no contents')
})

test('contents are read only after the person shares that document', async () => {
  const ws = fakeWorkspace()
  const { ctx } = context(ws, ['deny'])
  const declined = await runTool('read_document', { id: 'd1' }, undefined, ctx)
  assert.equal(declined.status, 'declined')
  assert.ok(!declined.content.includes('1200'))
  assert.equal(ws.calls.length, 0, 'nothing was decrypted')

  const ok = context(ws, ['allow'])
  const read = await runTool('read_document', { id: 'd1' }, undefined, ok.ctx)
  assert.equal(read.status, 'done')
  assert.match(read.content, /2 \| Rent \| 1200/)
  assert.deepEqual(ok.conv.access.sharedDocs, ['d1'])
  assert.equal(ok.ctx.reads.get('d1'), 3)

  const collab = await runTool('read_document', { id: 'd2' }, undefined, ok.ctx)
  assert.equal(collab.status, 'error')
  assert.ok(!ws.calls.includes('read:d2'), 'collaborative documents are not touched')
})

test('a change needs a fresh read and the person\'s approval, and can be declined', async () => {
  const ws = fakeWorkspace()
  const conv = conversation()
  conv.access.workspace = true
  conv.access.sharedDocs = ['d1']
  const edit = { id: 'd1', set_cells: [{ cell: 'B2', value: '1300' }] }

  const first = context(ws, [], conv)
  const unread = await runTool('edit_spreadsheet', edit, undefined, first.ctx)
  assert.equal(unread.status, 'error')
  assert.match(unread.content, /Read "Budget" with read_document/)

  const c = context(ws, ['decline', 'approve'], conv)
  await runTool('read_document', { id: 'd1' }, undefined, c.ctx)
  const declined = await runTool('edit_spreadsheet', edit, undefined, c.ctx)
  assert.equal(declined.status, 'declined')
  assert.ok(!ws.calls.some((x) => x.startsWith('save:')), 'a declined change saves nothing')
  const preview = c.asked[0]
  assert.equal(preview.kind, 'approve')
  if (preview.kind === 'approve' && preview.preview.type === 'edit-spreadsheet') {
    assert.deepEqual(preview.preview.cells, [{ cell: 'B2', before: '1200', after: '1300' }])
  } else assert.fail('expected a spreadsheet preview')

  const applied = await runTool('edit_spreadsheet', edit, undefined, c.ctx)
  assert.equal(applied.status, 'done')
  assert.ok(ws.calls.includes('save:d1@3'), 'saved against the revision that was read')
  assert.equal(ws.bodies.get('d1')?.model.cells['1,1'], '1300')
  assert.equal(applied.change?.kind, 'edit')
  assert.equal((applied.change?.before as SpreadsheetBody).cells['1,1'], '1200', 'the previous body is kept for undo')
  assert.equal(applied.change?.revisionAfter, 4)
  assert.equal(c.ctx.reads.get('d1'), 4, 'a small sheet hands back its new state')
})

test('an item that changed after it was read is not overwritten', async () => {
  const ws = fakeWorkspace()
  const conv = conversation()
  conv.access.workspace = true
  conv.access.shareAll = true
  const { ctx } = context(ws, ['approve'], conv)
  await runTool('read_document', { id: 'd1' }, undefined, ctx)
  const b = ws.bodies.get('d1') as { model: SpreadsheetBody; revision: number }
  ws.bodies.set('d1', { ...b, revision: 9 })
  const out = await runTool('edit_spreadsheet', { id: 'd1', set_cells: [{ cell: 'A1', value: 'x' }] }, undefined, ctx)
  assert.equal(out.status, 'error')
  assert.match(out.content, /changed after you read it/)
  assert.ok(!ws.calls.some((x) => x.startsWith('save:')))
  assert.equal(ctx.reads.has('d1'), false)
})

test('"approve all" covers the rest of the request, and only that', async () => {
  const ws = fakeWorkspace()
  const conv = conversation()
  conv.access.workspace = true
  const { ctx, asked, run } = context(ws, ['approve_all'], conv)
  const a = await runTool('create_spreadsheet', { title: 'Q1', rows: [['a']], folder: 'Finance' }, undefined, ctx)
  const b = await runTool('create_spreadsheet', { title: 'Q2', rows: [['b']] }, undefined, ctx)
  assert.equal(a.status, 'done')
  assert.equal(b.status, 'done')
  assert.equal(asked.length, 1)
  assert.equal(run.autoApprove, true)
  assert.ok(ws.calls.includes('create:spreadsheet:Q1:f1'))
  const next = context(ws, ['decline'], conv)
  await runTool('create_spreadsheet', { title: 'Q3', rows: [['c']] }, undefined, next.ctx)
  assert.equal(next.asked.length, 1, 'a new request asks again')
})

test('what other people have is asked every time, even after "approve all"', async () => {
  const ws = fakeWorkspace()
  const conv = conversation()
  Object.assign(conv.access, { workspace: true, shareAll: true })
  const { ctx, asked, run } = context(ws, Array(9).fill('approve'), conv)
  run.autoApprove = true
  ctx.policy = () => 'auto'
  const change = async () => {
    await runTool('read_document', { id: 'd1' }, undefined, ctx)
    const edited = await runTool('edit_spreadsheet', { id: 'd1', set_cells: [{ cell: 'B2', value: String(ws.calls.length) }] }, undefined, ctx)
    const renamed = await runTool('rename_document', { id: 'd1', title: `Budget ${ws.calls.length}` }, undefined, ctx)
    const moved = await runTool('move_document', { id: 'd1', folder: '' }, undefined, ctx)
    assert.deepEqual([edited, renamed, moved].map((o) => o.status), ['done', 'done', 'done'])
  }
  await change()
  assert.equal(asked.length, 0, 'nobody else has it')
  ws.docs[0].shared = true
  ws.docs[0].folderId = 'f1'
  await change()
  assert.deepEqual(asked.map((a) => a.kind === 'approve' && a.preview.type), ['edit-spreadsheet', 'rename'], 'where it lies in one\'s own folders is nobody else\'s business')
  const listed = await runTool('list_workspace', {}, undefined, ctx)
  assert.match(listed.content, /"shared":"other people have this document"/)
})

test('malformed or cut-off input runs nothing', async () => {
  const ws = fakeWorkspace()
  const conv = conversation()
  conv.access.workspace = true
  const { ctx, asked } = context(ws, ['approve'], conv)
  const bad = await runTool('move_document', { id: 'd1' }, undefined, ctx)
  assert.equal(bad.status, 'error')
  assert.match(bad.content, /input.folder is required/)
  const cut = await runTool('create_document', {}, '{"title":"Re', ctx)
  assert.equal(cut.status, 'error')
  assert.match(cut.content, /not complete JSON/)
  const unknown = await runTool('delete_document', { id: 'd1' }, undefined, ctx)
  assert.equal(unknown.status, 'error')
  const missingFolder = await runTool('move_document', { id: 'd1', folder: 'Nope' }, undefined, ctx)
  assert.match(missingFolder.content, /create_workspace_folder/)
  assert.equal(asked.length, 0)
  assert.equal(ws.calls.length, 0)
})

test('a stopped run reports every pending step as stopped', async () => {
  const ws = fakeWorkspace()
  const abort = new AbortController()
  abort.abort()
  const { ctx } = context(ws, [])
  const out = await runTool('list_workspace', {}, undefined, { ...ctx, signal: abort.signal })
  assert.equal(out.status, 'stopped')
  assert.equal(out.isError, true)
})
