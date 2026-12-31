import { useMemo, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { Check, ChevronDown, ClipboardCopy, LayoutDashboard } from 'lucide-react'
import { useAuth } from '../../context/AuthContext'
import { useLanguage } from '../../context/LanguageContext'
import { useAccountKey } from '../../context/AccountKeyContext'
import { PLACES } from '../../utils/places'
import { buildId } from '../../utils/staleBuild'
import { browserDiagnosticEnv, collectDiagnostics, formatDiagnostics } from '../../utils/support/diagnostics'
import { Button, cn } from '../ui'
import { helpOrigin } from './hooks'

type CopyState = 'idle' | 'copied' | 'failed'

/**
 * What a help page offers when it did not solve the problem. An AVIkeep server
 * is private: the person who can look further is whoever runs it, and the app
 * does not know how to reach them. So it says that, and prepares something
 * worth sending: the technical details, copied only on a click and readable in
 * full before that. An administrator is told where to look instead.
 */
export default function AskAdministrator({ title, source, context, className }: {
  title?: string
  /** The article or guide the person was reading, for the first line. */
  source?: string
  /** A troubleshooter's questions and answers (utils/support/troubleshoot.ts). */
  context?: string[]
  className?: string
}) {
  const { t, currentLanguage } = useLanguage()
  const { can } = useAuth()
  const { hasAccountKey } = useAccountKey()
  const navigate = useNavigate()
  const [state, setState] = useState<CopyState>('idle')
  const [open, setOpen] = useState(false)

  const text = useMemo(() => {
    const about = context?.length ? context : source ? [`Help page: ${source}`] : []
    const details = formatDiagnostics(collectDiagnostics(browserDiagnosticEnv(currentLanguage, hasAccountKey, buildId(), helpOrigin())))
    return [...about, details].join('\n')
  }, [context, source, currentLanguage, hasAccountKey])

  const copy = async () => {
    try {
      await navigator.clipboard.writeText(text)
      setState('copied')
    } catch {
      // No clipboard access (an http address, a blocked permission): the text
      // is on screen, so it can still be selected by hand.
      setState('failed')
      setOpen(true)
    }
  }

  const portal = can('overview.view')
  return (
    <section className={cn('rounded-2xl border border-line-subtle bg-surface-elevated p-4', className)}>
      <h2 className="text-sm font-semibold text-content">{title ?? t('sc.article.stillNeedHelp')}</h2>
      <p className="mt-1 text-xs leading-relaxed text-content-tertiary">{t(portal ? 'sc.admin.bodySelf' : 'sc.admin.body')}</p>
      {!!context?.length && !portal && <p className="mt-1 text-xs leading-relaxed text-content-tertiary">{t('sc.admin.answersIncluded')}</p>}
      <div className="mt-3 flex flex-wrap items-center gap-2">
        {portal && (
          <Button variant="secondary" size="sm" leadingIcon={<LayoutDashboard className="h-4 w-4" />} onClick={() => navigate(PLACES.administration)}>
            {t('menu.administration')}
          </Button>
        )}
        <Button
          variant="secondary"
          size="sm"
          leadingIcon={state === 'copied' ? <Check className="h-4 w-4" /> : <ClipboardCopy className="h-4 w-4" />}
          onClick={copy}
        >
          {t('sc.admin.copy')}
        </Button>
        <button
          type="button"
          onClick={() => setOpen((o) => !o)}
          aria-expanded={open}
          className="inline-flex items-center gap-1 rounded text-xs font-medium text-content-tertiary transition-colors hover:text-content"
        >
          {t('sc.admin.show')}
          <ChevronDown className={cn('h-3.5 w-3.5 transition-transform', open && 'rotate-180')} aria-hidden />
        </button>
      </div>
      <p role="status" className={cn('text-xs', state !== 'idle' && 'mt-2', state === 'failed' ? 'text-danger' : 'text-content-secondary')}>
        {state === 'copied' && t('sc.admin.copied')}
        {state === 'failed' && t('sc.admin.copyFailed')}
      </p>
      {open && (
        <pre className="mt-3 max-h-60 select-text overflow-auto whitespace-pre-wrap break-words rounded-xl border border-line-subtle bg-surface px-3 py-2.5 font-mono text-2xs leading-relaxed text-content-secondary">{text}</pre>
      )}
    </section>
  )
}
