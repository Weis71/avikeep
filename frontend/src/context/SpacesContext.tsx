import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { spacesApi, type Space } from '../api'
import { filesChanged, useFilesChanged } from '../services/fileChanges'
import { useNotificationEvents } from './RealtimeContext'

/**
 * The places files can be in: one's own files, the team folders one was let
 * into, and spaces an administrator has open for a while. Kept in one place
 * because the navigation, every page of Files and the pickers show them, with
 * how full they are.
 */

interface SpacesValue {
  /** null until the first answer. */
  personal: Space | null
  teams: Space[]
  /** Open visits of an administrator. */
  visits: Space[]
  loaded: boolean
  /** The last try failed; what is shown may be old. */
  failed: boolean
  byId: (id: string) => Space | undefined
  reload: () => Promise<void>
}

const SpacesContext = createContext<SpacesValue | null>(null)

/** Looked at again after this long, a page may show what is no longer true. */
const STALE_AFTER_MS = 60_000

export function SpacesProvider({ children }: { children: ReactNode }) {
  const [spaces, setSpaces] = useState<Space[] | null>(null)
  const [failed, setFailed] = useState(false)
  const asked = useRef(0)

  const reload = useCallback(async () => {
    const mine = ++asked.current
    try {
      const { data } = await spacesApi.list()
      if (mine !== asked.current) return // a later answer counts
      setSpaces(data.spaces)
      setFailed(false)
    } catch {
      if (mine === asked.current) setFailed(true)
    }
  }, [])

  useEffect(() => { void reload() }, [reload])
  useFilesChanged(() => { void reload() })

  // What somebody is given access to comes with a message.
  useNotificationEvents(filesChanged)

  // Others work in the same folders. Nothing tells this page, so it looks again
  // when somebody comes back to it.
  useEffect(() => {
    let left = 0
    const onChange = () => {
      if (document.hidden) left = Date.now()
      else if (left && Date.now() - left > STALE_AFTER_MS) filesChanged()
    }
    document.addEventListener('visibilitychange', onChange)
    return () => document.removeEventListener('visibilitychange', onChange)
  }, [])

  const value = useMemo<SpacesValue>(() => {
    const all = spaces ?? []
    return {
      personal: all.find((s) => s.mine) ?? null,
      teams: all.filter((s) => s.kind === 'team' && !s.visit),
      visits: all.filter((s) => s.visit),
      loaded: spaces !== null,
      failed,
      byId: (id) => all.find((s) => s.id === id),
      reload,
    }
  }, [spaces, failed, reload])

  return <SpacesContext.Provider value={value}>{children}</SpacesContext.Provider>
}

export function useSpaces(): SpacesValue {
  const value = useContext(SpacesContext)
  if (!value) throw new Error('useSpaces is only for what is inside the app shell')
  return value
}
