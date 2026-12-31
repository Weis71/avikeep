// services/ai/saves.ts — keeps saved conversations up to date while they go on.
//
// A conversation is one object that grows in place. A moment after it changed it
// is sealed and sent, and what could not be sent is tried again. Each one waits
// for itself: opening another conversation loses nothing of the last.
//
// No answer means that nobody knows whether it arrived. The next try would meet
// its own text on the server and take it for a change from another tab, so what
// was sent without an answer is remembered.

import { aiApi } from '../../api'
import { refusalOf } from '../../utils/refusal'
import { sealConversation } from './conversations'
import type { Conversation } from './types'

export type SaveState =
  | 'idle' | 'saving' | 'saved'
  /** Tried again by itself. */
  | 'error'
  /** Tried again with the next change. */
  | 'too_large' | 'full' | 'too_many'
  /** It went on, or was deleted, somewhere else: nothing is saved from here any more. */
  | 'conflict' | 'gone'

/** A moment without a change before it is sent. */
const QUIET_MS = 600
/** How long to wait after the first failure, the second, and so on. */
const PAUSES_MS = [2_000, 4_000, 8_000, 15_000, 30_000]
const REFUSED: Record<string, SaveState> = {
  TOO_LARGE: 'too_large', QUOTA_EXCEEDED: 'full', TOO_MANY: 'too_many', REVISION_CONFLICT: 'conflict', NOT_FOUND: 'gone',
}

interface Kept {
  conversation: Conversation
  /** Of the copy on the server; 0 while there is none. */
  revision: number
  state: SaveState
  /** There is something the server was not sent, or did not take. */
  changed: boolean
  timer?: ReturnType<typeof setTimeout>
  sending: Promise<void> | null
  tries: number
  unanswered: string[]
  /** It is being deleted. */
  held: boolean
}

/** No two sealed texts begin alike. */
const markOf = (sealed: string) => sealed.slice(0, 40)
const over = (k: Kept) => k.state === 'conflict' || k.state === 'gone'
const waits = (k: Kept) => !over(k) && (k.changed || !!k.sending)

export class Saves {
  private readonly kept = new Map<string, Kept>()

  /** `tell` is called with the id whenever the state of one changes. */
  constructor(private readonly key: () => CryptoKey | null, private readonly tell: (id: string) => void) {}

  /** `revision`: of the copy on the server this one was read from, 0 for a new one. */
  keep(conversation: Conversation, revision: number): void {
    clearTimeout(this.kept.get(conversation.id)?.timer)
    this.kept.set(conversation.id, { conversation, revision, state: 'idle', changed: false, sending: null, tries: 0, unanswered: [], held: false })
  }

  state(id: string | null): SaveState { return (id && this.kept.get(id)?.state) || 'idle' }

  /** Something would be lost with this page. */
  get pending(): boolean { return [...this.kept.values()].some(waits) }

  /** The conversation as it is here, while the server does not have all of it. */
  unsaved(id: string): Conversation | null {
    const k = this.kept.get(id)
    return k && waits(k) ? k.conversation : null
  }

  /** The conversation changed. */
  later(id: string, delay = QUIET_MS): void {
    const k = this.kept.get(id)
    if (!k) return
    k.changed = true
    k.tries = 0
    this.at(k, delay)
  }

  /** Sends what is new, and ends when the server has it or said why not. */
  async now(id: string): Promise<void> {
    const k = this.kept.get(id)
    if (!k) return
    clearTimeout(k.timer)
    while (k.sending) await k.sending
    if (!k.changed || k.held || over(k)) return
    await (k.sending = this.send(k).finally(() => { k.sending = null }))
  }

  async all(): Promise<void> {
    await Promise.all([...this.kept.keys()].map((id) => this.now(id)))
  }

  /** Deletes a conversation. Nothing still on its way may bring it back. */
  async remove(id: string): Promise<void> {
    const k = this.kept.get(id)
    if (k) {
      k.held = true
      clearTimeout(k.timer)
      while (k.sending) await k.sending
    }
    try {
      await aiApi.deleteConversation(id)
    } catch (err) {
      if (refusalOf(err).status !== 404) {
        if (k) {
          k.held = false
          if (k.changed) this.at(k, 0)
        }
        throw err
      }
    }
    clearTimeout(k?.timer)
    this.kept.delete(id)
  }

  /** Somebody else signed in. */
  clear(): void { this.kept.clear() }

  private at(k: Kept, delay: number): void {
    clearTimeout(k.timer)
    k.timer = setTimeout(() => { void this.now(k.conversation.id) }, delay)
  }

  private turn(k: Kept, state: SaveState): void {
    k.state = state
    this.tell(k.conversation.id)
  }

  private async send(k: Kept): Promise<void> {
    const key = this.key()
    if (!key) return
    k.changed = false
    this.turn(k, 'saving')
    try {
      const sealed = await sealConversation(key, k.conversation)
      k.revision = await this.put(k, sealed)
      k.unanswered = []
      k.tries = 0
      if (!k.changed) this.turn(k, 'saved') // otherwise it goes on in a moment
    } catch (err) {
      const refused = REFUSED[refusalOf(err).code]
      k.changed = true
      if (!refused) this.at(k, PAUSES_MS[Math.min(k.tries++, PAUSES_MS.length - 1)])
      this.turn(k, refused ?? 'error')
    }
  }

  private async put(k: Kept, sealed: { title_enc: string; body_enc: string }): Promise<number> {
    const { id } = k.conversation
    const save = async () => {
      try {
        return (await aiApi.saveConversation(id, { ...sealed, revision: k.revision })).data.revision
      } catch (err) {
        if ([0, 502, 504].includes(refusalOf(err).status)) k.unanswered.push(markOf(sealed.body_enc))
        throw err
      }
    }
    try {
      return await save()
    } catch (err) {
      if (refusalOf(err).code !== 'REVISION_CONFLICT') throw err
      const { data } = await aiApi.getConversation(id)
      if (!k.unanswered.includes(markOf(data.body_enc ?? ''))) throw err
      k.revision = data.revision // it was one's own that had arrived
      return save()
    }
  }
}
