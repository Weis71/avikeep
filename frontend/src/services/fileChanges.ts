// Files are listed in several places at once: a folder, Home, a search. Whoever
// changes something says so here, and every list on the screen loads itself
// anew. A thousand uploads one after another are not a thousand reloads.
import { useEffect, useRef } from 'react'

const listeners = new Set<() => void>()
const REST = 700 // ms between two rounds
let last = -Infinity // by a clock that nobody sets back
let planned: ReturnType<typeof setTimeout> | undefined

export function filesChanged(): void {
  if (planned !== undefined) return
  planned = setTimeout(() => {
    planned = undefined
    last = performance.now()
    for (const tell of [...listeners]) tell()
  }, Math.max(0, last + REST - performance.now()))
}

export function onFilesChanged(tell: () => void): () => void {
  listeners.add(tell)
  return () => { listeners.delete(tell) }
}

export function useFilesChanged(tell: () => void): void {
  const now = useRef(tell)
  now.current = tell
  useEffect(() => onFilesChanged(() => now.current()), [])
}
