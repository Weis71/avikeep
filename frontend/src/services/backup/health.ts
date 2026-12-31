// services/backup/health.ts — one word for how a plan is doing, and why.
//
// The order matters: what the person can act on comes first (a run waiting for
// their decision, a folder that needs access), then what is wrong with the
// backups themselves, then "healthy".

import { overdueAfterMs } from './schedule'
import type { PlanConfig, PlanState } from './types'

export type FolderAccess = 'granted' | 'prompt' | 'denied' | 'missing' | 'other-device' | 'unknown'

export type HealthKind =
  | 'running' | 'guard' | 'paused' | 'access' | 'folder' | 'failed' | 'verify' | 'overdue' | 'never' | 'healthy' | 'unreadable'

export interface HealthInput {
  config: PlanConfig | null
  state: PlanState
  lastSnapshotAt: number | null
  folder: FolderAccess
  running: boolean
  guardWaiting: boolean
}

export function planHealth(p: HealthInput, now: number): HealthKind {
  if (!p.config) return 'unreadable'
  if (p.guardWaiting) return 'guard'
  if (p.running) return 'running'
  if (p.config.paused) return 'paused'
  const scheduled = p.config.schedule.kind !== 'manual'
  if (p.folder === 'missing') return 'folder'
  if (scheduled && (p.folder === 'prompt' || p.folder === 'denied')) return 'access'
  const last = p.state.runs[0]
  if (last?.status === 'failed') return 'failed'
  if (p.lastSnapshotAt === null) return 'never'
  if (p.state.lastVerify && p.state.lastVerify.failures.length > 0) return 'verify'
  const overdue = overdueAfterMs(p.config.schedule)
  if (overdue !== null && now - p.lastSnapshotAt > overdue) return 'overdue'
  return 'healthy'
}

export function healthTone(kind: HealthKind): 'success' | 'warning' | 'danger' | 'info' | 'neutral' {
  switch (kind) {
    case 'healthy': return 'success'
    case 'running': return 'info'
    case 'paused': case 'never': return 'neutral'
    case 'guard': case 'failed': case 'verify': case 'unreadable': return 'danger'
    default: return 'warning'
  }
}

/**
 * When a failed scheduled run may be tried again: 15 minutes after the first
 * failure, doubling with each further one, at most every 4 hours. A network
 * blip is retried soon; a permanent problem does not hammer the server.
 */
export function retryDelayMs(state: PlanState): number {
  let failures = 0
  for (const r of state.runs) {
    if (r.status !== 'failed') break
    failures++
  }
  if (failures === 0) return 0
  return Math.min(4 * 3_600_000, 15 * 60_000 * 2 ** (failures - 1))
}

/** The start of the last run that settled its slot (saved, or deliberately discarded or stopped). */
export function lastSettledRun(state: PlanState): Date | null {
  const r = state.runs.find((x) => x.status !== 'failed')
  return r ? new Date(r.startedAt) : null
}
