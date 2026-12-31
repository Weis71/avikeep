// services/ai/agent.ts — one request, from the person's message to the answer.
//
// The loop is the classic one: send the conversation, stream the model's turn,
// and if it asked for tools, run them here in the browser and send the results
// back, until the model answers without asking for anything. What is specific
// to AVIkeep is around the edges:
//
//   • The transcript is append-only. Earlier messages are never rewritten,
//     because some providers bind their reasoning to the exact history that
//     produced it, and a prompt cache is a prefix match. What a particular model
//     cannot take (pictures for a model without vision, tool calls in chat mode)
//     is adapted in the REQUEST, never in the stored transcript.
//   • A turn that fails is not appended at all, so "Retry" simply sends the same
//     conversation again. A turn the person stopped keeps the text they already
//     saw, and nothing else.
//   • The loop is bounded. After MAX_STEPS model turns it pauses and the person
//     decides whether it continues.
//
// No React and no network here: both come in through TurnDeps, which is what
// lets the loop be tested with a scripted model.

import { TurnAssembler, type TurnError } from './assemble'
import { AGENT_TOOLS } from './agentTools'
import type { AIModel, ChatRequest, Conversation, MessageMeta, StreamEvent, WireBlock, WireMessage } from './types'
import { XWORK_TOOLS } from './xwork/tools'

export const MAX_STEPS = 25

/**
 * XWork: base64 characters of files one request may carry (the server accepts
 * 24 MB). When the files read in a conversation add up to more, the oldest are
 * described instead of sent, newest kept, so the conversation never becomes
 * impossible to continue.
 */
export const XWORK_FILE_BUDGET = 18 * 1024 * 1024

export interface ToolCall {
  id: string
  name: string
  input: unknown
  invalidJson?: string
}

export interface TurnDeps {
  stream(req: ChatRequest, onEvent: (e: StreamEvent) => void, signal: AbortSignal): Promise<void>
  /** Runs the calls and returns one tool_result block per call, in the same order. */
  executeTools(calls: ToolCall[], signal: AbortSignal): Promise<WireBlock[]>
  /** The in-flight turn changed (or ended, with null). */
  onLive(turn: TurnAssembler | null): void
  /** The conversation was appended to and should be saved. */
  onCommit(): void
  now?: () => number
  /** Time (ms since epoch) after which no new step starts: the run pauses with 'time_limit'. */
  deadline?: number
}

export type TurnStatus = 'done' | 'stopped' | 'error' | 'refused' | 'step_limit' | 'max_tokens' | 'time_limit'

export interface TurnOutcome {
  status: TurnStatus
  error?: TurnError
}

// ── Building the request ──────────────────────────────────────────────────────

function toolNames(transcript: WireMessage[]): Map<string, string> {
  const names = new Map<string, string>()
  for (const m of transcript) for (const b of m.content) if (b.type === 'tool_use' && b.id) names.set(b.id, b.name ?? 'tool')
  return names
}

/**
 * Adapts the stored transcript to what this model and mode can take. Returns a
 * new array; the transcript itself is untouched.
 */
export function adaptMessages(transcript: WireMessage[], model: AIModel, agent: boolean): WireMessage[] {
  const names = agent ? null : toolNames(transcript)
  const out: WireMessage[] = []
  for (const m of transcript) {
    const content: WireBlock[] = []
    for (const b of m.content) {
      if (b.type === 'image' && !model.vision) {
        content.push({ type: 'text', text: '[An image was attached here, which this model cannot see.]' })
      } else if (b.type === 'document' && b.data && !model.pdf) {
        content.push({ type: 'text', text: `[The PDF "${b.title ?? 'file'}" was attached here, which this model cannot read.]` })
      } else if (!agent && b.type === 'tool_use') {
        content.push({ type: 'text', text: `[Used the tool ${b.name ?? ''}]` })
      } else if (!agent && b.type === 'tool_result') {
        const text = (b.content ?? '').slice(0, 4000)
        content.push({ type: 'text', text: `[Result of ${names?.get(b.tool_use_id ?? '') ?? 'a tool'}${b.is_error ? ' (failed)' : ''}: ${text}]` })
      } else {
        content.push(b)
      }
    }
    if (!content.length) continue
    // Adapting can leave two messages from the same side next to each other; merge them.
    const prev = out[out.length - 1]
    if (prev && prev.role === m.role) prev.content = [...prev.content, ...content]
    else out.push({ role: m.role, content })
  }
  return out
}

/**
 * Keeps the newest files (PDFs, images) within `budget` base64 characters and
 * replaces older ones with a note. Returns new arrays; the input is untouched.
 */
export function limitFiles(messages: WireMessage[], budget: number): WireMessage[] {
  let used = 0
  const out = messages.map((m) => ({ ...m, content: [...m.content] }))
  for (let i = out.length - 1; i >= 0; i -= 1) {
    const content = out[i].content
    for (let j = content.length - 1; j >= 0; j -= 1) {
      const b = content[j]
      if (!b.data) continue
      if (used + b.data.length <= budget) { used += b.data.length; continue }
      if (b.type === 'tool_result') {
        const { data: _d, media_type: _m, title: _t, ...rest } = b
        content[j] = { ...rest, content: `${b.content ?? ''}\n[The file that was attached to this result is left out of this request to keep it within its size limit. Read it again with read_file if you need it.]` }
      } else {
        content[j] = { type: 'text', text: `[A file ("${b.title ?? (b.type === 'image' ? 'an image' : 'a PDF')}") was attached here. It is left out of this request to keep it within its size limit.]` }
      }
    }
  }
  return out
}

export function buildRequest(conv: Conversation, model: AIModel): ChatRequest {
  if (conv.agent === 'xwork') {
    // A dedicated agent: the server answers with XWork's own model and
    // instructions, whatever `model` says, and never with another model.
    return {
      agent: 'xwork',
      model: model.id,
      mode: 'agent',
      language: conv.language,
      messages: limitFiles(adaptMessages(conv.transcript, model, true), XWORK_FILE_BUDGET),
      tools: XWORK_TOOLS,
    }
  }
  const agent = conv.mode === 'agent' && model.tools
  return {
    model: model.id,
    mode: agent ? 'agent' : 'chat',
    language: conv.language,
    messages: adaptMessages(conv.transcript, model, agent),
    ...(agent ? { tools: AGENT_TOOLS } : {}),
  }
}

// ── The loop ──────────────────────────────────────────────────────────────────

function errorFrom(err: unknown): TurnError {
  const e = err as { code?: string; message?: string; retryAfter?: number; status?: number; name?: string }
  if (e?.name === 'AIRequestError') return { code: e.code || `http_${e.status}`, message: e.message ?? '', retryAfter: e.retryAfter }
  return { code: 'network', message: 'The connection to AVIkeep was interrupted.' }
}

export async function runTurn(conv: Conversation, model: AIModel, deps: TurnDeps, signal: AbortSignal): Promise<TurnOutcome> {
  const now = deps.now ?? Date.now
  for (let step = 0; step < MAX_STEPS; step++) {
    const last = conv.transcript[conv.transcript.length - 1]
    if (!last || last.role !== 'user') return { status: 'done' }
    if (step > 0 && deps.deadline !== undefined && now() > deps.deadline) return { status: 'time_limit' }

    const turn = new TurnAssembler(now())
    deps.onLive(turn)
    let failure: unknown
    try {
      await deps.stream(buildRequest(conv, model), (e) => { if (turn.apply(e, now())) deps.onLive(turn) }, signal)
    } catch (err) {
      failure = err
    }
    deps.onLive(null)

    if (signal.aborted) {
      const blocks = turn.finalBlocks({ stopped: true })
      if (blocks.length) {
        conv.transcript.push({ role: 'assistant', content: blocks })
        conv.meta.push(metaFor(turn, model, now, { stopped: true }))
        deps.onCommit()
      }
      return { status: 'stopped' }
    }
    if (failure) return { status: 'error', error: errorFrom(failure) }
    if (turn.error) return { status: 'error', error: turn.error }
    if (!turn.stopReason) return { status: 'error', error: { code: 'incomplete', message: 'The answer ended before it was complete.' } }

    let blocks = turn.finalBlocks()
    const refused = turn.stopReason === 'refusal'
    // After a refusal nothing the model started is run: drop its tool calls so
    // the transcript never holds a call without a result.
    if (refused) blocks = blocks.filter((b) => b.type !== 'tool_use')
    if (blocks.length) {
      conv.transcript.push({ role: 'assistant', content: blocks })
      conv.meta.push(metaFor(turn, model, now))
      deps.onCommit()
    }
    if (refused) return { status: 'refused' }

    const calls: ToolCall[] = blocks
      .filter((b) => b.type === 'tool_use' && b.id)
      .map((b) => ({ id: b.id as string, name: b.name ?? '', input: b.input, invalidJson: turn.invalidInputs.get(b.id as string) }))
    if (calls.length) {
      const results = await deps.executeTools(calls, signal)
      conv.transcript.push({ role: 'user', content: results })
      conv.meta.push({ at: new Date(now()).toISOString() })
      deps.onCommit()
      if (signal.aborted) return { status: 'stopped' }
      continue
    }
    if (turn.stopReason === 'max_tokens') return { status: 'max_tokens' }
    return { status: 'done' }
  }
  return { status: 'step_limit' }
}

function metaFor(turn: TurnAssembler, model: AIModel, now: () => number, extra: Partial<MessageMeta> = {}): MessageMeta {
  const thinking = turn.thinkingText()
  return {
    at: new Date(now()).toISOString(),
    model: turn.model || model.id,
    ...(turn.usage ? { usage: turn.usage } : {}),
    ...(turn.notices.length ? { notices: turn.notices } : {}),
    ...(thinking ? { thinking } : {}),
    ...(turn.thoughtSeconds() ? { thoughtSeconds: turn.thoughtSeconds() } : {}),
    ...extra,
  }
}
