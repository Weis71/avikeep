import test from 'node:test'
import assert from 'node:assert/strict'
import { mimeFromName } from '../src/utils/mime'

test('common extensions map to their usual type, whatever the case', () => {
  assert.equal(mimeFromName('notes.txt'), 'text/plain')
  assert.equal(mimeFromName('NOTES.TXT'), 'text/plain')
  assert.equal(mimeFromName('photo.JPG'), 'image/jpeg')
  assert.equal(mimeFromName('clip.mp4'), 'video/mp4')
  assert.equal(mimeFromName('song.mp3'), 'audio/mpeg')
  assert.equal(mimeFromName('report.pdf'), 'application/pdf')
  assert.equal(mimeFromName('data.json'), 'application/json')
  assert.equal(mimeFromName('sheet.xlsx'), 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet')
  assert.equal(mimeFromName('main.py'), 'text/x-python')
})

test('only the last extension counts, and folders in the name do not matter', () => {
  assert.equal(mimeFromName('archive.tar.gz'), 'application/gzip')
  assert.equal(mimeFromName('my.photo.final.png'), 'image/png')
  assert.equal(mimeFromName('v1.2 notes.txt'), 'text/plain')
})

test('no extension, an unknown one, a dot-file and a trailing dot all give no type rather than a guess', () => {
  assert.equal(mimeFromName('README'), '')
  assert.equal(mimeFromName('weird.xyzzy'), '')
  assert.equal(mimeFromName('.gitignore'), '')
  assert.equal(mimeFromName('name.'), '')
  assert.equal(mimeFromName(''), '')
})

test('an ambiguous extension is left unmapped: .ts is TypeScript and also video', () => {
  assert.equal(mimeFromName('clip.ts'), '')
})

test('a hostile name can only ever produce one of the fixed types or nothing', () => {
  for (const name of ['a.<script>', 'x.html\u0000.png', '../../evil.svg/..', 'a.constructor', 'a.__proto__', 'a.toString', 'a.hasOwnProperty']) {
    const got = mimeFromName(name)
    assert.ok(got === '' || /^[a-z]+\/[a-z0-9.+-]+$/.test(got), `${JSON.stringify(name)} -> ${JSON.stringify(got)}`)
  }
  // Prototype keys must not leak function bodies or objects as a "type".
  assert.equal(mimeFromName('a.constructor'), '')
  assert.equal(mimeFromName('a.__proto__'), '')
})
