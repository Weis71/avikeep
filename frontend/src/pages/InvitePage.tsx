import { useLayoutEffect, useState } from 'react'
import type { ReactNode } from 'react'
import { useNavigate, useParams } from 'react-router-dom'
import { ArrowRight, FileLock2, Link2Off, Unplug } from 'lucide-react'
import { invitationApi } from '../api'
import BrandSpinner from '../components/BrandSpinner'
import PublicFrame, { PublicCard } from '../components/PublicFrame'
import { Button, Notice } from '../components/ui'
import { useAuth } from '../context/AuthContext'
import { useLanguage } from '../context/LanguageContext'
import { useFormat } from '../context/PreferencesContext'
import { useAnswer } from '../hooks/useAnswer'
import type { TranslationKey } from '../i18n'
import { PLACES, invitationPath } from '../utils/places'
import { refusalOf } from '../utils/refusal'
import { ROLE_EDITOR } from '../utils/workspace/grant'
import { invitationSecret, keepInvitationSecret } from '../utils/workspace/invitationSecret'
import { workspaceErrorText } from '../components/workspace/workspaceError'

const OVER: Record<'expired' | 'claimed' | 'revoked', [title: TranslationKey, text: TranslationKey]> = {
  expired: ['invite.expiredTitle', 'invite.deadBody'],
  revoked: ['invite.revokedTitle', 'invite.deadBody'],
  claimed: ['invite.claimedTitle', 'invite.claimedBody'],
}

/**
 * Where an invitation link leads, for anybody: who invites which address. The
 * document itself is opened inside the app (components/workspace/
 * InvitationClaim.tsx), behind the sign-in and everything that may have to be
 * done after it, such as unlocking.
 */
export default function InvitePage() {
  const { id = '' } = useParams()
  const { t } = useLanguage()
  const fmt = useFormat()
  const navigate = useNavigate()
  const { user, loading } = useAuth()
  const [secret, setSecret] = useState('')
  useLayoutEffect(() => {
    keepInvitationSecret(id)
    setSecret(invitationSecret(id))
  }, [id])
  const { data, error, busy, reload } = useAnswer(`invitation ${id}`, () => invitationApi.preview(id))

  const page = (content: ReactNode) => <PublicFrame footer={data?.status === 'usable' && t('invite.linkWarning')}>{content}</PublicFrame>
  if (!data || loading) {
    if (!error || loading) return page(<div className="m-auto"><BrandSpinner size={40} /></div>)
    const { status, code } = refusalOf(error)
    if (code === 'NOT_FOUND' || status === 400) return page(<PublicCard icon={Link2Off} title={t('invite.notFound')} description={t('invite.deadBody')} testId="invite-unknown" />)
    return page(
      <PublicCard icon={Unplug} title={t('invite.failed')} description={workspaceErrorText(error, t)} testId="invite-failed">
        <Button onClick={() => void reload()} loading={busy}>{t('common.retry')}</Button>
      </PublicCard>,
    )
  }
  if (data.status !== 'usable') {
    const [title, text] = OVER[data.status]
    return page(
      <PublicCard icon={Link2Off} title={t(title)} description={t(text)} testId={`invite-${data.status}`}>
        {data.status === 'claimed' && <Button onClick={() => navigate(PLACES.workspace)}>{t('invite.openWorkspace')}</Button>}
      </PublicCard>,
    )
  }

  const other = !!user && user.email.toLowerCase() !== data.email.toLowerCase()
  return page(
    <PublicCard icon={FileLock2} title={t('invite.title', { name: data.inviter_name })} description={t(data.role === ROLE_EDITOR ? 'invite.subtitleEditor' : 'invite.subtitleViewer')} testId="invite-open">
      <dl className="divide-y divide-line-subtle rounded-xl border border-line text-sm">
        <Fact name={t('invite.forAddress')}>{data.email}</Fact>
        <Fact name={t('invite.expires')}>{fmt.date(data.expires_at)}</Fact>
      </dl>
      <div className="space-y-3 pt-5">
        {!secret ? (
          <Notice tone="danger">
            <p className="font-medium text-content">{t('invite.missingKey')}</p>
            <p className="mt-1">{t('invite.missingKeyDetail')}</p>
          </Notice>
        ) : other ? <Notice tone="warning">{t('invite.wrongAccountDetail', { email: data.email, mine: user.email })}</Notice> : (
          <>
            <Button variant="primary" fullWidth trailingIcon={<ArrowRight className="h-4 w-4" />} onClick={() => navigate(invitationPath(id))}>
              {t(user ? 'invite.open' : 'invite.signInToOpen')}
            </Button>
            {!user && <p className="text-xs text-content-tertiary">{t('invite.signInHint', { email: data.email })}</p>}
          </>
        )}
      </div>
    </PublicCard>,
  )
}

function Fact({ name, children }: { name: string; children: ReactNode }) {
  return (
    <div className="flex items-center justify-between gap-3 px-3.5 py-2.5">
      <dt className="shrink-0 text-content-tertiary">{name}</dt>
      <dd className="min-w-0 truncate font-medium text-content">{children}</dd>
    </div>
  )
}
