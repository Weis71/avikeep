import test from 'node:test'
import assert from 'node:assert/strict'
import { sent, server, urls, type Answer } from './lib/server'

const {
  changePassword, chooseOwnPassword, NotARecoveryKey, openAfterReset, openWithOldPassword, resetPassword, signIn, switchOffLostTwoFactor,
} = await import('../src/utils/signIn')
const { accountKeyCheck, newAccountKey, openUnderPassword, sealUnderPassword } = await import('../src/utils/accountKey')
const { newPassword, passwordKeys, UnsafeStretching } = await import('../src/utils/password')
const { newRecoveryKey, readRecoveryKey, recoveryProof, sealUnderRecoveryKey } = await import('../src/utils/recoveryKey')
const { refusalOf } = await import('../src/utils/refusal')

const refused = (code: string) => (err: unknown) => refusalOf(err).code === code

const EMAIL = 'lea@example.org'
const PASSWORD = 'Plum&Cedar#2271x'
const NEXT = 'Quince&Harbour#48'
const made = await newPassword(PASSWORD)
const accountKey = newAccountKey()
const check = await accountKeyCheck(accountKey)
const sealed = await sealUnderPassword(accountKey, made.sealKey)
const recoveryKey = newRecoveryKey()
const recovery = await sealUnderRecoveryKey(accountKey, recoveryKey)
const proof = await recoveryProof(readRecoveryKey(recoveryKey)!)
const { salt, iterations, sign_in_key } = made.password

/** The account on its server. `special` answers before it. */
function account(special: Record<string, Answer> = {}) {
  server(({ url, body }) => {
    if (url in special) return special[url]
    switch (url) {
      case '/auth/prelogin': return [200, { salt, iterations }]
      case '/auth/login': return body.sign_in_key === sign_in_key ? [200, { user: { id: 'u1' }, key_check: check, wrapped_key: sealed.wrapped_key }] : [401, { code: 'INVALID_CREDENTIALS' }]
      case '/auth/locked-key': return body.old_key === sign_in_key ? [200, { wrapped_key: sealed.wrapped_key, key_check: check }]
        : body.recovery_proof === proof ? [200, { recovery_wrapped_key: recovery.recovery_wrapped_key, key_check: check }]
          : body.old_key || body.recovery_proof ? [403, { code: 'WRONG_CREDENTIALS' }] : [200, { salt, iterations, key_check: check }]
      case '/auth/recover/key': return body.recovery_proof === proof ? [200, { recovery_wrapped_key: recovery.recovery_wrapped_key }] : [403, { code: 'RECOVERY_REFUSED' }]
      default: return [204]
    }
  })
}

/** Nothing that opens something was in any request. */
function nothingSecretWasSent() {
  const all = JSON.stringify(sent)
  for (const [what, secret] of Object.entries({
    'the password': PASSWORD, 'the new password': NEXT,
    'the recovery key': recoveryKey, 'the recovery key without dashes': recoveryKey.replaceAll('-', ''),
    'the account key': Buffer.from(accountKey).toString('base64'), 'the account key in hex': Buffer.from(accountKey).toString('hex'),
    'the sealing key': Buffer.from(made.sealKey).toString('base64'), 'the sealing key in hex': Buffer.from(made.sealKey).toString('hex'),
  })) assert.ok(!all.toLowerCase().includes(secret.toLowerCase()), `${what} was sent`)
}

/** What a request that sets a password has to hold: the account key, sealed
 *  under that password, and nothing else that opens it. */
async function setsPassword(body: any, typed: string) {
  const { signInKey, sealKey } = await passwordKeys(typed, body.password)
  assert.equal(body.password.sign_in_key, signInKey)
  assert.notEqual(body.password.salt, salt, 'every password gets a salt of its own')
  assert.deepEqual(await openUnderPassword(body.wrapped_key, sealKey), accountKey)
  assert.equal(body.key_check, check)
}

test('signing in shows the server neither the password nor what opens the account key', async () => {
  account()
  const { accountKey: opened, me } = await signIn(EMAIL, PASSWORD, {})
  assert.deepEqual(opened, accountKey)
  assert.ok(!('wrapped_key' in me))
  assert.deepEqual(urls(), ['/auth/prelogin', '/auth/login'])
  nothingSecretWasSent()
  await assert.rejects(signIn(EMAIL, 'something else', {}), refused('INVALID_CREDENTIALS'))
})

test('a server that asks for a weaker stretching gets nothing made of the password', async () => {
  for (const how of [{ salt, iterations: 1 }, { salt, iterations: 599_999 }, { salt: '00', iterations }]) {
    account({ '/auth/prelogin': [200, how] })
    await assert.rejects(signIn(EMAIL, PASSWORD, {}), UnsafeStretching)
    assert.deepEqual(urls(), ['/auth/prelogin'])
  }
})

test('a key that is not the account’s is never used, whatever the server hands out', async () => {
  const other = await sealUnderPassword(newAccountKey(), made.sealKey)
  account({ '/auth/login': [200, { user: { id: 'u1' }, key_check: check, wrapped_key: other.wrapped_key }] })
  assert.equal((await signIn(EMAIL, PASSWORD, {})).accountKey, null)
})

test('a changed password travels with the account key sealed under it, in one request', async () => {
  account()
  await changePassword(EMAIL, accountKey, PASSWORD, NEXT, '123456')
  assert.deepEqual(urls(), ['/auth/prelogin', '/auth/password'])
  assert.equal(sent[1].body.current_key, sign_in_key)
  assert.equal(sent[1].body.code, '123456')
  await setsPassword(sent[1].body, NEXT)
  nothingSecretWasSent()
})

test('a first password is replaced together with a new account key, or the one from before a reset', async () => {
  account()
  assert.equal(await chooseOwnPassword(EMAIL, NEXT, accountKey), accountKey)
  const { body } = sent.at(-1)!
  await setsPassword(body, NEXT)
  assert.ok(!('start_over' in body))
  // Stretched like the given one: the server can refuse to keep the same.
  assert.equal(body.same_key, (await passwordKeys(NEXT, { salt, iterations })).signInKey)

  const fresh = await chooseOwnPassword(EMAIL, NEXT, null, true)
  assert.notDeepEqual(fresh, accountKey)
  assert.equal(sent.at(-1)!.body.start_over, true)
  assert.equal(sent.at(-1)!.body.key_check, await accountKeyCheck(fresh))
  nothingSecretWasSent()
})

test('after an administrator’s reset the old password or the recovery key opens the account key', async () => {
  account()
  assert.deepEqual(await openWithOldPassword(PASSWORD), accountKey)
  assert.deepEqual(await openAfterReset(recoveryKey), accountKey)
  await assert.rejects(openWithOldPassword('something else'), refused('WRONG_CREDENTIALS'))
  await assert.rejects(openAfterReset(newRecoveryKey()), refused('WRONG_CREDENTIALS'))
  nothingSecretWasSent()
})

// ── A forgotten password ─────────────────────────────────────────────────────

test('a new password after a lost one keeps the account key', async () => {
  account()
  await resetPassword(EMAIL, ` ${recoveryKey.toLowerCase()} `, NEXT)
  assert.deepEqual(urls(), ['/auth/recover/key', '/auth/recover/password'])
  await setsPassword(sent[1].body, NEXT)
  nothingSecretWasSent()
})

test('whichever step fails, no password is set', async () => {
  // Mistyped: noticed here, nothing is sent.
  account()
  await assert.rejects(resetPassword(EMAIL, (recoveryKey[0] === '2' ? '3' : '2') + recoveryKey.slice(1), NEXT), NotARecoveryKey)
  assert.deepEqual(urls(), [])

  // Somebody else's key.
  await assert.rejects(resetPassword(EMAIL, newRecoveryKey(), NEXT), refused('RECOVERY_REFUSED'))

  // The sealed key does not arrive, or is one that this recovery key does not open.
  const other = await sealUnderRecoveryKey(newAccountKey(), newRecoveryKey())
  for (const answer of [null, [502], [200, {}], [200, { recovery_wrapped_key: other.recovery_wrapped_key }]] as Answer[]) {
    account({ '/auth/recover/key': answer })
    await assert.rejects(resetPassword(EMAIL, recoveryKey, NEXT))
    assert.deepEqual(urls(), ['/auth/recover/key'])
  }
})

test('a lost phone takes the password and the recovery key in one request', async () => {
  account()
  await assert.rejects(switchOffLostTwoFactor(EMAIL, PASSWORD, recoveryKey.slice(1)), NotARecoveryKey)
  assert.deepEqual(urls(), [])
  await switchOffLostTwoFactor(EMAIL, PASSWORD, recoveryKey)
  assert.deepEqual(urls(), ['/auth/prelogin', '/auth/recover/two-factor'])
  assert.deepEqual(sent[1].body, { email: EMAIL, sign_in_key, recovery_proof: proof })
  nothingSecretWasSent()
})
