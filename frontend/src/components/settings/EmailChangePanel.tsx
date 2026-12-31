import { useEffect, useState } from 'react'
import { Check, Loader2, Mail } from 'lucide-react'
import { authApi, type EmailChange } from '../../api'
import { useLanguage } from '../../context/LanguageContext'
import type { TranslationKey } from '../../i18n'
import { refusalOf } from '../../utils/refusal'

interface Props {
  change: EmailChange
  /** The address the account still has and signs in with. */
  currentEmail: string
  /** The change as it waits now, or null once it is over. */
  onChange: (change: EmailChange | null) => void
  /** The change is over; the key says how it ended. */
  onOver: (key: TranslationKey, type: 'success' | 'error') => void
  /** Puts a refusal of the server into the person's language. */
  explain: (err: unknown) => string
  /** The person just asked for the change: the code is what they enter next. */
  focusCode?: boolean
}

/**
 * EmailChangePanel — the new address of the account waits here for its code.
 *
 * The account keeps its address until the code is right (the server decides
 * that), so nothing else in the app is held up by this panel.
 */
export default function EmailChangePanel({ change, currentEmail, onChange, onOver, explain, focusCode }: Props) {
  const { t } = useLanguage()
  const [code, setCode] = useState('')
  const [busy, setBusy] = useState<'confirm' | 'resend' | 'cancel' | null>(null)
  const [cooldown, setCooldown] = useState(change.resend_in)
  const [error, setError] = useState('')
  const [info, setInfo] = useState('')

  // Another address, or another code: start over with its own wait.
  useEffect(() => {
    setCode('')
    setCooldown(change.resend_in)
    setError(change.send_failed ? t('emailGate.sendFailed') : '')
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [change])

  useEffect(() => {
    if (cooldown <= 0) return
    const timer = window.setTimeout(() => setCooldown((s) => Math.max(0, s - 1)), 1000)
    return () => window.clearTimeout(timer)
  }, [cooldown])

  const run = async (what: 'confirm' | 'resend' | 'cancel', action: () => Promise<void>) => {
    if (busy) return
    setBusy(what)
    setError('')
    setInfo('')
    try {
      await action()
    } catch (err) {
      const { code: refusal, retryAfterSeconds } = refusalOf(err)
      if (refusal === 'EMAIL_CHANGE_NONE') {
        onOver('emailChange.over', 'error')
        onChange(null)
      } else if (refusal === 'EMAIL_TAKEN') { // somebody else confirmed it first
        onOver('emailChange.taken', 'error')
        onChange(null)
      } else {
        if (refusal === 'EMAIL_CHANGE_WAIT') setCooldown(retryAfterSeconds || 60)
        else setError(explain(err))
        if (what === 'confirm') setCode('')
      }
    } finally {
      setBusy(null)
    }
  }

  const confirm = (e: React.FormEvent) => {
    e.preventDefault()
    if (code.length !== 6) return
    void run('confirm', async () => {
      await authApi.confirmEmailChange(code)
      onOver('emailChange.done', 'success')
      onChange(null)
    })
  }

  const resend = () => run('resend', async () => {
    const { data } = await authApi.resendEmailChange()
    onChange(data.email_change)
    if (!data.email_change.send_failed) setInfo(t(data.email_change.code_in_log ? 'emailChange.resentLog' : 'emailGate.resent'))
  })

  const cancel = () => run('cancel', async () => {
    await authApi.cancelEmailChange()
    onOver('emailChange.cancelled', 'success')
    onChange(null)
  })

  const quietButton = 'inline-flex items-center gap-1.5 text-sm font-medium text-content-secondary hover:text-content transition-colors disabled:opacity-50 disabled:cursor-not-allowed'

  return (
    <form
      onSubmit={confirm}
      aria-labelledby="email-change-title"
      className="rounded-xl border p-4 space-y-4 border-[var(--border-strong)]"
      style={{ background: 'color-mix(in srgb, var(--color-accent) 6%, transparent)' }}
    >
      <div className="flex items-start gap-3">
        <Mail className="w-4 h-4 mt-0.5 shrink-0 text-[var(--color-accent)]" />
        <div className="min-w-0 text-sm space-y-1 [overflow-wrap:anywhere] text-content-secondary">
          <p id="email-change-title" className="font-semibold text-content">{t('emailChange.title')}</p>
          <p>{t(change.code_in_log ? 'emailChange.inLog' : 'emailChange.sent', { email: change.new_email })}</p>
          <p>{t('emailChange.until', { email: currentEmail })}</p>
        </div>
      </div>

      <div>
        <div className="flex flex-col sm:flex-row gap-2">
          <input
            name="email-change-code"
            value={code}
            onChange={(e) => setCode(e.target.value.replace(/\D/g, '').slice(0, 6))}
            placeholder={t('emailGate.placeholder')}
            aria-label={t('emailGate.placeholder')}
            inputMode="numeric"
            autoComplete="one-time-code"
            autoFocus={focusCode}
            className="w-full sm:w-48 rounded-lg border py-2.5 px-4 font-mono tracking-[0.2em] placeholder:font-sans placeholder:tracking-normal dark:bg-surface-elevated bg-white dark:border-white/10 border-gray-300 text-content placeholder-gray-500 focus:border-[var(--color-accent)] outline-none transition-colors"
          />
          <button
            type="submit"
            disabled={code.length !== 6 || busy !== null}
            className="inline-flex items-center justify-center gap-2 px-4 py-2.5 rounded-lg transition-colors disabled:opacity-60 disabled:cursor-not-allowed bg-[color:var(--btn-primary-bg)] text-[color:var(--btn-primary-fg)] hover:bg-[color:var(--btn-primary-hover)]"
          >
            {busy === 'confirm' ? <Loader2 className="w-4 h-4 animate-spin" /> : <Check className="w-4 h-4" />}
            {t('emailChange.confirm')}
          </button>
        </div>
        <div aria-live="polite">
          {error ? <p className="mt-2 text-sm text-danger">{error}</p> : info ? <p className="mt-2 text-sm text-success">{info}</p> : null}
        </div>
      </div>

      <div className="flex flex-wrap items-center gap-x-5 gap-y-2">
        <button type="button" onClick={resend} disabled={cooldown > 0 || busy !== null} className={quietButton}>
          {busy === 'resend' && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
          {cooldown > 0 ? `${t('emailGate.resendWait')} ${cooldown}s` : t('emailGate.resend')}
        </button>
        <button type="button" onClick={cancel} disabled={busy !== null} className={quietButton}>
          {busy === 'cancel' && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
          {t('emailChange.cancel')}
        </button>
      </div>
      <p className="text-xs text-content-tertiary">{t('emailChange.expiry')}</p>
    </form>
  )
}
