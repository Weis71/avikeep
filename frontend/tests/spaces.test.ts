import test from 'node:test'
import assert from 'node:assert/strict'
import { ContentDamagedError, SEGMENT, Sealing, openContent, paddedSize, sealedSize } from '../src/utils/spaces/content'
import { VaultIdentityReplacedError, newSpaceKey, newVaultIdentity, openSpaceKey, openVaultIdentity, sealSpaceKey, type VaultIdentity } from '../src/utils/spaces/keys'
import {
  LogInvalidError, NONE, SpaceLog, digest, isIdentity, parseStatement, sign, stateText, statementText, verify, type Change, type Statement,
} from '../src/utils/spaces/texts'
import { importVaultKey, newVaultKeyBytes } from '../src/utils/vaultCrypto'
import { fromBase64, toBase64 } from '../src/utils/workspace/bytes'
import { openText } from '../src/utils/workspace/envelope'
import v from '../../backend/internal/confidential/testdata/vectors.json'

const SPACE = '0a0b0c0d-0e0f-4a0b-8c0d-0e0f0a0b0c0d'
const id = (n: number) => `${String(n).repeat(8)}-${String(n).repeat(4)}-4${String(n).repeat(3)}-8${String(n).repeat(3)}-${String(n).repeat(12)}`
const refused = (p: Promise<unknown>, why: RegExp) => assert.rejects(p, (err) => err instanceof LogInvalidError && why.test(err.message))

const vaultKey = await importVaultKey(newVaultKeyBytes())
async function person(n: number): Promise<VaultIdentity> {
  return openVaultIdentity(vaultKey, id(n), { ...await newVaultIdentity(vaultKey, id(n)), created_at: '' })
}
const [ann, ben, eve] = await Promise.all([1, 2, 3].map(person))
const add = (p: VaultIdentity, role: 'viewer' | 'editor' | 'manager'): Change => ({ do: 'add', person: p.user, role, kem: p.kem, sig: p.sig })

/** Writes the next statement the way a browser does, or a wrong one. */
async function say(log: SpaceLog, by: VaultIdentity, changes: Change[], wrong: Partial<Statement> = {}): Promise<[string, string]> {
  const newKey = log.epoch === 0 || changes.some((c) => c.do === 'remove')
  const text = statementText({
    space: SPACE, seq: log.seq + 1, previous: log.head, epoch: newKey ? log.epoch + 1 : log.epoch,
    check: newKey ? await digest(`key ${log.epoch + 1}`) : log.check, by: by.user, changes, ...wrong,
  })
  return [text, await sign(by.privateSig, text)]
}
async function started(...others: Change[]): Promise<SpaceLog> {
  const log = new SpaceLog(SPACE)
  await log.add(...await say(log, ann, [add(ann, 'manager'), ...others]))
  return log
}

test('the examples both sides share: statements, state, sealed key, names and content', async () => {
  for (const p of v.people) assert.equal(await isIdentity(p, p.proof), true)
  assert.equal(await isIdentity({ ...v.people[0], user: v.people[1].user }, v.people[0].proof), false, 'somebody else’s keys')
  const log = new SpaceLog(v.space)
  for (const s of v.statements) {
    assert.equal(statementText(parseStatement(s.text)), s.text)
    await log.add(s.text, s.signature)
    assert.equal(log.head, s.digest)
  }
  assert.deepEqual([...log.members].map(([p, m]) => [p, m.role]), [[v.people[0].user, 'manager'], [v.people[1].user, 'editor']])

  const items = new Map(await Promise.all(v.state.items.map(async (i: { id: string; rev: number; meta_enc: string }) => [i.id, { id: i.id, rev: i.rev, hash: await digest(i.meta_enc) }] as const)))
  const state = await stateText({ space: v.space, seq: v.state.seq, log, nameEnc: v.state.name_enc, items: items as never, by: v.people[0].user })
  assert.equal(state, v.state.text)
  assert.equal(await verify(v.people[0].sig, state, v.state.signature), true)

  const ben = v.people[1]
  const privateKEM = await crypto.subtle.importKey('pkcs8', fromBase64(ben.private_kem) as BufferSource, { name: 'ECDH', namedCurve: 'P-256' }, false, ['deriveBits'])
  const key = await openSpaceKey(v.key.sealed, v.space, v.key.epoch, { ...ben, privateKEM } as VaultIdentity)
  assert.equal(toBase64(key.raw), v.key.raw)
  assert.equal(key.check, log.check)
  assert.equal(await openText(key.seal, 'space-name', v.space, v.state.name_enc), 'Löhne 2027')

  const { content } = v
  assert.equal(sealedSize(content.size), content.stored)
  const file = await openContent(new Blob([fromBase64(content.sealed)] as BlobPart[]).stream(), content)
  assert.equal(toBase64(new Uint8Array(await file.arrayBuffer())), content.plain)
})

test('a person’s keys open only in their own Vault, and other public ones are noticed', async () => {
  const wire = { ...await newVaultIdentity(vaultKey, id(4)), created_at: '' }
  assert.equal((await openVaultIdentity(vaultKey, id(4), wire)).kem, wire.public_kem)
  await assert.rejects(openVaultIdentity(vaultKey, id(5), wire), 'another account')
  const others = await newVaultIdentity(vaultKey, id(4))
  await assert.rejects(openVaultIdentity(vaultKey, id(4), { ...wire, public_kem: others.public_kem }), VaultIdentityReplacedError)
  await assert.rejects(openVaultIdentity(vaultKey, id(4), { ...wire, proof: others.proof }), VaultIdentityReplacedError)
})

test('a space’s key opens only for whom it was sealed, in that space and epoch', async () => {
  const key = await newSpaceKey(3)
  const sealed = await sealSpaceKey(key, SPACE, ben)
  assert.equal((await openSpaceKey(sealed, SPACE, 3, ben)).check, key.check)
  await assert.rejects(openSpaceKey(sealed, SPACE, 3, eve), 'another person')
  await assert.rejects(openSpaceKey(sealed, SPACE, 2, ben), 'another epoch')
  await assert.rejects(openSpaceKey(sealed, id(7), 3, ben), 'another space')
})

test('the log follows what managers say', async () => {
  const log = await started(add(ben, 'editor'))
  assert.equal(log.members.get(ben.user)?.role, 'editor')
  await log.add(...await say(log, ann, [add(eve, 'viewer')]))
  assert.equal(log.epoch, 1, 'whoever comes in gets the key there is')
  await log.add(...await say(log, ann, [{ do: 'remove', person: eve.user }]))
  assert.deepEqual([log.seq, log.epoch, log.members.has(eve.user)], [3, 2, false])
  // With other keys the same person comes in again, in one step.
  await log.add(...await say(log, ann, [{ do: 'remove', person: ben.user }, { ...add(eve, 'editor'), person: ben.user } as Change]))
  assert.equal(log.members.get(ben.user)?.sig, eve.sig)
})

test('the log refuses what no manager said, and what is out of order', async () => {
  const log = await started(add(ben, 'editor'))
  await refused(log.add(...await say(log, ben, [add(eve, 'viewer')])), /only a manager/)
  await refused(log.add(...await say(log, ann, [{ do: 'remove', person: ann.user }, add(eve, 'manager')])), /has to stay/)
  await refused(log.add(...await say(log, ann, [{ do: 'role', person: ann.user, role: 'editor' }])), /needs a manager/)
  await refused(log.add(...await say(log, ann, [{ do: 'remove', person: ben.user }], { epoch: 1, check: log.check })), /key has to change/)
  await refused(log.add(...await say(log, ann, [{ do: 'remove', person: ben.user }], { epoch: 3 })), /key has to change/)
  await refused(log.add(...await say(log, ann, [])), /changes nothing/)
  await refused(log.add(...await say(log, ann, [add(ben, 'viewer')])), /changes nothing/)
  await refused(log.add(...await say(log, ann, [add(eve, 'viewer')], { seq: 3 })), /does not follow/)
  await refused(log.add(...await say(log, ann, [add(eve, 'viewer')], { previous: NONE })), /does not follow/)
  await refused(log.add(...await say(log, ann, [add(eve, 'viewer')], { space: id(9) })), /another space/)
  await refused(log.add(...await say(log, ann, [{ ...add(eve, 'viewer'), kem: eve.kem.replace('A', 'B') } as Change])), /not a public key/)
  const [text, signature] = await say(log, ann, [add(eve, 'viewer')])
  await refused(log.add(text.replace(' viewer ', ' manager '), signature), /signature is wrong/)
  await refused(log.add(text, await sign(ben.privateSig, text)), /signature is wrong/)
  for (const other of [`${text}\n`, text.replace('seq 2', 'seq 02'), text.replace('by 1', 'by  1'), text.toUpperCase()]) await refused(log.add(other, signature), /./)
  assert.equal(log.seq, 1, 'nothing of it counted')
  await log.add(text, signature)
})

test('sizes are rounded up, by an eighth at most', () => {
  assert.deepEqual([0, 1, 2, 9, 1000, 1025, 1_000_000].map(paddedSize), [0, 1, 2, 10, 1024, 1088, 1_015_808])
  for (let n = 9; n < 2 ** 41; n = n * 3 + 1) {
    const p = paddedSize(n)
    assert.ok(p >= n && p <= n * 1.125, `${n} → ${p}`)
    assert.equal(paddedSize(p), p)
  }
})

const seal = async (file: Blob) => {
  const s = new Sealing(file)
  const pieces: Blob[] = []
  for (let n = 0; n < s.pieces; n++) pieces.push(await s.next())
  const stored = new Uint8Array(await new Blob(pieces).arrayBuffer())
  assert.equal(stored.length, s.size)
  return { stored, content: { key: s.key, digest: await s.digest(), size: file.size }, s }
}
const opened = async (stored: Uint8Array, content: { key: string; digest: string; size: number }) =>
  new Uint8Array(await (await openContent(new Blob([stored] as BlobPart[]).stream(), content)).arrayBuffer())

test('content comes back byte for byte, whatever its size', async () => {
  const PLAIN = SEGMENT - 16
  for (const size of [0, 1, 777, PLAIN - 1, PLAIN, PLAIN + 1, 9 * PLAIN + 5]) {
    const file = new Uint8Array(size).map((_, i) => (i * 31 + (i >> 8)) & 255)
    const { stored, content, s } = await seal(new Blob([file]))
    assert.deepEqual(await opened(stored, content), file, `${size} bytes`)
    await assert.rejects(s.next(), 'no piece is sealed twice')
  }
})

test('content that was changed, cut, reordered or replaced is not handed out', async () => {
  const file = new Uint8Array(3 * SEGMENT).map((_, i) => i & 255)
  const { stored, content } = await seal(new Blob([file]))
  const damaged = (bytes: Uint8Array, c = content) => assert.rejects(opened(bytes, c), ContentDamagedError)
  const flipped = stored.slice()
  flipped[SEGMENT + 9] ^= 1
  await damaged(flipped)
  await damaged(stored.slice(0, 2 * SEGMENT))
  await damaged(stored.slice(0, stored.length - 1))
  await damaged(new Uint8Array([...stored, 0]))
  const swapped = stored.slice()
  swapped.set(stored.subarray(SEGMENT, 2 * SEGMENT), 0)
  swapped.set(stored.subarray(0, SEGMENT), SEGMENT)
  await damaged(swapped)
  await damaged(stored, { ...content, digest: await digest('another version') })
  await damaged(new Uint8Array(0))
})
