import { useCallback, useMemo, useState } from 'react'
import { SECTIONS, emptyQuery } from './model'
import type { BrowseIntent, BrowseQuery, SectionId, ViewMode } from './model'

const SECTION_KEY = 'avikeep-workspace-section'
const VIEW_KEY = 'avikeep-workspace-view'

const stored = (key: string): string | null => {
  try { return localStorage.getItem(key) } catch { return null }
}
const store = (key: string, value: string) => {
  try { localStorage.setItem(key, value) } catch { /* it is only a preference */ }
}

export type Browse = ReturnType<typeof useBrowse>

/** What of the library is looked at, and how. It stays while a document is open. */
export function useBrowse() {
  const [query, setQuery] = useState<BrowseQuery>(() =>
    emptyQuery(SECTIONS.find((s) => s.id === stored(SECTION_KEY))?.id ?? 'home'))
  const [view, setView] = useState<ViewMode>(() => (stored(VIEW_KEY) === 'list' ? 'list' : 'grid'))
  /** The panel with the filters is open. */
  const [panel, setPanel] = useState(false)

  const change = useCallback((to: Partial<BrowseQuery>) => setQuery((q) => ({ ...q, ...to })), [])
  const goTo = useCallback((section: SectionId) => {
    store(SECTION_KEY, section)
    setQuery((q) => ({ ...q, section, folderId: section === 'folders' ? q.folderId : null }))
  }, [])

  return useMemo(() => ({
    query, view, panel,
    change,
    goTo,
    setPanel,
    setView: (to: ViewMode) => { store(VIEW_KEY, to); setView(to) },
    /** Shows exactly what is asked for: nothing chosen before still counts. */
    show: (intent: BrowseIntent) => {
      const section = intent.section ?? 'all'
      store(SECTION_KEY, section)
      setPanel(!!intent.statuses?.length)
      setQuery((q) => ({
        ...emptyQuery(section),
        search: intent.search ?? '',
        kinds: new Set(intent.kinds),
        statuses: new Set(intent.statuses),
        folderId: intent.folderId ?? null,
        sort: q.sort,
      }))
    },
    clear: () => change({ search: '', kinds: new Set(), statuses: new Set(), tags: new Set(), folderId: null }),
  }), [query, view, panel, change, goTo])
}
