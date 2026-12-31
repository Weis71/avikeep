// spaces/texts.ts — the signed texts that let this browser trust a confidential
// space without trusting the server.
//
// Who is in a space is a log of statements. Each one is numbered, names the
// digest of the one before it, and is signed by somebody who is a manager
// according to the statements before. What is in it is one more text, the
// state, signed with every change: a number, the head of the log, the digest of
// the sealed name, and the digest of the list of items. The server can keep
// something back. It cannot let anybody in, change a role, or add, swap, take
// away or bring back a file without this browser noticing.
//
// backend/internal/confidential writes and checks the same texts. Both sides
// are tested with the same examples (testdata/vectors.json there).
import type { SpaceRole } from '../../api/vault'
import { fromBase64, toBase64, toHex } from '../workspace/bytes'

export const MOST_MEMBERS = 200
/** Stands where the first statement names the one before it. */
export const NONE = '-'

const encoder = new TextEncoder()
const ECDSA = { name: 'ECDSA', hash: 'SHA-256' } as const
const RANK: Record<SpaceRole, number> = { viewer: 1, editor: 2, manager: 3 }

/** Whether a role includes another one. */
export const atLeast = (role: SpaceRole, needed: SpaceRole) => RANK[role] >= RANK[needed]

/** What the server handed out does not say who is in the space. */
export class LogInvalidError extends Error {
  constructor(why: string) {
    super(`confidential space: ${why}`)
    this.name = 'LogInvalidError'
  }
}

/** The lower-case hex SHA-256 of a text. */
export async function digest(text: string): Promise<string> {
  return toHex(new Uint8Array(await crypto.subtle.digest('SHA-256', encoder.encode(text))))
}

const isDigest = (s: string) => /^[0-9a-f]{64}$/.test(s)
const isNumber = (s: string) => /^[1-9][0-9]{0,8}$/.test(s)
const isId = (s: string) => /^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/.test(s) && s !== '00000000-0000-0000-0000-000000000000'
const isRole = (s: string): s is SpaceRole => s in RANK

// ── Keys and signatures ─────────────────────────────────────────────────────

/** Reads a public key (SPKI in base64); throws when it is not one on P-256. */
export async function publicKey(spki: string, use: 'verify' | 'agree'): Promise<CryptoKey> {
  const raw = fromBase64(spki)
  if (raw.length !== 91 || toBase64(raw) !== spki) throw new LogInvalidError('not a public key')
  return crypto.subtle.importKey('spki', raw as BufferSource, { name: use === 'verify' ? 'ECDSA' : 'ECDH', namedCurve: 'P-256' }, false,
    use === 'verify' ? ['verify'] : [])
}

export async function verify(sig: string, text: string, signature: string): Promise<boolean> {
  try {
    const raw = fromBase64(signature)
    return raw.length === 64 && await crypto.subtle.verify(ECDSA, await publicKey(sig, 'verify'), raw as BufferSource, encoder.encode(text))
  } catch {
    return false
  }
}

export async function sign(key: CryptoKey, text: string): Promise<string> {
  return toBase64(new Uint8Array(await crypto.subtle.sign(ECDSA, key, encoder.encode(text))))
}

/** What somebody publishes in their Vault: the key that others seal for, and
 *  the one that checks what they sign. */
export interface PublicIdentity { user: string; kem: string; sig: string }

/** The text they sign to show that both keys are theirs. */
export const identityText = (i: PublicIdentity) => `avikeep-vault-identity v1\nuser ${i.user}\nkem ${i.kem}\nsig ${i.sig}`

export async function isIdentity(i: PublicIdentity, proof: string): Promise<boolean> {
  try {
    await publicKey(i.kem, 'agree')
  } catch {
    return false
  }
  return i.kem !== i.sig && verify(i.sig, identityText(i), proof)
}

// ── Who is in a space ───────────────────────────────────────────────────────

export type Change =
  | { do: 'add'; person: string; role: SpaceRole; kem: string; sig: string }
  | { do: 'role'; person: string; role: SpaceRole }
  | { do: 'remove'; person: string }

export interface Statement {
  space: string
  seq: number
  previous: string
  epoch: number
  /** Check value of this epoch's key (keys.ts). */
  check: string
  by: string
  changes: Change[]
}

const HEADER = 'avikeep-space-log v1'

export function statementText(s: Statement): string {
  return [HEADER, `space ${s.space}`, `seq ${s.seq}`, `previous ${s.previous}`, `epoch ${s.epoch} ${s.check}`, `by ${s.by}`,
    ...s.changes.map((c) => (c.do === 'add' ? `add ${c.person} ${c.role} ${c.kem} ${c.sig}` : c.do === 'role' ? `role ${c.person} ${c.role}` : `remove ${c.person}`)),
  ].join('\n')
}

/** There is one way to write a statement; anything else is refused. */
export function parseStatement(text: string): Statement {
  const lines = text.split('\n')
  const field = (n: number, name: string) => (lines[n]?.startsWith(`${name} `) ? lines[n].slice(name.length + 1) : '')
  const [epoch, check = ''] = field(4, 'epoch').split(' ')
  const s: Statement = {
    space: field(1, 'space'), seq: Number(field(2, 'seq')), previous: field(3, 'previous'), epoch: Number(epoch), check, by: field(5, 'by'), changes: [],
  }
  const wrong = lines.length > 6 + 2 * MOST_MEMBERS || !isNumber(field(2, 'seq')) || !isNumber(epoch) || !isDigest(check)
    || !(s.previous === NONE || isDigest(s.previous)) || !isId(s.space) || !isId(s.by)
  if (wrong) throw new LogInvalidError('not a statement')
  for (const line of lines.slice(6)) {
    const [what, person = '', role = '', kem = '', sig = ''] = line.split(' ')
    if (!isId(person)) throw new LogInvalidError('a change without a person')
    if (what === 'remove') s.changes.push({ do: what, person })
    else if (!isRole(role)) throw new LogInvalidError('an unknown role')
    else if (what === 'role') s.changes.push({ do: what, person, role })
    else if (what === 'add') s.changes.push({ do: what, person, role, kem, sig })
    else throw new LogInvalidError('a line that says nothing')
  }
  if (statementText(s) !== text) throw new LogInvalidError('not written the way it has to be')
  return s
}

export interface LogMember { role: SpaceRole; kem: string; sig: string }

/** What the statements about a space add up to. */
export class SpaceLog {
  seq = 0
  epoch = 0
  members: ReadonlyMap<string, LogMember> = new Map()
  /** The digest of every statement; the newest is the head. */
  digests: readonly string[] = []
  /** The check value of the key of every epoch. */
  checks: ReadonlyMap<number, string> = new Map()

  constructor(readonly space: string) {}

  get head(): string { return this.digests[this.seq - 1] ?? NONE }
  get check(): string { return this.checks.get(this.epoch) ?? '' }

  /** Checks the next statement, and applies it when it is right. */
  async add(text: string, signature: string): Promise<void> {
    const s = parseStatement(text)
    const first = this.seq === 0
    if (s.space !== this.space) throw new LogInvalidError('it is about another space')
    if (s.seq !== this.seq + 1 || s.previous !== this.head) throw new LogInvalidError('it does not follow the one before')

    const members = new Map(this.members)
    let removed = false
    for (const c of s.changes) {
      const m = members.get(c.person)
      if (c.do === 'add' && !m) {
        if (c.kem === c.sig) throw new LogInvalidError('one key for two purposes')
        await Promise.all([publicKey(c.kem, 'agree'), publicKey(c.sig, 'verify')]).catch(() => { throw new LogInvalidError('not a public key') })
        members.set(c.person, { role: c.role, kem: c.kem, sig: c.sig })
      } else if (c.do === 'role' && m && m.role !== c.role) {
        members.set(c.person, { ...m, role: c.role })
      } else if (c.do === 'remove' && m) {
        members.delete(c.person)
        removed = true
      } else throw new LogInvalidError(`${c.do} changes nothing`)
    }

    // Whoever makes a space is its first manager.
    const signer = (first ? members : this.members).get(s.by)
    const after = members.get(s.by)
    if (signer?.role !== 'manager') throw new LogInvalidError('only a manager decides who is in the space')
    if (!after || !atLeast(after.role, 'editor')) throw new LogInvalidError('whoever signs has to stay')
    if (members.size > MOST_MEMBERS) throw new LogInvalidError('too many members')
    if (![...members.values()].some((m) => m.role === 'manager')) throw new LogInvalidError('a space needs a manager')

    const newKey = s.epoch === this.epoch + 1 && s.check !== this.check
    if (!newKey) {
      if (first || removed) throw new LogInvalidError('the key has to change')
      if (s.epoch !== this.epoch || s.check !== this.check) throw new LogInvalidError('the key does not follow the one before')
      if (s.changes.length === 0) throw new LogInvalidError('it changes nothing')
    }
    if (!await verify(signer.sig, text, signature)) throw new LogInvalidError('the signature is wrong')

    this.digests = [...this.digests, await digest(text)]
    this.checks = new Map(this.checks).set(s.epoch, s.check)
    this.members = members
    this.seq = s.seq
    this.epoch = s.epoch
  }

  /** For a statement that is only being written. */
  copy(): SpaceLog {
    return Object.assign(new SpaceLog(this.space), { seq: this.seq, epoch: this.epoch, members: this.members, digests: this.digests, checks: this.checks })
  }
}

// ── What is in a space ──────────────────────────────────────────────────────

/** hash: the digest of the sealed description. */
export interface Listed { id: string; rev: number; hash: string }

/** The digest of a list of items, whatever order they come in. */
export const listDigest = (items: Iterable<Listed>): Promise<string> =>
  digest([...items].map((it) => `${it.id} ${it.rev} ${it.hash}`).sort().join('\n'))

export interface SignedContents {
  space: string
  seq: number
  log: Pick<SpaceLog, 'seq' | 'head'>
  /** The name as it is sealed. */
  nameEnc: string
  items: ReadonlyMap<string, Listed>
  by: string
}

/** The text that is signed with every change. */
export async function stateText(s: SignedContents): Promise<string> {
  const [name, list] = await Promise.all([digest(s.nameEnc), listDigest(s.items.values())])
  return ['avikeep-space-state v1', `space ${s.space}`, `seq ${s.seq}`, `log ${s.log.seq} ${s.log.head}`, `name ${name}`,
    `items ${s.items.size} ${list}`, `by ${s.by}`].join('\n')
}
