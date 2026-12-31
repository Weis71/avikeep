import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react'
import { AlertTriangle } from 'lucide-react'
import { workspaceApi } from '../../../api'
import type { CollabSessionWire } from '../../../api'
import { useLanguage } from '../../../context/LanguageContext'
import { useRealtimeConnected, useWorkspaceEvents } from '../../../context/RealtimeContext'
import { inputInFrame } from '../../../utils/inUse'
import { refusalOf } from '../../../utils/refusal'
import { Button, EmptyState, Notice, Spinner } from '../../ui'
import { workspaceErrorText } from '../workspaceError'

/** What the frame says (public/office-frame.js). */
type Said = 'waiting' | 'shown' | 'open' | 'edited' | 'lost' | 'outdated' | 'broken' | 'unavailable'

/** How long the editor may take to appear … */
const APPEARS_MS = 45_000
/** … and then to open the document. Somebody may have to type its password. */
const OPENS_MS = 180_000
const PAUSE_MS = 3_000
const PAUSE_MOST_MS = 30_000
const TRIES = 8

const keyOf = (session: CollabSessionWire | null) => (session?.config as { document?: { key?: string } } | undefined)?.document?.key

/**
 * The Office editor, for a document that the server can read. What is written
 * in it goes to the Office service, and from there to our server: nothing is
 * encrypted or saved here.
 *
 * Every round is a new session in a new frame. The service ends sessions: when
 * the last writer leaves, when it restarts, after an hour without a sign of
 * life. An editor whose session is over goes on looking healthy while nothing
 * that is typed into it is kept, so it is taken away at once.
 */
export default function OfficeEditor({ documentId, title, onPrivate }: {
  documentId: string
  title: string
  /** The document is end-to-end encrypted again. */
  onPrivate: () => void
}) {
  const { t, currentLanguage } = useLanguage()
  const [round, setRound] = useState(0)
  const [session, setSession] = useState<CollabSessionWire | null>(null)
  const [phase, setPhase] = useState<'loading' | 'reconnecting' | 'closing' | 'shown' | 'open'>('loading')
  const [error, setError] = useState('')
  /** Some of the last edits are only in the editor. */
  const [unsaved, setUnsaved] = useState(false)
  const frame = useRef<HTMLIFrameElement>(null)
  const failures = useRef(0)
  const timer = useRef<number>()
  const now = useRef({ session, onPrivate, t })
  now.current = { session, onPrivate, t }

  /** Another round, after a pause that grows while nothing comes of them. */
  const again = useCallback((why: 'reconnecting' | 'closing') => {
    window.clearTimeout(timer.current)
    setPhase(why)
    if (++failures.current > TRIES) return setError(now.current.t('workspace.collab.engineFailed'))
    timer.current = window.setTimeout(() => setRound((n) => n + 1), Math.min(PAUSE_MS * 2 ** (failures.current - 1), PAUSE_MOST_MS))
  }, [])

  useEffect(() => {
    let over = false
    setSession(null)
    setError('')
    workspaceApi.collabSession(documentId, currentLanguage).then(({ data }) => {
      if (over) return
      setSession(data)
      timer.current = window.setTimeout(() => again('reconnecting'), APPEARS_MS)
    }, (err: unknown) => {
      if (over) return
      const { status, code } = refusalOf(err)
      if (code === 'NOT_COLLABORATIVE') now.current.onPrivate()
      else if (code === 'OFFICE_CLOSING') again('closing')
      else if (status === 0 || status === 429 || (status >= 500 && code !== 'COLLAB_DISABLED')) again('reconnecting')
      else setError(workspaceErrorText(err, now.current.t))
    })
    return () => { over = true; window.clearTimeout(timer.current) }
  }, [documentId, currentLanguage, round, again])

  /** Whether this is still the session that is on. Nobody tells those who only
   *  read, and what we tell gets lost with the connection. */
  const check = useCallback(async () => {
    const mine = now.current.session
    if (!mine) return
    try {
      const { data } = await workspaceApi.officeState(documentId)
      if (now.current.session !== mine) return
      setUnsaved(data.unsaved)
      if (data.key === keyOf(mine)) return
      setPhase('reconnecting')
      setRound((n) => n + 1)
    } catch (err) {
      if (refusalOf(err).code === 'NOT_COLLABORATIVE') now.current.onPrivate()
    }
  }, [documentId])
  useWorkspaceEvents((event) => {
    if (event.document_id === documentId && (event.kind === 'document.collab_session_ended' || event.kind === 'document.updated')) void check()
  })
  const connected = useRealtimeConnected()
  useEffect(() => { if (connected) void check() }, [connected, check])
  useEffect(() => {
    const onWake = () => { if (!document.hidden) void check() }
    document.addEventListener('visibilitychange', onWake)
    return () => document.removeEventListener('visibilitychange', onWake)
  }, [check])

  // Before the frame can say its first word.
  useLayoutEffect(() => {
    if (!session) return
    const onMessage = ({ source, data }: MessageEvent<{ office?: Said } | undefined>) => {
      const there = frame.current?.contentWindow
      if (!there || source !== there) return
      switch (data?.office) {
        // The frame has no origin that could be named here.
        case 'waiting': return there.postMessage({ api: session.api_path, config: { ...session.config, token: session.token } }, '*')
        case 'shown':
          setPhase('shown')
          window.clearTimeout(timer.current)
          timer.current = window.setTimeout(() => again('reconnecting'), OPENS_MS)
          return
        case 'open':
          setPhase('open')
          window.clearTimeout(timer.current)
          failures.current = 0
          return void check()
        case 'edited': return inputInFrame()
        case 'lost': case 'outdated': case 'unavailable': return again('reconnecting')
        case 'broken':
          window.clearTimeout(timer.current)
          return setError(now.current.t('workspace.collab.engineError'))
      }
    }
    window.addEventListener('message', onMessage)
    return () => window.removeEventListener('message', onMessage)
  }, [session, again, check])

  useEffect(() => {
    const leave = () => workspaceApi.leaveOffice(documentId)
    window.addEventListener('pagehide', leave)
    return () => { window.removeEventListener('pagehide', leave); leave() }
  }, [documentId])

  if (error) {
    return (
      <div className="flex flex-1 items-center justify-center overflow-auto">
        <EmptyState
          icon={<AlertTriangle className="h-5 w-5" />}
          title={error}
          action={<Button onClick={() => { failures.current = 0; setPhase('loading'); setRound((n) => n + 1) }}>{t('common.retry')}</Button>}
        />
      </div>
    )
  }
  return (
    <div className="flex min-w-0 flex-1 flex-col" data-testid="office-editor" data-phase={phase}>
      {(session?.storage_full || unsaved) && (
        <div className="shrink-0 border-b border-line p-3">
          <Notice tone="warning">{t(session?.storage_full ? 'workspace.collab.storageFull' : 'workspace.collab.unsaved')}</Notice>
        </div>
      )}
      <div className="relative min-h-0 flex-1">
        {session && (
          <iframe
            key={round}
            ref={frame}
            src="/office-frame.html"
            title={title || t('workspace.untitled')}
            // Without allow-same-origin: what runs in there is a stranger to
            // the app. The web server says the same for each page (nginx.conf).
            sandbox="allow-scripts allow-forms allow-popups allow-popups-to-escape-sandbox allow-modals allow-downloads"
            allow="fullscreen; clipboard-read; clipboard-write; autoplay"
            className="block h-full w-full border-0"
          />
        )}
        {phase !== 'shown' && phase !== 'open' && (
          <div role="status" className="absolute inset-0 flex flex-col items-center justify-center gap-3 bg-surface">
            <Spinner size="lg" label={null} />
            <p className="px-6 text-center text-xs text-content-tertiary">{t(`workspace.collab.${phase}`)}</p>
          </div>
        )}
      </div>
    </div>
  )
}
