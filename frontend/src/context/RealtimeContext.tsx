import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { socketAddress } from '../api'
import { useAuth } from './AuthContext'

// The live connection: one socket per tab while somebody is signed in, through
// which the server says that something changed (backend/internal/live).
//
// It never says what. Whoever listens reads the thing again through the API,
// which checks whether they may: the worst a wrong message can do is to cause a
// request that is refused.

/** What a change to a document is about (backend/internal/api/documents.go). */
export interface WorkspaceEvent {
  kind:
    | 'share.granted' | 'share.revoked' | 'share.role_changed' | 'access.changed'
    | 'document.updated' | 'document.renamed' | 'document.rekeyed' | 'document.mode_changed' | 'document.collab_session_ended'
  document_id?: string
  revision?: number
  epoch?: number
  role?: number
  actor_id?: string
}

/** A confidential space changed, or who is in it. */
export interface VaultEvent { kind: 'spaces' }

interface Messages {
  workspace: WorkspaceEvent
  vault: VaultEvent
  notification: null
}
type Kind = keyof Messages
type Listener<K extends Kind> = (event: Messages[K]) => void

interface RealtimeValue {
  subscribe: <K extends Kind>(kind: K, listener: Listener<K>) => () => void
  connected: boolean
}

const RealtimeContext = createContext<RealtimeValue | null>(null)

const RETRY_FIRST_MS = 1_000
const RETRY_MOST_MS = 30_000
/** The server closes the connection with this when the session or the policy no
 *  longer allows it. */
const ACCESS_CHANGED = 4403

export function RealtimeProvider({ children }: { children: ReactNode }) {
  const { me, refreshUser } = useAuth()
  // The server takes connections only from those who may use the app.
  const who = me && !me.step && !me.blocked ? me.user.id : null
  const [connected, setConnected] = useState(false)
  const listeners = useRef(new Map<Kind, Set<Listener<Kind>>>())

  const subscribe = useCallback(<K extends Kind>(kind: K, listener: Listener<K>) => {
    const all = listeners.current.get(kind) ?? new Set()
    listeners.current.set(kind, all)
    all.add(listener as Listener<Kind>)
    return () => { all.delete(listener as Listener<Kind>) }
  }, [])

  useEffect(() => {
    if (!who) return
    let over = false
    let socket: WebSocket | null = null
    let timer: number | undefined
    let tries = 0

    const connect = () => {
      timer = undefined
      // The session cookie goes with it; nothing secret is in the address.
      socket = new WebSocket(socketAddress('/ws'))
      socket.onopen = () => { tries = 0; setConnected(true) }
      socket.onmessage = ({ data }) => {
        let message: { type?: Kind; payload?: unknown }
        try { message = JSON.parse(data) } catch { return }
        for (const listener of listeners.current.get(message.type as Kind) ?? []) {
          try { listener(message.payload as never) } catch (err) { console.error(err) }
        }
      }
      socket.onclose = ({ code }) => {
        socket = null
        if (over) return
        setConnected(false)
        tries++
        // A browser does not say why a connection was refused. So after a few,
        // or when the server said so, ask whether somebody is still signed in.
        if (code === ACCESS_CHANGED || tries % 4 === 0) void refreshUser()
        // By chance, so that not everybody comes back in the same moment when a
        // server starts again.
        timer = window.setTimeout(connect, Math.random() * Math.min(RETRY_FIRST_MS * 2 ** tries, RETRY_MOST_MS))
      }
    }

    // A sleeping computer or a tab in the background loses its connection
    // without a word: look again when it wakes up.
    const wake = () => {
      if (document.visibilityState !== 'visible' || (socket && socket.readyState <= WebSocket.OPEN)) return
      window.clearTimeout(timer)
      tries = 0
      connect()
    }

    connect()
    document.addEventListener('visibilitychange', wake)
    window.addEventListener('online', wake)
    return () => {
      over = true
      window.clearTimeout(timer)
      document.removeEventListener('visibilitychange', wake)
      window.removeEventListener('online', wake)
      socket?.close()
      setConnected(false)
    }
  }, [who, refreshUser])

  const value = useMemo(() => ({ subscribe, connected }), [subscribe, connected])
  return <RealtimeContext.Provider value={value}>{children}</RealtimeContext.Provider>
}

/** Runs the newest handler for every message of a kind. */
function useMessages<K extends Kind>(kind: K, handler: Listener<K>) {
  const subscribe = useContext(RealtimeContext)?.subscribe
  const newest = useRef(handler)
  newest.current = handler
  useEffect(() => subscribe?.(kind, (event) => newest.current(event)), [subscribe, kind])
}

/** A document, or somebody's access to one, changed. */
export const useWorkspaceEvents = (handler: Listener<'workspace'>) => useMessages('workspace', handler)
/** There is a new notification. */
export const useNotificationEvents = (handler: () => void) => useMessages('notification', handler)
/** The person's confidential spaces changed. */
export const useVaultEvents = (handler: Listener<'vault'>) => useMessages('vault', handler)

/** Whether live messages arrive at the moment. */
export function useRealtimeConnected(): boolean {
  return useContext(RealtimeContext)?.connected ?? false
}
