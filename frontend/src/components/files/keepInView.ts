/**
 * Brings a row into view and keeps it there for a moment while the page above
 * it settles: what loads after the list pushes the row back to the edge. Any
 * scroll, click, touch or key from the person stops it at once. Returns a stop.
 */
export function keepInView(row: HTMLElement, ms = 1500): () => void {
  row.scrollIntoView({ block: 'center' })
  let box = row.parentElement
  while (box && !/(auto|scroll)/.test(getComputedStyle(box).overflowY)) box = box.parentElement
  if (!box) return () => {}
  const scroller = box
  const observer = new ResizeObserver(() => {
    const r = row.getBoundingClientRect()
    const b = scroller.getBoundingClientRect()
    if (r.top < b.top || r.bottom > b.bottom) row.scrollIntoView({ block: 'center' })
  })
  for (const child of Array.from(scroller.children)) observer.observe(child)
  const PERSON = ['wheel', 'touchstart', 'pointerdown'] as const
  const stop = () => {
    observer.disconnect()
    window.clearTimeout(timer)
    for (const ev of PERSON) scroller.removeEventListener(ev, stop)
    window.removeEventListener('keydown', stop)
  }
  for (const ev of PERSON) scroller.addEventListener(ev, stop, { passive: true })
  window.addEventListener('keydown', stop)
  const timer = window.setTimeout(stop, ms)
  return stop
}
