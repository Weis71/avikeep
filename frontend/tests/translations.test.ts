import test from 'node:test'
import assert from 'node:assert/strict'
import { DEFAULT_LANGUAGE, english, loadDictionary, SUPPORTED_LANGUAGES, type TranslationKey } from '../src/i18n'
import { textOf } from '../src/i18n/text'

// That every language has every text is the compiler's job (Dictionary). These
// are the mistakes it cannot see.

const places = (s: string) => [...s.matchAll(/\{\{(\w+)\}\}/g)].map((m) => m[1]).sort()

test('no text is empty, loses a place for a value, or has a brace that means nothing', async () => {
  const keys = Object.keys(english) as TranslationKey[]
  assert.ok(keys.length > 1000)
  for (const { code } of SUPPORTED_LANGUAGES) {
    const dictionary = await loadDictionary(code)
    assert.equal(Object.keys(dictionary).length, keys.length, `${code}: number of texts`)
    for (const key of keys) {
      const text = dictionary[key]
      assert.ok(text.trim().length > 0, `${code}: ${key} is empty`)
      assert.deepEqual(places(text), places(english[key]), `${code}: ${key}, places for values`)
      assert.equal(/[{}]/.exec(text.replace(/\{\{\w+\}\}/g, '')), null, `${code}: ${key} has a stray brace`)
    }
  }
})

test('a text is filled in, and a place without a value stays visible', () => {
  const dictionary = { ...english, 'common.save': 'Save {{n}} of {{all}}' }
  assert.equal(textOf(dictionary, 'common.save', { n: 3 }), 'Save 3 of {{all}}')
  assert.equal(textOf(dictionary, 'common.save'), 'Save {{n}} of {{all}}')
  assert.equal(textOf({} as typeof english, 'common.cancel'), 'Cancel')
  assert.equal(DEFAULT_LANGUAGE, 'en')
})
