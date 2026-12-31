// services/ai/stored.ts — what of a conversation is saved, and what has to be
// put right when it is opened again.
//
// Pure (no network, no keys), so it is tested in Node; conversations.ts seals
// the result.

import type { Conversation, WireBlock } from './types'

const hasToolFile = (m: Conversation['transcript'][number]) => m.content.some((b) => b.type === 'tool_result' && b.data)

/**
 * What is saved: the conversation without the files XWork's tools passed to the
 * model (PDFs, images). They stay in memory while the conversation is open and
 * can be read again later; saving them would copy every file read into the
 * conversation and quickly pass its size limit. What the person attached to a
 * message themselves is kept, as before.
 */
export function forStorage(conv: Conversation): Conversation {
  if (!conv.transcript.some(hasToolFile)) return conv
  return {
    ...conv,
    transcript: conv.transcript.map((m) => (!hasToolFile(m) ? m : {
      ...m,
      content: m.content.map((b) => {
        if (b.type !== 'tool_result' || !b.data) return b
        const { data: _d, media_type: _m, title: _t, ...rest } = b
        return { ...rest, content: `${b.content ?? ''}\n[The file attached to this result was not kept when the conversation was saved. Read it again with read_file if you need it.]` }
      }),
    })),
  }
}

const INTERRUPTED = 'The page was closed before this step had ended. It may have been carried out all the same: look before you do it again.'

/**
 * A conversation that was left in the middle of a step: the page was closed, or
 * the session ended. The model asked for something and has no answer to it, and
 * no service goes on with a conversation like that. So it gets one here.
 */
export function endOpenSteps(conv: Conversation): Conversation {
  for (const run of Object.values(conv.tools)) {
    if (run.status === 'running' || run.status === 'awaiting') run.status = 'stopped'
  }
  const last = conv.transcript[conv.transcript.length - 1]
  const open = last?.role === 'assistant' ? last.content.filter((b) => b.type === 'tool_use' && b.id) : []
  if (!open.length) return conv
  conv.transcript.push({
    role: 'user',
    content: open.map((b): WireBlock => {
      const run = conv.tools[b.id!]
      const ended = !!run?.finishedAt
      return { type: 'tool_result', tool_use_id: b.id, content: (ended && run.output) || INTERRUPTED, ...(ended && run.status === 'done' ? {} : { is_error: true }) }
    }),
  })
  conv.meta.push({ at: conv.updatedAt })
  return conv
}
