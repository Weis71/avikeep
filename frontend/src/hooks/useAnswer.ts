import { useCallback, useEffect, useRef, useState } from 'react'

/**
 * What one request answers.
 *
 * `key` says what is asked about: another one starts over. `reload` looks again
 * and leaves what is on the screen until the new answer is there. With `every`
 * it also looks again by itself, that many seconds apart, while the page is in
 * front; `ask` is told, so that such a request does not count as somebody using
 * the app.
 */
export function useAnswer<T>(key: string, ask: (background: boolean) => Promise<{ data: T }>, every = 0) {
  const [state, setState] = useState<{ key: string; data: T | null; error: unknown }>({ key, data: null, error: null })
  const [busy, setBusy] = useState(false)
  const now = useRef({ key, ask })
  now.current = { key, ask }
  const turn = useRef(0)
  const waiting = useRef(false)

  const look = useCallback(async (background = false) => {
    if (background && waiting.current) return
    const mine = ++turn.current
    const { key: asked, ask: question } = now.current
    waiting.current = !background
    if (!background) setBusy(true)
    try {
      const { data } = await question(background)
      if (mine === turn.current) setState({ key: asked, data, error: null })
    } catch (error) {
      // One that fails in the background says nothing: the next one may work.
      if (mine === turn.current && !background) setState((s) => ({ key: asked, data: s.key === asked ? s.data : null, error }))
    } finally {
      if (mine === turn.current) { waiting.current = false; setBusy(false) }
    }
  }, [])

  useEffect(() => {
    void look()
    // eslint-disable-next-line react-hooks/exhaustive-deps -- a counter, not an element: the newest value is the right one
    return () => { turn.current++; waiting.current = false }
  }, [key, look])
  useEffect(() => {
    if (!every) return
    const timer = setInterval(() => { if (document.visibilityState === 'visible') void look(true) }, every * 1000)
    return () => clearInterval(timer)
  }, [every, look])

  const current = state.key === key ? state : { data: null, error: null }
  return {
    data: current.data as T | null,
    /** Why the last try failed. What was there before stays. */
    error: current.error,
    loading: current.data === null && current.error === null,
    busy,
    reload: useCallback(() => look(), [look]),
    /** For an answer that came another way. */
    set: useCallback((data: T) => {
      turn.current++
      waiting.current = false
      setBusy(false)
      setState({ key: now.current.key, data, error: null })
    }, []),
  }
}
