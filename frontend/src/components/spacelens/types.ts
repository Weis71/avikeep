import type { CategoryFilter, SortMode } from '../../utils/spaceLensAnalysis'

export type LensTab = 'overview' | 'map' | 'cleanup'
export type CleanView = 'duplicates' | 'large' | 'old' | 'trash'

/** Filters a Clean up list opens with when another screen sends you there. */
export interface CleanPreset {
  minBytes?: number
  days?: number
  category?: CategoryFilter
  sort?: SortMode
}

export const SIZE_STEPS = [
  { key: 'all', bytes: 0 },
  { key: '10m', bytes: 10 * 1024 * 1024 },
  { key: '100m', bytes: 100 * 1024 * 1024 },
  { key: '1g', bytes: 1024 * 1024 * 1024 },
] as const

export const AGE_STEPS = [
  { key: '6m', days: 180 },
  { key: '1y', days: 365 },
  { key: '2y', days: 730 },
] as const
