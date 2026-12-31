import { useState, type FormEvent } from 'react'
import { KeyRound, RefreshCw } from 'lucide-react'
import { useAccountKey } from '../../context/AccountKeyContext'
import { useAuth } from '../../context/AuthContext'
import { useLanguage } from '../../context/LanguageContext'
import { accountErrorText } from '../../utils/accountError'
import { passwordProblem } from '../../utils/passwordPolicy'
import { refusalOf } from '../../utils/refusal'
import { changePassword } from '../../utils/signIn'
import { PasswordInput, SecondFactorInput } from '../account/PasswordInput'
import { PasswordMeter } from '../auth/fields'
import { Button } from '../ui'
import SettingsCard from './SettingsCard'

/** Settings → Security → Password. The account key, which this browser holds,
 *  is sealed under the new password and goes to the server in the same request:
 *  it takes both or neither. */
export default function ChangePasswordCard() {
  const { user, forgetKey, refreshUser } = useAuth()
  const { getAccountKey } = useAccountKey()
  const { t } = useLanguage()
  const [current, setCurrent] = useState('')
  const [next, setNext] = useState('')
  const [code, setCode] = useState('')
  const [busy, setBusy] = useState(false)
  const [note, setNote] = useState<{ text: string; ok: boolean } | null>(null)

  if (!user) return null
  const about = [user.email, user.full_name]

  const submit = async (e: FormEvent) => {
    e.preventDefault()
    const accountKey = getAccountKey()
    if (busy || !accountKey) return
    const weak = passwordProblem(next, about)
    setNote(weak ? { text: t(weak), ok: false } : null)
    if (weak) return
    setBusy(true)
    try {
      await changePassword(user.email, accountKey, current, next, user.totp_enabled ? code.trim() : undefined)
      setCurrent('')
      setNext('')
      setCode('')
      setNote({ text: t('account.password.changed'), ok: true })
    } catch (err) {
      const { status, code: why } = refusalOf(err)
      setNote({ text: status === 0 ? t('account.password.unsure') : accountErrorText(err, t), ok: false })
      if (status > 0) setCode('') // it counts only once
      if (why === 'CODE_REQUIRED') await refreshUser() // switched on elsewhere: show the field
      if (why === 'KEY_MISMATCH' || why === 'NO_ACCOUNT_KEY') await forgetKey()
    } finally {
      setBusy(false)
    }
  }

  return (
    <SettingsCard icon={KeyRound} title={t('profile.changePassword')}>
      <form onSubmit={submit} className="max-w-md space-y-4" data-testid="change-password">
        <PasswordInput id="current-password" label={t('profile.currentPassword')} value={current} onChange={(e) => setCurrent(e.target.value)} />
        {user.totp_enabled && <SecondFactorInput id="change-password-code" value={code} onChange={setCode} />}
        <div>
          <PasswordInput id="new-password" label={t('login.newPassword')} autoComplete="new-password" value={next} onChange={(e) => setNext(e.target.value)} />
          <PasswordMeter password={next} about={about} />
        </div>
        {note && <p role={note.ok ? 'status' : 'alert'} className={`text-sm ${note.ok ? 'text-success' : 'text-danger'}`}>{note.text}</p>}
        <Button type="submit" loading={busy} disabled={!current || !next || (user.totp_enabled && !code.trim())} leadingIcon={<RefreshCw className="h-4 w-4" />}>
          {t('profile.updatePassword')}
        </Button>
      </form>
    </SettingsCard>
  )
}
