import { useState } from 'react'
import { useLanguage } from '../../context/LanguageContext'
import { ActionDialog, Checkbox, Notice } from '../ui'
import { workspaceErrorText } from './workspaceError'

/**
 * What it means to give a document to the Office editor.
 *
 * This is where somebody gives up end-to-end encryption, so it says without
 * softening that the server can read the document from then on, who else that
 * concerns, and that there is a way back. It has to be ticked: nobody gets past
 * it by clicking twice in the same place.
 */
export function CollabWarning({ collaborators, agreed, onAgree }: {
  /** How many others can open the document. They are told, not asked. */
  collaborators: number
  agreed: boolean
  onAgree: (agreed: boolean) => void
}) {
  const { t } = useLanguage()
  return (
    <>
      <Notice tone="warning">
        <p className="font-medium text-content">{t('workspace.collab.warnHeading')}</p>
        <ul className="mt-2 list-disc space-y-1.5 pl-4">
          <li>{t('workspace.collab.warnServerReads')}</li>
          <li>{t('workspace.collab.warnNotE2ee')}</li>
          <li>{t('workspace.collab.warnReversible')}</li>
          {collaborators > 0 && <li>{t('workspace.collab.warnCollaborators', { count: collaborators })}</li>}
        </ul>
      </Notice>
      <Checkbox id="collab-agree" checked={agreed} onChange={onAgree}>{t('workspace.collab.agree')}</Checkbox>
    </>
  )
}

/** Asks before a document goes to the Office editor. */
export default function ConvertToCollabDialog({ collaborators, open, onClose, convert }: {
  collaborators: number
  open: boolean
  onClose: () => void
  convert: () => Promise<void>
}) {
  const { t } = useLanguage()
  const [agreed, setAgreed] = useState(false)
  return (
    <ActionDialog
      open={open}
      onClose={onClose}
      size="lg"
      title={t('workspace.collab.convertTitle')}
      description={t('workspace.collab.convertSubtitle')}
      confirm={t('workspace.collab.convertConfirm')}
      danger
      ready={agreed}
      run={convert}
      errorText={(err) => workspaceErrorText(err, t)}
    >
      <CollabWarning collaborators={collaborators} agreed={agreed} onAgree={setAgreed} />
    </ActionDialog>
  )
}
