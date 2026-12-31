import { useLanguage } from '../../context/LanguageContext'
import { Button, Dialog } from '../ui'
import { Code, Facts } from './kit'

/** A first password, to pass on. It was made in this browser, and nobody can
 *  show it again. */
export default function HandOver({ open, onClose, title, name, email, password }: {
  open: boolean
  onClose: () => void
  title: string
  name: string
  email: string
  password: string
}) {
  const { t } = useLanguage()
  return (
    <Dialog
      open={open} onClose={onClose} title={title} dismissOnOverlayClick={false}
      description={t('admin.handOver', { name })}
      footer={<Button id="handed-over" variant="primary" onClick={onClose}>{t('admin.handOver.done')}</Button>}
    >
      <div className="space-y-4 pt-1">
        <Facts facts={[[t('admin.handOver.address'), window.location.origin], [t('admin.handOver.email'), email]]} />
        <div>
          <p className="mb-1.5 text-xs text-content-tertiary">{t('admin.firstPassword')}</p>
          <Code value={password} label={t('admin.firstPassword')} testId="first-password" />
        </div>
        <p className="text-sm text-content-secondary">{t('admin.handOver.once')}</p>
      </div>
    </Dialog>
  )
}
