// datetime.ts — one place that turns a timestamp into text for this user.
//
// A settings screen that stores a preference and changes nothing is theatre,
// so these preferences drive every date the app renders. Everything funnels
// through Intl rather than hand-rolled formatting: it already knows month
// names in eight languages, 12/24-hour conventions per locale, and how to
// shift into an arbitrary IANA zone.
//
// 'auto' anywhere means "ask the browser". Words and the order of a date also
// follow the app's language (inLanguage).
//
// TWO RULES THIS FILE MUST KEEP, because it is now called from nearly every
// screen and a single bad value would otherwise take the whole app down:
//
//   1. NOTHING HERE MAY THROW. Intl constructors raise RangeError on a locale
//      or zone they don't recognise, and these values come from a free-text
//      field — mid-typing, "Europe/Par" and "e" both reach us. Thrown from
//      render, that unmounts the React tree and the screen goes blank. Every
//      entry point validates first and falls back to automatic.
//
//   2. FORMATTERS ARE CACHED. Constructing an Intl.DateTimeFormat costs orders
//      of magnitude more than using one, and a file list renders hundreds of
//      dates per pass. The cache turns that into one construction per distinct
//      (locale, zone, shape) combination for the lifetime of the tab.

import type { UserPreferences } from '../api/account'

export type Preferences = UserPreferences
export type TimeFormat = Preferences['time_format']
export type DateFormat = Preferences['date_format']
export type WeekStart = Preferences['week_start']

export const DEFAULT_PREFERENCES: Preferences = {
  timezone: 'auto',
  locale_region: 'auto',
  time_format: 'auto',
  date_format: 'auto',
  week_start: 'auto',
}

/** The zone the browser is actually in — shown as the "auto" hint. */
export function detectTimezone(): string {
  try {
    return Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC'
  } catch {
    return 'UTC'
  }
}

/** The locale the browser is actually using. */
export function detectLocale(): string {
  if (typeof navigator !== 'undefined' && navigator.language) return navigator.language
  try {
    return Intl.DateTimeFormat().resolvedOptions().locale || 'en-US'
  } catch {
    return 'en-US'
  }
}

/**
 * The locale for somebody who chose none: the app's language, in the regional
 * form the browser knows ("de-AT" for "de"). By the browser alone, a German
 * page would say "2 minutes ago" where the browser is English.
 */
export function localeFor(language: string): string {
  const known = typeof navigator === 'undefined' ? [] : navigator.languages ?? []
  return known.find((l) => l.toLowerCase().split('-')[0] === language) ?? language
}

/** The choices with that filled in. */
export function inLanguage(p: Preferences, language: string): Preferences {
  return p.locale_region === 'auto' ? { ...p, locale_region: localeFor(language) } : p
}

// ─── Validation ──────────────────────────────────────────────────────────────
// Both checks are memoised: they are called on every format, and the only way
// to ask Intl "is this real?" is to construct something and see if it throws —
// which is exactly the cost we are trying to avoid repeating.

const localeValidity = new Map<string, boolean>()

/** True if Intl accepts this as a BCP-47 tag. Never throws. */
export function isValidLocale(tag: string): boolean {
  if (!tag) return false
  const cached = localeValidity.get(tag)
  if (cached !== undefined) return cached
  let ok = false
  try {
    // Canonicalisation rejects malformed tags ("e", "en_US", "12"); the
    // formatter constructor then rejects structurally-valid-but-unusable ones.
    Intl.getCanonicalLocales(tag)
    new Intl.DateTimeFormat(tag)
    ok = true
  } catch {
    ok = false
  }
  localeValidity.set(tag, ok)
  return ok
}

const timezoneValidity = new Map<string, boolean>()

/** True if Intl accepts this as an IANA zone name. Never throws. */
export function isValidTimezone(tz: string): boolean {
  if (!tz) return false
  const cached = timezoneValidity.get(tz)
  if (cached !== undefined) return cached
  let ok = false
  try {
    new Intl.DateTimeFormat('en-US', { timeZone: tz })
    ok = true
  } catch {
    ok = false
  }
  timezoneValidity.set(tz, ok)
  return ok
}

function resolveLocale(p: Preferences): string {
  if (p.locale_region === 'auto' || !isValidLocale(p.locale_region)) return detectLocale()
  return p.locale_region
}

function resolveTimezone(p: Preferences): string | undefined {
  // undefined lets Intl use the runtime zone, which is what 'auto' means — and
  // is also the right answer for a half-typed zone name.
  if (p.timezone === 'auto' || !isValidTimezone(p.timezone)) return undefined
  return p.timezone
}

function resolveHour12(p: Preferences): boolean | undefined {
  if (p.time_format === '12h') return true
  if (p.time_format === '24h') return false
  return undefined // let the locale decide
}

// ─── Cached formatters ───────────────────────────────────────────────────────

const dateTimeFormatters = new Map<string, Intl.DateTimeFormat>()

/**
 * A cached Intl.DateTimeFormat, or null if this engine cannot build one.
 * Callers must handle null rather than assume success.
 */
function getFormatter(locale: string, options: Intl.DateTimeFormatOptions): Intl.DateTimeFormat | null {
  const key = `${locale}|${JSON.stringify(options)}`
  const hit = dateTimeFormatters.get(key)
  if (hit) return hit
  try {
    const f = new Intl.DateTimeFormat(locale, options)
    dateTimeFormatters.set(key, f)
    return f
  } catch {
    // resolveLocale/resolveTimezone should have prevented this; if an engine
    // rejects something anyway, degrade instead of taking the render down.
    return null
  }
}

const relativeFormatters = new Map<string, Intl.RelativeTimeFormat>()

function getRelativeFormatter(
  locale: string,
  style: 'long' | 'narrow' = 'long',
): Intl.RelativeTimeFormat | null {
  const key = `${locale}|${style}`
  const hit = relativeFormatters.get(key)
  if (hit) return hit
  try {
    const f = new Intl.RelativeTimeFormat(locale, { numeric: 'auto', style })
    relativeFormatters.set(key, f)
    return f
  } catch {
    return null
  }
}

// The explicit date orders. Intl has no "give me d/m/y" switch, so the parts
// are produced by Intl (correct for the locale and zone) and re-assembled in
// the requested sequence — localisation intact, order honoured.
const ORDER_BY_FORMAT: Record<Exclude<DateFormat, 'auto'>, ('day' | 'month' | 'year')[]> = {
  dmy: ['day', 'month', 'year'],
  mdy: ['month', 'day', 'year'],
  ymd: ['year', 'month', 'day'],
}

/** Last-resort text when Intl is unusable. ISO is unambiguous in every locale. */
function isoFallback(d: Date, withTime: boolean): string {
  const iso = d.toISOString()
  return withTime ? `${iso.slice(0, 10)} ${iso.slice(11, 16)}` : iso.slice(0, 10)
}

/** formatDate — a numeric date in the user's chosen order, zone and locale. */
export function formatDate(value: Date | string | number, p: Preferences): string {
  const d = toDate(value)
  if (!d) return ''
  const locale = resolveLocale(p)
  const timeZone = resolveTimezone(p)

  if (p.date_format === 'auto') {
    const f = getFormatter(locale, { year: 'numeric', month: 'short', day: 'numeric', timeZone })
    return f ? f.format(d) : isoFallback(d, false)
  }

  const f = getFormatter(locale, { year: 'numeric', month: '2-digit', day: '2-digit', timeZone })
  if (!f) return isoFallback(d, false)
  const parts = f.formatToParts(d)
  const get = (t: string) => parts.find((x) => x.type === t)?.value ?? ''
  return ORDER_BY_FORMAT[p.date_format].map(get).join('/')
}

/**
 * formatTime — hours and minutes, 12/24h per preference.
 * `seconds` is for a live clock; everywhere else the extra digits are noise.
 */
export function formatTime(
  value: Date | string | number,
  p: Preferences,
  opts?: { seconds?: boolean },
): string {
  const d = toDate(value)
  if (!d) return ''
  const f = getFormatter(resolveLocale(p), {
    hour: '2-digit', minute: '2-digit',
    ...(opts?.seconds ? { second: '2-digit' as const } : {}),
    hour12: resolveHour12(p),
    timeZone: resolveTimezone(p),
  })
  return f ? f.format(d) : isoFallback(d, true).slice(11)
}

/** formatDateTime — the combined form used in file lists and detail panes. */
export function formatDateTime(value: Date | string | number, p: Preferences): string {
  const d = toDate(value)
  if (!d) return ''
  return `${formatDate(d, p)}, ${formatTime(d, p)}`
}

// Thresholds walked largest-first: the first unit the gap fits into wins.
const RELATIVE_UNITS: [Intl.RelativeTimeFormatUnit, number][] = [
  ['day', 86400],
  ['hour', 3600],
  ['minute', 60],
  ['second', 1],
]

/**
 * formatRelative — "3 minutes ago" / "in 2 days", localised.
 *
 * Falls back to an absolute date past a week, where a relative phrase stops
 * being the more useful of the two.
 */
export function formatRelative(value: Date | string | number, p: Preferences): string {
  return relativeIn(value, p, 'long')
}

/**
 * The same phrase abbreviated, for tight columns in list views — "3 hr. ago"
 * rather than "3 hours ago". Still localised, unlike the hand-rolled English
 * "3h ago" helpers this replaced.
 */
export function formatRelativeShort(value: Date | string | number, p: Preferences): string {
  return relativeIn(value, p, 'narrow')
}

function relativeIn(
  value: Date | string | number,
  p: Preferences,
  style: 'long' | 'narrow',
): string {
  const d = toDate(value)
  if (!d) return ''
  // Signed: negative is the past, positive the future. Intl handles both, which
  // is why an expiry date now reads "in 2 days" instead of the "Just now" the
  // old now-minus-date helpers produced for every future timestamp.
  const diffMs = d.getTime() - Date.now()
  const absSec = Math.abs(diffMs) / 1000
  if (absSec > 7 * 24 * 3600) return formatDate(d, p)

  const rtf = getRelativeFormatter(resolveLocale(p), style)
  if (!rtf) return formatDate(d, p)

  const [unit, seconds] = RELATIVE_UNITS.find(([, s]) => absSec >= s) ?? RELATIVE_UNITS[3]
  return rtf.format(Math.round(diffMs / 1000 / seconds), unit)
}

/** 0 = Sunday … 6 = Saturday. Used by any calendar-style grid. */
export function weekStartIndex(p: Preferences): number {
  switch (p.week_start) {
    case 'sun': return 0
    case 'mon': return 1
    case 'sat': return 6
    default: {
      // Intl exposes this on newer engines; Monday is the ISO-8601 default.
      try {
        const wi = (new Intl.Locale(resolveLocale(p)) as unknown as {
          weekInfo?: { firstDay?: number }
          getWeekInfo?: () => { firstDay?: number }
        })
        const first = wi.getWeekInfo?.().firstDay ?? wi.weekInfo?.firstDay
        if (typeof first === 'number') return first === 7 ? 0 : first
      } catch { /* fall through */ }
      return 1
    }
  }
}

/** Offset label like "Europe/Paris · GMT+1" for the resolved zone. */
export function timezoneLabel(p: Preferences): string {
  const tz = p.timezone === 'auto' || !isValidTimezone(p.timezone) ? detectTimezone() : p.timezone
  const f = getFormatter(resolveLocale(p), { timeZone: tz, timeZoneName: 'shortOffset' })
  if (!f) return tz
  const name = f.formatToParts(new Date()).find((x) => x.type === 'timeZoneName')?.value
  return name ? `${tz} · ${name}` : tz
}

/**
 * The UTC offset of a zone right now, as "+01:00". Used to annotate the zone
 * picker; returns '' for anything Intl won't accept.
 */
export function zoneOffset(tz: string): string {
  if (!isValidTimezone(tz)) return ''
  const f = getFormatter('en-US', { timeZone: tz, timeZoneName: 'longOffset' })
  if (!f) return ''
  const name = f.formatToParts(new Date()).find((x) => x.type === 'timeZoneName')?.value ?? ''
  // Intl renders UTC itself as "GMT" with no digits; normalise to +00:00 so
  // the column stays aligned.
  if (name === 'GMT') return '+00:00'
  return name.replace('GMT', '')
}

function toDate(value: Date | string | number): Date | null {
  const d = value instanceof Date ? value : new Date(value)
  return Number.isNaN(d.getTime()) ? null : d
}

// ─── Months and days, for charts ─────────────────────────────────────────────

/**
 * monthKey — "YYYY-MM" of an instant in the user's zone: the bucket key for a
 * monthly chart, so a file added late on the 31st counts in the month the user
 * lived it in, not the month UTC was in.
 */
export function monthKey(value: Date | string | number, p: Preferences): string {
  const d = toDate(value)
  if (!d) return ''
  const f = getFormatter('en-CA', { year: 'numeric', month: '2-digit', timeZone: resolveTimezone(p) })
  if (!f) return d.toISOString().slice(0, 7)
  const parts = f.formatToParts(d)
  const get = (t: string) => parts.find((x) => x.type === t)?.value ?? ''
  return `${get('year')}-${get('month')}`
}

/** formatMonthKey — a "YYYY-MM" key as "Dec", or "December 2026" when long, in the user's locale. */
export function formatMonthKey(key: string, p: Preferences, style: 'short' | 'long' = 'short'): string {
  const [y, m] = key.split('-').map(Number)
  if (!y || !m) return key
  // Mid-month at noon UTC, formatted in UTC: no zone can push it into a neighbour.
  const d = new Date(Date.UTC(y, m - 1, 15, 12))
  const f = getFormatter(resolveLocale(p), style === 'long'
    ? { month: 'long', year: 'numeric', timeZone: 'UTC' }
    : { month: 'short', timeZone: 'UTC' })
  return f ? f.format(d) : key
}

/** formatDayKey — a "YYYY-MM-DD" key (a calendar day, not an instant) as "Dec 8" in the user's locale. */
export function formatDayKey(key: string, p: Preferences): string {
  const [y, m, day] = key.split('-').map(Number)
  if (!y || !m || !day) return key
  const f = getFormatter(resolveLocale(p), { month: 'short', day: 'numeric', timeZone: 'UTC' })
  return f ? f.format(new Date(Date.UTC(y, m - 1, day, 12))) : key
}
