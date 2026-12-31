import { CheckCircle2, ShieldX } from 'lucide-react'
import type { SignInEntry } from '../../api'
import { useLanguage } from '../../context/LanguageContext'
import { useFormat } from '../../context/PreferencesContext'
import { actionText } from '../../utils/actions'
import { deviceText, whereText } from '../../utils/device'
import { SettingsRow } from './SettingsCard'

/** Sign-ins and attempts at them, the latest first. */
export default function SignInList({ entries }: { entries: SignInEntry[] }) {
  const { t } = useLanguage()
  const fmt = useFormat()
  return (
    <ul className="space-y-2">
      {entries.map((e, i) => {
        const good = e.action === 'signin.success'
        return (
          <SettingsRow
            key={`${e.at}-${i}`}
            icon={good ? CheckCircle2 : ShieldX}
            tone={good ? 'success' : 'danger'}
            title={actionText(e.action, t)}
            detail={[deviceText(e.device), whereText(e.location, t), e.ip].filter(Boolean).join(' · ')}
            action={<span className="num text-xs text-content-tertiary">{fmt.dateTime(e.at)}</span>}
          />
        )
      })}
    </ul>
  )
}
