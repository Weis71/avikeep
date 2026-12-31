import { useEffect, useRef, useState, type ReactNode } from 'react'
import { motion, AnimatePresence } from 'framer-motion'
import { Check, ChevronDown, Globe, type LucideIcon } from 'lucide-react'
import { useLanguage } from '../context/LanguageContext'
import { useToast } from '../context/ToastContext'
import { SUPPORTED_LANGUAGES, type Language } from '../i18n'
import { ACCENT_TEXT, FOCUS_RING, HAIRLINE, INK, INK_DIM } from './auth/authStyles'
import { supportsFlagEmoji } from './auth/locale'
import BrandMark from './BrandMark'
import { ThemeSwitch } from './ui/ThemeSwitch'

const EASE_OUT: [number, number, number, number] = [0.16, 1, 0.3, 1]

// What the pages have in common that open without an account: signing in, a
// public link, an invitation, an address that does not exist.

/** The AVIkeep lockup: mark, wordmark, BETA pill. */
export function BrandLockup({ glow = false }: { glow?: boolean }) {
  return (
    <div className="flex items-center gap-2.5">
      <motion.div
        initial={{ rotate: -8, scale: 0.85, opacity: 0 }}
        animate={{ rotate: 0, scale: 1, opacity: 1 }}
        transition={{ duration: 0.6, ease: EASE_OUT }}
        className="relative"
      >
        {/* One slow, single-tone breath behind the mark: the page's only idle
            motion, off when animations are disabled or reduced. */}
        {glow && (
          <motion.div
            aria-hidden
            className="pointer-events-none absolute inset-0 rounded-full"
            style={{ background: 'var(--color-accent)', filter: 'blur(14px)' }}
            animate={{ scale: [1, 1.35, 1], opacity: [0.2, 0.4, 0.2] }}
            transition={{ duration: 4, repeat: Infinity, ease: 'easeInOut' }}
          />
        )}
        <BrandMark size={36} />
      </motion.div>
      <span className="flex items-center gap-2">
        <span className="text-xl font-semibold tracking-tight" style={{ color: INK }}>AVIkeep</span>
        <span
          className="rounded-md px-1.5 py-0.5 text-2xs font-bold tracking-wider"
          style={{
            color: ACCENT_TEXT,
            background: 'color-mix(in srgb, var(--color-accent) 14%, transparent)',
            border: '1px solid color-mix(in srgb, var(--color-accent) 28%, transparent)',
          }}
        >
          BETA
        </span>
      </span>
    </div>
  )
}

/**
 * Language choice before signing in. Windows draws flag emoji as two letters,
 * so there the flag gives way to a globe rather than showing "GB".
 */
export function LanguageSwitcher() {
  const { currentLanguage, setLanguage, t } = useLanguage()
  const { showToast } = useToast()
  const [open, setOpen] = useState(false)
  const ref = useRef<HTMLDivElement>(null)
  const active = SUPPORTED_LANGUAGES.find((l) => l.code === currentLanguage) ?? SUPPORTED_LANGUAGES[0]
  const flags = supportsFlagEmoji()

  const choose = async (code: Language) => {
    setOpen(false)
    if (!(await setLanguage(code))) showToast(t('lang.failed'), 'error')
  }

  useEffect(() => {
    if (!open) return
    const onDown = (e: PointerEvent) => { if (ref.current && !ref.current.contains(e.target as Node)) setOpen(false) }
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') setOpen(false) }
    document.addEventListener('pointerdown', onDown)
    document.addEventListener('keydown', onKey)
    return () => {
      document.removeEventListener('pointerdown', onDown)
      document.removeEventListener('keydown', onKey)
    }
  }, [open])

  return (
    <div ref={ref} className="relative">
      <button
        type="button"
        onClick={() => setOpen((o) => !o)}
        aria-label={t('login.changeLanguage')}
        aria-haspopup="menu"
        aria-expanded={open}
        className={`flex h-9 items-center gap-1.5 rounded-xl px-3 text-xs font-medium transition-colors hover:bg-line-subtle ${FOCUS_RING}`}
        style={{ background: 'var(--bg-elevated)', border: `1px solid ${HAIRLINE}`, color: INK_DIM }}
      >
        {flags ? <span aria-hidden>{active.flag}</span> : <Globe className="h-3.5 w-3.5" aria-hidden />}
        <span>{active.nativeName}</span>
        <ChevronDown className="h-3 w-3 transition-transform" style={{ transform: open ? 'rotate(180deg)' : 'none' }} aria-hidden />
      </button>
      <AnimatePresence>
        {open && (
          <motion.div
            role="menu"
            initial={{ opacity: 0, y: -6, scale: 0.97 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={{ opacity: 0, y: -6, scale: 0.97 }}
            transition={{ duration: 0.15 }}
            className="absolute right-0 z-30 mt-2 w-48 overflow-hidden rounded-xl p-1"
            style={{ background: 'var(--bg-elevated)', border: '1px solid var(--border-strong)', boxShadow: 'var(--shadow-lg)' }}
          >
            {SUPPORTED_LANGUAGES.map((lang) => (
              <button
                key={lang.code}
                type="button"
                role="menuitemradio"
                aria-checked={lang.code === currentLanguage}
                onClick={() => void choose(lang.code)}
                className={`flex w-full items-center gap-2.5 rounded-lg px-3 py-2 text-sm transition-colors hover:bg-line-subtle ${FOCUS_RING}`}
                style={{
                  color: lang.code === currentLanguage ? INK : INK_DIM,
                  background: lang.code === currentLanguage ? 'color-mix(in srgb, var(--color-accent) 14%, transparent)' : undefined,
                }}
              >
                {flags && <span aria-hidden>{lang.flag}</span>}
                <span className="flex-1 text-left">{lang.nativeName}</span>
                {lang.code === currentLanguage && <Check className="h-3.5 w-3.5" style={{ color: ACCENT_TEXT }} aria-hidden />}
              </button>
            ))}
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  )
}

/** The page's one header row: whose software this is, light or dark, language. */
export function PublicHeader({ glow, className = '' }: { glow?: boolean; className?: string }) {
  return (
    <header className={`relative z-20 mx-auto flex w-full max-w-[1120px] shrink-0 items-center justify-between gap-3 ${className}`}>
      <BrandLockup glow={glow} />
      <div className="flex items-center gap-2">
        <ThemeSwitch />
        <LanguageSwitcher />
      </div>
    </header>
  )
}

/** A page of its own around whatever a visitor came for. */
export default function PublicFrame({ children, footer }: { children: ReactNode; footer?: ReactNode }) {
  return (
    <div className="flex min-h-screen flex-col px-5 py-5 sm:py-6">
      <PublicHeader />
      <main className="mx-auto flex w-full max-w-[1120px] flex-1 flex-col py-8 sm:py-10">{children}</main>
      {footer && <footer className="mx-auto max-w-xl text-center text-xs leading-relaxed text-content-tertiary">{footer}</footer>}
    </div>
  )
}

/** One thing to say, or to ask, in the middle of such a page. */
export function PublicCard({ icon: Icon, title, description, children, testId }: {
  icon: LucideIcon
  title: ReactNode
  description?: ReactNode
  children?: ReactNode
  testId?: string
}) {
  return (
    <section className="m-auto w-full max-w-md rounded-2xl border border-line bg-surface p-6 [box-shadow:var(--surface-highlight),var(--shadow-lg)] sm:p-8" data-testid={testId}>
      <span className="mb-4 grid h-10 w-10 place-items-center rounded-xl" style={{ background: 'color-mix(in srgb, var(--color-accent) 14%, transparent)', color: ACCENT_TEXT }}>
        <Icon className="h-5 w-5" aria-hidden />
      </span>
      <h1 className="text-xl font-semibold tracking-tight text-content">{title}</h1>
      {description && <p className="mt-2 text-sm leading-relaxed text-content-secondary">{description}</p>}
      {children && <div className="mt-6">{children}</div>}
    </section>
  )
}
