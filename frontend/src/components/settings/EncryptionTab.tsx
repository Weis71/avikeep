import { Folder, Globe, Lock } from 'lucide-react'
import { useAuth } from '../../context/AuthContext'
import { useLanguage } from '../../context/LanguageContext'
import SettingsCard from './SettingsCard'

const PRIVATE = ['vault', 'spaces', 'docs', 'chats', 'backups'] as const

/** Settings → Encryption: which data is protected how, without promising more
 *  than there is. */
export default function EncryptionTab() {
  const { me } = useAuth()
  const { t } = useLanguage()
  if (!me) return null
  return (
    <div className="space-y-5">
      <SettingsCard icon={Folder} title={t('enc.standard.title')} description={t('enc.standard.body')} testId="enc-standard">
        <p className="max-w-[72ch] text-sm leading-relaxed text-content-secondary">
          {t(me.company.admins_open_personal ? 'enc.standard.visits' : 'enc.standard.noVisits')}
        </p>
      </SettingsCard>

      <SettingsCard icon={Lock} title={t('enc.private.title')} description={t('enc.private.body')} testId="enc-private">
        <ul className="list-disc space-y-1 pl-5 text-sm text-content">
          {PRIVATE.map((what) => <li key={what}>{t(`enc.private.${what}`)}</li>)}
        </ul>
        <p className="mt-4 max-w-[72ch] text-sm leading-relaxed text-content-tertiary">{t('enc.private.limit')}</p>
      </SettingsCard>

      <SettingsCard
        icon={Globe}
        title={t('enc.transport.title')}
        // Without HTTPS this app runs only on the server's own computer.
        description={t(window.location.protocol === 'https:' ? 'enc.transport.https' : 'enc.transport.local')}
      />
    </div>
  )
}
