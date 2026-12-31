// vaultCrypto.ts — the Vault's encryption.
//
// Every vault item (login, secure note, API key, TOTP entry...) and every
// folder name is serialized to JSON and encrypted HERE, in the browser, before
// it is sent to the server. The server stores and returns opaque base64 blobs;
// it can never read site names, usernames, passwords, TOTP seeds, keys or notes.
//
// A random 256-bit Vault Key (VK) encrypts everything, with AES-256-GCM and an
// AAD that names what the ciphertext is:
//   item    "avikeep-vault-item-v2|<user id>|<item id>|<item type>"
//   folder  "avikeep-vault-folder-v2|<user id>|<folder id>"
// So a ciphertext only opens in its own row. If the server swapped two items'
// data, moved one to another account, or relabelled its type, the item fails
// to decrypt instead of showing one site's password under another's name.
// Item ids are chosen here, before the first encryption, for that reason.
//
// VK is stored on the server twice, each copy wrapped with AES-256-GCM
// (12-byte IV ‖ 32-byte key ‖ 16-byte tag = 60 bytes):
//   - under a key from the PIN and a server-held share (see vaultPin.ts),
//     AAD "avikeep-vault-key-v2|pin|<user id>";
//   - under a key from the account's encryption key, for "Forgot PIN",
//     AAD "avikeep-vault-key-v2|account|<user id>". The server releases this
//     copy only after the account password (and 2FA code) is confirmed.
// In the page VK is a non-extractable CryptoKey. Its raw bytes exist only
// briefly, while a copy is being made or remade, and are zeroed after.
import { fromBase64, toBase64 } from './workspace/bytes'

export { fromBase64, toBase64 }

const encoder = new TextEncoder()
const decoder = new TextDecoder()

const IV_LENGTH = 12
const TAG_LENGTH = 16
export const VAULT_KEY_BYTES = 32
export const VAULT_KEY_WRAP_BYTES = IV_LENGTH + VAULT_KEY_BYTES + TAG_LENGTH

export type VaultKeyCopy = 'pin' | 'account'

/** Best-effort wipe of key material that is no longer needed. */
export function wipe(...buffers: (Uint8Array | null | undefined)[]): void {
  for (const b of buffers) b?.fill(0)
}

async function seal(key: CryptoKey, plaintext: Uint8Array, aad: Uint8Array): Promise<Uint8Array> {
  const iv = crypto.getRandomValues(new Uint8Array(IV_LENGTH))
  const ct = new Uint8Array(
    await crypto.subtle.encrypt(
      { name: 'AES-GCM', iv: iv as BufferSource, additionalData: aad as BufferSource },
      key,
      plaintext as BufferSource,
    ),
  )
  const out = new Uint8Array(iv.length + ct.length)
  out.set(iv, 0)
  out.set(ct, iv.length)
  return out
}

async function open(key: CryptoKey, blob: Uint8Array, aad: Uint8Array): Promise<Uint8Array> {
  if (blob.length < IV_LENGTH + TAG_LENGTH) throw new Error('vault: ciphertext too short')
  const pt = await crypto.subtle.decrypt(
    { name: 'AES-GCM', iv: blob.subarray(0, IV_LENGTH) as BufferSource, additionalData: aad as BufferSource },
    key,
    blob.subarray(IV_LENGTH) as BufferSource,
  )
  return new Uint8Array(pt)
}

// ─── Items and folders ───────────────────────────────────────────────────────

export function itemAAD(userId: string, itemId: string, itemType: string): Uint8Array {
  return encoder.encode(`avikeep-vault-item-v2|${userId}|${itemId}|${itemType}`)
}

export function folderAAD(userId: string, folderId: string): Uint8Array {
  return encoder.encode(`avikeep-vault-folder-v2|${userId}|${folderId}`)
}

export function keyWrapAAD(copy: VaultKeyCopy, userId: string): Uint8Array {
  return encoder.encode(`avikeep-vault-key-v2|${copy}|${userId}`)
}

/** Seals bytes as base64(iv ‖ ct ‖ tag). */
export async function sealVaultBytes(vk: CryptoKey, aad: Uint8Array, bytes: Uint8Array): Promise<string> {
  return toBase64(await seal(vk, bytes, aad))
}

export async function openVaultBytes(vk: CryptoKey, aad: Uint8Array, blobB64: string): Promise<Uint8Array> {
  return open(vk, fromBase64(blobB64), aad)
}

export async function encryptVaultItem(vk: CryptoKey, userId: string, itemId: string, itemType: string, value: unknown): Promise<string> {
  return sealVaultBytes(vk, itemAAD(userId, itemId, itemType), encoder.encode(JSON.stringify(value)))
}

/** Throws if the blob was changed, or belongs to another item, type or account. */
export async function decryptVaultItem<T>(vk: CryptoKey, userId: string, itemId: string, itemType: string, blobB64: string): Promise<T> {
  return JSON.parse(decoder.decode(await openVaultBytes(vk, itemAAD(userId, itemId, itemType), blobB64))) as T
}

export async function encryptVaultFolder(vk: CryptoKey, userId: string, folderId: string, value: unknown): Promise<string> {
  return sealVaultBytes(vk, folderAAD(userId, folderId), encoder.encode(JSON.stringify(value)))
}

export async function decryptVaultFolder<T>(vk: CryptoKey, userId: string, folderId: string, blobB64: string): Promise<T> {
  return JSON.parse(decoder.decode(await openVaultBytes(vk, folderAAD(userId, folderId), blobB64))) as T
}

// ─── The Vault Key ───────────────────────────────────────────────────────────

export function newVaultKeyBytes(): Uint8Array {
  return crypto.getRandomValues(new Uint8Array(VAULT_KEY_BYTES))
}

/** The Vault Key as the page keeps it: usable, but its bytes cannot be read
 * back out (non-extractable). The caller still holds `raw` and should wipe it. */
export function importVaultKey(raw: Uint8Array): Promise<CryptoKey> {
  if (raw.length !== VAULT_KEY_BYTES) throw new Error('vault: wrong key size')
  return crypto.subtle.importKey('raw', raw as BufferSource, { name: 'AES-GCM' }, false, ['encrypt', 'decrypt'])
}

export async function wrapVaultKey(wrapKey: CryptoKey, raw: Uint8Array, copy: VaultKeyCopy, userId: string): Promise<string> {
  if (raw.length !== VAULT_KEY_BYTES) throw new Error('vault: wrong key size')
  return toBase64(await seal(wrapKey, raw, keyWrapAAD(copy, userId)))
}

/** Opens one wrapped copy of the Vault Key. Returns its raw bytes, which the
 * caller must wipe once done. Throws if the copy was changed or is not this
 * account's. */
export async function unwrapVaultKeyBytes(wrapKey: CryptoKey, wrapB64: string, copy: VaultKeyCopy, userId: string): Promise<Uint8Array> {
  const blob = fromBase64(wrapB64)
  if (blob.length !== VAULT_KEY_WRAP_BYTES) throw new Error('vault: malformed key copy')
  const raw = await open(wrapKey, blob, keyWrapAAD(copy, userId))
  if (raw.length !== VAULT_KEY_BYTES) {
    wipe(raw)
    throw new Error('vault: malformed key copy')
  }
  return raw
}

/** The key that wraps the account copy of the Vault Key. It comes from the
 * account's encryption key (AccountKeyContext), which the server never has. */
export async function deriveAccountWrapKey(accountKeyRaw: Uint8Array, userId: string): Promise<CryptoKey> {
  const material = await crypto.subtle.importKey('raw', accountKeyRaw as BufferSource, { name: 'HKDF' }, false, ['deriveKey'])
  return crypto.subtle.deriveKey(
    {
      name: 'HKDF',
      hash: 'SHA-256',
      salt: encoder.encode(`avikeep-vault-account-v2|${userId}`) as BufferSource,
      info: encoder.encode('avikeep-vault-key-account-wrap') as BufferSource,
    },
    material,
    { name: 'AES-GCM', length: 256 },
    false,
    ['encrypt', 'decrypt'],
  )
}
