// services/backup/retention.ts — which snapshots a plan keeps.
//
// Deleting a snapshot never deletes data another snapshot still uses (the
// server keeps every pack a remaining snapshot needs), so thinning history out
// only frees what was unique to the snapshots that go.
//
// Whatever the policy, these always stay:
//   - the newest snapshot (the backup you would restore from today)
//   - pinned snapshots (the person, or the ransomware guard, chose to keep them)
//   - locked snapshots (the server refuses to delete them anyway)
//
// "Smart" is the classic grandfather-father-son rotation:
//   everything from the last 48 hours,
//   then the newest of each day for a month,
//   the newest of each week for three months,
//   the newest of each month for two years.

import type { Retention } from './types'

export interface RetainInput {
  id: string
  createdAt: number
  pinned: boolean
  lockedUntil: number | null
}

const HOUR = 3_600_000
const DAY = 24 * HOUR

function localDayNumber(t: number): number {
  const d = new Date(t)
  return Math.floor(Date.UTC(d.getFullYear(), d.getMonth(), d.getDate()) / DAY)
}

function smartBucket(t: number, now: number): string | null | 'keep' {
  const age = now - t
  if (age <= 48 * HOUR) return 'keep'
  if (age <= 31 * DAY) return `d${localDayNumber(t)}`
  // Weeks start on Monday: day 0 of the epoch was a Thursday, hence the +3.
  if (age <= 13 * 7 * DAY) return `w${Math.floor((localDayNumber(t) + 3) / 7)}`
  if (age <= 731 * DAY) {
    const d = new Date(t)
    return `m${d.getFullYear()}-${d.getMonth()}`
  }
  return null
}

/** Ids of the snapshots the policy lets go, newest first. */
export function snapshotsToPrune(snapshots: RetainInput[], policy: Retention, now: number): string[] {
  if (policy.kind === 'forever' || snapshots.length <= 1) return []
  const sorted = snapshots.slice().sort((a, b) => b.createdAt - a.createdAt)
  const protectedIds = new Set<string>([sorted[0].id])
  for (const s of sorted) {
    if (s.pinned || (s.lockedUntil !== null && s.lockedUntil > now)) protectedIds.add(s.id)
  }

  const drop: string[] = []
  if (policy.kind === 'count') {
    const keep = Math.max(1, Math.floor(policy.count ?? 30))
    sorted.forEach((s, i) => {
      if (i >= keep && !protectedIds.has(s.id)) drop.push(s.id)
    })
    return drop
  }
  if (policy.kind === 'days') {
    const days = Math.max(1, Math.floor(policy.days ?? 90))
    for (const s of sorted) {
      if (now - s.createdAt > days * DAY && !protectedIds.has(s.id)) drop.push(s.id)
    }
    return drop
  }

  const seen = new Set<string>()
  for (const s of sorted) {
    const bucket = smartBucket(s.createdAt, now)
    if (bucket === 'keep') continue
    if (bucket !== null && !seen.has(bucket)) {
      seen.add(bucket) // the newest snapshot of its day/week/month stays
      continue
    }
    if (!protectedIds.has(s.id)) drop.push(s.id)
  }
  return drop
}
