import { useCallback, useEffect, useState, type FormEvent, type ReactNode } from 'react'
import { Navigate, useNavigate } from 'react-router-dom'
import { motion, AnimatePresence } from 'framer-motion'
import {
  ArrowLeft, ArrowRight, CheckCircle2, Clock, Fingerprint, KeyRound, Loader2, Lock, Mail, Shield, ShieldX, Timer, Wrench,
} from 'lucide-react'
import { browserSupportsWebAuthn } from '@simplewebauthn/browser'

import { systemApi, type SystemStatus } from '../api'
import OtpInput from '../components/OtpInput'
import AuthNotice from '../components/auth/AuthNotice'
import AuthShell from '../components/auth/AuthShell'
import CaptchaChallenge from '../components/auth/CaptchaChallenge'
import MaintenancePanel from '../components/auth/MaintenancePanel'
import { AuthField, PasswordField, PasswordMeter } from '../components/auth/fields'
import {
  ACCENT_TEXT, FOCUS_RING, HAIRLINE, INK, INK_DIM, INK_FAINT,
  PRIMARY_BTN, PRIMARY_BTN_CLASS, SECONDARY_BTN, SECONDARY_BTN_CLASS,
} from '../components/auth/authStyles'
import { useAuth } from '../context/AuthContext'
import { useAppearance } from '../context/AppearanceContext'
import { useLanguage } from '../context/LanguageContext'
import type { TranslationKey } from '../i18n'
import { accountErrorText, type Translate } from '../utils/accountError'
import { safeNextPath } from '../utils/nextPath'
import { passkeyCancelled, passkeyErrorText } from '../utils/passkeys'
import { passwordProblem } from '../utils/passwordPolicy'
import { refusalOf } from '../utils/refusal'
import { resetPassword, switchOffLostTwoFactor } from '../utils/signIn'
import { signOutReason } from '../utils/signOutReason'

/** Signing in, a forgotten password, or a lost phone or passkey. */
type View = 'login' | 'recover' | 'lost-phone'

/** Answers with an explanation of their own here. */
const SAYS: Record<string, TranslationKey> = {
  INVALID_CREDENTIALS: 'error.invalidCredentials',
  EMAIL_INVALID: 'error.invalidEmail',
  REQUIRE_CAPTCHA: 'error.captchaNeeded',
  NETWORK_BLOCKED: 'login.networkBlocked',
  PASSKEY_NEEDED: 'login.passkeyNeeded',
  RECOVERY_KEY_SPENT: 'login.lostPhone.spent',
}

function errorText(err: unknown, t: Translate, otherwise: (err: unknown, t: Translate) => string = accountErrorText): string {
  const { code, data } = refusalOf(err)
  if (code === 'ACCOUNT_DISABLED') {
    return typeof data.reason === 'string' && data.reason ? t('login.suspendedReason', { reason: data.reason }) : t('login.suspended')
  }
  return SAYS[code] ? t(SAYS[code]) : otherwise(err, t)
}

/** For the forms with the recovery key. The server says only that what was
 *  entered does not belong together. */
function orElse(refused: TranslationKey) {
  return (err: unknown, t: Translate) => (refusalOf(err).code === 'RECOVERY_REFUSED' ? t(refused) : accountErrorText(err, t))
}

/** A one-line notice above the form, which stays. */
function Info({ icon: Icon, tone, children }: { icon: typeof Clock; tone: 'info' | 'warning'; children: ReactNode }) {
  return (
    <div
      role="status"
      className="mb-5 flex items-start gap-2.5 rounded-xl border px-3.5 py-3 text-sm"
      style={{ background: `var(--color-${tone}-soft)`, borderColor: `var(--color-${tone}-border)`, color: `var(--color-${tone})` }}
    >
      <Icon className="mt-0.5 h-4 w-4 shrink-0" aria-hidden />
      <span className="flex-1">{children}</span>
    </div>
  )
}

export default function Login() {
  const navigate = useNavigate()
  const { login, loginWithPasskey } = useAuth()
  const { t } = useLanguage()
  const { animations } = useAppearance()

  const [view, setView] = useState<View>('login')
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [code, setCode] = useState('')
  const [askCode, setAskCode] = useState(false)
  const [codeKind, setCodeKind] = useState<'app' | 'backup'>('app')
  /** The password was right, but the account also has a passkey, and it is needed. */
  const [passkeyNeeded, setPasskeyNeeded] = useState(false)

  const [recoveryKey, setRecoveryKey] = useState('')
  const [newPassword, setNewPassword] = useState('')
  const [wasReset, setWasReset] = useState(false)

  const [busy, setBusy] = useState(false)
  const [passkeyBusy, setPasskeyBusy] = useState(false)
  const [entered, setEntered] = useState(false)
  const [error, setError] = useState('')
  const [done, setDone] = useState('')

  const [captchaRequired, setCaptchaRequired] = useState(false)
  const [captchaToken, setCaptchaToken] = useState('')
  const [lockSeconds, setLockSeconds] = useState(0)

  const [status, setStatus] = useState<SystemStatus | null>(null)
  const [staffSignIn, setStaffSignIn] = useState(false)
  // Why the last session ended. It stays until somebody is signed in again.
  const [ended] = useState(signOutReason)

  // The mark's slow glow follows the app's own switch and the system's.
  const [stillMotion] = useState(() => window.matchMedia('(prefers-reduced-motion: reduce)').matches)
  // On a phone the keyboard would cover the page before anybody has read it.
  const [focusFirst] = useState(() => window.matchMedia('(pointer: fine)').matches)
  const [passkeysHere] = useState(browserSupportsWebAuthn)

  // Without an answer the page works all the same: nothing is hidden or closed.
  const askStatus = useCallback(() => {
    systemApi.status().then(({ data }) => setStatus(data)).catch(() => {})
  }, [])
  useEffect(askStatus, [askStatus])

  const locked = lockSeconds > 0
  useEffect(() => {
    if (!locked) return
    const timer = setInterval(() => setLockSeconds((s) => Math.max(0, s - 1)), 1000)
    return () => clearInterval(timer)
  }, [locked])

  const captcha = captchaRequired && status?.captcha === 'turnstile'
  const passkeyOffered = passkeysHere && status?.passkeys !== false

  const goTo = (next: View) => {
    setView(next)
    setError('')
    setDone('')
    setAskCode(false)
    setCode('')
    setCodeKind('app')
    setPasskeyNeeded(false)
    setRecoveryKey('')
    setNewPassword('')
    setWasReset(false)
  }

  /** What a refusal changes on this page, besides what it says. */
  const failed = (err: unknown, otherwise?: (err: unknown, t: Translate) => string) => {
    const { code: why, retryAfterSeconds, data } = refusalOf(err)
    // A token of the check is good for one attempt.
    setCaptchaToken('')
    if (why === 'REQUIRE_CAPTCHA' || data.captcha === true) {
      setCaptchaRequired(true)
      if (!status) askStatus() // which kind it is
    }
    if (why === 'MAINTENANCE_MODE') {
      setStatus((s) => (s ? { ...s, maintenance: true, maintenance_note: String(data.note ?? '') } : s))
      setStaffSignIn(false)
      if (!status) askStatus()
      return
    }
    if (why === 'ACCOUNT_LOCKED') {
      setLockSeconds(retryAfterSeconds || 60)
      return // the notice with the time says it
    }
    if (why === 'PASSKEY_NEEDED') setPasskeyNeeded(true)
    setError(errorText(err, t, otherwise))
  }

  const start = (): boolean => {
    if (busy || passkeyBusy || locked) return false
    setError('')
    setDone('')
    return true
  }

  // PublicRoute normally moves the person on as soon as they are signed in.
  const enter = () => {
    setEntered(true)
    setTimeout(() => { if (window.location.pathname === '/login') navigate(safeNextPath()) }, 550)
  }

  const signInNow = async (typed = code) => {
    if (!start()) return // a code works once: sent twice, the second would be refused
    setBusy(true)
    try {
      await login(email.trim(), password, askCode ? typed : undefined, captcha ? captchaToken : undefined)
      enter()
    } catch (err) {
      const why = refusalOf(err).code
      if (why === 'TOTP_REQUIRED') {
        // The password was right: this is the second step, not a failure.
        setCaptchaToken('')
        setAskCode(true)
        return
      }
      failed(err)
      if (askCode && (why === 'INVALID_CREDENTIALS' || why === 'TOTP_ALREADY_USED')) setCode('')
      if (askCode && why === 'INVALID_CREDENTIALS') setError(t('account.err.wrong')) // which of the two is not said
    } finally {
      setBusy(false)
    }
  }

  const signInWithPasskey = async () => {
    if (!start()) return
    setPasskeyBusy(true)
    try {
      await loginWithPasskey()
      enter()
    } catch (err) {
      if (!passkeyCancelled(err)) failed(err, passkeyErrorText)
    } finally {
      setPasskeyBusy(false)
    }
  }

  // Whatever fails, nothing has changed: a password is only ever set together
  // with the account key (utils/signIn.ts).
  const submitReset = async (e: FormEvent) => {
    e.preventDefault()
    const address = email.trim()
    const weak = passwordProblem(newPassword, [address])
    if (!start()) return
    if (weak) {
      setError(t(weak))
      return
    }
    setBusy(true)
    try {
      await resetPassword(address, recoveryKey, newPassword)
      setPassword('')
      setWasReset(true)
      setTimeout(() => { goTo('login'); setDone(t('login.resetSuccess')) }, 2500)
    } catch (err) {
      failed(err, orElse('login.recoveryRefused'))
    } finally {
      setBusy(false)
    }
  }

  // Signing in is a step of its own afterwards, with the password that is still
  // in the form.
  const submitLostPhone = async (e: FormEvent) => {
    e.preventDefault()
    if (!start()) return
    setBusy(true)
    try {
      await switchOffLostTwoFactor(email.trim(), password, recoveryKey, captcha ? captchaToken : undefined)
      goTo('login')
      setDone(t('login.lostPhone.done'))
    } catch (err) {
      failed(err, orElse('login.lostPhone.refused'))
    } finally {
      setBusy(false)
    }
  }

  // A server without an account has nobody to sign in.
  if (status?.setup_required) return <Navigate to="/setup" replace />

  const title = view === 'login' ? t('login.title.welcome')
    : view === 'lost-phone' ? t('login.lostPhone.title')
      : wasReset ? t('login.title.resetDone') : t('login.title.recover')
  const subtitle = view === 'login'
    ? (status?.company ? t('login.subtitle.company', { company: status.company }) : t('login.subtitle.welcome'))
    : view === 'lost-phone' ? t('login.lostPhone.body')
      : wasReset ? t('login.subtitle.redirecting') : t('login.subtitle.recover')

  if (status?.maintenance && !staffSignIn) {
    return (
      <AuthShell glow={animations && !stillMotion}>
        <MaintenancePanel company={status.company} note={status.maintenance_note} onStaffSignIn={() => setStaffSignIn(true)} />
      </AuthShell>
    )
  }

  const check = (
    <AnimatePresence>
      {captcha && (
        <motion.div
          key="captcha"
          initial={{ opacity: 0, height: 0 }}
          animate={{ opacity: 1, height: 'auto' }}
          exit={{ opacity: 0, height: 0 }}
          className="overflow-hidden"
        >
          <CaptchaChallenge token={captchaToken} onVerify={setCaptchaToken} />
        </motion.div>
      )}
    </AnimatePresence>
  )
  const waitingForCheck = captcha && !captchaToken

  return (
    <AuthShell glow={animations && !stillMotion}>
      {status?.maintenance && (
        <div
          className="mb-6 flex items-center gap-2 rounded-lg border px-3 py-2 text-2xs"
          style={{ background: 'var(--color-warning-soft)', borderColor: 'var(--color-warning-border)', color: 'var(--color-warning)' }}
        >
          <Wrench className="h-3.5 w-3.5 shrink-0" aria-hidden />
          <span className="flex-1">{t('gate.maintenance.title')}</span>
          <button type="button" onClick={() => setStaffSignIn(false)} className={`rounded underline underline-offset-2 ${FOCUS_RING}`}>
            {t('login.backToMaintenance')}
          </button>
        </div>
      )}

      <AnimatePresence mode="wait">
        <motion.div
          key={view}
          initial={{ opacity: 0, y: 10 }}
          animate={{ opacity: 1, y: 0 }}
          exit={{ opacity: 0, y: -8 }}
          transition={{ duration: 0.22 }}
          className="mb-7"
        >
          <h1 className="text-[27px] font-semibold leading-[1.15] tracking-[-0.025em] sm:text-[30px]" style={{ color: INK }}>{title}</h1>
          <p className="mt-2.5 max-w-[44ch] break-words text-[13.5px] leading-[1.6] sm:text-sm" style={{ color: INK_FAINT }}>{subtitle}</p>
        </motion.div>
      </AnimatePresence>

      {view === 'login' && ended && !done && (
        <Info icon={ended === 'suspended' ? ShieldX : Clock} tone={ended === 'suspended' ? 'warning' : 'info'}>{t(`login.signedOut.${ended}`)}</Info>
      )}
      <AuthNotice tone="danger" onClose={() => setError('')}>{error}</AuthNotice>
      <AuthNotice tone="success">{done}</AuthNotice>

      <AnimatePresence>
        {locked && (
          <motion.div
            key="lockout"
            initial={{ opacity: 0, height: 0, marginBottom: 0 }}
            animate={{ opacity: 1, height: 'auto', marginBottom: 20 }}
            exit={{ opacity: 0, height: 0, marginBottom: 0 }}
            className="overflow-hidden"
          >
            <div className="flex items-center gap-3 rounded-xl border border-danger-border bg-danger-soft p-3.5" role="status">
              <Timer className="h-4 w-4 shrink-0 text-danger" aria-hidden />
              <div className="min-w-0 flex-1">
                <p className="text-xs font-semibold text-danger">{t('login.lockedTitle')}</p>
                <p className="mt-0.5 text-2xs" style={{ color: INK_DIM }}>
                  {t('login.lockedDesc', { time: `${Math.floor(lockSeconds / 60)}:${String(lockSeconds % 60).padStart(2, '0')}` })}
                </p>
              </div>
            </div>
          </motion.div>
        )}
      </AnimatePresence>

      <AnimatePresence mode="wait">
        {view !== 'login' ? (
          <motion.form
            key={view}
            initial={{ opacity: 0, x: 24 }}
            animate={{ opacity: 1, x: 0 }}
            exit={{ opacity: 0, x: -24 }}
            transition={{ duration: 0.25 }}
            onSubmit={view === 'recover' ? submitReset : submitLostPhone}
            className="space-y-4"
          >
            <button
              type="button"
              onClick={() => goTo('login')}
              className={`mb-1 flex items-center gap-1.5 rounded text-xs transition-colors hover:text-content ${FOCUS_RING}`}
              style={{ color: INK_FAINT }}
            >
              <ArrowLeft className="h-3.5 w-3.5" aria-hidden />
              {t('login.backToSignIn')}
            </button>

            <AuthField
              id="recover-email" name="email" icon={Mail} label={t('profile.emailAddress')} type="email" inputMode="email"
              value={email} onChange={setEmail} required disabled={wasReset} autoComplete="email"
            />
            {view === 'lost-phone' && (
              <PasswordField id="recover-current-password" name="password" label={t('login.password')} value={password} onChange={setPassword} />
            )}
            <div>
              <AuthField
                id="recover-key" name="recovery-key" icon={KeyRound} label={t('login.recoveryKey')}
                value={recoveryKey} onChange={setRecoveryKey} required disabled={wasReset} autoComplete="off" spellCheck={false} mono
              />
              <p className="mt-1.5 pl-1 text-2xs" style={{ color: INK_FAINT }}>{t('login.recoveryKeyHint')}</p>
            </div>
            {view === 'recover' && (
              <div>
                <PasswordField
                  id="recover-password" name="new-password" label={t('login.newPassword')} autoComplete="new-password"
                  value={newPassword} onChange={setNewPassword}
                />
                <PasswordMeter password={newPassword} about={[email]} />
              </div>
            )}
            {view === 'lost-phone' && check}

            <button
              type="submit"
              disabled={busy || wasReset || locked || (view === 'lost-phone' && waitingForCheck)}
              className={`${PRIMARY_BTN_CLASS} ${FOCUS_RING}`}
              style={PRIMARY_BTN}
            >
              {busy ? <Loader2 className="h-4 w-4 animate-spin" aria-label={t('common.loading')} />
                : wasReset ? <><CheckCircle2 className="h-4 w-4" aria-hidden /> {t('login.title.resetDone')}</>
                  : <><KeyRound className="h-4 w-4" aria-hidden /> {t(view === 'recover' ? 'login.resetPassword' : 'login.lostPhone.submit')}</>}
            </button>
          </motion.form>
        ) : (
          <motion.form
            key="auth"
            initial={{ opacity: 0, x: -24 }}
            animate={{ opacity: 1, x: 0 }}
            exit={{ opacity: 0, x: 24 }}
            transition={{ duration: 0.25 }}
            onSubmit={(e) => { e.preventDefault(); void signInNow() }}
            className="space-y-4"
          >
            <AuthField
              id="email" name="email" icon={Mail} label={t('profile.emailAddress')} type="email" inputMode="email"
              value={email} onChange={setEmail} required autoComplete="email" autoFocus={focusFirst}
            />
            <PasswordField id="auth-password" name="password" label={t('login.password')} value={password} onChange={setPassword} />

            <AnimatePresence>
              {askCode && (
                <motion.div
                  key="code"
                  initial={{ opacity: 0, height: 0 }}
                  animate={{ opacity: 1, height: 'auto' }}
                  exit={{ opacity: 0, height: 0 }}
                  className="overflow-hidden"
                >
                  <div
                    className="rounded-xl border p-4"
                    style={{ borderColor: 'color-mix(in srgb, var(--color-accent) 22%, transparent)', background: 'color-mix(in srgb, var(--color-accent) 6%, transparent)' }}
                  >
                    <div className="mb-3.5 flex items-center gap-2">
                      <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-lg" style={{ background: 'color-mix(in srgb, var(--color-accent) 16%, transparent)' }}>
                        <Shield className="h-3.5 w-3.5" style={{ color: ACCENT_TEXT }} aria-hidden />
                      </span>
                      <span className="text-xs font-semibold" style={{ color: ACCENT_TEXT }}>{t('login.twoFactor')}</span>
                    </div>
                    {codeKind === 'app' ? (
                      <OtpInput
                        length={6} value={code} onChange={setCode} autoFocus disabled={busy}
                        onComplete={(typed) => void signInNow(typed)}
                      />
                    ) : (
                      <div className="relative">
                        <KeyRound className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2" style={{ color: ACCENT_TEXT }} aria-hidden />
                        <input
                          type="text"
                          value={code}
                          onChange={(e) => setCode(e.target.value.toUpperCase().replace(/[^0-9A-F-]/g, '').slice(0, 11))}
                          placeholder={t('account.code.backup')}
                          aria-label={t('account.code.backup')}
                          maxLength={11}
                          className="w-full rounded-xl bg-transparent pl-10 pr-3 text-center font-mono text-lg tracking-[0.2em] outline-none focus-visible:shadow-none"
                          style={{ height: 52, color: INK, border: `1px solid ${HAIRLINE}`, background: 'var(--bg-elevated)' }}
                          autoFocus
                          autoComplete="off"
                          spellCheck={false}
                        />
                      </div>
                    )}
                    <p className="mt-3 text-2xs" style={{ color: INK_FAINT }}>{t('login.totpHint')}</p>
                    <button
                      type="button"
                      onClick={() => { setCodeKind((k) => (k === 'app' ? 'backup' : 'app')); setCode('') }}
                      className={`mt-2 rounded text-2xs font-medium transition-colors ${FOCUS_RING}`}
                      style={{ color: ACCENT_TEXT }}
                    >
                      {t(codeKind === 'app' ? 'login.useBackupCode' : 'login.useAuthenticatorApp')}
                    </button>
                    <button
                      type="button"
                      onClick={() => goTo('lost-phone')}
                      className={`mt-2 block rounded text-2xs font-medium transition-colors ${FOCUS_RING}`}
                      style={{ color: ACCENT_TEXT }}
                    >
                      {t('login.lostPhone.link')}
                    </button>
                  </div>
                </motion.div>
              )}
            </AnimatePresence>

            <div className="-mt-1 flex flex-wrap justify-end gap-x-4 gap-y-1">
              {passkeyNeeded && (
                <button type="button" onClick={() => goTo('lost-phone')} className={`rounded text-xs transition-colors hover:underline ${FOCUS_RING}`} style={{ color: ACCENT_TEXT }}>
                  {t('login.passkeyLost')}
                </button>
              )}
              <button type="button" onClick={() => goTo('recover')} className={`rounded text-xs transition-colors hover:underline ${FOCUS_RING}`} style={{ color: ACCENT_TEXT }}>
                {t('login.forgotPassword')}
              </button>
            </div>

            {check}

            <button type="submit" disabled={busy || passkeyBusy || locked || waitingForCheck} className={`${PRIMARY_BTN_CLASS} ${FOCUS_RING}`} style={PRIMARY_BTN}>
              {entered ? <><CheckCircle2 className="h-4 w-4" aria-hidden /> {t('login.signIn')}</>
                : busy ? <Loader2 className="h-4 w-4 animate-spin" aria-label={t('common.loading')} />
                  : locked ? <><Timer className="h-4 w-4" aria-hidden /> {t('login.lockedButton')}</>
                    : <><Lock className="h-4 w-4" aria-hidden /> {t('login.signIn')} <ArrowRight className="h-4 w-4" aria-hidden /></>}
            </button>

            {!askCode && passkeyOffered && (
              <div className="space-y-3 pt-1">
                <div className="flex items-center gap-3">
                  <div className="h-px flex-1" style={{ background: HAIRLINE }} />
                  <span className="text-2xs uppercase tracking-wider" style={{ color: 'var(--text-tertiary)' }}>{t('login.or')}</span>
                  <div className="h-px flex-1" style={{ background: HAIRLINE }} />
                </div>
                <button
                  type="button"
                  onClick={() => void signInWithPasskey()}
                  disabled={busy || passkeyBusy || locked}
                  className={`${SECONDARY_BTN_CLASS} w-full ${FOCUS_RING}`}
                  style={SECONDARY_BTN}
                >
                  {passkeyBusy ? <Loader2 className="h-4 w-4 animate-spin" aria-label={t('common.loading')} />
                    : <><Fingerprint className="h-4 w-4" aria-hidden /> {t('login.signInWithPasskey')}</>}
                </button>
              </div>
            )}
          </motion.form>
        )}
      </AnimatePresence>

      {/* Nobody signs up here: accounts come from the administrator. */}
      {view === 'login' && (
        <div className="mt-8 border-t pt-5 text-center" style={{ borderColor: HAIRLINE }}>
          <p className="text-xs leading-relaxed" style={{ color: INK_FAINT }}>{t('login.privateServer')}</p>
        </div>
      )}
    </AuthShell>
  )
}
