import test from 'node:test'
import assert from 'node:assert/strict'
import {
  IDLE_LIMITS, LIMITS, SECTION_ORDER, buildSections, commandSection, flatten, moveActive,
  type SearchDoc, type SearchFile,
} from '../src/components/search/searchModel'
import type { Command } from '../src/components/command/CommandPalette'

const noop = () => {}
const cmd = (id: string, label: string, keywords?: string[]): Command => ({ id, label, keywords, group: 'x', perform: noop })

const COMMANDS: Command[] = [
  cmd('nav-home', 'Home'),
  cmd('nav-all', 'All files'),
  cmd('nav-workspace', 'Workspace'),
  cmd('nav-vault', 'Password Vault', ['passwords', 'secrets']),
  cmd('nav-insights', 'Space Lens', ['storage']),
  cmd('nav-ai', 'Assistant'),
  cmd('nav-backup', 'Backup'),
  cmd('nav-trash', 'Trash', ['deleted']),
  cmd('settings-security', 'Security & Auth', ['2fa', 'passkey']),
  cmd('settings-appearance', 'Appearance', ['theme']),
  cmd('nav-settings', 'Settings'),
  cmd('action-upload', 'Upload', ['add']),
  cmd('action-import', 'Import from another cloud'),
  cmd('action-new-folder', 'New folder'),
  cmd('action-theme', 'Switch to light mode', ['theme']),
  cmd('action-logout', 'Sign out', ['logout']),
]

const file = (id: string, name: string): SearchFile => ({ id, name, kind: 'file', mime: 'text/plain', size: '10 B', place: 'My files' })
const doc = (id: string, title: string): SearchDoc => ({ id, title, kind: 'document' })

test('commands split into places (Go to) and things to do (Actions)', () => {
  assert.equal(commandSection(cmd('action-upload', 'Upload')), 'actions')
  assert.equal(commandSection(cmd('nav-vault', 'Vault')), 'goto')
  assert.equal(commandSection(cmd('settings-security', 'Security')), 'goto')
  assert.equal(commandSection(cmd('nav-settings', 'Settings')), 'goto')
})

test('with nothing typed: a few actions, then the products in rail order; no Vault hand-off', () => {
  const sections = buildSections({ query: '  ', files: [], docs: [], commands: COMMANDS })
  assert.deepEqual(sections.map((s) => s.id), ['actions', 'goto'])
  assert.equal(sections[0].items.length, IDLE_LIMITS.actions)
  const goto = sections[1].items.map((i) => (i.section === 'goto' ? i.command.id : ''))
  assert.deepEqual(goto, ['nav-home', 'nav-all', 'nav-workspace', 'nav-vault', 'nav-insights', 'nav-ai'])
  assert.ok(!flatten(sections).some((i) => i.section === 'vault'))
})

test('sections keep a fixed order: files, documents, go to, actions, then the Vault', () => {
  const sections = buildSections({
    query: 'up',
    files: [file('f1', 'update-notes.txt')],
    docs: [doc('d1', 'Upgrade plan')],
    commands: COMMANDS,
  })
  const ids = sections.map((s) => s.id)
  assert.deepEqual(ids, [...ids].sort((a, b) => SECTION_ORDER.indexOf(a) - SECTION_ORDER.indexOf(b)))
  assert.equal(ids[0], 'files')
  assert.equal(ids[ids.length - 1], 'vault')
})

test('files keep the server order and are capped; one more row leads to all of them', () => {
  const many = Array.from({ length: 10 }, (_, i) => file(`f${i}`, `report-${i}.pdf`))
  const sections = buildSections({ query: 'report', files: many, docs: [], commands: [] })
  const files = sections.find((s) => s.id === 'files')!.items
  assert.equal(files.length, LIMITS.files + 1)
  assert.deepEqual(files.map((i) => ('file' in i ? i.file.id : 'all' in i ? `all of ${i.all}` : '')), ['f0', 'f1', 'f2', 'f3', 'f4', 'f5', 'all of report'])
  const few = (moreFiles: boolean) => buildSections({ query: 'report', files: many.slice(0, 2), moreFiles, docs: [], commands: [] })[0].items.length
  assert.equal(few(false), 2)
  assert.equal(few(true), 3, 'the server found more than it sent')
})

test('documents match their decrypted titles, best match first; untitled ones never match', () => {
  const docs = [doc('a', 'Quarterly budget review'), doc('b', 'Budget'), doc('c', ''), doc('d', 'Holiday plan')]
  const sections = buildSections({ query: 'budget', files: [], docs, commands: [] })
  const hits = sections.find((s) => s.id === 'documents')!.items.map((i) => (i.section === 'documents' ? i.doc.id : ''))
  assert.deepEqual(hits, ['b', 'a'])
})

test('a command is found by its label or by a hidden keyword', () => {
  const byLabel = flatten(buildSections({ query: 'sec', files: [], docs: [], commands: COMMANDS }))
  const top = byLabel[0]
  assert.equal(top.section === 'goto' && top.command.id, 'settings-security')
  assert.ok(top.section === 'goto' && top.indices.length === 3, 'a label hit is highlighted')

  const byKeyword = flatten(buildSections({ query: '2fa', files: [], docs: [], commands: COMMANDS }))
  const hit = byKeyword.find((i) => i.section === 'goto' && i.command.id === 'settings-security')
  assert.ok(hit, '"2fa" finds Security through its keyword')
  assert.ok(hit!.section === 'goto' && hit!.indices.length === 0, 'a keyword hit highlights nothing in the label')
})

test('a strong keyword hit still beats a weak, scattered hit on a label', () => {
  // "del" is a prefix of Trash's keyword "deleted", but only scattered letters of "Hidden files".
  const commands = [cmd('nav-hidden', 'Hidden files'), cmd('nav-trash', 'Trash', ['deleted'])]
  const goto = flatten(buildSections({ query: 'del', files: [], docs: [], commands })).filter((i) => i.section === 'goto')
  assert.deepEqual(goto.map((i) => (i.section === 'goto' ? i.command.id : '')), ['nav-trash', 'nav-hidden'])
  assert.ok(goto[1].section === 'goto' && goto[1].indices.length === 3, 'the label hit is still highlighted')
})

test('the Vault is never searched here: the only Vault row hands the query over', () => {
  const sections = buildSections({ query: 'bank login', files: [], docs: [], commands: COMMANDS })
  const vault = sections.find((s) => s.id === 'vault')!
  assert.equal(vault.items.length, 1)
  assert.deepEqual(vault.items[0], { key: 'vault:query', section: 'vault', query: 'bank login' })
})

test('arrow keys wrap around the list', () => {
  assert.equal(moveActive(-1, 5, 1), 0)
  assert.equal(moveActive(-1, 5, -1), 4)
  assert.equal(moveActive(4, 5, 1), 0)
  assert.equal(moveActive(0, 5, -1), 4)
  assert.equal(moveActive(2, 5, 1), 3)
  assert.equal(moveActive(0, 0, 1), -1)
})
