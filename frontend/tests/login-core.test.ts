import test from 'node:test'
import assert from 'node:assert/strict'
import { generatePassphrase, generatePassword } from '../src/utils/passwordGen'
import { passwordProblem } from '../src/utils/passwordPolicy'
import { BITS_LEAST, estimateStrength } from '../src/utils/passwordStrength'

const ABOUT = ['sam.lee@example.com', 'Sam Lee']
const bits = (password: string) => estimateStrength(password, ABOUT).bits

test('a password people often choose is refused, however many kinds of characters it has', () => {
  for (const password of [
    'Password1234!', 'P@ssw0rd2026!', 'Welcome2026!!', 'Summer2026!!', 'Sonnenschein1!', 'qwertyuiop12', '123456789012', 'aaaaaaaaaaaaaaaa',
    'abcabcabcabcabc', 'samlee-samlee-1', 'Sam.Lee@example.com1',
  ]) assert.equal(passwordProblem(password, ABOUT), 'error.pwWeak', `${password}: ${bits(password)} bits`)
})

test('a long one is fine without digits or symbols', () => {
  for (const password of ['correct horse battery staple', 'Plum&Cedar#2271x', 'Quince&Harbour#48', 'three blind mice'])
    assert.equal(passwordProblem(password, ABOUT), null, `${password}: ${bits(password)} bits`)
})

test('a short one is refused for its length, before anything else', () => {
  assert.equal(passwordProblem('zq8#Lm2!pX9', ABOUT), 'error.pwMinLength')
  assert.equal(passwordProblem('', ABOUT), 'error.pwMinLength')
})

test('what the generator makes is strong enough', () => {
  for (let i = 0; i < 60; i++) {
    const password = generatePassword({ length: 16, upper: true, lower: true, digits: true, symbols: true })
    assert.equal(passwordProblem(password, ABOUT), null, `${password}: ${bits(password)} bits`)
    const words = generatePassphrase({ words: 5, separator: '-', capitalize: false, includeNumber: false })
    assert.equal(passwordProblem(words, ABOUT), null, `${words}: ${bits(words)} bits`)
  }
})

test('the meter grows with the estimate and is full only for a really strong one', () => {
  const scores = ['', 'sam', 'Password1234!', 'Plum&Cedar#2271x', 'correct horse battery staple of old'].map((p) => estimateStrength(p, ABOUT))
  assert.deepEqual(scores.map((s) => s.score), [...scores.map((s) => s.score)].sort((a, b) => a - b))
  assert.equal(scores[0].score, 0)
  assert.ok(scores[2].bits < BITS_LEAST && scores[3].bits >= BITS_LEAST)
  assert.equal(scores.at(-1)!.score, 4)
})
