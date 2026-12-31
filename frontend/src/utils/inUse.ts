// What counts as somebody using the app although nothing is pressed or moved
// in this page. The idle limit (components/account/IdleGuard.tsx) asks here.

const reasons = new Set<() => boolean>()
const INPUT = 'avikeep:input'

/** Counts as use for as long as `busy` says so: something somebody started and
 *  waits for, such as an upload. */
export function inUseWhile(busy: () => boolean): () => void {
  reasons.add(busy)
  return () => { reasons.delete(busy) }
}

export const inUse = (): boolean => [...reasons].some((busy) => busy())

/** Input in a frame, which keeps its keys and clicks to itself. */
export const inputInFrame = () => { window.dispatchEvent(new Event(INPUT)) }

export function onInputInFrame(tell: () => void): () => void {
  window.addEventListener(INPUT, tell)
  return () => window.removeEventListener(INPUT, tell)
}
