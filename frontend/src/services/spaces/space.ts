// One confidential space, open in this browser.
//
// Nothing the server says about it is taken as it comes. Who is in it follows
// from signed statements, what is in it from a signed list, and neither may be
// older than what this person has seen before. Every change is signed too, over
// the space as the change leaves it: when somebody else was faster the server
// refuses, this browser looks again, and works out anew what is still to be
// done.
import { confidentialApi, type ConfidentialSpaceWire, type MembershipChange, type OpenSpaceWire, type SpaceItemWire, type SpaceMemberWire, type SpaceRole } from '../../api/vault'
import { localRefusal, refusalOf } from '../../utils/refusal'
import {
  SpaceLog, atLeast, digest, sign, stateText, statementText, verify, type Change, type Listed,
} from '../../utils/spaces/texts'
import { newSpaceKey, openSpaceKey, sealSpaceKey, spaceKey, type SpaceKey, type VaultIdentity } from '../../utils/spaces/keys'
import { wipe } from '../../utils/vaultCrypto'
import { epochOf, open, openText, seal, sealText } from '../../utils/workspace/envelope'
import { RateGate } from '../gate'
import { patiently } from '../uploads'
import { contentsOf, describe, readEntry, type Edit, type Entries, type Entry, type Plan } from './files'
import type { SpaceTrust, TrustStore } from './trust'

/** older: less than this person has seen before, or another continuation of it.
 *  contents: what is there is not what a member signed. */
export type SpaceProblem = 'older' | 'contents'

/** Nothing the server hands out for this space can be believed. */
export class SpaceBrokenError extends Error {
  constructor(why: unknown) {
    super(`confidential space: ${why instanceof Error ? why.message : String(why)}`)
    this.name = 'SpaceBrokenError'
  }
}

/** Somebody in the space. Role and keys come from the signed statements. */
export interface Member extends SpaceMemberWire { kem: string; sig: string }

/** What was done, for the history that managers read. */
export interface Note {
  did: 'add' | 'folder' | 'version' | 'rename' | 'move' | 'trash' | 'restore' | 'delete' | 'versions'
  names: string[]
  more?: number
}
export const noteOf = (did: Note['did'], names: readonly string[]): Note =>
  ({ did, names: names.slice(0, 15).map((n) => n.slice(0, 80)), ...(names.length > 15 && { more: names.length - 15 }) })

export interface SpaceEvent { id: number; at: string; kind: string; actor: string; person: string; content: string | null; details: Record<string, unknown>; note: Note | null }

export interface SpaceNow {
  name: string
  role: SpaceRole
  seq: number
  entries: Entries
  members: readonly Member[]
  info: ConfidentialSpaceWire
  problem: SpaceProblem | null
  /** Descriptions that no key opens. */
  unreadable: ReadonlySet<string>
}

/** In one change; the server takes 500. */
const PART = 400
const TRIES = 6
/** The space is another one by now. */
const AGAIN = new Set(['VAULT_STALE', 'VAULT_MISMATCH', 'EPOCH_STALE', 'MEMBERS_CHANGED'])
const LATER_MS = 20_000

// A little below what the server takes from one person (routes.go).
const pace = new RateGate(4)

type Known = Omit<SpaceTrust, 'kind' | 'id'>

/** Writes the next statement about who is in a space, with all that goes with it. */
export async function writeStatement(o: {
  me: VaultIdentity
  log: SpaceLog
  key: SpaceKey | null
  changes: Change[]
  renew?: boolean
  name: string
  nameEnc: string
  seq: number
  items: ReadonlyMap<string, Listed>
}): Promise<MembershipChange> {
  const { me, log: before, key: old, changes, items } = o
  const space = before.space
  const isNew = !old || !!o.renew || changes.some((c) => c.do === 'remove')
  const key = isNew ? await newSpaceKey(before.epoch + 1) : old
  const statement = statementText({ space, seq: before.seq + 1, previous: before.head, epoch: key.epoch, check: key.check, by: me.user, changes })
  const signature = await sign(me.privateSig, statement)
  const log = before.copy()
  await log.add(statement, signature)
  const who = isNew ? [...log.members.keys()] : changes.flatMap((c) => (c.do === 'add' ? [c.person] : []))
  const nameEnc = isNew ? await sealText(key.seal, 'space-name', space, key.epoch, o.name) : o.nameEnc
  return {
    statement, signature,
    keys: await Promise.all(who.map(async (user) => ({ user_id: user, key_enc: await sealSpaceKey(key, space, { user, kem: log.members.get(user)!.kem }) }))),
    name_enc: isNew ? nameEnc : '',
    previous_enc: isNew && old ? await seal(key.seal, 'space-previous', space, key.epoch, old.raw) : '',
    state: { seq: o.seq, signature: await sign(me.privateSig, await stateText({ space, seq: o.seq, log, nameEnc, items, by: me.user })) },
  }
}

export class Space {
  /** What is there now; null until it was read. */
  now: SpaceNow | null = null

  private log: SpaceLog
  private readonly keys = new Map<number, SpaceKey>()
  private items: ReadonlyMap<string, Listed> = new Map()
  private nameEnc = ''
  private readonly listeners = new Set<() => void>()
  private turn: Promise<unknown> = Promise.resolve()
  private closed = false
  private told = false
  private later: ReturnType<typeof setTimeout> | null = null

  constructor(readonly id: string, readonly me: VaultIdentity, private readonly trust: TrustStore) {
    this.log = new SpaceLog(id)
  }

  readonly get = (): SpaceNow | null => this.now
  readonly subscribe = (listener: () => void): (() => void) => {
    this.listeners.add(listener)
    return () => this.listeners.delete(listener)
  }

  private set(now: SpaceNow) {
    this.now = now
    this.listeners.forEach((l) => l())
  }

  /** The Vault was locked: nothing of it stays in this browser. */
  close(): void {
    this.closed = true
    if (this.later) clearTimeout(this.later)
    for (const key of this.keys.values()) wipe(key.raw)
    this.keys.clear()
    this.now = null
    this.items = new Map()
    this.listeners.clear()
  }

  /** One thing after the other: each signs what the one before left. */
  private inTurn<T>(run: () => Promise<T>): Promise<T> {
    const go = () => {
      if (this.closed) throw localRefusal('VAULT_LOCKED')
      return run()
    }
    const done = this.turn.then(go, go)
    this.turn = done.catch(() => {})
    return done
  }

  // ── Reading ───────────────────────────────────────────────────────────────

  /** Looks what is there now. Asks for what changed, when it has the rest. */
  async refresh(whole = false): Promise<void> {
    await this.inTurn(async () => {
      await this.read(whole)
      if (this.now?.info.renew_since && this.now.role === 'manager' && !this.now.problem) await this.renew()
    })
  }

  private async read(whole = false): Promise<void> {
    const have = !whole && this.now && !this.now.problem ? this.now.seq : 0
    if (!await this.take((await confidentialApi.open(this.id, have)).data) && have) {
      await this.take((await confidentialApi.open(this.id)).data)
    }
  }

  /** Checks what the server handed out, and takes it over. false: the changes
   *  since last time do not add up to what was signed. */
  private async take(w: OpenSpaceWire): Promise<boolean> {
    const log = await this.readLog(w)
    const mine = log.members.get(this.me.user)
    if (!mine || mine.kem !== this.me.kem || mine.sig !== this.me.sig) throw await this.broken('it lists other keys for me')
    await this.readKeys(w, log)

    const old = w.since > 0 ? this.now : null
    const items = new Map(old ? this.items : [])
    const entries = new Map(old?.entries)
    const unreadable = new Set(old?.unreadable)
    for (const id of w.gone) { items.delete(id); entries.delete(id); unreadable.delete(id) }
    for (let i = 0; i < w.items.length; i += 500) {
      await Promise.all(w.items.slice(i, i + 500).map(async (it) => {
        items.set(it.id, { id: it.id, rev: it.rev, hash: await digest(it.meta_enc) })
        const entry = await this.readItem(it)
        if (entry) { entries.set(it.id, entry); unreadable.delete(it.id) } else { entries.delete(it.id); unreadable.add(it.id) }
      }))
    }
    const name = await openText(this.keys.get(log.epoch)!.seal, 'space-name', this.id, w.space.name_enc).catch(() => null)
    const signer = log.members.get(w.state.by)
    const sound = name !== null && !!signer && atLeast(signer.role, 'editor') && await verify(signer.sig, await stateText({
      space: this.id, seq: w.state.seq, log, nameEnc: w.space.name_enc, items, by: w.state.by,
    }), w.state.signature)
    if (!sound && old) return false
    if (this.closed) throw localRefusal('VAULT_LOCKED')

    this.log = log
    this.items = items
    this.nameEnc = w.space.name_enc
    const problem = this.isOlder(log, w.state.seq) ? 'older' : sound ? null : 'contents'
    const rows = new Map(w.members.map((m) => [m.id, m]))
    this.set({
      name: name ?? '?', role: mine.role, seq: w.state.seq, entries, info: w.space, problem, unreadable,
      members: [...log.members].flatMap(([id, m]) => { const row = rows.get(id); return row ? [{ ...row, role: m.role, kem: m.kem, sig: m.sig }] : [] })
        .sort((a, b) => a.name.localeCompare(b.name)),
    })
    if (problem) this.report(problem === 'older' ? 'rollback' : 'contents')
    else this.remember()
    return true
  }

  private async broken(why: unknown): Promise<SpaceBrokenError> {
    this.report('signature')
    return new SpaceBrokenError(why)
  }

  private report(problem: 'signature' | 'rollback' | 'contents') {
    if (this.told) return
    this.told = true
    confidentialApi.report(this.id, problem).catch(() => {}) // what the page shows is the warning that matters
  }

  /** Goes on from the statements that were checked before. */
  private async readLog(w: OpenSpaceWire): Promise<SpaceLog> {
    const known = this.log
    const goesOn = known.seq > 0 && w.log.length >= known.seq && await digest(w.log[known.seq - 1].body) === known.head
    const log = goesOn ? known.copy() : new SpaceLog(this.id)
    if (!goesOn) this.keys.clear()
    try {
      for (const s of w.log.slice(log.seq)) await log.add(s.body, s.signature)
      if (log.seq === 0) throw new Error('it has no members')
    } catch (err) {
      throw await this.broken(err)
    }
    const first = this.known().map((k) => k.first)
    if (first.some((f) => f !== log.digests[0])) throw await this.broken('it is another space under the same number')
    return log
  }

  private async readKeys(w: OpenSpaceWire, log: SpaceLog): Promise<void> {
    if (this.keys.get(log.epoch)?.check !== log.check) {
      const key = await openSpaceKey(w.space.key_enc, this.id, log.epoch, this.me).catch(() => null)
      if (key?.check !== log.check) throw await this.broken('its key is not the one that the members use')
      this.keys.set(log.epoch, key)
    }
    // Each key opens the one before it.
    const under = new Map(w.epochs.map((e) => [e.epoch, e.previous_enc]))
    for (let epoch = log.epoch; epoch > 1 && !this.keys.has(epoch - 1); epoch--) {
      const raw = await open(this.keys.get(epoch)!.seal, 'space-previous', this.id, under.get(epoch) ?? '').catch(() => null)
      const key = raw?.length === 32 ? await spaceKey(epoch - 1, raw) : null
      if (!key || key.check !== log.checks.get(epoch - 1)) break // what is under it stays unreadable
      this.keys.set(epoch - 1, key)
    }
  }

  private async readItem(it: SpaceItemWire): Promise<Entry | null> {
    try {
      const key = this.keys.get(epochOf(it.meta_enc))
      return key ? readEntry(it.id, await openText(key.seal, 'space-item', it.id, it.meta_enc)) : null
    } catch {
      return null
    }
  }

  // ── What this person has seen before ──────────────────────────────────────

  private get place() { return `avikeep-space:${this.me.user}:${this.id}` }

  /** From their Vault, and from this device, which is told at once. */
  private known(): Known[] {
    let here: Known | null = null
    try { here = JSON.parse(localStorage.getItem(this.place) ?? 'null') } catch { /* then only the Vault */ }
    const inVault = this.trust.space(this.id)
    return [here, inVault].filter((k): k is Known => !!k && typeof k.first === 'string')
  }

  private isOlder(log: SpaceLog, seq: number): boolean {
    return this.known().some((k) => seq < k.state || log.seq < k.log || log.digests[k.log - 1] !== k.head)
  }

  private remember(): void {
    const { log, now } = this
    if (!now) return
    const seen: Known = { first: log.digests[0], log: log.seq, head: log.head, state: now.seq }
    try { localStorage.setItem(this.place, JSON.stringify(seen)) } catch { /* then only the Vault */ }
    const inVault = this.trust.space(this.id)
    if (this.later) clearTimeout(this.later)
    this.later = null
    // Best effort: this device knows already, and the Vault may be paused.
    const store = () => { void this.trust.put({ kind: 'space', id: this.id, ...seen }).catch(() => {}) }
    if (inVault?.head !== seen.head) store()
    else if (inVault.state !== seen.state) this.later = setTimeout(store, LATER_MS)
  }

  /** The person was warned and goes on with what is there. For an older state
   *  each decides for themselves; contents that nobody signed are signed by a
   *  manager. */
  accept(): Promise<void> {
    return this.inTurn(async () => {
      const { now } = this
      if (now?.problem === 'older') {
        try { localStorage.removeItem(this.place) } catch { /* there is none */ }
        await this.trust.put({ kind: 'space', id: this.id, first: this.log.digests[0], log: this.log.seq, head: this.log.head, state: now.seq })
        await this.read(true)
      } else if (now?.problem === 'contents') {
        await this.commit({ put: [], remove: [] }, null, now)
        await this.read(true)
      }
    })
  }

  // ── Changing what is in it ────────────────────────────────────────────────

  private sure(role: SpaceRole): SpaceNow {
    const { now } = this
    if (!now || now.problem) throw localRefusal('SPACE_PAUSED')
    if (!atLeast(now.role, role)) throw localRefusal('READ_ONLY')
    return now
  }

  change(plan: Plan, note: Note): Promise<void> {
    return this.inTurn(async () => {
      for (let tries = 0; tries < TRIES;) {
        const now = this.sure('editor')
        const edit = plan(now.entries)
        if (!edit) return
        const part = { put: edit.put.slice(0, PART), remove: edit.remove.slice(0, Math.max(0, PART - edit.put.length)) }
        if (await this.commit(part, note, now)) tries = 0
        else tries++
      }
      throw localRefusal('BUSY')
    })
  }

  rename(name: string): Promise<void> {
    return this.inTurn(async () => {
      for (let tries = 0; tries < TRIES; tries++) {
        const now = this.sure('manager')
        if (now.name === name || await this.commit({ put: [], remove: [], name }, null, now)) return
      }
      throw localRefusal('BUSY')
    })
  }

  /** Seals, signs and sends. false: the space is another one by now, and was
   *  read again. */
  private async commit(edit: Edit & { name?: string }, note: Note | null, now: SpaceNow): Promise<boolean> {
    const key = this.keys.get(this.log.epoch)!
    const items = new Map(this.items)
    const put = await Promise.all(edit.put.map(async (e) => {
      const meta_enc = await sealText(key.seal, 'space-item', e.id, key.epoch, describe(e))
      items.set(e.id, { id: e.id, rev: (items.get(e.id)?.rev ?? 0) + 1, hash: await digest(meta_enc) })
      return { id: e.id, meta_enc, contents: contentsOf(e) }
    }))
    edit.remove.forEach((id) => items.delete(id))
    const nameEnc = edit.name === undefined ? this.nameEnc : await sealText(key.seal, 'space-name', this.id, key.epoch, edit.name)
    const seq = now.seq + 1
    const signature = await sign(this.me.privateSig, await stateText({ space: this.id, seq, log: this.log, nameEnc, items, by: this.me.user }))
    const note_enc = note && await sealText(key.seal, 'space-note', this.id, key.epoch, JSON.stringify(note))
    if (!await this.send(() => confidentialApi.change(this.id, {
      put, delete: edit.remove, name_enc: edit.name === undefined ? '' : nameEnc, note_enc, state: { seq, signature },
    }))) return false

    this.items = items
    this.nameEnc = nameEnc
    const entries = new Map(now.entries)
    const unreadable = new Set(now.unreadable)
    edit.put.forEach((e) => entries.set(e.id, e))
    edit.remove.forEach((id) => { entries.delete(id); unreadable.delete(id) })
    this.set({ ...now, name: edit.name ?? now.name, seq, entries, unreadable })
    if (!now.problem) this.remember()
    return true
  }

  private async send(ask: () => Promise<unknown>): Promise<boolean> {
    try {
      await patiently(async () => { await pace.acquire(); return ask() }, false)
      return true
    } catch (err) {
      const { status, code } = refusalOf(err)
      // Without an answer nobody knows whether it arrived: looking tells.
      if (!AGAIN.has(code) && ![0, 502, 504].includes(status)) throw err
      await this.read()
      return false
    }
  }

  // ── Changing who is in it ─────────────────────────────────────────────────

  /** `plan` says what is still to be done; null when nothing is. */
  changeMembers(plan: (log: SpaceLog) => Change[] | null): Promise<void> {
    return this.inTurn(() => this.state(plan))
  }

  /** Somebody is gone who still knows the key: the others get a new one. */
  private renew(): Promise<void> {
    return this.state(() => (this.now?.info.renew_since ? [] : null), true)
  }

  private async state(plan: (log: SpaceLog) => Change[] | null, renew = false): Promise<void> {
    for (let tries = 0; tries < TRIES; tries++) {
      const now = this.sure('manager')
      const wanted = plan(this.log)
      if (!wanted) return
      // Whoever left or lost their account is taken out by the next statement.
      const there = new Set(now.members.map((m) => m.id))
      const gone = [...this.log.members.keys()].filter((id) => !there.has(id) && !wanted.some((c) => c.person === id))
      const change = await writeStatement({
        me: this.me, log: this.log, key: this.keys.get(this.log.epoch)!, renew, name: now.name, nameEnc: this.nameEnc, seq: now.seq + 1, items: this.items,
        changes: [...gone.map((person): Change => ({ do: 'remove', person })), ...wanted],
      })
      if (await this.send(() => confidentialApi.changeMembers(this.id, change))) return this.read()
    }
    throw localRefusal('BUSY')
  }

  // ── The history ───────────────────────────────────────────────────────────

  async history(before?: number): Promise<{ events: SpaceEvent[]; more: boolean }> {
    const { data } = await confidentialApi.history(this.id, before)
    const events = await Promise.all(data.events.map(async (e): Promise<SpaceEvent> => {
      let note: Note | null = null
      try {
        const key = e.note_enc && this.keys.get(epochOf(e.note_enc))
        const said = key && JSON.parse(await openText(key.seal, 'space-note', this.id, e.note_enc!)) as Note
        if (said && Array.isArray(said.names)) note = { did: said.did, names: said.names.map(String), more: Number(said.more) || 0 }
      } catch { /* shown without it */ }
      return { id: e.id, at: e.at, kind: e.kind, actor: e.actor, person: e.person, content: e.content_id, details: e.details ?? {}, note }
    }))
    return { events, more: data.more }
  }
}
