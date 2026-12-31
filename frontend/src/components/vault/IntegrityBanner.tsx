import { useState } from 'react'
import { RefreshCw, ShieldAlert, ShieldQuestion } from 'lucide-react'
import type { TranslationKey } from '../../i18n'
import type { TranslationParams } from '../../context/LanguageContext'
import type { IntegrityReport } from '../../utils/vaultManifest'
import { Button } from '../ui'

type Translate = (k: TranslationKey, params?: TranslationParams) => string

/** What the Vault found when it checked its signed manifest. */
export type IntegrityNotice = IntegrityReport | { problem: 'unchecked' }

const TITLES: Record<IntegrityNotice['problem'], TranslationKey> = {
  contents: 'vaultx.integrity.contentsTitle',
  rollback: 'vaultx.integrity.rollbackTitle',
  signature: 'vaultx.integrity.signatureTitle',
  unchecked: 'vaultx.integrity.uncheckedTitle',
}

const SHOWN = 5

/**
 * The warning shown when the Vault's rows don't match its signed manifest (or
 * the manifest can't be checked). Changes stay paused until the owner checks
 * again or, after confirming, keeps the Vault as it is (signs it again).
 * Nothing is repaired or deleted automatically.
 */
export default function IntegrityBanner({ notice, nameOf, canAccept, onRecheck, onAccept, t }: {
  notice: IntegrityNotice
  /** The decrypted name of an item, or null when it can't be read. */
  nameOf: (id: string) => string | null
  canAccept: boolean
  onRecheck: () => void
  onAccept: () => Promise<void>
  t: Translate
}) {
  const [confirming, setConfirming] = useState(false)
  const [busy, setBusy] = useState(false)
  const [failed, setFailed] = useState(false)
  const unchecked = notice.problem === 'unchecked'

  const names = (ids: string[]): string => {
    const known = ids.map(nameOf).filter((n): n is string => !!n)
    const unreadable = ids.length - known.length
    const parts = known.slice(0, SHOWN)
    if (known.length > SHOWN) parts.push(t('vaultx.integrity.more', { count: known.length - SHOWN }))
    if (unreadable > 0) parts.push(t('vaultx.integrity.unreadable', { count: unreadable }))
    return parts.join(', ')
  }

  const accept = async () => {
    setBusy(true)
    setFailed(false)
    try {
      await onAccept()
      setConfirming(false)
    } catch {
      setFailed(true)
    } finally {
      setBusy(false)
    }
  }

  return (
    <div
      role="alert"
      data-testid="vault-integrity"
      data-problem={notice.problem}
      className={unchecked
        ? 'rounded-xl border border-warning-border bg-warning-soft p-4 space-y-3'
        : 'rounded-xl border border-danger-border bg-danger-soft p-4 space-y-3'}
    >
      <div className="flex items-start gap-3">
        {unchecked
          ? <ShieldQuestion className="h-5 w-5 shrink-0 mt-0.5 text-warning" />
          : <ShieldAlert className="h-5 w-5 shrink-0 mt-0.5 text-danger" />}
        <div className="min-w-0 space-y-1.5">
          <p className="text-sm font-semibold text-content-primary">{t(TITLES[notice.problem])}</p>
          {notice.problem === 'unchecked' ? (
            <p className="text-xs leading-relaxed text-content-secondary">{t('vaultx.integrity.uncheckedDesc')}</p>
          ) : (
            <>
              <p className="text-xs leading-relaxed text-content-secondary">{t('vaultx.integrity.desc')}</p>
              <ul className="text-xs leading-relaxed text-content-secondary list-disc pl-4 space-y-0.5">
                {notice.changed.length > 0 && <li>{t('vaultx.integrity.changed', { names: names(notice.changed) })}</li>}
                {notice.extra.length > 0 && <li>{t('vaultx.integrity.extra', { names: names(notice.extra) })}</li>}
                {notice.missing.length > 0 && <li>{t('vaultx.integrity.missing', { count: notice.missing.length })}</li>}
                {notice.folders > 0 && <li>{t('vaultx.integrity.folders', { count: notice.folders })}</li>}
              </ul>
            </>
          )}
        </div>
      </div>

      {confirming ? (
        <div className="space-y-2 pl-8">
          <p className="text-xs leading-relaxed text-content-primary">{t('vaultx.integrity.acceptConfirm')}</p>
          {failed && <p className="text-xs text-danger">{t('vaultx.integrity.acceptFailed')}</p>}
          <div className="flex flex-wrap gap-2">
            <Button variant="danger" size="sm" onClick={accept} disabled={busy} data-testid="vault-integrity-confirm">
              {t('vaultx.integrity.acceptYes')}
            </Button>
            <Button variant="ghost" size="sm" onClick={() => setConfirming(false)} disabled={busy}>
              {t('common.cancel')}
            </Button>
          </div>
        </div>
      ) : (
        <div className="flex flex-wrap gap-2 pl-8">
          <Button variant="secondary" size="sm" onClick={onRecheck} leadingIcon={<RefreshCw className="h-3.5 w-3.5" />}>
            {t('vaultx.integrity.recheck')}
          </Button>
          {!unchecked && canAccept && (
            <Button variant="ghost" size="sm" onClick={() => setConfirming(true)} data-testid="vault-integrity-accept">
              {t('vaultx.integrity.accept')}
            </Button>
          )}
        </div>
      )}
    </div>
  )
}
