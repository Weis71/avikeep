import { ArrowUpRight } from 'lucide-react'
import { Link } from 'react-router-dom'
import { useLanguage } from '../../context/LanguageContext'
import { formatBytes } from '../../utils/format'
import { PLACES } from '../../utils/places'
import { percent } from '../spacelens/format'
import { cn } from '../ui/cn'

/** How full one's own space is. Without a limit there is nothing to measure
 *  against, and no bar. */
export default function StorageMeter({ used, reserved, quota }: { used: number; reserved: number; quota: number | null }) {
  const { t } = useLanguage()
  const share = quota ? Math.min(100, (used / quota) * 100) : 0
  return (
    <div className="rounded-xl border border-line bg-surface p-3.5 [box-shadow:var(--surface-highlight)]" data-testid="storage-meter">
      <div className="flex items-baseline justify-between">
        <span className="eyebrow">{t('dashboard.storage')}</span>
        {quota !== null && <span className="num text-xs font-medium text-content-secondary">{percent(used, quota)}%</span>}
      </div>
      <p className="num mt-2 text-sm font-medium text-content">
        {formatBytes(used)}
        {quota !== null && <span className="font-normal text-content-tertiary"> / {formatBytes(quota)}</span>}
      </p>
      {quota !== null && (
        <div className="mt-3 h-1 overflow-hidden rounded-full bg-surface-elevated" role="progressbar" aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.round(share)} aria-label={t('dashboard.storage')}>
          <div className={cn('h-full rounded-full transition-[width] duration-slow ease-out', share >= 90 ? 'bg-danger' : share >= 70 ? 'bg-warning' : 'bg-[color:var(--inverse-bg)]')} style={{ width: `${share}%` }} />
        </div>
      )}
      {share >= 85 && <p className="mt-2 text-xs text-warning">{t('storage.almostFull')}</p>}
      {reserved > 0 && <p className="mt-2 text-xs text-content-tertiary">{t('storage.reserved', { size: formatBytes(reserved) })}</p>}
      <Link to={PLACES.lens} className="mt-3 inline-flex items-center gap-1 text-xs font-medium text-content-secondary transition-colors hover:text-content">
        {t('storage.openLens')}
        <ArrowUpRight className="h-3 w-3" aria-hidden />
      </Link>
    </div>
  )
}
