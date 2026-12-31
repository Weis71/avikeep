import { useCallback, useEffect, useState } from 'react'
import { Bell, HardDrive, LogIn, Share2 } from 'lucide-react'
import { authApi, type NotificationPreferences } from '../../api'
import { useLanguage } from '../../context/LanguageContext'
import { useToast } from '../../context/ToastContext'
import type { TranslationKey } from '../../i18n'
import { accountErrorText } from '../../utils/accountError'
import { Button, Dialog, SkeletonRow, Switch } from '../ui'
import SettingsCard, { SettingsRow } from './SettingsCard'

type Choice = keyof NotificationPreferences

const CHOICES: { id: Choice; icon: typeof Bell; label: TranslationKey; body: TranslationKey }[] = [
  { id: 'login_alerts', icon: LogIn, label: 'notif.loginLabel', body: 'notif.loginDesc' },
  { id: 'share_alerts', icon: Share2, label: 'notif.shareLabel', body: 'notif.shareDesc' },
  { id: 'storage_alerts', icon: HardDrive, label: 'notif.storageLabel', body: 'notif.storageDesc' },
]

/** Settings → Notifications. What cannot be switched off is said below. */
export default function NotificationsTab() {
  const { t } = useLanguage()
  const { showToast } = useToast()
  const [prefs, setPrefs] = useState<NotificationPreferences | null>(null)
  const [failed, setFailed] = useState('')
  const [asking, setAsking] = useState(false)

  const load = useCallback(async () => {
    setFailed('')
    try {
      setPrefs((await authApi.getNotificationPreferences()).data)
    } catch (err) {
      setFailed(accountErrorText(err, t))
    }
  }, [t])
  useEffect(() => { void load() }, [load])

  const set = async (id: Choice, on: boolean) => {
    if (!prefs) return
    const before = prefs
    setPrefs({ ...prefs, [id]: on })
    try {
      setPrefs((await authApi.setNotificationPreferences({ ...prefs, [id]: on })).data)
    } catch (err) {
      setPrefs(before)
      showToast(accountErrorText(err, t), 'error')
    }
  }

  return (
    <SettingsCard icon={Bell} title={t('settingsNav.notifications')} description={t('notif.subtitle')}>
      {failed ? (
        <div className="flex flex-wrap items-center gap-3">
          <p role="alert" className="text-sm text-danger">{failed}</p>
          <Button size="sm" onClick={() => void load()}>{t('common.retry')}</Button>
        </div>
      ) : !prefs ? <SkeletonRow count={3} /> : (
        <ul className="space-y-2">
          {CHOICES.map(({ id, icon, label, body }) => (
            <SettingsRow
              key={id}
              icon={icon}
              title={t(label)}
              detail={t(body)}
              action={(
                <Switch
                  id={`notif-${id}`} label={t(label)} checked={prefs[id]}
                  // Without this mail nobody notices a stranger's sign-in.
                  onChange={(on) => { if (id === 'login_alerts' && !on) setAsking(true); else void set(id, on) }}
                />
              )}
            />
          ))}
        </ul>
      )}
      <p className="mt-5 max-w-[72ch] border-t border-line-subtle pt-4 text-xs leading-relaxed text-content-tertiary">{t('notif.always')}</p>

      <Dialog
        open={asking} onClose={() => setAsking(false)} size="sm" title={t('notif.offTitle')} description={t('notif.offBody')}
        footer={<>
          <Button onClick={() => setAsking(false)}>{t('common.cancel')}</Button>
          <Button variant="danger" onClick={() => { setAsking(false); void set('login_alerts', false) }}>{t('notif.off')}</Button>
        </>}
      />
    </SettingsCard>
  )
}
