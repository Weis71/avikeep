import { motion, useReducedMotion } from 'framer-motion'
import { FileSpreadsheet, KeyRound, Lock, ScrollText, Shield, ShieldCheck, Timer } from 'lucide-react'
import { useLanguage } from '../../context/LanguageContext'
import { PublicHeader } from '../PublicFrame'
import { ACCENT_TEXT, FOCUS_RING, HAIRLINE, INK, INK_DIM, INK_FAINT } from './authStyles'

const EASE_OUT: [number, number, number, number] = [0.16, 1, 0.3, 1]

/**
 * A made-up file in a confidential space, shown the way it is kept: readable for
 * its members, and on the server its name and its contents, both sealed. It
 * illustrates a claim of the column, and says so ("Example"). The sealed text
 * has the real shape ("2." and base64) but is not any real file's.
 */
function SealedPreview() {
  const { t } = useLanguage()
  return (
    <div
      role="img"
      aria-label={t('login.sealedAlt')}
      className="mt-10 max-w-[420px] rounded-2xl p-4"
      style={{ background: 'var(--bg-surface)', border: `1px solid ${HAIRLINE}`, boxShadow: 'var(--shadow-sm)' }}
    >
      <div aria-hidden className="space-y-3">
        <div className="flex items-center justify-between">
          <span className="text-2xs font-semibold uppercase tracking-wider" style={{ color: INK_FAINT }}>{t('login.sealedDevice')}</span>
          <span className="text-2xs" style={{ color: INK_FAINT }}>{t('login.sealedExample')}</span>
        </div>
        <div className="flex items-center gap-3 rounded-xl px-3 py-2.5" style={{ background: 'var(--bg-elevated)' }}>
          <FileSpreadsheet className="h-4 w-4 shrink-0" style={{ color: INK_DIM }} />
          <span className="min-w-0 flex-1 truncate text-[13px]" style={{ color: INK }}>Salaries-2026.xlsx</span>
        </div>
        <div className="flex items-center gap-2.5 pl-3">
          <span className="grid h-6 w-6 place-items-center rounded-full" style={{ background: 'color-mix(in srgb, var(--color-accent) 14%, transparent)', color: ACCENT_TEXT }}>
            <Lock className="h-3 w-3" />
          </span>
          <span className="text-2xs" style={{ color: INK_DIM }}>{t('login.sealedNote')}</span>
        </div>
        <div className="flex items-center justify-between">
          <span className="text-2xs font-semibold uppercase tracking-wider" style={{ color: INK_FAINT }}>{t('login.sealedServer')}</span>
        </div>
        <div className="flex items-center gap-3 rounded-xl px-3 py-2.5" style={{ background: 'var(--bg-elevated)' }}>
          <Shield className="h-4 w-4 shrink-0" style={{ color: INK_FAINT }} />
          <span className="min-w-0 flex-1">
            <span className="block truncate font-mono text-[12px] tracking-tight" style={{ color: INK_FAINT }}>2.AQABq7JdX0nT3p8LwY5v…c9ZkE=</span>
            <span className="block truncate font-mono text-[12px] tracking-tight" style={{ color: INK_FAINT }}>9d 4e 1c a7 50 f3 88 2b 6e…</span>
          </span>
        </div>
      </div>
    </div>
  )
}

/** The left column on a wide screen: what is protected, and how. Only what is
 *  true of both kinds of storage, the standard one and the confidential one. */
function SidePanel() {
  const { t } = useLanguage()
  const reduce = useReducedMotion()
  const points = [
    { icon: KeyRound, text: t('login.side.point1') },
    { icon: Lock, text: t('login.side.point2') },
    { icon: ScrollText, text: t('login.side.point3') },
  ]
  const settle = (delay: number, y = 10) => ({
    initial: reduce ? undefined : { opacity: 0, y },
    animate: reduce ? undefined : { opacity: 1, y: 0 },
    transition: { duration: 0.5, delay, ease: EASE_OUT },
  })
  return (
    <div className="max-w-[430px]">
      <motion.h2 {...settle(0)} className="text-[38px] font-semibold leading-[1.08] tracking-[-0.032em]" style={{ color: INK }}>
        {t('login.side.headline')}
      </motion.h2>
      <motion.p {...settle(0.08)} className="mt-4 max-w-[40ch] text-[15px] leading-[1.65]" style={{ color: INK_DIM }}>
        {t('login.side.lead')}
      </motion.p>
      <ul className="mt-8 space-y-3.5">
        {points.map((p, i) => (
          <motion.li key={p.text} {...settle(0.16 + i * 0.08, 8)} className="flex items-start gap-3">
            <span
              className="mt-px flex h-7 w-7 shrink-0 items-center justify-center rounded-lg"
              style={{ background: 'color-mix(in srgb, var(--color-accent) 12%, transparent)', color: ACCENT_TEXT }}
            >
              <p.icon className="h-3.5 w-3.5" aria-hidden />
            </span>
            <span className="pt-1 text-[13.5px] leading-[1.55]" style={{ color: INK_DIM }}>{p.text}</span>
          </motion.li>
        ))}
      </ul>
      <motion.div {...settle(0.42, 12)}>
        <SealedPreview />
      </motion.div>
    </div>
  )
}

/** What the page claims, in two quiet lines, then the licence. */
function TrustFooter() {
  const { t } = useLanguage()
  return (
    <motion.div
      initial={{ opacity: 0, y: 10 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: 0.6, delay: 0.3, ease: EASE_OUT }}
      className="mt-7 flex flex-col items-center gap-2.5 text-center"
    >
      <ul className="flex flex-col items-center gap-1.5 text-2xs" style={{ color: INK_FAINT }}>
        <li className="inline-flex items-start gap-1.5">
          <ShieldCheck className="mt-px h-3.5 w-3.5 shrink-0" style={{ color: ACCENT_TEXT }} aria-hidden />
          <span>{t('login.securityFooter')}</span>
        </li>
        {/* What the server does: a limit on requests, and a lock after ten
            failures, for each address and each account. */}
        <li className="inline-flex items-start gap-1.5">
          <Timer className="mt-px h-3.5 w-3.5 shrink-0" aria-hidden />
          <span>{t('login.protection')}</span>
        </li>
      </ul>
      <p className="text-[10.5px]" style={{ color: 'var(--text-tertiary)' }}>
        <a href="/licenses.txt" target="_blank" rel="noopener noreferrer" className={`rounded transition-colors hover:text-content ${FOCUS_RING}`}>
          {t('about.copyright', { year: new Date().getFullYear() })}
        </a>
      </p>
    </motion.div>
  )
}

/**
 * The page frame: brand and page controls on one header row, the side column on
 * a wide screen, the card on the right, the footer under it.
 *
 * The two columns start at the same top edge and the side column sticks, so it
 * does not drift down the page as the card grows (a code field, a lockout
 * notice). Below `lg` it is dropped rather than stacked above the form: on a
 * phone nobody should scroll past an introduction to reach a password field.
 */
export default function AuthShell({ glow, children }: { glow: boolean; children: React.ReactNode }) {
  return (
    <div className="relative flex min-h-screen flex-col overflow-x-clip px-5 py-5 sm:py-6" style={{ background: 'var(--bg-base, #000)' }}>
      <div
        aria-hidden
        className="pointer-events-none absolute inset-0"
        style={{ background: 'radial-gradient(120% 90% at 50% -10%, color-mix(in srgb, var(--color-accent) 7%, transparent) 0%, transparent 60%)' }}
      />
      <PublicHeader glow={glow} />

      <main className="relative z-[5] flex flex-1 py-8 sm:py-10">
        <div className="mx-auto my-auto grid w-full max-w-[1120px] items-start gap-16 lg:grid-cols-[minmax(0,1fr)_440px] lg:gap-24">
          <motion.aside
            initial={{ opacity: 0, x: -12 }}
            animate={{ opacity: 1, x: 0 }}
            transition={{ duration: 0.55, ease: EASE_OUT }}
            className="hidden lg:sticky lg:top-10 lg:block lg:pt-6"
          >
            <SidePanel />
          </motion.aside>

          <div className="mx-auto w-full max-w-[440px] lg:mx-0">
            <motion.div
              initial={{ opacity: 0, y: 16 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ duration: 0.5, ease: EASE_OUT }}
              className="relative overflow-hidden rounded-2xl border border-line bg-surface shadow-lg"
            >
              <div className="px-6 py-8 sm:px-9 sm:py-9">{children}</div>
            </motion.div>
            <TrustFooter />
          </div>
        </div>
      </main>
    </div>
  )
}
