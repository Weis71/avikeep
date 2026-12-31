import test from 'node:test'
import assert from 'node:assert/strict'
import {
  CAPTCHA_MESSAGE_SOURCE,
  CAPTCHA_RESET_MESSAGE,
  captchaFrameSize,
  captchaFrameUrl,
  readCaptchaMessage,
  turnstileLanguage,
  turnstileTheme,
} from '../src/utils/captchaFrame'

const ORIGIN = 'https://cloud.example.org'
const frame = { name: 'the frame window' }
const msg = (data: unknown, over: Partial<{ origin: string; source: unknown }> = {}) =>
  ({ origin: ORIGIN, source: frame, data, ...over })

test('every app language maps to a language Turnstile knows', () => {
  for (const [app, want] of Object.entries({ en: 'en', fr: 'fr', es: 'es', de: 'de', it: 'it', pt: 'pt-br', ru: 'ru', tr: 'tr' })) {
    assert.equal(turnstileLanguage(app), want)
  }
  assert.equal(turnstileLanguage('xx'), 'auto')
})

test('the widget is compact only where the normal one does not fit', () => {
  assert.equal(captchaFrameSize(300), 'normal')
  assert.equal(captchaFrameSize(420), 'normal')
  assert.equal(captchaFrameSize(299), 'compact')
  assert.equal(captchaFrameSize(0), 'compact')
})

test('Midnight and Dark get the dark widget', () => {
  assert.equal(turnstileTheme('light'), 'light')
  assert.equal(turnstileTheme('dark'), 'dark')
  assert.equal(turnstileTheme('midnight'), 'dark')
})

test('the frame address is on this origin and carries only how to show the widget', () => {
  assert.equal(captchaFrameUrl({ theme: 'dark', size: 'normal', language: 'pt' }), '/api/captcha/frame?theme=dark&size=normal&lang=pt-br')
  assert.equal(captchaFrameUrl({ theme: 'light', size: 'compact', language: 'fr', attempt: 2 }), '/api/captcha/frame?theme=light&size=compact&lang=fr&attempt=2')
})

test('a token is read only from the frame, on this origin, in the frame format', () => {
  const data = { source: CAPTCHA_MESSAGE_SOURCE, type: 'token', token: 'XXXX.DUMMY.TOKEN.XXXX' }
  assert.deepEqual(readCaptchaMessage(msg(data), frame, ORIGIN), { type: 'token', token: 'XXXX.DUMMY.TOKEN.XXXX' })
  // Another origin, another window, no frame yet, or another format: ignored.
  assert.equal(readCaptchaMessage(msg(data, { origin: 'https://evil.example' }), frame, ORIGIN), null)
  assert.equal(readCaptchaMessage(msg(data, { source: { name: 'another window' } }), frame, ORIGIN), null)
  assert.equal(readCaptchaMessage(msg(data), null, ORIGIN), null)
  assert.equal(readCaptchaMessage(msg({ ...data, source: 'something-else' }), frame, ORIGIN), null)
  assert.equal(readCaptchaMessage(msg('a string'), frame, ORIGIN), null)
  assert.equal(readCaptchaMessage(msg(null), frame, ORIGIN), null)
  // An empty, non-string or oversized token is not a token.
  assert.equal(readCaptchaMessage(msg({ ...data, token: '' }), frame, ORIGIN), null)
  assert.equal(readCaptchaMessage(msg({ ...data, token: 42 }), frame, ORIGIN), null)
  assert.equal(readCaptchaMessage(msg({ ...data, token: 'x'.repeat(2049) }), frame, ORIGIN), null)
  assert.notEqual(readCaptchaMessage(msg({ ...data, token: 'x'.repeat(2048) }), frame, ORIGIN), null)
})

test('the other frame messages', () => {
  const m = (type: string, extra: object = {}) => readCaptchaMessage(msg({ source: CAPTCHA_MESSAGE_SOURCE, type, ...extra }), frame, ORIGIN)
  assert.deepEqual(m('ready'), { type: 'ready' })
  assert.deepEqual(m('expired'), { type: 'expired' })
  assert.deepEqual(m('error', { code: '110200' }), { type: 'error', code: '110200' })
  assert.deepEqual(m('error'), { type: 'error', code: 'unknown' })
  assert.equal((m('error', { code: 'x'.repeat(500) }) as { code: string }).code.length, 64)
  assert.equal(m('reset'), null) // only the page sends "reset"
  assert.equal(m('anything'), null)
})

test('the reset message is the one frame.js listens for', () => {
  assert.deepEqual(CAPTCHA_RESET_MESSAGE, { source: 'avikeep-captcha', type: 'reset' })
})
