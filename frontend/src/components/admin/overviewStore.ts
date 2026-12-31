import { useEffect, useSyncExternalStore } from 'react'
import { overviewApi, type OverviewAnswer } from '../../api'

/*
 * The overview's numbers. The page shows them, and the panel beside every page
 * of Administration shows two of them as badges, so there is one copy.
 */

interface Known { data: OverviewAnswer | null; error: unknown; busy: boolean }
let known: Known = { data: null, error: null, busy: false }
let asking: Promise<void> | null = null
const listeners = new Set<() => void>()

function say(change: Partial<Known>) {
  known = { ...known, ...change }
  listeners.forEach((tell) => tell())
}

/** Looks again: something that is counted there has changed. */
export function reloadOverview(): Promise<void> {
  asking ??= (async () => {
    say({ busy: true })
    try {
      say({ data: (await overviewApi.get()).data, error: null })
    } catch (error) {
      say({ error })
    } finally {
      asking = null
      say({ busy: false })
    }
  })()
  return asking
}

const subscribe = (tell: () => void) => {
  listeners.add(tell)
  return () => { listeners.delete(tell) }
}

/** `fresh`: looks again when it comes up, and not only the first time. */
export function useOverview(fresh = false) {
  const now = useSyncExternalStore(subscribe, () => known)
  useEffect(() => { if (fresh || !known.data) void reloadOverview() }, [fresh])
  return now
}
