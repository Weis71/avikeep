import test from 'node:test'
import assert from 'node:assert/strict'
import {
  checkManifest, ledgerFolder, ledgerFromWire, ledgerItem, manifestBody, manifestKeys, manifestProof, parseManifestBody,
  sha256Hex, withFolder, withItem, withoutFolder, withoutItem, type Ledger, type StoredManifest,
} from '../src/utils/vaultManifest'

const USER = '6f1c2b3a-0000-4000-8000-000000000001'
const A = 'aaaaaaaa-0000-4000-8000-000000000001'
const B = 'bbbbbbbb-0000-4000-8000-000000000002'
const F = '11111111-1111-4111-8111-111111111111'

const toB64 = (b: ArrayBuffer) => Buffer.from(b).toString('base64')

async function keys() {
  const pair = await crypto.subtle.generateKey({ name: 'ECDSA', namedCurve: 'P-256' }, true, ['sign', 'verify'])
  const publicSig = toB64(await crypto.subtle.exportKey('spki', pair.publicKey))
  return manifestKeys({ privateSig: pair.privateKey, publicSig })
}

// A vault as the server lists it: two items (one in a folder, a favourite), one folder.
const wire = () => ({
  items: [
    { id: B, item_type: 'note', folder_id: F, favorite: true, data: 'ciphertext-b' },
    { id: A, item_type: 'login', folder_id: null, favorite: false, data: 'ciphertext-a' },
  ],
  folders: [{ id: F, name_enc: 'folder-name' }],
})

// Signs `ledger` as this page would, and returns what the server then stores.
async function stored(ledger: Ledger, sign: CryptoKey): Promise<StoredManifest> {
  const body = manifestBody(USER, ledger.seq, ledger.items.values(), ledger.folders.values())
  const proof = await manifestProof(USER, ledger, sign)
  const [seq, root, sig] = proof.split('.')
  assert.equal(Number(seq), ledger.seq)
  assert.equal(root, await sha256Hex(body))
  return { seq: ledger.seq, body, sig }
}

test('the manifest text matches the server’s (shared vector with db/vault_manifest_test.go)', async () => {
  const w = wire()
  const ledger = await ledgerFromWire(7, w.items, w.folders)
  const body = manifestBody(USER, 7, ledger.items.values(), ledger.folders.values())
  assert.equal(body, [
    'avikeep-vault-manifest v1',
    `user ${USER}`,
    'seq 7',
    `item ${A} login - 0 c24667b8eb6fe835ff32fe16d6c2eb38853c511b8135acb7e871ab063325fae9`,
    `item ${B} note ${F} 1 8d69e5d115bf0397cdb7b97e077c4d664c054d17159ee6305159fbcf4d7f9c27`,
    `folder ${F} fc6328cfa91ca7759e34499d88882ed188605646766a23694230011cf39c4552`,
  ].join('\n'))
  assert.equal(await sha256Hex(body), '71e2fad84ec7c797c55fc6e454c5bc5e010b7167ae78ca3a6eab797e5e5b9e63')
  const parsed = parseManifestBody(body)
  assert.ok(parsed)
  assert.equal(parsed.seq, 7)
  assert.deepEqual(parsed.items, ledger.items)
  assert.deepEqual(parsed.folders, ledger.folders)
  assert.equal(parseManifestBody(body + '\nsomething else'), null)
  assert.equal(parseManifestBody(body.replace('seq 7', 'seq 0')), null)
})

test('an untouched vault checks clean; a vault never signed asks to be signed', async () => {
  const k = await keys()
  const w = wire()
  const live = await ledgerFromWire(3, w.items, w.folders)
  const s = await stored(live, k.sign)
  assert.equal(await checkManifest({ userId: USER, verifyKey: k.verify, stored: s, live, lastSeen: 3 }), null)
  assert.equal(await checkManifest({ userId: USER, verifyKey: k.verify, stored: s, live, lastSeen: 1 }), null)
  // No manifest yet, on a device that never saw one: nothing to check.
  assert.equal(await checkManifest({ userId: USER, verifyKey: k.verify, stored: null, live, lastSeen: 0 }), null)
})

test('changes made outside the Vault are named', async () => {
  const k = await keys()
  const w = wire()
  const signed = await ledgerFromWire(5, w.items, w.folders)
  const s = await stored(signed, k.sign)
  const check = (items: typeof w.items, folders = w.folders) =>
    ledgerFromWire(5, items, folders).then((live) => checkManifest({ userId: USER, verifyKey: k.verify, stored: s, live, lastSeen: 5 }))

  // An older copy of an item put back (it still decrypts: same id and type).
  let r = await check([{ ...w.items[0], data: 'older-ciphertext-b' }, w.items[1]])
  assert.deepEqual(r, { problem: 'contents', changed: [B], missing: [], extra: [], folders: 0 })
  // A favourite flipped; an item moved out of its folder.
  r = await check([{ ...w.items[0], favorite: false }, w.items[1]])
  assert.deepEqual(r?.changed, [B])
  r = await check([{ ...w.items[0], folder_id: null }, w.items[1]])
  assert.deepEqual(r?.changed, [B])
  // A row deleted; a deleted row put back.
  r = await check([w.items[1]])
  assert.deepEqual(r, { problem: 'contents', changed: [], missing: [B], extra: [], folders: 0 })
  const ghost = 'cccccccc-0000-4000-8000-000000000003'
  r = await check([...w.items, { id: ghost, item_type: 'login', folder_id: null, favorite: false, data: 'deleted-long-ago' }])
  assert.deepEqual(r, { problem: 'contents', changed: [], missing: [], extra: [ghost], folders: 0 })
  // Folders: renamed (new ciphertext), deleted, added.
  r = await check(w.items, [{ id: F, name_enc: 'another-name' }])
  assert.equal(r?.folders, 1)
  r = await check(w.items, [...w.folders, { id: 'dddddddd-0000-4000-8000-000000000004', name_enc: 'x' }])
  assert.equal(r?.folders, 1)
})

test('a forged or swapped manifest fails its signature', async () => {
  const k = await keys()
  const w = wire()
  const live = await ledgerFromWire(4, w.items, w.folders)
  const s = await stored(live, k.sign)
  const check = (st: StoredManifest, userId = USER) => checkManifest({ userId, verifyKey: k.verify, stored: st, live, lastSeen: 4 })

  // The body edited to match tampered rows.
  const edited = s.body.replace(' 1 8d69', ' 0 8d69')
  assert.notEqual(edited, s.body)
  assert.equal((await check({ ...s, body: edited }))?.problem, 'signature')
  // Signed by another key (the server's own).
  const other = await keys()
  assert.equal((await check(await stored(live, other.sign)))?.problem, 'signature')
  // Another account's manifest; a number that disagrees with the signed one; garbage.
  assert.equal((await check(s, 'ffffffff-0000-4000-8000-00000000000f'))?.problem, 'signature')
  assert.equal((await check({ ...s, seq: 9 }))?.problem, 'signature')
  assert.equal((await check({ ...s, sig: '!!!' }))?.problem, 'signature')
})

test('a rollback below what this device saw is caught, even when consistent', async () => {
  const k = await keys()
  const w = wire()
  const old = await ledgerFromWire(2, w.items, w.folders)
  const s = await stored(old, k.sign)
  const r = await checkManifest({ userId: USER, verifyKey: k.verify, stored: s, live: old, lastSeen: 6 })
  assert.deepEqual(r, { problem: 'rollback', changed: [], missing: [], extra: [], folders: 0 })
  // The manifest removed on a device that had seen one.
  const gone = await checkManifest({ userId: USER, verifyKey: k.verify, stored: null, live: old, lastSeen: 6 })
  assert.equal(gone?.problem, 'rollback')
})

test('the published key must be the sealed key’s pair', async () => {
  const mine = await crypto.subtle.generateKey({ name: 'ECDSA', namedCurve: 'P-256' }, false, ['sign', 'verify'])
  const theirs = await crypto.subtle.generateKey({ name: 'ECDSA', namedCurve: 'P-256' }, true, ['sign', 'verify'])
  const swapped = toB64(await crypto.subtle.exportKey('spki', theirs.publicKey))
  await assert.rejects(manifestKeys({ privateSig: mine.privateKey, publicSig: swapped }))
})

test('ledger changes match what the database does', async () => {
  const w = wire()
  let l = await ledgerFromWire(1, w.items, w.folders)
  l = withoutFolder(l, F) // ON DELETE SET NULL
  assert.equal(l.items.get(B)?.folder, null)
  assert.equal(l.folders.size, 0)
  l = withFolder(l, await ledgerFolder(F.toUpperCase(), 'n'))
  assert.ok(l.folders.has(F))
  l = withItem(l, await ledgerItem(A, 'login', F, true, 'new'))
  assert.deepEqual(l.items.get(A), { id: A, type: 'login', folder: F, favorite: true, hash: await sha256Hex('new') })
  l = withoutItem(l, A.toUpperCase())
  assert.equal(l.items.has(A), false)
})
