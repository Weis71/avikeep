import { useEffect, useRef, useState, type FormEvent } from 'react'
import { useNavigate } from 'react-router-dom'
import { ArrowRight, Building2, CheckCircle2, KeyRound, Loader2, Mail, ShieldCheck, User } from 'lucide-react'
import { setupApi } from '../api'
import AuthNotice from '../components/auth/AuthNotice'
import AuthShell from '../components/auth/AuthShell'
import { AuthField, PasswordField, PasswordMeter } from '../components/auth/fields'
import { FOCUS_RING, INK, INK_DIM, INK_FAINT, PRIMARY_BTN, PRIMARY_BTN_CLASS } from '../components/auth/authStyles'
import BrandSpinner from '../components/BrandSpinner'
import { useAppearance } from '../context/AppearanceContext'
import { useLanguage } from '../context/LanguageContext'
import type { TranslationKey } from '../i18n'
import { looksLikeEmail } from '../utils/email'
import { plainCode } from '../utils/password'
import { passwordProblem } from '../utils/passwordPolicy'
import { refusalOf } from '../utils/refusal'
import { createOwner } from '../utils/signIn'

/**
 * Setup — the first page of a new server.
 *
 * It makes the owner's account, with the one-time code the installer showed
 * (backend/internal/setup). It does not sign them in: they do that on the usual
 * page, which then asks for a recovery key and two-factor. As soon as the
 * server has an account the backend answers 404, and this page only says that
 * the server is set up.
 */

type Phase = 'checking' | 'open' | 'closed' | 'done'

const COMPANY_MOST = 80
const NAME_MOST = 100
const CODE = /^[0-9A-HJKMNP-TV-Z]{20}$/

const SAYS: Record<string, TranslationKey> = {
  SETUP_CODE_INVALID: 'setup.err.code',
  SETUP_INVALID_COMPANY: 'setup.err.company',
  SETUP_INVALID_NAME: 'setup.err.name',
  SETUP_INVALID_EMAIL: 'setup.err.email',
}

export default function Setup() {
  const { t } = useLanguage()
  const { animations } = useAppearance()
  const navigate = useNavigate()
  const [stillMotion] = useState(() => window.matchMedia('(prefers-reduced-motion: reduce)').matches)
  const [focusFirst] = useState(() => window.matchMedia('(pointer: fine)').matches)

  const [phase, setPhase] = useState<Phase>('checking')
  const [closedMeanwhile, setClosedMeanwhile] = useState(false)
  const [company, setCompany] = useState('')
  const [fullName, setFullName] = useState('')
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [again, setAgain] = useState('')
  const [code, setCode] = useState('')
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  // The form is taller than many screens: after Enter in a field higher up, the
  // message above the button can be out of view.
  const actions = useRef<HTMLDivElement>(null)
  const showActions = () => actions.current?.scrollIntoView({ block: 'nearest', behavior: stillMotion ? 'auto' : 'smooth' })

  useEffect(() => {
    let here = true
    setupApi.status()
      .then(() => { if (here) setPhase('open') })
      // 404 is the usual answer of a server that is set up. After any other
      // failure the same page offers the way to sign in, and a reload asks again.
      .catch(() => { if (here) setPhase('closed') })
    return () => { here = false }
  }, [])

  const about = [email, fullName, company]
  const problem = (): TranslationKey | null => {
    const length = (text: string) => [...text.trim()].length
    if (!length(company) || length(company) > COMPANY_MOST) return 'setup.err.company'
    if (!length(fullName) || length(fullName) > NAME_MOST) return 'setup.err.name'
    if (!looksLikeEmail(email.trim())) return 'setup.err.email'
    return passwordProblem(password, about)
      ?? (password !== again ? 'login.passwordMismatch' : null)
      ?? (CODE.test(plainCode(code)) ? null : 'setup.err.codeFormat')
  }

  const submit = async (e: FormEvent) => {
    e.preventDefault()
    if (busy) return
    const wrong = problem()
    if (wrong) {
      if (error === t(wrong)) showActions() // the same message again changes nothing
      setError(t(wrong))
      return
    }
    setError('')
    setBusy(true)
    try {
      await createOwner({ code: plainCode(code), company: company.trim(), name: fullName.trim(), email: email.trim(), password })
      setPassword('')
      setAgain('')
      setCode('')
      setPhase('done')
    } catch (err) {
      const { status, code: why } = refusalOf(err)
      if (status === 404) {
        setClosedMeanwhile(true)
        setPhase('closed')
      } else {
        setError(t(status === 429 ? 'setup.err.rateLimited' : SAYS[why] ?? 'setup.err.generic'))
      }
    } finally {
      setBusy(false)
    }
  }

  const signInButton = (label: TranslationKey) => (
    <button type="button" onClick={() => navigate('/login', { replace: true })} className={`mt-7 ${PRIMARY_BTN_CLASS} ${FOCUS_RING}`} style={PRIMARY_BTN}>
      {t(label)} <ArrowRight className="h-4 w-4" aria-hidden />
    </button>
  )

  return (
    <AuthShell glow={animations && !stillMotion}>
      {phase === 'checking' && (
        <div className="flex flex-col items-center gap-4 py-10" role="status">
          <BrandSpinner size={40} />
          <p className="text-sm" style={{ color: INK_FAINT }}>{t('setup.checking')}</p>
        </div>
      )}

      {phase === 'closed' && (
        <div data-testid="setup-closed">
          <ShieldCheck className="mb-4 h-9 w-9" style={{ color: 'var(--color-success)' }} aria-hidden />
          <h1 className="text-[27px] font-semibold leading-[1.15] tracking-[-0.025em]" style={{ color: INK }}>{t('setup.closedTitle')}</h1>
          <p className="mt-2.5 text-sm leading-[1.6]" style={{ color: INK_FAINT }}>{t(closedMeanwhile ? 'setup.closedMeanwhile' : 'setup.closedBody')}</p>
          {signInButton('setup.goSignIn')}
        </div>
      )}

      {phase === 'done' && (
        <div data-testid="setup-done">
          <CheckCircle2 className="mb-4 h-9 w-9" style={{ color: 'var(--color-success)' }} aria-hidden />
          <h1 className="text-[27px] font-semibold leading-[1.15] tracking-[-0.025em]" style={{ color: INK }}>{t('setup.doneTitle')}</h1>
          <p className="mt-2.5 text-sm leading-[1.6]" style={{ color: INK_DIM }}>{t('setup.doneBody')}</p>
          <p className="mt-3 text-sm leading-[1.6]" style={{ color: INK_FAINT }}>{t('setup.done2fa')}</p>
          {signInButton('setup.signIn')}
        </div>
      )}

      {phase === 'open' && (
        <form onSubmit={submit} noValidate data-testid="setup-form">
          <div className="mb-7">
            <h1 className="text-[27px] font-semibold leading-[1.15] tracking-[-0.025em] sm:text-[30px]" style={{ color: INK }}>{t('setup.title')}</h1>
            <p className="mt-2.5 max-w-[44ch] text-[13.5px] leading-[1.6] sm:text-sm" style={{ color: INK_FAINT }}>{t('setup.subtitle')}</p>
          </div>

          <fieldset>
            <legend className="mb-3 text-xs font-semibold" style={{ color: INK_DIM }}>{t('setup.companySection')}</legend>
            <AuthField
              id="setup-company" name="organization" icon={Building2} label={t('setup.company')} autoComplete="organization"
              value={company} onChange={setCompany} autoFocus={focusFirst} describedBy="setup-company-hint"
            />
            <p id="setup-company-hint" className="mt-1.5 pl-1 text-2xs leading-relaxed" style={{ color: INK_FAINT }}>{t('setup.companyHint')}</p>
          </fieldset>

          <fieldset className="mt-7 space-y-3">
            <legend className="mb-1 text-xs font-semibold" style={{ color: INK_DIM }}>{t('setup.adminSection')}</legend>
            <p className="pb-1 text-2xs leading-relaxed" style={{ color: INK_FAINT }}>{t('setup.adminHint')}</p>
            <AuthField id="setup-full-name" name="name" icon={User} label={t('setup.fullName')} value={fullName} onChange={setFullName} autoComplete="name" />
            <AuthField
              id="setup-email" name="email" icon={Mail} label={t('setup.email')} type="email" inputMode="email"
              value={email} onChange={setEmail} autoComplete="email" spellCheck={false}
            />
            <div>
              <PasswordField id="setup-password" name="new-password" label={t('login.password')} value={password} onChange={setPassword} autoComplete="new-password" />
              <PasswordMeter password={password} about={about} />
            </div>
            <PasswordField
              id="setup-confirm-password" name="confirm-password" label={t('login.confirmPassword')} autoComplete="new-password"
              value={again} onChange={setAgain} invalid={!!again && again !== password}
            />
          </fieldset>

          <fieldset className="mt-7">
            <legend className="mb-3 text-xs font-semibold" style={{ color: INK_DIM }}>{t('setup.codeSection')}</legend>
            <AuthField
              id="setup-code" name="setup-code" icon={KeyRound} label={t('setup.code')} mono
              value={code} onChange={setCode} autoComplete="off" spellCheck={false} describedBy="setup-code-hint"
            />
            <p id="setup-code-hint" className="mt-1.5 pl-1 text-2xs leading-relaxed" style={{ color: INK_FAINT }}>{t('setup.codeHint')}</p>
          </fieldset>

          <div ref={actions} className="mt-8">
            <AuthNotice tone="danger" onClose={() => setError('')} onShown={showActions}>{error}</AuthNotice>
            <button type="submit" disabled={busy} className={`${PRIMARY_BTN_CLASS} ${FOCUS_RING}`} style={PRIMARY_BTN}>
              {busy
                ? <><Loader2 className="h-4 w-4 animate-spin" aria-hidden /> {t('setup.submitting')}</>
                : <>{t('setup.submit')} <ArrowRight className="h-4 w-4" aria-hidden /></>}
            </button>
          </div>
        </form>
      )}
    </AuthShell>
  )
}
