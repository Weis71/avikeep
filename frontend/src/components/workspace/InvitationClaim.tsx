import { useEffect, useRef, useState } from 'react'
import { AlertTriangle } from 'lucide-react'
import { useAuth } from '../../context/AuthContext'
import { useLanguage } from '../../context/LanguageContext'
import type { Translate } from '../../utils/accountError'
import { refusalOf } from '../../utils/refusal'
import { GrantVerificationError } from '../../utils/workspace/grant'
import { forgetInvitationSecret, invitationSecret } from '../../utils/workspace/invitationSecret'
import { InvitationLinkError, claimInvitation } from '../../utils/workspace/invite'
import { Button, EmptyState, Spinner } from '../ui'
import type { Library, LibraryState } from './library'
import { workspaceErrorText } from './workspaceError'

/**
 * Uses an invitation and opens its document. The person said on the page of the
 * link (pages/InvitePage.tsx) that they want it; that page also left the key
 * here. Without it nothing happens, whatever address led here.
 */
export default function InvitationClaim({ id, library, state, onOpen, onBack }: {
  id: string
  library: Library | null
  state: LibraryState
  onOpen: (document: string) => void
  onBack: () => void
}) {
  const { t } = useLanguage()
  const { user } = useAuth()
  const [why, setWhy] = useState<unknown>(null)
  const [turn, setTurn] = useState(0)
  const going = useRef(-1)
  const { sharing } = state

  useEffect(() => {
    if (!library || !sharing || !user || going.current === turn) return
    going.current = turn // an invitation can be used once: never two at a time
    void (async () => {
      try {
        const secret = invitationSecret(id)
        if (!secret) throw new InvitationLinkError('damaged')
        const document = await claimInvitation(id, secret, sharing.identity, user.id, sharing.known)
        forgetInvitationSecret(id)
        await library.readShared()
        onOpen(document)
      } catch (err) {
        const { code, data } = refusalOf(err)
        if (code !== 'ALREADY_HAVE_ACCESS') return setWhy(err)
        forgetInvitationSecret(id)
        onOpen(String(data.document_id))
      }
    })()
  }, [id, library, sharing, user, turn, onOpen])

  const failed = why ?? (sharing ? null : state.sharedFailed)
  if (!state.replaced && !failed) {
    return (
      <div role="status" className="flex flex-1 flex-col items-center justify-center gap-3">
        <Spinner size="lg" label={null} />
        <p className="text-sm text-content-secondary">{t('invite.claiming')}</p>
      </div>
    )
  }
  const { title, text, again } = state.replaced ? { title: t('invite.failed'), text: t('workspace.err.replaced'), again: false } : textOf(failed, t)
  return (
    <div className="flex flex-1 items-center justify-center overflow-auto">
      <EmptyState
        icon={<AlertTriangle className="h-6 w-6" />}
        title={title}
        description={text}
        action={again && <Button variant="primary" onClick={() => { setWhy(null); setTurn(turn + 1); void library?.retry() }}>{t('common.retry')}</Button>}
        secondaryAction={<Button onClick={onBack}>{t('invite.openWorkspace')}</Button>}
      />
    </div>
  )
}

/** What went wrong, and whether another try may help. */
function textOf(err: unknown, t: Translate): { title: string; text: string; again: boolean } {
  if (err instanceof InvitationLinkError || err instanceof GrantVerificationError) {
    return err instanceof InvitationLinkError && err.why === 'damaged'
      ? { title: t('invite.missingKey'), text: t('invite.missingKeyDetail'), again: false }
      : { title: t('invite.keysTitle'), text: t('invite.keysBody'), again: false }
  }
  switch (refusalOf(err).code) {
    // Also when the answer to the first try got lost.
    case 'INVITE_UNUSABLE': return { title: t('invite.unusable'), text: t('invite.claimedBody'), again: false }
    case 'INVITE_WRONG_ACCOUNT': return { title: t('invite.wrongAccount'), text: t('invite.wrongAccountBody'), again: false }
    case 'NOT_FOUND': return { title: t('invite.notFound'), text: t('invite.deadBody'), again: false }
    default: return { title: t('invite.failed'), text: workspaceErrorText(err, t), again: true }
  }
}
