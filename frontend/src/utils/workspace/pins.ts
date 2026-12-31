// workspace/pins.ts — remembering other people's keys.
//
// Whoever shares a document seals its key for the other person, with a public
// key the server names. The server could name one of its own, and nothing about
// the encryption would look wrong: the key would be sealed perfectly, for the
// wrong reader. Only memory helps. The first time this account sees somebody's
// keys it notes them, and from then on other keys stop everything until the
// person has looked at them. What remains is the very first time, and for that
// there is the number both can compare (fingerprint.ts).
//
// The notes are kept on the server, so that they protect every device, sealed
// under the account's key and bound to the person they are about. The server
// can neither read, make nor swap one. But it could lose one, and present
// somebody as new; or do that to another device of the same account, and hand
// the note that device made to this one. So every browser also keeps a mark of
// the keys it has seen, which says nothing to anybody else, and a note names
// the marks of earlier keys that were replaced on purpose. A note that does not
// know what this browser remembers counts as a change.

import { identityApi } from '../../api'
import { open, seal } from './envelope'
import type { PublicKeys } from './fingerprint'

const encoder = new TextEncoder()
const decoder = new TextDecoder()

const PIN_HKDF_INFO = 'avikeep-key-pin-v1'
const MARK_HKDF_INFO = 'avikeep-seen-keys-v1'
/** Where this browser keeps its marks. */
const MARKS = 'avikeep-seen-keys'
/** How many replaced keys a note remembers. */
const EARLIER_MOST = 20

/** What the comparison says. */
export type PinVerdict =
  /** Seen for the first time, and noted. */
  | { status: 'new' }
  /** The keys that were noted. */
  | { status: 'known' }
  /** Others than were noted: the person started over with new keys, or somebody
   *  is in between. That looks the same from here, so somebody has to ask them.
   *  `before` is null when the note is gone or cannot be read any more. */
  | { status: 'changed'; before: PublicKeys | null }

interface Note { kem: string; sig: string; firstSeen: string; earlier: string[] }
interface Noted { keys: PublicKeys; earlier: string[] }

const sameKeys = (a: PublicKeys, b: PublicKeys) => a.publicKEM === b.publicKEM && a.publicSig === b.publicSig

/** This browser's marks. Without storage there are none, and the notes alone have to do. */
function marks(): Record<string, string> {
  try {
    const read: unknown = JSON.parse(localStorage.getItem(MARKS) ?? '{}')
    return read && typeof read === 'object' ? read as Record<string, string> : {}
  } catch {
    return {}
  }
}

function mark(name: string, value: string): void {
  const all = marks()
  if (all[name] === value) return
  try {
    localStorage.setItem(MARKS, JSON.stringify({ ...all, [name]: value }))
  } catch { /* no storage: the note is there */ }
}

export class KnownKeys {
  private constructor(
    private readonly sealingKey: CryptoKey,
    private readonly markingKey: CryptoKey,
    /** null: there is a note, and it does not open. */
    private readonly notes: Map<string, Noted | null>,
  ) {}

  /** Loads everything this account noted. */
  static async load(accountKeyRaw: Uint8Array): Promise<KnownKeys> {
    const material = await crypto.subtle.importKey('raw', accountKeyRaw as BufferSource, { name: 'HKDF' }, false, ['deriveKey'])
    const from = (info: string) => ({ name: 'HKDF', hash: 'SHA-256', salt: new Uint8Array(0) as BufferSource, info: encoder.encode(info) as BufferSource })
    const [sealingKey, markingKey, { data }] = await Promise.all([
      crypto.subtle.deriveKey(from(PIN_HKDF_INFO), material, { name: 'AES-GCM', length: 256 }, false, ['encrypt', 'decrypt']),
      crypto.subtle.deriveKey(from(MARK_HKDF_INFO), material, { name: 'HMAC', hash: 'SHA-256', length: 256 }, false, ['sign']),
      identityApi.pins(),
    ])
    const notes = await Promise.all(data.pins.map(async ({ person_id, pinned_enc }): Promise<[string, Noted | null]> => {
      try {
        const note = JSON.parse(decoder.decode(await open(sealingKey, 'pin', person_id, pinned_enc))) as Note
        return [person_id, { keys: { publicKEM: note.kem, publicSig: note.sig }, earlier: note.earlier }]
      } catch {
        return [person_id, null] // not written by this account, or not about this person
      }
    }))
    return new KnownKeys(sealingKey, markingKey, new Map(notes))
  }

  /** The keys noted about somebody; undefined for a person never seen, or when the note does not open. */
  of(person: string): PublicKeys | undefined {
    return this.notes.get(person)?.keys
  }

  /** Compares the keys the server names for somebody. New ones are noted. */
  async check(person: string, offered: PublicKeys): Promise<PinVerdict> {
    const noted = this.notes.get(person)
    if (noted && !sameKeys(noted.keys, offered)) return { status: 'changed', before: noted.keys }
    const [name, value] = await this.markOf(person, offered)
    const seen = marks()[name]
    const remembered = seen === undefined || seen === value
    if (noted) {
      if (!remembered && !noted.earlier.includes(seen)) return { status: 'changed', before: null }
      mark(name, value)
      return { status: 'known' }
    }
    // The note does not open, or the server says there is none.
    if (!remembered || (noted === null && seen === undefined)) return { status: 'changed', before: null }
    // A note that cannot be stored now is made the next time; this browser remembers.
    await this.note(person, offered, []).catch(() => {})
    return { status: seen === undefined ? 'new' : 'known' }
  }

  /** The person was asked, and the new keys are really theirs. */
  async accept(person: string, keys: PublicKeys): Promise<void> {
    const before = this.notes.get(person)
    const [name] = await this.markOf(person, keys)
    const seen = marks()[name]
    const earlier = new Set(before?.earlier)
    if (before) earlier.add((await this.markOf(person, before.keys))[1])
    if (seen !== undefined) earlier.add(seen)
    await this.note(person, keys, [...earlier].slice(-EARLIER_MOST))
  }

  private async note(person: string, keys: PublicKeys, earlier: string[]): Promise<void> {
    mark(...await this.markOf(person, keys))
    const note: Note = { kem: keys.publicKEM, sig: keys.publicSig, firstSeen: new Date().toISOString(), earlier }
    await identityApi.putPin(person, await seal(this.sealingKey, 'pin', person, 0, encoder.encode(JSON.stringify(note))))
    this.notes.set(person, { keys: { publicKEM: keys.publicKEM, publicSig: keys.publicSig }, earlier })
  }

  /** Who, and which keys: two numbers only this account can make. */
  private async markOf(person: string, keys: PublicKeys): Promise<[name: string, value: string]> {
    const digest = async (text: string) => {
      const mac = new Uint8Array(await crypto.subtle.sign('HMAC', this.markingKey, encoder.encode(text) as BufferSource))
      return Array.from(mac.subarray(0, 16), (b) => b.toString(16).padStart(2, '0')).join('')
    }
    return [await digest(`person ${person}`), await digest(`keys ${person} ${keys.publicKEM} ${keys.publicSig}`)]
  }
}
