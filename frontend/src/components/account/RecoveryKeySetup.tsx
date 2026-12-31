import { useState } from 'react'
import { ArrowRight, Check, Copy, Download, QrCode } from 'lucide-react'
import { QRCodeSVG } from 'qrcode.react'
import { authApi } from '../../api'
import { useAuth } from '../../context/AuthContext'
import { useLanguage } from '../../context/LanguageContext'
import { useAccountKey } from '../../context/AccountKeyContext'
import { accountErrorText } from '../../utils/accountError'
import { newRecoveryKey, readRecoveryKey, sealUnderRecoveryKey } from '../../utils/recoveryKey'
import { refusalOf } from '../../utils/refusal'
import { saveTextFile } from '../../utils/saveTextFile'
import { bytesEqual } from '../../utils/workspace/bytes'
import { Button, Textarea } from '../ui'

/**
 * RecoveryKeySetup — makes the account's recovery key: shows it, lets the
 * person save it, and has them enter it once from what they saved. The same
 * steps at the first sign-in (RecoveryKeyGate) and in Settings.
 *
 * The key is made once per opening and stays the same until the server has
 * stored what belongs to it: if a request fails, the person tries again with
 * the key they have already written down. It counts as saved only after the
 * server's answer.
 */
export default function RecoveryKeySetup({ onDone, onCancel }: {
  /** `replaced`: there was an earlier recovery key, which works no longer. */
  onDone: (replaced: boolean) => void | Promise<void>
  onCancel?: () => void
}) {
  const { user, forgetKey } = useAuth()
  const { getAccountKey } = useAccountKey()
  const { t } = useLanguage()
  const [shown] = useState(newRecoveryKey)
  const [step, setStep] = useState<'save' | 'check'>('save')
  const [typed, setTyped] = useState('')
  const [copied, setCopied] = useState(false)
  const [qr, setQr] = useState(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')

  const copy = async () => {
    try {
      await navigator.clipboard.writeText(shown)
      setCopied(true)
      setTimeout(() => setCopied(false), 2500)
    } catch { /* no clipboard here: the key can still be selected */ }
  }

  const download = () => saveTextFile('recovery-key.txt', [
    `${t('recovery.title')}: ${user?.email ?? ''} (${window.location.host})`, '', shown, '', t('account.recovery.keepApart'), '',
  ].join('\n'))

  const save = async (e: React.FormEvent) => {
    e.preventDefault()
    if (busy) return
    const entered = readRecoveryKey(typed)
    const right = readRecoveryKey(shown)
    if (!entered || !right) {
      setError(t('account.recovery.notAKey'))
      return
    }
    if (!bytesEqual(entered, right)) {
      setError(t('account.recovery.otherKey'))
      return
    }
    setBusy(true)
    setError('')
    try {
      const accountKey = getAccountKey()
      if (!accountKey) return // the unlock page is on its way
      const { data } = await authApi.setRecoveryKey(await sealUnderRecoveryKey(accountKey, shown))
      await onDone(data.replaced)
    } catch (err) {
      setError(accountErrorText(err, t))
      // This browser's key is not the account's: the unlock page opens the
      // right one, and this starts again.
      if (['KEY_MISMATCH', 'NO_ACCOUNT_KEY'].includes(refusalOf(err).code)) await forgetKey()
    } finally {
      setBusy(false)
    }
  }

  if (step === 'check') {
    return (
      <form onSubmit={save} className="space-y-4" data-testid="recovery-check">
        <Textarea
          id="recovery-typed"
          label={t('account.recovery.typeLabel')}
          hint={t('account.recovery.typeHint')}
          value={typed}
          onChange={(e) => { setTyped(e.target.value); setError('') }}
          rows={2}
          autoFocus
          spellCheck={false}
          autoCapitalize="characters"
          autoComplete="off"
          className="resize-none font-mono uppercase tracking-wider"
        />
        {error && <p role="alert" className="text-sm text-danger">{error}</p>}
        <div className="flex gap-2">
          <Button wrap size="lg" onClick={() => { setStep('save'); setError('') }} disabled={busy}>{t('account.recovery.showAgain')}</Button>
          <Button wrap type="submit" variant="primary" size="lg" className="flex-1" loading={busy} disabled={!typed.trim()}>
            {t('account.recovery.finish')}
          </Button>
        </div>
      </form>
    )
  }

  return (
    <div className="space-y-4" data-testid="recovery-save">
      <p
        id="recovery-key"
        translate="no"
        className="select-all rounded-xl border border-line bg-surface-elevated px-4 py-4 text-center font-mono text-base leading-8 tracking-wider text-content"
      >
        {/* One line, or two of four groups each: easier to copy by hand. */}
        <span className="whitespace-nowrap">{shown.slice(0, 20)}</span><wbr /><span className="whitespace-nowrap">{shown.slice(20)}</span>
      </p>
      {/* On a narrow phone the longest languages need a second row. */}
      <div className="flex flex-wrap gap-2">
        <Button className="flex-auto" onClick={copy} leadingIcon={copied ? <Check className="h-4 w-4 text-success" /> : <Copy className="h-4 w-4" />}>
          {copied ? t('backupCodes.copied') : t('backupCodes.copy')}
        </Button>
        <Button className="flex-auto" onClick={download} leadingIcon={<Download className="h-4 w-4" />}>{t('backupCodes.download')}</Button>
        <Button className="flex-auto" onClick={() => setQr((v) => !v)} aria-pressed={qr} aria-label={t('account.recovery.qr')} title={t('account.recovery.qr')} leadingIcon={<QrCode className="h-4 w-4" />}>
          QR
        </Button>
      </div>
      {qr && (
        <div className="flex justify-center">
          <div className="rounded-xl bg-white p-3"><QRCodeSVG value={shown} size={168} /></div>
        </div>
      )}
      <ul className="space-y-1.5 text-sm leading-relaxed text-content-secondary">
        <li className="flex gap-2"><Check className="mt-1 h-3.5 w-3.5 shrink-0 text-success" aria-hidden />{t('account.recovery.what')}</li>
        <li className="flex gap-2"><Check className="mt-1 h-3.5 w-3.5 shrink-0 text-success" aria-hidden />{t('account.recovery.onlyYou')}</li>
        <li className="flex gap-2"><Check className="mt-1 h-3.5 w-3.5 shrink-0 text-success" aria-hidden />{t('account.recovery.keepApart')}</li>
      </ul>
      <div className="flex gap-2 pt-1">
        {onCancel && <Button size="lg" onClick={onCancel}>{t('common.cancel')}</Button>}
        <Button wrap variant="primary" size="lg" className="flex-1" onClick={() => setStep('check')} trailingIcon={<ArrowRight className="h-4 w-4" />}>
          {t('account.recovery.saved')}
        </Button>
      </div>
    </div>
  )
}
