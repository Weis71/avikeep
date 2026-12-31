import { useEffect, useLayoutEffect, useMemo, useRef, useState, type ComponentProps, type ReactNode } from 'react'
import { AlertTriangle, ArrowDown, Brain, Check, ChevronRight, Copy, FileText, Image as ImageIcon, Info, Loader2, RotateCcw } from 'lucide-react'
import { AgentIcon, AssistantIcon } from '../icons/AppIcons'
import { SELECTED_FILE_PREFIX } from '../../services/ai/attachments'
import type { TurnError } from '../../services/ai/assemble'
import type { AIState, LiveView, SaveState } from '../../services/ai/store'
import type { AIModel, AttachmentInfo, Conversation, InteractionAnswer, MessageMeta, Notice } from '../../services/ai/types'
import { useLanguage } from '../../context/LanguageContext'
import type { TranslationKey } from '../../i18n'
import type { Translate } from '../../utils/accountError'
import { Button, cn } from '../ui'
import Markdown from './Markdown'
import { PlanCard, ToolStep } from './ToolActivity'
import { fileGlyph } from './FilePicker'
import { MAX_REQUEST_MS } from '../../services/ai/xwork/policy'

type Part =
  | { kind: 'thinking'; text: string; seconds?: number; live?: boolean }
  | { kind: 'text'; text: string; live?: boolean }
  | { kind: 'tool'; id: string; name: string; input: unknown; live?: boolean }
  | { kind: 'notice'; notice: Notice }
  | { kind: 'stopped' }

type Item =
  | { kind: 'user'; key: string; text: string; attachments: AttachmentInfo[] }
  | { kind: 'assistant'; key: string; parts: Part[]; models: string[] }

function buildItems(conv: Conversation | null, live: LiveView | null): Item[] {
  const items: Item[] = []
  const assistant = (key: string) => {
    const last = items[items.length - 1]
    if (last?.kind === 'assistant') return last
    const group: Item = { kind: 'assistant', key, parts: [], models: [] }
    items.push(group)
    return group
  }
  conv?.transcript.forEach((m, i) => {
    const meta: MessageMeta | undefined = conv.meta[i]
    if (m.role === 'user') {
      // A file selected for XWork is shown as its chip, not as the note the model reads.
      const text = m.content.filter((b) => b.type === 'text' && !(b.text ?? '').startsWith(SELECTED_FILE_PREFIX)).map((b) => b.text ?? '').join('\n\n')
      const attachments = meta?.attachments ?? []
      if (text.trim() || attachments.length) items.push({ kind: 'user', key: `u${i}`, text, attachments })
      return
    }
    const group = assistant(`a${i}`)
    if (meta?.model && !group.models.includes(meta.model)) group.models.push(meta.model)
    const thinking = meta?.thinking ?? m.content.filter((b) => b.type === 'thinking' && b.thinking).map((b) => b.thinking).join('\n\n')
    if (thinking?.trim()) group.parts.push({ kind: 'thinking', text: thinking, seconds: meta?.thoughtSeconds })
    for (const b of m.content) {
      if (b.type === 'text' && b.text?.trim()) group.parts.push({ kind: 'text', text: b.text })
      else if (b.type === 'tool_use' && b.id) group.parts.push({ kind: 'tool', id: b.id, name: b.name ?? '', input: b.input })
    }
    for (const n of meta?.notices ?? []) group.parts.push({ kind: 'notice', notice: n })
    if (meta?.stopped) group.parts.push({ kind: 'stopped' })
  })
  if (live) {
    const group = assistant('live')
    for (const s of live.segments) {
      if (s.kind === 'thinking' && s.text.trim()) group.parts.push({ kind: 'thinking', text: s.text, live: true })
      else if (s.kind === 'text' && s.text) group.parts.push({ kind: 'text', text: s.text, live: true })
      else if (s.kind === 'tool' && s.toolId) group.parts.push({ kind: 'tool', id: s.toolId, name: s.toolName ?? '', input: undefined, live: true })
    }
    for (const n of live.notices) group.parts.push({ kind: 'notice', notice: n })
  }
  return items
}

function useElapsed(since: number | undefined): number {
  const [now, setNow] = useState(() => Date.now())
  useEffect(() => {
    if (!since) return
    const id = window.setInterval(() => setNow(Date.now()), 1000)
    return () => window.clearInterval(id)
  }, [since])
  return since ? Math.max(0, Math.round((now - since) / 1000)) : 0
}

type StepProps = ComponentProps<typeof ToolStep>

interface ThreadProps {
  state: AIState
  model: AIModel | undefined
  onAnswer: (toolId: string, answer: InteractionAnswer) => void
  onUndo: (toolId: string) => ReturnType<StepProps['onUndo']>
  onOpenDocument: (id: string) => void
  onDownloadFile?: (fileId: string) => void
  onShowFile?: (fileId: string) => void
  onRetry: () => void
  onContinue: () => void
  onReload: () => void
}

export default function Thread({ state, model, onAnswer, onUndo, onOpenDocument, onDownloadFile, onShowFile, onRetry, onContinue, onReload }: ThreadProps) {
  const { t } = useLanguage()
  const conv = state.active
  const items = useMemo(() => buildItems(conv, state.live), [conv, state.version, state.live]) // eslint-disable-line react-hooks/exhaustive-deps
  const scrollRef = useRef<HTMLDivElement>(null)
  const atBottom = useRef(true)
  const [showJump, setShowJump] = useState(false)
  const modelLabel = (id: string) => {
    const xwork = conv?.agent ? state.agents.find((a) => a.id === conv.agent && `anthropic/${a.model}` === id) : undefined
    if (xwork) return `${xwork.label} · ${xwork.model_label}`
    return state.models.find((m) => m.id === id)?.label ?? id.split('/').pop() ?? id
  }
  const latestPlan = useMemo(() => {
    if (!conv) return null
    for (let i = conv.transcript.length - 1; i >= 0; i--) {
      const plan = [...conv.transcript[i].content].reverse().find((b) => b.type === 'tool_use' && b.name === 'update_plan')
      if (plan) return plan.id ?? null
    }
    return null
  }, [conv, state.version]) // eslint-disable-line react-hooks/exhaustive-deps

  const onScroll = () => {
    const el = scrollRef.current
    if (!el) return
    const near = el.scrollHeight - el.scrollTop - el.clientHeight < 80
    atBottom.current = near
    setShowJump(!near)
  }

  useLayoutEffect(() => {
    const el = scrollRef.current
    if (el && atBottom.current) el.scrollTop = el.scrollHeight
  }, [items, state.pending.length, state.turnError, state.turnStatus])

  // A conversation that was just opened starts at its end.
  useLayoutEffect(() => {
    atBottom.current = true
    const el = scrollRef.current
    if (el) el.scrollTop = el.scrollHeight
  }, [state.activeId])

  const jump = () => {
    const el = scrollRef.current
    if (el) el.scrollTo({ top: el.scrollHeight, behavior: 'smooth' })
  }

  const lastIsUser = !!conv && conv.transcript[conv.transcript.length - 1]?.role === 'user'

  return (
    <div className="relative flex-1 min-h-0">
      <div ref={scrollRef} onScroll={onScroll} className="h-full overflow-y-auto px-4 sm:px-6">
        <div className="mx-auto max-w-3xl space-y-6 py-6 sm:py-8">
          {items.map((item) => item.kind === 'user'
            ? <UserBubble key={item.key} text={item.text} attachments={item.attachments} onOpen={onOpenDocument} />
            : (
              <AssistantGroup
                key={item.key}
                parts={item.parts}
                modelLabels={item.models.map(modelLabel)}
                conv={conv}
                state={state}
                model={model}
                latestPlan={latestPlan}
                onAnswer={onAnswer}
                onUndo={onUndo}
                onOpen={onOpenDocument}
                onDownload={onDownloadFile}
                onShowFile={onShowFile}
              />
            ))}

          {state.running && state.live && state.pending.length === 0 && <Waiting live={state.live} model={model} />}

          {!state.running && state.turnError && (
            <Banner
              tone="danger"
              icon={<AlertTriangle className="h-4 w-4" />}
              text={errorText(t, state.turnError, model) + (state.turnError.retryAfter ? ` ${t('ai.error.retryIn', { seconds: state.turnError.retryAfter })}` : '')}
              detail={SERVICE_SAYS.has(state.turnError.code) ? state.turnError.message : undefined}
            >
              {lastIsUser && <Button size="sm" variant="secondary" leadingIcon={<RotateCcw className="h-3.5 w-3.5" />} onClick={onRetry}>{t('common.retry')}</Button>}
            </Banner>
          )}
          {!state.running && !state.turnError && !state.turnStatus && lastIsUser && (
            <Banner tone="info" icon={<Info className="h-4 w-4" />} text={t('ai.interrupted')}>
              <Button size="sm" variant="secondary" onClick={onContinue}>{t('ai.continue')}</Button>
            </Banner>
          )}
          {!state.running && state.turnStatus === 'step_limit' && (
            <Banner tone="info" icon={<Info className="h-4 w-4" />} text={t('ai.stepLimit', { count: 25 })}>
              <Button size="sm" variant="secondary" onClick={onContinue}>{t('ai.continue')}</Button>
            </Banner>
          )}
          {!state.running && state.turnStatus === 'time_limit' && (
            <Banner tone="info" icon={<Info className="h-4 w-4" />} text={t('xwork.timeLimit', { minutes: Math.round(MAX_REQUEST_MS / 60_000) })}>
              <Button size="sm" variant="secondary" onClick={onContinue}>{t('ai.continue')}</Button>
            </Banner>
          )}
          {!state.running && state.turnStatus === 'max_tokens' && (
            <Banner tone="info" icon={<Info className="h-4 w-4" />} text={t('ai.maxTokens')} />
          )}
          {NOT_SAVED[state.save] && (
            <Banner tone="warning" icon={<AlertTriangle className="h-4 w-4" />} text={t(NOT_SAVED[state.save]!)}>
              {state.save === 'conflict' && <Button size="sm" variant="secondary" disabled={state.running} onClick={onReload}>{t('ai.reload')}</Button>}
            </Banner>
          )}
        </div>
      </div>
      {showJump && (
        <button
          type="button"
          onClick={jump}
          className="absolute bottom-3 left-1/2 -translate-x-1/2 inline-flex items-center gap-1 rounded-full bg-[color:var(--btn-primary-bg)] px-3 py-1.5 text-xs font-semibold text-[color:var(--btn-primary-fg)] shadow-lg"
        >
          <ArrowDown className="h-3.5 w-3.5" /> {t('ai.jumpLatest')}
        </button>
      )}
    </div>
  )
}

const NOT_SAVED: Partial<Record<SaveState, TranslationKey>> = {
  error: 'ai.saveError', too_large: 'ai.saveTooLarge', full: 'ai.saveFull', too_many: 'ai.saveTooMany', conflict: 'ai.saveConflict', gone: 'ai.saveGone',
}

/** What the server refuses (capitals), and what went wrong while it answered. */
const ERROR: Record<string, TranslationKey> = {
  THIRD_PARTY_AI_OFF: 'ai.error.thirdPartyOff',
  AI_DAILY_LIMIT: 'ai.error.quota', quota: 'ai.error.quota',
  AI_BUSY: 'ai.error.rate', BUSY: 'ai.error.rate', RATE_LIMITED: 'ai.error.rate', rate_limited: 'ai.error.rate',
  MODEL_UNKNOWN: 'ai.error.modelGone', AGENT_UNAVAILABLE: 'ai.error.modelGone', MODEL_NO_TOOLS: 'ai.mode.unavailable',
  MODEL_NO_IMAGES: 'ai.attach.noVision', MODEL_NO_PDF: 'ai.attach.noPdf',
  IMAGE_UNREADABLE: 'ai.error.file', PDF_UNREADABLE: 'ai.error.file',
  CONVERSATION_TOO_LONG: 'ai.error.tooLong', TOO_LARGE: 'ai.error.tooLong', ATTACHMENTS_TOO_LARGE: 'ai.error.filesTooLarge',
  auth: 'ai.error.access', bad_request: 'ai.error.refused', unavailable: 'ai.error.unavailable', ended: 'ai.error.ended',
  network: 'ai.error.network', incomplete: 'ai.error.network',
}
/** For these the service's own words, in English, help whoever runs the server. */
const SERVICE_SAYS = new Set(['auth', 'bad_request', 'error'])

function errorText(t: Translate, { code }: TurnError, model: AIModel | undefined): string {
  return t(ERROR[code] ?? 'ai.error.generic', { model: model?.label ?? '' })
}

function Banner({ tone, icon, text, detail, children }: {
  tone: 'danger' | 'warning' | 'info'; icon: ReactNode; text: string; detail?: string; children?: ReactNode
}) {
  const tones = {
    danger: 'border-danger-border bg-danger-soft text-danger',
    warning: 'border-warning-border bg-warning-soft text-warning',
    info: 'border-line bg-surface-elevated text-content-secondary',
  }
  return (
    <div role={tone === 'info' ? 'status' : 'alert'} className={cn('flex flex-wrap items-center gap-3 rounded-lg border px-3 py-2.5', tones[tone])}>
      <span className="shrink-0">{icon}</span>
      <div className="min-w-0 flex-1 text-sm text-content-secondary">
        <p>{text}</p>
        {detail && <p className="mt-0.5 text-xs text-content-tertiary">{detail}</p>}
      </div>
      {children}
    </div>
  )
}

function UserBubble({ text, attachments, onOpen }: { text: string; attachments: AttachmentInfo[]; onOpen: (id: string) => void }) {
  return (
    <div className="flex justify-end">
      <div className="max-w-[85%] space-y-2">
        {attachments.length > 0 && (
          <div className="flex flex-wrap justify-end gap-1.5">
            {attachments.map((a, i) => (
              <button
                key={i}
                type="button"
                disabled={!a.documentId}
                onClick={() => a.documentId && onOpen(a.documentId)}
                className="inline-flex max-w-[16rem] items-center gap-1.5 rounded-md border border-line-subtle bg-surface px-2 py-1 text-xs text-content-secondary enabled:hover:bg-surface-hover"
              >
                {a.kind === 'image' ? <ImageIcon className="h-3.5 w-3.5 shrink-0" />
                  : a.kind === 'file' ? <span className="shrink-0">{fileGlyph(a.name, 'h-3.5 w-3.5')}</span>
                    : <FileText className="h-3.5 w-3.5 shrink-0" />}
                <span className="truncate">{a.name}</span>
              </button>
            ))}
          </div>
        )}
        {text.trim() && (
          <div className="rounded-2xl rounded-tr-md bg-surface-elevated border border-line-subtle px-4 py-2.5 text-[0.9375rem] leading-relaxed text-content whitespace-pre-wrap break-words">
            {text}
          </div>
        )}
      </div>
    </div>
  )
}

interface GroupProps {
  parts: Part[]
  modelLabels: string[]
  conv: Conversation | null
  state: AIState
  model: AIModel | undefined
  latestPlan: string | null
  onAnswer: (toolId: string, answer: InteractionAnswer) => void
  onUndo: (toolId: string) => ReturnType<StepProps['onUndo']>
  onOpen: (id: string) => void
  onDownload?: (fileId: string) => void
  onShowFile?: (fileId: string) => void
}

function AssistantGroup({ parts, modelLabels, conv, state, model, latestPlan, onAnswer, onUndo, onOpen, onDownload, onShowFile }: GroupProps) {
  const { t } = useLanguage()
  const [copied, setCopied] = useState(false)
  if (!parts.length) return null
  const text = parts.filter((p) => p.kind === 'text').map((p) => (p as { text: string }).text).join('\n\n')
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(text)
      setCopied(true)
      window.setTimeout(() => setCopied(false), 1500)
    } catch { /* clipboard blocked */ }
  }
  const streaming = parts.some((p) => 'live' in p && p.live)

  return (
    <div className="flex gap-3">
      <div className="mt-0.5 flex h-7 w-7 shrink-0 items-center justify-center rounded-lg border border-line-subtle bg-surface-elevated text-content">
        {conv?.agent ? <AgentIcon className="h-4 w-4" /> : <AssistantIcon className="h-4 w-4" />}
      </div>
      <div className="min-w-0 flex-1 space-y-3">
        {parts.map((p, i) => {
          switch (p.kind) {
            case 'thinking':
              return <Thinking key={i} text={p.text} seconds={p.seconds} live={p.live} />
            case 'text':
              return <Markdown key={i} text={p.text} />
            case 'tool': {
              if (p.name === 'update_plan') {
                const input = p.input ?? conv?.tools[p.id]?.input
                return p.id === latestPlan || p.live ? <PlanCard key={i} input={input} /> : null
              }
              const pending = state.pending.find((x) => x.toolId === p.id)
              return (
                <ToolStep
                  key={i}
                  run={conv?.tools[p.id]}
                  name={p.name}
                  interaction={pending?.interaction}
                  xwork={conv?.agent === 'xwork'}
                  model={model}
                  onAnswer={(a) => onAnswer(p.id, a)}
                  onUndo={() => onUndo(p.id)}
                  onOpen={onOpen}
                  onDownload={onDownload}
                  onShowFile={onShowFile}
                  disabled={state.running}
                />
              )
            }
            case 'notice':
              return <NoticeLine key={i} notice={p.notice} labelFor={(id) => state.models.find((m) => m.id === id || m.name === id)?.label ?? id} />
            case 'stopped':
              return <p key={i} className="text-xs text-content-muted">{t('ai.stoppedNote')}</p>
          }
        })}
        {!streaming && text.trim() && (
          <div className="flex items-center gap-3 pt-0.5">
            <button type="button" onClick={copy} className="inline-flex items-center gap-1 text-xs text-content-muted hover:text-content transition-colors">
              {copied ? <Check className="h-3.5 w-3.5" /> : <Copy className="h-3.5 w-3.5" />}
              {copied ? t('ai.copied') : t('ai.copy')}
            </button>
            {modelLabels.length > 0 && <span className="text-xs text-content-muted">{modelLabels.join(' · ')}</span>}
          </div>
        )}
      </div>
    </div>
  )
}

function Thinking({ text, seconds, live }: { text: string; seconds?: number; live?: boolean }) {
  const { t } = useLanguage()
  const [open, setOpen] = useState(false)
  return (
    <div>
      <button type="button" onClick={() => setOpen((v) => !v)} aria-expanded={open} className="inline-flex items-center gap-1.5 text-xs text-content-tertiary hover:text-content transition-colors">
        <Brain className="h-3.5 w-3.5" />
        {live ? t('ai.thinking') : seconds ? t('ai.thoughtFor', { seconds }) : t('ai.reasoning')}
        <ChevronRight className={cn('h-3 w-3 transition-transform', open && 'rotate-90')} />
      </button>
      {(open || live) && (
        <div className={cn('mt-1.5 border-l-2 border-line-subtle pl-3 text-xs leading-relaxed text-content-tertiary whitespace-pre-wrap', live && !open && 'max-h-24 overflow-hidden')}>
          {live && !open ? text.slice(-600) : text}
        </div>
      )}
    </div>
  )
}

function NoticeLine({ notice, labelFor }: { notice: Notice; labelFor: (id: string) => string }) {
  const { t } = useLanguage()
  let text = ''
  if (notice.code === 'fallback') text = t('ai.notice.fallback', { from: labelFor(notice.message ?? ''), to: labelFor(notice.model ?? '') })
  else if (notice.code === 'refusal') text = notice.message ? t('ai.notice.refusalCategory', { category: notice.message }) : t('ai.notice.refusal')
  else return null
  return (
    <p className="flex items-center gap-1.5 text-xs text-content-tertiary"><Info className="h-3.5 w-3.5 shrink-0" />{text}</p>
  )
}

function Waiting({ live, model }: { live: LiveView; model: AIModel | undefined }) {
  const { t } = useLanguage()
  const elapsed = useElapsed(live.startedAt)
  if (!live.waiting) return null
  const long = elapsed >= 20
  // While the model's reasoning is streaming it is shown above; only a long wait is worth a line.
  if (live.thinking && !long) return null
  return (
    <div className="flex items-center gap-3 pl-10" aria-live="polite">
      <Loader2 className="h-4 w-4 animate-spin text-content-tertiary" />
      <p className="text-sm text-content-tertiary">
        {long ? t('ai.waitingLong', { model: model?.label ?? '', seconds: elapsed }) : t('ai.working')}
      </p>
    </div>
  )
}
