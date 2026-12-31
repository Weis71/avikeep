import { useEffect, type ReactNode, type RefObject } from 'react'
import { AnimatePresence, motion } from 'framer-motion'
import {
  ArrowUpRight, Check, ChevronRight, LayoutDashboard, LogOut, Monitor, Moon, MoonStar, Settings, Sun, TriangleAlert, type LucideIcon,
} from 'lucide-react'
import { useLocation, useNavigate } from 'react-router-dom'
import { useTheme, type ThemeMode } from '../context/AppearanceContext'
import { useAuth } from '../context/AuthContext'
import { useLanguage } from '../context/LanguageContext'
import type { TranslationKey } from '../i18n'
import { formatBytes } from '../utils/format'
import { PLACES } from '../utils/places'
import { roleText } from '../utils/roles'
import Avatar from './Avatar'
import { SupportIcon, type AnyIcon } from './icons/AppIcons'
import { Badge, cn } from './ui'

const THEMES: { id: ThemeMode; label: TranslationKey; icon: LucideIcon }[] = [
  { id: 'light', label: 'profile.theme.light', icon: Sun },
  { id: 'dark', label: 'profile.theme.dark', icon: Moon },
  { id: 'midnight', label: 'profile.theme.midnight', icon: MoonStar },
  { id: 'system', label: 'profile.theme.system', icon: Monitor },
]

const ITEM = 'flex w-full items-center gap-3 rounded-lg px-3 py-2 text-left text-sm font-medium transition-colors'
const SECTION = 'border-t border-[var(--hairline)]'

function MenuItem({ icon: Icon, label, onClick }: { icon: LucideIcon | AnyIcon; label: string; onClick: () => void }) {
  return (
    <button type="button" onClick={onClick} className={cn(ITEM, 'text-content-secondary hover:bg-surface-hover hover:text-content')}>
      <Icon className="h-4 w-4 shrink-0" strokeWidth={1.75} aria-hidden />
      <span className="flex-1 truncate">{label}</span>
    </button>
  )
}

/** The account's menu: who is signed in, how much space is left, what protects
 *  the account, and the ways out of the app. */
export default function ProfileDropdown({ isOpen, onClose, containerRef }: {
  isOpen: boolean
  onClose: () => void
  /** What holds both this panel and the button that opens it. A click on that
   *  button is not one outside: the panel would close and open again at once. */
  containerRef: RefObject<HTMLDivElement>
}) {
  const navigate = useNavigate()
  const { pathname } = useLocation()
  const { me, can, logout } = useAuth()
  const { t } = useLanguage()
  const { rawTheme, setTheme } = useTheme()

  useEffect(() => {
    if (!isOpen) return
    const onDown = (e: MouseEvent) => { if (!containerRef.current?.contains(e.target as Node)) onClose() }
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') onClose() }
    document.addEventListener('mousedown', onDown)
    document.addEventListener('keydown', onKey)
    return () => {
      document.removeEventListener('mousedown', onDown)
      document.removeEventListener('keydown', onKey)
    }
  }, [isOpen, onClose, containerRef])

  if (!me) return null
  const { user, storage } = me
  const go = (path: string, state?: unknown) => { onClose(); navigate(path, { state }) }

  const used = storage.used_bytes
  const quota = storage.quota_bytes
  const percent = quota ? Math.min(100, (used / quota) * 100) : 0
  const checks: { label: TranslationKey; on: boolean }[] = [
    { label: 'profile.sec.twoFactor', on: user.totp_enabled },
    { label: 'profile.sec.recovery', on: !!user.recovery_key_set_at },
  ]
  const allOn = checks.every((c) => c.on)

  const space = (
    <>
      <span className="flex items-baseline justify-between gap-2">
        <span className="eyebrow">{t('menu.storage')}</span>
        <span className="num text-xs font-medium text-content-secondary">
          {quota ? t('profile.storageUsedOf', { used: formatBytes(used), total: formatBytes(quota) }) : t('menu.storageUsed', { used: formatBytes(used) })}
        </span>
      </span>
      {!!quota && (
        <span
          className="mt-2.5 block h-1 overflow-hidden rounded-full bg-surface-elevated" role="progressbar"
          aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.round(percent)} aria-label={t('menu.storage')}
        >
          <span
            className={cn('block h-full rounded-full', percent >= 90 ? 'bg-danger' : percent >= 70 ? 'bg-warning' : 'bg-[color:var(--inverse-bg)]')}
            style={{ width: `${used ? Math.max(percent, 1.5) : 0}%` }}
          />
        </span>
      )}
      <span className="mt-2.5 inline-flex items-center gap-1 text-xs font-medium text-content-secondary group-hover:text-content">
        {t('storage.openLens')}<ArrowUpRight className="h-3 w-3" aria-hidden />
      </span>
    </>
  )
  const link = (onClick: () => void, children: ReactNode) => (
    <button type="button" onClick={onClick} className={cn(SECTION, 'group block w-full px-4 py-3.5 text-left transition-colors hover:bg-surface-hover')}>{children}</button>
  )

  return (
    <AnimatePresence>
      {isOpen && (
        <motion.div
          role="dialog"
          aria-label={t('profile.account')}
          initial={{ opacity: 0, y: 10, scale: 0.97 }}
          animate={{ opacity: 1, y: 0, scale: 1 }}
          exit={{ opacity: 0, y: 10, scale: 0.97 }}
          transition={{ duration: 0.18 }}
          className={cn(
            'absolute right-0 top-full z-50 mt-2 flex max-h-[calc(100vh-4.5rem)] w-[min(20rem,calc(100vw-1.5rem))] flex-col overflow-y-auto',
            'rounded-2xl border border-line bg-surface [box-shadow:var(--surface-highlight),var(--shadow-lg)]',
          )}
        >
          <div className="flex items-center gap-3 bg-surface-elevated px-4 py-4">
            <Avatar name={user.full_name} src={user.avatar} size="md" className="bg-surface" />
            <div className="min-w-0 flex-1">
              <p className="flex items-center gap-2">
                <span className="truncate text-sm font-semibold text-content">{user.full_name}</span>
                {user.role !== 'member' && <Badge>{roleText(user.role, t)}</Badge>}
              </p>
              <p className="mt-0.5 truncate text-xs text-content-tertiary">{user.email}</p>
            </div>
          </div>

          {link(() => go(PLACES.lens), space)}

          {link(() => go(`${PLACES.settings}?section=security`), (
            <>
              <span className="flex items-center justify-between">
                <span className="eyebrow">{t('profile.security')}</span>
                <span className={cn('flex items-center gap-1 text-xs font-medium', allOn ? 'text-success' : 'text-warning')}>
                  {t('profile.sec.summary', { on: checks.filter((c) => c.on).length, total: checks.length })}
                  <ChevronRight className="h-3.5 w-3.5 text-content-tertiary" aria-hidden />
                </span>
              </span>
              <span className="mt-2.5 flex flex-wrap gap-1.5">
                {checks.map(({ label, on }) => (
                  <Badge key={label} tone={on ? 'success' : 'warning'} icon={on ? <Check className="h-3 w-3" /> : <TriangleAlert className="h-3 w-3" />}>
                    {t(label)}
                    {on ? <span className="sr-only">: {t('profile.sec.on')}</span> : <span> · {t('profile.sec.off')}</span>}
                  </Badge>
                ))}
              </span>
            </>
          ))}

          <div className={cn(SECTION, 'space-y-0.5 p-1.5')}>
            {can('overview.view') && <MenuItem icon={LayoutDashboard} label={t('menu.administration')} onClick={() => go(PLACES.administration)} />}
            <MenuItem icon={SupportIcon} label={t('menu.support')} onClick={() => go(PLACES.support, { from: pathname })} />
            <MenuItem icon={Settings} label={t('menu.settings')} onClick={() => go(PLACES.settings)} />
          </div>

          <div className={cn(SECTION, 'px-4 py-3')}>
            <div className="mb-2 flex items-center justify-between">
              <span className="eyebrow">{t('profile.appearance')}</span>
              <span className="text-xs text-content-secondary">{t(THEMES.find((m) => m.id === rawTheme)?.label ?? 'profile.theme.dark')}</span>
            </div>
            <div role="radiogroup" aria-label={t('profile.appearance')} className="grid grid-cols-4 gap-1 rounded-lg bg-surface-elevated p-1">
              {THEMES.map(({ id, label, icon: Icon }) => (
                <button
                  key={id} type="button" role="radio" aria-checked={rawTheme === id} aria-label={t(label)} title={t(label)} onClick={() => setTheme(id)}
                  className={cn(
                    'grid h-8 place-items-center rounded-md transition-colors duration-fast ease-out',
                    rawTheme === id ? 'bg-surface text-content shadow-xs ring-1 ring-[var(--border-default)]' : 'text-content-tertiary hover:text-content',
                  )}
                >
                  <Icon className="h-4 w-4" strokeWidth={1.75} aria-hidden />
                </button>
              ))}
            </div>
          </div>

          <div className={cn(SECTION, 'p-1.5')}>
            <button type="button" onClick={() => void logout()} className={cn(ITEM, 'text-danger hover:bg-danger-soft')}>
              <LogOut className="h-4 w-4" strokeWidth={1.75} aria-hidden />
              {t('menu.signOut')}
            </button>
          </div>
        </motion.div>
      )}
    </AnimatePresence>
  )
}
