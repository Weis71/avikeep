/**
 * Small formatting helpers for Space Lens.
 *
 * Phrases that sit INSIDE a translated sentence ("Full {{when}}", "Deleted for
 * good {{when}}") are built in the interface language, not the Region setting:
 * a French sentence must not end in "in 3 months". Dates that stand on their
 * own use the app's own formatter (fmt.date), which honours Region & time.
 */
import { formatBytes as formatBytesBase } from '../../utils/format'
import type { Language } from '../../i18n'

import { CATEGORY_COLOR } from '../../utils/fileTypes'
import type { StoragePart } from '../../utils/spaceLens'

export { CATEGORY_COLOR }

/** "12.4 GB". One decimal: enough to tell 1.2 GB from 1.4 GB, short enough for a tile. */
export function bytes(n: number): string {
  if (!Number.isFinite(n) || n <= 0) return '0 B'
  return formatBytesBase(n, 1)
}

const numberFormats = new Map<string, Intl.NumberFormat>()

/** 1234 → "1,234" (or "1 234", "1.234"…) in the interface language. */
export function count(n: number, lang: Language): string {
  let f = numberFormats.get(lang)
  if (!f) {
    try { f = new Intl.NumberFormat(lang) } catch { f = new Intl.NumberFormat('en') }
    numberFormats.set(lang, f)
  }
  return f.format(n)
}

/**
 * A share as a whole percent for a sentence ("{{p}}% of …"). Never says 0 for
 * something that is there, nor 100 for something that is not quite all.
 */
export function percent(part: number, whole: number): string {
  if (!(whole > 0) || !(part > 0)) return '0'
  const p = (part / whole) * 100
  if (p < 1) return '<1'
  if (p > 99 && part < whole) return '>99'
  return String(Math.round(p))
}

const relativeFormats = new Map<string, Intl.RelativeTimeFormat>()

function rtf(lang: Language): Intl.RelativeTimeFormat | null {
  const hit = relativeFormats.get(lang)
  if (hit) return hit
  try {
    const f = new Intl.RelativeTimeFormat(lang, { numeric: 'auto' })
    relativeFormats.set(lang, f)
    return f
  } catch {
    return null
  }
}

/**
 * A future distance in days as "in 3 weeks" / "tomorrow", in the interface
 * language. Coarse on purpose: a forecast or a purge date is not precise to
 * the day, so it is not stated to the day once it is weeks away.
 */
export function inDays(days: number, lang: Language): string {
  const d = Math.max(1, Math.round(days))
  const f = rtf(lang)
  if (!f) return `${d} d`
  if (d < 14) return f.format(d, 'day')
  if (d < 60) return f.format(Math.round(d / 7), 'week')
  if (d < 730) return f.format(Math.round(d / 30.44), 'month')
  return f.format(Math.round(d / 365.25), 'year')
}

/**
 * Trash in the usage bar: the neutral grey with a diagonal texture, so it is
 * told apart from "Other" by pattern and not by a second grey alone.
 */
export const TRASH_FILL =
  'repeating-linear-gradient(135deg, var(--viz-other) 0 3px, transparent 3px 6px)'

/** What is neither a file nor in the Trash: dots in the same grey. */
export const REST_FILL = 'radial-gradient(circle, var(--viz-other) 1.1px, transparent 1.4px) 0 0 / 4px 4px'

export const partFill = (key: StoragePart): string => (key === 'trash' ? TRASH_FILL : key === 'rest' ? REST_FILL : CATEGORY_COLOR[key])
