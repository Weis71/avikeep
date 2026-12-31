// The part of the server the assistant talks to, played: it keeps conversations
// it cannot read (backend/internal/db/ai.go) and passes a request on to a model
// (backend/internal/api/ai_turn.go), which follows a script here.
import type { AgentInfo, AIModel, ChatRequest, StreamEvent, WireMessage } from '../../src/services/ai/types'
import type { Answer, Sent } from './server'

interface Row { title_enc: string; body_enc: string; revision: number; pinned: boolean; updated_at: string }
type Turn = StreamEvent[] | ((request: ChatRequest, signal: AbortSignal) => StreamEvent[] | Promise<StreamEvent[]>)

/** What a conversation has to be like for any service to go on with it. */
function wrong(messages: WireMessage[]): string {
  if (messages[0]?.role !== 'user' || messages.at(-1)?.role !== 'user') return 'a conversation starts and ends with a message of the person'
  let open = new Set<string>()
  for (const m of messages) {
    const asked = new Set<string>()
    for (const b of m.content) {
      if (b.type === 'tool_use') asked.add(b.id!)
      if (b.type === 'tool_result' && !open.delete(b.tool_use_id!)) return "a tool's result belongs to no call"
    }
    if (open.size) return "a tool's call has no result"
    open = asked
  }
  return ''
}

export class Assistant {
  readonly rows = new Map<string, Row>()
  models: AIModel[] = []
  agents: AgentInfo[] = []
  /** What the model does, one turn after the other. */
  readonly script: Turn[] = []
  readonly requests: ChatRequest[] = []
  /** What happens to the next saves: 'lost' keeps the text and gives no answer. */
  readonly trouble: ('lost' | Answer)[] = []
  /** Saves wait for it. */
  hold: Promise<void> | null = null
  /** Method, conversation, and the revision a save was made for. */
  readonly log: string[] = []
  private clock = 0

  constructor() {
    globalThis.fetch = (async (address: string, init: RequestInit) => {
      if (address !== '/api/ai/chat') throw new Error(`nobody answers at ${address}`)
      const request = JSON.parse(String(init.body)) as ChatRequest
      this.requests.push(request)
      const refused = wrong(request.messages)
      if (refused) return Response.json({ code: 'INVALID_REQUEST', error: refused }, { status: 400 })
      const turn = this.script.shift() ?? [{ type: 'error', code: 'unavailable', message: 'the script is over' }]
      const events = typeof turn === 'function' ? await turn(request, init.signal!) : turn
      init.signal?.throwIfAborted()
      return new Response(events.map((e) => `${JSON.stringify(e)}\n`).join('{"type":"ping"}\n'))
    }) as typeof fetch
  }

  /** For server(); `others` answers what is not the assistant's. */
  answer = (others: (r: Sent) => Answer = () => [404]) => async (r: Sent): Promise<Answer> => {
    if (!r.url.startsWith('/ai/')) return others(r)
    if (r.url === '/ai/models') return [200, { models: this.models, agents: this.agents, daily_limit: 300, used_today: this.requests.length }]
    const [, id] = /^\/ai\/conversations(?:\/(.+))?$/.exec(r.url) ?? []
    const wire = ([id, row]: [string, Row]) => ({ id, ...row, size_bytes: row.body_enc.length, created_at: row.updated_at })
    if (!id) return [200, { conversations: [...this.rows].map(wire).map(({ body_enc: _, ...rest }) => rest) }]

    this.log.push(`${r.method} ${id}${r.method === 'put' ? ` ${r.body.revision}` : ''}`)
    if (r.method === 'put') {
      await this.hold
      const trouble = this.trouble.shift()
      if (trouble !== 'lost' && trouble !== undefined) return trouble
      const said = this.save(id, r.body)
      return trouble === 'lost' ? null : said
    }
    const row = this.rows.get(id)
    if (!row) return [404, { code: 'NOT_FOUND', error: 'there is no such conversation' }]
    if (r.method === 'get') return [200, wire([id, row])]
    if (r.method === 'patch') { Object.assign(row, r.body); return [204] }
    this.rows.delete(id)
    return [204]
  }

  private save(id: string, { title_enc, body_enc, revision }: { title_enc: string; body_enc: string; revision: number }): Answer {
    const row = this.rows.get(id)
    if (!row && revision) return [404, { code: 'NOT_FOUND', error: 'there is no such conversation' }]
    if ((row?.revision ?? 0) !== revision) return [409, { code: 'REVISION_CONFLICT', error: 'it was saved somewhere else meanwhile', server_revision: row?.revision }]
    this.clock++
    this.rows.set(id, { title_enc, body_enc, revision: revision + 1, pinned: row?.pinned ?? false, updated_at: new Date(1_780_000_000_000 + this.clock * 1000).toISOString() })
    return [200, { revision: revision + 1 }]
  }
}
