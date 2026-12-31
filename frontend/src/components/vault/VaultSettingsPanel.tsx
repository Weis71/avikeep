import { useEffect, useState } from 'react'
import { Check, Lock, LogOut, ShieldCheck } from 'lucide-react'
import { vaultLockApi } from '../../api'
import { useAuth } from '../../context/AuthContext'
import type { TranslationKey } from '../../i18n'
import type { TranslationParams } from '../../context/LanguageContext'
import { refusalOf } from '../../utils/refusal'
import { wipe } from '../../utils/vaultCrypto'
import {
  AUTOLOCK_CHOICES, formatCountdown, isFresh, weakensLock, type OpenVault,
} from '../../utils/vaultLockRules'
import { PIN_MIN, PIN_PROBLEM, newPinMaterial, newPinProblem, pinMaterialOpens } from '../../utils/vaultPin'
import { unlockWithPin } from '../../utils/vaultSession'
import { cn, Dialog } from '../ui'
import Switch from '../ui/Switch'
import { PinField } from './PinField'

type Translate = (k: TranslationKey, params?: TranslationParams) => string

const sectionCls = 'rounded-xl border border-line p-4 space-y-3'
const secondaryBtnCls =
  'inline-flex items-center justify-center gap-1.5 rounded-lg border border-line px-3 py-2 text-xs font-medium text-content hover:bg-surface-hover disabled:opacity-50 disabled:cursor-not-allowed transition-colors'

/**
 * The Vault's lock settings: auto-lock, lock when the tab is hidden, PIN
 * change, and "Lock on all devices". Each one is enforced by the server, not
 * only shown here: a weaker auto-lock needs a fresh unlock there too, a PIN
 * change needs the current PIN and ends every other vault session.
 */
export default function VaultSettingsPanel({ open, onClose, vault, onVaultChange, onLockedEverywhere, ensureFresh, onMustLock, t }: {
  open: boolean
  onClose: () => void
  vault: OpenVault
  onVaultChange: (next: Partial<Pick<OpenVault, 'autolockMinutes' | 'lockOnHide' | 'freshUntil'>>) => void
  /** "Lock on all devices" ended this tab's session too. */
  onLockedEverywhere: () => void
  /** Asks for the PIN when the last unlock is not fresh (or always, with
   * `force`); true once it is. */
  ensureFresh: (force?: boolean) => Promise<boolean>
  /** The PIN can no longer open the Vault (turned off after wrong tries). */
  onMustLock: () => void
  t: Translate
}) {
  const { user } = useAuth()

  // ── Auto-lock ──
  const [minutes, setMinutes] = useState(vault.autolockMinutes)
  const [hide, setHide] = useState(vault.lockOnHide)
  const [savingSettings, setSavingSettings] = useState(false)
  const [settingsMsg, setSettingsMsg] = useState<{ ok: boolean; text: string } | null>(null)

  // ── PIN change ──
  const [currentPin, setCurrentPin] = useState('')
  const [pinCode, setPinCode] = useState('')
  const [requireTotp, setRequireTotp] = useState(false)
  const [newPin, setNewPin] = useState('')
  const [confirmPin, setConfirmPin] = useState('')
  const [showPins, setShowPins] = useState(false)
  const [changing, setChanging] = useState(false)
  const [pinMsg, setPinMsg] = useState<{ ok: boolean; text: string } | null>(null)

  // ── Authenticator code to open ──
  const [codeSetting, setCodeSetting] = useState(false)
  const [accountTotp, setAccountTotp] = useState(false)
  const [codeLoaded, setCodeLoaded] = useState(false)
  const [enabling, setEnabling] = useState(false)
  const [enableCode, setEnableCode] = useState('')
  const [codeBusy, setCodeBusy] = useState(false)
  const [codeMsg, setCodeMsg] = useState<{ ok: boolean; text: string } | null>(null)

  // ── Lock everywhere ──
  const [confirmAll, setConfirmAll] = useState(false)
  const [lockingAll, setLockingAll] = useState(false)
  const [allError, setAllError] = useState('')

  useEffect(() => {
    if (!open) return
    setMinutes(vault.autolockMinutes)
    setHide(vault.lockOnHide)
    setSettingsMsg(null)
    setPinMsg(null)
    setCurrentPin('')
    setPinCode('')
    setNewPin('')
    setConfirmPin('')
    setConfirmAll(false)
    setAllError('')
    setCodeLoaded(false)
    setEnabling(false)
    setEnableCode('')
    setCodeMsg(null)
    let cancelled = false
    vaultLockApi.state()
      .then(({ data }) => {
        if (cancelled || !data.exists) return
        setRequireTotp(data.asks_for_code)
        setCodeSetting(data.code_wanted)
        setAccountTotp(data.two_factor)
        setCodeLoaded(true)
      })
      .catch(() => { /* the PIN change asks again when it runs */ })
    return () => { cancelled = true }
    // Reset only when the panel opens, not on every settings change.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open])

  const dirty = minutes !== vault.autolockMinutes || hide !== vault.lockOnHide

  const saveSettings = async () => {
    if (!dirty || savingSettings) return
    setSettingsMsg(null)
    const next = { autolockMinutes: minutes, lockOnHide: hide }
    const weaker = weakensLock(vault, next)
    setSavingSettings(true)
    try {
      if (weaker && !isFresh(vault) && !(await ensureFresh())) return
      try {
        await vaultLockApi.saveAutoLock({ autolock_minutes: minutes, lock_on_hide: hide })
      } catch (err) {
        // The server's clock decides what is fresh; ask once more if it says no.
        if (refusalOf(err).code !== 'UNLOCK_NOT_FRESH' || !(await ensureFresh(true))) throw err
        await vaultLockApi.saveAutoLock({ autolock_minutes: minutes, lock_on_hide: hide })
      }
      onVaultChange(next)
      setSettingsMsg({ ok: true, text: t('vaultx.settings.saved') })
    } catch {
      setSettingsMsg({ ok: false, text: t('vault.saveFailed') })
    } finally {
      setSavingSettings(false)
    }
  }

  const changePin = async () => {
    if (!user || changing) return
    setPinMsg(null)
    if (currentPin.length < PIN_MIN) { setPinMsg({ ok: false, text: t('vaultx.settings.currentRequired') }); return }
    const problem = newPinProblem(newPin, confirmPin)
    if (problem) { setPinMsg({ ok: false, text: t(PIN_PROBLEM[problem]) }); return }
    if (newPin === currentPin) { setPinMsg({ ok: false, text: t('vaultx.newPin.sameAsOld') }); return }
    setChanging(true)
    const state = await vaultLockApi.state().then((r) => r.data, () => null)
    if (!state?.exists) {
      setChanging(false)
      setPinMsg({ ok: false, text: t('vaultx.error.generic') })
      return
    }
    setRequireTotp(state.asks_for_code)
    if (state.asks_for_code && pinCode.length !== 6) {
      setChanging(false)
      setPinMsg({ ok: false, text: t('vaultx.unlock.codeRequired') })
      return
    }
    // The current PIN is checked by the server like any unlock (and counted
    // if wrong); it also releases the share that unwraps the key to rewrap.
    const out = await unlockWithPin(user.id, state.pin, currentPin, state.asks_for_code ? pinCode : undefined)
    setCurrentPin('')
    setPinCode('')
    if (out.kind !== 'ok') {
      setChanging(false)
      switch (out.kind) {
        case 'wrong':
          if (out.disabled) { onMustLock(); return }
          setPinMsg({ ok: false, text: `${t('vaultx.unlock.wrong')} ${t('vaultx.unlock.attemptsLeft', { count: out.attemptsLeft })}` })
          return
        case 'resting':
        case 'busy':
          setPinMsg({ ok: false, text: t('vaultx.unlock.wait', { time: formatCountdown(out.retryAfter) }) })
          return
        case 'disabled':
        case 'pinUnavailable':
        case 'keyMismatch':
          onMustLock()
          return
        case 'codeUsed':
          setPinMsg({ ok: false, text: t('account.err.codeUsed') })
          return
        case 'codeRequired':
          setRequireTotp(true)
          setPinMsg({ ok: false, text: t('vaultx.unlock.codeRequired') })
          return
        default:
          setPinMsg({ ok: false, text: t('vaultx.error.generic') })
          return
      }
    }
    try {
      const material = await newPinMaterial(newPin, user.id, out.vkRaw)
      if (!(await pinMaterialOpens(newPin, user.id, material, out.vkRaw))) {
        setPinMsg({ ok: false, text: t('vaultx.newPin.checkFailed') })
        return
      }
      await vaultLockApi.changePin(material.pin, material.keyPinWrap)
      onVaultChange({ freshUntil: out.freshUntil })
      setNewPin('')
      setConfirmPin('')
      setPinMsg({ ok: true, text: t('vaultx.settings.pinChanged') })
    } catch {
      setPinMsg({ ok: false, text: t('vault.saveFailed') })
    } finally {
      wipe(out.vkRaw)
      setChanging(false)
    }
  }

  // Turning the code on needs a current code (checked and spent by the
  // server, which also locks the Vault's other sessions); off needs a fresh
  // unlock, like any weaker setting.
  const turnCodeOn = async () => {
    if (enableCode.length !== 6 || codeBusy) return
    setCodeBusy(true)
    setCodeMsg(null)
    try {
      await vaultLockApi.askForCode(true, enableCode)
      setCodeSetting(true)
      setRequireTotp(true)
      setEnabling(false)
      setCodeMsg({ ok: true, text: t('vaultx.code.on') })
    } catch (err) {
      const { status, code, retryAfterSeconds } = refusalOf(err)
      const time = formatCountdown(retryAfterSeconds)
      if (code === 'WRONG_CREDENTIALS') setCodeMsg({ ok: false, text: t('vaultx.code.wrong') })
      else if (code === 'TOTP_ALREADY_USED') setCodeMsg({ ok: false, text: t('account.err.codeUsed') })
      else if (code === 'REAUTH_RESTING') setCodeMsg({ ok: false, text: t('vaultx.code.resting', { time }) })
      else if (code === 'TWO_FACTOR_NOT_ON') { setAccountTotp(false); setEnabling(false); setCodeMsg({ ok: false, text: t('vaultx.code.needs2fa') }) }
      else if (status === 429) setCodeMsg({ ok: false, text: t('vaultx.unlock.busy', { time }) })
      else setCodeMsg({ ok: false, text: t('vault.saveFailed') })
    } finally {
      setEnableCode('')
      setCodeBusy(false)
    }
  }

  const turnCodeOff = async () => {
    if (codeBusy) return
    setCodeBusy(true)
    setCodeMsg(null)
    try {
      if (!isFresh(vault) && !(await ensureFresh())) return
      try {
        await vaultLockApi.askForCode(false)
      } catch (err) {
        if (refusalOf(err).code !== 'UNLOCK_NOT_FRESH' || !(await ensureFresh(true))) throw err
        await vaultLockApi.askForCode(false)
      }
      setCodeSetting(false)
      setRequireTotp(false)
      setCodeMsg({ ok: true, text: t('vaultx.code.off') })
    } catch {
      setCodeMsg({ ok: false, text: t('vault.saveFailed') })
    } finally {
      setCodeBusy(false)
    }
  }

  const lockAll = async () => {
    if (lockingAll) return
    if (!confirmAll) { setConfirmAll(true); return }
    setLockingAll(true)
    setAllError('')
    try {
      await vaultLockApi.lockAll()
      onLockedEverywhere()
    } catch {
      setAllError(t('vaultx.error.generic'))
      setLockingAll(false)
    }
  }

  const msg = (m: { ok: boolean; text: string } | null) => m && (
    <p className={cn('flex items-center gap-1.5 text-xs', m.ok ? 'text-success' : 'text-danger')} role={m.ok ? 'status' : 'alert'}>
      {m.ok && <Check className="h-3.5 w-3.5 shrink-0" />}
      {m.text}
    </p>
  )

  return (
    <Dialog open={open} onClose={onClose} size="md" title={t('vaultx.settings.title')} description={t('vaultx.settings.desc')}>
      <div className="space-y-4">
        {/* Auto-lock */}
        <section className={sectionCls} aria-labelledby="vault-autolock-label">
          <div>
            <h3 id="vault-autolock-label" className="text-sm font-semibold text-content">{t('vaultx.settings.autolock')}</h3>
            <p className="mt-0.5 text-xs text-content-tertiary">{t('vaultx.settings.autolockHint')}</p>
          </div>
          <div role="radiogroup" aria-labelledby="vault-autolock-label" className="grid grid-cols-4 gap-1.5">
            {AUTOLOCK_CHOICES.map((m) => (
              <button
                key={m}
                type="button"
                role="radio"
                aria-checked={minutes === m}
                onClick={() => setMinutes(m)}
                className={cn(
                  'rounded-lg border px-2 py-2 text-xs font-medium tabular-nums transition-colors',
                  minutes === m
                    ? 'border-transparent bg-[color:var(--btn-primary-bg)] text-[color:var(--btn-primary-fg)]'
                    : 'border-line text-content-secondary hover:bg-surface-hover',
                )}
              >
                {t('vaultx.settings.minutes', { count: m })}
              </button>
            ))}
          </div>
          <div className="flex items-start justify-between gap-3 pt-1">
            <div className="min-w-0">
              <p className="text-sm font-medium text-content">{t('vaultx.settings.lockOnHide')}</p>
              <p className="mt-0.5 text-xs text-content-tertiary">{t('vaultx.settings.lockOnHideHint')}</p>
            </div>
            <Switch checked={hide} onChange={setHide} label={t('vaultx.settings.lockOnHide')} />
          </div>
          <div className="flex items-center justify-between gap-3">
            {msg(settingsMsg) ?? <span />}
            <button type="button" onClick={() => void saveSettings()} disabled={!dirty || savingSettings} className={secondaryBtnCls}>
              {savingSettings ? t('vaultx.working.saving') : t('common.save')}
            </button>
          </div>
        </section>

        {/* Authenticator code to open */}
        <section className={sectionCls} aria-labelledby="vault-code-label">
          <div className="flex items-start justify-between gap-3">
            <div className="min-w-0">
              <h3 id="vault-code-label" className="text-sm font-semibold text-content">{t('vaultx.code.title')}</h3>
              <p className="mt-0.5 text-xs text-content-tertiary">{t('vaultx.code.hint')}</p>
            </div>
            <Switch
              checked={codeSetting || enabling}
              onChange={(on) => {
                setCodeMsg(null)
                if (on) { setEnabling(true); return }
                if (enabling && !codeSetting) { setEnabling(false); setEnableCode(''); return }
                void turnCodeOff()
              }}
              label={t('vaultx.code.title')}
              disabled={!codeLoaded || codeBusy || (!accountTotp && !codeSetting)}
            />
          </div>
          {codeLoaded && !accountTotp && !codeSetting && <p className="text-xs text-content-tertiary">{t('vaultx.code.needs2fa')}</p>}
          {codeLoaded && !accountTotp && codeSetting && <p className="text-xs text-warning" role="status">{t('vaultx.code.paused')}</p>}
          {enabling && !codeSetting && (
            <div className="space-y-2">
              <PinField
                value={enableCode}
                onChange={setEnableCode}
                max={6}
                label={t('vaultx.unlock.code')}
                placeholder={t('vaultx.unlock.code')}
                autoComplete="one-time-code"
                show
                onEnter={() => void turnCodeOn()}
                disabled={codeBusy}
              />
              <p className="text-2xs text-content-tertiary">{t('vaultx.code.enableHint')}</p>
              <div className="flex justify-end gap-2">
                <button type="button" onClick={() => { setEnabling(false); setEnableCode('') }} disabled={codeBusy} className={secondaryBtnCls}>
                  {t('common.cancel')}
                </button>
                <button type="button" onClick={() => void turnCodeOn()} disabled={codeBusy || enableCode.length !== 6} className={secondaryBtnCls}>
                  {codeBusy ? t('vaultx.working.saving') : t('vaultx.code.turnOn')}
                </button>
              </div>
            </div>
          )}
          {msg(codeMsg)}
        </section>

        {/* PIN change */}
        <section className={sectionCls} aria-labelledby="vault-pin-label">
          <div>
            <h3 id="vault-pin-label" className="text-sm font-semibold text-content">{t('vaultx.settings.changePin')}</h3>
            <p className="mt-0.5 text-xs text-content-tertiary">{t('vaultx.settings.changePinHint')}</p>
          </div>
          <PinField
            value={currentPin}
            onChange={setCurrentPin}
            label={t('vaultx.settings.currentPin')}
            placeholder={t('vaultx.settings.currentPin')}
            show={showPins}
            disabled={changing}
          />
          {requireTotp && (
            <PinField
              value={pinCode}
              onChange={setPinCode}
              max={6}
              label={t('vaultx.unlock.code')}
              placeholder={t('vaultx.unlock.code')}
              autoComplete="one-time-code"
              show
              disabled={changing}
            />
          )}
          <PinField
            value={newPin}
            onChange={setNewPin}
            label={t('vaultx.newPin.label')}
            placeholder={t('vaultx.newPin.label')}
            show={showPins}
            disabled={changing}
          />
          <PinField
            value={confirmPin}
            onChange={setConfirmPin}
            label={t('vault.pin.confirmPlaceholder')}
            placeholder={t('vault.pin.confirmPlaceholder')}
            onEnter={() => void changePin()}
            show={showPins}
            onToggleShow={() => setShowPins((v) => !v)}
            toggleLabel={t('vaultx.showPin')}
            disabled={changing}
          />
          <p className="text-2xs text-content-tertiary">{t('vaultx.newPin.rules')}</p>
          <div className="flex items-center justify-between gap-3">
            {msg(pinMsg) ?? <span />}
            <button
              type="button"
              onClick={() => void changePin()}
              disabled={changing || !currentPin || !newPin || !confirmPin}
              className={secondaryBtnCls}
            >
              {changing ? t('vaultx.working.saving') : t('vaultx.settings.changePinAction')}
            </button>
          </div>
        </section>

        {/* Lock everywhere */}
        <section className={sectionCls} aria-labelledby="vault-all-label">
          <div>
            <h3 id="vault-all-label" className="text-sm font-semibold text-content">{t('vaultx.settings.lockAll')}</h3>
            <p className="mt-0.5 text-xs text-content-tertiary">{t('vaultx.settings.lockAllDesc')}</p>
          </div>
          {allError && <p className="text-xs text-danger" role="alert">{allError}</p>}
          <div className="flex justify-end gap-2">
            {confirmAll && (
              <button type="button" onClick={() => setConfirmAll(false)} disabled={lockingAll} className={secondaryBtnCls}>
                {t('common.cancel')}
              </button>
            )}
            <button
              type="button"
              onClick={() => void lockAll()}
              disabled={lockingAll}
              className={confirmAll
                ? 'inline-flex items-center gap-1.5 rounded-lg px-3 py-2 text-xs font-semibold text-white bg-red-600 hover:bg-red-700 disabled:opacity-50 transition-colors'
                : secondaryBtnCls}
            >
              <LogOut className="h-3.5 w-3.5" />
              {confirmAll ? t('vaultx.settings.lockAllConfirm') : t('vaultx.settings.lockAll')}
            </button>
          </div>
        </section>

        {/* What protects it */}
        <section className="rounded-xl bg-surface-hover p-4 space-y-2" aria-labelledby="vault-protect-label">
          <h3 id="vault-protect-label" className="flex items-center gap-1.5 text-sm font-semibold text-content">
            <ShieldCheck className="h-4 w-4" /> {t('vaultx.settings.protection')}
          </h3>
          <ul className="space-y-1.5 text-xs text-content-secondary">
            <li className="flex gap-2"><Lock className="mt-0.5 h-3 w-3 shrink-0" />{t('vaultx.settings.protection1')}</li>
            <li className="flex gap-2"><Lock className="mt-0.5 h-3 w-3 shrink-0" />{t('vaultx.settings.protection2')}</li>
            <li className="flex gap-2"><Lock className="mt-0.5 h-3 w-3 shrink-0" />{t('vaultx.settings.protection3')}</li>
          </ul>
        </section>
      </div>
    </Dialog>
  )
}
