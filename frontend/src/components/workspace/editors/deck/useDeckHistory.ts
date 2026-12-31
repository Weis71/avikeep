// deck/useDeckHistory.ts — undo and redo for a deck.
//
// The deck is immutable, so a history entry is just the previous object (the
// picture table is shared between entries, not copied). Changes that belong
// together — the keystrokes of one burst of typing, the steps of one nudge —
// carry the same group key and become one entry while they keep coming.
//
// A change that did not come from here (somebody else's, the assistant's, an
// earlier version) starts a new history. Going back past it would put the whole
// deck from before over what somebody else did; for that there are the versions.

import { useCallback, useRef, useState } from 'react'
import type { PresentationBody } from '../../../../utils/workspace/localProvider'

const LIMIT = 200
const GROUP_WINDOW_MS = 1200

export interface DeckHistory {
  commit: (next: PresentationBody, group?: string) => void
  undo: () => void
  redo: () => void
  canUndo: boolean
  canRedo: boolean
  /** Ends the current group, so the next change starts a new entry. */
  seal: () => void
}

export function useDeckHistory(body: PresentationBody, onChange: (next: PresentationBody) => void): DeckHistory {
  const past = useRef<PresentationBody[]>([])
  const future = useRef<PresentationBody[]>([])
  const known = useRef(body)
  const group = useRef<{ key: string; at: number } | null>(null)
  const [, bump] = useState(0)

  if (body !== known.current) {
    past.current = []
    future.current = []
    group.current = null
    known.current = body
  }

  const commit = useCallback((next: PresentationBody, key?: string) => {
    if (next === known.current) return
    const now = Date.now()
    const g = group.current
    const joins = !!key && !!g && g.key === key && now - g.at < GROUP_WINDOW_MS
    if (!joins) {
      past.current.push(known.current)
      if (past.current.length > LIMIT) past.current.shift()
    }
    group.current = key ? { key, at: now } : null
    future.current = []
    known.current = next
    onChange(next)
    bump((n) => n + 1)
  }, [onChange])

  const undo = useCallback(() => {
    const prev = past.current.pop()
    if (!prev) return
    future.current.push(known.current)
    group.current = null
    known.current = prev
    onChange(prev)
    bump((n) => n + 1)
  }, [onChange])

  const redo = useCallback(() => {
    const next = future.current.pop()
    if (!next) return
    past.current.push(known.current)
    group.current = null
    known.current = next
    onChange(next)
    bump((n) => n + 1)
  }, [onChange])

  const seal = useCallback(() => { group.current = null }, [])

  return { commit, undo, redo, seal, canUndo: past.current.length > 0, canRedo: future.current.length > 0 }
}
