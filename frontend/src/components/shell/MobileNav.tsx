import { Link } from 'react-router-dom'
import { PanelLeft, Search } from 'lucide-react'
import { useLanguage } from '../../context/LanguageContext'
import BrandMark from '../BrandMark'
import NotificationBell from '../notifications/NotificationBell'
import { cn } from '../ui/cn'
import AccountButton from './AccountButton'
import { PRODUCTS, type ProductId } from './products'

/*
 * Below `lg` the rail becomes a bar at the bottom, in reach of the thumb, and
 * the page gets a slim bar at the top. Both are fixed: the shell reserves room
 * for them.
 */

const control = 'grid h-9 w-9 place-items-center rounded-[10px] text-content-secondary hover:bg-surface-hover hover:text-content'

export function MobileTopBar({ title, browse, onOpenSearch }: {
  title: string
  /** Opens the second level of navigation, where there is one. */
  browse?: { label: string; onClick: () => void }
  onOpenSearch: () => void
}) {
  const { t } = useLanguage()
  return (
    <header className="fixed inset-x-0 top-0 z-40 flex h-12 items-center gap-2 border-b border-[var(--hairline)] bg-surface-rail px-3 lg:hidden">
      <BrandMark size={28} interactive={false} />
      <span className="ml-1 truncate text-sm font-semibold text-content">{title}</span>
      <div className="ml-auto flex items-center gap-1">
        {browse && (
          <button type="button" onClick={browse.onClick} aria-label={browse.label} title={browse.label} className={control}>
            <PanelLeft className="h-[18px] w-[18px]" aria-hidden />
          </button>
        )}
        <button type="button" onClick={onOpenSearch} aria-label={t('search.label')} title={t('search.label')} className={control}>
          <Search className="h-[18px] w-[18px]" aria-hidden />
        </button>
        <NotificationBell id="mobile-notifications" compact />
        <AccountButton size="sm" />
      </div>
    </header>
  )
}

export function MobileTabBar({ active, filesPath }: { active: ProductId | 'administration'; filesPath: string }) {
  const { t } = useLanguage()
  return (
    <nav aria-label={t('rail.products')} className="fixed inset-x-0 bottom-0 z-40 flex border-t border-[var(--hairline)] bg-surface-rail pb-[env(safe-area-inset-bottom)] lg:hidden">
      {PRODUCTS.map((p) => {
        const here = p.id === active
        return (
          <Link key={p.id} to={p.id === 'files' ? filesPath : p.path} aria-current={here ? 'page' : undefined} title={t(p.nameKey)} className="group flex min-w-0 flex-1 flex-col items-center gap-1 py-2 outline-none">
            <span className={cn(
              'grid h-7 w-11 max-w-full place-items-center rounded-[9px] transition-colors duration-fast ease-out',
              here ? 'bg-[color:var(--btn-primary-bg)] text-[color:var(--btn-primary-fg)]' : 'text-content-secondary group-active:bg-surface-hover',
            )}>
              <p.icon className="h-5 w-5" strokeWidth={here ? 2 : 1.7} aria-hidden />
            </span>
            <span className={cn('max-w-full truncate px-1 text-2xs font-medium leading-none', here ? 'text-content' : 'text-content-tertiary')}>{t(p.railKey)}</span>
          </Link>
        )
      })}
    </nav>
  )
}
