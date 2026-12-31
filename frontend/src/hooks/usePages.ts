import { useCallback, useEffect, useRef, useState } from 'react'

/** Part of a list, as the server hands it out. */
export interface Page<T> { items: T[]; more: boolean }

/** Asks for `limit` things from `offset` on. */
export type LoadPage<P> = (offset: number, limit: number, signal: AbortSignal) => Promise<P>

interface State<T, P> { key: string; head: P | null; items: T[]; more: boolean; error: unknown }

/**
 * A long list, loaded page by page.
 *
 * `key` says what is listed: another one starts over. `reload` looks again
 * without taking away what is on the screen, as far down as it was open. `head`
 * is the first page's whole answer, for lists that say more than their items.
 */
export function usePages<T extends { id: string }, P extends Page<T>>(key: string, load: LoadPage<P>, size = 100, most = 1000) {
  const [state, setState] = useState<State<T, P>>({ key, head: null, items: [], more: false, error: null })
  const [busy, setBusy] = useState(false)
  const now = useRef({ key, load, state })
  now.current = { key, load, state }
  const under = useRef<AbortController | null>(null)

  const ask = useCallback(async (offset: number) => {
    under.current?.abort()
    const stop = under.current = new AbortController()
    const { key: asked, load: loadPage, state: had } = now.current
    const same = had.key === asked
    const wanted = offset > 0 || !same ? size : Math.max(size, had.items.length)
    setBusy(true)
    try {
      const pages: P[] = []
      let got = 0
      do {
        const page = await loadPage(offset + got, Math.min(wanted - got, most), stop.signal)
        pages.push(page)
        got += page.items.length
        if (page.items.length === 0) break
      } while (got < wanted && pages[pages.length - 1].more)
      if (stop.signal.aborted) return
      const found = pages.flatMap((p) => p.items)
      const more = pages[pages.length - 1].more
      setState((s) => {
        if (offset === 0) return { key: asked, head: pages[0], items: found, more, error: null }
        // Something new above moved the rest down: what is there already is not
        // listed twice.
        const there = new Set(s.items.map((i) => i.id))
        return { ...s, items: [...s.items, ...found.filter((i) => !there.has(i.id))], more, error: null }
      })
    } catch (error) {
      if (stop.signal.aborted) return
      setState((s) => (s.key === asked ? { ...s, error } : { key: asked, head: null, items: [], more: false, error }))
    } finally {
      if (under.current === stop) setBusy(false)
    }
  }, [size, most])

  useEffect(() => {
    void ask(0)
    return () => under.current?.abort()
  }, [key, ask])

  const current = state.key === key ? state : { head: null, items: [] as T[], more: false, error: null }
  return {
    head: current.head,
    items: current.items,
    more: current.more,
    /** Why the last try failed. What was there before stays. */
    error: current.error,
    /** Nothing to show yet. */
    loading: current.head === null && current.error === null,
    busy,
    reload: useCallback(() => { void ask(0) }, [ask]),
    loadMore: useCallback(() => { void ask(now.current.state.items.length) }, [ask]),
  }
}
