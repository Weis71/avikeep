import { useEffect } from 'react'

/**
 * Reserves the scrollbar's width on the page while the calling page is open.
 *
 * Pages that scroll the whole document (Settings, Administration, Support) are
 * centred. When one of their sections is short enough to need no scrollbar,
 * the scrollbar disappears, the page gains its width, and everything centred
 * jumps sideways by half of it. Reserving the space keeps every section at the
 * same place.
 *
 * It is set on <html> only while such a page is mounted: the main app never
 * scrolls the document (its views scroll inside their own areas, which reserve
 * the space themselves), so a permanent rule would leave an empty strip down
 * the right edge of every other screen.
 */
export function useStableScrollbarGutter() {
  useEffect(() => {
    const root = document.documentElement
    const before = root.style.getPropertyValue('scrollbar-gutter')
    root.style.setProperty('scrollbar-gutter', 'stable')
    return () => {
      if (before) root.style.setProperty('scrollbar-gutter', before)
      else root.style.removeProperty('scrollbar-gutter')
    }
  }, [])
}
