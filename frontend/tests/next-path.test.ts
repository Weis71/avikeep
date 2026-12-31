import test from 'node:test'
import assert from 'node:assert/strict'
import { nextParam, safeNextPath } from '../src/utils/nextPath'

test('after signing in, a same-site path in ?next= is where you land', () => {
  assert.equal(safeNextPath('?next=%2Fi%2Fabc123'), '/i/abc123')
  assert.equal(safeNextPath('?next=/administration/links?state=pending'), '/administration/links?state=pending')
  assert.equal(safeNextPath('?lang=fr&next=/settings'), '/settings')
})

test('no or empty ?next= lands on the home page', () => {
  assert.equal(safeNextPath(''), '/')
  assert.equal(safeNextPath('?next='), '/')
  assert.equal(safeNextPath('?other=/x'), '/')
})

test('anything that could leave the site is refused (no open redirect)', () => {
  for (const evil of [
    '?next=//evil.example',
    '?next=%2F%2Fevil.example',
    '?next=/%5Cevil.example', // "/\evil.example": browsers read it as //evil.example
    '?next=https://evil.example',
    '?next=javascript:alert(1)',
    '?next=evil.example',
    '?next=/%09/evil.example', // browsers drop the tab: "//evil.example"
    '?next=/%0a/evil.example',
    '?next=%0d//evil.example',
  ]) {
    assert.equal(safeNextPath(evil), '/', evil)
  }
})

test('signed out on a page, the way back keeps where one was, and no words', () => {
  const thing = '#0f8fad5b-d9cb-469f-a165-70867728950e'
  const back = (pathname: string, search = '', hash = '') => safeNextPath(nextParam({ pathname, search, hash }))
  assert.equal(nextParam({ pathname: '/', search: '', hash: '' }), '')
  assert.equal(back('/settings', '?section=security'), '/settings?section=security')
  assert.equal(back('/files/abc', '', thing), `/files/abc${thing}`)
  assert.equal(back('/files/search', '', '#salary list'), '/files/search')
  assert.equal(back('/vault', '', '#bank'), '/vault')
})
