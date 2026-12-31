import {
  createContext, useContext, useEffect, useState, useCallback, useMemo, useRef, ReactNode,
} from 'react'
import { MotionConfig } from 'framer-motion'

// ─── Types ──────────────────────────────────────────────────────────────────────

export type ThemeMode    = 'light' | 'dark' | 'midnight' | 'system'
export type AccentColor  = 'ink' | 'blue' | 'cyan' | 'emerald' | 'violet' | 'rose' | 'amber' | 'orange' | 'pink' | 'indigo'
export type UIDensity    = 'comfortable' | 'compact'
export type FontSize     = 'small' | 'default' | 'large'
export type BorderRadius = 'sharp' | 'default' | 'rounded' | 'pill'

export type ResolvedTheme = 'light' | 'dark' | 'midnight'

// ─── Accent palettes ────────────────────────────────────────────────────────────

export interface AccentPalette {
  accent: string
  accentLight: string
  accentDark: string
  accentShadow: string
  accentFrom: string
  accentTo: string
}

export const ACCENT_PALETTES: Record<AccentColor, AccentPalette> = {
  // Graphite/steel monochrome — matches the black-and-white brand mark.
  // Kept dark enough end-to-end that the app's universal white-on-accent
  // text convention (used on hundreds of buttons/badges) stays legible.
  ink: {
    accent: '#52525b', accentLight: '#a1a1aa', accentDark: '#27272a',
    accentShadow: 'rgba(82,82,91,0.25)', accentFrom: '#27272a', accentTo: '#71717a',
  },
  blue: {
    accent: '#3b82f6', accentLight: 'var(--color-info)', accentDark: '#1d4ed8',
    accentShadow: 'rgba(59,130,246,0.25)', accentFrom: '#2563eb', accentTo: '#06b6d4',
  },
  cyan: {
    accent: '#06b6d4', accentLight: '#22d3ee', accentDark: '#0891b2',
    accentShadow: 'rgba(6,182,212,0.25)', accentFrom: '#0891b2', accentTo: '#06b6d4',
  },
  emerald: {
    accent: 'var(--color-success)', accentLight: 'var(--color-success)', accentDark: '#047857',
    accentShadow: 'rgba(16,185,129,0.25)', accentFrom: '#059669', accentTo: 'var(--color-success)',
  },
  violet: {
    accent: '#8b5cf6', accentLight: '#a78bfa', accentDark: '#6d28d9',
    accentShadow: 'rgba(139,92,246,0.25)', accentFrom: '#7c3aed', accentTo: '#d946ef',
  },
  indigo: {
    accent: '#6366f1', accentLight: '#818cf8', accentDark: '#4338ca',
    accentShadow: 'rgba(99,102,241,0.25)', accentFrom: '#4f46e5', accentTo: '#6366f1',
  },
  pink: {
    accent: '#ec4899', accentLight: '#f472b6', accentDark: '#be185d',
    accentShadow: 'rgba(236,72,153,0.25)', accentFrom: '#db2777', accentTo: '#ec4899',
  },
  rose: {
    accent: '#f43f5e', accentLight: 'var(--color-danger)', accentDark: '#be123c',
    accentShadow: 'rgba(244,63,94,0.25)', accentFrom: '#e11d48', accentTo: '#f97316',
  },
  orange: {
    accent: '#ff6a1f', accentLight: '#ff9152', accentDark: '#c2410c',
    accentShadow: 'rgba(255,106,31,0.28)', accentFrom: '#ff8a3d', accentTo: '#e63e1c',
  },
  amber: {
    accent: 'var(--color-warning)', accentLight: 'var(--color-warning)', accentDark: '#b45309',
    accentShadow: 'rgba(245,158,11,0.25)', accentFrom: '#d97706', accentTo: 'var(--color-warning)',
  },
}

// ─── Font size & border radius maps ─────────────────────────────────────────────

const FONT_SIZE_MAP: Record<FontSize, string> = {
  small:   '14px',
  default: '16px',
  large:   '18px',
}

const BORDER_RADIUS_MAP: Record<BorderRadius, { sm: string; md: string; lg: string; xl: string; full: string }> = {
  sharp:   { sm: '2px',  md: '4px',  lg: '6px',  xl: '8px',  full: '8px'  },
  // Graphite defaults; keep in sync with --radius-* in index.css :root.
  default: { sm: '6px',  md: '10px', lg: '14px', xl: '18px', full: '9999px' },
  rounded: { sm: '8px',  md: '12px', lg: '20px', xl: '24px', full: '9999px' },
  pill:    { sm: '12px', md: '16px', lg: '24px', xl: '32px', full: '9999px' },
}

// ─── Storage ────────────────────────────────────────────────────────────────────

const LS = {
  THEME:      'avikeep-appearance-theme',
  ACCENT:     'avikeep-appearance-accent',
  ANIMATIONS: 'avikeep-appearance-animations',
  DENSITY:    'avikeep-appearance-density',
  FONT_SIZE:  'avikeep-appearance-font-size',
  RADIUS:     'avikeep-appearance-radius',
} as const

function readLS<T>(key: string, fallback: T): T {
  try {
    const raw = localStorage.getItem(key)
    if (raw === null) return fallback
    return JSON.parse(raw) as T
  } catch { return fallback }
}

function writeLS(key: string, value: unknown) {
  try { localStorage.setItem(key, JSON.stringify(value)) } catch { /* ignore */ }
}

// ─── System theme detection ─────────────────────────────────────────────────────

function getSystemTheme(): ResolvedTheme {
  return window.matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light'
}

function resolveTheme(theme: ThemeMode): ResolvedTheme {
  return theme === 'system' ? getSystemTheme() : theme
}

// ─── Init readers ───────────────────────────────────────────────────────────────

const VALID_THEMES: ThemeMode[]       = ['light', 'dark', 'midnight', 'system']
const VALID_ACCENTS: AccentColor[]    = ['ink', 'blue', 'cyan', 'emerald', 'violet', 'indigo', 'pink', 'rose', 'orange', 'amber']
const VALID_DENSITIES: UIDensity[]    = ['comfortable', 'compact']
const VALID_FONT_SIZES: FontSize[]    = ['small', 'default', 'large']
const VALID_RADII: BorderRadius[]     = ['sharp', 'default', 'rounded', 'pill']

function initTheme(): ThemeMode {
  const s = readLS<string>(LS.THEME, 'midnight')
  return VALID_THEMES.includes(s as ThemeMode) ? s as ThemeMode : 'midnight'
}
function initAccent(): AccentColor {
  const s = readLS<string>(LS.ACCENT, 'ink')
  return VALID_ACCENTS.includes(s as AccentColor) ? s as AccentColor : 'ink'
}
function initAnimations(): boolean { return readLS<boolean>(LS.ANIMATIONS, true) }
function initDensity(): UIDensity {
  const s = readLS<string>(LS.DENSITY, 'comfortable')
  return VALID_DENSITIES.includes(s as UIDensity) ? s as UIDensity : 'comfortable'
}
function initFontSize(): FontSize {
  const s = readLS<string>(LS.FONT_SIZE, 'default')
  return VALID_FONT_SIZES.includes(s as FontSize) ? s as FontSize : 'default'
}
function initRadius(): BorderRadius {
  const s = readLS<string>(LS.RADIUS, 'default')
  return VALID_RADII.includes(s as BorderRadius) ? s as BorderRadius : 'default'
}

// ─── Context ────────────────────────────────────────────────────────────────────

interface AppearanceContextValue {
  theme: ThemeMode
  resolvedTheme: ResolvedTheme
  accentColor: AccentColor
  animations: boolean
  density: UIDensity
  fontSize: FontSize
  borderRadius: BorderRadius

  setTheme: (t: ThemeMode) => void
  /** Flips between the light theme and the user's dark-family theme. */
  toggleTheme: () => void
  setAccentColor: (a: AccentColor) => void
  setAnimations: (enabled: boolean) => void
  setDensity: (d: UIDensity) => void
  setFontSize: (s: FontSize) => void
  setBorderRadius: (r: BorderRadius) => void
  resetToDefault: () => void
  applyPreset: (preset: AppearancePreset) => void

  accentPalette: AccentPalette
}

export interface AppearancePreset {
  name: string
  theme: ThemeMode
  accent: AccentColor
  density: UIDensity
  fontSize: FontSize
  borderRadius: BorderRadius
  animations: boolean
}

const AppearanceContext = createContext<AppearanceContextValue | undefined>(undefined)

// ─── DOM injection ──────────────────────────────────────────────────────────────

function applyThemeClassesNow(resolved: ResolvedTheme) {
  const html = document.documentElement
  html.setAttribute('data-theme', resolved)
  html.classList.toggle('dark', resolved === 'dark' || resolved === 'midnight')
  html.classList.toggle('light', resolved === 'light')
  html.classList.remove('theme-light', 'theme-dark', 'theme-midnight')
  html.classList.add(`theme-${resolved}`)
}

/** Structural shape of the View Transition object — not in every TS lib yet. */
interface ViewTransitionLike {
  updateCallbackDone?: Promise<void>
  ready?: Promise<void>
  finished?: Promise<void>
}

function applyThemeToDom(resolved: ResolvedTheme) {
  if (typeof document === 'undefined') return
  const doc = document as Document & {
    startViewTransition?: (cb: () => void) => ViewTransitionLike | undefined
  }
  if (doc.startViewTransition) {
    // One GPU-composited snapshot dissolve. See index.css for the measurements.
    const vt = doc.startViewTransition(() => applyThemeClassesNow(resolved))
    // A transition ABORTS whenever another one starts (rapid theme toggling) or
    // the tab is hidden mid-flight. Every one of its promises rejects then, and
    // the return value used to be thrown away — so each abort surfaced as an
    // unhandled rejection ("Transition was aborted because of invalid state")
    // in the console, burying real errors.
    //
    // `updateCallbackDone` gets the re-apply rather than an empty catch: an
    // abort raised BEFORE the update callback ran would otherwise leave the
    // theme un-swapped. Re-applying is safe because the swap is idempotent.
    vt?.updateCallbackDone?.catch(() => applyThemeClassesNow(resolved))
    vt?.ready?.catch(() => {})
    vt?.finished?.catch(() => {})
    return
  }
  // No View Transition support → swap straight away. The old fallback added a
  // `.theme-transitioning` class that forced an `!important` transition-duration
  // onto every element; that measured the SLOWEST of every option tried
  // (511–904 ms blocked vs 73–187 ms for a plain swap), so it is gone.
  applyThemeClassesNow(resolved)
}

function applyAccentToDom(accent: AccentColor) {
  const html = document.documentElement
  const palette = ACCENT_PALETTES[accent]
  html.style.setProperty('--color-accent', palette.accent)
  html.style.setProperty('--color-accent-light', palette.accentLight)
  html.style.setProperty('--color-accent-dark', palette.accentDark)
  html.style.setProperty('--color-accent-shadow', palette.accentShadow)
  html.style.setProperty('--accent-from', palette.accentFrom)
  html.style.setProperty('--accent-to', palette.accentTo)
  html.style.setProperty('--accent-hover-from', palette.accentDark)
  html.style.setProperty('--accent-hover-to', palette.accent)
  html.classList.remove(...VALID_ACCENTS.map(a => `accent-${a}`), 'accent-purple', 'accent-green', 'accent-red')
  html.classList.add(`accent-${accent}`)
}

function applyAnimationsToDom(enabled: boolean) {
  document.body.classList.toggle('no-animations', !enabled)
}

function applyDensityToDom(density: UIDensity) {
  document.documentElement.setAttribute('data-density', density)
  document.documentElement.classList.toggle('density-compact', density === 'compact')
  document.documentElement.classList.toggle('density-comfortable', density === 'comfortable')
}

function applyFontSizeToDom(size: FontSize) {
  document.documentElement.style.setProperty('--app-font-size', FONT_SIZE_MAP[size])
  document.documentElement.setAttribute('data-font-size', size)
}

function applyBorderRadiusToDom(radius: BorderRadius) {
  const map = BORDER_RADIUS_MAP[radius]
  const html = document.documentElement
  html.style.setProperty('--radius-sm', map.sm)
  html.style.setProperty('--radius-md', map.md)
  html.style.setProperty('--radius-lg', map.lg)
  html.style.setProperty('--radius-xl', map.xl)
  html.style.setProperty('--radius-full', map.full)
  html.setAttribute('data-radius', radius)
}

// ─── Provider ───────────────────────────────────────────────────────────────────

export function AppearanceProvider({ children }: { children: ReactNode }) {
  const [theme, setThemeState]             = useState<ThemeMode>(initTheme)
  const [accentColor, setAccentState]      = useState<AccentColor>(initAccent)
  const [animations, setAnimationsState]   = useState<boolean>(initAnimations)
  const [density, setDensityState]         = useState<UIDensity>(initDensity)
  const [fontSize, setFontSizeState]       = useState<FontSize>(initFontSize)
  const [borderRadius, setBorderRadiusState] = useState<BorderRadius>(initRadius)
  const [resolvedTheme, setResolvedTheme]  = useState<ResolvedTheme>(() => resolveTheme(initTheme()))

  useEffect(() => {
    const resolved = resolveTheme(theme)
    setResolvedTheme(resolved)
    applyThemeToDom(resolved)
    writeLS(LS.THEME, theme)
  }, [theme])

  useEffect(() => {
    if (theme !== 'system') return
    const mq = window.matchMedia('(prefers-color-scheme: dark)')
    const handler = () => { const r = resolveTheme('system'); setResolvedTheme(r); applyThemeToDom(r) }
    mq.addEventListener('change', handler)
    return () => mq.removeEventListener('change', handler)
  }, [theme])

  useEffect(() => { applyAccentToDom(accentColor);   writeLS(LS.ACCENT, accentColor) },     [accentColor])
  useEffect(() => { applyAnimationsToDom(animations); writeLS(LS.ANIMATIONS, animations) },  [animations])
  useEffect(() => { applyDensityToDom(density);       writeLS(LS.DENSITY, density) },         [density])
  useEffect(() => { applyFontSizeToDom(fontSize);     writeLS(LS.FONT_SIZE, fontSize) },      [fontSize])
  useEffect(() => { applyBorderRadiusToDom(borderRadius); writeLS(LS.RADIUS, borderRadius) }, [borderRadius])

  const setTheme        = useCallback((t: ThemeMode) => setThemeState(t), [])

  // Remembers which dark-family theme the user actually chose, so toggling
  // light → dark restores Midnight for a Midnight user instead of flattening
  // everyone onto plain dark. Seeded from the current theme.
  const lastDarkTheme = useRef<ThemeMode>(
    initTheme() === 'light' ? 'midnight' : initTheme(),
  )
  useEffect(() => {
    if (theme !== 'light') lastDarkTheme.current = theme
  }, [theme])

  // The single source of truth for "flip the theme".
  //
  // Call sites used to inline `theme === 'light' ? 'dark' : 'light'` against
  // the RESOLVED theme, which was wrong on Midnight: the control rendered the
  // moon icon (i.e. "switch to dark") while the click actually went to light.
  // Deciding on the dark/light *family* removes that whole class of mismatch.
  const toggleTheme = useCallback(() => {
    setThemeState((current) =>
      resolveTheme(current) === 'light' ? lastDarkTheme.current : 'light',
    )
  }, [])
  const setAccentColor  = useCallback((a: AccentColor) => setAccentState(a), [])
  const setAnimations   = useCallback((v: boolean) => setAnimationsState(v), [])
  const setDensity      = useCallback((d: UIDensity) => setDensityState(d), [])
  const setFontSize     = useCallback((s: FontSize) => setFontSizeState(s), [])
  const setBorderRadius = useCallback((r: BorderRadius) => setBorderRadiusState(r), [])

  const resetToDefault = useCallback(() => {
    setThemeState('midnight')
    setAccentState('ink')
    setAnimationsState(true)
    setDensityState('comfortable')
    setFontSizeState('default')
    setBorderRadiusState('default')
  }, [])

  const applyPreset = useCallback((p: AppearancePreset) => {
    setThemeState(p.theme)
    setAccentState(p.accent)
    setAnimationsState(p.animations)
    setDensityState(p.density)
    setFontSizeState(p.fontSize)
    setBorderRadiusState(p.borderRadius)
  }, [])

  const accentPalette = useMemo(() => ACCENT_PALETTES[accentColor], [accentColor])

  const value = useMemo<AppearanceContextValue>(() => ({
    theme, resolvedTheme, accentColor, animations, density, fontSize, borderRadius,
    setTheme, toggleTheme, setAccentColor, setAnimations, setDensity, setFontSize, setBorderRadius,
    resetToDefault, applyPreset, accentPalette,
  }), [theme, resolvedTheme, accentColor, animations, density, fontSize, borderRadius,
    setTheme, toggleTheme, setAccentColor, setAnimations, setDensity, setFontSize, setBorderRadius,
    resetToDefault, applyPreset, accentPalette])

  // The CSS kill switch (`.no-animations`, plus the reduced-motion media query
  // in index.css) cannot reach framer-motion: it animates from JavaScript with
  // inline styles. So "Remove animations" used to leave every slide, pop and
  // stagger running. MotionConfig hands the same choice to framer-motion: with
  // the switch on it drops all movement (transforms and layout), and otherwise
  // it follows the device's Reduce motion setting. Fades still run: they move
  // nothing, and some exit animations wait for them.
  return (
    <AppearanceContext.Provider value={value}>
      <MotionConfig reducedMotion={animations ? 'user' : 'always'}>{children}</MotionConfig>
    </AppearanceContext.Provider>
  )
}

// ─── Hooks ──────────────────────────────────────────────────────────────────────

export function useAppearance() {
  const ctx = useContext(AppearanceContext)
  if (!ctx) throw new Error('useAppearance must be used within AppearanceProvider')
  return ctx
}

export function useTheme() {
  const { theme, resolvedTheme, accentColor, setTheme, toggleTheme, setAccentColor, resetToDefault } = useAppearance()
  return {
    theme: resolvedTheme,
    rawTheme: theme,
    // Convenience for controls that only care about the light/dark family
    // (Midnight is a dark theme).
    isDark: resolvedTheme !== 'light',
    setTheme,
    toggleTheme,
    accentColor,
    setAccentColor,
    resetToDefault,
  }
}
