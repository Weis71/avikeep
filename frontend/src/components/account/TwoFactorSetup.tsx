import { useCallback, useEffect, useRef, useState } from 'react'
import { QRCodeSVG } from 'qrcode.react'
import { twoFactorApi } from '../../api'
import { useLanguage } from '../../context/LanguageContext'
import { accountErrorText } from '../../utils/accountError'
import { refusalOf } from '../../utils/refusal'
import { Button, Input, Skeleton } from '../ui'
import BackupCodesPanel from './BackupCodesPanel'

/**
 * TwoFactorSetup — connects an authenticator app, then shows the backup codes.
 * The same steps wherever two-factor is switched on: in Settings, and for
 * whoever must have it before the app opens (TwoFactorGate).
 *
 * The backup codes exist nowhere else, so this stays until the person has
 * closed them (onDone). Whoever shows it must keep it on screen from
 * onEnabled on, even though the account counts as protected by then.
 */
export default function TwoFactorSetup({ onEnabled, onDone, onCancel }: {
  onEnabled?: () => void
  onDone: () => void | Promise<void>
  onCancel?: () => void
}) {
  const { t } = useLanguage()
  const [setup, setSetup] = useState<{ secret: string; address: string } | null>(null)
  const [codes, setCodes] = useState<string[] | null>(null)
  const [code, setCode] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const started = useRef(false)

  const start = useCallback(async () => {
    setBusy(true)
    try {
      setSetup((await twoFactorApi.setup()).data)
      setError('')
    } catch (err) {
      setError(accountErrorText(err, t))
    } finally {
      setBusy(false)
    }
  }, [t])

  useEffect(() => {
    if (started.current) return
    started.current = true
    void start()
  }, [start])

  const enable = async (e: React.FormEvent) => {
    e.preventDefault()
    if (busy || code.length < 6) return
    setBusy(true)
    setError('')
    try {
      const { data } = await twoFactorApi.enable(code)
      onEnabled?.()
      setCodes(data.backup_codes)
    } catch (err) {
      const text = accountErrorText(err, t)
      // Too late for this QR code, or another tab made a newer one.
      if (refusalOf(err).code === 'TOTP_SETUP_EXPIRED') await start()
      setError(text)
      setCode('')
    } finally {
      setBusy(false)
    }
  }

  const done = async () => {
    setBusy(true)
    try { await onDone() } finally { setBusy(false) }
  }

  if (codes) {
    return (
      <div className="space-y-4">
        <div>
          <p className="text-sm font-semibold text-content">{t('account.2fa.on')}</p>
          <p className="mt-1 text-sm leading-relaxed text-content-secondary">{t('account.2fa.saveCodes')}</p>
        </div>
        <BackupCodesPanel codes={codes} />
        <Button wrap variant="primary" size="lg" fullWidth loading={busy} onClick={done}>{t('account.2fa.codesSaved')}</Button>
      </div>
    )
  }

  if (!setup) {
    if (!error) return <Skeleton className="h-48 rounded-xl" />
    return (
      <div className="space-y-3">
        <p role="alert" className="text-sm text-danger">{error}</p>
        <div className="flex gap-2">
          {onCancel && <Button onClick={onCancel}>{t('common.cancel')}</Button>}
          <Button variant="primary" loading={busy} onClick={() => void start()}>{t('common.retry')}</Button>
        </div>
      </div>
    )
  }

  return (
    <form onSubmit={enable} className="space-y-4" data-testid="two-factor-setup">
      <p className="text-sm leading-relaxed text-content-secondary">{t('account.2fa.scan')}</p>
      <div className="flex justify-center">
        <div className="rounded-xl bg-white p-3 shadow-sm"><QRCodeSVG value={setup.address} size={168} /></div>
      </div>
      <p className="text-xs leading-relaxed text-content-tertiary">
        {t('account.2fa.typeSecret')}{' '}
        <span id="totp-secret" translate="no" className="select-all break-all font-mono text-content-secondary">{setup.secret}</span>
      </p>
      <Input
        id="totp-code"
        size="lg"
        label={t('sec.enterCode')}
        value={code}
        onChange={(e) => setCode(e.target.value.replace(/\D/g, '').slice(0, 6))}
        inputMode="numeric"
        autoComplete="one-time-code"
        autoFocus
        error={error || undefined}
        className="font-mono tracking-[0.3em]"
      />
      <div className="flex gap-2">
        {onCancel && <Button size="lg" onClick={onCancel}>{t('common.cancel')}</Button>}
        <Button wrap type="submit" variant="primary" size="lg" className="flex-1" loading={busy} disabled={code.length < 6}>
          {t('sec.enable2fa')}
        </Button>
      </div>
    </form>
  )
}
