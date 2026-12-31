import type { TranslationKey } from '../../i18n'
import type { ImportState } from '../../services/import/store'
import type { SkipReason, StopReason } from '../../services/import/types'

/** "45 sec", "3 min", "1 hr 5 min": rounded up, never nothing. */
export function formatDuration(totalSeconds: number, language: string): string {
  const seconds = Math.max(1, Math.round(totalSeconds))
  const unit = (n: number, u: 'second' | 'minute' | 'hour') =>
    new Intl.NumberFormat(language, { style: 'unit', unit: u, unitDisplay: 'short', maximumFractionDigits: 0 }).format(n)

  if (seconds < 60) return unit(Math.max(5, Math.ceil(seconds / 5) * 5), 'second')
  if (seconds < 3600) return unit(Math.ceil(seconds / 60), 'minute')
  const hours = Math.floor(seconds / 3600)
  const minutes = Math.ceil((seconds % 3600) / 60)
  return minutes === 60 ? unit(hours + 1, 'hour') : `${unit(hours, 'hour')} ${unit(minutes, 'minute')}`
}

/** Files that are dealt with, however it went. */
export const handledFiles = (s: ImportState) => s.doneFiles + s.failedFiles + s.alreadyThere

/** How far it is, from 0 to 100. */
export function importPercent(s: ImportState): number {
  if (!s.plan) return 0
  const { totalBytes, files } = s.plan
  const part = totalBytes > 0 ? s.settledBytes / totalBytes : files.length > 0 ? handledFiles(s) / files.length : 0
  return Math.max(0, Math.min(100, Math.floor(part * 100)))
}

export const END_TITLE: Record<StopReason, TranslationKey> = {
  done: 'import.done.title',
  cancelled: 'import.done.title.cancelled',
  quota: 'import.done.title.quota',
  error: 'import.done.title.error',
}

/** Why things stay out, what one can do something about first. */
export const SKIP_TEXT: Record<SkipReason, TranslationKey> = {
  'too-large': 'import.skip.too-large',
  encrypted: 'import.skip.encrypted',
  unsupported: 'import.skip.unsupported',
  'unsafe-path': 'import.skip.unsafe-path',
  exists: 'import.skip.exists',
  system: 'import.skip.system',
}
