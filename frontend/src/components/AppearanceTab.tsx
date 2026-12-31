import { useState } from 'react'
import { motion, AnimatePresence } from 'framer-motion'
import {
  Check, Zap, ZapOff, RefreshCw,
  Sparkles, ChevronDown, Layers, Image, FileText, Music,
  Star, Upload, Search, Bell, Settings, FolderOpen,
  Sun, Moon, MoonStar, Monitor,
} from 'lucide-react'
import BrandMark from './BrandMark'
import SwirlIcon from './SwirlIcon'
import { useAppearance } from '../context/AppearanceContext'
import type {
  ThemeMode, AccentColor, UIDensity, FontSize, BorderRadius, AppearancePreset,
} from '../context/AppearanceContext'
import { useLanguage } from '../context/LanguageContext'
import type { TranslationKey } from '../i18n'

/**
 * AppearanceTab — the single "how does my app look and feel" home. One clean
 * page: display mode, accent color, quick presets, typography, shape,
 * density, a live preview, and a reset — no sub-navigation, no imagery, just
 * the settings that actually change something.
 *
 * "Selected" is drawn with the shared tokens (--btn-primary-*, --sel-*), not
 * the raw accent. With the default Ink accent the raw accent is a mid zinc,
 * and on the Dark and Midnight themes a picked card, its label and its check
 * read as grey on near-black (about 2.3:1), so nothing looked picked. The
 * tokens give the inverse look with Ink and the chosen colour otherwise.
 */

type IconType = React.FC<{ className?: string; style?: React.CSSProperties }>

export default function AppearanceTab() {
  const { animations, setAnimations } = useAppearance()
  const { t } = useLanguage()

  return (
    <motion.div
      initial={{ opacity: 0, y: 6 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: 0.25 }}
      className="max-w-[820px] space-y-6"
    >
      {/* ── Banner ─────────────────────────────────────────────────────────── */}
      <header className="glass-panel overflow-hidden p-6">
        <div
          className="absolute inset-0 pointer-events-none"
          style={{ background: 'radial-gradient(70% 130% at 88% -20%, color-mix(in srgb, var(--color-accent) 24%, transparent), transparent 60%)' }}
        />
        <div className="relative flex items-center gap-4">
          {/* The knot takes the tile's text colour (it was forced white, so
              it vanished into the white tile of the Dark themes). */}
          <span
            className="w-12 h-12 rounded-2xl flex items-center justify-center shrink-0 bg-[color:var(--btn-primary-bg)] text-[color:var(--btn-primary-fg)]"
          >
            <SwirlIcon className="w-7 h-7" />
          </span>
          <div className="min-w-0">
            <h2 className="text-xl font-bold leading-tight" style={{ color: 'var(--text-primary)' }}>{t('settingsNav.appearance')}</h2>
            <p className="text-sm mt-1" style={{ color: 'var(--text-tertiary)' }}>{t('appearance.subtitle')}</p>
          </div>
        </div>
      </header>

      {/* Remove-animations toggle */}
      <ToggleRow
        on={!animations}
        IconOn={ZapOff}
        IconOff={Zap}
        title={t('themes.removeAnimations')}
        desc={animations ? t('themes.removeAnimationsOff') : t('themes.removeAnimationsOn')}
        onClick={() => setAnimations(!animations)}
      />

      <ModeSection />
      <StyleSection />
    </motion.div>
  )
}

// ─── Shared building blocks ───────────────────────────────────────────────────

/** The border, fill and text of a picked option, from the shared tokens. */
const picked = (active: boolean) => ({
  border: active ? '2px solid var(--btn-primary-bg)' : '2px solid var(--border-default)',
  background: active ? 'var(--sel-bg)' : 'var(--bg-elevated)',
})

function ToggleRow({
  on, IconOn, IconOff, title, desc, onClick,
}: {
  on: boolean
  IconOn: IconType
  IconOff: IconType
  title: string
  desc: string
  onClick: () => void
}) {
  const Icon = on ? IconOn : IconOff
  return (
    <button type="button" onClick={onClick} aria-pressed={on} className="glass-panel w-full flex items-center gap-3.5 p-4 text-left">
      <span
        className="relative w-10 h-10 rounded-xl flex items-center justify-center shrink-0"
        style={{
          background: on ? 'var(--sel-bg)' : 'var(--bg-elevated)',
          color: on ? 'var(--sel-fg)' : 'var(--text-tertiary)',
        }}
      >
        <Icon className="w-5 h-5" />
      </span>
      <div className="relative min-w-0 flex-1">
        <p className="text-sm font-semibold" style={{ color: 'var(--text-primary)' }}>{title}</p>
        <p className="text-xs mt-0.5 leading-snug" style={{ color: 'var(--text-tertiary)' }}>{desc}</p>
      </div>
      <span
        className="relative inline-flex h-6 w-11 shrink-0 rounded-full transition-colors duration-base ease-out"
        style={{ backgroundColor: on ? 'var(--btn-primary-bg)' : 'var(--border-strong)' }}
      >
        {/* Driven by a transform transition, not framer-motion's `layout`.
            `layout` animates changes to the layout box, and a transform does
            not change the layout box, so the thumb used to jump instead of
            slide. Kept as a span (not the shared Switch) because this whole
            row is already a button and buttons cannot nest. The thumb takes
            the primary text colour when on, as the shared Switch does: on
            the white track of the Dark themes a white thumb disappeared. */}
        <span
          className="pointer-events-none inline-block h-5 w-5 mt-0.5 ml-0.5 rounded-full shadow-md transition-transform duration-base ease-in-out"
          style={{ transform: on ? 'translateX(20px)' : 'translateX(0)', backgroundColor: on ? 'var(--btn-primary-fg)' : '#ffffff' }}
        />
      </span>
    </button>
  )
}

function SectionCard({ children }: { children: React.ReactNode }) {
  return (
    <div
      className="rounded-xl p-5"
      style={{ background: 'var(--surface-glass-inner)', border: '1px solid var(--border-default)' }}
    >
      {children}
    </div>
  )
}

function SectionTitle({ title, desc }: { title: string; desc: string }) {
  return (
    <div className="mb-4">
      <h3 className="text-sm font-semibold uppercase tracking-wide" style={{ color: 'var(--text-primary)' }}>{title}</h3>
      <p className="text-xs mt-0.5" style={{ color: 'var(--text-tertiary)' }}>{desc}</p>
    </div>
  )
}

// ─── Display mode ─────────────────────────────────────────────────────────────
// A plain, professional mode picker — no photos, no per-theme imagery. Each
// card is painted purely from real hex values so it always matches exactly
// what selecting it will look like.

const MODES: { id: ThemeMode; label: TranslationKey; desc: TranslationKey; icon: IconType; bg: string; surface: string }[] = [
  { id: 'light',    label: 'profile.theme.light',    desc: 'appearance.mode.light.desc',    icon: Sun,      bg: '#f6f6f7', surface: '#ffffff' },
  { id: 'dark',     label: 'profile.theme.dark',     desc: 'appearance.mode.dark.desc',     icon: Moon,     bg: '#09090b', surface: '#17171b' },
  { id: 'midnight', label: 'profile.theme.midnight', desc: 'appearance.mode.midnight.desc', icon: MoonStar, bg: '#000000', surface: '#111113' },
  { id: 'system',   label: 'profile.theme.system',   desc: 'appearance.mode.system.desc',   icon: Monitor,  bg: 'linear-gradient(135deg, #f6f6f7 50%, #09090b 50%)', surface: '#17171b' },
]

function ModeSection() {
  const { theme, setTheme } = useAppearance()
  const { t } = useLanguage()

  return (
    <SectionCard>
      <SectionTitle title={t('appearance.mode.title')} desc={t('appearance.mode.desc')} />
      <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
        {MODES.map((m, i) => {
          const active = theme === m.id
          return (
            <motion.button
              key={m.id}
              type="button"
              initial={{ opacity: 0, y: 8 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ delay: i * 0.03, duration: 0.25 }}
              onClick={() => setTheme(m.id)}
              aria-pressed={active}
              className="text-left rounded-xl overflow-hidden transition"
              style={{ border: active ? '2px solid var(--btn-primary-bg)' : '2px solid var(--border-default)' }}
            >
              <div className="relative h-16" style={{ background: m.bg }}>
                <div className="absolute inset-x-2 top-2 h-2 rounded-full" style={{ background: m.surface, opacity: 0.9 }} />
                <div className="absolute inset-x-2 bottom-2 flex gap-1">
                  <div className="h-1.5 w-1.5 rounded-full" style={{ background: 'var(--color-accent)' }} />
                  <div className="h-1.5 flex-1 rounded-full" style={{ background: m.surface, opacity: 0.6 }} />
                </div>
                {active && (
                  <span
                    className="absolute top-1.5 right-1.5 w-4 h-4 rounded-full flex items-center justify-center shadow-sm"
                    style={{ background: 'var(--btn-primary-bg)', color: 'var(--btn-primary-fg)' }}
                  >
                    <Check className="w-2.5 h-2.5" strokeWidth={3} />
                  </span>
                )}
              </div>
              <div className="px-2.5 py-2" style={{ background: active ? 'var(--sel-bg)' : 'var(--bg-elevated)' }}>
                <div className="flex items-center gap-1.5">
                  <m.icon className="w-3.5 h-3.5" style={{ color: active ? 'var(--sel-fg)' : 'var(--text-tertiary)' }} />
                  <span className="text-xs font-semibold" style={{ color: active ? 'var(--sel-fg)' : 'var(--text-primary)' }}>{t(m.label)}</span>
                </div>
                <p className="text-2xs mt-0.5 truncate" style={{ color: 'var(--text-tertiary)' }}>{t(m.desc)}</p>
              </div>
            </motion.button>
          )
        })}
      </div>
    </SectionCard>
  )
}

// ─── Style section (accent, presets, font size, radius, density) ─────────────

const ACCENTS: { id: AccentColor; hex: string }[] = [
  { id: 'ink', hex: '#52525b' },
  { id: 'blue', hex: '#3b82f6' },
  { id: 'cyan', hex: '#06b6d4' },
  { id: 'emerald', hex: 'var(--color-success)' },
  { id: 'violet', hex: '#8b5cf6' },
  { id: 'indigo', hex: '#6366f1' },
  { id: 'pink', hex: '#ec4899' },
  { id: 'rose', hex: '#f43f5e' },
  { id: 'orange', hex: '#ff6a1f' },
  { id: 'amber', hex: 'var(--color-warning)' },
]
const accentLabel = (id: AccentColor) => `appearance.accent.${id}` as TranslationKey

const FONT_SIZES: { id: FontSize; label: TranslationKey; sample: string }[] = [
  { id: 'small', label: 'appearance.font.small', sample: '13px' },
  { id: 'default', label: 'appearance.font.default', sample: '17px' },
  { id: 'large', label: 'appearance.font.large', sample: '21px' },
]

const RADII: { id: BorderRadius; label: TranslationKey; css: string }[] = [
  { id: 'sharp', label: 'appearance.radius.sharp', css: '2px' },
  { id: 'default', label: 'appearance.radius.default', css: '8px' },
  { id: 'rounded', label: 'appearance.radius.rounded', css: '16px' },
  { id: 'pill', label: 'appearance.radius.pill', css: '9999px' },
]

const THEME_LABEL: Record<ThemeMode, TranslationKey> = {
  light: 'profile.theme.light', dark: 'profile.theme.dark', midnight: 'profile.theme.midnight', system: 'profile.theme.system',
}

const PRESETS: (AppearancePreset & { label: TranslationKey; swatch: { bg: string; accent: string } })[] = [
  { name: 'Ink', label: 'appearance.preset.ink', theme: 'midnight', accent: 'ink', density: 'comfortable', fontSize: 'default', borderRadius: 'default', animations: true, swatch: { bg: '#000000', accent: '#71717a' } },
  { name: 'OLED Blue', label: 'appearance.preset.oledBlue', theme: 'midnight', accent: 'blue', density: 'comfortable', fontSize: 'default', borderRadius: 'default', animations: true, swatch: { bg: '#000000', accent: '#3b82f6' } },
  { name: 'Ember', label: 'appearance.preset.ember', theme: 'dark', accent: 'orange', density: 'comfortable', fontSize: 'default', borderRadius: 'default', animations: true, swatch: { bg: '#0b0b0d', accent: '#ff6a1f' } },
  { name: 'Cyberpunk', label: 'appearance.preset.cyberpunk', theme: 'midnight', accent: 'violet', density: 'comfortable', fontSize: 'default', borderRadius: 'sharp', animations: true, swatch: { bg: '#000000', accent: '#8b5cf6' } },
  { name: 'Neon Rose', label: 'appearance.preset.neonRose', theme: 'midnight', accent: 'pink', density: 'comfortable', fontSize: 'default', borderRadius: 'rounded', animations: true, swatch: { bg: '#000000', accent: '#ec4899' } },
  { name: 'Clean Light', label: 'appearance.preset.cleanLight', theme: 'light', accent: 'indigo', density: 'comfortable', fontSize: 'default', borderRadius: 'default', animations: true, swatch: { bg: '#f8fafc', accent: '#6366f1' } },
  { name: 'Compact Dev', label: 'appearance.preset.compactDev', theme: 'midnight', accent: 'cyan', density: 'compact', fontSize: 'small', borderRadius: 'sharp', animations: true, swatch: { bg: '#000000', accent: '#06b6d4' } },
]

/** "Midnight, Violet, Sharp": what a preset sets, in the interface language. */
function presetSummary(p: AppearancePreset, t: (k: TranslationKey) => string): string {
  const parts = [t(THEME_LABEL[p.theme]), t(accentLabel(p.accent))]
  if (p.density === 'compact') parts.push(t('appearance.density.compact'))
  else if (p.borderRadius !== 'default') parts.push(t(RADII.find((r) => r.id === p.borderRadius)!.label))
  return parts.join(', ')
}

function AppPreviewMockup() {
  const { t } = useLanguage()
  return (
    <div
      className="rounded-lg overflow-hidden"
      style={{ background: 'var(--bg-base)', border: '1px solid var(--border-default)', height: 220 }}
      aria-hidden="true"
    >
      <div className="flex h-full">
        <div className="w-[52px] shrink-0 flex flex-col items-center gap-2.5 py-3" style={{ background: 'var(--bg-surface)', borderRight: '1px solid var(--border-default)' }}>
          <BrandMark size={28} interactive={false} />
          <div className="w-5 h-5 rounded-md flex items-center justify-center" style={{ background: 'var(--bg-elevated)' }}>
            <FolderOpen className="w-3 h-3" style={{ color: 'var(--text-tertiary)' }} />
          </div>
          <div className="w-5 h-5 rounded-md flex items-center justify-center" style={{ background: 'var(--bg-elevated)' }}>
            <Star className="w-3 h-3" style={{ color: 'var(--text-tertiary)' }} />
          </div>
          <div className="w-5 h-5 rounded-md flex items-center justify-center" style={{ background: 'var(--bg-elevated)' }}>
            <Upload className="w-3 h-3" style={{ color: 'var(--text-tertiary)' }} />
          </div>
          <div className="mt-auto w-5 h-5 rounded-md flex items-center justify-center" style={{ background: 'var(--bg-elevated)' }}>
            <Settings className="w-3 h-3" style={{ color: 'var(--text-tertiary)' }} />
          </div>
        </div>

        <div className="flex-1 flex flex-col min-w-0">
          <div className="flex items-center gap-2 px-3 py-2" style={{ borderBottom: '1px solid var(--border-default)' }}>
            <div className="flex-1 min-w-0 flex items-center gap-1.5 px-2 py-1 rounded-md" style={{ background: 'var(--bg-elevated)' }}>
              <Search className="w-3 h-3 shrink-0" style={{ color: 'var(--text-muted)' }} />
              <span className="text-2xs truncate" style={{ color: 'var(--text-muted)' }}>{t('dashboard.searchPlaceholder')}</span>
            </div>
            <div className="w-5 h-5 rounded-md flex items-center justify-center" style={{ background: 'var(--bg-elevated)' }}>
              <Bell className="w-3 h-3" style={{ color: 'var(--text-tertiary)' }} />
            </div>
            <div className="w-5 h-5 rounded-full" style={{ background: 'var(--color-accent)', opacity: 0.8 }} />
          </div>

          <div className="flex items-center justify-between gap-2 px-3 py-2">
            <div className="flex min-w-0 items-center gap-1">
              <span className="text-2xs font-semibold truncate" style={{ color: 'var(--text-primary)' }}>{t('appearance.preview.myFiles')}</span>
              <span className="text-2xs" style={{ color: 'var(--text-muted)' }}>/</span>
              <span className="text-2xs truncate" style={{ color: 'var(--text-secondary)' }}>{t('appearance.preview.folder')}</span>
            </div>
            {/* The same colours as the real primary button. */}
            <div className="shrink-0 px-2 py-0.5 rounded text-2xs font-semibold" style={{ background: 'var(--btn-primary-bg)', color: 'var(--btn-primary-fg)' }}>
              {t('action.upload')}
            </div>
          </div>

          <div className="flex-1 px-3 pb-2 grid grid-cols-3 gap-1.5 content-start">
            {[
              { name: 'photo.jpg', Icon: Image, selected: true },
              { name: 'report.pdf', Icon: FileText, selected: false },
              { name: 'track.mp3', Icon: Music, selected: false },
              { name: 'design.fig', Icon: Layers, selected: false },
              { name: 'notes.md', Icon: FileText, selected: false },
              { name: 'data.csv', Icon: FileText, selected: false },
            ].map((f) => (
              <div
                key={f.name}
                className="flex flex-col items-center gap-1 p-1.5 rounded-md transition-colors"
                style={{
                  background: f.selected ? 'var(--sel-bg)' : 'transparent',
                  border: f.selected ? '1px solid var(--sel-border)' : '1px solid transparent',
                }}
              >
                <div
                  className="w-full aspect-[4/3] rounded flex items-center justify-center"
                  style={{ background: 'var(--bg-elevated)' }}
                >
                  <f.Icon className="w-3.5 h-3.5" style={{ color: f.selected ? 'var(--sel-fg)' : 'var(--text-muted)' }} />
                </div>
                <span className="text-2xs truncate w-full text-center" style={{ color: f.selected ? 'var(--sel-fg)' : 'var(--text-secondary)' }}>
                  {f.name}
                </span>
              </div>
            ))}
          </div>

          <div className="flex items-center gap-2 px-3 py-1.5" style={{ borderTop: '1px solid var(--border-default)' }}>
            <div className="h-1 flex-1 rounded-full overflow-hidden" style={{ background: 'var(--bg-elevated)' }}>
              <div className="h-full w-[38%] rounded-full" style={{ background: 'var(--btn-primary-bg)' }} />
            </div>
            <span className="text-2xs font-medium tabular-nums" style={{ color: 'var(--text-muted)' }}>3.8 / 10 GB</span>
          </div>
        </div>
      </div>
    </div>
  )
}

function StyleSection() {
  const {
    accentColor, density, fontSize, borderRadius,
    setAccentColor, setDensity, setFontSize, setBorderRadius,
    resetToDefault, applyPreset,
  } = useAppearance()
  const { t } = useLanguage()

  const [presetsOpen, setPresetsOpen] = useState(false)

  return (
    <div className="space-y-4">
      {/* ── Quick Presets ──────────────────────────────────────────────── */}
      <SectionCard>
        <button
          type="button"
          onClick={() => setPresetsOpen(!presetsOpen)}
          aria-expanded={presetsOpen}
          className="w-full flex items-center justify-between gap-3 group"
        >
          <div className="flex min-w-0 items-center gap-2.5">
            <Sparkles className="w-4 h-4 shrink-0" style={{ color: 'var(--color-accent-text)' }} />
            <div className="min-w-0 text-left">
              <p className="text-sm font-semibold" style={{ color: 'var(--text-primary)' }}>{t('appearance.presets.title')}</p>
              <p className="text-2xs" style={{ color: 'var(--text-tertiary)' }}>{t('appearance.presets.desc')}</p>
            </div>
          </div>
          <motion.div animate={{ rotate: presetsOpen ? 180 : 0 }} transition={{ duration: 0.2 }}>
            <ChevronDown className="w-4 h-4" style={{ color: 'var(--text-muted)' }} />
          </motion.div>
        </button>

        <AnimatePresence>
          {presetsOpen && (
            <motion.div
              initial={{ opacity: 0, height: 0 }}
              animate={{ opacity: 1, height: 'auto' }}
              exit={{ opacity: 0, height: 0 }}
              className="overflow-hidden"
            >
              <div className="grid grid-cols-1 min-[420px]:grid-cols-2 sm:grid-cols-3 gap-2 mt-4">
                {PRESETS.map((p) => (
                  <button
                    key={p.name}
                    type="button"
                    onClick={() => applyPreset(p)}
                    className="group/card flex items-start gap-2.5 p-3 rounded-lg text-left transition-colors border border-[color:var(--border-subtle)] hover:border-[color:var(--border-strong)]"
                    style={{ background: 'var(--bg-elevated)' }}
                  >
                    <div className="shrink-0 mt-0.5 w-8 h-8 rounded-md overflow-hidden relative" style={{ border: '1px solid var(--border-default)' }}>
                      <div className="absolute inset-0" style={{ background: p.swatch.bg }} />
                      <div className="absolute bottom-0 left-0 right-0 h-[3px]" style={{ background: p.swatch.accent }} />
                    </div>
                    <div className="min-w-0">
                      <p className="text-xs font-semibold truncate" style={{ color: 'var(--text-primary)' }}>{t(p.label)}</p>
                      <p className="text-2xs mt-0.5 truncate" style={{ color: 'var(--text-tertiary)' }}>{presetSummary(p, t)}</p>
                    </div>
                  </button>
                ))}
              </div>
            </motion.div>
          )}
        </AnimatePresence>
      </SectionCard>

      {/* ── Accent Color ──────────────────────────────────────────────── */}
      <SectionCard>
        <SectionTitle title={t('appearance.accent.title')} desc={t('appearance.accent.desc')} />

        <div className="flex flex-wrap gap-2" role="group" aria-label={t('appearance.accent.title')}>
          {ACCENTS.map((opt) => {
            const active = accentColor === opt.id
            const label = t(accentLabel(opt.id))
            return (
              <button
                key={opt.id}
                type="button"
                onClick={() => setAccentColor(opt.id)}
                title={label}
                aria-label={label}
                aria-pressed={active}
                className="relative w-9 h-9 rounded-full flex items-center justify-center transition-transform hover:scale-110 active:scale-95"
                style={{
                  backgroundColor: opt.hex,
                  // The ring is in the text colour, so the picked swatch shows
                  // on both themes (an Ink ring on Midnight was barely there).
                  boxShadow: active ? '0 0 0 2px var(--bg-surface), 0 0 0 4px var(--text-primary)' : 'none',
                }}
              >
                {active && (
                  <motion.div initial={{ scale: 0 }} animate={{ scale: 1 }} transition={{ type: 'spring', stiffness: 500, damping: 25 }}>
                    <Check className="w-4 h-4 text-white drop-shadow-sm" />
                  </motion.div>
                )}
              </button>
            )
          })}
        </div>
      </SectionCard>

      {/* ── Font Size & Border Radius (combined row) ──────────────────── */}
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
        <SectionCard>
          <SectionTitle title={t('appearance.font.title')} desc={t('appearance.font.desc')} />
          <div className="flex gap-2">
            {FONT_SIZES.map((opt) => {
              const active = fontSize === opt.id
              return (
                <button
                  key={opt.id}
                  type="button"
                  onClick={() => setFontSize(opt.id)}
                  aria-pressed={active}
                  className="flex-1 min-w-0 flex flex-col items-center gap-1 py-3 rounded-lg transition"
                  style={picked(active)}
                >
                  <span
                    className="font-bold leading-none"
                    style={{ fontSize: opt.sample, color: active ? 'var(--sel-fg)' : 'var(--text-primary)' }}
                    aria-hidden="true"
                  >
                    Aa
                  </span>
                  <span className="max-w-full truncate px-1 text-2xs font-medium" style={{ color: active ? 'var(--sel-fg)' : 'var(--text-tertiary)' }}>
                    {t(opt.label)}
                  </span>
                </button>
              )
            })}
          </div>
        </SectionCard>

        <SectionCard>
          <SectionTitle title={t('appearance.radius.title')} desc={t('appearance.radius.desc')} />
          <div className="flex gap-2">
            {RADII.map((opt) => {
              const active = borderRadius === opt.id
              return (
                <button
                  key={opt.id}
                  type="button"
                  onClick={() => setBorderRadius(opt.id)}
                  aria-pressed={active}
                  className="flex-1 min-w-0 flex flex-col items-center gap-1.5 py-3 rounded-lg transition"
                  style={picked(active)}
                >
                  <div
                    className="w-10 h-7 max-w-[80%]"
                    aria-hidden="true"
                    style={{
                      borderRadius: opt.css,
                      background: active ? 'var(--btn-primary-bg)' : 'var(--border-strong)',
                    }}
                  />
                  <span className="max-w-full truncate px-1 text-2xs font-medium" style={{ color: active ? 'var(--sel-fg)' : 'var(--text-tertiary)' }}>
                    {t(opt.label)}
                  </span>
                </button>
              )
            })}
          </div>
        </SectionCard>
      </div>

      {/* ── Density ─────────────────────────────────────────────────────── */}
      <SectionCard>
        {/* Wraps on a phone: side by side, the two options were cut off. */}
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex min-w-0 items-center gap-2.5">
            <Layers className="w-4 h-4 shrink-0" style={{ color: 'var(--color-accent-text)' }} />
            <div className="min-w-0">
              <p className="text-sm font-semibold" style={{ color: 'var(--text-primary)' }}>{t('appearance.density.title')}</p>
              <p className="text-2xs" style={{ color: 'var(--text-tertiary)' }}>
                {density === 'comfortable' ? t('appearance.density.comfortable.desc') : t('appearance.density.compact.desc')}
              </p>
            </div>
          </div>
          <div className="flex shrink-0 rounded-lg overflow-hidden" role="group" aria-label={t('appearance.density.title')} style={{ border: '1px solid var(--border-default)' }}>
            {(['comfortable', 'compact'] as UIDensity[]).map((d) => (
              <button
                key={d}
                type="button"
                onClick={() => setDensity(d)}
                aria-pressed={density === d}
                className="px-3 py-1.5 text-2xs font-medium transition-colors"
                style={{
                  background: density === d ? 'var(--btn-primary-bg)' : 'var(--bg-elevated)',
                  color: density === d ? 'var(--btn-primary-fg)' : 'var(--text-secondary)',
                }}
              >
                {t(d === 'comfortable' ? 'appearance.density.comfortable' : 'appearance.density.compact')}
              </button>
            ))}
          </div>
        </div>
      </SectionCard>

      {/* ── Live Preview ──────────────────────────────────────────────── */}
      <SectionCard>
        <SectionTitle title={t('appearance.preview.title')} desc={t('appearance.preview.desc')} />
        <AppPreviewMockup />
      </SectionCard>

      {/* ── Reset ─────────────────────────────────────────────────────── */}
      <div
        className="rounded-xl px-5 py-3.5 flex flex-wrap items-center justify-between gap-3"
        style={{ background: 'var(--surface-glass-inner)', border: '1px solid var(--border-default)' }}
      >
        <div className="min-w-0">
          <p className="text-xs font-medium" style={{ color: 'var(--text-secondary)' }}>{t('appearance.reset.title')}</p>
          <p className="text-2xs mt-0.5" style={{ color: 'var(--text-muted)' }}>
            {t('appearance.reset.desc', { theme: t('profile.theme.midnight'), accent: t('appearance.accent.ink') })}
          </p>
        </div>
        <button
          type="button"
          onClick={resetToDefault}
          className="flex shrink-0 items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-md transition-colors border border-[color:var(--border-default)] hover:border-[color:var(--border-strong)]"
          style={{ background: 'var(--bg-elevated)', color: 'var(--text-secondary)' }}
        >
          <RefreshCw className="w-3 h-3" />
          {t('appearance.reset.action')}
        </button>
      </div>
    </div>
  )
}
