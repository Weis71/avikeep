import { useEffect, useRef, useState } from 'react'
import { Clock3 } from 'lucide-react'
import { vaultLockApi, type VaultState } from '../../api'
import { useAuth } from '../../context/AuthContext'
import type { TranslationKey } from '../../i18n'
import type { TranslationParams } from '../../context/LanguageContext'
import { wipe } from '../../utils/vaultCrypto'
import { formatCountdown } from '../../utils/vaultLockRules'
import { PIN_MIN } from '../../utils/vaultPin'
import { unlockWithPin } from '../../utils/vaultSession'
import { Dialog } from '../ui'
import { PinField, primaryBtnCls } from './PinField'

/**
 * "Enter your PIN to continue": a fresh unlock for the few actions that
 * want one (changing the auto-lock to something weaker, the plaintext
 * export). It is a real unlock, counted like any other: a wrong PIN here
 * counts toward the same limits as on the lock screen.
 */
export default function VaultPinConfirm({ open, onClose, onConfirmed, onMustLock, t }: {
  open: boolean
  onClose: () => void
  /** A right PIN: until when (ms) the new unlock counts as fresh. */
  onConfirmed: (freshUntil: number) => void
  /** The PIN can no longer open the Vault here (turned off, or unusable):
   * the Vault locks and its lock screen explains what to do. */
  onMustLock: () => void
  t: (k: TranslationKey, params?: TranslationParams) => string
}) {
  const { user } = useAuth()
  const [st, setSt] = useState<VaultState | null>(null)
  const [pin, setPin] = useState('')
  const [code, setCode] = useState('')
  const [showPin, setShowPin] = useState(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [attemptsLeft, setAttemptsLeft] = useState<number | null>(null)
  const [waitUntil, setWaitUntil] = useState(0)
  const [now, setNow] = useState(() => Date.now())
  const waitLeft = Math.max(0, Math.ceil((waitUntil - now) / 1000))

  useEffect(() => {
    if (!open) return
    setPin('')
    setCode('')
    setError('')
    setAttemptsLeft(null)
    setSt(null)
    let cancelled = false
    vaultLockApi.state()
      .then(({ data }) => {
        if (cancelled) return
        if (!data.exists) { onMustLock(); return }
        setSt(data)
        if (data.retry_after_seconds > 0) {
          const n = Date.now()
          setNow(n)
          setWaitUntil(n + data.retry_after_seconds * 1000)
        }
      })
      .catch(() => { if (!cancelled) setError(t('vaultx.error.generic')) })
    return () => { cancelled = true }
    // onMustLock and t are stable enough for a dialog's lifetime.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open])

  useEffect(() => {
    if (waitUntil <= Date.now()) return
    const id = window.setInterval(() => {
      const n = Date.now()
      setNow(n)
      if (n >= waitUntil) window.clearInterval(id)
    }, 500)
    return () => window.clearInterval(id)
  }, [waitUntil])

  const wait = (seconds: number) => {
    if (!(seconds > 0)) return
    const n = Date.now()
    setNow(n)
    setWaitUntil(n + seconds * 1000)
  }

  const submit = async () => {
    if (!st || !user || busy || waitLeft > 0 || pin.length < PIN_MIN) return
    if (st.asks_for_code && code.length !== 6) { setError(t('vaultx.unlock.codeRequired')); return }
    setBusy(true)
    setError('')
    const typed = pin
    setPin('')
    const out = await unlockWithPin(user.id, st.pin, typed, st.asks_for_code ? code : undefined)
    setCode('')
    setBusy(false)
    switch (out.kind) {
      case 'ok':
        wipe(out.vkRaw)
        onConfirmed(out.freshUntil)
        return
      case 'wrong':
        if (out.disabled) { onMustLock(); return }
        setAttemptsLeft(out.attemptsLeft)
        setError(t('vaultx.unlock.wrong'))
        wait(out.retryAfter)
        return
      case 'resting':
      case 'busy':
        wait(out.retryAfter)
        return
      case 'disabled':
      case 'pinUnavailable':
      case 'keyMismatch':
        onMustLock()
        return
      case 'codeUsed':
        setError(t('account.err.codeUsed'))
        return
      case 'codeRequired':
        setSt({ ...st, asks_for_code: true })
        setError(t('vaultx.unlock.codeRequired'))
        return
      default:
        setError(t('vaultx.error.generic'))
    }
  }

  const resting = waitLeft > 0
  // Dialog focuses its first focusable control (the close button, as the PIN
  // field is disabled until the state arrives). Move focus to the PIN field
  // each time it becomes usable: once loaded, after a wrong try (a disabled
  // field loses focus), and when a rest ends. Dialog's focus runs in an
  // animation frame requested on open; frame callbacks run in the order they
  // were requested, so this one, requested later, always lands after it,
  // even when the state arrives before that first frame.
  const pinRef = useRef<HTMLInputElement>(null)
  useEffect(() => {
    if (!(open && st && !busy && !resting)) return
    const id = window.requestAnimationFrame(() => pinRef.current?.focus())
    return () => window.cancelAnimationFrame(id)
  }, [open, st, busy, resting])

  return (
    <Dialog
      open={open}
      onClose={onClose}
      size="sm"
      title={t('vaultx.confirm.title')}
      description={t('vaultx.confirm.desc')}
    >
      <div className="space-y-3">
        <PinField
          ref={pinRef}
          id="confirm-pin"
          value={pin}
          onChange={setPin}
          label={t('vault.pin.enterPlaceholder')}
          placeholder={t('vault.pin.enterPlaceholder')}
          onEnter={() => void submit()}
          disabled={!st || resting || busy}
          show={showPin}
          onToggleShow={() => setShowPin((v) => !v)}
          toggleLabel={t('vaultx.showPin')}
        />
        {st?.asks_for_code && (
          <PinField
            value={code}
            onChange={setCode}
            max={6}
            label={t('vaultx.unlock.code')}
            placeholder={t('vaultx.unlock.code')}
            onEnter={() => void submit()}
            disabled={resting || busy}
            autoComplete="one-time-code"
            show
          />
        )}
        {error && <p className="text-xs text-danger text-center" role="alert">{error}</p>}
        {attemptsLeft !== null && !resting && (
          <p className="text-xs text-warning text-center">{t('vaultx.unlock.attemptsLeft', { count: attemptsLeft })}</p>
        )}
        {resting && (
          <p className="flex items-center justify-center gap-1.5 text-xs text-warning" role="status">
            <Clock3 className="h-3.5 w-3.5 shrink-0" />
            {t('vaultx.unlock.wait', { time: formatCountdown(waitLeft) })}
          </p>
        )}
        <button
          onClick={() => void submit()}
          disabled={!st || busy || resting || pin.length < PIN_MIN || (!!st?.asks_for_code && code.length !== 6)}
          className={primaryBtnCls}
        >
          {busy ? t('vaultx.unlock.checking') : t('vaultx.confirm.action')}
        </button>
      </div>
    </Dialog>
  )
}
