// components/home/useHomeData.ts — what Home reads besides its lists of files.
//
// Every source has an honest "not known" state. A card whose data failed to
// load says so or stays quiet; it never fills the gap with a guess.

import { useCallback, useEffect, useRef, useState } from 'react'
import { passkeysApi, spacesApi, type Insights } from '../../api'
import { onDocumentsChanged } from '../../services/documentChanges'
import { useFilesChanged } from '../../services/fileChanges'
import { loadDocumentTitles, type DocSummary } from './documentTitles'

export type Loadable<T> =
  | { status: 'loading' }
  | { status: 'ready'; data: T }
  | { status: 'error' }

export type DocsState = Loadable<DocSummary[]> | { status: 'locked' }

export interface HomeData {
  /** What fills one's own space. */
  insights: Loadable<Insights>
  /** null while loading or when the list is unavailable. */
  passkeyCount: number | null
  docs: DocsState
}

export function useHomeData(userId: string, space: string, getAccountKey: () => Uint8Array | null): HomeData {
  const [insights, setInsights] = useState<Loadable<Insights>>({ status: 'loading' })
  const [passkeyCount, setPasskeyCount] = useState<number | null>(null)
  const [docs, setDocs] = useState<DocsState>({ status: 'loading' })

  const asked = useRef(0)
  const loadInsights = useCallback(() => {
    const mine = ++asked.current
    spacesApi.insights(space)
      .then(({ data }) => { if (mine === asked.current) setInsights({ status: 'ready', data }) })
      .catch(() => { if (mine === asked.current) setInsights((prev) => (prev.status === 'ready' ? prev : { status: 'error' })) })
  }, [space])
  useEffect(() => {
    loadInsights()
    return () => { asked.current += 1 }
  }, [loadInsights])
  // The ring follows uploads and deletions without a reload.
  useFilesChanged(loadInsights)

  useEffect(() => {
    let live = true
    passkeysApi.list()
      .then(({ data }) => { if (live) setPasskeyCount(data.passkeys.length) })
      .catch(() => { if (live) setPasskeyCount(null) })
    return () => { live = false }
  }, [userId])

  useEffect(() => {
    let live = true
    const load = () => {
      loadDocumentTitles(userId, getAccountKey)
        .then((list) => { if (live) setDocs({ status: 'ready', data: list }) })
        .catch((err: unknown) => {
          if (live) setDocs({ status: err instanceof Error && err.message === 'locked' ? 'locked' : 'error' })
        })
    }
    load()
    const stop = onDocumentsChanged(load)
    return () => { live = false; stop() }
  }, [userId, getAccountKey])

  return { insights, passkeyCount, docs }
}
