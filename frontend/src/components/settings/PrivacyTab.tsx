import { useEffect, useState } from 'react'
import { Database, Download, History, UserMinus } from 'lucide-react'
import { authApi, vaultLockApi, type SignInEntry, type SignInPlace } from '../../api'
import { useAuth } from '../../context/AuthContext'
import { useLanguage } from '../../context/LanguageContext'
import { useFormat } from '../../context/PreferencesContext'
import { useToast } from '../../context/ToastContext'
import { actionText } from '../../utils/actions'
import { deviceText, whereText } from '../../utils/device'
import { saveTextFile } from '../../utils/saveTextFile'
import { Badge, Button, Card, SkeletonRow } from '../ui'
import SettingsCard from './SettingsCard'
import SignInList from './SignInList'

const PAGE = 25

/** Settings → Privacy: what the server knows about somebody, for them. */
export default function PrivacyTab() {
  const { me } = useAuth()
  const { t } = useLanguage()
  const fmt = useFormat()
  const { showToast } = useToast()
  const [exporting, setExporting] = useState(false)
  const [places, setPlaces] = useState<SignInPlace[]>([])
  const [history, setHistory] = useState<SignInEntry[] | null>(null)
  const [total, setTotal] = useState(0)
  const [more, setMore] = useState(false)
  const [failed, setFailed] = useState(false)

  const load = async (offset: number) => {
    setMore(true)
    try {
      const { data } = await authApi.signIns(PAGE, offset)
      setPlaces(data.places)
      setHistory((had) => (offset ? [...(had ?? []), ...data.history] : data.history))
      setTotal(data.total)
      setFailed(false)
    } catch {
      setFailed(true)
    } finally {
      setMore(false)
    }
  }
  useEffect(() => { void load(0) }, [])

  if (!me) return null

  const exportData = async () => {
    if (exporting) return
    setExporting(true)
    try {
      // Counts only: what the Vault holds, the server cannot read either.
      const [now, sessions, signIns, vault, notifications, preferences] = await Promise.all([
        authApi.me(), authApi.sessions(), authApi.signIns(200), vaultLockApi.summary(),
        authApi.getNotificationPreferences(), authApi.getPreferences(),
      ])
      const { user, storage, company, permissions } = now.data
      const { avatar, ...account } = user
      saveTextFile(`avikeep-account-${new Date().toISOString().slice(0, 10)}.json`, JSON.stringify({
        exported_at: new Date().toISOString(),
        server: window.location.origin,
        company: company.name,
        account: { ...account, has_picture: !!avatar, permissions },
        storage,
        sessions: sessions.data.sessions,
        sign_ins: signIns.data,
        vault: vault.data,
        notifications: notifications.data,
        preferences: preferences.data,
      }, null, 2), 'application/json')
      showToast(t('privacy.exportDone'))
    } catch {
      showToast(t('privacy.exportFailed'), 'error')
    } finally {
      setExporting(false)
    }
  }

  return (
    <div className="space-y-5">
      <SettingsCard icon={Database} title={t('privacy.exportTitle')} description={t('privacy.exportDesc')}>
        <Button onClick={() => void exportData()} loading={exporting} leadingIcon={<Download className="h-4 w-4" />}>{t('privacy.exportButton')}</Button>
      </SettingsCard>

      <SettingsCard icon={History} title={t('privacy.historyTitle')} description={t('privacy.historyDesc')}>
        {failed && !history ? <p role="alert" className="text-sm text-danger">{t('account.err.noAnswer')}</p>
          : !history ? <SkeletonRow count={4} />
            : !history.length ? <p className="text-sm text-content-tertiary">{t('privacy.historyEmpty')}</p>
              : (
                <>
                  {places.length > 0 && (
                    <div className="mb-5 grid gap-2 sm:grid-cols-2">
                      {places.slice(0, 6).map((p) => (
                        <Card key={p.ip} padding="sm">
                          <div className="flex items-center justify-between gap-2">
                            <p className="truncate font-mono text-xs text-content">{p.ip}</p>
                            <Badge tone={p.last_action === 'signin.success' ? 'success' : 'danger'}>{actionText(p.last_action, t)}</Badge>
                          </div>
                          <p className="mt-1 truncate text-xs text-content-secondary">{[whereText(p.location, t), deviceText(p.device)].filter(Boolean).join(' · ')}</p>
                          <p className="mt-0.5 text-2xs text-content-tertiary">{t('privacy.visits', { count: p.count })} · {t('privacy.lastSeen')} {fmt.date(p.last_seen)}</p>
                        </Card>
                      ))}
                    </div>
                  )}
                  <SignInList entries={history} />
                  {history.length < total && (
                    <Button className="mt-3" onClick={() => void load(history.length)} loading={more}>{t('common.showMore')}</Button>
                  )}
                </>
              )}
      </SettingsCard>

      <SettingsCard icon={UserMinus} title={t('privacy.accountTitle')} description={t('privacy.accountBody', { company: me.company.name || t('gate.thisServer') })} />
    </div>
  )
}
