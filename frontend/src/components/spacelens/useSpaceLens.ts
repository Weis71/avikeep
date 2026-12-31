/**
 * Loads what Space Lens shows of one space, in two requests:
 *
 *   insights  exact totals over every file (required)
 *   index     every file and folder with its size (the map and the lists)
 *
 * Without the totals there is nothing to show. Without the index the totals
 * still stand, and what needs file names says so. While it looks again, what
 * is on the screen stays there.
 */
import { useCallback, useEffect, useRef, useState } from 'react'
import { spacesApi, type Insights, type TrashEntry } from '../../api'
import { useFilesChanged } from '../../services/fileChanges'
import { buildLensIndex, type LensIndex } from '../../utils/spaceLensAnalysis'

/** The most the server hands out at once: the folders, then the files changed last. */
export const INDEX_MOST = 20_000

export interface LensData {
  report: Insights
  index: LensIndex | null
  /** "Old" and "due" are counted from here, so that lists do not shift while one reads. */
  loadedAt: number
}

export function useSpaceLens(space: string) {
  const [data, setData] = useState<LensData | null>(null)
  const [failed, setFailed] = useState(false)
  const [refreshing, setRefreshing] = useState(true)
  /** One more after each load, for panels with data of their own. */
  const [version, setVersion] = useState(0)
  const asked = useRef(0)

  const reload = useCallback(async (): Promise<boolean> => {
    const mine = ++asked.current
    setRefreshing(true)
    const [report, index] = await Promise.allSettled([spacesApi.insights(space), spacesApi.index(space, INDEX_MOST)])
    if (mine !== asked.current) return true // a later answer counts
    setRefreshing(false)
    setFailed(report.status === 'rejected')
    if (report.status === 'rejected') return false
    setData({
      report: report.value.data,
      index: index.status === 'fulfilled' ? buildLensIndex(index.value.data) : null,
      loadedAt: Date.now(),
    })
    setVersion((v) => v + 1)
    return true
  }, [space])

  useEffect(() => {
    void reload()
    return () => { asked.current += 1 }
  }, [reload])
  useFilesChanged(() => { void reload() })

  return { data, failed, refreshing, version, reload }
}

// ─── Trash ──────────────────────────────────────────────────────────────────

const PAGE = 1000
const PAGES = 5

/** Everything in the space's Trash, and again whenever `version` changes. */
export function useTrash(space: string, version: number) {
  const [items, setItems] = useState<TrashEntry[] | null>(null)
  const [failed, setFailed] = useState(false)
  const asked = useRef(0)

  const reload = useCallback(async () => {
    const mine = ++asked.current
    try {
      const all: TrashEntry[] = []
      for (let page = 0; page < PAGES; page += 1) {
        const { data } = await spacesApi.trash(space, PAGE, all.length)
        if (mine !== asked.current) return
        all.push(...data.items)
        if (!data.more) break
      }
      setItems(all)
      setFailed(false)
    } catch {
      if (mine === asked.current) setFailed(true)
    }
  }, [space])

  useEffect(() => { void reload() }, [reload, version])

  return { items, failed, reload }
}
