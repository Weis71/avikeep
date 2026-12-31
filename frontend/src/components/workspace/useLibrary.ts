import { useCallback, useEffect, useRef, useState, useSyncExternalStore } from 'react'
import { useAccountKey } from '../../context/AccountKeyContext'
import { useAuth } from '../../context/AuthContext'
import { useLanguage } from '../../context/LanguageContext'
import { useRealtimeConnected, useWorkspaceEvents } from '../../context/RealtimeContext'
import { useToast } from '../../context/ToastContext'
import { onDocumentsChanged } from '../../services/documentChanges'
import { ROLE_EDITOR } from '../../utils/workspace/grant'
import { forgetDocumentTitles } from '../home/documentTitles'
import { Library, NOTHING_YET } from './library'
import { workspaceErrorText } from './workspaceError'

/** Left alone for this long, the lists may show what is no longer true. */
const STALE_AFTER_MS = 60_000

/**
 * The documents of whoever is signed in, for as long as the Workspace is open,
 * with what others do to them. `act` is for changes that are shown at once: it
 * says why when one did not happen.
 */
export function useLibrary() {
  const { t } = useLanguage()
  const { showToast } = useToast()
  const { user } = useAuth()
  const { getAccountKey } = useAccountKey()
  const userId = user!.id
  const [library, setLibrary] = useState<Library | null>(null)

  useEffect(() => {
    let over = false
    const key = getAccountKey()
    if (!key) return // the app asks for the password first (UnlockGate)
    void Library.open(userId, key).then((opened) => {
      if (over) return
      setLibrary(opened)
      void opened.read()
    })
    return () => { over = true; setLibrary(null) }
  }, [userId, getAccountKey])

  const state = useSyncExternalStore(library?.subscribe ?? nobody, library?.get ?? nothing)

  // Home and the search bar keep opened titles for a moment.
  useEffect(() => { forgetDocumentTitles(); return forgetDocumentTitles }, [state.docs])

  const act = useCallback((change: Promise<unknown> | undefined) => {
    change?.catch((err) => showToast(workspaceErrorText(err, t), 'error'))
  }, [showToast, t])

  useWorkspaceEvents((event) => {
    void library?.heard(event).then((news) => {
      if (!news) return
      const name = news.title.trim() || t('workspace.untitled')
      showToast(news.what === 'roleChanged'
        ? t('workspace.toast.roleChanged', { name, role: t(news.role === ROLE_EDITOR ? 'workspace.share.roleEditor' : 'workspace.share.roleViewer') })
        : t(`workspace.toast.${news.what}`, { name }), 'info')
    })
  })

  // The assistant may still be at work in the background.
  useEffect(() => library ? onDocumentsChanged(() => void library.read()) : undefined, [library])

  // What happened while the connection was gone, or while nobody looked, nobody
  // told this page.
  const connected = useRealtimeConnected()
  const wasConnected = useRef(connected)
  useEffect(() => {
    if (connected && !wasConnected.current) void library?.read()
    wasConnected.current = connected
  }, [connected, library])
  useEffect(() => {
    let left = 0
    const onChange = () => {
      if (document.hidden) left = Date.now()
      else if (left && Date.now() - left > STALE_AFTER_MS) void library?.read()
    }
    document.addEventListener('visibilitychange', onChange)
    return () => document.removeEventListener('visibilitychange', onChange)
  }, [library])

  return { library, state, act }
}

const nobody = () => () => {}
const nothing = () => NOTHING_YET
