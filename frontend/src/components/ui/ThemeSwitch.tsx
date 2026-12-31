import { motion, useReducedMotion } from 'framer-motion'
import { useTheme } from '../../context/AppearanceContext'
import { useLanguage } from '../../context/LanguageContext'
import { cn } from './cn'

/**
 * ThemeSwitch — the light/dark control.
 *
 * Replaces a bare icon button that hard-swapped a Sun for a Moon: there was no
 * transition, no sense of a control with two positions, and (because it only
 * had a `title`) a screen reader announced an unlabelled button whose state was
 * invisible. It also disagreed with itself on the Midnight theme, rendering the
 * "go dark" icon while the click went to light — fixed centrally in
 * AppearanceContext.toggleTheme, which this delegates to.
 *
 * The motion is deliberately restrained: one spring on the thumb, one crossfade
 * on the icons, one tint shift on the track. No glow pulses, no bouncing, no
 * colour cycling — it should read as a well-made physical switch, not an
 * effect. Everything collapses to an instant state change under
 * prefers-reduced-motion.
 */

const TRACK_W = 52
const TRACK_H = 28
const THUMB = 22
const PAD = (TRACK_H - THUMB) / 2
const TRAVEL = TRACK_W - THUMB - PAD * 2

export interface ThemeSwitchProps {
  className?: string
  /** Accessible name. Defaults to "Dark mode" in the interface language. */
  label?: string
  id?: string
}

export function ThemeSwitch({ className, label, id }: ThemeSwitchProps) {
  const { isDark, toggleTheme } = useTheme()
  const { t } = useLanguage()
  const reduce = useReducedMotion()

  // A single spring drives the thumb; the icons and track read off the same
  // boolean so nothing can desync mid-animation.
  const spring = reduce
    ? { duration: 0 }
    : { type: 'spring' as const, stiffness: 520, damping: 34, mass: 0.7 }

  return (
    <button
      id={id}
      type="button"
      role="switch"
      aria-checked={isDark}
      aria-label={label ?? t('theme.toggle')}
      title={isDark ? t('theme.toLight') : t('theme.toDark')}
      onClick={toggleTheme}
      className={cn(
        'relative inline-flex shrink-0 items-center rounded-full',
        'border transition-colors duration-base ease-out',
        'focus-visible:outline-none focus-visible:ring-2',
        'focus-visible:ring-[var(--color-accent)] focus-visible:ring-offset-2',
        'focus-visible:ring-offset-[var(--bg-base)]',
        isDark
          ? 'border-white/12 bg-[#141418]'
          : 'border-black/10 bg-[#e4e4e8]',
        className,
      )}
      style={{ width: TRACK_W, height: TRACK_H }}
    >
      {/* Night sky: two small stars, single-tone and localized. They exist to
          give the dark side somewhere to *be*, not to draw attention. */}
      <motion.span
        aria-hidden="true"
        className="pointer-events-none absolute inset-0 overflow-hidden rounded-full"
        initial={false}
        animate={{ opacity: isDark ? 1 : 0 }}
        transition={reduce ? { duration: 0 } : { duration: 0.28, ease: [0.22, 1, 0.36, 1] }}
      >
        <span className="absolute left-[9px] top-[8px] h-[2px] w-[2px] rounded-full bg-white/55" />
        <span className="absolute left-[16px] top-[16px] h-[1.5px] w-[1.5px] rounded-full bg-white/35" />
      </motion.span>

      {/* Thumb */}
      <motion.span
        className="relative z-10 flex items-center justify-center rounded-full"
        initial={false}
        animate={{ x: isDark ? TRAVEL : 0 }}
        transition={spring}
        style={{
          width: THUMB,
          height: THUMB,
          marginLeft: PAD,
          background: isDark
            ? 'linear-gradient(180deg,#f8fafc 0%,#cbd5e1 100%)'
            : 'linear-gradient(180deg,#ffffff 0%,#f1f5f9 100%)',
          boxShadow: isDark
            ? '0 1px 2px rgba(0,0,0,.55), 0 0 0 .5px rgba(255,255,255,.10)'
            : '0 1px 2px rgba(15,23,42,.20), 0 0 0 .5px rgba(15,23,42,.06)',
        }}
      >
        {/* Both glyphs are always mounted and crossfade in place. Swapping the
            element instead would restart layout on every toggle and make the
            icon pop rather than turn. */}
        <motion.svg
          aria-hidden="true"
          viewBox="0 0 24 24"
          className="absolute h-[13px] w-[13px]"
          initial={false}
          animate={{ opacity: isDark ? 0 : 1, rotate: isDark ? -75 : 0, scale: isDark ? 0.55 : 1 }}
          transition={reduce ? { duration: 0 } : { duration: 0.26, ease: [0.22, 1, 0.36, 1] }}
          fill="none"
          stroke="#f59e0b"
          strokeWidth={2.4}
          strokeLinecap="round"
        >
          <circle cx="12" cy="12" r="4.2" />
          <path d="M12 2.6v2.2M12 19.2v2.2M2.6 12h2.2M19.2 12h2.2M5.2 5.2l1.6 1.6M17.2 17.2l1.6 1.6M18.8 5.2l-1.6 1.6M6.8 17.2l-1.6 1.6" />
        </motion.svg>

        <motion.svg
          aria-hidden="true"
          viewBox="0 0 24 24"
          className="absolute h-[12px] w-[12px]"
          initial={false}
          animate={{ opacity: isDark ? 1 : 0, rotate: isDark ? 0 : 75, scale: isDark ? 1 : 0.55 }}
          transition={reduce ? { duration: 0 } : { duration: 0.26, ease: [0.22, 1, 0.36, 1] }}
          fill="#334155"
        >
          <path d="M20.2 14.6A8.6 8.6 0 0 1 9.4 3.8a8.6 8.6 0 1 0 10.8 10.8Z" />
        </motion.svg>
      </motion.span>
    </button>
  )
}
