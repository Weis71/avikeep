import { useState, useMemo, useRef, useEffect, useCallback, Suspense, lazy } from 'react'
import { motion, AnimatePresence } from 'framer-motion'
import {
  ArrowLeft, User, Shield, Database, Key, Bell, Palette, HelpCircle,
  Info, LogOut, Menu, X, ChevronRight, Globe, Clock, Search, SearchX,
} from 'lucide-react'
import { useNavigate, useSearchParams } from 'react-router-dom'
import { useAuth } from '../context/AuthContext'
import { useLanguage } from '../context/LanguageContext'
import type { TranslationKey } from '../i18n'
import BrandSpinner from '../components/BrandSpinner'
import ErrorBoundary from '../components/ErrorBoundary'
import { Button, IconButton } from '../components/ui'
import { useStableScrollbarGutter } from '../hooks/useStableScrollbarGutter'

// Only one tab is ever mounted at a time, so each is loaded when it is opened.
const ProfileTab = lazy(() => import('../components/settings/ProfileTab'))
const SecurityTab = lazy(() => import('../components/settings/SecurityTab'))
const PrivacyTab = lazy(() => import('../components/settings/PrivacyTab'))
const EncryptionTab = lazy(() => import('../components/settings/EncryptionTab'))
const NotificationsTab = lazy(() => import('../components/settings/NotificationsTab'))
const LanguageTab = lazy(() => import('../components/settings/LanguageTab'))
const RegionTab = lazy(() => import('../components/settings/RegionTab'))
const AppearanceTab = lazy(() => import('../components/AppearanceTab'))
const HelpTab = lazy(() => import('../components/settings/HelpTab'))
const AboutTab = lazy(() => import('../components/settings/AboutTab'))

type SettingsSection =
  | 'profile'
  | 'security'
  | 'privacy'
  | 'encryption'
  | 'notifications'
  | 'language'
  | 'region'
  | 'appearance'
  | 'help'
  | 'about'

type SettingsGroup = 'account' | 'data' | 'preferences' | 'support'

interface NavItem {
  id: SettingsSection
  labelKey: TranslationKey
  /**
   * A translated, comma-separated blob of synonyms — see `settingsSearch.*` in
   * the locale files. It exists so search matches what people actually type
   * ("2fa", "dark mode", "timezone") rather than only the section's own name.
   */
  searchKey: TranslationKey
  icon: React.FC<{ className?: string }>
  group: SettingsGroup
}

const NAV_ITEMS: NavItem[] = [
  { id: 'profile',       labelKey: 'settingsNav.profile',       searchKey: 'settingsSearch.profile',       icon: User,       group: 'account' },
  { id: 'security',      labelKey: 'settingsNav.security',      searchKey: 'settingsSearch.security',      icon: Shield,     group: 'account' },
  { id: 'privacy',       labelKey: 'settingsNav.privacy',       searchKey: 'settingsSearch.privacy',       icon: Database,   group: 'data' },
  { id: 'encryption',    labelKey: 'settingsNav.encryption',    searchKey: 'settingsSearch.encryption',    icon: Key,        group: 'data' },
  { id: 'language',      labelKey: 'settings.language',         searchKey: 'settingsSearch.language',      icon: Globe,      group: 'preferences' },
  { id: 'region',        labelKey: 'settingsNav.region',        searchKey: 'settingsSearch.region',        icon: Clock,      group: 'preferences' },
  { id: 'notifications', labelKey: 'settingsNav.notifications', searchKey: 'settingsSearch.notifications', icon: Bell,       group: 'preferences' },
  { id: 'appearance',    labelKey: 'settingsNav.appearance',    searchKey: 'settingsSearch.appearance',    icon: Palette,    group: 'preferences' },
  { id: 'help',          labelKey: 'settingsNav.help',          searchKey: 'settingsSearch.help',          icon: HelpCircle, group: 'support' },
  { id: 'about',         labelKey: 'settingsNav.about',         searchKey: 'settingsSearch.about',         icon: Info,       group: 'support' },
]

const GROUPS: SettingsGroup[] = ['account', 'data', 'preferences', 'support']

const GROUP_LABEL_KEYS: Record<SettingsGroup, TranslationKey> = {
  account: 'settingsGroup.account',
  data: 'settingsGroup.data',
  preferences: 'settingsGroup.preferences',
  support: 'settingsGroup.support',
}

const SECTION_COMPONENTS: Record<SettingsSection, React.FC> = {
  profile: ProfileTab,
  security: SecurityTab,
  privacy: PrivacyTab,
  encryption: EncryptionTab,
  language: LanguageTab,
  region: RegionTab,
  notifications: NotificationsTab,
  appearance: AppearanceTab,
  help: HelpTab,
  about: AboutTab,
}

/**
 * Casefold and strip diacritics, so "region" finds "Région" and "sifirla"
 * finds "Sıfırla". Without it, search is quietly broken in most of the eight
 * shipped languages — the words are there, they just never match.
 */
function normalize(s: string): string {
  return s.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '')
}

export default function Settings() {
  useStableScrollbarGutter()
  const navigate = useNavigate()
  const { logout } = useAuth()
  const { t } = useLanguage()
  // The address says which section is open (`?section=security`), so a link to
  // one works from inside Settings too, and a reload stays where it was.
  const [searchParams, setSearchParams] = useSearchParams()
  const wanted = searchParams.get('section')
  const activeSection: SettingsSection = NAV_ITEMS.some((n) => n.id === wanted) ? (wanted as SettingsSection) : 'profile'
  const [mobileNavOpen, setMobileNavOpen] = useState(false)
  const [query, setQuery] = useState('')
  const [highlight, setHighlight] = useState(0)

  const desktopSearchRef = useRef<HTMLInputElement>(null)
  const mobileSearchRef = useRef<HTMLInputElement>(null)
  const drawerRef = useRef<HTMLDivElement>(null)
  const menuButtonRef = useRef<HTMLButtonElement>(null)

  const handleNavClick = useCallback((id: SettingsSection) => {
    setSearchParams({ section: id }, { replace: true })
    setMobileNavOpen(false)
  }, [setSearchParams])

  // Searches the translated label *and* the translated synonym blob, matching
  // every whitespace-separated token independently rather than the query as one
  // phrase — so "sombre mode" finds the same section as "mode sombre", and word
  // order stops mattering in languages that put the adjective the other way
  // round. `null` (rather than the full list) means "not searching", which is
  // what switches the nav between grouped and flat.
  const results = useMemo(() => {
    const tokens = normalize(query.trim()).split(/\s+/).filter(Boolean)
    if (tokens.length === 0) return null
    return NAV_ITEMS.filter((item) => {
      const haystack = `${normalize(t(item.labelKey))} ${normalize(t(item.searchKey))}`
      return tokens.every((tok) => haystack.includes(tok))
    })
  }, [query, t])

  const searching = results !== null

  // A stale highlight would point past the end of a shorter result list.
  useEffect(() => { setHighlight(0) }, [query])

  const onSearchKeyDown = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (e.key === 'Escape') {
      setQuery('')
      return
    }
    if (!results || results.length === 0) return
    if (e.key === 'ArrowDown') {
      e.preventDefault()
      setHighlight((i) => (i + 1) % results.length)
    } else if (e.key === 'ArrowUp') {
      e.preventDefault()
      setHighlight((i) => (i - 1 + results.length) % results.length)
    } else if (e.key === 'Enter') {
      e.preventDefault()
      handleNavClick(results[Math.min(highlight, results.length - 1)].id)
      e.currentTarget.blur()
    }
  }

  // Escape closes the drawer from anywhere inside it, and focus returns to the
  // trigger rather than being dumped at the top of the document.
  useEffect(() => {
    if (!mobileNavOpen) return
    const trigger = menuButtonRef.current
    drawerRef.current?.focus()
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setMobileNavOpen(false)
    }
    document.addEventListener('keydown', onKey)
    return () => {
      document.removeEventListener('keydown', onKey)
      trigger?.focus()
    }
  }, [mobileNavOpen])

  const ActiveComponent = SECTION_COMPONENTS[activeSection]
  const activeItem = NAV_ITEMS.find((n) => n.id === activeSection)

  /**
   * The desktop aside is `hidden md:block` — hidden by CSS but still mounted —
   * so the drawer's copy of the nav lives on the page at the same time. That
   * made the two `layoutId="settings-nav-active"` pills a single shared layout
   * animation, and framer would slide the highlight between the two navs.
   * Each instance now owns its own id.
   */
  const renderNav = (instance: 'desktop' | 'mobile') => {
    const pillId = `settings-nav-active-${instance}`
    const inputRef = instance === 'desktop' ? desktopSearchRef : mobileSearchRef

    const navButton = (item: NavItem, index: number) => {
      const active = activeSection === item.id
      const highlighted = searching && index === highlight
      return (
        <button
          key={item.id}
          type="button"
          onClick={() => handleNavClick(item.id)}
          onMouseEnter={() => searching && setHighlight(index)}
          aria-current={active ? 'page' : undefined}
          className={`relative flex w-full items-center gap-3 rounded-xl px-4 py-2.5 text-left text-sm font-medium
                      transition-colors duration-fast ease-out
                      focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--color-accent)] ${
            active
              ? ''
              : `text-[var(--text-secondary)] hover:text-[var(--text-primary)] ${
                  highlighted ? 'bg-surface-elevated text-[var(--text-primary)]' : 'hover:bg-surface-elevated'
                }`
          }`}
          // --color-accent-text, not --color-accent: with the default Ink accent
          // the latter is a mid zinc that read as greyed out (about 2.6:1) on
          // the dark theme, as if the open section were disabled.
          style={active ? { color: 'var(--color-accent-text)' } : undefined}
        >
          {active && (
            <motion.span
              layoutId={pillId}
              className="absolute inset-0 rounded-xl"
              style={{
                background: 'color-mix(in srgb, var(--color-accent) 10%, transparent)',
                border: '1px solid color-mix(in srgb, var(--color-accent) 20%, transparent)',
              }}
              transition={{ type: 'spring', stiffness: 400, damping: 30 }}
            />
          )}
          <item.icon className="relative h-4 w-4 shrink-0" />
          <span className="relative truncate">{t(item.labelKey)}</span>
        </button>
      )
    }

    return (
      <div className="space-y-4">
        <div className="relative" role="search">
          <Search
            className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-[var(--text-tertiary)]"
            aria-hidden="true"
          />
          <input
            ref={inputRef}
            type="text"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            onKeyDown={onSearchKeyDown}
            placeholder={t('settingsSearch.placeholder')}
            aria-label={t('settingsSearch.placeholder')}
            autoComplete="off"
            spellCheck={false}
            className="h-9 w-full rounded-lg border border-line bg-surface-elevated pl-9 pr-10 text-sm text-content
                       outline-none transition-colors duration-fast ease-out
                       placeholder:text-[var(--text-tertiary)]
                       focus:border-[var(--color-accent)]"
          />
          {query && (
            <IconButton
              size="sm"
              variant="ghost"
              label={t('settingsSearch.clear')}
              onClick={() => { setQuery(''); inputRef.current?.focus() }}
              className="absolute right-0.5 top-1/2 -translate-y-1/2"
            >
              <X className="h-3.5 w-3.5" />
            </IconButton>
          )}
        </div>

        {searching ? (
          results.length === 0 ? (
            <div className="px-2 py-10 text-center">
              <SearchX className="mx-auto h-6 w-6 text-[var(--text-tertiary)]" aria-hidden="true" />
              <p className="mt-2.5 text-sm font-medium text-[var(--text-primary)]">
                {t('settingsSearch.noResults')}
              </p>
              <p className="mt-1 text-xs leading-relaxed text-[var(--text-tertiary)]">
                {t('settingsSearch.noResultsHint')}
              </p>
            </div>
          ) : (
            <nav aria-label={t('settings.title')}>
              <p
                className="mb-2 px-4 text-2xs font-semibold uppercase tracking-wider text-[var(--text-tertiary)]"
                aria-live="polite"
              >
                {t('settingsSearch.resultCount', { count: results.length })}
              </p>
              <div className="space-y-0.5">{results.map(navButton)}</div>
            </nav>
          )
        ) : (
          <nav className="space-y-5" aria-label={t('settings.title')}>
            {GROUPS.map((group) => {
              const items = NAV_ITEMS.filter((n) => n.group === group)
              if (items.length === 0) return null
              return (
                <div key={group}>
                  <p className="mb-2 px-4 text-2xs font-semibold uppercase tracking-wider text-[var(--text-tertiary)]">
                    {t(GROUP_LABEL_KEYS[group])}
                  </p>
                  <div className="space-y-0.5">{items.map(navButton)}</div>
                </div>
              )
            })}
          </nav>
        )}
      </div>
    )
  }

  return (
    <div className="min-h-screen settings-surface">
      {/* No blur here — panels are transparent so the themed cosmic backdrop shows
          crisply behind them, and there is zero backdrop-filter (zero "carreau"). */}
      <header className="sticky top-0 z-30 flex h-14 items-center gap-1 border-b border-[var(--border-subtle)] bg-[var(--bg-base)]/80 px-4 sm:px-6">
        <Button
          variant="ghost"
          onClick={() => navigate('/')}
          aria-label={t('settings.backToCloud')}
          leadingIcon={<ArrowLeft className="h-4 w-4" />}
        >
          <span className="hidden sm:inline">{t('settings.backToCloud')}</span>
        </Button>

        {/* Mobile nav trigger doubles as the current-section label. */}
        <Button
          ref={menuButtonRef}
          variant="ghost"
          onClick={() => setMobileNavOpen(true)}
          aria-haspopup="dialog"
          aria-expanded={mobileNavOpen}
          leadingIcon={<Menu className="h-4 w-4" />}
          className="min-w-0 text-[var(--text-primary)] md:hidden"
        >
          {/* The breadcrumb below has the whole name. */}
          <span className="truncate">{activeItem ? t(activeItem.labelKey) : ''}</span>
        </Button>

        <h1 className="ml-5 hidden text-lg font-semibold text-[var(--text-primary)] md:block">
          {t('settings.title')}
        </h1>

        <Button
          variant="danger"
          size="sm"
          onClick={() => void logout()}
          aria-label={t('menu.signOut')}
          leadingIcon={<LogOut className="h-3.5 w-3.5" />}
          className="ml-auto"
        >
          <span className="hidden sm:inline">{t('menu.signOut')}</span>
        </Button>
      </header>

      <div className="relative z-10 mx-auto max-w-6xl p-4 sm:p-6">
        <div className="flex gap-6">
          {/* Desktop sidebar */}
          <aside className="sticky top-20 hidden w-60 shrink-0 self-start md:block">
            {renderNav('desktop')}
          </aside>

          {/* Content */}
          <main className="min-w-0 flex-1">
            {/* Mobile breadcrumb */}
            <div className="mb-4 flex items-center gap-1.5 text-xs text-[var(--text-tertiary)] md:hidden">
              <span>{t('settings.title')}</span>
              <ChevronRight className="h-3 w-3" aria-hidden="true" />
              <span className="text-[var(--text-primary)]">{activeItem ? t(activeItem.labelKey) : ''}</span>
            </div>

            <AnimatePresence mode="wait">
              <motion.div
                key={activeSection}
                initial={{ opacity: 0, y: 12 }}
                animate={{ opacity: 1, y: 0 }}
                exit={{ opacity: 0, y: -6 }}
                transition={{ type: 'spring', stiffness: 260, damping: 24, mass: 0.8 }}
              >
                {/* Per-section boundary: the nav stays usable if one tab
                    throws, and switching tabs clears the error. */}
                <ErrorBoundary label={`settings:${activeSection}`} resetKeys={[activeSection]}>
                  <Suspense fallback={<div className="flex items-center justify-center py-16"><BrandSpinner size={36} /></div>}>
                    <ActiveComponent />
                  </Suspense>
                </ErrorBoundary>
              </motion.div>
            </AnimatePresence>
          </main>
        </div>
      </div>

      {/* Mobile nav drawer */}
      <AnimatePresence>
        {mobileNavOpen && (
          <>
            <motion.div
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
              onClick={() => setMobileNavOpen(false)}
              className="fixed inset-0 z-40 bg-black/60 md:hidden"
            />
            <motion.div
              ref={drawerRef}
              tabIndex={-1}
              role="dialog"
              aria-modal="true"
              aria-label={t('settings.title')}
              initial={{ x: '-100%' }}
              animate={{ x: 0 }}
              exit={{ x: '-100%' }}
              transition={{ type: 'spring', stiffness: 350, damping: 35 }}
              className="fixed inset-y-0 left-0 z-50 w-72 overflow-y-auto border-r border-[var(--border-subtle)] bg-[var(--bg-base)] outline-none md:hidden"
            >
              <div className="flex items-center justify-between border-b border-[var(--border-subtle)] p-4">
                <h2 className="text-base font-semibold text-[var(--text-primary)]">{t('settings.title')}</h2>
                <IconButton size="sm" label={t('common.close')} onClick={() => setMobileNavOpen(false)}>
                  <X className="h-4 w-4" />
                </IconButton>
              </div>
              <div className="p-3">{renderNav('mobile')}</div>
            </motion.div>
          </>
        )}
      </AnimatePresence>
    </div>
  )
}
