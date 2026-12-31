// workspace/fingerprint.ts — keys as numbers two people can read to each other.
//
// Everybody's public keys come from the server, and one that hands out a key of
// its own instead could read whatever is sealed for it. No encryption notices
// that. Two people who compare a number over the phone do.

import { concatBytes, fromBase64 } from './bytes'

/** The two public keys of an account, as SPKI in base64. */
export interface PublicKeys { publicKEM: string; publicSig: string }

const PAIR = 'avikeep-safety-number-v1'

const sha256 = async (bytes: Uint8Array) => new Uint8Array(await crypto.subtle.digest('SHA-256', bytes as BufferSource))

/** 128 bits as eight groups of four: nobody can make keys that match, and it can be read aloud. */
function grouped(digest: Uint8Array): string {
  const hex = Array.from(digest.subarray(0, 16), (b) => b.toString(16).padStart(2, '0')).join('').toUpperCase()
  return (hex.match(/.{4}/g) ?? []).join(' ')
}

const digestOf = (keys: PublicKeys) => sha256(concatBytes(fromBase64(keys.publicKEM), fromBase64(keys.publicSig)))

/** One account's keys. Two people look at different accounts, so this is not the number they compare. */
export async function fingerprintOf(keys: PublicKeys): Promise<string> {
  return grouped(await digestOf(keys))
}

/**
 * The number of a pair of accounts: the same on both screens, whoever looks,
 * because both keys go in and the smaller digest always goes first.
 */
export async function safetyNumberOf(self: PublicKeys, peer: PublicKeys): Promise<string> {
  const [a, b] = await Promise.all([digestOf(self), digestOf(peer)])
  const at = a.findIndex((byte, i) => byte !== b[i])
  const [first, second] = at < 0 || a[at] < b[at] ? [a, b] : [b, a]
  return grouped(await sha256(concatBytes(new TextEncoder().encode(PAIR), first, second)))
}
