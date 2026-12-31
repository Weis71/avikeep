// The confidential spaces of the person whose Vault is open. All of it is over
// when the Vault locks: close() leaves nothing behind.
import { confidentialApi, type ConfidentialSpaceWire } from '../../api/vault'
import { localRefusal, refusalOf } from '../../utils/refusal'
import { safetyNumberOf } from '../../utils/workspace/fingerprint'
import { openText } from '../../utils/workspace/envelope'
import { isIdentity, SpaceLog } from '../../utils/spaces/texts'
import { newVaultIdentity, openSpaceKey, openVaultIdentity, type VaultIdentity } from '../../utils/spaces/keys'
import { wipe } from '../../utils/vaultCrypto'
import { goodName } from './files'
import { Space, writeStatement } from './space'
import { SpaceTransfers } from './transfers'
import type { TrustStore } from './trust'

/** A space in the list. Its name was not checked yet: opening it does that. */
export interface ListedSpace { wire: ConfidentialSpaceWire; name: string | null; isNew: boolean }

export interface Colleague {
  id: string
  name: string
  email: string
  avatar: string
  kem: string
  sig: string
  /** What the two read to each other. */
  number: string
  /** Whether these keys are the ones this person knows already. */
  known: 'no' | 'yes' | 'changed'
}

export class ConfidentialSpaces {
  readonly transfers = new SpaceTransfers()
  private readonly open_ = new Map<string, Space>()
  private own: Promise<VaultIdentity> | null = null
  private closed = false

  constructor(private readonly vaultKey: CryptoKey, readonly user: string, readonly trust: TrustStore) {}

  close(): void {
    this.closed = true
    this.transfers.close()
    for (const s of this.open_.values()) s.close()
    this.open_.clear()
  }

  /** The person's own keys; made the first time. Others can only take somebody
   *  in who has them. */
  me(): Promise<VaultIdentity> {
    this.own ??= (async () => {
      let stored
      try {
        stored = (await confidentialApi.identity()).data
      } catch (err) {
        if (refusalOf(err).status !== 404) throw err
        stored = (await confidentialApi.makeIdentity(await newVaultIdentity(this.vaultKey, this.user))).data
      }
      return openVaultIdentity(this.vaultKey, this.user, stored)
    })()
    this.own.catch(() => { this.own = null }) // the next one asks again
    return this.own
  }

  async list(): Promise<{ spaces: ListedSpace[]; mayCreate: boolean }> {
    const [me, { data }] = await Promise.all([this.me(), confidentialApi.list()])
    const spaces = await Promise.all(data.spaces.map(async (wire): Promise<ListedSpace> => {
      let name: string | null = null
      try {
        const key = await openSpaceKey(wire.key_enc, wire.id, wire.epoch, me)
        name = await openText(key.seal, 'space-name', wire.id, wire.name_enc)
        wipe(key.raw)
      } catch { /* the page says that it cannot be read */ }
      return { wire, name, isNew: !wire.opened_at }
    }))
    return { spaces: spaces.sort((a, b) => (a.name ?? '').localeCompare(b.name ?? '')), mayCreate: data.may_create }
  }

  /** A space, read and checked. */
  async open(id: string): Promise<Space> {
    const me = await this.me()
    if (this.closed) throw localRefusal('VAULT_LOCKED')
    let space = this.open_.get(id)
    if (!space) this.open_.set(id, space = new Space(id, me, this.trust))
    try {
      await space.refresh()
    } catch (err) {
      if (!space.now || refusalOf(err).status === 404) this.forget(id)
      throw err
    }
    return space
  }

  forget(id: string): void {
    this.open_.get(id)?.close()
    this.open_.delete(id)
  }

  async create(name: string): Promise<string> {
    const me = await this.me()
    const id = crypto.randomUUID()
    const { previous_enc: _, ...first } = await writeStatement({
      me, log: new SpaceLog(id), key: null, name: goodName(name), nameEnc: '', seq: 1, items: new Map(),
      changes: [{ do: 'add', person: me.user, role: 'manager', kem: me.kem, sig: me.sig }],
    })
    await confidentialApi.create({ id, ...first })
    return id
  }

  /** A colleague's keys, to take them into a space. */
  async person(id: string): Promise<Colleague> {
    const [me, { data: p }] = await Promise.all([this.me(), confidentialApi.person(id)])
    const keys = { user: id, kem: p.public_kem, sig: p.public_sig }
    if (p.id !== id || !await isIdentity(keys, p.proof)) throw localRefusal('MEMBER_KEYS')
    return { ...keys, id, name: p.name, email: p.email, avatar: p.avatar, number: await this.numberOf(keys), known: this.knows(id, keys, me) }
  }

  /** Whether somebody's keys are those this person has seen before. */
  private knows(id: string, keys: { kem: string; sig: string }, me: VaultIdentity): Colleague['known'] {
    if (id === me.user) return 'yes'
    const t = this.trust.person(id)
    return !t ? 'no' : t.kem === keys.kem && t.sig === keys.sig ? 'yes' : 'changed'
  }

  async standing(id: string, keys: { kem: string; sig: string }): Promise<Colleague['known']> {
    return this.knows(id, keys, await this.me())
  }

  async numberOf(keys: { kem: string; sig: string }): Promise<string> {
    const me = await this.me()
    return safetyNumberOf({ publicKEM: me.kem, publicSig: me.sig }, { publicKEM: keys.kem, publicSig: keys.sig })
  }

  /** Takes these keys for theirs from now on. */
  believe(p: { id: string; name: string; kem: string; sig: string }, compared: boolean): Promise<void> {
    const before = this.trust.person(p.id)
    const same = before?.kem === p.kem && before.sig === p.sig
    const at = new Date().toISOString()
    return this.trust.put({
      kind: 'person', id: p.id, name: p.name, kem: p.kem, sig: p.sig,
      seen_at: same ? before.seen_at : at, compared_at: compared ? at : same ? before.compared_at : null,
    })
  }
}
