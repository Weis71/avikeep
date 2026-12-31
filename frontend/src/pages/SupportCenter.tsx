import { Suspense, useEffect, type ComponentType } from 'react'
import { Link, Navigate, NavLink, Route, Routes, useLocation, useNavigate } from 'react-router-dom'
import { Activity, ArrowLeft, BookOpen, House } from 'lucide-react'
import { SupportIcon } from '../components/icons/AppIcons'
import { useLanguage } from '../context/LanguageContext'
import type { TranslationKey } from '../i18n'
import { cn } from '../components/ui'
import BrandSpinner from '../components/BrandSpinner'
import HomePage from '../components/support/HomePage'
import { HelpIndexPage, TopicPage } from '../components/support/HelpCenterPage'
import ArticlePage from '../components/support/ArticlePage'
import TroubleshooterPage from '../components/support/TroubleshooterPage'
import StatusPage from '../components/support/StatusPage'
import { rememberHelpOrigin } from '../components/support/hooks'
import { prefetchHelp } from '../components/support/useHelp'
import { useStableScrollbarGutter } from '../hooks/useStableScrollbarGutter'

interface Tab {
  to: string
  labelKey: TranslationKey
  icon: ComponentType<{ className?: string }>
  /** Extra path prefixes that belong to this tab (an article is part of Help). */
  also?: string[]
  end?: boolean
}

const TABS: Tab[] = [
  { to: '/support', labelKey: 'sc.nav.home', icon: House, end: true },
  { to: '/support/help', labelKey: 'sc.home.allArticles', icon: BookOpen, also: ['/support/articles', '/support/troubleshoot'] },
  { to: '/support/status', labelKey: 'sc.nav.status', icon: Activity },
]

function tabActive(tab: Tab, pathname: string) {
  const path = pathname.replace(/\/+$/, '') || '/'
  if (tab.end) return path === tab.to
  return [tab.to, ...(tab.also ?? [])].some((p) => path === p || path.startsWith(p + '/'))
}

/**
 * The Help Center: articles, guided troubleshooters and the live service
 * status, under one header. Each section is its own URL, so any of them can be
 * linked to, bookmarked or opened in a new tab.
 */
export default function SupportCenter() {
  useStableScrollbarGutter()
  const { t, currentLanguage } = useLanguage()
  const navigate = useNavigate()
  const location = useLocation()

  // Where Help was opened from, for the technical details a person can copy.
  useEffect(() => {
    rememberHelpOrigin((location.state as { from?: unknown } | null)?.from)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  // Help articles in the reader's language, fetched even on the page that
  // doesn't show them (Status), so opening an article later doesn't wait.
  useEffect(() => { prefetchHelp(currentLanguage) }, [currentLanguage])

  // A new section starts at the top, as a new page would.
  const section = location.pathname.split('/').slice(0, 3).join('/')
  useEffect(() => { window.scrollTo(0, 0) }, [location.pathname])

  useEffect(() => {
    const previous = document.title
    const tab = TABS.find((tb) => tabActive(tb, location.pathname))
    const part = tab && !tab.end ? t(tab.labelKey) : ''
    document.title = part ? `${part} · ${t('support.title')} · AVIkeep` : `${t('support.title')} · AVIkeep`
    return () => { document.title = previous }
  }, [section, location.pathname, t])

  return (
    <div className="flex min-h-screen flex-col bg-surface-base text-content">
      <header className="sticky top-0 z-30 border-b border-line-subtle" style={{ background: 'color-mix(in srgb, var(--bg-base) 94%, transparent)', backdropFilter: 'saturate(1.4) blur(10px)' }}>
        <div className="mx-auto flex h-16 max-w-7xl items-center gap-3 px-4 sm:px-6">
          <button
            type="button"
            onClick={() => navigate('/')}
            aria-label={t('sc.nav.backToApp')}
            title={t('sc.nav.backToApp')}
            className="shrink-0 rounded-xl p-2 text-content-secondary transition-colors hover:bg-surface-elevated hover:text-content"
          >
            <ArrowLeft className="h-5 w-5" />
          </button>
          <span className="h-6 w-px shrink-0 bg-line" aria-hidden />
          <Link to="/support" className="flex min-w-0 shrink-0 items-center gap-2.5 rounded-xl focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[color:var(--color-accent)]">
            <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-[color:var(--btn-primary-bg)] text-[color:var(--btn-primary-fg)]">
              <SupportIcon className="h-5 w-5" />
            </span>
            <span className="truncate text-base font-semibold tracking-[-0.01em]">{t('support.title')}</span>
          </Link>

          <nav className="ml-6 hidden items-center gap-1 md:flex" aria-label={t('support.title')}>
            {TABS.map((tab) => <TabLink key={tab.to} tab={tab} active={tabActive(tab, location.pathname)} />)}
          </nav>
        </div>

        {/* Phones: the sections get their own scrollable row. */}
        <nav className="sc-tabs mx-auto flex max-w-7xl items-center gap-1 overflow-x-auto px-3 pb-2 md:hidden" aria-label={t('support.title')}>
          {TABS.map((tab) => <TabLink key={tab.to} tab={tab} active={tabActive(tab, location.pathname)} />)}
        </nav>
      </header>

      <div className="flex flex-1 flex-col">
        {/* Pages that show help articles wait here, under the header, for the
            reader's language to load (components/support/useHelp.ts). */}
        <Suspense fallback={<HelpLoading />}>
          <Routes>
            <Route index element={<HomePage />} />
            <Route path="help" element={<HelpIndexPage />} />
            <Route path="help/:topic" element={<TopicPage />} />
            <Route path="articles/:id" element={<ArticlePage />} />
            <Route path="troubleshoot/:id" element={<TroubleshooterPage />} />
            <Route path="status" element={<StatusPage />} />
            <Route path="*" element={<Navigate to="/support" replace />} />
          </Routes>
        </Suspense>
      </div>

      <footer className="border-t border-line-subtle">
        <div className="mx-auto flex max-w-7xl flex-wrap items-center gap-x-5 gap-y-2 px-4 py-6 text-xs text-content-tertiary sm:px-6">
          <span className="flex items-center gap-2">
            <SupportIcon className="h-3.5 w-3.5" />
            {t('sc.footer.tagline')}
          </span>
          <Link to="/support/status" className="ml-auto hover:text-content">{t('sc.nav.status')}</Link>
        </div>
      </footer>
    </div>
  )
}

/**
 * While a page waits for the help articles. A language loads in a moment, so
 * the spinner only fades in if the wait is long enough to notice.
 */
function HelpLoading() {
  return (
    <div className="flex flex-1 items-center justify-center py-24">
      <span className="opacity-0 animate-[fadeIn_0.2s_ease_0.3s_forwards]">
        <BrandSpinner size={32} />
      </span>
    </div>
  )
}

function TabLink({ tab, active }: { tab: Tab; active: boolean }) {
  const { t } = useLanguage()
  const Icon = tab.icon
  return (
    <NavLink
      to={tab.to}
      end={tab.end}
      aria-current={active ? 'page' : undefined}
      className={cn(
        'relative inline-flex shrink-0 items-center gap-1.5 whitespace-nowrap rounded-lg px-3 py-1.5 text-sm font-medium transition-colors duration-base focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[color:var(--color-accent)]',
        active ? 'bg-surface-selected text-content' : 'text-content-secondary hover:bg-surface-hover hover:text-content',
      )}
    >
      <Icon className="h-4 w-4" aria-hidden />
      {t(tab.labelKey)}
    </NavLink>
  )
}
