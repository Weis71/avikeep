// The page is about to be loaded anew because the session is over or somebody
// else signed in. What still runs in it stops and forgets whose it was, without
// asking whether the page may be left.
const EVENT = 'avikeep:leaving'
/** Nobody waits longer than this for the last things to be sent. */
const MOST_MS = 5000

const first = new Set<() => Promise<unknown>>()

/** Something that has to reach the server while the session still holds. */
export function beforeSigningOut(send: () => Promise<unknown>): void { first.add(send) }

/** Sends it, when somebody signs out. */
export async function lastThings(): Promise<void> {
  if (!first.size) return
  await Promise.race([Promise.allSettled([...first].map((send) => send())), new Promise((go) => setTimeout(go, MOST_MS))])
}

export const announceLeaving = () => { window.dispatchEvent(new Event(EVENT)) }

/** For parts that live as long as the page. */
export function onLeaving(stop: () => void): void {
  if (typeof window !== 'undefined') window.addEventListener(EVENT, stop)
}
