import test from 'node:test'
import assert from 'node:assert/strict'
import { fileName, folderName, NAME_MOST, NameSet, splitPath } from '../src/services/import/names'

const letters = (s: string) => [...s].length
/** Half a character (one of the two parts an emoji has). */
const broken = (s: string) => /\p{Surrogate}/u.test(s)

test('names become what the server stores', () => {
  assert.equal(fileName('  report.pdf  '), 'report.pdf')
  assert.equal(fileName('a/b\\c.txt'), 'a-b-c.txt')
  assert.equal(fileName('bad\u0000na\u0007me\u0085.txt'), 'badname.txt')
  assert.equal(fileName('tab\there\n.txt'), 'tabhere.txt')
  assert.equal(folderName(' Photos / 2024 '), 'Photos - 2024')
  // An accent as a character of its own becomes part of the letter.
  assert.equal(fileName('re\u0301sume\u0301.txt'), 'r\u00e9sum\u00e9.txt')
  // "invoice[turn the direction]fdp.exe" would be shown as "invoiceexe.pdf".
  assert.equal(fileName('invoice\u202efdp.exe'), 'invoicefdp.exe')
  assert.equal(fileName('line\u2028end\u2069.md'), 'lineend.md')
  assert.equal(fileName('half \ud83d.txt'), 'half \ufffd.txt')
})

test('what is no name at all gets one', () => {
  for (const raw of ['', '   ', '.', '..', '\u0001']) {
    assert.equal(fileName(raw), 'file')
    assert.equal(folderName(raw), 'folder')
  }
  assert.equal(folderName('...'), '...', 'three dots are a name like any other')
  assert.equal(fileName('.gitignore'), '.gitignore')
})

test('a long name keeps its ending and is never cut inside a character', () => {
  for (const base of ['x', 'ж', '会', '😀']) {
    const file = fileName(base.repeat(400) + '.pdf')
    assert.equal(letters(file), NAME_MOST)
    assert.ok(file.endsWith('.pdf'))
    assert.ok(!broken(file))
    const folder = folderName(base.repeat(400))
    assert.equal(letters(folder), NAME_MOST)
    assert.ok(!broken(folder))
  }
  assert.equal(fileName('y'.repeat(NAME_MOST - 4) + '.txt').length, NAME_MOST, 'one that fits exactly stays')
  // What stands behind the last dot is too long for an ending.
  assert.equal(letters(fileName('a.' + 'z'.repeat(300))), NAME_MOST)
})

test('taken names get a number like the server gives one', () => {
  const s = new NameSet()
  assert.equal(s.claim('report.pdf', 'file'), 'report.pdf')
  assert.equal(s.claim('report.pdf', 'file'), 'report (2).pdf')
  assert.equal(s.claim('REPORT.PDF', 'file'), 'REPORT (3).PDF', 'capital letters make no difference')
  assert.equal(s.claim('notes', 'file'), 'notes')
  assert.equal(s.claim('notes', 'file'), 'notes (2)')
  assert.equal(s.claim('.env', 'file'), '.env')
  assert.equal(s.claim('.env', 'file'), '.env (2)', 'a dot in front begins no ending')
  assert.equal(s.claim('v1.2', 'folder'), 'v1.2')
  assert.equal(s.claim('v1.2', 'folder'), 'v1.2 (2)', 'a folder has no ending')
  assert.equal(s.claim('report (2).pdf', 'folder'), 'report (2).pdf (2)', 'files and folders share the names')
})

test('a number still fits behind the longest name', () => {
  const s = new NameSet()
  const name = fileName('q'.repeat(400) + '.txt')
  assert.equal(s.claim(name, 'file'), name)
  const second = s.claim(name, 'file')
  assert.ok(second.endsWith('q (2).txt'), second.slice(-12))
  assert.equal(letters(second), NAME_MOST)
  const third = s.claim(name, 'file')
  assert.ok(third.endsWith('q (3).txt'))
  assert.equal(letters(third), NAME_MOST)
})

test('paths of a ZIP file, with either slash, never leave their folder', () => {
  assert.deepEqual(splitPath('a/b/c.txt'), ['a', 'b', 'c.txt'])
  assert.deepEqual(splitPath('a\\b\\c.txt'), ['a', 'b', 'c.txt'])
  assert.deepEqual(splitPath('/abs/path.txt'), ['abs', 'path.txt'])
  assert.deepEqual(splitPath('./a//b/./c'), ['a', 'b', 'c'])
  assert.deepEqual(splitPath(''), [])
  assert.deepEqual(splitPath('a/..b/c..'), ['a', '..b', 'c..'], 'dots inside a name are harmless')
  assert.equal(splitPath('a/../../etc/passwd'), null)
  assert.equal(splitPath('..\\x'), null)
})
