// services/backup/schedule.ts — when a plan should run.
//
// All times are the device's local time, because "every day at 12:30" means
// 12:30 where the person is, through daylight-saving changes included (the
// arithmetic below goes through Date's local setters, which handle those).
//
// A browser cannot wake itself up: a scheduled run happens while AVIkeep is
// open on the plan's device. A slot that passed while it was closed is caught
// up ONCE the next time AVIkeep opens (never once per missed slot).

import type { Schedule } from './types'

export const DEFAULT_TIME = '12:30'
export const HOURLY_CHOICES = [1, 2, 3, 4, 6, 8, 12]
const HOUR = 3_600_000
const DAY = 24 * HOUR
/** A slot this far in the past is reported as a catch-up rather than on time. */
const CATCH_UP_AFTER = 15 * 60_000

export function parseTime(time: string | undefined): [number, number] {
  const m = /^(\d{1,2}):(\d{2})$/.exec(time ?? '')
  if (!m) return parseTime(DEFAULT_TIME)
  const h = Math.min(23, Math.max(0, Number(m[1])))
  const min = Math.min(59, Math.max(0, Number(m[2])))
  return [h, min]
}

function atTime(day: Date, time: string | undefined): Date {
  const [h, m] = parseTime(time)
  const d = new Date(day.getTime())
  d.setHours(h, m, 0, 0)
  return d
}

function addDays(d: Date, n: number): Date {
  const out = new Date(d.getTime())
  out.setDate(out.getDate() + n)
  return out
}

function weekdays(s: Schedule): number[] {
  const days = (s.days ?? []).filter((d) => Number.isInteger(d) && d >= 0 && d <= 6)
  return days.length ? days : [1, 2, 3, 4, 5]
}

function everyHours(s: Schedule): number {
  const n = Number(s.everyHours)
  return Number.isFinite(n) && n >= 1 && n <= 24 ? Math.floor(n) : 4
}

/** The latest daily/weekly slot at or before `now`. */
export function lastSlot(s: Schedule, now: Date): Date | null {
  if (s.kind === 'daily') {
    const today = atTime(now, s.time)
    return today.getTime() <= now.getTime() ? today : atTime(addDays(now, -1), s.time)
  }
  if (s.kind === 'weekly') {
    const days = weekdays(s)
    for (let i = 0; i <= 7; i++) {
      const day = addDays(now, -i)
      if (!days.includes(day.getDay())) continue
      const t = atTime(day, s.time)
      if (t.getTime() <= now.getTime()) return t
    }
  }
  return null
}

/** The next time the plan will run on its own, or null for manual plans. */
export function nextRun(s: Schedule, now: Date, lastAttempt: Date | null): Date | null {
  switch (s.kind) {
    case 'manual':
      return null
    case 'hourly': {
      if (!lastAttempt) return now
      const next = new Date(lastAttempt.getTime() + everyHours(s) * HOUR)
      return next.getTime() < now.getTime() ? now : next
    }
    case 'daily': {
      const today = atTime(now, s.time)
      return today.getTime() > now.getTime() ? today : atTime(addDays(now, 1), s.time)
    }
    case 'weekly': {
      const days = weekdays(s)
      for (let i = 0; i <= 7; i++) {
        const day = addDays(now, i)
        if (!days.includes(day.getDay())) continue
        const t = atTime(day, s.time)
        if (t.getTime() > now.getTime()) return t
      }
      return null
    }
  }
}

export interface DueState {
  due: boolean
  /** The slot passed a while ago (AVIkeep was closed): this run is a catch-up. */
  catchUp: boolean
}

/**
 * Whether a scheduled run is owed now. `lastAttempt` is when the plan last
 * started a run (whatever came of it); `createdAt` keeps a new plan from
 * running for slots that passed before it existed.
 */
export function dueState(s: Schedule, now: Date, lastAttempt: Date | null, createdAt: Date): DueState {
  if (s.kind === 'manual') return { due: false, catchUp: false }
  if (s.kind === 'hourly') {
    const period = everyHours(s) * HOUR
    const since = lastAttempt ?? createdAt
    const slot = since.getTime() + period
    // A minute of slack so a run that started a few seconds late is not "early" next time.
    const due = now.getTime() >= slot - 60_000
    return { due, catchUp: due && now.getTime() - slot > CATCH_UP_AFTER }
  }
  const slot = lastSlot(s, now)
  if (!slot || slot.getTime() < createdAt.getTime()) return { due: false, catchUp: false }
  const due = !lastAttempt || lastAttempt.getTime() < slot.getTime()
  return { due, catchUp: due && now.getTime() - slot.getTime() > CATCH_UP_AFTER }
}

/**
 * How long without a successful backup before a plan counts as overdue: the
 * schedule's own period plus a day of slack, so a closed laptop over a weekend
 * does not cry wolf for a daily plan, but a week of silence does.
 */
export function overdueAfterMs(s: Schedule): number | null {
  switch (s.kind) {
    case 'manual': return null
    case 'hourly': return everyHours(s) * HOUR + DAY
    case 'daily': return 2 * DAY
    case 'weekly': {
      const days = weekdays(s).slice().sort((a, b) => a - b)
      let gap = 7
      if (days.length > 1) {
        gap = 0
        for (let i = 0; i < days.length; i++) {
          const next = i + 1 < days.length ? days[i + 1] : days[0] + 7
          gap = Math.max(gap, next - days[i])
        }
      }
      return (gap + 1) * DAY
    }
  }
}
