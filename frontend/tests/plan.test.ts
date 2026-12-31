import test from 'node:test'
import assert from 'node:assert/strict'
import { buildPlan } from '../src/services/import/plan'
import type { SourceEntry } from '../src/services/import/types'

const LARGEST = 1000
let n = 0
const file = (path: string[], name: string, size = 100, extra: Partial<SourceEntry> = {}): SourceEntry =>
  ({ id: `f${n++}`, path, name, kind: 'file', size, ...extra })
const folder = (path: string[], name: string): SourceEntry => ({ id: `d${n++}`, path, name, kind: 'folder', size: 0 })
const plan = (...entries: SourceEntry[]) => buildPlan(entries, LARGEST)

test('folders come before what is in them, files know where they go', () => {
  const p = plan(file(['Photos', '2024'], 'a.jpg'), file(['Photos'], 'b.jpg'), file([], 'readme.txt'), file(['Docs'], 'c.pdf'), file(['Docs'], 'd.pdf'))
  assert.deepEqual(p.folders, [['Photos'], ['Photos', '2024'], ['Docs']])
  assert.deepEqual(p.files.map((f) => [f.path, f.name]), [
    [['Photos', '2024'], 'a.jpg'], [['Photos'], 'b.jpg'], [[], 'readme.txt'], [['Docs'], 'c.pdf'], [['Docs'], 'd.pdf'],
  ])
  assert.equal(p.totalBytes, 500)
  assert.deepEqual(p.skipped, [])
})

test('what cannot be imported stays out, with the reason; an empty file can be', () => {
  const p = plan(
    file([], 'empty.txt', 0), file([], 'largest.iso', LARGEST), file([], 'giant.iso', LARGEST + 1),
    file([], 'locked.bin', 50, { skip: 'encrypted' }), file([], 'sneaky.txt', 50, { skip: 'unsafe-path' }),
  )
  assert.deepEqual(p.files.map((f) => f.name), ['empty.txt', 'largest.iso'])
  assert.deepEqual(p.skipped.map((s) => [s.entry.name, s.reason]), [['giant.iso', 'too-large'], ['locked.bin', 'encrypted'], ['sneaky.txt', 'unsafe-path']])
  assert.equal(p.totalBytes, LARGEST)
})

test('a folder of which nothing is imported is not made; one that is empty in the source is', () => {
  const p = plan(file(['nothing', 'of this'], 'x', 1, { skip: 'system' }), folder([], 'empty'), folder(['empty'], 'inner'), file(['real'], 'f'))
  assert.deepEqual(p.folders, [['empty'], ['empty', 'inner'], ['real']])
})

test('two things in one folder never get the same name', () => {
  const p = plan(
    file(['d'], 'Report.pdf'), file(['d'], 'report.pdf'), file(['e'], 'report.pdf'),
    folder([], 'Plans'), file([], 'plans'), // a file and a folder with one name
    file(['Pics'], 'a'), file(['pics'], 'b'), // two folders of a Linux server
  )
  assert.deepEqual(p.files.map((f) => [f.path, f.name]), [
    [['d'], 'Report.pdf'], [['d'], 'report (2).pdf'], [['e'], 'report.pdf'], [[], 'plans (2)'], [['Pics'], 'a'], [['pics (2)'], 'b'],
  ])
  assert.deepEqual(p.folders, [['d'], ['e'], ['Plans'], ['Pics'], ['pics (2)']])
})

test('names that become the same by cleaning or shortening are told apart', () => {
  const long = 'q'.repeat(300)
  const p = plan(file([], 'a/b.txt'), file([], 'a\\b.txt'), file([], `${long}AAA.txt`), file([], `${long}BBB.txt`))
  assert.deepEqual(p.files.slice(0, 2).map((f) => f.name), ['a-b.txt', 'a-b (2).txt'])
  assert.notEqual(p.files[2].name, p.files[3].name)
})

test('the same source gives the same plan again', () => {
  const source = [file(['A'], 'x'), file(['a'], 'X'), file(['a'], 'x'), folder(['a'], 'x')]
  assert.deepEqual(buildPlan(source, LARGEST), buildPlan(source, LARGEST))
})
