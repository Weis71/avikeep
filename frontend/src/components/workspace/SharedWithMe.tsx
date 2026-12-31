import { useState } from 'react'
import type { ReactNode } from 'react'
import { AlertTriangle, Check, Eye, Pencil, ShieldCheck, X } from 'lucide-react'
import { Link } from 'react-router-dom'
import { useLanguage } from '../../context/LanguageContext'
import { useFormat } from '../../context/PreferencesContext'
import { workspacePath } from '../../utils/places'
import { ROLE_EDITOR } from '../../utils/workspace/grant'
import type { SenderTrust, SharedDoc } from '../../utils/workspace/shared'
import { ActionDialog, Badge, Button, EmptyState, Skeleton, cn, useWindow } from '../ui'
import { CollabBadge } from './DocumentCard'
import { IconSharedWithMe } from './icons'
import KeyChange from './KeyChange'
import { KIND_META } from './kinds'
import KindIcon from './KindIcon'
import type { Library, LibraryState } from './library'
import { workspaceErrorText } from './workspaceError'

/**
 * What others shared with this person.
 *
 * Something new waits to be accepted first: whoever knows an address can send
 * something to it, and that should not lie among one's own work unasked. One
 * whose sender does not check out is listed too, closed, and says why: a
 * document that is just missing would be a riddle.
 */
export default function SharedWithMe({ state, library, act }: {
  state: LibraryState
  library: Library | null
  act: (change: Promise<unknown> | undefined) => void
}) {
  const { t } = useLanguage()
  const leaving = useWindow<SharedDoc>()
  const trusting = useWindow<SharedDoc>()

  if (state.replaced) return null // the page says it above everything
  if (!state.shared && state.sharedFailed) {
    return (
      <EmptyState
        icon={<AlertTriangle className="h-6 w-6" />}
        title={t('workspace.loadError')}
        description={workspaceErrorText(state.sharedFailed, t)}
        action={<Button onClick={() => void library?.retry()}>{t('common.retry')}</Button>}
      />
    )
  }
  if (!state.shared) return <div className="space-y-2.5" aria-busy="true"><Skeleton height="h-[92px]" /><Skeleton height="h-[92px]" /></div>
  if (!state.shared.length) {
    return <EmptyState icon={<IconSharedWithMe className="h-6 w-6" />} title={t('workspace.sharedTitle')} description={t('workspace.share.inboxEmpty')} />
  }

  const list = (title: string, items: SharedDoc[]) => items.length > 0 && (
    <section aria-label={title}>
      <h2 className="mb-2.5 text-base font-semibold text-content">
        {title}<span className="num ml-2 text-xs font-normal text-content-tertiary">{items.length}</span>
      </h2>
      <ul className="space-y-2.5">
        {items.map((item) => (
          <Shared
            key={item.documentId}
            item={item}
            actions={(
              <>
                {item.change && <Button size="sm" onClick={() => trusting.show(item)}>{t('workspace.share.checkNumber')}</Button>}
                {item.readable && !item.accepted && (
                  <Button size="sm" variant="primary" leadingIcon={<Check className="h-4 w-4" />} onClick={() => act(library?.accept(item.documentId))}>{t('workspace.share.accept')}</Button>
                )}
                <Button size="sm" variant="ghost" leadingIcon={<X className="h-4 w-4" />} onClick={() => leaving.show(item)}>
                  {t(item.accepted ? 'workspace.share.leave' : 'workspace.share.decline')}
                </Button>
              </>
            )}
          />
        ))}
      </ul>
    </section>
  )

  return (
    <div className="space-y-8">
      {list(t('workspace.share.pendingHeading'), state.shared.filter((d) => !d.accepted))}
      {list(t('workspace.share.acceptedHeading'), state.shared.filter((d) => d.accepted))}
      {leaving.about && (
        <ActionDialog
          key={`leave ${leaving.key}`}
          open={leaving.open}
          onClose={leaving.hide}
          size="sm"
          title={t(leaving.about.accepted ? 'workspace.share.leaveTitle' : 'workspace.share.declineTitle')}
          description={t('workspace.share.leaveBody', { name: leaving.about.senderName || leaving.about.senderEmail })}
          confirm={t(leaving.about.accepted ? 'workspace.share.leave' : 'workspace.share.decline')}
          danger
          run={async () => library?.leave(leaving.about!.documentId)}
          errorText={(err) => workspaceErrorText(err, t)}
        />
      )}
      {trusting.about && <Trust key={`trust ${trusting.key}`} item={trusting.about} open={trusting.open} onClose={trusting.hide} state={state} library={library} />}
    </div>
  )
}

/** Compares the number with the sender, and goes on with the new one. */
function Trust({ item, open, onClose, state, library }: {
  item: SharedDoc; open: boolean; onClose: () => void; state: LibraryState; library: Library | null
}) {
  const { t } = useLanguage()
  const [sure, setSure] = useState(false)
  if (!item.change || !state.sharing) return null
  return (
    <ActionDialog
      open={open}
      onClose={onClose}
      title={item.senderName || item.senderEmail}
      description={item.senderName ? item.senderEmail : undefined}
      confirm={t('workspace.share.trustNumber')}
      ready={sure}
      run={async () => library?.trust(item)}
      errorText={(err) => workspaceErrorText(err, t)}
    >
      <KeyChange mine={state.sharing.identity} offered={item.change.offered} before={item.change.before} sure={sure} onSure={setSure} />
    </ActionDialog>
  )
}

const TRUST = {
  'first-seen': { icon: Eye, look: 'text-content-tertiary', text: 'workspace.share.senderFirstSeen' },
  known: { icon: ShieldCheck, look: 'text-success', text: 'workspace.share.senderKnown' },
  changed: { icon: AlertTriangle, look: 'text-danger', text: 'workspace.share.senderKeyChanged' },
  unverified: { icon: AlertTriangle, look: 'text-danger', text: 'workspace.share.senderUnverified' },
} as const satisfies Record<SenderTrust, unknown>

function Shared({ item, actions }: { item: SharedDoc; actions: ReactNode }) {
  const { t } = useLanguage()
  const fmt = useFormat()
  const trust = TRUST[item.trust]
  const mayEdit = item.role === ROLE_EDITOR
  const name = item.title || t('workspace.untitled')
  return (
    <li data-shared={item.documentId} data-trust={item.trust} className={cn('relative rounded-2xl border bg-surface p-3.5 shadow-xs transition-colors duration-fast', !item.readable ? 'border-danger-border' : item.accepted ? 'border-line hover:border-line-strong' : 'border-line')}>
      <div className="flex items-start gap-3.5">
        <KindIcon kind={item.kind} size={36} className="shrink-0" title={t(KIND_META[item.kind].labelKey)} />
        <div className="min-w-0 flex-1">
          <div className="flex min-w-0 flex-wrap items-center gap-2">
            <p className="min-w-0 truncate text-sm font-semibold text-content">
              {!item.readable ? t('workspace.share.sealedDocument')
                // Covers all of it, like the cards of one's own documents.
                : item.accepted ? <Link to={workspacePath(item.documentId)} className="after:absolute after:inset-0 after:rounded-2xl after:content-['']">{name}</Link> : name}
            </p>
            {item.readable && (
              <Badge icon={mayEdit ? <Pencil className="h-3 w-3" aria-hidden="true" /> : <Eye className="h-3 w-3" aria-hidden="true" />}>
                {t(mayEdit ? 'workspace.share.roleEditor' : 'workspace.share.roleViewer')}
              </Badge>
            )}
            {item.editMode === 'collaborative' && <CollabBadge />}
          </div>
          <p className="mt-0.5 truncate text-xs text-content-secondary" title={item.senderEmail}>
            {t('workspace.share.sharedBy', { name: item.senderName || item.senderEmail })}
            <span className="mx-1.5" aria-hidden="true">·</span>
            {fmt.date(item.sharedAt)}
          </p>
          <p className={cn('mt-1.5 flex items-center gap-1.5 text-2xs', trust.look)}>
            <trust.icon className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
            {t(trust.text)}
          </p>
          {item.readable
            ? item.safetyNumber && <p title={t('workspace.share.compareHint')} className="relative z-10 mt-1 w-fit select-all break-words font-mono text-2xs tracking-wider text-content-tertiary">{item.safetyNumber}</p>
            : <p className="mt-1 text-xs text-content-secondary">{t(item.trust === 'changed' ? 'workspace.share.sealedExplain' : 'workspace.share.unverifiedExplain')}</p>}
        </div>
      </div>
      <div className="relative z-10 mt-3 flex w-fit flex-wrap items-center gap-2">{actions}</div>
    </li>
  )
}
