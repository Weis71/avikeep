// The way to the AI services: one request per turn of the conversation. The
// conversation and the tools are in the browser (services/ai); the server adds
// the service's key and passes the answer on. Saved conversations are
// ciphertext.
import type { ChatRequest, ModelsResponse, StreamEvent } from '../services/ai/types'
import { announce, api, writeHeaders } from './http'

export interface AIConversationWire {
  id: string
  title_enc: string
  body_enc?: string
  size_bytes: number
  revision: number
  pinned: boolean
  created_at: string
  updated_at: string
}

/** /api/ai/chat said no before the answer began. */
export class AIRequestError extends Error {
  constructor(readonly status: number, readonly code: string, message: string, readonly retryAfter = 0) {
    super(message)
    this.name = 'AIRequestError'
  }
}

export const aiApi = {
  models: () => api.get<ModelsResponse>('/ai/models'),

  /** One turn. Every event goes to `onEvent` as it arrives; ends with the
   *  answer. An AbortError when `signal` fires. */
  async streamChat(body: ChatRequest, onEvent: (event: StreamEvent) => void, signal?: AbortSignal): Promise<void> {
    const res = await fetch('/api/ai/chat', {
      method: 'POST', headers: { 'Content-Type': 'application/json', ...writeHeaders() }, body: JSON.stringify(body), signal,
    })
    if (!res.ok || !res.body) {
      const said = await res.json().catch(() => ({})) as { error?: string; code?: string }
      announce(said.code ?? '')
      throw new AIRequestError(res.status, said.code ?? '', said.error ?? `The request failed (${res.status}).`, Number(res.headers.get('Retry-After')) || 0)
    }
    const line = (text: string) => {
      if (!text.trim()) return
      let event: StreamEvent
      try { event = JSON.parse(text) } catch { return } // one unreadable line does not end the turn
      onEvent(event)
    }
    const reader = res.body.pipeThrough(new TextDecoderStream()).getReader()
    let rest = ''
    for (;;) {
      const { done, value } = await reader.read()
      if (done) break
      const lines = (rest + value).split('\n')
      rest = lines.pop()!
      lines.forEach(line)
    }
    line(rest)
  },

  listConversations: () => api.get<{ conversations: AIConversationWire[] }>('/ai/conversations'),
  getConversation: (id: string) => api.get<AIConversationWire>(`/ai/conversations/${id}`),
  /** revision 0 makes a new one. REVISION_CONFLICT when it was saved somewhere
   *  else meanwhile: nothing is overwritten. */
  saveConversation: (id: string, data: { title_enc: string; body_enc: string; revision: number }) =>
    api.put<{ revision: number }>(`/ai/conversations/${id}`, data),
  patchConversation: (id: string, data: { title_enc?: string; pinned?: boolean }) => api.patch<void>(`/ai/conversations/${id}`, data),
  deleteConversation: (id: string) => api.delete<void>(`/ai/conversations/${id}`),
}
