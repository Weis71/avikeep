import { useCallback, useEffect, useRef, useState } from 'react'
import { registerReauthPrompt, type ReauthAnswer } from '../../api'
import { useAuth } from '../../context/AuthContext'
import { useLanguage } from '../../context/LanguageContext'
import { accountErrorText } from '../../utils/accountError'
import { refusalOf } from '../../utils/refusal'
import { confirmIdentity } from '../../utils/signIn'
import { Button, Dialog } from '../ui'
import { PasswordInput, SecondFactorInput } from './PasswordInput'

/**
 * ReauthDialog — "Confirm it's you".
 *
 * An open browser is not enough to change what protects an account: the server
 * wants the password (and a code, with two-factor on) if it has not seen them
 * from this session in the last ten minutes. No page asks for that itself.
 * api/http.ts opens this window when the server says so, and sends the request
 * again once the answer was right. Mounted once, in App.
 */
export default function ReauthDialog() {
  const { user } = useAuth()
  const { t } = useLanguage()
  const [open, setOpen] = useState(false)
  const [codeRequired, setCodeRequired] = useState(false)
  const [password, setPassword] = useState('')
  const [code, setCode] = useState('')
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const passwordRef = useRef<HTMLInputElement>(null)
  const formRef = useRef<HTMLFormElement>(null)
  const answerWith = useRef<((answer: ReauthAnswer) => void) | null>(null)

  const finish = useCallback((answer: ReauthAnswer) => {
    answerWith.current?.(answer)
    answerWith.current = null
    setOpen(false)
    setPassword('')
    setCode('')
    setError('')
  }, [])
  const cancel = useCallback(() => finish({ confirmed: false, message: t('account.err.cancelled') }), [finish, t])

  useEffect(() => registerReauthPrompt((needsCode) => new Promise((resolve) => {
    answerWith.current = resolve
    setCodeRequired(needsCode)
    setOpen(true)
  })), [])

  // The session ended meanwhile: there is nobody left to confirm.
  useEffect(() => { if (open && !user) cancel() }, [open, user, cancel])

  // This window can lie above another one that listens for Escape and Tab on the
  // whole document. Its own keys are handled first, and go no further.
  useEffect(() => {
    if (!open) return
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'Escape' && e.key !== 'Tab') return
      e.stopImmediatePropagation()
      if (e.key === 'Escape') {
        cancel()
        return
      }
      const panel = formRef.current?.closest('[role="dialog"]')
      const stops = Array.from(panel?.querySelectorAll<HTMLElement>('input:not([disabled]),button:not([disabled])') ?? [])
      const at = stops.indexOf(document.activeElement as HTMLElement)
      const next = at < 0 ? 0 : (at + (e.shiftKey ? -1 : 1) + stops.length) % stops.length
      e.preventDefault()
      stops[next]?.focus()
    }
    window.addEventListener('keydown', onKey, true)
    return () => window.removeEventListener('keydown', onKey, true)
  }, [open, cancel])

  const submit = async (e: React.FormEvent) => {
    e.preventDefault()
    if (busy || !user) return
    setBusy(true)
    setError('')
    try {
      await confirmIdentity(user.email, password, codeRequired ? code.trim() : undefined)
      finish({ confirmed: true })
    } catch (err) {
      const refusal = refusalOf(err)
      // Two-factor was switched on since the page asked.
      if (refusal.code === 'CODE_REQUIRED') setCodeRequired(true)
      // Which part was wrong is not said, so both are typed again. A code that
      // was used before says nothing about the password.
      if (refusal.code === 'WRONG_CREDENTIALS') {
        setPassword('')
        passwordRef.current?.focus()
      }
      if (refusal.code === 'WRONG_CREDENTIALS' || refusal.code === 'TOTP_ALREADY_USED') setCode('')
      setError(accountErrorText(err, t))
    } finally {
      setBusy(false)
    }
  }

  return (
    <Dialog
      open={open}
      onClose={cancel}
      size="sm"
      above
      dismissOnOverlayClick={false}
      title={t('account.reauth.title')}
      description={t('account.reauth.body')}
    >
      <form ref={formRef} onSubmit={submit} className="space-y-4" data-testid="reauth">
        <PasswordInput
          ref={passwordRef}
          id="reauth-password"
          label={t('login.password')}
          value={password}
          onChange={(e) => setPassword(e.target.value)}
          autoFocus
        />
        {codeRequired && <SecondFactorInput id="reauth-code" value={code} onChange={setCode} />}
        {error && <p role="alert" className="text-sm text-danger">{error}</p>}
        <div className="flex justify-end gap-2 pt-1">
          <Button onClick={cancel}>{t('common.cancel')}</Button>
          <Button type="submit" variant="primary" loading={busy} disabled={!password || (codeRequired && !code.trim())}>
            {t('account.reauth.confirm')}
          </Button>
        </div>
      </form>
    </Dialog>
  )
}
