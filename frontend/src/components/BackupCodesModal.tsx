import { useLanguage } from '../context/LanguageContext'
import BackupCodesPanel from './account/BackupCodesPanel'
import { Button, Dialog } from './ui'

/** New backup codes in a window. Only its buttons close it: the codes cannot be
 *  shown a second time. */
export default function BackupCodesModal({ codes, onClose }: {
  /** Null when closed. */
  codes: string[] | null
  onClose: () => void
}) {
  const { t } = useLanguage()
  return (
    <Dialog
      open={!!codes}
      onClose={onClose}
      dismissOnOverlayClick={false}
      title={t('backupCodes.title')}
      description={t('backupCodes.subtitle')}
      footer={<Button variant="primary" onClick={onClose}>{t('backupCodes.done')}</Button>}
    >
      {codes && <BackupCodesPanel codes={codes} />}
    </Dialog>
  )
}
