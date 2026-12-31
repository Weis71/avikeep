import { useCallback, useEffect, useState } from 'react'
import { RefreshCw, ShieldCheck, Smartphone } from 'lucide-react'
import { twoFactorApi } from '../../api'
import { useAuth } from '../../context/AuthContext'
import { useLanguage } from '../../context/LanguageContext'
import { useToast } from '../../context/ToastContext'
import { accountErrorText } from '../../utils/accountError'
import TwoFactorSetup from '../account/TwoFactorSetup'
import BackupCodesModal from '../BackupCodesModal'
import { Badge, Button, Dialog } from '../ui'
import SettingsCard from './SettingsCard'

/** Settings → Security → Two-factor authentication, with its backup codes.
 *  Whether the person has to confirm that it is them is the server's business
 *  (components/account/ReauthDialog.tsx). */
export default function TwoFactorCard() {
  const { me, user, refreshUser } = useAuth()
  const { t } = useLanguage()
  const { showToast } = useToast()
  const [settingUp, setSettingUp] = useState(false)
  const [asking, setAsking] = useState<'off' | 'codes' | null>(null)
  const [busy, setBusy] = useState<'off' | 'codes' | null>(null)
  // Setting it up shows its own backup codes; these are the ones made later.
  const [codes, setCodes] = useState<string[] | null>(null)
  const [left, setLeft] = useState<number | null>(null)
  const on = !!user?.totp_enabled
  // They would only be asked to set it up again.
  const mandatory = !!me && (me.company.two_factor_required || me.user.role !== 'member')

  const count = useCallback(() => {
    twoFactorApi.backupCodesLeft().then(({ data }) => setLeft(data.left)).catch(() => setLeft(null))
  }, [])
  useEffect(() => { if (on) count() }, [on, count])

  const run = async (what: 'off' | 'codes', action: () => Promise<void>) => {
    setAsking(null)
    setBusy(what)
    try {
      await action()
    } catch (err) {
      showToast(accountErrorText(err, t), 'error')
    } finally {
      setBusy(null)
    }
  }
  const turnOff = () => run('off', async () => {
    await twoFactorApi.disable()
    await refreshUser()
    showToast(t('sec.totpDisabled'))
  })
  const renewCodes = () => run('codes', async () => {
    const { data } = await twoFactorApi.renewBackupCodes()
    setCodes(data.backup_codes)
    setLeft(data.backup_codes.length)
  })

  return (
    <SettingsCard
      icon={ShieldCheck}
      title={t('sec.twoFactorTitle')}
      badge={on && <Badge tone="success" dot>{t('sec.enabled')}</Badge>}
      description={t(on ? 'sec.totpProtected' : 'sec.totpSetupHint')}
      testId="two-factor"
    >
      {settingUp ? (
        <div className="max-w-md">
          <TwoFactorSetup
            onCancel={() => setSettingUp(false)}
            onDone={async () => {
              await refreshUser()
              count()
              setSettingUp(false)
            }}
          />
        </div>
      ) : on ? (
        <>
          <div className="flex flex-wrap gap-2">
            <Button wrap onClick={() => setSettingUp(true)} leadingIcon={<Smartphone className="h-4 w-4" />}>{t('account.2fa.otherApp')}</Button>
            {!mandatory && (
              <Button wrap variant="danger" onClick={() => setAsking('off')} loading={busy === 'off'} disabled={busy !== null}>{t('sec.disable2fa')}</Button>
            )}
          </div>
          <div className="mt-6 border-t border-line-subtle pt-5">
            <h3 className="flex flex-wrap items-center gap-2 text-sm font-semibold text-content">
              {t('backupCodes.sectionTitle')}
              {left !== null && <Badge tone={left < 3 ? 'warning' : 'neutral'}>{t('backupCodes.remaining', { count: left })}</Badge>}
            </h3>
            <p className="mb-3 mt-1 max-w-[72ch] text-sm text-content-secondary">{t('backupCodes.sectionHint')}</p>
            <Button wrap onClick={() => setAsking('codes')} loading={busy === 'codes'} disabled={busy !== null} leadingIcon={<RefreshCw className="h-4 w-4" />}>
              {t('backupCodes.regenerate')}
            </Button>
          </div>
        </>
      ) : (
        <Button wrap variant="primary" onClick={() => setSettingUp(true)} leadingIcon={<ShieldCheck className="h-4 w-4" />}>{t('sec.setup2fa')}</Button>
      )}

      <BackupCodesModal codes={codes} onClose={() => setCodes(null)} />
      <Dialog
        open={asking === 'off'} onClose={() => setAsking(null)} size="sm"
        title={t('account.2fa.offTitle')} description={t('account.2fa.offBody')}
        footer={<>
          <Button onClick={() => setAsking(null)}>{t('common.cancel')}</Button>
          <Button variant="danger" onClick={turnOff}>{t('sec.disable2fa')}</Button>
        </>}
      />
      <Dialog
        open={asking === 'codes'} onClose={() => setAsking(null)} size="sm"
        title={t('account.2fa.renewTitle')} description={t('account.2fa.renewBody')}
        footer={<>
          <Button onClick={() => setAsking(null)}>{t('common.cancel')}</Button>
          <Button variant="primary" onClick={renewCodes}>{t('backupCodes.confirmRegenerate')}</Button>
        </>}
      />
    </SettingsCard>
  )
}
