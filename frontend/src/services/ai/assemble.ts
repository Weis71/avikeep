// services/ai/assemble.ts — turns one streamed model turn into a message.
//
// The gateway streams a turn as numbered pieces: text and reasoning arrive as
// deltas, tool calls first as a provisional "starting" event and then complete,
// and finished reasoning blocks (with the signatures some providers need back)
// at the end. This class is the one place that knows how those fit together,
// so both the live view and the transcript come from the same arithmetic.
//
// Two rules matter beyond bookkeeping:
//
//   • A tool call is real only when its `tool_use` event arrives. A provider
//     that switches models mid-turn (Claude's server-side fallback) can start a
//     call and then abandon it; the gateway then never completes it, and it
//     must not run.
//   • Reasoning is sent back only as the provider gave it (a `block` event).
//     Reasoning text that arrived without one is for display only: sending it
//     back as if it were a signed block would be rejected, and editing it would
//     invalidate it.

import type { Notice, StopReason, StreamEvent, Usage, WireBlock } from './types'

export interface LiveSegment {
  index: number
  kind: 'text' | 'thinking' | 'tool'
  text: string
  toolId?: string
  toolName?: string
  /** The call is complete (its input has arrived). */
  toolReady?: boolean
}

export interface TurnError {
  code: string
  message: string
  retryAfter?: number
}

export class TurnAssembler {
  model = ''
  provider = ''
  notices: Notice[] = []
  usage: Usage | undefined
  stopReason: StopReason | undefined
  error: TurnError | undefined
  /** When the first reasoning and the first visible output arrived (ms since epoch). */
  thinkingSince: number | undefined
  firstOutputAt: number | undefined

  private readonly started: number
  private segs = new Map<number, LiveSegment>()
  private finished = new Map<number, WireBlock>()
  private calls = new Map<number, WireBlock>()
  /** Tool calls whose input was not valid JSON (usually cut off), by id. */
  readonly invalidInputs = new Map<string, string>()

  constructor(now = Date.now()) {
    this.started = now
  }

  /** Applies one event. Returns true when what is on screen changed. */
  apply(ev: StreamEvent, now = Date.now()): boolean {
    switch (ev.type) {
      case 'start':
        this.model = ev.model
        this.provider = ev.provider
        return false
      case 'text': {
        if (!ev.text) return false
        this.firstOutputAt ??= now
        const seg = this.segment(ev.index, 'text')
        seg.text += ev.text
        return true
      }
      case 'thinking': {
        if (!ev.text) return false
        this.thinkingSince ??= now
        const seg = this.segment(ev.index, 'thinking')
        seg.text += ev.text
        return true
      }
      case 'block':
        if (ev.block) this.finished.set(ev.index, ev.block)
        return false
      case 'tool_use_start': {
        this.firstOutputAt ??= now
        const seg = this.segment(ev.index, 'tool')
        seg.toolId = ev.id
        seg.toolName = ev.name
        return true
      }
      case 'tool_use': {
        this.firstOutputAt ??= now
        const seg = this.segment(ev.index, 'tool')
        seg.toolId = ev.id
        seg.toolName = ev.name
        seg.toolReady = true
        let input: unknown = ev.input
        if (ev.invalid_json !== undefined) {
          this.invalidInputs.set(ev.id, ev.invalid_json)
          input = {}
        }
        if (input === undefined || input === null) input = {}
        this.calls.set(ev.index, {
          type: 'tool_use', id: ev.id, name: ev.name, input,
          ...(ev.meta && Object.keys(ev.meta).length ? { meta: ev.meta } : {}),
        })
        return true
      }
      case 'notice':
        this.notices.push({ code: ev.code, model: ev.model, message: ev.message })
        return true
      case 'usage':
        this.usage = ev.usage
        return false
      case 'done':
        this.stopReason = ev.stop_reason
        return true
      case 'error':
        this.error = { code: ev.code, message: ev.message, retryAfter: ev.retry_after }
        return true
      default:
        return false
    }
  }

  private segment(index: number, kind: LiveSegment['kind']): LiveSegment {
    let seg = this.segs.get(index)
    if (!seg || seg.kind !== kind) {
      seg = { index, kind, text: '' }
      this.segs.set(index, seg)
    }
    return seg
  }

  /** What to draw while the turn streams, in order. Provisional tool calls included. */
  segments(): LiveSegment[] {
    return [...this.segs.values()].sort((a, b) => a.index - b.index)
  }

  /** Everything the model reasoned, for display. */
  thinkingText(): string {
    return this.segments()
      .filter((s) => s.kind === 'thinking' && s.text.trim())
      .map((s) => s.text.trim())
      .join('\n\n')
  }

  /** Seconds between the start of the turn and its first visible output, when it reasoned first. */
  thoughtSeconds(): number | undefined {
    if (this.thinkingSince === undefined) return undefined
    const end = this.firstOutputAt ?? Date.now()
    return Math.max(1, Math.round((end - this.started) / 1000))
  }

  /** The completed tool calls, in order. */
  toolCalls(): WireBlock[] {
    return [...this.calls.entries()].sort((a, b) => a[0] - b[0]).map(([, b]) => b)
  }

  /**
   * The blocks to append to the transcript.
   *
   * `stopped` is a turn the person interrupted: only its text is kept. A
   * reasoning block from a cut-off answer, or a tool call that was never run,
   * has nothing to stand on in the next request.
   */
  finalBlocks({ stopped = false }: { stopped?: boolean } = {}): WireBlock[] {
    const indexes = new Set<number>([...this.segs.keys(), ...this.finished.keys(), ...this.calls.keys()])
    const out: WireBlock[] = []
    for (const i of [...indexes].sort((a, b) => a - b)) {
      const finished = this.finished.get(i)
      if (finished) {
        if (!stopped) out.push(finished)
        continue
      }
      const call = this.calls.get(i)
      if (call) {
        if (!stopped) out.push(call)
        continue
      }
      const seg = this.segs.get(i)
      if (seg?.kind === 'text' && seg.text.trim()) out.push({ type: 'text', text: seg.text })
    }
    return out
  }

  /** Visible text of the turn, joined. */
  text(): string {
    return this.segments().filter((s) => s.kind === 'text').map((s) => s.text).join('')
  }
}
