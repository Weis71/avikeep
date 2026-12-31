import { useCallback, useEffect, useState } from 'react'

/**
 * Something that can fill the screen. The whole page is asked to, not the one
 * element: a browser shows nothing but the element itself then, and no window,
 * menu or message of the app would be visible over it. The element fills the
 * page by its own style while `on`, also where the browser refuses the rest.
 */
export function useFullWindow() {
  const [on, setOn] = useState(false)

  useEffect(() => {
    if (!on) return
    const onChange = () => { if (!document.fullscreenElement) setOn(false) }
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'Escape' || e.defaultPrevented || document.fullscreenElement || document.querySelector('[aria-modal="true"], [role="menu"]')) return
      setOn(false)
    }
    document.addEventListener('fullscreenchange', onChange)
    document.addEventListener('keydown', onKey)
    return () => {
      document.removeEventListener('fullscreenchange', onChange)
      document.removeEventListener('keydown', onKey)
      if (document.fullscreenElement) void document.exitFullscreen().catch(() => {})
    }
  }, [on])

  const toggle = useCallback(() => {
    if (!on) void document.documentElement.requestFullscreen?.().catch(() => {})
    setOn(!on)
  }, [on])
  return { on, toggle }
}
