import { useState } from 'react'
import type { ReactNode } from 'react'
import { AlertTriangle, Check, Cloud, Loader2 } from 'lucide-react'
import type { TranslationKey } from '../../i18n'
import { useLanguage } from '../../context/LanguageContext'
import { refusalOf } from '../../utils/refusal'
import { Button, cn } from '../ui'
import type { SaveState, Saving } from './saving'
import { workspaceErrorText } from './workspaceError'

const BADGE: Record<Exclude<SaveState['is'], 'idle'>, { icon: typeof Check; text: TranslationKey; look: string }> = {
  unsaved: { icon: Cloud, text: 'workspace.status.unsaved', look: 'text-content-tertiary' },
  saving: { icon: Loader2, text: 'workspace.status.saving', look: 'text-content-tertiary' },
  saved: { icon: Check, text: 'workspace.status.saved', look: 'text-content-tertiary' },
  failed: { icon: AlertTriangle, text: 'workspace.status.error', look: 'text-warning' },
  conflict: { icon: AlertTriangle, text: 'workspace.status.conflict', look: 'text-warning' },
  stopped: { icon: AlertTriangle, text: 'workspace.status.error', look: 'text-danger' },
}

/** Whether what was typed is safe. On a small screen the sign alone says it. */
export function SaveBadge({ state }: { state: SaveState }) {
  const { t } = useLanguage()
  if (state.is === 'idle') return null
  const { icon: Icon, text, look } = BADGE[state.is]
  return (
    <span data-testid="save-state" data-state={state.is} title={t(text)} className={cn('inline-flex shrink-0 items-center gap-1.5 text-xs', look)}>
      <Icon className={cn('h-3.5 w-3.5', state.is === 'saving' && 'animate-spin')} aria-hidden="true" />
      <span className="sr-only lg:not-sr-only">{t(text)}</span>
    </span>
  )
}

/**
 * What a person has to know or decide about a text that is not saved. A bar and
 * not a window: it is about the work on the screen, which stays there.
 */
export function SaveBar({ state, saving, onOffice, onClose }: {
  state: SaveState
  saving: Saving
  /** The document is in the Office editor now: go there, without the text here. */
  onOffice: () => void
  /** There is no such document any more. */
  onClose: () => void
}) {
  const { t } = useLanguage()
  const [busy, setBusy] = useState(false)
  const [problem, setProblem] = useState('')
  const act = (what: () => unknown) => async () => {
    setBusy(true)
    setProblem('')
    try { await what() } catch (err) { setProblem(workspaceErrorText(err, t)) } finally { setBusy(false) }
  }

  if (state.is === 'conflict') {
    return (
      <Bar title={t('workspace.conflict.title')} text={problem || t('workspace.conflict.body')}>
        <Button size="sm" variant="primary" disabled={busy} onClick={act(() => saving.keepMine())}>{t('workspace.conflict.keepMine')}</Button>
        <Button size="sm" disabled={busy} onClick={act(() => saving.takeTheirs())}>{t('workspace.conflict.takeTheirs')}</Button>
      </Bar>
    )
  }
  if (state.is === 'stopped') {
    const { code, status } = refusalOf(state.why)
    const gone = code === 'NOT_FOUND' || status === 404
    return (
      <Bar title={t('workspace.stopped.title')} text={`${problem || workspaceErrorText(state.why, t)} ${t('workspace.stopped.copy')}`}>
        <Button size="sm" disabled={busy} onClick={gone || code === 'ALREADY_COLLABORATIVE' ? () => { saving.giveUp(); (gone ? onClose : onOffice)() } : act(() => saving.takeTheirs())}>
          {t(gone ? 'common.close' : code === 'ALREADY_COLLABORATIVE' ? 'workspace.stopped.office' : 'workspace.stopped.saved')}
        </Button>
      </Bar>
    )
  }
  // The first try may just have come at a bad moment.
  if (state.is === 'failed' && (state.lasting || state.tries > 1)) {
    return (
      <Bar title={t('workspace.notSaved.title')} text={`${workspaceErrorText(state.why, t)}${state.lasting ? '' : ` ${t('workspace.notSaved.again')}`}`}>
        {!state.lasting && <Button size="sm" onClick={() => void saving.now()}>{t('workspace.notSaved.now')}</Button>}
      </Bar>
    )
  }
  return null
}

function Bar({ title, text, children }: { title: string; text: string; children?: ReactNode }) {
  return (
    <div role="alert" data-testid="save-bar" className="flex shrink-0 flex-wrap items-center gap-x-3 gap-y-2 border-b border-warning-border bg-warning-soft px-4 py-3">
      <AlertTriangle className="h-4 w-4 shrink-0 text-warning" aria-hidden="true" />
      <div className="min-w-48 flex-1">
        <p className="text-xs font-semibold text-content">{title}</p>
        <p className="mt-0.5 text-xs text-content-secondary">{text}</p>
      </div>
      <div className="flex shrink-0 flex-wrap items-center gap-2">{children}</div>
    </div>
  )
}
