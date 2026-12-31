// services/ai/appSettings.ts — the app preferences the agent may read and change.
//
// Only preferences: how the app looks, its language, how dates and times are
// written, and which emails arrive. Nothing about how the account is protected
// is reachable from here: no password, two-factor, passkeys, recovery key or
// sessions, and the sign-in alerts can be seen but not switched off (that stays
// a decision made in Settings, by hand).
//
// The values live in React contexts (appearance, language, region) and one API
// (notifications), so the view registers an AppControls implementation with the
// store; the tools only see this interface. Pure module, testable in Node.

import type { AccentColor, BorderRadius, FontSize, ThemeMode, UIDensity } from '../../context/AppearanceContext'
import type { DateFormat, TimeFormat, WeekStart } from '../../utils/datetime'
import type { Language } from '../../i18n'

export const THEMES = ['light', 'dark', 'midnight', 'system'] as const satisfies readonly ThemeMode[]
export const ACCENTS = ['ink', 'blue', 'cyan', 'emerald', 'violet', 'rose', 'amber', 'orange', 'pink', 'indigo'] as const satisfies readonly AccentColor[]
export const DENSITIES = ['comfortable', 'compact'] as const satisfies readonly UIDensity[]
export const FONT_SIZES = ['small', 'default', 'large'] as const satisfies readonly FontSize[]
export const CORNERS = ['sharp', 'default', 'rounded', 'pill'] as const satisfies readonly BorderRadius[]
export const LANGUAGES = ['en', 'fr', 'es', 'de', 'it', 'pt', 'tr', 'ru'] as const satisfies readonly Language[]
export const DATE_FORMATS = ['auto', 'dmy', 'mdy', 'ymd'] as const satisfies readonly DateFormat[]
export const TIME_FORMATS = ['auto', '12h', '24h'] as const satisfies readonly TimeFormat[]
export const WEEK_STARTS = ['auto', 'sat', 'sun', 'mon'] as const satisfies readonly WeekStart[]
/** Notification emails the agent may switch. Sign-in alerts are deliberately absent. */
export const EDITABLE_NOTIFICATIONS = ['share_alerts', 'storage_alerts'] as const

export type EditableNotification = typeof EDITABLE_NOTIFICATIONS[number]

export interface AppSettings {
  theme: ThemeMode
  accent: AccentColor
  density: UIDensity
  font_size: FontSize
  corners: BorderRadius
  animations: boolean
  language: Language
  timezone: string
  date_format: DateFormat
  time_format: TimeFormat
  week_start: WeekStart
  /** null when they could not be loaded. */
  notifications: (Record<EditableNotification, boolean> & { login_alerts: boolean }) | null
}

export interface SettingsPatch {
  theme?: ThemeMode
  accent?: AccentColor
  density?: UIDensity
  font_size?: FontSize
  corners?: BorderRadius
  animations?: boolean
  language?: Language
  timezone?: string
  date_format?: DateFormat
  time_format?: TimeFormat
  week_start?: WeekStart
  notifications?: Partial<Record<EditableNotification, boolean>>
}

export interface AppControls {
  read(): Promise<AppSettings>
  apply(patch: SettingsPatch): Promise<void>
}

const SIMPLE_KEYS = ['theme', 'accent', 'density', 'font_size', 'corners', 'animations', 'language', 'timezone', 'date_format', 'time_format', 'week_start'] as const

export function isValidTimeZone(tz: string): boolean {
  if (tz === 'auto') return true
  try {
    new Intl.DateTimeFormat('en', { timeZone: tz })
    return true
  } catch {
    return false
  }
}

export interface SettingChange {
  key: string
  before: string
  after: string
}

function show(v: unknown): string {
  return typeof v === 'boolean' ? (v ? 'on' : 'off') : String(v)
}

/** What a patch would actually change, as before/after pairs. Unchanged values are left out. */
export function diffSettings(current: AppSettings, patch: SettingsPatch): SettingChange[] {
  const out: SettingChange[] = []
  for (const key of SIMPLE_KEYS) {
    const next = patch[key]
    if (next !== undefined && next !== current[key]) out.push({ key, before: show(current[key]), after: show(next) })
  }
  for (const key of EDITABLE_NOTIFICATIONS) {
    const next = patch.notifications?.[key]
    const before = current.notifications?.[key]
    if (next !== undefined && before !== undefined && next !== before) out.push({ key: `notifications.${key}`, before: show(before), after: show(next) })
  }
  return out
}

/** The patch that puts back what `patch` changes (for Undo). */
export function inversePatch(current: AppSettings, patch: SettingsPatch): SettingsPatch {
  const back: SettingsPatch = {}
  for (const key of SIMPLE_KEYS) {
    if (patch[key] !== undefined && patch[key] !== current[key]) (back as Record<string, unknown>)[key] = current[key]
  }
  if (patch.notifications && current.notifications) {
    const n: Partial<Record<EditableNotification, boolean>> = {}
    for (const key of EDITABLE_NOTIFICATIONS) {
      const next = patch.notifications[key]
      if (next !== undefined && next !== current.notifications[key]) n[key] = current.notifications[key]
    }
    if (Object.keys(n).length) back.notifications = n
  }
  return back
}
