import { useState, type FormEvent, type ReactNode } from 'react'
import { Lock } from 'lucide-react'
import { useAuth } from '../../context/AuthContext'
import { useLanguage } from '../../context/LanguageContext'
import { useAccountKey } from '../../context/AccountKeyContext'
import type { TranslationKey } from '../../i18n'
import { PasswordField } from '../auth/fields'
import { Button } from '../ui'
import GateScreen from './GateScreen'

/**
 * UnlockGate — signed in, but this browser does not have the account key, which
 * opens everything that only this person can read: after signing in with a
 * passkey that does not open it, or in a new tab once this device's own copy
 * has expired. The password opens it.
 */
export default function UnlockGate({ children }: { children: ReactNode }) {
  const { user, unlock } = useAuth()
  const { hasAccountKey } = useAccountKey()
  const { t } = useLanguage()
  const [password, setPassword] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<TranslationKey | ''>('')

  if (!user || hasAccountKey) return <>{children}</>

  const submit = async (e: FormEvent) => {
    e.preventDefault()
    if (busy || !password) return
    setBusy(true)
    setError('')
    try {
      if (await unlock(password)) setPassword('')
      else setError('account.unlock.wrong')
    } catch {
      setError('account.unlock.failed')
    } finally {
      setBusy(false)
    }
  }

  return (
    <GateScreen icon={Lock} title={t('account.unlock.title')} description={t('account.unlock.body')} testId="unlock-gate">
      <form onSubmit={submit} className="space-y-3">
        <PasswordField
          id="unlock-password" name="password" label={t('login.password')} autoFocus
          value={password} onChange={setPassword} invalid={error === 'account.unlock.wrong'}
        />
        {error && <p role="alert" className="text-sm text-danger">{t(error)}</p>}
        <Button type="submit" variant="primary" size="lg" fullWidth loading={busy} disabled={!password}>
          {t('account.unlock.submit')}
        </Button>
      </form>
    </GateScreen>
  )
}
