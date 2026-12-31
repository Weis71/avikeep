import { useState, type ReactNode } from 'react'
import { Ban, Check, ChevronDown, CircleSlash, Download, ExternalLink, FolderOpen, Hand, Loader2, ShieldCheck, Undo2, X } from 'lucide-react'
import type { AIModel, Interaction, InteractionAnswer, ToolRun } from '../../services/ai/types'
import { concernsOthers, recipientLabel } from '../../services/ai/tools'
import { APP_RUNNING_KEYS } from '../../services/ai/appTools'
import { XWORK_RUNNING_KEYS } from '../../services/ai/xwork/tools'
import { useLanguage } from '../../context/LanguageContext'
import type { TranslationKey } from '../../i18n'
import { Button, cn } from '../ui'
import ChangePreview from './ChangePreview'

const RUNNING_KEY: Record<string, TranslationKey> = {
  update_plan: 'ai.run.update_plan',
  list_workspace: 'ai.run.list_workspace',
  search_workspace: 'ai.run.search_workspace',
  read_document: 'ai.run.read_document',
  create_document: 'ai.run.create_document',
  create_spreadsheet: 'ai.run.create_spreadsheet',
  create_presentation: 'ai.run.create_presentation',
  edit_document: 'ai.run.edit_document',
  edit_spreadsheet: 'ai.run.edit_spreadsheet',
  edit_presentation: 'ai.run.edit_presentation',
  rename_document: 'ai.run.rename_document',
  move_document: 'ai.run.move_document',
  create_folder: 'ai.run.create_folder',
  create_workspace_folder: 'ai.run.create_folder',
  set_document_status: 'ai.run.set_document_status',
  set_document_tags: 'ai.run.set_document_tags',
  ...APP_RUNNING_KEYS,
  ...XWORK_RUNNING_KEYS,
}

export function runningLabel(t: (k: TranslationKey) => string, name: string): string {
  return t(RUNNING_KEY[name] ?? 'ai.run.tool')
}

const UNDOABLE = new Set(['edit', 'rename', 'move', 'status', 'tags', 'files-move', 'files-trash', 'files-star', 'file-rename', 'folder-rename', 'settings', 'files-create', 'file-version'])

interface StepProps {
  run: ToolRun | undefined
  /** The call as the model made it, while its record does not exist yet. */
  name: string
  interaction?: Interaction
  model: AIModel | undefined
  onAnswer: (answer: InteractionAnswer) => void
  onUndo: () => Promise<{ ok: true } | { ok: false; reason: 'conflict' | 'failed' }>
  onOpen: (documentId: string) => void
  /** Files XWork wrote: save one to this device. */
  onDownload?: (fileId: string) => void
  /** Files XWork wrote: show one in its folder. */
  onShowFile?: (fileId: string) => void
  disabled?: boolean
  /** The conversation is with XWork: consent cards name it. */
  xwork?: boolean
}

/** One step of the agent's work: what it is doing, how it went, and anything waiting on the person. */
export function ToolStep({ run, name, interaction, model, onAnswer, onUndo, onOpen, onDownload, onShowFile, disabled, xwork = false }: StepProps) {
  const { t } = useLanguage()
  const [open, setOpen] = useState(false)
  const [undoState, setUndoState] = useState<'idle' | 'busy' | 'conflict' | 'failed'>('idle')
  const status = run?.status ?? 'running'
  const label = status === 'running' || status === 'awaiting' || !run?.summary ? runningLabel(t, name) : run.summary
  const change = run?.change
  const docId = change?.documentId

  const icon = {
    running: <Loader2 className="h-3.5 w-3.5 animate-spin text-content-tertiary" />,
    awaiting: <Hand className="h-3.5 w-3.5 text-warning" />,
    done: <Check className="h-3.5 w-3.5 text-success" />,
    error: <X className="h-3.5 w-3.5 text-danger" />,
    declined: <CircleSlash className="h-3.5 w-3.5 text-content-tertiary" />,
    stopped: <Ban className="h-3.5 w-3.5 text-content-tertiary" />,
  }[status]

  const undo = async () => {
    setUndoState('busy')
    const r = await onUndo()
    setUndoState(r.ok ? 'idle' : r.reason)
  }

  // A file XWork wrote: it can be saved to this device, or shown in Files.
  const madeFiles = (change?.kind === 'files-create' || change?.kind === 'file-version') && !change.undone && status === 'done' ? change.fileIds ?? [] : []
  const action = 'inline-flex items-center gap-1 rounded px-1.5 py-0.5 text-xs text-content-tertiary hover:bg-surface-hover hover:text-content disabled:opacity-50 transition-colors'

  return (
    <div className="rounded-lg border border-line-subtle bg-surface">
      <div className="flex items-center gap-2 px-3 py-2">
        <span className="flex h-5 w-5 shrink-0 items-center justify-center">{icon}</span>
        <p className={cn('min-w-0 flex-1 truncate text-sm', status === 'error' ? 'text-danger' : 'text-content-secondary')} title={label}>
          {label}
          {status === 'running' && <span className="sr-only">…</span>}
        </p>
        {docId && change && !change.undone && (status === 'done') && (
          <button type="button" onClick={() => onOpen(docId)} className="inline-flex items-center gap-1 rounded px-1.5 py-0.5 text-xs text-content-tertiary hover:bg-surface-hover hover:text-content transition-colors">
            <ExternalLink className="h-3 w-3" /> {t('ai.tool.open')}
          </button>
        )}
        {madeFiles.length === 1 && onDownload && (
          <button type="button" onClick={() => onDownload(madeFiles[0])} className={action} title={t('xwork.tool.download')}>
            <Download className="h-3 w-3" /> <span className="hidden sm:inline">{t('xwork.tool.download')}</span>
          </button>
        )}
        {madeFiles.length > 0 && onShowFile && (
          <button type="button" onClick={() => onShowFile(madeFiles[0])} className={action} title={t('xwork.tool.showInFiles')}>
            <FolderOpen className="h-3 w-3" /> <span className="hidden sm:inline">{t('xwork.tool.showInFiles')}</span>
          </button>
        )}
        {change && UNDOABLE.has(change.kind) && status === 'done' && (
          change.undone
            ? <span className="text-xs text-content-muted">{t('ai.tool.undone')}</span>
            : (
              <button type="button" disabled={undoState === 'busy' || disabled} onClick={undo} className="inline-flex items-center gap-1 rounded px-1.5 py-0.5 text-xs text-content-tertiary hover:bg-surface-hover hover:text-content disabled:opacity-50 transition-colors">
                {undoState === 'busy' ? <Loader2 className="h-3 w-3 animate-spin" /> : <Undo2 className="h-3 w-3" />} {t('ai.tool.undo')}
              </button>
            )
        )}
        {run?.output && (
          <button type="button" onClick={() => setOpen((v) => !v)} aria-expanded={open} aria-label={open ? t('ai.tool.hideDetails') : t('ai.tool.details')} className="rounded p-0.5 text-content-muted hover:bg-surface-hover hover:text-content transition-colors">
            <ChevronDown className={cn('h-3.5 w-3.5 transition-transform', open && 'rotate-180')} />
          </button>
        )}
      </div>
      {(undoState === 'failed' || undoState === 'conflict') && (
        <p role="alert" className="px-3 pb-2 text-xs text-danger">{t(undoState === 'conflict' ? 'ai.tool.undoConflict' : 'ai.tool.undoFailed')}</p>
      )}
      {interaction && status === 'awaiting' && (
        <InteractionCard interaction={interaction} model={model} onAnswer={onAnswer} xwork={xwork} />
      )}
      {open && run?.output && (
        <div className="border-t border-line-subtle px-3 py-2">
          <p className="mb-1 text-2xs font-medium uppercase tracking-wide text-content-tertiary">{t('ai.tool.sentToModel')}</p>
          <pre className="max-h-64 overflow-auto whitespace-pre-wrap break-words font-mono text-2xs leading-relaxed text-content-secondary">{run.output}</pre>
        </div>
      )}
    </div>
  )
}

function InteractionCard({ interaction, model, onAnswer, xwork }: { interaction: Interaction; model: AIModel | undefined; onAnswer: (a: InteractionAnswer) => void; xwork: boolean }) {
  const { t } = useLanguage()
  const recipient = model ? recipientLabel(model) : ''
  const local = !!model?.local

  if (interaction.kind === 'workspace') {
    return (
      <Card icon={<ShieldCheck className="h-4 w-4" />} title={t(xwork ? 'xwork.consent.workspace.title' : 'ai.consent.workspace.title')}>
        <p>{t(local ? 'ai.consent.workspace.bodyLocal' : 'ai.consent.workspace.body', { recipient })}</p>
        <Actions>
          <Button size="sm" variant="primary" onClick={() => onAnswer('allow')}>{t('ai.consent.allow')}</Button>
          <Button size="sm" variant="ghost" onClick={() => onAnswer('deny')}>{t('ai.consent.deny')}</Button>
        </Actions>
      </Card>
    )
  }
  if (interaction.kind === 'files' || interaction.kind === 'settings') {
    const files = interaction.kind === 'files'
    return (
      <Card icon={<ShieldCheck className="h-4 w-4" />} title={t(files ? (xwork ? 'xwork.consent.files.title' : 'ai.consent.files.title') : 'ai.consent.settings.title')}>
        <p>{t(files ? (local ? 'ai.consent.files.bodyLocal' : 'ai.consent.files.body') : (local ? 'ai.consent.settings.bodyLocal' : 'ai.consent.settings.body'), { recipient })}</p>
        <Actions>
          <Button size="sm" variant="primary" onClick={() => onAnswer('allow')}>{t('ai.consent.allow')}</Button>
          <Button size="sm" variant="ghost" onClick={() => onAnswer('deny')}>{t('ai.consent.deny')}</Button>
        </Actions>
      </Card>
    )
  }
  if (interaction.kind === 'share') {
    const name = interaction.docs[0]?.title || t('workspace.untitled')
    const isFile = interaction.docs[0]?.kind === 'file'
    return (
      <Card icon={<ShieldCheck className="h-4 w-4" />} title={t('ai.consent.share.title', { name })}>
        <p>{t(local ? 'ai.consent.share.bodyLocal' : 'ai.consent.share.body', { recipient })}</p>
        <Actions>
          <Button size="sm" variant="primary" onClick={() => onAnswer('allow')}>{t('ai.consent.shareOne')}</Button>
          <Button size="sm" variant="secondary" onClick={() => onAnswer('allow_all')}>{t(isFile ? 'xwork.consent.shareAllFiles' : 'ai.consent.shareAll')}</Button>
          <Button size="sm" variant="ghost" onClick={() => onAnswer('deny')}>{t('ai.consent.dontShare')}</Button>
        </Actions>
      </Card>
    )
  }
  const p = interaction.preview
  let title: string
  switch (p.type) {
    case 'create': title = t('ai.approve.title.create', { name: p.title }); break
    case 'folder': title = t('ai.approve.title.folder', { name: p.name }); break
    case 'file-folder': title = t('ai.approve.title.folder', { name: p.name }); break
    case 'rename': title = t('ai.approve.title.rename', { name: p.doc.title || t('workspace.untitled') }); break
    case 'file-rename': case 'folder-rename': title = t('ai.approve.title.rename', { name: p.before }); break
    case 'move': title = t('ai.approve.title.move', { name: p.doc.title || t('workspace.untitled') }); break
    case 'files-move': title = t('ai.approve.title.filesMove', { count: p.count, folder: p.target ?? t('ai.topLevelName') }); break
    case 'files-trash': title = t('ai.approve.title.filesTrash', { count: p.count }); break
    case 'files-star': title = t(p.starred ? 'ai.approve.title.filesStar' : 'ai.approve.title.filesUnstar', { count: p.count }); break
    case 'status': title = t('ai.approve.title.status', { name: p.doc.title || t('workspace.untitled') }); break
    case 'tags': title = t('ai.approve.title.tags', { name: p.doc.title || t('workspace.untitled') }); break
    case 'settings': title = t('ai.approve.title.settings'); break
    case 'files-copy': title = t('xwork.approve.title.copy', { count: p.count, folder: p.target ?? t('ai.topLevelName') }); break
    case 'replace-original': title = t('xwork.approve.title.replace', { name: p.original }); break
    default: title = t('ai.approve.title.edit', { name: p.doc.title || t('workspace.untitled') })
  }
  const undoable = p.type !== 'create' && p.type !== 'folder' && p.type !== 'file-folder'
  return (
    <Card icon={<Hand className="h-4 w-4" />} title={title}>
      <ChangePreview preview={p} />
      {undoable && <p className="text-xs text-content-tertiary">{t('ai.approve.undoNote')}</p>}
      <Actions>
        <Button size="sm" variant="primary" onClick={() => onAnswer('approve')}>{t('ai.approve.approve')}</Button>
        {/* What others get to see is asked every time, so there is no "all" for it. */}
        {!concernsOthers(p) && <Button size="sm" variant="secondary" onClick={() => onAnswer('approve_all')}>{t('ai.approve.approveAll')}</Button>}
        <Button size="sm" variant="ghost" onClick={() => onAnswer('decline')}>{t('ai.approve.decline')}</Button>
      </Actions>
    </Card>
  )
}

function Card({ icon, title, children }: { icon: ReactNode; title: string; children: ReactNode }) {
  return (
    <div className="border-t border-line-subtle bg-surface-elevated px-3 py-3">
      <div className="mb-2 flex items-center gap-2 text-content">
        <span className="text-warning">{icon}</span>
        <p className="text-sm font-semibold">{title}</p>
      </div>
      <div className="space-y-3 text-sm text-content-secondary">{children}</div>
    </div>
  )
}

function Actions({ children }: { children: ReactNode }) {
  return <div className="flex flex-wrap gap-2 pt-1">{children}</div>
}

/** The agent's plan, from its latest update_plan call. */
export function PlanCard({ input }: { input: unknown }) {
  const { t } = useLanguage()
  const plan = input as { steps?: { title: string; status: string }[]; note?: string }
  if (!plan?.steps?.length) return null
  return (
    <div className="rounded-lg border border-line-subtle bg-surface px-3 py-2.5">
      <p className="mb-1.5 text-2xs font-medium uppercase tracking-wide text-content-tertiary">{t('ai.plan.title')}</p>
      <ol className="space-y-1">
        {plan.steps.map((s, i) => (
          <li key={i} className="flex items-start gap-2 text-sm">
            <span className={cn(
              'mt-0.5 flex h-4 w-4 shrink-0 items-center justify-center rounded-full border',
              s.status === 'done' ? 'border-transparent bg-[color:var(--btn-primary-bg)] text-[color:var(--btn-primary-fg)]'
                : s.status === 'in_progress' ? 'border-content-secondary' : 'border-line-strong',
            )}>
              {s.status === 'done' && <Check className="h-2.5 w-2.5" strokeWidth={3} />}
              {s.status === 'in_progress' && <span className="h-1.5 w-1.5 rounded-full bg-content-secondary" />}
            </span>
            <span className={cn(s.status === 'done' ? 'text-content-tertiary line-through decoration-[color:var(--text-muted)]' : s.status === 'in_progress' ? 'font-medium text-content' : 'text-content-secondary')}>{s.title}</span>
          </li>
        ))}
      </ol>
      {plan.note && <p className="mt-1.5 text-xs text-content-tertiary">{plan.note}</p>}
    </div>
  )
}
