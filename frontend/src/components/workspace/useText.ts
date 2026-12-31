import { useCallback, useEffect, useRef, useState, useSyncExternalStore } from 'react'
import { useLanguage } from '../../context/LanguageContext'
import { useRealtimeConnected, useWorkspaceEvents } from '../../context/RealtimeContext'
import { useToast } from '../../context/ToastContext'
import { beforeSigningOut, onLeaving } from '../../utils/leaving'
import { refusalOf } from '../../utils/refusal'
import { WORKSPACE_PROVIDERS } from '../../utils/workspace/localProvider'
import { selectProvider } from '../../utils/workspace/provider'
import type { DocumentModel } from '../../utils/workspace/provider'
import type { Library, OpenDocument } from './library'
import { Saving } from './saving'
import type { SaveState } from './saving'

/** The texts that are open, and those that were closed before the server had
 *  all of it: they go on trying, and are there again when somebody comes back. */
const texts = new Map<string, Saving>()

/** Whether something typed into this document is not on the server. */
export const unsavedText = (id: string): boolean => !!texts.get(id)?.pending

if (typeof window !== 'undefined') {
  window.addEventListener('beforeunload', (e) => { if ([...texts.keys()].some(unsavedText)) e.preventDefault() })
  window.addEventListener('online', () => { for (const s of texts.values()) void s.now() })
  beforeSigningOut(() => Promise.all([...texts.values()].map((s) => s.now())))
  onLeaving(() => { for (const s of texts.values()) s.giveUp(); texts.clear() })
}

/** Nobody shows this text any more. It goes on being saved, and whoever left it
 *  is told when that does not work. */
function leftAlone(id: string, saving: Saving, tell: () => void): void {
  const nobody = () => {}
  saving.onText = nobody
  let told = false
  const look = () => {
    if (texts.get(id) !== saving || saving.onText !== nobody) return stop() // it was opened again
    const state = saving.get()
    if (!saving.pending) { texts.delete(id); return stop() }
    if (told || (state.is !== 'conflict' && state.is !== 'stopped' && state.is !== 'failed')) return
    told = true
    tell()
    // There is no document to come back to.
    if (state.is === 'stopped' && refusalOf(state.why).code === 'NOT_FOUND') saving.giveUp()
  }
  const stop = saving.subscribe(look)
  void saving.now()
  look()
}

/**
 * The text of a document, open here, and what saves it. `active` is false while
 * it is somewhere else (in the Office editor).
 */
export function useText(library: Library, { id, kind, title }: OpenDocument, active: boolean) {
  const { t } = useLanguage()
  const { showToast } = useToast()
  const [open, setOpen] = useState<{ saving: Saving; model: DocumentModel } | null>(null)
  const [failed, setFailed] = useState<unknown>(null)
  const [turn, setTurn] = useState(0)
  const saving = open?.saving ?? null
  /** For what happens after this is gone. */
  const now = useRef({ title, t, showToast })
  now.current = { title, t, showToast }

  useEffect(() => {
    if (!active) return
    let over = false
    let mine: Saving | null = null
    const provider = selectProvider(WORKSPACE_PROVIDERS, kind)
    // Whatever comes from outside is cleaned before it is shown.
    const show = (one: Saving, model: unknown) => {
      mine = one
      texts.set(id, one)
      one.onText = (text) => {
        try { setOpen({ saving: one, model: provider.normalizeModel(kind, JSON.parse(text)) }) } catch (err) { setFailed(err) }
      }
      setOpen({ saving: one, model: provider.normalizeModel(kind, model) })
    }
    const kept = texts.get(id)
    if (kept?.pending) show(kept, kept.pending)
    else {
      void (async () => {
        try {
          const opened = await Saving.open({
            read: () => library.readText(id),
            write: (text, revision, restored) => library.writeText(id, text, revision, restored),
          })
          if (!over) show(opened.saving, JSON.parse(opened.text))
        } catch (err) {
          if (!over) setFailed(err)
        }
      })()
    }
    return () => {
      over = true
      setOpen(null)
      setFailed(null)
      if (!mine) return
      leftAlone(id, mine, () => {
        const { t: text, title: name, showToast: tell } = now.current
        tell(text('workspace.toast.notSaved', { name: name.trim() || text('workspace.untitled') }), 'error')
      })
    }
  }, [library, id, kind, active, turn])

  useWorkspaceEvents((event) => {
    if (event.document_id === id && (event.kind === 'document.updated' || event.kind === 'document.rekeyed')) saving?.heard(event.revision ?? Infinity)
  })
  // Nobody told this page what happened while the connection was gone.
  const connected = useRealtimeConnected()
  const wasConnected = useRef(connected)
  useEffect(() => {
    if (connected && !wasConnected.current) void saving?.look()
    wasConnected.current = connected
  }, [connected, saving])

  // Ctrl+S, for whoever does not trust what saves by itself.
  useEffect(() => {
    if (!saving) return
    const onKey = (e: KeyboardEvent) => {
      if (!(e.ctrlKey || e.metaKey) || e.altKey || e.key.toLowerCase() !== 's') return
      e.preventDefault()
      void saving.now()
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [saving])

  return {
    model: open?.model ?? null,
    /** Why the text could not be opened. */
    failed,
    retry: useCallback(() => { setFailed(null); setTurn((n) => n + 1) }, []),
    saving,
    state: useSyncExternalStore(saving?.subscribe ?? nobody, saving?.get ?? idle),
    change: useCallback((model: DocumentModel) => {
      if (!saving) return
      setOpen({ saving, model })
      saving.changed(model)
    }, [saving]),
  }
}

const IDLE: SaveState = { is: 'idle' }
const nobody = () => () => {}
const idle = () => IDLE
