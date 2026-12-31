import { useCallback, useEffect, useState } from 'react'
import { LogOut, Monitor, MonitorSmartphone, RefreshCw, Smartphone, Tablet, X } from 'lucide-react'
import { authApi, type Session } from '../../api'
import { useLanguage } from '../../context/LanguageContext'
import { useFormat } from '../../context/PreferencesContext'
import { useToast } from '../../context/ToastContext'
import { accountErrorText } from '../../utils/accountError'
import { deviceText, whereText } from '../../utils/device'
import { Badge, Button, IconButton, SkeletonRow } from '../ui'
import SettingsCard, { SettingsRow } from './SettingsCard'

const ICONS: Record<string, typeof Monitor> = { Mobile: Smartphone, Tablet }

/** Settings → Security → Active sessions: where the account is open now. */
export default function SessionsCard() {
  const { t } = useLanguage()
  const fmt = useFormat()
  const { showToast } = useToast()
  const [sessions, setSessions] = useState<Session[] | null>(null)
  const [failed, setFailed] = useState(false)
  const [busy, setBusy] = useState('')

  const load = useCallback(async () => {
    try {
      setSessions((await authApi.sessions()).data.sessions)
      setFailed(false)
    } catch {
      setFailed(true)
    }
  }, [])
  useEffect(() => { void load() }, [load])

  const run = async (what: string, action: () => Promise<unknown>, done: string) => {
    if (busy) return
    setBusy(what)
    try {
      await action()
      showToast(done)
      await load()
    } catch (err) {
      showToast(accountErrorText(err, t), 'error')
    } finally {
      setBusy('')
    }
  }

  // This one first, then the latest activity.
  const sorted = sessions && [...sessions].sort((a, b) => Number(b.current) - Number(a.current) || b.last_activity.localeCompare(a.last_activity))

  return (
    <SettingsCard
      icon={MonitorSmartphone}
      title={t('sec.activeSessions')}
      badge={<IconButton size="sm" label={t('common.refresh')} onClick={() => void load()}><RefreshCw className="h-4 w-4" /></IconButton>}
      testId="sessions"
    >
      {failed ? <p role="alert" className="text-sm text-danger">{t('sec.loadFailed')}</p>
        : !sorted ? <SkeletonRow count={2} />
          : (
            <>
              <ul className="space-y-2">
                {sorted.map((s) => (
                  <SettingsRow
                    key={s.id}
                    icon={ICONS[s.device.device] ?? Monitor}
                    title={deviceText(s.device) || t('sec.unknownDevice')}
                    badges={s.current && <Badge tone="success">{t('sec.thisDevice')}</Badge>}
                    detail={[whereText(s.location, t) || t('sec.unknownLocation'), s.ip, t('sec.lastActive', { when: fmt.relative(s.last_activity) })].join(' · ')}
                    action={!s.current && (
                      <IconButton
                        size="sm" label={`${t('sec.revokeSession')}: ${deviceText(s.device) || t('sec.unknownDevice')}`}
                        loading={busy === s.id} disabled={!!busy}
                        onClick={() => void run(s.id, () => authApi.endSession(s.id), t('sec.sessionRevoked'))}
                      >
                        <X className="h-4 w-4" />
                      </IconButton>
                    )}
                  />
                ))}
              </ul>
              {sorted.length > 1 && (
                <Button
                  wrap className="mt-4" loading={busy === 'others'} disabled={!!busy} leadingIcon={<LogOut className="h-4 w-4" />}
                  onClick={() => void run('others', () => authApi.endOtherSessions(), t('sec.othersEnded'))}
                >
                  {t('sec.endOthers')}
                </Button>
              )}
            </>
          )}
    </SettingsCard>
  )
}
