import { Check, FolderOpen } from 'lucide-react'
import { useLanguage } from '../../context/LanguageContext'
import type { TranslationKey } from '../../i18n'
import { NAME_MOST } from '../../services/import/names'
import { countByReason } from '../../services/import/report'
import { importStore, type ImportState } from '../../services/import/store'
import type { SkipReason } from '../../services/import/types'
import { formatBytes } from '../../utils/format'
import { cn, Input, Notice } from '../ui'
import { SKIP_TEXT } from './format'

const ASSURANCES: TranslationKey[] = ['import.assure.readonly', 'import.assure.keepOpen']
const RADIO = 'h-4 w-4 shrink-0 accent-[color:var(--inverse-bg)]'

/** What is about to happen: how much there is, what stays out and why, whether it
 *  fits, and where it goes. */
export default function ReviewStep({ state, freeBytes }: { state: ImportState; freeBytes: number | null }) {
  const { t, currentLanguage } = useLanguage()
  const { plan, target, intoNewFolder, rootName } = state
  if (!plan) return null

  const nothing = plan.files.length === 0 && plan.folders.length === 0
  const skipped = countByReason(plan.skipped)
  const fits = freeBytes === null || plan.totalBytes <= freeBytes
  const number = (n: number) => n.toLocaleString(currentLanguage)
  const box = (chosen: boolean) => cn('rounded-lg border p-3 transition-colors duration-fast', chosen ? 'border-line-strong bg-surface-elevated' : 'border-line')

  return (
    <div className="space-y-5">
      <div>
        <p className="eyebrow truncate" title={state.label}>{state.label}</p>
        <p className="num mt-1.5 text-lg font-medium text-content" data-testid="import-amount">
          {t('import.review.summary', { files: number(plan.files.length), size: formatBytes(plan.totalBytes) })}
        </p>
        {plan.folders.length > 0 && (
          <p className="num mt-0.5 text-sm text-content-tertiary">{t('import.review.folders', { count: number(plan.folders.length) })}</p>
        )}
      </div>

      {nothing && <Notice tone="warning">{t('import.review.nothing')}</Notice>}

      {plan.skipped.length > 0 && (
        <section data-testid="import-skipped">
          <h3 className="num text-sm font-medium text-content">{t('import.skipped.title', { count: number(plan.skipped.length) })}</h3>
          <ul className="mt-1.5 space-y-0.5">
            {(Object.keys(SKIP_TEXT) as SkipReason[]).filter((reason) => skipped[reason]).map((reason) => (
              <li key={reason} className="flex items-baseline justify-between gap-4 text-xs text-content-secondary">
                <span>{t(SKIP_TEXT[reason])}</span>
                <span className="num text-content-tertiary">{number(skipped[reason]!)}</span>
              </li>
            ))}
          </ul>
        </section>
      )}

      {!nothing && (
        <fieldset className="space-y-2">
          <legend className="eyebrow mb-2">{t('import.dest.title')}</legend>

          <div className={box(intoNewFolder)}>
            <label className="flex cursor-pointer items-center gap-2.5 text-sm font-medium text-content">
              <input type="radio" name="import-destination" className={RADIO} checked={intoNewFolder} onChange={() => importStore.setIntoNewFolder(true)} />
              <FolderOpen className="h-4 w-4 shrink-0 text-content-tertiary" aria-hidden />
              {t('import.dest.newFolder')}
            </label>
            {intoNewFolder && (
              <div className="mt-3 sm:pl-[26px]">
                <Input
                  id="import-folder-name"
                  label={t('import.dest.folderName')}
                  value={rootName}
                  maxLength={NAME_MOST}
                  onChange={(e) => importStore.setRootName(e.target.value)}
                />
                <p className="mt-1.5 text-xs text-content-tertiary">{t('import.dest.inside', { where: target.name })}</p>
              </div>
            )}
          </div>

          <div className={box(!intoNewFolder)}>
            <label className="flex cursor-pointer items-center gap-2.5 text-sm font-medium text-content">
              <input type="radio" name="import-destination" id="import-straight" className={RADIO} checked={!intoNewFolder} onChange={() => importStore.setIntoNewFolder(false)} />
              {t('import.dest.merge', { where: target.name })}
            </label>
            {!intoNewFolder && <p className="mt-2 text-xs text-content-tertiary sm:pl-[26px]">{t('import.dest.mergeHint')}</p>}
          </div>
        </fieldset>
      )}

      {plan.totalBytes > 0 && freeBytes !== null && (
        <p className={cn('num text-xs', fits ? 'text-content-tertiary' : 'text-warning')}>
          {t(fits ? 'import.quota.fits' : 'import.quota.tight', { need: formatBytes(plan.totalBytes), free: formatBytes(freeBytes) })}
        </p>
      )}

      <ul className="space-y-1.5 border-t border-[var(--hairline)] pt-4">
        {ASSURANCES.map((key) => (
          <li key={key} className="flex items-center gap-2 text-xs text-content-secondary">
            <Check className="h-3.5 w-3.5 shrink-0 text-success" aria-hidden />
            {t(key)}
          </li>
        ))}
      </ul>
    </div>
  )
}
