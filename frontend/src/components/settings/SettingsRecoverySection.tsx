import { useState } from 'react'
import { CheckCircle2, KeyRound, RefreshCw } from 'lucide-react'
import { useAuth } from '../../context/AuthContext'
import { useLanguage } from '../../context/LanguageContext'
import { useFormat } from '../../context/PreferencesContext'
import RecoveryKeySetup from '../account/RecoveryKeySetup'
import { Button, Dialog } from '../ui'
import SettingsCard from './SettingsCard'

/** The recovery key: since when there is one, and a way to make another. The
 *  key itself cannot be shown again: neither the server nor this browser has
 *  it. */
export default function SettingsRecoverySection() {
  const { user, refreshUser } = useAuth()
  const { t } = useLanguage()
  const fmt = useFormat()
  const [open, setOpen] = useState(false)
  const [replaced, setReplaced] = useState(false)

  return (
    <SettingsCard icon={KeyRound} title={t('recovery.title')} description={t('account.recovery.setting')}>
      {user?.recovery_key_set_at && (
        <p className="mb-4 flex items-center gap-2 text-sm text-content" data-testid="recovery-status">
          <CheckCircle2 className="h-4 w-4 shrink-0 text-success" aria-hidden />
          {t('account.recovery.since', { date: fmt.date(user.recovery_key_set_at) })}
        </p>
      )}
      {replaced && <p role="status" className="mb-4 text-sm text-success">{t('account.recovery.replaced')}</p>}
      <Button wrap onClick={() => { setReplaced(false); setOpen(true) }} leadingIcon={<RefreshCw className="h-4 w-4" />}>
        {t('account.recovery.make')}
      </Button>

      <Dialog
        open={open}
        onClose={() => setOpen(false)}
        dismissOnOverlayClick={false}
        title={t('account.recovery.make')}
        description={t('account.recovery.makeBody')}
      >
        <RecoveryKeySetup
          onCancel={() => setOpen(false)}
          onDone={() => { setOpen(false); setReplaced(true); void refreshUser() }}
        />
      </Dialog>
    </SettingsCard>
  )
}
