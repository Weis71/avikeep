import test from 'node:test'
import assert from 'node:assert/strict'
import { cookies, events, sent, server } from './lib/server'

const { authApi, itemsApi, registerReauthPrompt, socketAddress, spacesApi, twoFactorApi } = await import('../src/api')
const { refusalOf } = await import('../src/utils/refusal')
const { rememberSignOutReason, signOutReason } = await import('../src/utils/signOutReason')

const refused = (code: string) => (err: unknown) => refusalOf(err).code === code

test('what changes something carries the session’s second token, what only reads does not', async () => {
  server(() => [200, {}])
  cookies.text = 'other=1; avikeep_csrf=token-2; avikeep_csrf_old=x'
  await authApi.setName('Zoë')
  await authApi.sessions()
  assert.equal(sent[0].headers['X-CSRF-Token'], 'token-2')
  assert.equal(sent[1].headers['X-CSRF-Token'], undefined)
})

test('what the app asks by itself says so, what a person does never', async () => {
  server(() => [200, {}])
  await authApi.me()
  await authApi.stillHere()
  await spacesApi.list()
  assert.deepEqual(sent.map((r) => r.headers['X-Background']), ['1', undefined, undefined])
})

test('any request can find out that the session, the Vault or the way in is over', async () => {
  for (const [status, code, event] of [
    [401, 'SIGNED_OUT', 'avikeep:signed-out ended'],
    [401, 'SESSION_TIMEOUT', 'avikeep:signed-out idle'],
    [403, 'ACCOUNT_DISABLED', 'avikeep:signed-out suspended'],
    [503, 'MAINTENANCE_MODE', 'avikeep:held-back'],
    [403, 'NETWORK_BLOCKED', 'avikeep:held-back'],
    [403, 'TWO_FACTOR_REQUIRED', 'avikeep:held-back'],
    [423, 'VAULT_LOCKED', 'avikeep:vault-locked'],
  ] as const) {
    server(() => [status, { code }])
    await assert.rejects(spacesApi.list(), refused(code))
    assert.deepEqual(events, [event])
  }
  // Other refusals and a missing answer say nothing about them.
  for (const answer of [[404, { code: 'NOT_FOUND' }], [500, {}], [503, { code: 'UNAVAILABLE' }], null] as const) {
    server(() => answer)
    await assert.rejects(spacesApi.list())
    assert.deepEqual(events, [])
  }
})

test('the sign-in page learns why the last session ended, until it is told otherwise', () => {
  assert.equal(signOutReason(), null)
  for (const reason of ['idle', 'suspended', 'ended'] as const) {
    rememberSignOutReason(reason)
    assert.equal(signOutReason(), reason)
  }
  rememberSignOutReason(null)
  assert.equal(signOutReason(), null)
})

test('the live connection is as secure as the page', () => {
  assert.equal(socketAddress('/ws'), 'wss://cloud.example.com/api/ws')
})

// ── A server with its hands full ─────────────────────────────────────────────

test('a request the server had no room for goes out again, unchanged', async () => {
  let turn = 0
  server(() => ++turn < 3 ? [503, { code: 'BUSY' }, { 'retry-after': '0.01' }] : [200, {}])
  await itemsApi.rename('f1', 'Plan.pdf')
  assert.equal(sent.length, 3)
  assert.deepEqual(sent[2].body, sent[0].body)
  assert.deepEqual(events, [])
})

test('but not for ever', async () => {
  server(() => [503, { code: 'BUSY' }, { 'retry-after': '0.01' }])
  await assert.rejects(itemsApi.rename('f1', 'Plan.pdf'), refused('BUSY'))
  assert.equal(sent.length, 5)
})

// ── "Confirm it's you" ───────────────────────────────────────────────────────

/** A server that wants the password again, until `confirmed` is set. */
function guarded(codeRequired = false) {
  const state = { confirmed: false }
  server(() => state.confirmed ? [200, {}] : [403, { code: 'REAUTH_REQUIRED', code_required: codeRequired }])
  return state
}

test('a change the server wants confirmed goes out again, once and unchanged, after the person confirmed', async () => {
  const state = guarded(true)
  const asked: boolean[] = []
  const stop = registerReauthPrompt(async (codeRequired) => {
    asked.push(codeRequired)
    state.confirmed = true
    return { confirmed: true }
  })
  await authApi.startEmailChange('zoë@example.org')
  stop()
  assert.deepEqual(asked, [true], 'asked once, and told that a code is needed')
  assert.equal(sent.length, 2)
  assert.deepEqual(sent[1], sent[0])
})

test('changes refused at the same time share one question', async () => {
  const state = guarded()
  let asked = 0
  const stop = registerReauthPrompt(async () => {
    asked++
    await new Promise((r) => { setTimeout(r, 20) })
    state.confirmed = true
    return { confirmed: true }
  })
  await Promise.all([twoFactorApi.disable(), authApi.startEmailChange('a@example.org')])
  stop()
  assert.equal(asked, 1)
  assert.equal(sent.length, 4)
})

test('closing the window leaves everything as it was, and says so', async () => {
  guarded()
  const stop = registerReauthPrompt(async () => ({ confirmed: false, message: 'Cancelled.' }))
  await assert.rejects(twoFactorApi.disable(), (err) => refusalOf(err).code === 'REAUTH_CANCELLED' && refusalOf(err).message === 'Cancelled.')
  stop()
  assert.equal(sent.length, 1, 'the refused request is not repeated')
})

test('a server that still refuses after the answer is not asked for ever', async () => {
  guarded()
  let asked = 0
  const stop = registerReauthPrompt(async () => { asked++; return { confirmed: true } })
  await assert.rejects(twoFactorApi.disable(), refused('REAUTH_REQUIRED'))
  stop()
  assert.equal(asked, 1)
  assert.equal(sent.length, 2)
})
