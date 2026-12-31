// The keys of the Workspace, against a server that may lie: what is sealed for
// whom, whose signature counts, and what happens when keys are not the ones
// seen before (src/utils/workspace).
import { server, sent } from './lib/server'
import type { Answer, Sent } from './lib/server'
import { beforeEach, test } from 'node:test'
import assert from 'node:assert/strict'

const { epochOf, open, openText, seal, sealText } = await import('../src/utils/workspace/envelope')
const { WorkspaceKeyring, deriveWorkspaceKey } = await import('../src/utils/workspace/keyring')
const { IdentityReplacedError, ensureIdentity } = await import('../src/utils/workspace/identity')
const { KnownKeys } = await import('../src/utils/workspace/pins')
const { fingerprintOf, safetyNumberOf } = await import('../src/utils/workspace/fingerprint')
const { loadSharedDocuments } = await import('../src/utils/workspace/shared')
const { changeGrantRole, meet, rotateDocumentKey, shareDocument, whoStays } = await import('../src/utils/workspace/rotate')
const { InvitationLinkError, claimInvitation, inviteToDocument } = await import('../src/utils/workspace/invite')
const { ROLE_EDITOR, ROLE_VIEWER, createGrant } = await import('../src/utils/workspace/grant')
const { refusalOf } = await import('../src/utils/refusal')

type Json = Record<string, any>
type Identity = Awaited<ReturnType<typeof ensureIdentity>>
type Keyring = InstanceType<typeof WorkspaceKeyring>

const id = () => crypto.randomUUID()
const random = (n = 32) => crypto.getRandomValues(new Uint8Array(n))
const refuse = (status: number, code: string, more: Json = {}): Answer => [status, { code, ...more }]

/** What a server stores of the Workspace, for several accounts; `as` is who is asking. */
class World {
  as = ''
  names = new Map<string, string>()
  identities = new Map<string, Json>()
  pins = new Map<string, Map<string, string>>()
  docs = new Map<string, Json>()
  invitations = new Map<string, Json>()
  /** Asked first: an answer here replaces the usual one. */
  meddle: (r: Sent) => Answer | undefined = () => undefined

  answer = (r: Sent): Answer => {
    const meddled = this.meddle(r)
    if (meddled !== undefined) return meddled
    const url = r.url.split('?')[0]
    const [, area, a, b, c, d] = url.split('/')
    const call = `${r.method} ${area}`
    if (call === 'get identity' && a === 'keys') return this.identities.has(this.as) ? [200, this.identities.get(this.as)] : refuse(404, 'NO_IDENTITY')
    if (call === 'post identity') {
      if (!this.identities.has(this.as)) this.identities.set(this.as, { alg: 1, created_at: '2026-12-27T10:00:00Z', ...r.body })
      return [200, this.identities.get(this.as)]
    }
    const pins = this.pins.get(this.as) ?? new Map<string, string>()
    if (call === 'get identity' && a === 'pins') return [200, { pins: [...pins].map(([person_id, pinned_enc]) => ({ person_id, pinned_enc })) }]
    if (call === 'put identity') {
      this.pins.set(this.as, pins.set(b, r.body.pinned_enc))
      return [204]
    }
    if (call === 'get identity' && a === 'lookup') {
      const person = r.params?.account_id as string
      const keys = this.identities.get(person)
      return keys ? [200, { user_id: person, ...keys }] : refuse(404, 'NO_RECIPIENT')
    }
    if (call === 'get invitations') {
      const i = this.invitations.get(a)!
      const by = this.identities.get(i.inviter_id)!
      return [200, { ...i, inviter_public_kem: by.public_kem, inviter_public_sig: by.public_sig }]
    }
    if (call === 'post invitations') {
      const i = this.invitations.get(a)!
      const doc = this.docs.get(i.document_id)!
      doc.grants.set(this.as, { epoch: i.epoch, role: i.role, sender_id: this.as, ...r.body })
      return [200, { document_id: i.document_id }]
    }
    if (call === 'get workspace' && a === 'keys') {
      return [200, { keys: [...this.docs].filter(([, doc]) => doc.owner === this.as).flatMap(([document_id, doc]) => doc.keys.map((k: Json) => ({ document_id, alg: 1, ...k }))) }]
    }
    if (area !== 'workspace' || a !== 'documents') throw new Error(`the test's server does not know ${r.method} ${url}`)
    if (r.method === 'post' && !b) {
      this.docs.set(r.body.id, {
        owner: this.as, title_enc: r.body.title_enc, content: r.body.content, revision: 1,
        keys: [{ epoch: 0, wrapped_cek: r.body.wrapped_cek }], grants: new Map(),
      })
      return [201, { id: r.body.id }]
    }
    const doc = this.docs.get(b)!
    const newest = doc.keys.at(-1).epoch
    if (c === 'content') return [200, { content: doc.content, revision: doc.revision }]
    if (c === 'rotate') {
      if (r.body.epoch !== newest + 1) return refuse(409, 'EPOCH_STALE')
      if (r.body.revision !== doc.revision) return refuse(409, 'REVISION_CONFLICT', { server_revision: doc.revision })
      doc.keys.push({ epoch: r.body.epoch, wrapped_cek: r.body.wrapped_cek })
      Object.assign(doc, { title_enc: r.body.title_enc, content: r.body.content, revision: doc.revision + 1 })
      doc.grants = new Map(r.body.grants.map((g: Json) => [g.recipient_id, { epoch: r.body.epoch, sender_id: this.as, ...g }]))
      return [200, { epoch: r.body.epoch, revision: doc.revision }]
    }
    if (c === 'grants' || c === 'invitations') {
      if (r.body.epoch !== newest) return refuse(409, 'EPOCH_STALE')
      if (c === 'invitations') this.invitations.set(r.body.id, { ...r.body, document_id: b, inviter_id: this.as })
      else doc.grants.set(d ?? r.body.recipient_id, { sender_id: this.as, ...r.body })
      return [200, {}]
    }
    throw new Error(`the test's server does not know ${r.method} ${url}`)
  }

  /** GET /workspace/shared for one person. */
  shared(person: string): any[] {
    return [...this.docs].filter(([, doc]) => doc.grants.has(person)).map(([document_id, doc]) => {
      const g = doc.grants.get(person)
      const sender = this.identities.get(g.sender_id)!
      return {
        grant: { alg: 1, principal_type: 1, created_at: '2026-12-27T10:00:00Z', accepted_at: null, ...g, document_id, recipient_id: person },
        kind: 'document', title_enc: doc.title_enc, size_bytes: 10, updated_at: '2026-12-27T10:00:00Z',
        owner_id: doc.owner, owner_email: `${this.names.get(doc.owner)}@example.com`, owner_name: this.names.get(doc.owner),
        sender_public_kem: sender.public_kem, sender_public_sig: sender.public_sig, edit_mode: 'e2ee',
      }
    })
  }
}

interface Person { id: string; key: Uint8Array; me: Identity; ring: Keyring; known: InstanceType<typeof KnownKeys> }

let w: World
beforeEach(() => {
  w = new World()
  server(w.answer)
  localStorage.clear()
})

/** Somebody with an account, on a browser of their own. */
async function person(name: string): Promise<Person> {
  const p = { id: id(), key: random() }
  w.names.set(p.id, name)
  return visit(p)
}

/** The same account once more, with everything loaded from the server. */
async function visit({ id: who, key }: { id: string; key: Uint8Array }): Promise<Person> {
  w.as = who
  const [me, known] = [await ensureIdentity(key, who), await KnownKeys.load(key)]
  const ring = new WorkspaceKeyring(await deriveWorkspaceKey(key))
  await ring.adoptKeys((w.answer({ method: 'get', url: '/workspace/keys', headers: {}, body: {} }) as [number, any])[1].keys)
  return { id: who, key, me, ring, known }
}

const byPerson = <T>(p: Person, run: () => Promise<T>): Promise<T> => { w.as = p.id; return run() }

async function document(p: Person, title = 'Plan', body: unknown = { text: 'one' }): Promise<string> {
  const doc = id()
  const wrapped_cek = await p.ring.mintDocumentKey(doc)
  w.docs.set(doc, {
    owner: p.id, title_enc: await p.ring.encryptTitle(doc, title), content: await p.ring.encryptBody(doc, body), revision: 1,
    keys: [{ epoch: 0, wrapped_cek }], grants: new Map(),
  })
  return doc
}

const share = (from: Person, doc: string, to: Person, role = ROLE_VIEWER) => byPerson(from, async () => {
  await from.known.check(to.id, to.me)
  await shareDocument(doc, from.ring, from.me, from.id, { id: to.id, role, publicKEM: to.me.publicKEM })
})
const received = (p: Person) => byPerson(p, () => loadSharedDocuments(p.me, p.known, p.ring, w.shared(p.id)))
const access = (doc: string) => [...w.docs.get(doc)!.grants].map(([recipient_id, g]: [string, Json]) =>
  ({ recipient_id, recipient_name: w.names.get(recipient_id) ?? '', recipient_email: '', role: g.role, epoch: g.epoch, created_at: '' }))
const read = (p: Person, doc: string) => p.ring.decryptBody<Json>(doc, w.docs.get(doc)!.content)

// ── The envelope ────────────────────────────────────────────────────────────

test('a sealed value opens only as what it is, where it belongs', async () => {
  const key = await crypto.subtle.generateKey({ name: 'AES-GCM', length: 256 }, false, ['encrypt', 'decrypt']) as CryptoKey
  const [row, other] = [id(), id()]
  const blob = await sealText(key, 'title', row, 513, 'Größe — 12')
  assert.equal(epochOf(blob), 513)
  assert.equal(await openText(key, 'title', row, blob), 'Größe — 12')
  await assert.rejects(openText(key, 'body', row, blob))
  await assert.rejects(openText(key, 'title', other, blob))

  const bytes = Buffer.from(blob.slice(2), 'base64')
  const changed = (at: number) => { const b = Buffer.from(bytes); b[at] ^= 1; return `2.${b.toString('base64')}` }
  for (const at of [0, 1, 2, 3, 20, bytes.length - 1]) await assert.rejects(openText(key, 'title', row, changed(at)), `byte ${at}`)
  for (const wrong of ['', 'abc', blob.slice(2), '1.' + blob.slice(2), blob.slice(0, 20)]) await assert.rejects(async () => open(key, 'title', row, wrong), wrong)
  for (const epoch of [-1, 1.5, 0x8000]) await assert.rejects(seal(key, 'title', row, epoch, random()), /out of range/)
})

// ── The keyring ─────────────────────────────────────────────────────────────

test('a key change that failed leaves the document under the key the server knows', async () => {
  const mia = await person('mia')
  const doc = await document(mia)
  const next = await mia.ring.nextKey(doc)
  assert.equal(next.epoch, 1)
  assert.equal(epochOf(await next.sealBody('{}')), 1)
  assert.equal(epochOf(await mia.ring.encryptBody(doc, {})), 0)
  assert.equal(mia.ring.isNewest(doc, next.wrapped), false)
  next.use()
  assert.equal(epochOf(await mia.ring.encryptBody(doc, {})), 1)
  assert.deepEqual(await read(mia, doc), { text: 'one' }) // the key before still reads
  await assert.rejects(mia.ring.mintDocumentKey(doc))
})

test('one key that does not open costs one document', async () => {
  const mia = await person('mia')
  const [good, bad] = [await document(mia), await document(mia)]
  w.docs.get(bad)!.keys[0].wrapped_cek = w.docs.get(good)!.keys[0].wrapped_cek
  const again = await visit(mia)
  assert.deepEqual(await read(again, good), { text: 'one' })
  assert.equal(again.ring.hasKey(bad), false)
  await assert.rejects(read(again, bad), /no key/)
  await assert.rejects(again.ring.encryptTitle(bad, 'x'), /no key/)
})

test('tags and folder names are the owner\'s, and unreadable tags are none', async () => {
  const mia = await person('mia')
  const doc = await document(mia)
  const tags = await mia.ring.encryptTags(doc, ['Q3', 'Bilanz'])
  assert.equal(epochOf(tags), 0)
  assert.deepEqual(await mia.ring.decryptTags(doc, tags), ['Q3', 'Bilanz'])
  assert.deepEqual(await mia.ring.decryptTags(id(), tags), [])
  assert.deepEqual(await mia.ring.decryptTags(doc, null), [])
  const folder = id()
  assert.equal(await mia.ring.decryptFolderName(folder, await mia.ring.encryptFolderName(folder, 'Steuer')), 'Steuer')
})

// ── One's own keys ──────────────────────────────────────────────────────────

test('an account makes its keys once, and only when it has none', async () => {
  const mia = await person('mia')
  const again = await visit(mia)
  assert.equal(again.me.publicKEM, mia.me.publicKEM)
  assert.equal(sent.filter((r) => r.method === 'post' && r.url === '/identity/keys').length, 1)

  const tom = { id: id(), key: random() }
  w.as = tom.id
  for (const answer of [null, refuse(503, 'UNAVAILABLE'), refuse(500, 'SERVER_ERROR'), refuse(404, 'NOT_FOUND')]) {
    w.meddle = (r) => (r.url === '/identity/keys' && r.method === 'get' ? answer : undefined)
    await assert.rejects(ensureIdentity(tom.key, tom.id))
  }
  assert.equal(w.identities.has(tom.id), false)
})

test('two tabs that make keys at once end up with the same ones', async () => {
  const p = { id: id(), key: random() }
  w.as = p.id
  let first = true
  w.meddle = (r) => (r.url === '/identity/keys' && r.method === 'get' && first ? refuse(404, 'NO_IDENTITY') : undefined)
  const [a, b] = await Promise.all([ensureIdentity(p.key, p.id), ensureIdentity(p.key, p.id)])
  first = false
  assert.equal(a.publicKEM, b.publicKEM)
  assert.equal((await ensureIdentity(p.key, p.id)).publicSig, a.publicSig)
})

test('a server that lists other keys for oneself is caught', async () => {
  const [mia, eve] = [await person('mia'), await person('eve')]
  const mine = w.identities.get(mia.id)!
  const hers = w.identities.get(eve.id)!
  for (const swapped of [{ ...mine, public_kem: hers.public_kem }, { ...mine, public_sig: hers.public_sig }]) {
    w.identities.set(mia.id, swapped)
    await assert.rejects(visit(mia), IdentityReplacedError)
  }
  w.identities.set(mia.id, { ...hers }) // the whole bundle of somebody else does not open
  await assert.rejects(visit(mia))
  w.identities.set(mia.id, { ...mine, alg: 2 })
  await assert.rejects(visit(mia), /unknown algorithm/)
})

test('both people see the same safety number, and others see another one', async () => {
  const [mia, tom, eve] = [await person('mia'), await person('tom'), await person('eve')]
  const number = await safetyNumberOf(mia.me, tom.me)
  assert.match(number, /^([0-9A-F]{4} ){7}[0-9A-F]{4}$/)
  assert.equal(await safetyNumberOf(tom.me, mia.me), number)
  assert.notEqual(await safetyNumberOf(eve.me, mia.me), number)
  assert.notEqual(await safetyNumberOf(mia.me, { publicKEM: tom.me.publicKEM, publicSig: eve.me.publicSig }), number)
  assert.notEqual(await fingerprintOf(mia.me), await fingerprintOf(tom.me))
})

// ── Remembering the keys of others ──────────────────────────────────────────

test('other keys than noted stop, until somebody accepts them', async () => {
  const [tom, eve] = [await person('tom'), await person('eve')]
  let mia = await person('mia')
  assert.deepEqual(await mia.known.check(tom.id, tom.me), { status: 'new' })
  assert.deepEqual(await mia.known.check(tom.id, tom.me), { status: 'known' })
  const changed = await mia.known.check(tom.id, eve.me)
  assert.equal(changed.status, 'changed')
  assert.equal(changed.status === 'changed' && changed.before?.publicSig, tom.me.publicSig)

  mia = await visit(mia)
  assert.equal(mia.known.of(tom.id)?.publicKEM, tom.me.publicKEM)
  assert.equal((await mia.known.check(tom.id, eve.me)).status, 'changed')
  await mia.known.accept(tom.id, eve.me)
  assert.deepEqual(await mia.known.check(tom.id, eve.me), { status: 'known' })
  assert.equal((await mia.known.check(tom.id, tom.me)).status, 'changed') // the old ones do not come back
})

test('a server that loses a note cannot present somebody as new', async () => {
  const [tom, eve] = [await person('tom'), await person('eve')]
  let mia = await person('mia')
  await mia.known.check(tom.id, tom.me)
  w.pins.clear()
  mia = await visit(mia)
  assert.deepEqual(await mia.known.check(tom.id, eve.me), { status: 'changed', before: null })
  assert.deepEqual(await mia.known.check(tom.id, tom.me), { status: 'known' })
  assert.equal(w.pins.get(mia.id)?.size, 1) // and it is noted again
})

test('a note that does not open is no first contact', async () => {
  const [tom, eve] = [await person('tom'), await person('eve')]
  let mia = await person('mia')
  await mia.known.check(tom.id, tom.me)
  await mia.known.check(eve.id, eve.me)
  const notes = w.pins.get(mia.id)!
  notes.set(tom.id, notes.get(eve.id)!) // the note about eve, as the one about tom
  mia = await visit(mia)
  assert.equal(mia.known.of(tom.id), undefined)
  assert.equal((await mia.known.check(tom.id, eve.me)).status, 'changed')
  assert.equal((await mia.known.check(tom.id, tom.me)).status, 'known') // this browser remembers

  notes.set(tom.id, notes.get(eve.id)!)
  localStorage.clear()
  mia = await visit(mia)
  assert.deepEqual(await mia.known.check(tom.id, tom.me), { status: 'changed', before: null })
})

test('a false note made on another device is noticed here, a deliberate one is not questioned', async () => {
  const [tom, eve] = [await person('tom'), await person('eve')]
  const here = await person('mia')
  await here.known.check(tom.id, tom.me)
  const remembered = localStorage.getItem('avikeep-seen-keys')!

  // Another device, to which the server shows no note, and eve's keys as tom's.
  const real = w.pins.get(here.id)!
  w.pins.delete(here.id)
  localStorage.clear()
  const there = await visit(here)
  assert.equal((await there.known.check(tom.id, eve.me)).status, 'new')

  localStorage.setItem('avikeep-seen-keys', remembered)
  assert.deepEqual(await (await visit(here)).known.check(tom.id, eve.me), { status: 'changed', before: null })

  // On the other device tom's new keys were compared and accepted.
  w.pins.set(here.id, real)
  localStorage.clear()
  await (await visit(here)).known.accept(tom.id, eve.me)
  localStorage.setItem('avikeep-seen-keys', remembered)
  assert.equal((await (await visit(here)).known.check(tom.id, eve.me)).status, 'known')
})

test('keys accepted after the note was lost are accepted on every device', async () => {
  const [tom, eve] = [await person('tom'), await person('eve')]
  const mia = await person('mia')
  await mia.known.check(tom.id, tom.me)
  w.pins.clear()
  const again = await visit(mia)
  assert.deepEqual(await again.known.check(tom.id, eve.me), { status: 'changed', before: null })
  const remembered = localStorage.getItem('avikeep-seen-keys')! // as another device has it, too
  await again.known.accept(tom.id, eve.me)
  localStorage.setItem('avikeep-seen-keys', remembered)
  assert.equal((await (await visit(mia)).known.check(tom.id, eve.me)).status, 'known')
})

test('a note that could not be stored is no obstacle and is made up for', async () => {
  const tom = await person('tom')
  let mia = await person('mia')
  w.meddle = (r) => (r.method === 'put' ? refuse(503, 'UNAVAILABLE') : undefined)
  assert.equal((await mia.known.check(tom.id, tom.me)).status, 'new')
  await assert.rejects(mia.known.accept(tom.id, tom.me)) // somebody decided: they have to know it failed
  w.meddle = () => undefined
  mia = await visit(mia)
  assert.equal((await mia.known.check(tom.id, tom.me)).status, 'known')
  assert.equal(w.pins.get(mia.id)?.size, 1)
})

test('without storage in the browser the notes alone do', async () => {
  const [tom, eve] = [await person('tom'), await person('eve')]
  const kept = globalThis.localStorage
  Object.defineProperty(globalThis, 'localStorage', { configurable: true, get: () => { throw new Error('blocked') } })
  try {
    let mia = await person('mia')
    assert.equal((await mia.known.check(tom.id, tom.me)).status, 'new')
    mia = await visit(mia)
    assert.equal((await mia.known.check(tom.id, tom.me)).status, 'known')
    assert.equal((await mia.known.check(tom.id, eve.me)).status, 'changed')
  } finally {
    Object.defineProperty(globalThis, 'localStorage', { configurable: true, writable: true, value: kept })
  }
})

// ── Sharing ─────────────────────────────────────────────────────────────────

test('what is shared opens for the person it is for, with the sender known from then on', async () => {
  const [mia, tom, eve] = [await person('mia'), await person('tom'), await person('eve')]
  const [plan, budget] = [await document(mia, 'Plan'), await document(mia, 'Budget')]
  await share(mia, plan, tom)
  await share(mia, budget, tom, ROLE_EDITOR)
  const first = await received(tom)
  assert.deepEqual(first.map((d) => [d.title, d.role, d.trust, d.readable, d.senderName]), [
    ['Plan', ROLE_VIEWER, 'first-seen', true, 'mia'], ['Budget', ROLE_EDITOR, 'first-seen', true, 'mia'],
  ])
  assert.equal(first[0].safetyNumber, await safetyNumberOf(mia.me, tom.me))
  assert.deepEqual(await read(tom, plan), { text: 'one' })
  assert.deepEqual((await received(tom)).map((d) => d.trust), ['known', 'known'])
  await assert.rejects(tom.ring.exportContentKey(plan), /not the owner/)

  // Handed to somebody else it opens nothing.
  w.docs.get(plan)!.grants.set(eve.id, w.docs.get(plan)!.grants.get(tom.id))
  assert.deepEqual((await received(eve)).map((d) => [d.title, d.trust, d.readable]), [['', 'unverified', false]])
})

test('a share that was changed, or signed by somebody else, stays closed and hides nothing', async () => {
  const [mia, tom, eve] = [await person('mia'), await person('tom'), await person('eve')]
  const [plan, budget] = [await document(mia, 'Plan'), await document(mia, 'Budget')]
  await share(mia, plan, tom)
  await share(mia, budget, tom)
  const grants = w.docs.get(plan)!.grants
  const good = grants.get(tom.id)
  const other = w.docs.get(budget)!.grants.get(tom.id)
  for (const [what, wrong] of Object.entries({
    role: { ...good, role: ROLE_EDITOR },
    epoch: { ...good, epoch: 1 },
    'key of another document': { ...good, wrapped_cek: other.wrapped_cek },
    'whole share of another document': other,
    signature: { ...good, signature: other.signature },
    'no key at all': { ...good, wrapped_cek: 'g1.' },
    'no base64': { ...good, ephemeral_pub: '?' },
    'signed by somebody who is not the owner': { ...good, sender_id: eve.id },
    'pretending it came through a link': { ...good, sender_id: tom.id },
  })) {
    grants.set(tom.id, wrong)
    const list = await received(tom)
    assert.deepEqual(list.map((d) => [d.title, d.trust, d.readable]), [['', 'unverified', false], ['Budget', list[1].trust, true]], what)
    assert.notEqual(list[1].trust, 'unverified', what)
  }
  grants.set(tom.id, good)
  assert.equal((await received(tom))[0].title, 'Plan')
})

test('nobody but the owner can share a document, however well it is signed', async () => {
  const [mia, tom, eve] = [await person('mia'), await person('tom'), await person('eve')]
  const plan = await document(mia, 'Plan')
  const forged = async (sender: string, signs: Person) => {
    const m = await createGrant(
      { documentId: plan, epoch: 0, senderId: sender, recipientId: tom.id, role: ROLE_EDITOR, principalType: 1 },
      random(), tom.me.publicKEM, signs.me.privateSig, { allowSelfIssued: true },
    )
    return { epoch: 0, role: ROLE_EDITOR, sender_id: sender, ephemeral_pub: m.ephemeralPub, wrapped_cek: m.wrappedCEK, signature: m.signature }
  }
  const closed = async () => assert.deepEqual((await received(tom)).map((d) => [d.trust, d.readable]), [['unverified', false]])
  const grants = w.docs.get(plan)!.grants
  // eve shares mia's document, under a key of her own, as herself.
  grants.set(tom.id, await forged(eve.id, eve))
  await closed()
  // The same as if tom had used a link, with a server that names eve's keys as his.
  grants.set(tom.id, await forged(tom.id, eve))
  w.identities.set(tom.id, w.identities.get(eve.id)!)
  await closed()
})

test('a sender with other keys than before stays closed until they are accepted', async () => {
  const [mia, tom, eve] = [await person('mia'), await person('tom'), await person('eve')]
  const plan = await document(mia, 'Plan')
  await share(mia, plan, tom)
  await received(tom)

  // The server signs as mia with keys of its own, and names them as hers.
  const real = w.identities.get(mia.id)!
  w.identities.set(mia.id, w.identities.get(eve.id)!)
  const [doc] = await received(tom)
  assert.deepEqual([doc.trust, doc.readable, doc.title], ['changed', false, ''])
  assert.equal(doc.change?.before?.publicSig, mia.me.publicSig)
  assert.equal(doc.change?.offered.publicSig, eve.me.publicSig)
  assert.equal(doc.safetyNumber, await safetyNumberOf(tom.me, eve.me))

  // mia really has new keys: tom compared the number, and accepts them.
  await byPerson(tom, () => tom.known.accept(mia.id, doc.change!.offered))
  w.identities.set(mia.id, real)
  assert.equal((await received(tom))[0].trust, 'changed')
})

// ── A new key ───────────────────────────────────────────────────────────────

test('whoever loses access does not get what is written later', async () => {
  const [mia, tom, eve] = [await person('mia'), await person('tom'), await person('eve')]
  const plan = await document(mia, 'Plan')
  await share(mia, plan, tom, ROLE_EDITOR)
  await share(mia, plan, eve)
  await received(eve)
  await byPerson(mia, async () => {
    const { stay, unknown } = whoStays(mia.known, access(plan), eve.id)
    assert.deepEqual([stay.map((p) => [p.id, p.role]), unknown], [[[tom.id, ROLE_EDITOR]], []])
    assert.deepEqual(await rotateDocumentKey({ id: plan, title: 'Plan' }, mia.ring, mia.me, mia.id, stay), { epoch: 1 })
  })
  assert.deepEqual(await read(mia, plan), { text: 'one' })
  assert.equal((await received(tom))[0].title, 'Plan')
  assert.deepEqual(await read(tom, plan), { text: 'one' })
  assert.deepEqual(await received(eve), [])
  await assert.rejects(read(eve, plan), /no key 1/)

  // Nobody left: the key changes all the same.
  await byPerson(mia, () => rotateDocumentKey({ id: plan, title: 'Plan' }, mia.ring, mia.me, mia.id, []))
  await assert.rejects(read(tom, plan), /no key 2/)
  assert.deepEqual(await read(await visit(mia), plan), { text: 'one' })
})

test('somebody saves while the key changes: their text stays', async () => {
  const mia = await person('mia')
  const plan = await document(mia)
  const newer = await mia.ring.encryptBody(plan, { text: 'two' })
  let saves = 0
  w.meddle = (r) => {
    if (r.url.endsWith('/rotate') && saves++ === 0) Object.assign(w.docs.get(plan)!, { content: newer, revision: 2 })
    return undefined
  }
  await rotateDocumentKey({ id: plan, title: 'Plan' }, mia.ring, mia.me, mia.id, [])
  assert.deepEqual(await read(mia, plan), { text: 'two' })
  assert.equal(saves, 2)

  w.meddle = (r) => (r.url.endsWith('/rotate') ? refuse(409, 'REVISION_CONFLICT') : undefined)
  await assert.rejects(rotateDocumentKey({ id: plan, title: 'Plan' }, mia.ring, mia.me, mia.id, []), (e) => refusalOf(e).code === 'REVISION_CONFLICT')
  assert.equal(epochOf(await mia.ring.encryptBody(plan, {})), 1)
})

test('a key change whose answer was lost counts when the server has it, and only then', async () => {
  const mia = await person('mia')
  const plan = await document(mia)
  w.meddle = (r) => {
    if (!r.url.endsWith('/rotate')) return undefined
    w.meddle = () => undefined
    w.answer(r)
    return null
  }
  assert.deepEqual(await rotateDocumentKey({ id: plan, title: 'Plan' }, mia.ring, mia.me, mia.id, []), { epoch: 1 })
  assert.deepEqual(await read(mia, plan), { text: 'one' })

  for (const answer of [null, refuse(502, ''), refuse(500, 'SERVER_ERROR')]) {
    w.meddle = (r) => (r.url.endsWith('/rotate') ? answer : undefined)
    await assert.rejects(rotateDocumentKey({ id: plan, title: 'Plan' }, mia.ring, mia.me, mia.id, []))
    assert.equal(epochOf(await mia.ring.encryptBody(plan, {})), 1)
  }
})

test('sharing right after another device changed the key takes the new one', async () => {
  const [mia, tom] = [await person('mia'), await person('tom')]
  const plan = await document(mia)
  const elsewhere = await visit(mia)
  await byPerson(mia, () => rotateDocumentKey({ id: plan, title: 'Plan' }, elsewhere.ring, elsewhere.me, mia.id, []))
  await share(mia, plan, tom)
  assert.equal(w.docs.get(plan)!.grants.get(tom.id).epoch, 1)
  await byPerson(mia, () => changeGrantRole(plan, mia.ring, mia.me, mia.id, { id: tom.id, role: ROLE_EDITOR, publicKEM: tom.me.publicKEM }))
  assert.deepEqual((await received(tom)).map((d) => [d.role, d.readable]), [[ROLE_EDITOR, true]])
})

// ── Invitation links ────────────────────────────────────────────────────────

test('an invitation link opens the document, and depends on nothing afterwards', async () => {
  const mia = await person('mia')
  const plan = await document(mia, 'Plan')
  const link = new URL(await byPerson(mia, () => inviteToDocument(plan, mia.ring, mia.me, mia.id, 'new@example.com', ROLE_EDITOR)))
  const invitation = link.pathname.split('/')[2]
  assert.equal(link.origin, 'https://cloud.example.com')
  assert.ok(!JSON.stringify(sent).includes(link.hash.slice(1, 60)), 'what is behind the # was sent')

  const tom = await person('tom')
  assert.equal(await byPerson(tom, () => claimInvitation(invitation, link.hash.slice(1), tom.me, tom.id, tom.known)), plan)
  assert.equal(tom.known.of(mia.id)?.publicSig, mia.me.publicSig)
  const [doc] = await received(tom)
  assert.deepEqual([doc.title, doc.trust, doc.readable, doc.role], ['Plan', 'known', true, ROLE_EDITOR])
  assert.equal(doc.safetyNumber, await safetyNumberOf(tom.me, mia.me))

  // The owner never looked tom up. That is made up for, and he stays in the next key change.
  await byPerson(mia, async () => {
    assert.equal(whoStays(mia.known, access(plan), null).unknown.length, 1)
    await meet(mia.known, access(plan))
    const { stay, unknown } = whoStays(mia.known, access(plan), null)
    assert.deepEqual([stay.length, unknown.length], [1, 0])
    await rotateDocumentKey({ id: plan, title: 'Plan' }, mia.ring, mia.me, mia.id, stay)
  })
  assert.deepEqual((await received(tom)).map((d) => [d.title, d.trust, d.readable]), [['Plan', 'known', true]])
})

test('an invitation does not open with a damaged link or with other keys for the inviter', async () => {
  const [mia, eve] = [await person('mia'), await person('eve')]
  const plan = await document(mia)
  const link = new URL(await byPerson(mia, () => inviteToDocument(plan, mia.ring, mia.me, mia.id, 'new@example.com', ROLE_VIEWER)))
  const [invitation, secret] = [link.pathname.split('/')[2], link.hash.slice(1)]
  const tom = await person('tom')
  const claim = (text: string) => byPerson(tom, () => claimInvitation(invitation, text, tom.me, tom.id, tom.known))
  const why = (kind: string) => (e: unknown) => e instanceof InvitationLinkError && e.why === kind

  for (const text of ['', secret.split('.')[0], `${secret.slice(0, 40)}.${secret.split('.')[1]}`, `.${secret.split('.')[1]}`]) {
    await assert.rejects(claim(text), why('damaged'), text)
  }
  await assert.rejects(claim(secret.slice(0, -4)), why('keys')) // the end of the fingerprint is missing
  const real = w.identities.get(mia.id)!
  w.identities.set(mia.id, w.identities.get(eve.id)!)
  await assert.rejects(claim(secret), why('keys'))
  assert.equal(tom.known.of(mia.id), undefined, 'false keys were noted')
  w.identities.set(mia.id, real)

  const i = w.invitations.get(invitation)!
  w.invitations.set(invitation, { ...i, role: ROLE_EDITOR })
  await assert.rejects(claim(secret), /signature/)
  w.invitations.set(invitation, i)
  assert.equal(await claim(secret), plan)
})
