import { Link } from 'react-router-dom'
import { Building2, Moon, Settings, Sun } from 'lucide-react'
import type { ReactNode } from 'react'
import { useTheme } from '../../context/AppearanceContext'
import { useAuth } from '../../context/AuthContext'
import { useLanguage } from '../../context/LanguageContext'
import { PLACES } from '../../utils/places'
import BrandMark from '../BrandMark'
import { cn } from '../ui/cn'
import { PRODUCTS, type ProductId } from './products'

/**
 * The left-most column, from `lg` up: the products, and below them what is
 * about the app itself. Labels are always visible: an icon alone has never told
 * anyone what "Lens" is.
 */
export default function ProductRail({ active, filesPath }: {
  active: ProductId | 'administration'
  /** Files opens where somebody left it. */
  filesPath: string
}) {
  const { t } = useLanguage()
  const { can } = useAuth()
  const { isDark, toggleTheme } = useTheme()
  // The icon and the name both say what a click does.
  const theme = t(isDark ? 'theme.toLight' : 'theme.toDark')

  return (
    <nav aria-label={t('rail.products')} className="hidden w-[76px] shrink-0 flex-col items-center border-r border-[var(--hairline)] bg-surface-rail py-4 lg:flex">
      <Link to={PLACES.home} aria-label={t('rail.home')} className="rounded-[11px] outline-none"><BrandMark size={34} /></Link>

      <div className="mt-6 flex w-full flex-1 flex-col gap-0.5 px-1.5">
        {PRODUCTS.map((p) => {
          const here = p.id === active
          return (
            <Link
              key={p.id}
              id={p.navId}
              to={p.id === 'files' ? filesPath : p.path}
              aria-current={here ? 'page' : undefined}
              title={t(p.nameKey)}
              className="group flex w-full flex-col items-center gap-1 rounded-xl py-1.5 outline-none"
            >
              <span className={cn(
                'grid h-8 w-11 place-items-center rounded-[10px] transition-colors duration-fast ease-out',
                here
                  ? 'bg-[color:var(--btn-primary-bg)] text-[color:var(--btn-primary-fg)] shadow-xs'
                  : 'text-content-secondary group-hover:bg-surface-hover group-hover:text-content',
              )}>
                <p.icon className="h-5 w-5" strokeWidth={here ? 2 : 1.7} aria-hidden />
              </span>
              <span className={cn('max-w-full truncate text-2xs font-medium leading-none', here ? 'text-content' : 'text-content-tertiary group-hover:text-content-secondary')}>
                {t(p.railKey)}
              </span>
            </Link>
          )
        })}
      </div>

      <div className="flex flex-col items-center gap-1">
        <button id="theme-toggle" type="button" onClick={toggleTheme} aria-label={theme} title={theme} className={utility()}>
          {isDark ? <Sun className="h-[17px] w-[17px]" aria-hidden /> : <Moon className="h-[17px] w-[17px]" aria-hidden />}
        </button>
        {can('overview.view') && (
          <Utility id="rail-administration" to={PLACES.administration} label={t('menu.administration')} here={active === 'administration'}>
            <Building2 className="h-[17px] w-[17px]" aria-hidden />
          </Utility>
        )}
        <Utility id="rail-settings" to={PLACES.settings} label={t('menu.settings')}>
          <Settings className="h-[17px] w-[17px]" aria-hidden />
        </Utility>
      </div>
    </nav>
  )
}

const utility = (here = false) => cn(
  'grid h-9 w-9 place-items-center rounded-[10px] transition-colors duration-fast ease-out',
  here ? 'bg-[color:var(--btn-primary-bg)] text-[color:var(--btn-primary-fg)]' : 'text-content-secondary hover:bg-surface-hover hover:text-content',
)

function Utility({ id, to, label, here, children }: { id: string; to: string; label: string; here?: boolean; children: ReactNode }) {
  return <Link id={id} to={to} aria-label={label} title={label} aria-current={here ? 'page' : undefined} className={utility(here)}>{children}</Link>
}
