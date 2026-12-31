// workspace/envelope.ts — how sealed values look.
//
//   "2." + base64( algorithm(1) ‖ epoch(2, big-endian) ‖ nonce(12) ‖ AES-256-GCM )
//
// The first part is readable, so that a reader knows which key to take before
// it opens anything: a document's key is replaced when somebody loses access,
// and the epoch is that key's number. It is covered by the encryption all the
// same: a changed number makes opening fail instead of choosing another key.
//
// Sealed along with it, without being stored, are what the value is for (a
// title is no body, not even under the same key) and the id of the row it
// belongs to. A server that moves a title to another document produces
// something that does not open. It can still keep a value back; it cannot
// rearrange them.
//
// This is also why ids are made in the browser: the id is needed to seal.

import { fromBase64, toBase64, uuidBytes } from './bytes'

const encoder = new TextEncoder()
const decoder = new TextDecoder()

const PREFIX = '2.'
const NONCE = 12
/** algorithm(1) + epoch(2) */
const HEADER = 3
const TAG = 16

/** The only way anything is sealed so far; also the `alg` the server stores. */
export const ALG_AES_256_GCM = 1

/** What a value is for. Each has a label of its own that is sealed with it. */
export type EnvelopePurpose =
  | 'title' | 'body' | 'tags' | 'folder' | 'cek' | 'identity' | 'pin' | 'ai-title' | 'ai-body'
  | 'backup-key' | 'backup-config' | 'backup-state' | 'backup-summary'
  | 'space-name' | 'space-item' | 'space-note' | 'space-previous'

const LABEL: Record<EnvelopePurpose, string> = {
  title: 'avikeep-workspace-title-v2',
  body: 'avikeep-workspace-body-v2',
  tags: 'avikeep-workspace-tags-v2',
  folder: 'avikeep-workspace-folder-v2',
  cek: 'avikeep-workspace-cek-v2',
  // The private halves of the keys an account shares with, bound to its id.
  identity: 'avikeep-identity-private-v2',
  // What this account noted about another person's keys, bound to that
  // person's id: the note about one is none about another.
  pin: 'avikeep-key-pin-v2',
  // Conversations with the assistant (services/ai/conversations.ts).
  'ai-title': 'avikeep-ai-title-v2',
  'ai-body': 'avikeep-ai-body-v2',
  // Folder backups (services/backup/crypto.ts).
  'backup-key': 'avikeep-backup-key-v2',
  'backup-config': 'avikeep-backup-config-v2',
  'backup-state': 'avikeep-backup-state-v2',
  'backup-summary': 'avikeep-backup-summary-v2',
  // Confidential spaces (services/spaces.ts): the name, an item's description,
  // a note in the history, and the key before the newest one.
  'space-name': 'avikeep-space-name-v2',
  'space-item': 'avikeep-space-item-v2',
  'space-note': 'avikeep-space-note-v2',
  'space-previous': 'avikeep-space-previous-v2',
}

/** label ‖ 0 ‖ version ‖ algorithm ‖ epoch(2) ‖ id(16). The 0 ends the label, so no two of them can run into each other. */
function sealedAlong(purpose: EnvelopePurpose, alg: number, epoch: number, scopeId: string): Uint8Array {
  const label = encoder.encode(LABEL[purpose])
  const out = new Uint8Array(label.length + 5 + 16)
  out.set(label, 0)
  out.set([0, 2, alg, epoch >> 8, epoch & 0xff], label.length)
  out.set(uuidBytes(scopeId), label.length + 5)
  return out
}

function unpack(blob: string): { alg: number; epoch: number; bytes: Uint8Array } {
  if (!blob.startsWith(PREFIX)) throw new Error('envelope: not a sealed value')
  const bytes = fromBase64(blob.slice(PREFIX.length))
  if (bytes.length < HEADER + NONCE + TAG) throw new Error('envelope: cut off')
  return { alg: bytes[0], epoch: (bytes[1] << 8) | bytes[2], bytes }
}

/** The number of the key a value says it is sealed under. Only opening it proves that. */
export function epochOf(blob: string): number {
  return unpack(blob).epoch
}

/**
 * Seals a value. `scopeId` is the id of the row it will stand in, `epoch` the
 * number of the key (0 for anything under an account's own key, which is never
 * replaced).
 */
export async function seal(
  key: CryptoKey, purpose: EnvelopePurpose, scopeId: string, epoch: number, plaintext: Uint8Array,
): Promise<string> {
  // The server stores the number in 15 bits.
  if (!Number.isInteger(epoch) || epoch < 0 || epoch > 0x7fff) throw new Error(`envelope: epoch ${epoch} is out of range`)
  const nonce = crypto.getRandomValues(new Uint8Array(NONCE))
  const sealed = new Uint8Array(await crypto.subtle.encrypt(
    { name: 'AES-GCM', iv: nonce as BufferSource, additionalData: sealedAlong(purpose, ALG_AES_256_GCM, epoch, scopeId) as BufferSource },
    key, plaintext as BufferSource,
  ))
  const out = new Uint8Array(HEADER + NONCE + sealed.length)
  out.set([ALG_AES_256_GCM, epoch >> 8, epoch & 0xff], 0)
  out.set(nonce, HEADER)
  out.set(sealed, HEADER + NONCE)
  return PREFIX + toBase64(out)
}

/** Opens a value; throws when anything about it is not as it was sealed. */
export async function open(key: CryptoKey, purpose: EnvelopePurpose, scopeId: string, blob: string): Promise<Uint8Array> {
  const { alg, epoch, bytes } = unpack(blob)
  if (alg !== ALG_AES_256_GCM) throw new Error(`envelope: unknown algorithm ${alg}`)
  return new Uint8Array(await crypto.subtle.decrypt(
    {
      name: 'AES-GCM',
      iv: bytes.subarray(HEADER, HEADER + NONCE) as BufferSource,
      additionalData: sealedAlong(purpose, alg, epoch, scopeId) as BufferSource,
    },
    key, bytes.subarray(HEADER + NONCE) as BufferSource,
  ))
}

export function sealText(key: CryptoKey, purpose: EnvelopePurpose, scopeId: string, epoch: number, text: string): Promise<string> {
  return seal(key, purpose, scopeId, epoch, encoder.encode(text))
}

export async function openText(key: CryptoKey, purpose: EnvelopePurpose, scopeId: string, blob: string): Promise<string> {
  return decoder.decode(await open(key, purpose, scopeId, blob))
}
