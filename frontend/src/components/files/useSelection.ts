import { useCallback, useMemo, useRef, useState } from 'react'
import type { Item } from '../../api'

/**
 * What is ticked in a list. Only what the list still shows counts: something
 * that went away meanwhile must not be moved or deleted unseen.
 */
export function useSelection<T extends { id: string }>(items: readonly T[]) {
  const [ids, setIds] = useState<ReadonlySet<string>>(new Set())
  const last = useRef<string | null>(null)
  const list = useMemo(() => items.filter((i) => ids.has(i.id)), [items, ids])

  /** `range`: everything from the one ticked last up to this one. */
  const toggle = useCallback((id: string, range = false) => {
    setIds((now) => {
      const next = new Set(now)
      const from = items.findIndex((i) => i.id === last.current)
      const to = items.findIndex((i) => i.id === id)
      if (range && from >= 0 && to >= 0) for (const i of items.slice(Math.min(from, to), Math.max(from, to) + 1)) next.add(i.id)
      else if (!next.delete(id)) next.add(id)
      return next
    })
    last.current = id
  }, [items])

  const all = items.length > 0 && list.length === items.length
  return {
    list,
    has: (id: string) => ids.has(id),
    toggle,
    all,
    some: list.length > 0 && !all,
    toggleAll: () => { last.current = null; setIds(all ? new Set() : new Set(items.map((i) => i.id))) },
    clear: useCallback(() => { last.current = null; setIds(new Set()) }, []),
  }
}

export type Selection = ReturnType<typeof useSelection<Item>>
