import { useState } from 'react'
import { workspaceApi } from '../../api'
import { useLanguage } from '../../context/LanguageContext'
import { useToast } from '../../context/ToastContext'
import { refusalOf } from '../../utils/refusal'
import type { ImportResult } from '../../utils/workspace/officeImport'
import { ActionDialog, Notice } from '../ui'
import type { Library } from './library'
import { lostText } from './lostText'
import { workspaceErrorText } from './workspaceError'

/** The file as it was read here, before anything was given up. */
type Found = ImportResult & { revision: number }

/**
 * The way back from the Office editor to end-to-end encryption.
 *
 * First it says what will happen. Then everybody has to leave the Office
 * editor and the file is read in this browser. Whatever would be lost is named
 * before the readable file is deleted: the last words the editor did not hand
 * over, and what this app's own editors have no place for.
 */
export default function ReturnToE2EEDialog({ documentId, library, open, onStart, onClose }: {
  documentId: string
  library: Library
  open: boolean
  /** Everybody has to leave now, this page as well. */
  onStart: () => void
  onClose: () => void
}) {
  const { t } = useLanguage()
  const { showToast } = useToast()
  const [incomplete, setIncomplete] = useState(false)
  const [found, setFound] = useState<Found | null>(null)

  const take = async (file: Found) => {
    try {
      await library.fromOffice(documentId, file.model, file.revision, incomplete)
    } catch (err) {
      setFound(null) // somebody got in again meanwhile: from the beginning
      throw err
    }
    showToast(t('workspace.collab.returnDone'))
  }

  const run = async () => {
    if (found) return take(found)
    onStart()
    const { data: closed } = await workspaceApi.closeOffice(documentId, incomplete)
    if (!closed.complete && !incomplete) { setIncomplete(true); return false }
    const { data, revision } = await workspaceApi.officeContent(documentId)
    // Big, and rarely needed.
    const { importOfficeFile } = await import('../../utils/workspace/officeImport')
    const file = { ...await importOfficeFile(closed.format, data), revision }
    if (!file.dropped.length) return take(file)
    setFound(file)
    return false
  }

  return (
    <ActionDialog
      open={open}
      onClose={onClose}
      size="lg"
      title={t('workspace.collab.returnTitle')}
      description={t('workspace.collab.returnSubtitle')}
      confirm={t(found ? 'workspace.collab.returnDroppedConfirm' : incomplete ? 'workspace.collab.returnAnyway' : 'workspace.collab.returnConfirm')}
      danger={incomplete || !!found}
      run={run}
      errorText={(err) => (refusalOf(err).status === -1 ? t('workspace.collab.returnImportFailed') : workspaceErrorText(err, t))}
    >
      {!incomplete && !found && (
        <Notice>
          <p className="font-medium text-content">{t('workspace.collab.returnHeading')}</p>
          <ol className="mt-2 list-decimal space-y-1.5 pl-4">
            <li>{t('workspace.collab.returnStepImport')}</li>
            <li>{t('workspace.collab.returnStepEncrypt')}</li>
            <li>{t('workspace.collab.returnStepPurge')}</li>
          </ol>
        </Notice>
      )}
      {incomplete && <Notice tone="warning">{t('workspace.collab.returnStale')}</Notice>}
      {found && (
        <Notice tone="warning">
          <p className="font-medium text-content">{t('workspace.collab.returnDroppedTitle')}</p>
          <ul className="mt-2 list-disc space-y-1 pl-4">
            {lostText(found.dropped, t).map((line) => <li key={line}>{line}</li>)}
          </ul>
          <p className="mt-2">{t('workspace.collab.returnDroppedBody')}</p>
        </Notice>
      )}
    </ActionDialog>
  )
}
