import { useCallback, useEffect, useRef, useState, type ReactNode } from 'react'
import { AlertCircle, Clock3, KeyRound, Lock, ShieldAlert, ShieldCheck } from 'lucide-react'
import { vaultLockApi, type NoVault, type VaultState } from '../../api'
import { useAuth } from '../../context/AuthContext'
import { useAccountKey } from '../../context/AccountKeyContext'
import type { TranslationKey } from '../../i18n'
import type { TranslationParams } from '../../context/LanguageContext'
import { refusalOf } from '../../utils/refusal'
import { keysOf } from '../../utils/signIn'
import { deriveAccountWrapKey, importVaultKey, newVaultKeyBytes, unwrapVaultKeyBytes, wipe, wrapVaultKey } from '../../utils/vaultCrypto'
import { PIN_MIN, PIN_PROBLEM, newPinMaterial, newPinProblem, pinMaterialOpens, sameBytes } from '../../utils/vaultPin'
import { formatCountdown, type LockReason, type OpenVault } from '../../utils/vaultLockRules'
import { unlockWithPin } from '../../utils/vaultSession'
import BrandSpinner from '../BrandSpinner'
import { PasswordField, PinField, linkBtnCls, primaryBtnCls } from './PinField'

type Translate = (k: TranslationKey, params?: TranslationParams) => string

type Stage =
  | { name: 'loading' }
  | { name: 'error' }
  | { name: 'setup' }
  | { name: 'unlock'; st: VaultState; broken?: boolean }
  | { name: 'forgot'; from: VaultState }
  /** grant: the password was right, once. keyAccountWrap: the copy of the Vault
   *  Key that the account key opens. */
  | { name: 'reset'; from: VaultState; grant: string; keyAccountWrap: string }

export interface LockNote {
  reason: LockReason
  minutes?: number
}

/**
 * The Vault's lock screen. Nothing of the Vault is fetched or decrypted until
 * this hands over an open one: the server refuses every request for what is in
 * it without the session that only a right PIN (or the account password,
 * through "Forgot PIN") creates, and the key that decrypts it is unwrapped
 * here. Somebody's first PIN makes their Vault.
 */
export default function VaultPinGate({ onUnlock, t, lockNote }: {
  onUnlock: (vault: OpenVault) => void
  t: Translate
  lockNote?: LockNote | null
}) {
  const { user } = useAuth()
  const userId = user?.id ?? ''
  const email = user?.email ?? ''
  const { getAccountKey } = useAccountKey()

  const [stage, setStage] = useState<Stage>({ name: 'loading' })
  const [pin, setPin] = useState('')
  const [confirmPin, setConfirmPin] = useState('')
  const [code, setCode] = useState('')
  const [password, setPassword] = useState('')
  const [showPin, setShowPin] = useState(false)
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const [attemptsLeft, setAttemptsLeft] = useState<number | null>(null)

  // Waits (PIN rest, password rest, request limiter) count down to a deadline,
  // so a throttled background tab stays right.
  const [waitUntil, setWaitUntil] = useState(0)
  const [waitKind, setWaitKind] = useState<'rest' | 'busy'>('rest')
  const [now, setNow] = useState(() => Date.now())
  const waitLeft = Math.max(0, Math.ceil((waitUntil - now) / 1000))
  const startWait = useCallback((seconds: number, kind: 'rest' | 'busy') => {
    if (!(seconds > 0)) return
    const n = Date.now()
    setNow(n)
    setWaitUntil(n + seconds * 1000)
    setWaitKind(kind)
  }, [])
  useEffect(() => {
    if (waitUntil <= Date.now()) return
    const id = window.setInterval(() => {
      const n = Date.now()
      setNow(n)
      if (n >= waitUntil) window.clearInterval(id)
    }, 500)
    return () => window.clearInterval(id)
  }, [waitUntil])

  // The PIN field is disabled while the server checks a PIN or a wait runs,
  // and a disabled field loses focus: give it back once it can be typed in
  // again, so a mistyped PIN can be retyped without reaching for the mouse.
  const pinFieldRef = useRef<HTMLInputElement>(null)
  const fieldUsable = !busy && waitLeft === 0
  useEffect(() => {
    if (fieldUsable && stage.name === 'unlock') pinFieldRef.current?.focus()
  }, [fieldUsable, stage.name])

  const go = useCallback((next: Stage) => {
    setStage(next)
    setError('')
    setPin('')
    setConfirmPin('')
    setCode('')
    setPassword('')
    setShowPin(false)
  }, [])

  const load = useCallback(async () => {
    go({ name: 'loading' })
    try {
      const { data }: { data: VaultState | NoVault } = await vaultLockApi.state()
      if (!data.exists) {
        go({ name: 'setup' })
        return
      }
      setAttemptsLeft(data.retry_after_seconds > 0 ? data.attempts_left : null)
      startWait(data.retry_after_seconds, 'rest')
      go({ name: 'unlock', st: data })
    } catch {
      go({ name: 'error' })
    }
  }, [go, startWait])

  useEffect(() => { void load() }, [load])

  // ── Unlock ──────────────────────────────────────────────────────────────────

  const submitUnlock = async (st: VaultState) => {
    if (busy || waitLeft > 0 || pin.length < PIN_MIN) return
    if (st.asks_for_code && code.length !== 6) { setError(t('vaultx.unlock.codeRequired')); return }
    setBusy(true)
    setError('')
    const typed = pin
    setPin('')
    const out = await unlockWithPin(userId, st.pin, typed, st.asks_for_code ? code : undefined)
    setCode('')
    setBusy(false)
    switch (out.kind) {
      case 'ok':
        try {
          const key = await importVaultKey(out.vkRaw)
          onUnlock({ key, autolockMinutes: out.autolockMinutes, lockOnHide: out.lockOnHide, freshUntil: out.freshUntil })
        } catch {
          setError(t('vaultx.error.generic'))
        } finally {
          wipe(out.vkRaw)
        }
        return
      case 'wrong':
        if (out.disabled) { setStage({ name: 'unlock', st: { ...st, pin_disabled: true } }); return }
        setAttemptsLeft(out.attemptsLeft)
        setError(t('vaultx.unlock.wrong'))
        startWait(out.retryAfter, 'rest')
        return
      case 'resting':
      case 'busy':
        startWait(out.retryAfter, out.kind === 'busy' ? 'busy' : 'rest')
        return
      case 'disabled':
        setStage({ name: 'unlock', st: { ...st, pin_disabled: true } })
        return
      case 'codeUsed':
        setError(t('account.err.codeUsed'))
        return
      case 'codeRequired':
        // The setting changed after this screen loaded.
        void load()
        return
      case 'pinUnavailable':
      case 'keyMismatch':
        setStage({ name: 'unlock', st, broken: true })
        return
      default:
        setError(t('vaultx.error.generic'))
    }
  }

  // ── A new PIN: the first one, or after "Forgot PIN" ─────────────────────────

  // The copy that opens with the account key, for "Forgot PIN". It is opened
  // again before anything is sent, like the PIN's: nobody could mend it later.
  const accountCopy = async (accountKey: Uint8Array, raw: Uint8Array): Promise<string> => {
    const wrapKey = await deriveAccountWrapKey(accountKey, userId)
    const copy = await wrapVaultKey(wrapKey, raw, 'account', userId)
    const back = await unwrapVaultKeyBytes(await deriveAccountWrapKey(accountKey, userId), copy, 'account', userId)
    const same = sameBytes(back, raw)
    wipe(back)
    if (!same) throw new Error('the account copy does not open')
    return copy
  }

  const submitNewPin = async (s: Extract<Stage, { name: 'setup' | 'reset' }>) => {
    if (busy) return
    const problem = newPinProblem(pin, confirmPin)
    if (problem) {
      setError(t(PIN_PROBLEM[problem]))
      return
    }
    const chosen = pin
    setPin('')
    setConfirmPin('')
    setError('')
    setBusy(true)
    let raw: Uint8Array | null = null
    try {
      const accountKey = getAccountKey()
      if (!accountKey) throw new Error('no account key')
      raw = s.name === 'setup' ? newVaultKeyBytes()
        : await unwrapVaultKeyBytes(await deriveAccountWrapKey(accountKey, userId), s.keyAccountWrap, 'account', userId)
      const material = await newPinMaterial(chosen, userId, raw)
      if (!(await pinMaterialOpens(chosen, userId, material, raw))) {
        setError(t('vaultx.newPin.checkFailed'))
        return
      }
      const { data } = s.name === 'setup'
        ? await vaultLockApi.setUp({ pin: material.pin, key_pin_wrap: material.keyPinWrap, key_account_wrap: await accountCopy(accountKey, raw) })
        : await vaultLockApi.resetPin(s.grant, material.pin, material.keyPinWrap)
      const key = await importVaultKey(raw)
      onUnlock({ key, autolockMinutes: data.autolock_minutes, lockOnHide: data.lock_on_hide, freshUntil: 0 })
    } catch (err) {
      const { code: why } = refusalOf(err)
      // Another tab made the Vault first: its PIN opens it now.
      if (why === 'VAULT_EXISTS') { void load(); return }
      if (why === 'GRANT_INVALID' && s.name === 'reset') {
        go({ name: 'forgot', from: s.from })
        setError(t('vaultx.forgot.expired'))
        return
      }
      setError(t('vaultx.error.generic'))
    } finally {
      wipe(raw)
      setBusy(false)
    }
  }

  // ── Forgot PIN ──────────────────────────────────────────────────────────────

  const submitForgot = async (from: VaultState) => {
    if (busy || waitLeft > 0 || !password) return
    if (from.two_factor && code.length !== 6) { setError(t('vaultx.unlock.codeRequired')); return }
    setBusy(true)
    setError('')
    try {
      const { signInKey } = await keysOf(email, password)
      const { data } = await vaultLockApi.forgotPin(signInKey, from.two_factor ? code : undefined)
      // Make sure the account copy opens before asking for a new PIN.
      let raw: Uint8Array | null = null
      try {
        const accountKey = getAccountKey()
        if (!accountKey) throw new Error('no account key')
        raw = await unwrapVaultKeyBytes(await deriveAccountWrapKey(accountKey, userId), data.key_account_wrap, 'account', userId)
      } catch {
        setPassword('')
        setCode('')
        setError(t('vaultx.forgot.keyFailed'))
        return
      } finally {
        wipe(raw)
      }
      go({ name: 'reset', from, grant: data.grant, keyAccountWrap: data.key_account_wrap })
    } catch (err) {
      setCode('')
      const { status, code: why, retryAfterSeconds } = refusalOf(err)
      if (why === 'TOTP_ALREADY_USED') {
        setError(t('account.err.codeUsed'))
        return
      }
      setPassword('')
      if (why === 'WRONG_CREDENTIALS') {
        setError(t('vaultx.forgot.wrong'))
        startWait(retryAfterSeconds, 'rest')
      } else if (why === 'REAUTH_RESTING') {
        startWait(retryAfterSeconds, 'rest')
      } else if (why === 'CODE_REQUIRED') {
        setStage({ name: 'forgot', from: { ...from, two_factor: true } })
        setError(t('vaultx.unlock.codeRequired'))
      } else if (status === 429) {
        startWait(retryAfterSeconds || 10, 'busy')
      } else {
        setError(t('vaultx.error.generic'))
      }
    } finally {
      setBusy(false)
    }
  }

  // ── Render ──────────────────────────────────────────────────────────────────

  if (stage.name === 'loading') {
    return <div className="flex-1 flex items-center justify-center py-24"><BrandSpinner size={44} /></div>
  }

  if (stage.name === 'error') {
    return (
      <Shell icon={<AlertCircle className="w-6 h-6" />} tone="danger" title={t('vault.loadFailed')}>
        <button onClick={() => void load()} className={primaryBtnCls}>{t('common.retry')}</button>
      </Shell>
    )
  }

  const resting = waitLeft > 0
  const waitLine = (rest: TranslationKey) => resting && (
    <p className="flex items-center justify-center gap-1.5 text-xs text-warning" role="status">
      <Clock3 className="h-3.5 w-3.5 shrink-0" />
      {t(waitKind === 'busy' ? 'vaultx.unlock.busy' : rest, { time: formatCountdown(waitLeft) })}
    </p>
  )
  const errorLine = error && <p className="text-xs text-danger" role="alert">{error}</p>
  const toggle = { show: showPin, onToggleShow: () => setShowPin((v) => !v), toggleLabel: t('vaultx.showPin') }
  const codeField = (submit: () => void) => (
    <PinField
      id="vault-code"
      value={code}
      onChange={setCode}
      max={6}
      label={t('vaultx.unlock.code')}
      placeholder={t('vaultx.unlock.code')}
      onEnter={submit}
      disabled={resting || busy}
      autoComplete="one-time-code"
      show
    />
  )

  if (stage.name === 'unlock') {
    const { st } = stage
    if (st.pin_disabled || stage.broken) {
      return (
        <Shell
          icon={<ShieldAlert className="w-6 h-6" />}
          tone="danger"
          title={t(st.pin_disabled ? 'vaultx.unlock.disabledTitle' : 'vaultx.unlock.brokenTitle')}
          desc={t(st.pin_disabled ? 'vaultx.unlock.disabledDesc' : 'vaultx.unlock.brokenDesc')}
        >
          <button onClick={() => go({ name: 'forgot', from: st })} className={primaryBtnCls}>{t('vaultx.unlock.resetWithPassword')}</button>
        </Shell>
      )
    }
    const submit = () => void submitUnlock(st)
    return (
      <Shell icon={<Lock className="w-6 h-6" />} title={t('vault.pin.unlockTitle')} desc={t('vault.pin.unlockDesc')}>
        <div className="space-y-3">
          {lockNote && lockNote.reason !== 'manual' && lockNote.reason !== 'leave' && (
            <p className="flex items-center justify-center gap-1.5 text-xs text-content-secondary">
              <Clock3 className="h-3.5 w-3.5 shrink-0" />
              {lockNote.reason === 'idle'
                ? t('vaultx.locked.idle', { minutes: lockNote.minutes ?? 0 })
                : lockNote.reason === 'hidden' ? t('vaultx.locked.hidden') : t('vaultx.locked.server')}
            </p>
          )}
          <PinField
            ref={pinFieldRef}
            id="vault-pin"
            value={pin}
            onChange={setPin}
            label={t('vault.pin.enterPlaceholder')}
            placeholder={t('vault.pin.enterPlaceholder')}
            onEnter={submit}
            autoFocus
            disabled={resting || busy}
            {...toggle}
          />
          {st.asks_for_code && codeField(submit)}
          {!st.asks_for_code && st.code_wanted && <p className="text-2xs text-content-tertiary">{t('vaultx.code.pausedUnlock')}</p>}
          {errorLine}
          {attemptsLeft !== null && !resting && (
            <p className="text-xs text-warning">{t('vaultx.unlock.attemptsLeft', { count: attemptsLeft })}</p>
          )}
          {waitLine('vaultx.unlock.wait')}
          <button
            onClick={submit}
            disabled={busy || resting || pin.length < PIN_MIN || (st.asks_for_code && code.length !== 6)}
            className={primaryBtnCls}
          >
            {busy ? t('vaultx.unlock.checking') : t('vault.pin.unlockAction')}
          </button>
          <button onClick={() => go({ name: 'forgot', from: st })} className={linkBtnCls}>{t('vault.pin.forgot')}</button>
        </div>
      </Shell>
    )
  }

  if (stage.name === 'forgot') {
    const { from } = stage
    const submit = () => void submitForgot(from)
    return (
      <Shell icon={<KeyRound className="w-6 h-6" />} title={t('vaultx.forgot.title')} desc={t('vaultx.forgot.desc')}>
        <div className="space-y-3">
          <PasswordField
            id="vault-password"
            value={password}
            onChange={setPassword}
            label={t('vaultx.forgot.password')}
            onEnter={submit}
            autoFocus
            disabled={resting || busy}
          />
          {from.two_factor && (
            <>
              {codeField(submit)}
              <p className="text-2xs text-content-tertiary">{t('vaultx.forgot.codeNote')}</p>
            </>
          )}
          {errorLine}
          {waitLine('vaultx.forgot.wait')}
          <button onClick={submit} disabled={busy || resting || !password || (from.two_factor && code.length !== 6)} className={primaryBtnCls}>
            {busy ? t('vaultx.unlock.checking') : t('vaultx.continue')}
          </button>
          <button onClick={() => void load()} disabled={busy} className={linkBtnCls}>{t('common.back')}</button>
        </div>
      </Shell>
    )
  }

  // setup, reset
  const first = stage.name === 'setup'
  const submit = () => void submitNewPin(stage)
  return (
    <Shell
      icon={<ShieldCheck className="w-6 h-6" />}
      title={t(first ? 'vault.pin.setupTitle' : 'vaultx.newPin.resetTitle')}
      desc={t(first ? 'vault.pin.setupDesc' : 'vaultx.newPin.resetDesc')}
    >
      <div className="space-y-3">
        <PinField
          id="vault-new-pin"
          value={pin}
          onChange={setPin}
          label={t('vaultx.newPin.label')}
          placeholder={t('vaultx.newPin.label')}
          autoFocus
          disabled={busy}
          show={showPin}
        />
        <PinField
          id="vault-new-pin-again"
          value={confirmPin}
          onChange={setConfirmPin}
          label={t('vault.pin.confirmPlaceholder')}
          placeholder={t('vault.pin.confirmPlaceholder')}
          onEnter={submit}
          disabled={busy}
          {...toggle}
        />
        <p className="text-2xs text-content-tertiary">{t('vaultx.newPin.rules')}</p>
        {errorLine}
        <button onClick={submit} disabled={busy || pin.length === 0 || confirmPin.length === 0} className={primaryBtnCls}>
          {busy ? t('vaultx.working.saving') : t('vaultx.newPin.save')}
        </button>
        {!first && <button onClick={() => void load()} disabled={busy} className={linkBtnCls}>{t('common.cancel')}</button>}
      </div>
    </Shell>
  )
}

function Shell({ icon, title, desc, tone = 'default', children }: {
  icon: ReactNode
  title: string
  desc?: string
  tone?: 'default' | 'danger'
  children?: ReactNode
}) {
  return (
    <div className="flex-1 flex items-center justify-center py-16 px-6">
      <div className="w-full max-w-sm text-center">
        <span
          className={tone === 'danger'
            ? 'mx-auto mb-5 flex h-14 w-14 items-center justify-center rounded-2xl bg-danger-soft text-danger'
            : 'mx-auto mb-5 flex h-14 w-14 items-center justify-center rounded-2xl bg-[color:var(--btn-primary-bg)] text-[color:var(--btn-primary-fg)]'}
        >
          {icon}
        </span>
        <h2 className="text-lg font-bold text-content mb-1.5">{title}</h2>
        {desc && <p className="text-xs text-content-secondary mb-6 leading-relaxed">{desc}</p>}
        {children}
      </div>
    </div>
  )
}
