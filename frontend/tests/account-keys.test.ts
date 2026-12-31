import test from 'node:test'
import assert from 'node:assert/strict'
import { createDecipheriv, createHash, hkdfSync, pbkdf2Sync } from 'node:crypto'
import {
  accountKeyCheck, newAccountKey, openUnderPasskey, openUnderPassword, sealUnderPasskey, sealUnderPassword,
} from '../src/utils/accountKey'
import {
  firstPassword, newPassword, passwordKeys, passwordText, ROUNDS, stretch, UnsafeStretching,
} from '../src/utils/password'
import { newRecoveryKey, openWithRecoveryKey, readRecoveryKey, recoveryProof, sealUnderRecoveryKey } from '../src/utils/recoveryKey'
import examples from '../../backend/internal/auth/testdata/sign-in-keys.json'

// ── Fixed values, made with Node's own crypto ────────────────────────────────
// They pin the formats: a change of a label, a round count or the alphabet
// would leave every stored key and every written-down recovery key useless.
const MASTER = Uint8Array.from([...Array(16).fill(0xff), ...Array(16).fill(0x01)])
const SHOWN = '000G-40R4-0M30-E209-185G-R38E-1W81-24KK'
const PASSWORD = 'Plum&Cedar#2271x ü'
const HOW = { salt: '09'.repeat(32), iterations: 600_000 }
const SIGN_IN_KEY = '95da9e1ef05ef07441e0aeb6ded30b410c247a9907a8585ca1169549abf42627'
const UNDER_PASSWORD = 'k2.CAgICAgICAgICAgIkHqmSXMxE/A271TP+y7rDMOKeA3Pz6F7H7trZ+UbLvHOkaX/QIVGuD3TAJST5bdQ'
const UNDER_RECOVERY_KEY = 'r1.BwcHBwcHBwcHBwcHFOFU9cbyU62I4pziJeRJOJmjOAqMlsWTWW8h4y0ExUfPB0DNKL8+w13Cxw+0GYIX'
const UNDER_PASSKEY = 'BgYGBgYGBgYGBgYGKPfIuJ8MbufR/R7dt8NmRsN0oSfybMqA/EjQ8YyED3z4FIaOeL3GTBuB0nyDhYYw'
const PROOF = '20dc0274dd58b02b046585f07fc53010c3720e263e62b0a94d3aa04ce4e151a7'
const VERIFIER = 'ec6df3f66cf71c078c521e8a4c4e969380fb1ff9539c53729784a4d37d347a57'
const CHECK = '350bf71b7fbd99f682fd0143396c94cf7db366d2e0674f2cb86372f1291f9328'

// The same opening, written out with Node's crypto instead of the app's code.
function nodeOpen(key: Buffer | ArrayBuffer, sealed: string): Buffer {
  const blob = Buffer.from(sealed, 'base64')
  const d = createDecipheriv('aes-256-gcm', Buffer.from(key as ArrayBuffer), blob.subarray(0, 12))
  d.setAuthTag(blob.subarray(-16))
  return Buffer.concat([d.update(blob.subarray(12, -16)), d.final()])
}

// ── Passwords ────────────────────────────────────────────────────────────────

test('browser and server make the same keys of a password', async () => {
  assert.ok(examples.length >= 16)
  for (const e of examples) {
    const { signInKey, sealKey } = await stretch(e.password, { salt: e.salt, iterations: e.rounds })
    assert.equal(signInKey, e.sign_in_key, e.what)
    assert.equal(Buffer.from(sealKey).toString('hex'), e.seal_key, e.what)
  }
  assert.ok(examples.some((e) => e.rounds === ROUNDS))
})

test('the browser refuses a server that asks for weak stretching', async () => {
  for (const how of [
    { salt: HOW.salt, iterations: ROUNDS - 1 }, { salt: HOW.salt, iterations: 1 }, { salt: HOW.salt, iterations: 0 },
    { salt: HOW.salt, iterations: 10_000_001 }, { salt: HOW.salt, iterations: 600_000.5 }, { salt: HOW.salt, iterations: NaN },
    { salt: '', iterations: ROUNDS }, { salt: '09', iterations: ROUNDS }, { salt: 'zz'.repeat(32), iterations: ROUNDS },
  ]) await assert.rejects(passwordKeys(PASSWORD, how), UnsafeStretching, JSON.stringify(how))
})

test('every new password gets a salt of its own, and only its sign-in key is sent', async () => {
  const one = await newPassword(PASSWORD)
  const two = await newPassword(PASSWORD)
  assert.notEqual(one.password.salt, two.password.salt)
  assert.notEqual(one.password.sign_in_key, two.password.sign_in_key)
  assert.match(one.password.salt, /^[0-9a-f]{64}$/)
  assert.equal(one.password.iterations, ROUNDS)
  const secret = pbkdf2Sync(PASSWORD.normalize('NFKC'), Buffer.from(one.password.salt, 'hex'), ROUNDS, 32, 'sha256')
  assert.equal(one.password.sign_in_key, Buffer.from(hkdfSync('sha256', secret, '', 'avikeep/auth/v1', 32)).toString('hex'))
  const sent = JSON.stringify(one.password)
  for (const hidden of [PASSWORD, secret.toString('hex'), secret.toString('base64'), Buffer.from(one.sealKey).toString('hex')]) {
    assert.ok(!sent.includes(hidden))
  }
})

test('a first password is a code, and is read the way people type codes', () => {
  const seen = new Set<string>()
  for (let i = 0; i < 200; i++) {
    const code = firstPassword()
    assert.match(code, /^([0-9A-HJKMNP-TV-Z]{5}-){3}[0-9A-HJKMNP-TV-Z]{5}$/)
    const plain = code.replaceAll('-', '')
    for (const typed of [code, code.toLowerCase(), ` ${plain} `, code.replaceAll('-', ' '), code.replaceAll('0', 'o').replaceAll('1', 'l')]) {
      assert.equal(passwordText(typed), plain, typed)
    }
    seen.add(plain)
  }
  assert.equal(seen.size, 200)
  // Anything else is exactly what was typed.
  for (const typed of ['correct horse battery staple', ' two spaces  ', '7KQ2M-XR4TD-9HFWN', 'uuuuu-uuuuu-uuuuu-uuuuu']) assert.equal(passwordText(typed), typed)
})

// ── The account key ──────────────────────────────────────────────────────────

test('what is stored today opens with these formats', async () => {
  const { signInKey, sealKey } = await passwordKeys(PASSWORD, HOW)
  assert.equal(signInKey, SIGN_IN_KEY)
  assert.deepEqual(await openUnderPassword(UNDER_PASSWORD, sealKey), MASTER)
  assert.deepEqual(await openUnderPasskey(UNDER_PASSKEY, new Uint8Array(32).fill(5)), MASTER)
  const key = readRecoveryKey(SHOWN)
  assert.ok(key)
  assert.deepEqual(await openWithRecoveryKey(UNDER_RECOVERY_KEY, key), MASTER)
  assert.equal(await recoveryProof(key), PROOF)
  assert.equal(await accountKeyCheck(MASTER), CHECK)
  const record = await sealUnderRecoveryKey(MASTER, SHOWN)
  assert.equal(record.recovery_verifier, VERIFIER)
  assert.equal(record.key_check, CHECK)
})

test('a key sealed under a password opens with that password only, and Node agrees', async () => {
  const key = newAccountKey()
  const { password, sealKey } = await newPassword(PASSWORD)
  const sealed = await sealUnderPassword(key, sealKey)
  assert.match(sealed.wrapped_key, /^k2\.[A-Za-z0-9+/]{80}$/)
  const secret = pbkdf2Sync(PASSWORD.normalize('NFKC'), Buffer.from(password.salt, 'hex'), ROUNDS, 32, 'sha256')
  const nodeKey = hkdfSync('sha256', secret, '', 'avikeep/key-seal/v1', 32)
  assert.deepEqual(new Uint8Array(nodeOpen(nodeKey, sealed.wrapped_key.slice(3))), key)
  // Neither another password nor the key that is sent to the server opens it.
  assert.equal(await openUnderPassword(sealed.wrapped_key, (await passwordKeys(PASSWORD + ' ', password)).sealKey), null)
  assert.equal(await openUnderPassword(sealed.wrapped_key, new Uint8Array(Buffer.from(password.sign_in_key, 'hex'))), null)
  assert.equal(sealed.key_check, await accountKeyCheck(key))
  // A format this code does not know is an error, not "wrong password".
  await assert.rejects(openUnderPassword(sealed.wrapped_key.slice(3), sealKey))
})

test('the passkey copy opens with that passkey only', async () => {
  const key = newAccountKey()
  const secret = newAccountKey()
  const wrapped = await sealUnderPasskey(key, secret)
  assert.deepEqual(await openUnderPasskey(wrapped, secret), key)
  assert.equal(await openUnderPasskey(wrapped, newAccountKey()), null)
})

test('a recovery key is 32 clear characters, and no two are the same', async () => {
  const seen = new Set<string>()
  for (let i = 0; i < 200; i++) {
    const shown = newRecoveryKey()
    assert.match(shown, /^([0-9A-HJKMNP-TV-Z]{4}-){7}[0-9A-HJKMNP-TV-Z]{4}$/)
    assert.ok(readRecoveryKey(shown))
    seen.add(shown)
  }
  assert.equal(seen.size, 200)
})

test('a recovery key is read the way people type it', async () => {
  const key = readRecoveryKey(SHOWN)
  for (const typed of [
    SHOWN.toLowerCase(),
    SHOWN.replaceAll('-', ''),
    `  ${SHOWN.replaceAll('-', ' ')}\n`,
    SHOWN.replaceAll('-', '–'), // a word processor's dash
    SHOWN.replaceAll('0', 'O').replaceAll('1', 'l'),
    SHOWN.replaceAll('0', 'o').replaceAll('1', 'I'),
  ]) assert.deepEqual(readRecoveryKey(typed), key, typed)
})

test('a mistyped recovery key is noticed before anything is sent', async () => {
  for (const typed of ['', 'hello', SHOWN.slice(0, -1), SHOWN + '0', SHOWN.replace('G', 'U'), SHOWN.replace('G', '*')]) {
    assert.equal(readRecoveryKey(typed), null, typed)
  }
  // One wrong character anywhere, or two neighbours swapped: the check byte
  // catches every one of them, in every key.
  for (const shown of [SHOWN, ...Array.from({ length: 30 }, newRecoveryKey)]) {
    const plain = shown.replaceAll('-', '')
    for (let i = 0; i < plain.length; i++) {
      for (const ch of '0123456789ABCDEFGHJKMNPQRSTVWXYZ') {
        if (ch !== plain[i]) assert.equal(readRecoveryKey(plain.slice(0, i) + ch + plain.slice(i + 1)), null)
      }
      const swapped = plain.slice(0, i) + (plain[i + 1] ?? '') + plain[i] + plain.slice(i + 2)
      if (swapped !== plain) assert.equal(readRecoveryKey(swapped), null)
    }
  }
})

test('a recovery key opens what was sealed under it, and Node agrees', async () => {
  const master = newAccountKey()
  const shown = newRecoveryKey()
  const record = await sealUnderRecoveryKey(master, shown)
  assert.match(record.recovery_wrapped_key, /^r1\.[A-Za-z0-9+/]{80}$/)
  const key = readRecoveryKey(shown.toLowerCase())
  assert.ok(key)
  assert.deepEqual(await openWithRecoveryKey(record.recovery_wrapped_key, key), master)
  const nodeKey = hkdfSync('sha256', key, '', 'account-recovery/v1/wrap', 32)
  assert.deepEqual(new Uint8Array(nodeOpen(nodeKey, record.recovery_wrapped_key.slice(3))), master)
  // The server compares SHA-256(proof bytes) with the verifier.
  const proof = await recoveryProof(key)
  assert.equal(createHash('sha256').update(Buffer.from(proof, 'hex')).digest('hex'), record.recovery_verifier)

  const other = readRecoveryKey(newRecoveryKey())
  assert.ok(other)
  assert.equal(await openWithRecoveryKey(record.recovery_wrapped_key, other), null)
})

test('nothing that is sent contains the recovery key or the account key', async () => {
  const master = newAccountKey()
  const shown = newRecoveryKey()
  const key = readRecoveryKey(shown)
  assert.ok(key)
  const { password, sealKey } = await newPassword(PASSWORD)
  const sent = JSON.stringify([await sealUnderRecoveryKey(master, shown), await recoveryProof(key), password, await sealUnderPassword(master, sealKey)])
  for (const secret of [
    shown, shown.replaceAll('-', ''), Buffer.from(key).toString('hex'), Buffer.from(key).toString('base64'),
    Buffer.from(master).toString('hex'), Buffer.from(master).toString('base64'), PASSWORD, Buffer.from(sealKey).toString('hex'),
  ]) assert.ok(!sent.includes(secret))
})
