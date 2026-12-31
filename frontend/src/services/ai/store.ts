// services/ai/store.ts — the AI workspace's state, outside React.
//
// Outside React for the same reason as the import store: an agent run can take
// minutes, and the person should be able to look at their files and come back
// to it still running. `useSyncExternalStore` reads it; nothing here needs a DOM
// except what the tools themselves use.
//
// What does NOT survive a reload is a run in progress. Everything already said is
// saved (encrypted) as it happens (saves.ts), so a reload loses at most the turn
// that was streaming.

import { aiApi, itemsApi } from '../../api'
import { inUseWhile } from '../../utils/inUse'
import { beforeSigningOut, onLeaving } from '../../utils/leaving'
import { saveAddress } from '../../utils/saveAddress'
import type { LiveSegment, TurnAssembler, TurnError } from './assemble'
import { runTurn, type ToolCall, type TurnOutcome, type TurnStatus } from './agent'
import { workspaceAttachment, type PendingAttachment } from './attachments'
import { deriveConversationKey, listConversations, loadConversation, sealTitle } from './conversations'
import { READ_ONLY_TOOLS, runTool } from './agentTools'
import type { AppControls } from './appSettings'
import { FilesAccess } from './files'
import { Saves, type SaveState } from './saves'
import type { RunState, Translate } from './tools'
import type {
  AgentId, AgentInfo, AIModel, ChatMode, Conversation, ConversationSummary, Interaction, InteractionAnswer, StreamEvent, WireBlock,
} from './types'
import { WorkspaceAccess, WorkspaceError } from './workspace'
import { MAX_REQUEST_MS, xworkDecision } from './xwork/policy'
import { XWORK_READ_ONLY, runXWorkTool } from './xwork/tools'

export interface LiveView {
  segments: LiveSegment[]
  thinking: string
  startedAt: number
  /** Nothing visible has arrived yet. */
  waiting: boolean
  notices: { code: string; model?: string; message?: string }[]
}

export interface PendingInteraction {
  toolId: string
  interaction: Interaction
}

export type { SaveState } from './saves'

export interface AIState {
  /** 'locked': there is no account key, so conversations can be neither read nor saved. */
  phase: 'idle' | 'loading' | 'ready' | 'locked'
  models: AIModel[]
  modelsError: string | null
  dailyLimit: number
  usedToday: number
  list: ConversationSummary[]
  listError: string | null
  activeId: string | null
  active: Conversation | null
  activeLoading: boolean
  activeError: string | null
  running: boolean
  live: LiveView | null
  pending: PendingInteraction[]
  turnStatus: TurnStatus | null
  turnError: TurnError | null
  /** How it stands with saving the open conversation. */
  save: SaveState
  draftModelId: string
  draftMode: ChatMode
  /** Dedicated agents the server offers (XWork), available or not, with the reason. */
  agents: AgentInfo[]
  /** The agent new conversations start with; null for the general assistant. */
  draftAgent: AgentId | null
  /** The model the person last chose, when it is no longer offered (it was removed): said, never silently replaced. */
  formerModel: string | null
  /** Bumped on every in-place change to the active conversation. */
  version: number
}

export interface AttachOptions {
  userId: string
  getAccountKey: () => Uint8Array | null
  language: string
  t: Translate
  /** What the company decided: how long the Trash keeps files, and how many earlier versions of a file stay. */
  rules: { trashDays: number; versionsKept: number }
}

function initial(): AIState {
  return {
    phase: 'idle', models: [], modelsError: null, dailyLimit: 0, usedToday: 0,
    list: [], listError: null, activeId: null, active: null, activeLoading: false, activeError: null,
    running: false, live: null, pending: [], turnStatus: null, turnError: null,
    save: 'idle', draftModelId: '', draftMode: 'agent', agents: [], draftAgent: null, formerModel: null, version: 0,
  }
}

const PREFS_PREFIX = 'avikeep-ai-prefs:'

function titleFrom(text: string, attachments: PendingAttachment[]): string {
  const line = text.split('\n').map((l) => l.trim()).find(Boolean) ?? ''
  const base = line || attachments[0]?.info.name || ''
  const clean = base.replace(/\s+/g, ' ').trim()
  return clean.length > 64 ? `${clean.slice(0, 61).trimEnd()}…` : clean
}

export class AIStore {
  private state: AIState = initial()
  private readonly listeners = new Set<() => void>()
  private opts: AttachOptions | null = null
  private key: CryptoKey | null = null
  private access: WorkspaceAccess | null = null
  private filesAccess: FilesAccess | null = null
  private controls: AppControls | null = null
  /** What was typed and not sent yet, for somebody who looks at their files in between. */
  draft = ''
  private readonly saves = new Saves(() => this.key, (id) => this.onSave(id))
  private reads = new Map<string, Map<string, number>>()
  private abort: AbortController | null = null
  private resolvers = new Map<string, (a: InteractionAnswer) => void>()

  constructor() {
    if (typeof window === 'undefined') return
    let leaving = false
    onLeaving(() => { leaving = true; this.stop() })
    beforeSigningOut(() => this.saves.all())
    // Somebody waits for it; while it waits for them, nobody may be there.
    inUseWhile(() => this.state.running && !this.state.pending.length)
    window.addEventListener('online', () => { void this.saves.all() })
    window.addEventListener('beforeunload', (e) => {
      if (leaving || (!this.state.running && !this.saves.pending)) return
      e.preventDefault()
      e.returnValue = ''
    })
  }

  subscribe = (listener: () => void): (() => void) => {
    this.listeners.add(listener)
    return () => this.listeners.delete(listener)
  }

  getState = (): AIState => this.state

  private set(patch: Partial<AIState>): void {
    this.state = { ...this.state, ...patch }
    for (const l of this.listeners) l()
  }

  /** Re-renders after an in-place change to the active conversation. */
  private touch(): void {
    this.set({ version: this.state.version + 1 })
  }

  // ── Setup ──────────────────────────────────────────────────────────────────

  /** Called by the view on mount, and whenever something in `opts` changes. Only the first call for a user loads anything. */
  attach(opts: AttachOptions): void {
    const sameUser = this.opts?.userId === opts.userId
    this.opts = opts
    if (sameUser && this.state.phase !== 'idle' && this.state.phase !== 'locked') return
    if (!sameUser) {
      this.stop()
      this.state = initial()
      this.key = null
      this.access = null
      this.filesAccess = null
      this.saves.clear()
      this.reads.clear()
      this.draft = ''
    }
    void this.init()
  }

  get files(): FilesAccess {
    return (this.filesAccess ??= new FilesAccess(() => this.opts?.rules ?? { trashDays: 0, versionsKept: 0 }))
  }

  /** The view registers how settings are read and changed (they live in React contexts). */
  setAppControls(controls: AppControls | null): void {
    this.controls = controls
  }

  get workspace(): WorkspaceAccess {
    return (this.access ??= new WorkspaceAccess(this.opts?.userId ?? '', () => this.opts?.getAccountKey() ?? null))
  }

  private prefs(): { modelId?: string; mode?: ChatMode; agent?: AgentId | null } {
    try {
      return JSON.parse(localStorage.getItem(PREFS_PREFIX + this.opts?.userId) || '{}')
    } catch {
      return {}
    }
  }

  private savePrefs(): void {
    try {
      localStorage.setItem(PREFS_PREFIX + this.opts?.userId, JSON.stringify({ modelId: this.state.draftModelId, mode: this.state.draftMode, agent: this.state.draftAgent }))
    } catch { /* private mode: preferences are a convenience */ }
  }

  private async init(): Promise<void> {
    this.set({ phase: 'loading' })
    await Promise.all([this.loadModels(), this.loadList()])
  }

  async loadModels(): Promise<void> {
    try {
      const { data } = await aiApi.models()
      const prefs = this.prefs()
      const agents = data.agents ?? []
      const pick = data.models.find((m) => m.id === prefs.modelId) ?? data.models.find((m) => m.default) ?? data.models[0]
      // A model the person chose that is no longer offered is named, not silently swapped.
      const former = prefs.modelId && !data.models.some((m) => m.id === prefs.modelId) ? prefs.modelId : null
      const firstLoad = this.state.models.length === 0 && this.state.agents.length === 0
      this.set({
        models: data.models, agents, dailyLimit: data.daily_limit, usedToday: data.used_today, modelsError: null,
        draftModelId: this.state.draftModelId && data.models.some((m) => m.id === this.state.draftModelId) ? this.state.draftModelId : pick?.id ?? '',
        draftMode: prefs.mode ?? this.state.draftMode,
        ...(firstLoad ? {
          formerModel: former,
          draftAgent: prefs.agent && agents.some((a) => a.id === prefs.agent) ? prefs.agent : null,
        } : {}),
      })
    } catch {
      this.set({ modelsError: 'unavailable' })
    }
  }

  private async conversationKey(): Promise<CryptoKey | null> {
    if (this.key) return this.key
    const master = this.opts?.getAccountKey()
    if (!master) return null
    this.key = await deriveConversationKey(master)
    return this.key
  }

  async loadList(): Promise<void> {
    const key = await this.conversationKey()
    if (!key) {
      this.set({ phase: 'locked' })
      return
    }
    try {
      const list = await listConversations(key)
      const onlyHere = this.state.list.filter((c) => this.saves.unsaved(c.id) && !list.some((x) => x.id === c.id))
      this.set({ list: this.sorted([...onlyHere, ...list]), listError: null, phase: 'ready' })
    } catch {
      this.set({ listError: 'unavailable', phase: 'ready' })
    }
  }

  private sorted(list: ConversationSummary[]): ConversationSummary[] {
    return [...list].sort((a, b) => Number(b.pinned) - Number(a.pinned) || b.updatedAt.localeCompare(a.updatedAt))
  }

  private relist(id: string, to: Partial<ConversationSummary>): void {
    this.set({ list: this.sorted(this.state.list.map((c) => (c.id === id ? { ...c, ...to } : c))) })
  }

  private onSave(id: string): void {
    const state = this.saves.state(id)
    if (this.state.activeId === id) this.set({ save: state })
    if (state === 'saving') return
    const here = this.saves.unsaved(id)
    this.relist(id, { unsaved: state !== 'saved', ...(here ? { title: here.title, updatedAt: here.updatedAt } : {}) })
  }

  // ── Conversations ──────────────────────────────────────────────────────────

  /** The agent of the open conversation, or the one a new conversation starts with. */
  currentAgent(): AgentId | null {
    return this.state.active ? this.state.active.agent ?? null : this.state.draftAgent
  }

  agentInfo(id: AgentId | null = this.currentAgent()): AgentInfo | undefined {
    return id ? this.state.agents.find((a) => a.id === id) : undefined
  }

  /**
   * The model the next message goes to. For XWork, its own model. For a
   * conversation whose model is no longer offered: none. The person picks
   * another one; it is never replaced behind their back.
   */
  currentModel(): AIModel | undefined {
    const agent = this.currentAgent()
    if (agent) {
      const info = this.agentInfo(agent)
      if (!info?.available) return undefined
      return {
        id: `anthropic/${info.model}`, provider: 'anthropic', name: info.model, label: info.model_label, vendor: info.vendor,
        tools: true, vision: true, pdf: true, local: false, default: false,
      }
    }
    const active = this.state.active
    if (active) return this.state.models.find((m) => m.id === active.modelId)
    return this.state.models.find((m) => m.id === this.state.draftModelId) ?? this.state.models.find((m) => m.default) ?? this.state.models[0]
  }

  /** The open conversation's model is no longer offered (it was removed). */
  modelMissing(): string | null {
    const active = this.state.active
    if (!active || active.agent || this.state.models.length === 0) return null
    return this.state.models.some((m) => m.id === active.modelId) ? null : active.modelId
  }

  /** Chooses the agent for the next new conversation. An open conversation keeps its own: switching starts a new one. */
  setAgent(agent: AgentId | null): void {
    if (this.state.running) return
    if (agent && !this.state.agents.some((a) => a.id === agent)) return
    this.set({ draftAgent: agent })
    this.savePrefs()
    if (this.state.active && (this.state.active.agent ?? null) !== agent) this.newConversation()
  }

  dismissFormerModel(): void {
    this.set({ formerModel: null })
  }

  newConversation(): void {
    if (this.state.running) return
    this.set({ activeId: null, active: null, activeLoading: false, activeError: null, turnStatus: null, turnError: null, save: 'idle' })
  }

  async open(id: string): Promise<void> {
    if (this.state.running || id === this.state.activeId) return
    const key = await this.conversationKey()
    if (!key) return
    const show = (active: Conversation) => {
      // "New conversation" from here stays with the agent being looked at.
      this.set({ active, activeLoading: false, draftAgent: active.agent ?? null, save: this.saves.state(id) })
    }
    // The server does not have all of it yet: it goes on from here.
    const here = this.saves.unsaved(id)
    this.set({ activeId: id, active: null, activeLoading: !here, activeError: null, turnStatus: null, turnError: null, save: 'idle' })
    if (here) return show(here)
    try {
      const { conversation, revision } = await loadConversation(key, id)
      if (this.state.activeId !== id) return
      this.saves.keep(conversation, revision)
      show(conversation)
    } catch {
      if (this.state.activeId === id) this.set({ activeLoading: false, activeError: 'unreadable' })
    }
  }

  /** Shows a change of the list at once, and takes it back when the server refuses (the error is the caller's). */
  private async change<K extends 'title' | 'pinned'>(id: string, field: K, to: ConversationSummary[K], send: () => Promise<unknown>): Promise<void> {
    const was = this.state.list.find((c) => c.id === id)?.[field]
    if (was === undefined || was === to) return
    const put = (value: ConversationSummary[K]) => {
      this.relist(id, { [field]: value })
      if (field === 'title' && this.state.active?.id === id) { this.state.active.title = String(value); this.touch() }
    }
    put(to)
    try {
      await this.saves.now(id) // a new one has to be there first
      await send()
    } catch (err) {
      if (this.state.list.find((c) => c.id === id)?.[field] === to) put(was)
      throw err
    }
  }

  async rename(id: string, title: string): Promise<void> {
    const key = await this.conversationKey()
    const clean = title.replace(/\s+/g, ' ').trim().slice(0, 120)
    if (!key || !clean) return
    await this.change(id, 'title', clean, async () => aiApi.patchConversation(id, { title_enc: await sealTitle(key, id, clean) }))
  }

  async togglePin(id: string): Promise<void> {
    const pinned = !this.state.list.find((c) => c.id === id)?.pinned
    await this.change(id, 'pinned', pinned, () => aiApi.patchConversation(id, { pinned }))
  }

  /** Deletes a conversation for good. */
  async remove(id: string): Promise<void> {
    if (this.state.running && this.state.activeId === id) return
    await this.saves.remove(id)
    this.reads.delete(id)
    this.set({ list: this.state.list.filter((c) => c.id !== id) })
    if (this.state.activeId === id) this.newConversation()
  }

  setModel(id: string): void {
    if (!this.state.models.some((m) => m.id === id) || this.state.active?.agent) return
    this.set({ draftModelId: id, formerModel: null })
    this.savePrefs()
    if (this.state.active && !this.state.running) {
      this.state.active.modelId = id
      this.touch()
      this.saves.later(this.state.active.id)
    }
  }

  setMode(mode: ChatMode): void {
    if (this.state.active?.agent) return
    this.set({ draftMode: mode })
    this.savePrefs()
    if (this.state.active && !this.state.running) {
      this.state.active.mode = mode
      this.touch()
      this.saves.later(this.state.active.id)
    }
  }

  /** Withdraws permissions for this conversation. What was already shared stays in its history. */
  revokeAccess(): void {
    const c = this.state.active
    if (!c || this.state.running) return
    c.access = { workspace: false, shareAll: false, sharedDocs: [], files: false, sharedFiles: [], settings: false, shareAllFiles: false }
    this.reads.delete(c.id)
    this.touch()
    this.saves.later(c.id)
  }

  // ── Sending ────────────────────────────────────────────────────────────────

  async attachWorkspaceDocument(id: string): Promise<PendingAttachment> {
    return workspaceAttachment(this.workspace, id)
  }

  async send(text: string, attachments: PendingAttachment[]): Promise<void> {
    const trimmed = text.trim()
    if (this.state.running || (!trimmed && attachments.length === 0) || !this.opts) return
    const model = this.currentModel()
    if (!model) return
    if (!(await this.conversationKey())) { this.set({ phase: 'locked' }); return }

    let conv = this.state.active
    if (!conv) {
      const now = new Date().toISOString()
      const agent = this.state.draftAgent
      conv = {
        v: 1, id: crypto.randomUUID(), title: titleFrom(trimmed, attachments), createdAt: now, updatedAt: now,
        modelId: model.id, mode: agent ? 'agent' : this.state.draftMode, language: this.opts.language,
        ...(agent ? { agent } : {}),
        transcript: [], meta: [], tools: {}, access: { workspace: false, shareAll: false, sharedDocs: [], files: false, sharedFiles: [], settings: false },
      }
      this.saves.keep(conv, 0)
      this.set({
        active: conv, activeId: conv.id,
        list: this.sorted([{ id: conv.id, title: conv.title, pinned: false, updatedAt: now, sizeBytes: 0 }, ...this.state.list]),
      })
    }
    if (this.state.save === 'conflict' || this.state.save === 'gone') return

    // Attaching a Workspace document, or selecting a file for XWork, is the
    // person sharing it, explicitly.
    for (const a of attachments) {
      if (a.info.documentId && !conv.access.sharedDocs.includes(a.info.documentId)) {
        conv.access.sharedDocs = [...conv.access.sharedDocs, a.info.documentId]
      }
      if (a.info.fileId && !(conv.access.sharedFiles ?? []).includes(a.info.fileId)) {
        conv.access.sharedFiles = [...(conv.access.sharedFiles ?? []), a.info.fileId]
      }
    }
    const blocks: WireBlock[] = [...attachments.map((a) => a.block), ...(trimmed ? [{ type: 'text' as const, text: trimmed }] : [])]
    const last = conv.transcript[conv.transcript.length - 1]
    if (last?.role === 'user') {
      // The previous turn failed or was stopped after its tools ran: this message
      // joins the last one rather than leaving two in a row from the same side.
      last.content.push(...blocks)
      const meta = conv.meta[conv.transcript.length - 1]
      if (meta && attachments.length) meta.attachments = [...(meta.attachments ?? []), ...attachments.map((a) => a.info)]
    } else {
      conv.transcript.push({ role: 'user', content: blocks })
      conv.meta.push({ at: new Date().toISOString(), ...(attachments.length ? { attachments: attachments.map((a) => a.info) } : {}) })
    }
    conv.modelId = model.id
    this.touch()
    this.saves.later(conv.id, 0)
    await this.run()
  }

  /** Sends the conversation again after a failed turn (it ends with the person's message). */
  async retry(): Promise<void> {
    const conv = this.state.active
    if (!conv || this.state.running) return
    if (conv.transcript[conv.transcript.length - 1]?.role !== 'user') return
    await this.run()
  }

  stop(): void {
    this.abort?.abort()
    for (const [id, resolve] of this.resolvers) { resolve('stopped'); this.resolvers.delete(id) }
    this.set({ pending: [] })
  }

  answer(toolId: string, answer: InteractionAnswer): void {
    const resolve = this.resolvers.get(toolId)
    if (!resolve) return
    this.resolvers.delete(toolId)
    this.set({ pending: this.state.pending.filter((p) => p.toolId !== toolId) })
    resolve(answer)
  }

  private ask(toolId: string, interaction: Interaction, signal: AbortSignal): Promise<InteractionAnswer> {
    if (signal.aborted) return Promise.resolve('stopped')
    const conv = this.state.active
    if (conv?.tools[toolId]) conv.tools[toolId].status = 'awaiting'
    return new Promise<InteractionAnswer>((resolve) => {
      this.resolvers.set(toolId, (a) => {
        if (conv?.tools[toolId]) conv.tools[toolId].status = 'running'
        this.touch()
        resolve(a)
      })
      this.set({ pending: [...this.state.pending, { toolId, interaction }] })
    })
  }

  private liveFrom(turn: TurnAssembler, startedAt: number): LiveView {
    const segments = turn.segments()
    return {
      segments,
      thinking: turn.thinkingText(),
      startedAt,
      waiting: !segments.some((s) => (s.kind === 'text' && s.text.trim()) || s.kind === 'tool'),
      notices: turn.notices,
    }
  }

  private async run(): Promise<void> {
    const conv = this.state.active
    const model = this.currentModel()
    if (!conv || !model || !this.opts) return
    const abort = new AbortController()
    this.abort = abort
    const runState: RunState = { autoApprove: false }
    const xwork = conv.agent === 'xwork'
    let reads = this.reads.get(conv.id)
    if (!reads) { reads = new Map(); this.reads.set(conv.id, reads) }
    const startedAt = Date.now()
    this.set({ running: true, turnStatus: null, turnError: null, live: { segments: [], thinking: '', startedAt, waiting: true, notices: [] } })

    let outcome: TurnOutcome = { status: 'error', error: { code: 'failed', message: '' } }
    try {
      outcome = await runTurn(conv, model, {
        stream: (req, onEvent: (e: StreamEvent) => void, signal) => aiApi.streamChat(req, onEvent, signal),
        executeTools: (calls, signal) => this.executeTools(conv, model, calls, runState, reads as Map<string, number>, signal),
        onLive: (turn) => {
          this.set({ live: turn ? this.liveFrom(turn, startedAt) : this.state.live && { ...this.state.live, segments: [], thinking: '', waiting: true, notices: [] } })
        },
        onCommit: () => {
          conv.updatedAt = new Date().toISOString()
          this.touch()
          this.saves.later(conv.id)
        },
        ...(xwork ? { deadline: startedAt + MAX_REQUEST_MS } : {}),
      }, abort.signal)
    } finally {
      this.abort = null
      for (const [id, resolve] of this.resolvers) { resolve('stopped'); this.resolvers.delete(id) }
      this.set({ running: false, live: null, pending: [], turnStatus: outcome.status, turnError: outcome.error ?? null })
      this.saves.later(conv.id, 0)
    }
    void this.loadModels()
  }

  private async executeTools(
    conv: Conversation, model: AIModel, calls: ToolCall[], run: RunState, reads: Map<string, number>, signal: AbortSignal,
  ): Promise<WireBlock[]> {
    const t = this.opts?.t ?? ((k: string) => k) as Translate
    const now = Date.now()
    for (const c of calls) {
      conv.tools[c.id] = { id: c.id, name: c.name, input: c.input, status: 'running', startedAt: now }
    }
    this.touch()
    const results: WireBlock[] = new Array(calls.length)
    const xwork = conv.agent === 'xwork'
    // XWork has its own tools, and makes creations and small recoverable changes without asking (policy.ts).
    const runner = xwork ? runXWorkTool : runTool
    const readOnly = xwork ? XWORK_READ_ONLY : READ_ONLY_TOOLS
    const one = async (i: number) => {
      const c = calls[i]
      const outcome = await runner(c.name, c.input, c.invalidJson, {
        access: this.workspace, files: this.files, settings: xwork ? null : this.controls, conversation: conv, model, run, reads, t, signal,
        ask: (interaction) => this.ask(c.id, interaction, signal),
        ...(xwork ? { policy: xworkDecision } : {}),
      })
      conv.tools[c.id] = {
        ...conv.tools[c.id], status: outcome.status, summary: outcome.summary, output: outcome.content,
        finishedAt: Date.now(), ...(outcome.change ? { change: outcome.change } : {}),
      }
      results[i] = {
        type: 'tool_result', tool_use_id: c.id, content: outcome.content, ...(outcome.isError ? { is_error: true } : {}),
        ...(outcome.attachment ? { media_type: outcome.attachment.mediaType, data: outcome.attachment.data, ...(outcome.attachment.title ? { title: outcome.attachment.title } : {}) } : {}),
      }
      this.touch()
    }
    // Lookups run together; changes run one at a time, in the order the model gave them.
    const reading = calls.map((c, i) => (readOnly.has(c.name) ? i : -1)).filter((i) => i >= 0)
    await Promise.all(reading.map(one))
    for (let i = 0; i < calls.length; i++) {
      if (!readOnly.has(calls[i].name)) await one(i)
    }
    return results
  }

  // ── Undo ───────────────────────────────────────────────────────────────────

  /** Puts back what one change replaced. Refuses when the item changed again since. */
  async undo(toolId: string): Promise<{ ok: true } | { ok: false; reason: 'conflict' | 'failed' }> {
    const conv = this.state.active
    const change = conv?.tools[toolId]?.change
    if (!conv || !change || change.undone) return { ok: false, reason: 'failed' }
    const { files, workspace } = this
    const doc = change.documentId ?? ''
    const file = change.fileIds?.[0] ?? ''
    // A batch that only partly went back is reported, not hidden.
    const batch = (r: { failed: unknown[] }) => { if (r.failed.length) throw new WorkspaceError('failed', `${r.failed.length} could not be put back`) }
    try {
      switch (change.kind) {
        case 'edit':
          await workspace.ensure(0)
          await workspace.save(doc, change.before as never, change.revisionAfter ?? -1)
          this.reads.get(conv.id)?.delete(doc)
          break
        case 'rename':
          await workspace.ensure(0)
          await workspace.rename(doc, String(change.previous ?? ''))
          break
        case 'move':
          await workspace.ensure(0)
          await workspace.move(doc, (change.previous as string | null) ?? null)
          break
        case 'status':
          await workspace.ensure(0)
          await workspace.setStatus(doc, change.previous as never)
          break
        case 'tags':
          await workspace.ensure(0)
          await workspace.setTags(doc, (change.previous as string[]) ?? [])
          break
        case 'files-move':
          await files.ensure(0)
          batch(await files.moveEach(change.placements ?? {}))
          break
        case 'files-trash':
          batch(await files.restore(change.entries ?? []))
          break
        case 'files-star':
          await files.ensure(0)
          batch(await files.setStarred(change.fileIds ?? [], !change.starred))
          break
        case 'file-rename':
        case 'folder-rename':
          await files.ensure(0)
          await files.rename(change.kind === 'file-rename' ? file : change.folderId ?? '', String(change.previous ?? ''))
          break
        case 'files-create': // to the Trash, where they can be restored
          await files.ensure(0)
          batch(await files.trash(change.fileIds ?? []))
          break
        case 'file-version':
          await files.ensure(0)
          await files.undoVersion(file, change.version ?? -1)
          this.reads.get(conv.id)?.delete(`file:${file}`)
          break
        case 'settings':
          if (!this.controls) return { ok: false, reason: 'failed' }
          await this.controls.apply(change.settingsBefore ?? {})
          break
        default:
          return { ok: false, reason: 'failed' }
      }
    } catch (err) {
      return { ok: false, reason: err instanceof WorkspaceError && err.code === 'conflict' ? 'conflict' : 'failed' }
    }
    change.undone = true
    this.touch()
    this.saves.later(conv.id, 0)
    return { ok: true }
  }

  /** Saves a file to this device. */
  downloadFile(fileId: string): void {
    saveAddress(itemsApi.downloadAddress(fileId))
  }

  /** The conversation went on somewhere else: this page's copy goes, the newer one comes. */
  async reloadActive(): Promise<void> {
    const id = this.state.activeId
    if (!id || this.state.running) return
    this.set({ activeId: null })
    await this.open(id)
  }
}

export const aiStore = new AIStore()
