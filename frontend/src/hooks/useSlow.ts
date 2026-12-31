import { useEffect, useState } from 'react'

/** Whether something has been going on for a noticeable time. What is over at
 *  once needs no placeholder that flashes up. */
export function useSlow(going: boolean, after = 200): boolean {
  const [slow, setSlow] = useState(false)
  useEffect(() => {
    if (!going) { setSlow(false); return }
    const timer = setTimeout(() => setSlow(true), after)
    return () => clearTimeout(timer)
  }, [going, after])
  return going && slow
}
