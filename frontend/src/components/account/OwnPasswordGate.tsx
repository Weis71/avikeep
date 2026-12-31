import { useRef, useState, type FormEvent, type ReactNode } from 'react'
import { ArrowLeft, KeyRound, LifeBuoy } from 'lucide-react'
import { useAuth } from '../../context/AuthContext'
import { useLanguage } from '../../context/LanguageContext'
import { accountErrorText } from '../../utils/accountError'
import { passwordProblem } from '../../utils/passwordPolicy'
import { refusalOf } from '../../utils/refusal'
import { openAfterReset, openWithOldPassword } from '../../utils/signIn'
import { PasswordField, PasswordMeter } from '../auth/fields'
import { Button, Textarea } from '../ui'
import GateScreen from './GateScreen'

/**
 * OwnPasswordGate — the first page of somebody who came with a password an
 * administrator made. Somebody else knows that one, so they choose their own.
 *
 * After a reset there is a step before it. What only this person can read is
 * still locked with the password they had, and the administrator's new one
 * opens none of it. Their old password does, or their recovery key. Without
 * either it is lost, and they are told exactly what goes.
 */
export default function OwnPasswordGate({ children }: { children: ReactNode }) {
  const { me } = useAuth()
  // The key they had, once it is open. Kept out of React's state, like every key.
  const had = useRef<Uint8Array | null>(null)
  const [ready, setReady] = useState<'' | 'opened' | 'start-over'>('')

  if (me?.step !== 'password') return <>{children}</>
  if (me.user.key_locked && !ready) {
    return (
      <OldKeyPage
        hasRecoveryKey={!!me.user.recovery_key_set_at}
        onOpened={(key) => { had.current = key; setReady('opened') }}
        onStartOver={() => setReady('start-over')}
      />
    )
  }
  return (
    <ChoosePage
      had={() => had.current}
      startOver={ready === 'start-over'}
      onBack={ready === 'start-over' ? () => setReady('') : undefined}
    />
  )
}

function ChoosePage({ had, startOver, onBack }: { had: () => Uint8Array | null; startOver: boolean; onBack?: () => void }) {
  const { user, setOwnPassword, refreshUser } = useAuth()
  const { t } = useLanguage()
  const [password, setPassword] = useState('')
  const [again, setAgain] = useState('')
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  if (!user) return null

  const about = [user.email, user.full_name]
  const mismatch = !!again && again !== password

  const submit = async (e: FormEvent) => {
    e.preventDefault()
    if (busy) return
    const problem = passwordProblem(password, about) ?? (again !== password ? 'login.passwordMismatch' : null)
    if (problem) {
      setError(t(problem))
      return
    }
    setBusy(true)
    setError('')
    try {
      await setOwnPassword(password, had(), startOver)
    } catch (err) {
      // An earlier try did arrive and only its answer got lost: go on from there.
      if (refusalOf(err).code === 'PASSWORD_ALREADY_SET') await refreshUser()
      else setError(accountErrorText(err, t))
    } finally {
      setBusy(false)
    }
  }

  return (
    <GateScreen icon={KeyRound} title={t('account.own.title')} description={t('account.own.body')} testId="own-password-gate">
      <form onSubmit={submit} noValidate className="space-y-3">
        <div>
          <PasswordField
            id="own-password" name="new-password" label={t('login.newPassword')} autoComplete="new-password" autoFocus
            value={password} onChange={setPassword}
          />
          <PasswordMeter password={password} about={about} />
        </div>
        <PasswordField
          id="own-password-again" name="confirm-password" label={t('login.confirmPassword')} autoComplete="new-password"
          value={again} onChange={setAgain} invalid={mismatch}
        />
        {error && <p role="alert" className="text-sm text-danger">{error}</p>}
        <Button type="submit" variant="primary" size="lg" fullWidth loading={busy} disabled={!password || !again}>
          {t('account.own.submit')}
        </Button>
        {onBack
          ? <Button variant="ghost" fullWidth disabled={busy} onClick={onBack} leadingIcon={<ArrowLeft className="h-4 w-4" />}>{t('common.back')}</Button>
          : <p className="text-xs leading-relaxed text-content-tertiary">{t('account.own.next')}</p>}
      </form>
    </GateScreen>
  )
}

const LOST = ['account.reset.overVault', 'account.reset.overDocs', 'account.reset.overChats', 'account.reset.overBackups'] as const

function OldKeyPage({ hasRecoveryKey, onOpened, onStartOver }: {
  hasRecoveryKey: boolean
  onOpened: (key: Uint8Array) => void
  onStartOver: () => void
}) {
  const { refreshUser } = useAuth()
  const { t } = useLanguage()
  const [way, setWay] = useState<'password' | 'recovery-key' | 'neither'>('password')
  const [typed, setTyped] = useState('')
  const [sure, setSure] = useState(false)
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)

  const go = (to: typeof way) => {
    setWay(to)
    setTyped('')
    setError('')
    setSure(false)
  }

  const open = async (e: FormEvent) => {
    e.preventDefault()
    if (busy || !typed) return
    setBusy(true)
    setError('')
    try {
      const key = await (way === 'password' ? openWithOldPassword(typed) : openAfterReset(typed))
      if (key) onOpened(key)
      else setError(t('account.err.generic'))
    } catch (err) {
      const { code, retryAfterSeconds } = refusalOf(err)
      if (code === 'PASSWORD_ALREADY_SET') await refreshUser()
      else if (code === 'WRONG_CREDENTIALS' && way === 'password' && !retryAfterSeconds) setError(t('account.reset.wrongOld'))
      else setError(accountErrorText(err, t))
    } finally {
      setBusy(false)
    }
  }

  if (way === 'neither') {
    return (
      <GateScreen icon={LifeBuoy} title={t('account.reset.overTitle')} description={t('account.reset.overBody')} testId="start-over-gate">
        <ul className="list-disc space-y-1.5 pl-5 text-sm leading-relaxed text-content">
          {LOST.map((key) => <li key={key}>{t(key)}</li>)}
        </ul>
        <p className="mt-4 text-sm leading-relaxed text-content-secondary">{t('account.reset.overSafe')}</p>
        <label className="mt-5 flex cursor-pointer items-start gap-3 text-sm leading-relaxed text-content">
          <input id="start-over-sure" type="checkbox" checked={sure} onChange={(e) => setSure(e.target.checked)} className="mt-1 h-4 w-4 shrink-0 accent-[var(--color-danger)]" />
          {t('account.reset.overSure')}
        </label>
        <div className="mt-5 flex flex-wrap gap-2">
          <Button size="lg" onClick={() => go('password')} leadingIcon={<ArrowLeft className="h-4 w-4" />}>{t('common.back')}</Button>
          <Button wrap variant="danger" size="lg" className="flex-1" disabled={!sure} onClick={onStartOver}>{t('account.reset.overSubmit')}</Button>
        </div>
      </GateScreen>
    )
  }

  return (
    <GateScreen icon={KeyRound} title={t('account.reset.title')} description={t('account.reset.body')} testId="old-key-gate">
      <form onSubmit={open} className="space-y-3">
        {way === 'password' ? (
          <PasswordField id="old-password" name="password" label={t('account.reset.old')} autoFocus value={typed} onChange={setTyped} invalid={!!error} />
        ) : (
          <Textarea
            id="old-recovery-key"
            label={t('login.recoveryKey')}
            value={typed}
            onChange={(e) => setTyped(e.target.value)}
            rows={2}
            autoFocus
            spellCheck={false}
            autoCapitalize="characters"
            autoComplete="off"
            className="resize-none font-mono uppercase tracking-wider"
          />
        )}
        {error && <p role="alert" className="text-sm text-danger">{error}</p>}
        <Button type="submit" variant="primary" size="lg" fullWidth loading={busy} disabled={!typed}>{t('account.reset.open')}</Button>
        <div className="flex flex-wrap justify-between gap-x-4 gap-y-1 pt-1">
          {hasRecoveryKey && (
            <Button variant="link" size="sm" disabled={busy} onClick={() => go(way === 'password' ? 'recovery-key' : 'password')}>
              {t(way === 'password' ? 'account.reset.withKey' : 'account.reset.withPassword')}
            </Button>
          )}
          <Button variant="link" size="sm" disabled={busy} onClick={() => go('neither')}>{t('account.reset.neither')}</Button>
        </div>
      </form>
    </GateScreen>
  )
}
