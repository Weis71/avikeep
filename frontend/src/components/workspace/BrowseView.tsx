import { useRef, useState } from 'react'
import { X } from 'lucide-react'
import { useNavigate } from 'react-router-dom'
import { useLanguage } from '../../context/LanguageContext'
import { useSearchKey } from '../../hooks/useSearchKey'
import { newDocumentPath } from '../../utils/places'
import { Button, EmptyState } from '../ui'
import BrowseControls from './BrowseControls'
import { DocumentCard, DocumentListHeader, DocumentRow } from './DocumentCard'
import type { DocumentHandlers } from './DocumentCard'
import FolderStrip from './FolderStrip'
import type { FolderDoings } from './FolderStrip'
import { IconDocument, IconImport, IconSearch, IconSharedByMe } from './icons'
import { KIND_META } from './kinds'
import { selectDocuments } from './model'
import type { WorkspaceDoc, WorkspaceFolderView } from './model'
import type { Browse } from './useBrowse'

/** So many at first, and so many more each time. */
const PAGE = 100

/** One's own documents, searched, filtered and in order. */
export default function BrowseView({ docs, folders, browse, on, onFolder, active, renaming, onImport }: {
  docs: WorkspaceDoc[]
  folders: WorkspaceFolderView[]
  browse: Browse
  on: DocumentHandlers
  onFolder: FolderDoings
  /** The document whose menu is open. */
  active?: string
  renaming: string | null
  onImport: () => void
}) {
  const { t } = useLanguage()
  const { query, view, change } = browse
  const field = useRef<HTMLInputElement>(null)
  const [more, setMore] = useState({ of: query, count: PAGE })
  const most = more.of === query ? more.count : PAGE
  useSearchKey(field)

  const found = selectDocuments(docs, query)
  const folderOf = new Map(folders.map((f) => [f.id, f]))
  const one = (doc: WorkspaceDoc) => ({
    doc, on, folder: folderOf.get(doc.folder_id ?? ''), renaming: renaming === doc.id, active: active === doc.id,
  })

  return (
    <>
      <BrowseControls docs={docs} browse={browse} searchField={field} />
      {query.section === 'folders' && (
        <div className="mb-5">
          <FolderStrip folders={folders} chosen={query.folderId} unfiled={docs.filter((d) => !d.folder_id).length} on={onFolder} />
        </div>
      )}

      {found.length === 0 ? <Nothing docs={docs} browse={browse} onImport={onImport} /> : (
        <>
          {view === 'grid' ? (
            <ul className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4">
              {found.slice(0, most).map((doc) => <DocumentCard key={doc.id} {...one(doc)} />)}
            </ul>
          ) : (
            <div className="overflow-hidden rounded-xl border border-line bg-surface shadow-xs">
              <DocumentListHeader sort={query.sort} onSort={(sort) => change({ sort })} />
              <ul>{found.slice(0, most).map((doc) => <DocumentRow key={doc.id} {...one(doc)} />)}</ul>
            </div>
          )}
          {found.length > most && (
            <div className="mt-5 text-center">
              <Button onClick={() => setMore({ of: query, count: most + PAGE })}>{t('common.showMore')}</Button>
            </div>
          )}
        </>
      )}
    </>
  )
}

/** Why there is nothing: no documents at all, none shared, or none that fits. */
function Nothing({ docs, browse: { query, clear }, onImport }: { docs: WorkspaceDoc[]; browse: Browse; onImport: () => void }) {
  const { t } = useLanguage()
  const navigate = useNavigate()
  if (!docs.length) {
    return (
      <EmptyState
        icon={<IconDocument className="h-6 w-6" />}
        title={t('workspace.empty.title')}
        description={t('workspace.empty.body')}
        action={<Button variant="primary" onClick={() => navigate(newDocumentPath('document'))}>{t(KIND_META.document.labelKey)}</Button>}
        secondaryAction={<Button leadingIcon={<IconImport className="h-4 w-4" />} onClick={onImport}>{t('workspace.import')}</Button>}
      />
    )
  }
  const narrowed = !!(query.search || query.kinds.size || query.statuses.size || query.tags.size || query.folderId)
  if (query.section === 'sharedByMe' && !narrowed) {
    return <EmptyState icon={<IconSharedByMe className="h-6 w-6" />} title={t('workspace.section.sharedByMe')} description={t('workspace.sharedByMe.empty')} />
  }
  return (
    <EmptyState
      icon={<IconSearch className="h-6 w-6" />}
      title={t('workspace.noResults')}
      description={narrowed ? t('workspace.noResultsBody') : undefined}
      action={narrowed ? <Button leadingIcon={<X className="h-3.5 w-3.5" />} onClick={clear}>{t('workspace.clearFilters')}</Button> : undefined}
    />
  )
}
