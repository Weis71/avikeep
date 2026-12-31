/**
 * Space Lens derivations.
 *
 * Pure functions over the insights payload the server already returns. Kept out
 * of the component so the forecast can be reasoned about (and corrected) without
 * touching layout, and so the "days until full" number has exactly one
 * definition rather than one per render site.
 */
import type { GrowthPoint, Insights } from '../api'
import type { FileCategory } from './fileTypes'
import { CATEGORY_ORDER } from './spaceLensAnalysis'

export interface Forecast {
  /** Bytes per day, from a least-squares fit over the growth series. */
  perDay: number
  /** Days until `used` reaches `quota` at that rate. Null when not growing. */
  daysToFull: number | null
  /** Absolute date of that crossing, or null. */
  fullOn: Date | null
  /**
   * How much to trust this. A handful of points, or a series that jumps around,
   * cannot support a date — saying "full in 12 days" from three uploads would
   * be a guess wearing a lab coat.
   */
  confidence: 'none' | 'low' | 'good'
  /** True when the projection lands inside the warning horizon. */
  soon: boolean
}

/** Projections beyond this are not useful to show as a date. */
const HORIZON_DAYS = 365
/** Inside this many days, the forecast is worth warning about. */
export const WARN_DAYS = 60

/**
 * Least-squares slope of cumulative bytes over day index.
 *
 * `growth` is per-day uploaded bytes, so it is integrated into a cumulative
 * series first: the question is when total usage crosses quota, not how big any
 * single day was. A simple average of daily bytes would answer a different
 * question and would be dragged around by one large upload.
 */
export function forecastStorage(
  growth: readonly GrowthPoint[], used: number, quota: number,
): Forecast {
  const none: Forecast = { perDay: 0, daysToFull: null, fullOn: null, confidence: 'none', soon: false }
  if (!quota || quota <= 0 || growth.length < 3) return none

  let cum = 0
  const pts = growth.map((g, i) => {
    cum += Math.max(0, g.bytes)
    return { x: i, y: cum }
  })
  const n = pts.length
  const meanX = pts.reduce((s, p) => s + p.x, 0) / n
  const meanY = pts.reduce((s, p) => s + p.y, 0) / n
  let num = 0, den = 0
  for (const p of pts) {
    num += (p.x - meanX) * (p.y - meanY)
    den += (p.x - meanX) ** 2
  }
  const perDay = den === 0 ? 0 : num / den
  if (perDay <= 0) return none

  const remaining = quota - used
  if (remaining <= 0) {
    return { perDay, daysToFull: 0, fullOn: new Date(), confidence: 'good', soon: true }
  }

  const daysToFull = Math.ceil(remaining / perDay)
  if (!Number.isFinite(daysToFull) || daysToFull > HORIZON_DAYS) {
    // Growing, but so slowly that a date would be noise. The rate is still
    // worth reporting; the date is not.
    return { perDay, daysToFull: null, fullOn: null, confidence: 'low', soon: false }
  }

  // R² tells us whether the trend is a line or a scatter. Below 0.5 the slope
  // exists but does not describe the data well enough to date-stamp.
  let ssTot = 0, ssRes = 0
  for (const p of pts) {
    const fit = meanY + perDay * (p.x - meanX)
    ssTot += (p.y - meanY) ** 2
    ssRes += (p.y - fit) ** 2
  }
  const r2 = ssTot === 0 ? 0 : 1 - ssRes / ssTot

  const fullOn = new Date(Date.now() + daysToFull * 86_400_000)
  return {
    perDay,
    daysToFull,
    fullOn,
    confidence: r2 >= 0.5 && n >= 7 ? 'good' : 'low',
    soon: daysToFull <= WARN_DAYS,
  }
}

/**
 * Bytes that can be freed without losing anything: what is already in Trash,
 * plus every duplicate copy beyond the first. Both are exact server figures
 * and never overlap (Trash holds deleted files, duplicates are counted among
 * live ones).
 *
 * Files untouched for months used to be added in too. They are worth a look,
 * not "recoverable": an old file is not an unwanted one, and a file that is
 * old AND duplicated was counted twice. They are offered for review instead.
 */
export function reclaimableTotal(d: Insights): number {
  return d.duplicate_reclaimable + d.trash_size
}

// ─── What a space is filled with ────────────────────────────────────────────

/** `rest`: what counts and is neither a file nor in the Trash. */
export type StoragePart = FileCategory | 'trash' | 'rest'
export type RestPart = 'versions' | 'backups' | 'documents' | 'conversations'

/** Earlier versions everywhere; in one's own space also folder backups,
 *  private documents and saved conversations. Only what there is. */
export function restParts(r: Insights): { key: RestPart; bytes: number }[] {
  return ([
    { key: 'versions', bytes: r.version_size },
    { key: 'documents', bytes: r.document_size },
    { key: 'backups', bytes: r.backup_size },
    { key: 'conversations', bytes: r.conversation_size },
  ] as const).filter((p) => p.bytes > 0)
}

/** All of it, in the order it is always drawn in. Home and Space Lens show the
 *  same parts in the same colours. */
export function storageParts(r: Insights): { key: StoragePart; bytes: number }[] {
  const byCategory = new Map(r.categories.map((c) => [c.category, c.size_bytes]))
  return [
    ...CATEGORY_ORDER.map((key) => ({ key, bytes: byCategory.get(key) ?? 0 })),
    { key: 'trash', bytes: r.trash_size },
    { key: 'rest', bytes: restParts(r).reduce((sum, p) => sum + p.bytes, 0) },
  ]
}

/** What can still be stored; null without a limit. Uploads under way have
 *  their room already. */
export function freeBytes(s: { quota: number | null; used: number; reserved: number }): number | null {
  return s.quota === null ? null : Math.max(0, s.quota - s.used - s.reserved)
}
