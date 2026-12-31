// workspace/saving.ts — what somebody types, on its way to the server.
//
// One save at a time, and always the newest text: two at once would refuse each
// other. What could not be saved waits here and is tried again, also after the
// document was closed (useText.ts). Nothing that was typed is given up without
// the person saying so.
//
// "Somebody else changed it" is said only when that is so. A document that got
// a new key has a new revision and the same text, and a save whose answer was
// lost did arrive: both look like somebody else's change until the texts are
// compared.
//
// Without React, so that tests can play the server.

import { localRefusal, refusalOf } from '../../utils/refusal'
import { rereader } from '../../utils/rereader'
import { toHex } from '../../utils/workspace/bytes'
import type { DocumentModel } from '../../utils/workspace/provider'

export interface ServerText { text: string; revision: number }

export interface TextServer {
  read: () => Promise<ServerText>
  /** Puts a text in the place of the one at `revision` (0: of whatever is
   *  there) and answers the new revision. */
  write: (text: string, revision: number, restored?: boolean) => Promise<number>
}

export type SaveState =
  /** Nothing was typed here yet. */
  | { is: 'idle' }
  | { is: 'unsaved' }
  | { is: 'saving' }
  | { is: 'saved' }
  /** `tries` in a row; tried again by itself unless `lasting`. */
  | { is: 'failed'; why: unknown; tries: number; lasting: boolean }
  /** Somebody else changed the text, too: the person decides. */
  | { is: 'conflict' }
  /** From here it cannot be saved any more. */
  | { is: 'stopped'; why: unknown }

/** Saved after this long without a change … */
const QUIET_MS = 1200
/** … and at the latest after this long, for somebody who does not pause. */
const LATEST_MS = 10_000
/** How long to wait after the first failure, the second, and so on. */
const PAUSES_MS = [2_000, 4_000, 8_000, 15_000, 30_000]
/** Refusals that no other try and no other text would change. */
const FINAL = new Set(['NOT_FOUND', 'READ_ONLY', 'ALREADY_COLLABORATIVE'])

export class Saving {
  /** Shows a text that came from the server. */
  onText: (text: string) => void = () => {}

  private state: SaveState = { is: 'idle' }
  private readonly listeners = new Set<() => void>()
  /** The newest text that is not on the server, and the one on its way there. */
  private waiting: DocumentModel | null = null
  private sending: DocumentModel | null = null
  private running: Promise<void> | null = null
  private since = 0
  private timer: ReturnType<typeof setTimeout> | undefined
  private failures = 0
  /** The person wants their text there, whatever it replaces. */
  private over = false
  /** Texts that were sent without an answer: one of them may have arrived. */
  private readonly unanswered = new Set<string>()

  private constructor(private readonly server: TextServer, private revision: number, private known: string) {}

  /** Reads the text and answers it with what saves the changes to it. */
  static async open(server: TextServer): Promise<{ saving: Saving; text: string }> {
    const { text, revision } = await server.read()
    return { saving: new Saving(server, revision, await digestOf(text)), text }
  }

  readonly get = (): SaveState => this.state
  readonly subscribe = (tell: () => void): (() => void) => {
    this.listeners.add(tell)
    return () => { this.listeners.delete(tell) }
  }

  /** What was typed last, while the server does not have it. */
  get pending(): DocumentModel | null { return this.waiting ?? this.sending }
  /** The revision of the text on the server, as far as this browser knows. */
  get at(): number { return this.revision }

  // ── Typing ─────────────────────────────────────────────────────────────────

  changed(model: DocumentModel): void {
    if (!this.waiting) this.since = performance.now()
    this.waiting = model
    const { is } = this.state
    // It goes along as soon as that is over.
    if (is === 'conflict' || is === 'stopped' || this.running || (is === 'failed' && this.timer)) return
    this.set({ is: 'unsaved' })
    this.plan()
  }

  /** Saves without waiting for a pause. True when the server has everything. */
  async now(): Promise<boolean> {
    for (;;) {
      while (this.running) await this.running
      if (!this.waiting) return true
      if (this.state.is === 'conflict' || this.state.is === 'stopped') return false
      await this.save()
      if (this.state.is === 'failed') return false
    }
  }

  private plan(pause = Math.max(0, Math.min(QUIET_MS, this.since + LATEST_MS - performance.now()))): void {
    clearTimeout(this.timer)
    this.timer = setTimeout(() => void this.save(), pause)
  }

  private save(): Promise<void> {
    clearTimeout(this.timer)
    this.timer = undefined
    return (this.running ??= this.once().finally(() => { this.running = null }))
  }

  private async once(): Promise<void> {
    const model = this.waiting
    if (!model) return
    this.waiting = null
    this.sending = model
    this.set({ is: 'saving' })
    try {
      await this.put(JSON.stringify(model))
      this.failures = 0
      this.sending = null
      if (!this.pending) return this.set({ is: 'saved' })
      this.set({ is: 'unsaved' })
      this.plan()
    } catch (err) {
      this.sending = null
      this.waiting = this.pending ?? model
      this.refused(err)
    }
  }

  private async put(text: string): Promise<void> {
    const digest = await digestOf(text)
    // Typed and taken back again is nothing to send.
    for (let tries = 1; digest !== this.known; tries++) {
      this.unanswered.add(digest)
      try {
        this.revision = await this.server.write(text, this.over ? 0 : this.revision)
        this.known = digest
      } catch (err) {
        if (refusalOf(err).code !== 'REVISION_CONFLICT' || tries > 3) throw err
        if (!await this.adopt(await this.server.read())) continue
        this.set({ is: 'conflict' })
        throw err
      }
    }
    this.over = false
    this.unanswered.clear()
  }

  private refused(err: unknown): void {
    if (this.state.is === 'conflict') return
    const { status, code, retryAfterSeconds } = refusalOf(err)
    if (status === 404 || FINAL.has(code)) return this.set({ is: 'stopped', why: err })
    const pause = PAUSES_MS[Math.min(this.failures++, PAUSES_MS.length - 1)]
    const lasting = code === 'TOO_LARGE' // only another text helps
    if (!lasting) this.plan(Math.max(pause, retryAfterSeconds * 1000))
    this.set({ is: 'failed', why: err, tries: this.failures, lasting })
  }

  // ── What others do ─────────────────────────────────────────────────────────

  /** The server has this revision now. */
  heard(revision: number): void { if (revision > this.revision) void this.look() }

  /** Finds out whether there is another text, as after a time without news. */
  readonly look = rereader(() => this.compare())

  private async compare(): Promise<void> {
    while (this.running) await this.running
    if (this.state.is === 'conflict' || this.state.is === 'stopped') return
    const there = await this.server.read().catch(() => null)
    // A save that began meanwhile finds out itself.
    if (!there || this.running || there.revision <= this.revision) return
    if (!await this.adopt(there)) return
    if (!this.pending) return this.onText(there.text)
    clearTimeout(this.timer)
    this.timer = undefined
    this.set({ is: 'conflict' })
  }

  /** Takes note of what the server has. True when it is neither the text known
   *  before nor one that was sent from here. */
  private async adopt(there: ServerText): Promise<boolean> {
    const digest = await digestOf(there.text)
    const other = digest !== this.known && !this.unanswered.has(digest)
    this.revision = there.revision
    this.known = digest
    return other
  }

  /** Puts what was typed here over the other text, which stays among the
   *  earlier versions. */
  keepMine(): Promise<boolean> {
    this.over = true
    this.set({ is: 'unsaved' })
    return this.now()
  }

  /** Gives up what was typed here for the other text. */
  async takeTheirs(): Promise<void> {
    const there = await this.server.read()
    await this.adopt(there)
    this.giveUp()
    this.onText(there.text)
  }

  /** Saves what waits, and fails with the reason when that cannot be done. */
  async settle(): Promise<void> {
    if (await this.now()) return
    throw this.state.is === 'failed' || this.state.is === 'stopped' ? this.state.why : localRefusal('REVISION_CONFLICT')
  }

  /** Puts an earlier text back. The one until now stays among the versions. */
  async restore(text: string): Promise<void> {
    await this.settle()
    const digest = await digestOf(text)
    const put = this.server.write(text, this.revision, true).then((revision) => { this.revision = revision; this.known = digest })
    this.running = put.catch(() => {}).finally(() => { this.running = null })
    await put
    this.giveUp()
    this.set({ is: 'saved' })
    this.onText(text)
  }

  /** Forgets what was not saved. */
  giveUp(): void {
    clearTimeout(this.timer)
    this.timer = undefined
    this.waiting = null
    this.over = false
    this.failures = 0
    this.unanswered.clear()
    this.set({ is: 'idle' })
  }

  private set(state: SaveState): void {
    this.state = state
    for (const tell of [...this.listeners]) tell()
  }
}

/** Texts are compared by this, so that no second copy of a long one is kept. */
async function digestOf(text: string): Promise<string> {
  return toHex(new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text))))
}
