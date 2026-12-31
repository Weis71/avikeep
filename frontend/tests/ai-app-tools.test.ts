// The assistant's tools for files, storage and settings: its real access to
// files, against a played server.
import test, { mock } from 'node:test'
import assert from 'node:assert/strict'
import { sent, server, type Answer, type Sent } from './lib/server'
import { Drive } from './lib/drive'
import type { AppControls, AppSettings, SettingsPatch } from '../src/services/ai/appSettings'
import type { RunState, ToolContext, ToolOutcome } from '../src/services/ai/tools'
import type { AIModel, ChangePreview, Conversation, Interaction, InteractionAnswer } from '../src/services/ai/types'
import type { WorkspaceAccess } from '../src/services/ai/workspace'

const { AGENT_TOOLS, READ_ONLY_TOOLS, runTool } = await import('../src/services/ai/agentTools')
const { diffSettings, inversePatch } = await import('../src/services/ai/appSettings')
const { categoryOf, duplicateGroups, formatBytes } = await import('../src/services/ai/fileIndex')
const { FilesAccess } = await import('../src/services/ai/files')
const { RateGate } = await import('../src/services/gate')

const MODEL: AIModel = { id: 'gemini/x', provider: 'gemini', name: 'x', label: 'X', vendor: 'Google', tools: true, vision: true, pdf: true, local: false, default: true }
const t = (key: string, params?: Record<string, string | number>) => (params ? `${key} ${JSON.stringify(params)}` : key)

/** Own files, a team folder one may change, one to look at, and one that an administrator opened on a visit. */
const drive = () => new Drive()
  .folder('photos', 'Photos').folder('y2024', '2024', 'photos')
  .file('a', 'beach.jpg', 3_000_000, 'y2024', { at: '2024-07-01T10:00:00Z' })
  .file('b', 'beach.jpg', 3_000_000, null, { at: '2025-01-05T10:00:00Z' })
  .file('c', 'notes.txt', 'Buy milk. Call Sam.', null, { at: '2026-03-01T10:00:00Z' })
  .file('e', 'report.pdf', 900_000, null, { at: '2026-02-01T10:00:00Z' })
  .team('mkt', 'Marketing', 'editor').folder('drafts', 'Drafts', 'mkt').file('m', 'beach.jpg', 3_000_000, 'drafts', { at: '2023-01-01T00:00:00Z' })
  .team('law', 'Contracts', 'viewer').file('l', 'lease.txt', 'Rent: 900', 'law')
  .team('hr', 'Somebody else', 'manager', 'visit-1').file('h', 'salaries.txt', 'secret', 'hr')

function fakeSettings(): AppControls & { state: AppSettings; applied: SettingsPatch[] } {
  const state: AppSettings = {
    theme: 'light', accent: 'ink', density: 'comfortable', font_size: 'default', corners: 'default', animations: true, language: 'en',
    timezone: 'auto', date_format: 'auto', time_format: 'auto', week_start: 'auto',
    notifications: { share_alerts: true, storage_alerts: true, login_alerts: true },
  }
  const applied: SettingsPatch[] = []
  return {
    state, applied,
    async read() { return structuredClone(state) },
    async apply(patch) {
      applied.push(patch)
      const { notifications, ...rest } = patch
      Object.assign(state, rest)
      if (notifications && state.notifications) Object.assign(state.notifications, notifications)
    },
  }
}

interface Options { on?: Drive; settings?: AppControls | null; access?: Partial<Conversation['access']>; policy?: ToolContext['policy']; meddle?: (r: Sent) => Answer | Promise<Answer> | undefined }

/** What the tools get to work with. `answers`: what the person says, one after the other. */
function context(answers: InteractionAnswer[], { on = drive(), settings = fakeSettings(), access = { files: true }, policy, meddle }: Options = {}) {
  server((r) => { const own = meddle?.(r); return own === undefined ? on.answer(r) : own })
  const files = new FilesAccess(() => ({ trashDays: 14, versionsKept: on.versionsKept }), new RateGate(10_000))
  const asked: Interaction[] = []
  const run: RunState = { autoApprove: false }
  const conv: Conversation = {
    v: 1, id: 'c', title: '', createdAt: '', updatedAt: '', modelId: MODEL.id, mode: 'agent', language: 'en',
    transcript: [], meta: [], tools: {}, access: { workspace: false, shareAll: false, sharedDocs: [], ...access },
  }
  const ctx: ToolContext = {
    access: {} as WorkspaceAccess, files, settings, conversation: conv, model: MODEL, run, reads: new Map(), t: t as ToolContext['t'],
    signal: new AbortController().signal, policy, ask: async (i) => { asked.push(i); return answers.shift() ?? 'deny' },
  }
  const use = (name: string, input: object = {}): Promise<ToolOutcome> => runTool(name, input, undefined, ctx)
  const list = async (name: string, input: object = {}) => {
    const out = await use(name, input)
    assert.equal(out.status, 'done', out.content)
    return JSON.parse(out.content)
  }
  /** What the person was shown the last time. */
  const shown = () => {
    const last = asked.at(-1)
    assert.ok(last?.kind === 'approve', `asked for: ${last?.kind}`)
    return last.preview as ChangePreview & { others?: object }
  }
  return { ctx, asked, files, conv, run, drive: on, use, list, shown }
}
const ids = (list: { id: string }[]) => list.map((x) => x.id).sort().join(' ')

test('the tools are declared, closed and read-only where they should be', () => {
  const names = AGENT_TOOLS.map((tool) => tool.name)
  for (const n of ['storage_overview', 'list_files', 'search_files', 'find_duplicate_files', 'read_file', 'create_file_folder', 'move_files', 'rename_file', 'rename_file_folder', 'trash_files', 'star_files', 'get_app_settings', 'update_app_settings']) {
    assert.ok(names.includes(n), `missing ${n}`)
  }
  assert.ok(!names.some((n) => /delete|empty_trash|security|password|vault|share|link/i.test(n)), 'nothing destructive, nothing about security or who may see what')
  for (const n of ['storage_overview', 'list_files', 'find_duplicate_files', 'get_app_settings']) assert.ok(READ_ONLY_TOOLS.has(n))
  for (const n of ['move_files', 'trash_files', 'update_app_settings']) assert.ok(!READ_ONLY_TOOLS.has(n))
  assert.ok(AGENT_TOOLS.length <= 40, 'the gateway accepts at most 40 tools')
  assert.ok(JSON.stringify(AGENT_TOOLS.find((x) => x.name === 'update_app_settings')).length < 16 * 1024)
})

test('categories, duplicates and sizes match how Space Lens counts them', () => {
  assert.equal(categoryOf('image/png'), 'images')
  assert.equal(categoryOf('application/vnd.openxmlformats-officedocument.wordprocessingml.document'), 'documents')
  assert.equal(categoryOf('application/x-7z-compressed'), 'archives')
  assert.equal(categoryOf('text/x-python'), 'code')
  assert.equal(categoryOf('application/octet-stream'), 'other')
  const file = (id: string, name: string, size: number, createdAt: string) => ({
    id, name, size, createdAt, updatedAt: createdAt, mime: 'image/jpeg', folderId: null, starred: false, shared: false, category: 'images' as const,
  })
  const groups = duplicateGroups([
    file('b', 'beach.jpg', 3, '2025'), file('a', 'beach.jpg', 3, '2024'), file('z', 'BEACH.JPG', 3, '2026'), file('q', 'beach.jpg', 4, '2023'),
    file('y', 'empty.txt', 0, ''), file('x', 'empty.txt', 0, ''),
  ])
  assert.equal(groups.length, 1, 'zero-byte files are never duplicates')
  assert.deepEqual(groups[0].map((f) => f.id), ['a', 'b', 'z'], 'case-insensitive, oldest first')
  assert.equal(formatBytes(1536), '1.5 KB')
  assert.equal(formatBytes(3_000_000), '2.9 MB')
})

test('nothing of the files is asked for until the person allows it', async () => {
  const denied = context(['deny'], { access: {} })
  assert.equal((await denied.use('storage_overview')).status, 'declined')
  assert.deepEqual(denied.asked, [{ kind: 'files' }])
  assert.equal(sent.length, 0)

  const allowed = context(['allow'], { access: {} })
  const data = await allowed.list('storage_overview')
  assert.equal(data.used, '6.6 MB')
  assert.equal(data.total, '10 GB')
  assert.equal(data.by_type[0].type, 'images')
  assert.equal(data.likely_duplicates.reclaimable, '2.9 MB')
  assert.equal(data.largest_files[0].folder, 'Photos/2024')
  assert.match(data.trash.note, /after 14 days/)
  assert.deepEqual(data.team_folders.map((f: { name: string; access: string }) => `${f.name}: ${f.access}`), ['Marketing: editor', 'Contracts: viewer'])
  assert.equal(allowed.conv.access.files, true)
  await allowed.use('list_files')
  assert.equal(allowed.asked.length, 1, 'asked once per conversation')
})

test('one\'s own files and team folders are listed, with who may do what, and never contents', async () => {
  const { list, use } = context([])
  const top = await list('list_files')
  assert.deepEqual(top.folders.map((f: { path: string; team_folder?: boolean; access?: string }) => [f.path, f.team_folder, f.access]),
    [['Photos', undefined, undefined], ['Marketing', true, 'editor'], ['Contracts', true, 'viewer']])
  assert.equal(ids(top.files), 'b c e')
  assert.ok(!JSON.stringify(top).includes('milk'))
  assert.equal(ids((await list('list_files', { folder: 'Marketing/Drafts' })).files), 'm', 'a path leads into a team folder')
  assert.equal(ids((await list('list_files', { folder: 'Photos', recursive: true, category: 'images' })).files), 'a')
  assert.equal(ids((await list('list_files', { recursive: true, older_than_days: 400 })).files), 'a b m')
  assert.equal(ids((await list('search_files', { query: 'beach drafts' })).results), 'm')
  const missing = await use('list_files', { folder: 'Nope' })
  assert.equal(missing.status, 'error')
  assert.match(missing.content, /create_file_folder/)
})

test('what an administrator opened on a visit is not the assistant\'s to see', async () => {
  const { list, use } = context([])
  const everything = await list('list_files', { recursive: true, limit: 500 })
  assert.equal(ids(everything.files), 'a b c e l m')
  assert.ok(!sent.some((r) => r.url.includes('/hr')), 'it is not even asked for')
  for (const [tool, input] of [['read_file', { id: 'h' }], ['trash_files', { file_ids: ['h'] }], ['move_files', { file_ids: ['b'], folder: 'hr' }]] as const) {
    assert.equal((await use(tool, input)).status, 'error', tool)
  }
})

test('a space of which the person was only given a part is not a team folder of theirs', async () => {
  const { list } = context([], { on: drive().team('part', 'Accounts', '').file('p', 'one.txt', 'x', 'part') })
  assert.deepEqual((await list('list_files')).folders.map((f: { path: string }) => f.path), ['Photos', 'Marketing', 'Contracts'])
})

test('the list is as new as it has to be, and never older than one\'s own changes', async () => {
  const c = context(['approve'])
  await c.files.ensure()
  c.drive.file('late', 'late.txt', 'x', 'drafts')
  await c.files.ensure()
  assert.equal(c.files.file('late'), undefined, 'a moment later it is not read again')
  await c.files.ensure(0)
  assert.equal(c.files.file('late')?.folderId, 'drafts')

  // While it is being read, something goes to the Trash.
  let go = () => {}
  const held = new Promise<void>((done) => { go = done })
  await new Promise<void>((asked) => {
    server(async (r) => {
      const said = c.drive.answer(r)
      if (r.url.startsWith('/spaces/mine/index')) { asked(); await held }
      return said
    })
    void c.files.ensure(0)
  })
  const reading = c.files.ensure(0)
  await c.use('trash_files', { file_ids: ['b'] })
  go()
  await reading
  assert.equal(c.files.file('b'), undefined, 'what was read before does not bring it back')
})

test('what was changed in a team folder stays changed when the list is read again', async () => {
  type C = ReturnType<typeof context>
  // The clock runs on from there after this test: what was planned meanwhile
  // must not lie far ahead for the tests that follow.
  const real = performance.now.bind(performance)
  let later = 0
  mock.method(performance, 'now', () => real() + later)
  const steps: [string, object, (c: C) => unknown, unknown][] = [
    ['rename_file', { id: 'm', name: 'sea' }, (c) => c.files.file('m')?.name, 'sea.jpg'],
    ['trash_files', { file_ids: ['m'] }, (c) => c.files.file('m'), undefined],
    ['move_files', { file_ids: ['m'], folder: 'Photos' }, (c) => c.files.file('m')?.folderId, 'photos'],
    ['star_files', { file_ids: ['m'], starred: true }, (c) => c.files.file('m')?.starred, true],
    ['rename_file_folder', { folder: 'Marketing/Drafts', name: 'Ideas' }, (c) => c.files.folder('drafts')?.name, 'Ideas'],
    ['create_file_folder', { name: 'New', parent: 'Marketing' }, (c) => c.files.folder('new1')?.name, 'New'],
  ]
  for (const [tool, input, look, wanted] of steps) {
    const c = context(['approve'])
    await c.files.ensure()
    assert.equal((await c.use(tool, input)).status, 'done', tool)
    later += 20_000
    await c.files.ensure()
    assert.equal(look(c), wanted, tool)
  }
  const c = context(['approve'])
  const { change } = await c.use('trash_files', { file_ids: ['m'] })
  later += 20_000
  await c.files.ensure()
  await c.files.restore(change!.entries!)
  await c.files.ensure()
  assert.equal(c.files.file('m')?.folderId, 'drafts', 'and what comes back from the Trash is there at once')
})

test('a team folder that cannot be read is named, and the rest can be used', async () => {
  const { list } = context([], { meddle: (r) => (r.url.startsWith('/spaces/mkt/') ? [500, { code: 'SERVER_ERROR' }] : undefined) })
  const out = await list('list_files', { recursive: true })
  assert.equal(ids(out.files), 'a b c e l')
  assert.match(out.team_folders_not_read, /Marketing/)
})

test('duplicates are looked for within a space, never across', async () => {
  const on = drive().file('m2', 'beach.jpg', 3_000_000, 'mkt', { at: '2026-01-01T00:00:00Z' }).file('l2', 'lease.txt', 'Rent: 900', 'law').folder('old', 'Old', 'law').file('l3', 'lease.txt', 'Rent: 900', 'old')
  const { list } = context([], { on })
  const out = await list('find_duplicate_files')
  // Of one's own, of the team one may change, and nothing where one may only look.
  assert.deepEqual(out.groups.map((g: { copies: { id: string }[] }) => g.copies.map((c) => c.id).join(' ')).sort(), ['a b', 'm m2'])
  const [first, last] = out.groups.find((g: { copies: { id: string }[] }) => g.copies[0].id === 'a').copies
  assert.deepEqual([first.oldest, last.newest, first.uploaded], [true, true, '2024-07-01T10:00:00Z'], 'full times, so that copies of one minute stay distinct')
  assert.match(out.note, /trash_files/)
})

test('a file is read only after the person shares it', async () => {
  const denied = context(['deny'])
  const no = await denied.use('read_file', { id: 'c' })
  assert.equal(no.status, 'declined')
  assert.ok(!sent.some((r) => r.url.includes('/content')), 'it was not fetched')
  const share = denied.asked[0]
  assert.ok(share.kind === 'share' && share.docs[0].kind === 'file' && share.docs[0].title === 'notes.txt')

  const ok = context(['allow'])
  const read = await ok.use('read_file', { id: 'c' })
  assert.match(read.content, /Buy milk/)
  assert.deepEqual(ok.conv.access.sharedFiles, ['c'])
  assert.equal((await ok.use('read_file', { id: 'c' })).status, 'done')
  assert.equal(ok.asked.length, 1, 'shared once for this conversation')
})

test('moving shows where each comes from, needs a yes, and can be taken back', async () => {
  const c = context(['decline', 'approve'])
  const wish = { file_ids: ['b', 'e', 'a'], folder: 'Photos/2024' }
  assert.equal((await c.use('move_files', wish)).status, 'declined')
  const preview = c.shown()
  assert.ok(preview.type === 'files-move')
  assert.equal(preview.target, 'Photos/2024')
  assert.equal(preview.count, 2, 'what is there already is left out')
  assert.equal(preview.others, undefined, 'these are only one\'s own')
  assert.deepEqual(c.drive.log, [])

  // There is a beach.jpg already: that one is refused, the other goes.
  const moved = await c.use('move_files', wish)
  assert.equal(moved.status, 'done')
  assert.match(moved.content, /Moved 1 of 2.*b: something with this name is there already/)
  assert.deepEqual(moved.change?.placements, { e: null })
  assert.equal(c.drive.whereIs('e'), 'Photos/2024/report.pdf')
  assert.equal(c.drive.whereIs('b'), 'beach.jpg')
  c.drive.file('e2', 'report.pdf', 'another one, meanwhile')
  await c.files.moveEach(moved.change!.placements!)
  assert.equal(c.drive.whereIs('e'), 'report (2).pdf', 'back in its place, whatever lies there now')
  assert.equal((await c.use('move_files', { file_ids: ['nope'], folder: '' })).status, 'error')
})

test('what others get to see or lose is said, and always asked', async () => {
  // Even where the person said yes to everything, and where the rule asks for nothing.
  const on = drive().folder('club', 'Club', null, { shared: true }).file('k', 'plan.txt', 'x', 'club').file('g', 'given.txt', 'x', null, { shared: true }).file('g2', 'lent.txt', 'x', null, { shared: true })
  const c = context(Array(20).fill('approve'), { on, policy: () => 'auto' })
  c.run.autoApprove = true
  const says = async (tool: string, input: object, others: object | undefined) => {
    const before = c.asked.length
    const out = await c.use(tool, input)
    assert.equal(out.status, 'done', out.content)
    if (others) assert.deepEqual(c.shown().others, others, `${tool} ${JSON.stringify(input)}`)
    assert.equal(c.asked.length - before, others ? 1 : 0, `${tool} ${JSON.stringify(input)}`)
  }
  await says('move_files', { file_ids: ['c'], folder: 'Photos' }, undefined)
  await says('move_files', { file_ids: ['c'], folder: 'Marketing' }, { into: 'Marketing' })
  await says('move_files', { file_ids: ['c'], folder: 'Marketing/Drafts' }, { within: 'Marketing' })
  await says('move_files', { file_ids: ['c'], folder: 'Club' }, { into: 'Club', outOf: 'Marketing' })
  await says('move_files', { file_ids: ['g'], folder: 'Marketing' }, { into: 'Marketing', sharesEnd: true })
  assert.deepEqual([on.thing('g')?.shared, c.files.file('g')?.shared], [false, false])
  await says('rename_file', { id: 'k', name: 'plans' }, { within: 'Club' })
  await says('rename_file', { id: 'e', name: 'mine alone' }, undefined)
  await says('rename_file_folder', { folder: 'Marketing/Drafts', name: 'Ideas' }, { within: 'Marketing' })
  await says('create_file_folder', { name: 'New', parent: 'Marketing' }, { into: 'Marketing' })
  await says('create_file_folder', { name: 'New' }, undefined)
  await says('trash_files', { file_ids: ['k'] }, { outOf: 'Club' })
  await says('trash_files', { file_ids: ['g2'] }, { given: true })
  await says('trash_files', { file_ids: ['e'] }, undefined)
  await says('star_files', { file_ids: ['m'], starred: true }, undefined)
})

test('where the person may only look, nothing is proposed', async () => {
  const c = context([])
  for (const [tool, input] of [
    ['move_files', { file_ids: ['b'], folder: 'Contracts' }], ['move_files', { file_ids: ['l'], folder: '' }], ['rename_file', { id: 'l', name: 'x' }],
    ['trash_files', { file_ids: ['l'] }], ['create_file_folder', { name: 'x', parent: 'Contracts' }],
  ] as const) {
    const out = await c.use(tool, input)
    assert.equal(out.status, 'error')
    assert.match(out.content, /may only look at the team folder "Contracts"/)
  }
  assert.equal((await c.use('rename_file_folder', { folder: 'Marketing', name: 'x' })).status, 'error', 'a team folder is not theirs to rename')
  assert.deepEqual([c.asked, c.drive.log], [[], []])
})

test('the Trash: confirmed, with its real time, and taken back by its entries', async () => {
  const c = context(['approve', 'approve'])
  const out = await c.use('trash_files', { file_ids: ['b'] })
  assert.match(out.content, /restored for 14 days/)
  const preview = c.shown()
  assert.ok(preview.type === 'files-trash' && preview.totalSize === 3_000_000 && preview.days === 14)
  assert.deepEqual(out.change, { kind: 'files-trash', fileIds: ['b'], entries: ['entry-of-b'] })
  assert.equal(c.files.file('b'), undefined)
  await c.files.restore(out.change!.entries!)
  await c.files.ensure()
  assert.equal(c.files.file('b')?.name, 'beach.jpg')
  // In a team folder just the same.
  await c.files.restore((await c.use('trash_files', { file_ids: ['m'] })).change!.entries!)
  await c.files.ensure()
  assert.equal(c.files.file('m')?.folderId, 'drafts')
})

test('one file that is gone does not hold up the others, and the answer names it', async () => {
  const on = drive()
  for (let i = 0; i < 30; i++) on.file(`x${i}`, `x${i}.txt`, 'x')
  const c = context(['approve'], { on })
  await c.files.ensure()
  on.things = on.things.filter((x) => x.id !== 'x17')
  const out = await c.use('move_files', { file_ids: Array.from({ length: 30 }, (_, i) => `x${i}`), folder: 'Photos' })
  assert.match(out.content, /Moved 29 of 30.*1 could not be done \(x17: there is no such item\)/)
  assert.equal(on.things.filter((x) => x.parent === 'photos' && x.kind === 'file').length, 29)
})

test('renaming keeps the extension; a folder that exists is used', async () => {
  const c = context(['approve'])
  const out = await c.use('rename_file', { id: 'e', name: 'Q3 report' })
  assert.equal(c.drive.thing('e')?.name, 'Q3 report.pdf')
  assert.equal(out.change?.previous, 'report.pdf')
  const again = await c.use('create_file_folder', { name: 'photos' })
  assert.match(again.content, /already exists \(id photos\)/)
  assert.equal(c.asked.length, 1)
  assert.deepEqual(c.drive.log, ['PATCH /items/e'])
})

test('settings: read with consent, changed with a yes, never the sign-in alerts', async () => {
  const settings = fakeSettings()
  const reading = context(['allow'], { settings })
  const read = await reading.list('get_app_settings')
  assert.deepEqual(reading.asked, [{ kind: 'settings' }])
  assert.equal(read.appearance.theme, 'light')
  assert.match(read.note, /Security settings/)

  const changing = context(['approve'], { settings })
  const out = await changing.use('update_app_settings', { theme: 'dark', accent: 'violet', font_size: 'large', notifications: { storage_alerts: false } })
  assert.equal(out.status, 'done')
  assert.deepEqual(changing.asked.map((i) => i.kind), ['approve'], 'changing does not need the read consent, only approval')
  const preview = changing.shown()
  assert.ok(preview.type === 'settings')
  assert.deepEqual(preview.changes.map((c) => c.key), ['theme', 'accent', 'font_size', 'notifications.storage_alerts'])
  assert.equal(settings.state.theme, 'dark')
  assert.equal(settings.state.notifications?.storage_alerts, false)
  assert.deepEqual(out.change?.settingsBefore, { theme: 'light', accent: 'ink', font_size: 'default', notifications: { storage_alerts: true } })

  const security = await changing.use('update_app_settings', { notifications: { login_alerts: false } })
  assert.match(security.content, /login_alerts is not a known field/)
  assert.equal((await changing.use('update_app_settings', { timezone: 'Mars/Olympus' })).status, 'error')
  assert.equal((await changing.use('update_app_settings', { theme: 'dark' })).status, 'done')
  assert.equal(settings.applied.length, 1, 'nothing is set again when nothing changes')
  assert.equal((await context([], { settings: null }).use('update_app_settings', { theme: 'light' })).status, 'error')
})

test('settings diff and undo patch are exact inverses', () => {
  const s = fakeSettings().state
  const patch: SettingsPatch = { theme: 'midnight', language: 'fr', timezone: 'Europe/Paris', notifications: { storage_alerts: false, share_alerts: true } }
  assert.deepEqual(diffSettings(s, patch).map((c) => `${c.key}:${c.before}>${c.after}`), ['theme:light>midnight', 'language:en>fr', 'timezone:auto>Europe/Paris', 'notifications.storage_alerts:on>off'])
  assert.deepEqual(inversePatch(s, patch), { theme: 'light', language: 'en', timezone: 'auto', notifications: { storage_alerts: true } })
})
