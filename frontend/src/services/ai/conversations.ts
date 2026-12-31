// services/ai/conversations.ts — saved conversations, end-to-end encrypted.
//
// A conversation is sealed in this browser under a key of its own,
// HKDF(account key, "avikeep-ai-v1"), in the same envelope format as Workspace
// (utils/workspace/envelope.ts) with purposes of its own and the conversation id
// bound into the authenticated data. The server stores and returns opaque text;
// it cannot read a title, cannot read a message, and cannot move one
// conversation's ciphertext into another's row without it failing to open.
//
// Deriving a separate key (rather than reusing the Workspace key) keeps the two
// products' ciphertext domains apart: nothing sealed as a conversation can ever
// be opened as a document, or the reverse.

import { aiApi, type AIConversationWire } from '../../api'
import { openText, sealText } from '../../utils/workspace/envelope'
import { endOpenSteps, forStorage } from './stored'
import type { Conversation, ConversationSummary } from './types'

const AI_HKDF_INFO = 'avikeep-ai-v1'
const encoder = new TextEncoder()

export async function deriveConversationKey(accountKey: Uint8Array): Promise<CryptoKey> {
  const material = await crypto.subtle.importKey('raw', accountKey as BufferSource, { name: 'HKDF' }, false, ['deriveKey'])
  return crypto.subtle.deriveKey(
    { name: 'HKDF', hash: 'SHA-256', salt: new Uint8Array(0) as BufferSource, info: encoder.encode(AI_HKDF_INFO) as BufferSource },
    material,
    { name: 'AES-GCM', length: 256 },
    false,
    ['encrypt', 'decrypt'],
  )
}

export function sealTitle(key: CryptoKey, id: string, title: string): Promise<string> {
  return sealText(key, 'ai-title', id, 0, title)
}

function sealBody(key: CryptoKey, conv: Conversation): Promise<string> {
  return sealText(key, 'ai-body', conv.id, 0, JSON.stringify(forStorage(conv)))
}

/** The conversation as it is at this moment, as it goes to the server. */
export async function sealConversation(key: CryptoKey, conv: Conversation): Promise<{ title_enc: string; body_enc: string }> {
  const [title_enc, body_enc] = await Promise.all([sealTitle(key, conv.id, conv.title), sealBody(key, conv)])
  return { title_enc, body_enc }
}

export async function openBody(key: CryptoKey, id: string, blob: string): Promise<Conversation> {
  const conv = JSON.parse(await openText(key, 'ai-body', id, blob)) as Conversation
  // The id inside must be the row's id: the AAD already guarantees it, this is
  // a guard against a client bug that would otherwise save under the wrong row.
  if (conv.id !== id) throw new Error('conversation id mismatch')
  return endOpenSteps(normalizeConversation(conv))
}

/** Fills in fields older saves may lack, so the rest of the app can rely on them. */
export function normalizeConversation(c: Conversation): Conversation {
  return {
    ...c,
    v: 1,
    transcript: Array.isArray(c.transcript) ? c.transcript : [],
    meta: Array.isArray(c.meta) ? c.meta : [],
    tools: c.tools && typeof c.tools === 'object' ? c.tools : {},
    access: {
      workspace: !!c.access?.workspace,
      shareAll: !!c.access?.shareAll,
      sharedDocs: Array.isArray(c.access?.sharedDocs) ? c.access.sharedDocs : [],
      files: !!c.access?.files,
      sharedFiles: Array.isArray(c.access?.sharedFiles) ? c.access.sharedFiles : [],
      settings: !!c.access?.settings,
      shareAllFiles: !!c.access?.shareAllFiles,
    },
    ...(c.agent === 'xwork' ? { agent: 'xwork' as const } : {}),
  }
}

export async function summarize(key: CryptoKey, wire: AIConversationWire): Promise<ConversationSummary> {
  let title = ''
  let unreadable = false
  try {
    title = await openText(key, 'ai-title', wire.id, wire.title_enc)
  } catch {
    unreadable = true
  }
  return {
    id: wire.id, title, pinned: wire.pinned, updatedAt: wire.updated_at,
    sizeBytes: wire.size_bytes, ...(unreadable ? { unreadable } : {}),
  }
}

export async function listConversations(key: CryptoKey): Promise<ConversationSummary[]> {
  const { data } = await aiApi.listConversations()
  return Promise.all(data.conversations.map((c) => summarize(key, c)))
}

export async function loadConversation(key: CryptoKey, id: string): Promise<{ conversation: Conversation; revision: number }> {
  const { data } = await aiApi.getConversation(id)
  if (!data.body_enc) throw new Error('empty conversation')
  const conversation = await openBody(key, id, data.body_enc)
  // Renaming changes the title beside the text, not the one in it.
  const { title, unreadable } = await summarize(key, data)
  if (!unreadable) conversation.title = title
  return { conversation, revision: data.revision }
}
