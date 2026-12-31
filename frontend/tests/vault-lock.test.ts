import test from 'node:test'
import assert from 'node:assert/strict'
import {
  VAULT_KEY_WRAP_BYTES, decryptVaultFolder, decryptVaultItem, deriveAccountWrapKey, encryptVaultFolder, encryptVaultItem,
  fromBase64, importVaultKey, newVaultKeyBytes, toBase64, unwrapVaultKeyBytes, wrapVaultKey,
} from '../src/utils/vaultCrypto'
import {
  NEW_PIN_MIN, PIN_ITERATIONS, derivePinBits, newPinMaterial, newPinProblem, pinMaterialOpens, pinProof,
  pinWrapKey, sanitizePin,
} from '../src/utils/vaultPin'
import {
  IdleClock, formatCountdown, heartbeatEvery, isFresh, unlockOutcomeOf, weakensLock,
} from '../src/utils/vaultLockRules'

const enc = new TextEncoder()
const USER = '6b0a39a4-5d0c-4c7b-9a51-1f1f2b7f3a10'
const OTHER_USER = '0f6c3a2e-8e1b-4d3c-b1a0-2c9d8e7f6a55'

async function rejects(p: Promise<unknown>, what: string): Promise<void> {
  await assert.rejects(p, undefined, what)
}

test('PIN input rules: digits only, new PINs need 6 to 12 digits and a match', () => {
  assert.equal(sanitizePin('12a3-45 6789012345'), '123456789012')
  assert.equal(sanitizePin('12345678901', 8), '12345678')
  assert.equal(NEW_PIN_MIN, 6)
  assert.equal(newPinProblem('12345', '12345'), 'tooShort')
  assert.equal(newPinProblem('1234567890123', '1234567890123'), 'tooShort')
  assert.equal(newPinProblem('482913', '482914'), 'mismatch')
  assert.equal(newPinProblem('482913', '482913'), null)
  for (const pin of ['000000', '123456', '7654321', '567890', '246802', '121212', '123123', '112233', '99887766']) assert.equal(newPinProblem(pin, pin), 'easy', pin)
  for (const pin of ['730492', '123457', '112358', '70315942']) assert.equal(newPinProblem(pin, pin), null, pin)
})

test('PIN proof: same PIN, salt and account give the same proof; anything else changes it', async () => {
  const salt = crypto.getRandomValues(new Uint8Array(32))
  const bits = await derivePinBits('482913', salt, 1000)
  assert.equal(bits.length, 32)
  const proof = toBase64(await pinProof(bits, USER))
  assert.equal(toBase64(await pinProof(await derivePinBits('482913', salt, 1000), USER)), proof, 'deterministic')
  assert.notEqual(toBase64(await pinProof(await derivePinBits('482914', salt, 1000), USER)), proof, 'another PIN')
  assert.notEqual(toBase64(await pinProof(await derivePinBits('482913', crypto.getRandomValues(new Uint8Array(32)), 1000), USER)), proof, 'another salt')
  assert.notEqual(toBase64(await pinProof(bits, OTHER_USER)), proof, 'another account')
  assert.notEqual(toBase64(bits), proof, 'the proof is not the PIN bits themselves')
})

test('new PIN material: 600 000 rounds, opens only with the right PIN, share and account', async () => {
  const vkRaw = newVaultKeyBytes()
  const m = await newPinMaterial('70315942', USER, vkRaw)
  assert.equal(m.pin.iterations, PIN_ITERATIONS)
  assert.equal(PIN_ITERATIONS, 600_000)
  assert.equal(fromBase64(m.pin.salt).length, 32) // the server takes no other
  assert.equal(fromBase64(m.pin.share).length, 32)
  assert.equal(fromBase64(m.pin.proof).length, 32)
  assert.equal(fromBase64(m.keyPinWrap).length, VAULT_KEY_WRAP_BYTES)

  assert.equal(await pinMaterialOpens('70315942', USER, m, vkRaw), true)
  assert.equal(await pinMaterialOpens('70315943', USER, m, vkRaw), false, 'wrong PIN')
  assert.equal(await pinMaterialOpens('70315942', OTHER_USER, m, vkRaw), false, 'another account')
  const otherShare = { ...m, pin: { ...m.pin, share: toBase64(crypto.getRandomValues(new Uint8Array(32))) } }
  assert.equal(await pinMaterialOpens('70315942', USER, otherShare, vkRaw), false, 'without the server\'s share')
  const flipped = fromBase64(m.keyPinWrap)
  flipped[20] ^= 1
  assert.equal(await pinMaterialOpens('70315942', USER, { ...m, keyPinWrap: toBase64(flipped) }, vkRaw), false, 'a changed key copy')
  assert.equal(await pinMaterialOpens('70315942', USER, m, newVaultKeyBytes()), false, 'another vault key')
})

// ── Items and folders are bound to their row ─────────────────────────────────

test('an item opens only as itself: another id, type or account fails', async () => {
  const vk = await importVaultKey(newVaultKeyBytes())
  const a = '11111111-1111-4111-8111-111111111111'
  const b = '22222222-2222-4222-8222-222222222222'
  const blobA = await encryptVaultItem(vk, USER, a, 'login', { name: 'Bank', password: 'p4ss' })
  const blobB = await encryptVaultItem(vk, USER, b, 'login', { name: 'Mail', password: 'other' })
  assert.deepEqual(await decryptVaultItem(vk, USER, a, 'login', blobA), { name: 'Bank', password: 'p4ss' })
  await rejects(decryptVaultItem(vk, USER, b, 'login', blobA), 'A\'s data in B\'s row (a swap)')
  await rejects(decryptVaultItem(vk, USER, a, 'login', blobB), 'B\'s data in A\'s row (a swap)')
  await rejects(decryptVaultItem(vk, USER, a, 'note', blobA), 'relabelled type')
  await rejects(decryptVaultItem(vk, OTHER_USER, a, 'login', blobA), 'moved to another account')
  await rejects(decryptVaultItem(await importVaultKey(newVaultKeyBytes()), USER, a, 'login', blobA), 'another vault key')
  const cut = fromBase64(blobA)
  cut[cut.length - 1] ^= 1
  await rejects(decryptVaultItem(vk, USER, a, 'login', toBase64(cut)), 'a changed byte')
})

test('a folder name opens only in its own folder, and never as an item', async () => {
  const vk = await importVaultKey(newVaultKeyBytes())
  const f = '33333333-3333-4333-8333-333333333333'
  const blob = await encryptVaultFolder(vk, USER, f, { name: 'Work', icon: 'briefcase' })
  assert.deepEqual(await decryptVaultFolder(vk, USER, f, blob), { name: 'Work', icon: 'briefcase' })
  await rejects(decryptVaultFolder(vk, USER, '44444444-4444-4444-8444-444444444444', blob), 'another folder')
  await rejects(decryptVaultItem(vk, USER, f, 'note', blob), 'read as an item')
})

test('the Vault Key\'s copies: each opens only as its own kind and account', async () => {
  const raw = newVaultKeyBytes()
  const accountKey = crypto.getRandomValues(new Uint8Array(32))
  const acct = await deriveAccountWrapKey(accountKey, USER)
  const wrap = await wrapVaultKey(acct, raw, 'account', USER)
  assert.deepEqual(await unwrapVaultKeyBytes(await deriveAccountWrapKey(accountKey, USER), wrap, 'account', USER), raw)
  await rejects(unwrapVaultKeyBytes(acct, wrap, 'pin', USER), 'an account copy used as the PIN copy')
  await rejects(unwrapVaultKeyBytes(await deriveAccountWrapKey(accountKey, OTHER_USER), wrap, 'account', OTHER_USER), 'another account')
  await rejects(unwrapVaultKeyBytes(await deriveAccountWrapKey(crypto.getRandomValues(new Uint8Array(32)), USER), wrap, 'account', USER), 'another account key')
  await rejects(unwrapVaultKeyBytes(acct, toBase64(fromBase64(wrap).subarray(0, 59)), 'account', USER), 'truncated copy')
  // The key the page keeps cannot be read back out.
  const vk = await importVaultKey(raw)
  assert.equal(vk.extractable, false)
  await rejects(crypto.subtle.exportKey('raw', vk), 'export of the Vault Key')
})

test('idle clock: locks after the limit without activity; activity pushes it back', () => {
  const c = new IdleClock(60_000, 15_000, 0)
  assert.equal(c.expired(59_999), false)
  assert.equal(c.expired(60_000), true)
  c.activity(50_000)
  assert.equal(c.expired(100_000), false)
  assert.equal(c.expired(110_000), true)
  c.activity(10_000) // an older timestamp never moves the clock back
  assert.equal(c.expired(110_000), true)
})

test('idle clock: a heartbeat only after activity, at most once per interval', () => {
  const c = new IdleClock(300_000, 60_000, 0)
  assert.equal(c.beatDue(120_000), false, 'no activity: no heartbeat, the server may end it')
  c.activity(130_000)
  assert.equal(c.beatDue(130_000), true)
  assert.equal(c.beatDue(131_000), false, 'just sent')
  c.activity(140_000)
  assert.equal(c.beatDue(150_000), false, 'interval not over')
  assert.equal(c.beatDue(190_000), true)
  assert.equal(c.beatDue(260_000), false, 'nothing new since')
  assert.equal(heartbeatEvery(1), 15_000)
  assert.equal(heartbeatEvery(5), 60_000)
  assert.equal(heartbeatEvery(30), 60_000)
})

test('lock rules: freshness, weakening, countdowns', () => {
  assert.equal(isFresh({ freshUntil: 1000 }, 999), true)
  assert.equal(isFresh({ freshUntil: 1000 }, 1000), false)
  assert.equal(weakensLock({ autolockMinutes: 5, lockOnHide: true }, { autolockMinutes: 15, lockOnHide: true }), true)
  assert.equal(weakensLock({ autolockMinutes: 5, lockOnHide: true }, { autolockMinutes: 5, lockOnHide: false }), true)
  assert.equal(weakensLock({ autolockMinutes: 5, lockOnHide: false }, { autolockMinutes: 1, lockOnHide: true }), false)
  assert.equal(formatCountdown(0), '0:00')
  assert.equal(formatCountdown(59.2), '1:00')
  assert.equal(formatCountdown(61), '1:01')
  assert.equal(formatCountdown(960), '16:00')
})

test('unlock answers are read the way the server words them', () => {
  const r = (status: number, data: object, headers: Record<string, string> = {}) => ({ response: { status, data, headers } })
  assert.deepEqual(unlockOutcomeOf(r(403, { code: 'WRONG_PIN', attempts_left: 4, retry_after_seconds: 60, disabled: false })), { kind: 'wrong', attemptsLeft: 4, retryAfter: 60, disabled: false })
  assert.deepEqual(unlockOutcomeOf(r(403, { code: 'WRONG_PIN', attempts_left: 0, retry_after_seconds: 0, disabled: true })), { kind: 'wrong', attemptsLeft: 0, retryAfter: 0, disabled: true })
  assert.deepEqual(unlockOutcomeOf(r(429, { code: 'PIN_RESTING', retry_after_seconds: 240 })), { kind: 'resting', retryAfter: 240 })
  assert.deepEqual(unlockOutcomeOf(r(423, { code: 'PIN_DISABLED' })), { kind: 'disabled' })
  assert.deepEqual(unlockOutcomeOf(r(400, { code: 'CODE_REQUIRED' })), { kind: 'codeRequired' })
  assert.deepEqual(unlockOutcomeOf(r(409, { code: 'TOTP_ALREADY_USED' })), { kind: 'codeUsed' })
  assert.deepEqual(unlockOutcomeOf(r(409, { code: 'PIN_UNAVAILABLE' })), { kind: 'pinUnavailable' })
  assert.deepEqual(unlockOutcomeOf(r(429, { code: 'RATE_LIMITED' }, { 'retry-after': '3' })), { kind: 'busy', retryAfter: 3 })
  assert.deepEqual(unlockOutcomeOf(r(503, { code: 'UNAVAILABLE' })), { kind: 'failed' })
  assert.deepEqual(unlockOutcomeOf(new Error('network')), { kind: 'failed' })
})
