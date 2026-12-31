import { useSyncExternalStore } from 'react'
import { backupStore, type BackupState } from '../../services/backup/store'
import type { RunRecord, Schedule } from '../../services/backup/types'
import type { TranslationKey } from '../../i18n'
import type { TranslationParams } from '../../context/LanguageContext'
import { formatBytes } from '../../utils/format'

export function useBackupState(): BackupState {
  return useSyncExternalStore(backupStore.subscribe, backupStore.getSnapshot, backupStore.getSnapshot)
}

type T = (key: TranslationKey, params?: TranslationParams) => string

/** "Every day at 12:30", "Mon, Thu at 08:00" … in the interface language. */
export function scheduleText(s: Schedule, t: T, locale: string): string {
  const time = s.time ?? '12:30'
  switch (s.kind) {
    case 'manual': return t('backup.schedule.manual')
    case 'hourly': return (s.everyHours ?? 4) === 1 ? t('backup.schedule.hourly1') : t('backup.schedule.hourly', { count: s.everyHours ?? 4 })
    case 'daily': return t('backup.schedule.daily', { time })
    case 'weekly': {
      const days = (s.days ?? [1, 2, 3, 4, 5]).slice().sort((a, b) => a - b)
      if (days.length === 7) return t('backup.schedule.daily', { time })
      if (days.join() === '1,2,3,4,5') return t('backup.schedule.weekly', { days: t('backup.schedule.weekdays'), time })
      return t('backup.schedule.weekly', { days: days.map((d) => weekdayName(d, locale)).join(', '), time })
    }
  }
}

export function weekdayName(day: number, locale: string, style: 'short' | 'narrow' = 'short'): string {
  // 4 January 2026 was a Sunday.
  return new Intl.DateTimeFormat(locale, { weekday: style }).format(new Date(2026, 0, 4 + day))
}

export function formatDuration(ms: number, locale: string): string {
  const unit = (value: number, u: 'second' | 'minute' | 'hour') =>
    new Intl.NumberFormat(locale, { style: 'unit', unit: u, unitDisplay: 'short', maximumFractionDigits: 0 }).format(value)
  if (ms < 60_000) return unit(Math.max(1, Math.round(ms / 1000)), 'second')
  if (ms < 3_600_000) return unit(Math.round(ms / 60_000), 'minute')
  const h = Math.floor(ms / 3_600_000)
  const m = Math.round((ms % 3_600_000) / 60_000)
  return m ? `${unit(h, 'hour')} ${unit(m, 'minute')}` : unit(h, 'hour')
}

/** A run's error, in words the person can act on. */
export function runErrorText(error: string | undefined, t: T): string {
  switch (error) {
    case 'quota': return t('backup.error.quota')
    case 'disk': return t('files.err.diskFull')
    case 'access': return t('backup.error.access')
    case 'folder': return t('backup.error.folder')
    case 'network': return t('backup.error.network')
    case 'locked': return t('backup.error.locked')
    case undefined: case '': return t('backup.error.generic', { message: '?' })
    default: return t('backup.error.generic', { message: error })
  }
}

export function changesText(r: Pick<RunRecord, 'added' | 'changed' | 'removed'>, t: T): string {
  return t('backup.changes', { added: r.added ?? 0, changed: r.changed ?? 0, removed: r.removed ?? 0 })
}

export { formatBytes }
