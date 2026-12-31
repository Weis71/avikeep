import { useEffect, useRef, useState } from 'react'
import { ChevronDown, Eye, Link2, Link2Off, Pencil, RotateCcw, UserMinus, UserPlus } from 'lucide-react'
import { workspaceApi } from '../../api'
import type { AccessEventKind } from '../../api'
import { useLanguage } from '../../context/LanguageContext'
import { useFormat } from '../../context/PreferencesContext'
import { useAnswer } from '../../hooks/useAnswer'
import type { TranslationKey } from '../../i18n'
import { ROLE_EDITOR } from '../../utils/workspace/grant'
import TryAgain from '../files/TryAgain'
import { SkeletonText, cn } from '../ui'

const EVENT: Record<AccessEventKind, { icon: typeof UserPlus; text: TranslationKey; look?: string }> = {
  shared: { icon: UserPlus, text: 'workspace.history.shared' },
  role_changed: { icon: Pencil, text: 'workspace.history.roleChanged' },
  revoked: { icon: UserMinus, text: 'workspace.history.revoked', look: 'text-danger' },
  accepted: { icon: Eye, text: 'workspace.history.accepted' },
  invited: { icon: Link2, text: 'workspace.history.invited' },
  invite_claimed: { icon: UserPlus, text: 'workspace.history.inviteClaimed' },
  invite_revoked: { icon: Link2Off, text: 'workspace.history.inviteRevoked', look: 'text-warning' },
  key_rotated: { icon: RotateCcw, text: 'workspace.history.keyRotated', look: 'text-success' },
}

/**
 * What the server did about access to a document, newest first.
 *
 * It says nothing about who read it. The server hands over ciphertext and
 * cannot know what became of it; only the readers' own browsers could tell, and
 * they need not. The note below the list says so, or its silence would be taken
 * for "nobody opened it".
 */
export default function AccessHistory({ documentId, stamp }: {
  documentId: string
  /** Another one whenever something may have happened. */
  stamp: unknown
}) {
  const { t } = useLanguage()
  const [open, setOpen] = useState(false)
  return (
    <section className="border-t border-line-subtle pt-3">
      <button type="button" onClick={() => setOpen(!open)} aria-expanded={open} className="flex w-full items-center gap-2 rounded-md py-1 text-sm font-semibold text-content">
        <ChevronDown className={cn('h-4 w-4 text-content-tertiary transition-transform duration-fast', !open && '-rotate-90')} aria-hidden="true" />
        {t('workspace.history.title')}
      </button>
      {open && <Events documentId={documentId} stamp={stamp} />}
    </section>
  )
}

function Events({ documentId, stamp }: { documentId: string; stamp: unknown }) {
  const { t } = useLanguage()
  const fmt = useFormat()
  const { data, error, busy, reload } = useAnswer(`history ${documentId}`, () => workspaceApi.history(documentId))
  const seen = useRef(stamp)
  useEffect(() => {
    if (seen.current === stamp) return
    seen.current = stamp
    void reload()
  }, [stamp, reload])

  if (error && !data) return <div className="pt-2"><TryAgain error={error} onRetry={reload} loading={busy} /></div>
  if (!data) return <div className="pt-2"><SkeletonText /></div>
  return (
    <div className="space-y-3 pt-2">
      {data.events.length === 0 ? <p className="text-xs text-content-tertiary">{t('workspace.history.empty')}</p> : (
        <ol className="space-y-2">
          {data.events.map((e) => {
            const { icon: Icon, text, look } = EVENT[e.event]
            return (
              <li key={e.id} data-event={e.event} className="flex items-start gap-2 text-xs">
                <Icon className={cn('h-3.5 w-3.5 shrink-0', look ?? 'text-content-tertiary')} aria-hidden="true" />
                {/* The address as it was then: the account may be gone by now. */}
                <span className="min-w-0 flex-1 break-words text-content-secondary">
                  {t(text, { who: e.subject_label ?? '', role: t(e.role === ROLE_EDITOR ? 'workspace.share.roleEditor' : 'workspace.share.roleViewer') })}
                </span>
                <time dateTime={e.created_at} className="shrink-0 tabular-nums text-content-tertiary">{fmt.dateTime(e.created_at)}</time>
              </li>
            )
          })}
        </ol>
      )}
      <p className="text-xs text-content-tertiary">{t('workspace.history.note')}</p>
    </div>
  )
}
