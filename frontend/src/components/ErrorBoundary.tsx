import { Component, useEffect, useMemo, useState, type ErrorInfo, type ReactNode } from 'react'
import {
  AlertTriangle, ArrowLeft, Check, ChevronRight, Copy, Loader2, RefreshCw, RotateCcw, ShieldCheck, WifiOff,
  type LucideIcon,
} from 'lucide-react'
import { useLanguage } from '../context/LanguageContext'
import type { TranslationKey } from '../i18n'
import { buildId, canReloadForUpdate, isChunkLoadError, reloadForUpdate } from '../utils/staleBuild'
import BrandMark from './BrandMark'
import { Button, cn } from './ui'

/**
 * ErrorBoundary — the difference between "one panel is broken" and "the app
 * vanished".
 *
 * React unmounts the entire tree when a render throws and nothing catches it,
 * which is how a single bad Intl argument once turned into a blank white page.
 * Any throw in a page or a panel now costs that page or panel, not the session.
 *
 * Two kinds of failure get two different answers:
 *
 *   A part of the app could not be LOADED (utils/staleBuild.ts). Almost always
 *   a tab that outlived an update asking for a file the new version replaced.
 *   "Try again" can never fix that (React keeps the failed import), so the tab
 *   reloads itself once, showing "Reloading AVIkeep" meanwhile, and offers a
 *   Reload button if that did not help or the browser is offline.
 *
 *   A part of the app THREW while rendering. "Try again" re-renders it; if it
 *   fails again straight away, Reload becomes the main action.
 *
 * The screen is translated and uses the design system, which the old card
 * avoided on purpose: a fallback that depends on more of the app can fail for
 * the same reason as what it catches. ScreenGuard keeps that guarantee. If the
 * screen itself throws, it is replaced by a plain card that uses nothing but
 * inline styles.
 */

type Variant = 'page' | 'panel'
type Mode = 'updating' | 'stale' | 'offline' | 'error'

interface Props {
  children: ReactNode
  /** Distinguishes boundaries in the console. */
  label?: string
  /** Rendered instead of the default screen when supplied. */
  fallback?: ReactNode
  /**
   * Changing any value here clears the error. Pass the active route or tab so
   * navigating away from a broken panel recovers without a reload.
   */
  resetKeys?: unknown[]
  /**
   * 'page' fills the screen: the route-level boundary in App.tsx, where nothing
   * else is left to look at. 'panel' (the default) sits inside a page that keeps
   * working around it: a Settings section, an Administration page.
   */
  variant?: Variant
}

interface State {
  error: Error | null
  /** A part of the app did not load and the tab is reloading to fix it. */
  updating: boolean
  /** When "Try again" was last pressed: a failure right after it is a repeat. */
  retriedAt: number
}

export default class ErrorBoundary extends Component<Props, State> {
  state: State = { error: null, updating: false, retriedAt: 0 }

  static getDerivedStateFromError(error: Error): Partial<State> {
    // Pure: only predicts whether a reload will happen. componentDidCatch does it.
    return { error, updating: isChunkLoadError(error) && canReloadForUpdate() }
  }

  componentDidCatch(error: Error, info: ErrorInfo) {
    // Kept as console.error rather than shipped anywhere: this app is
    // end-to-end encrypted and a component stack can name user content.
    console.error(`[ErrorBoundary${this.props.label ? `: ${this.props.label}` : ''}]`, error, info.componentStack)
    if (isChunkLoadError(error) && !reloadForUpdate() && this.state.updating) {
      this.setState({ updating: false })
    }
  }

  componentDidUpdate(prev: Props) {
    const a = prev.resetKeys
    const b = this.props.resetKeys
    if (!this.state.error || !a || !b) return
    if (a.length !== b.length || a.some((v, i) => v !== b[i])) {
      this.setState({ error: null, updating: false, retriedAt: 0 })
    }
  }

  private retry = () => this.setState({ error: null, updating: false, retriedAt: Date.now() })

  render() {
    const { error, updating, retriedAt } = this.state
    if (!error) return this.props.children
    if (this.props.fallback) return <>{this.props.fallback}</>
    return (
      <ScreenGuard>
        <ErrorScreen
          variant={this.props.variant ?? 'panel'}
          error={error}
          updating={updating}
          retriedAt={retriedAt}
          onRetry={this.retry}
        />
      </ScreenGuard>
    )
  }
}

// ── The screen ────────────────────────────────────────────────────────────────

const MODE: Record<Mode, { icon: LucideIcon; tone: string; spin?: boolean }> = {
  updating: { icon: Loader2, tone: 'var(--text-secondary)', spin: true },
  stale: { icon: RefreshCw, tone: 'var(--color-info)' },
  offline: { icon: WifiOff, tone: 'var(--color-warning)' },
  error: { icon: AlertTriangle, tone: 'var(--color-warning)' },
}

const COPY: Record<Variant, Record<Mode, [TranslationKey, TranslationKey]>> = {
  page: {
    updating: ['crash.updatingTitle', 'crash.updatingBody'],
    stale: ['crash.staleTitle', 'crash.staleBody'],
    offline: ['crash.offlineTitle', 'crash.offlineBody'],
    error: ['crash.pageTitle', 'crash.pageBody'],
  },
  panel: {
    updating: ['crash.updatingTitle', 'crash.updatingBody'],
    stale: ['crash.staleTitle', 'crash.staleBody'],
    offline: ['crash.offlineTitle', 'crash.offlineBody'],
    error: ['crash.panelTitle', 'crash.panelBody'],
  },
}

/** How long "Reloading AVIkeep" may show before the Reload button is offered instead. */
const RELOAD_PATIENCE_MS = 8000
/** A failure this soon after "Try again" is the same failure, not a new one. */
const REPEAT_WINDOW_MS = 5000

function ErrorScreen({ variant, error, updating, retriedAt, onRetry }: {
  variant: Variant
  error: Error
  updating: boolean
  retriedAt: number
  onRetry: () => void
}) {
  const { t } = useLanguage()
  const chunk = isChunkLoadError(error)
  const [at] = useState(() => new Date())
  const [failedAgain] = useState(() => retriedAt > 0 && Date.now() - retriedAt < REPEAT_WINDOW_MS)
  const [online, setOnline] = useState(() => typeof navigator === 'undefined' || navigator.onLine !== false)
  const [stalled, setStalled] = useState(false)

  useEffect(() => {
    const on = () => setOnline(true)
    const off = () => setOnline(false)
    window.addEventListener('online', on)
    window.addEventListener('offline', off)
    return () => {
      window.removeEventListener('online', on)
      window.removeEventListener('offline', off)
    }
  }, [])

  // The reload was cancelled (the browser's "Leave site?" question, asked for
  // unsaved work) or is taking far too long: offer the button rather than spin.
  useEffect(() => {
    if (!updating) return
    const id = window.setTimeout(() => setStalled(true), RELOAD_PATIENCE_MS)
    return () => window.clearTimeout(id)
  }, [updating])

  const mode: Mode = !chunk ? 'error' : updating && !stalled ? 'updating' : online ? 'stale' : 'offline'
  const { icon: Icon, tone, spin } = MODE[mode]
  const [titleKey, bodyKey] = COPY[variant][mode]
  const page = variant === 'page'
  const size = page ? 'md' : 'sm'
  const atHome = typeof window !== 'undefined' && window.location.pathname === '/'

  const reload = (
    <Button
      key="reload"
      size={size}
      variant={mode === 'error' && !failedAgain ? 'secondary' : 'primary'}
      onClick={() => window.location.reload()}
      leadingIcon={<RefreshCw className="h-4 w-4" aria-hidden />}
    >
      {t('crash.reload')}
    </Button>
  )
  const tryAgain = (
    <Button
      key="retry"
      size={size}
      variant={failedAgain ? 'secondary' : 'primary'}
      onClick={onRetry}
      leadingIcon={<RotateCcw className="h-4 w-4" aria-hidden />}
    >
      {t('crash.tryAgain')}
    </Button>
  )
  // Try again cannot load a file that failed to load, so it is offered for render errors only.
  const main = mode === 'updating' ? [] : mode !== 'error' ? [reload] : failedAgain ? [reload, tryAgain] : [tryAgain, reload]

  const actions = main.length > 0 && (
    <div className={cn('flex flex-wrap items-center gap-2', page ? 'mt-6' : 'mt-4')}>
      {main}
      {page && !atHome && (
        <Button
          size={size}
          variant="ghost"
          className="sm:ml-auto"
          // A full load of the home page: a clean start after a failure.
          onClick={() => window.location.assign('/')}
          leadingIcon={<ArrowLeft className="h-4 w-4" aria-hidden />}
        >
          {t('crash.home')}
        </Button>
      )}
    </div>
  )

  const tile = (
    <span
      className={cn('grid shrink-0 place-items-center', page ? 'h-11 w-11 rounded-xl' : 'h-9 w-9 rounded-lg')}
      style={{ background: `color-mix(in srgb, ${tone} 14%, transparent)`, color: tone }}
    >
      <Icon className={cn(page ? 'h-5 w-5' : 'h-4 w-4', spin && 'animate-spin')} aria-hidden />
    </span>
  )

  const live = mode === 'updating' ? { role: 'status', 'aria-live': 'polite' as const } : { role: 'alert' }
  const repeat = mode === 'error' && failedAgain && (
    <p className={cn('font-medium text-content', page ? 'mt-3 text-sm' : 'mt-2 text-xs')}>{t('crash.failedAgain')}</p>
  )

  if (page) {
    return (
      <div className="canvas-grid flex min-h-screen items-center justify-center px-4 py-12" data-error-screen={mode}>
        <div className="w-full max-w-md animate-slide-up">
          <div className="mb-7 flex items-center justify-center gap-2.5">
            <BrandMark size={28} interactive={false} />
            <span className="text-sm font-semibold tracking-tight text-content">AVIkeep</span>
          </div>
          <section
            {...live}
            className="rounded-2xl border border-line bg-surface p-6 [box-shadow:var(--surface-highlight),var(--shadow-lg)] sm:p-7"
          >
            {tile}
            <h1 className="mt-5 text-lg font-semibold leading-snug text-content">{t(titleKey)}</h1>
            <p className="mt-2 text-sm leading-relaxed text-content-secondary">{t(bodyKey)}</p>
            {repeat}
            {mode !== 'updating' && (
              <div className="mt-5 flex items-start gap-2.5 rounded-lg border border-line bg-surface-elevated px-3.5 py-3">
                <ShieldCheck className="mt-px h-4 w-4 shrink-0 text-success" aria-hidden />
                <p className="text-xs leading-relaxed text-content-secondary">{t('crash.safe')}</p>
              </div>
            )}
            {actions}
            {mode !== 'updating' && (
              <div className="mt-6 border-t border-[var(--hairline)] pt-4">
                <Details error={error} at={at} />
              </div>
            )}
          </section>
        </div>
      </div>
    )
  }

  return (
    <section
      {...live}
      data-error-screen={mode}
      className="mx-auto my-6 w-full max-w-xl animate-fade-in rounded-xl border border-line bg-surface p-5 [box-shadow:var(--surface-highlight),var(--shadow-sm)]"
    >
      <div className="flex items-start gap-3.5">
        {tile}
        <div className="min-w-0 flex-1">
          <h2 className="text-sm font-semibold text-content">{t(titleKey)}</h2>
          <p className="mt-1 text-sm leading-relaxed text-content-secondary">{t(bodyKey)}</p>
          {repeat}
          {mode !== 'updating' && (
            <p className="mt-3 flex items-start gap-1.5 text-xs leading-relaxed text-content-tertiary">
              <ShieldCheck className="mt-px h-3.5 w-3.5 shrink-0 text-success" aria-hidden />
              <span>{t('crash.safe')}</span>
            </p>
          )}
          {actions}
          {mode !== 'updating' && (
            <div className="mt-4 border-t border-[var(--hairline)] pt-3">
              <Details error={error} at={at} />
            </div>
          )}
        </div>
      </div>
    </section>
  )
}

/** The tokens in a share or invitation path stay out of a report someone may paste anywhere. */
function reportPath(path: string): string {
  return path.replace(/^\/(s|i|share)\/[^/]+/, '/$1/…')
}

function Details({ error, at }: { error: Error; at: Date }) {
  const { t } = useLanguage()
  const [copied, setCopied] = useState(false)
  const report = useMemo(() => {
    const build = buildId()
    return [
      `${error.name || 'Error'}: ${error.message || '(no message)'}`,
      `Page: ${reportPath(window.location.pathname)}`,
      `Time: ${at.toISOString()}`,
      build && `Build: ${build}`,
    ].filter(Boolean).join('\n')
  }, [error, at])

  useEffect(() => {
    if (!copied) return
    const id = window.setTimeout(() => setCopied(false), 2000)
    return () => window.clearTimeout(id)
  }, [copied])

  const copy = async () => {
    try {
      await navigator.clipboard.writeText(report)
      setCopied(true)
    } catch {
      /* clipboard refused: the text below stays selectable */
    }
  }

  return (
    <details className="group">
      <summary className="inline-flex cursor-pointer list-none items-center gap-1.5 rounded-sm text-xs font-medium text-content-tertiary transition-colors duration-fast hover:text-content-secondary [&::-webkit-details-marker]:hidden">
        <ChevronRight className="h-3.5 w-3.5 transition-transform duration-fast group-open:rotate-90" aria-hidden />
        {t('crash.details')}
      </summary>
      <div className="mt-3 space-y-2.5">
        <p className="text-xs text-content-tertiary">{t('crash.detailsHint')}</p>
        <pre className="max-h-40 select-all overflow-auto whitespace-pre-wrap break-words rounded-md border border-line bg-surface-elevated px-3 py-2.5 font-mono text-2xs leading-relaxed text-content-secondary">
          {report}
        </pre>
        <Button
          size="sm"
          variant="ghost"
          onClick={() => void copy()}
          leadingIcon={copied ? <Check className="h-3.5 w-3.5 text-success" aria-hidden /> : <Copy className="h-3.5 w-3.5" aria-hidden />}
        >
          {copied ? t('crash.copied') : t('crash.copy')}
        </Button>
      </div>
    </details>
  )
}

// ── The fallback for the fallback ─────────────────────────────────────────────

/**
 * If the screen above throws (a broken dictionary, a broken design-system
 * component), this card takes its place. It deliberately uses nothing but
 * inline styles and English, so it cannot fail for the same reason.
 */
class ScreenGuard extends Component<{ children: ReactNode }, { failed: boolean }> {
  state = { failed: false }

  static getDerivedStateFromError() {
    return { failed: true }
  }

  componentDidCatch(error: Error) {
    console.error('[ErrorBoundary] the error screen failed as well', error)
  }

  render() {
    if (!this.state.failed) return this.props.children
    return (
      <div
        role="alert"
        style={{
          margin: '48px auto',
          maxWidth: 420,
          border: '1px solid var(--border-subtle)',
          background: 'var(--bg-elevated)',
          borderRadius: 12,
          padding: 24,
          textAlign: 'center',
          color: 'var(--text-primary)',
        }}
      >
        <p style={{ fontSize: 14, fontWeight: 600 }}>Something went wrong</p>
        <p style={{ marginTop: 4, fontSize: 12, color: 'var(--text-tertiary)' }}>
          Your data is safe. Reload the page to continue.
        </p>
        <button
          type="button"
          onClick={() => window.location.reload()}
          style={{
            marginTop: 16,
            height: 36,
            padding: '0 14px',
            borderRadius: 8,
            border: '1px solid var(--border-subtle)',
            background: 'transparent',
            color: 'var(--text-primary)',
            fontSize: 13,
            fontWeight: 500,
            cursor: 'pointer',
          }}
        >
          Reload page
        </button>
      </div>
    )
  }
}
