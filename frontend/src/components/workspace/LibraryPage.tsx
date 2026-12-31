import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import type { MutableRefObject } from 'react'
import { AlertTriangle, ShieldCheck } from 'lucide-react'
import { useAuth } from '../../context/AuthContext'
import { useLanguage } from '../../context/LanguageContext'
import { ActionDialog, Button, EmptyState, Notice, PageHeader, Spinner, TabBar, useWindow } from '../ui'
import BrowseView from './BrowseView'
import CreateMenu from './CreateMenu'
import type { DocumentHandlers } from './DocumentCard'
import DocumentMenu from './DocumentMenu'
import type { DocumentDoings, OpenMenu } from './DocumentMenu'
import FolderDialog from './FolderDialog'
import type { FolderDoings } from './FolderStrip'
import { IconImport } from './icons'
import type { Library, LibraryState } from './library'
import { SECTIONS, allTags, emptyQuery, selectDocuments } from './model'
import type { SectionId, WorkspaceDoc, WorkspaceFolderView } from './model'
import SharedWithMe from './SharedWithMe'
import TagEditor from './TagEditor'
import type { Browse } from './useBrowse'
import { workspaceErrorText } from './workspaceError'
import WorkspaceHome from './WorkspaceHome'

/** All private documents: Home, lists, folders, and what others shared. */
export default function LibraryPage({ library, state, act, browse, scrolled, onImport, onShare, onOffice }: {
  library: Library | null
  state: LibraryState
  act: (change: Promise<unknown> | undefined) => void
  browse: Browse
  /** How far down the page was before a document was opened. */
  scrolled: MutableRefObject<number>
  onImport: () => void
  onShare: (id: string) => void
  /** Give a document to the Office editor, or take it back. */
  onOffice: (doc: WorkspaceDoc) => void
}) {
  const { t } = useLanguage()
  const { me } = useAuth()
  const { docs, folders } = state
  const { query, change, goTo } = browse
  const [menu, setMenu] = useState<OpenMenu | null>(null)
  const [renaming, setRenaming] = useState<string | null>(null)
  const tagging = useWindow<WorkspaceDoc>()
  const removing = useWindow<WorkspaceDoc>()
  const folder = useWindow<WorkspaceFolderView | null>()
  const removingFolder = useWindow<WorkspaceFolderView>()
  const errorText = (err: unknown) => workspaceErrorText(err, t)

  const box = useRef<HTMLDivElement>(null)
  const ready = !!docs
  useLayoutEffect(() => { if (ready && box.current) box.current.scrollTop = scrolled.current }, [ready, scrolled])

  // One that was deleted elsewhere would leave an empty list behind.
  const gone = !!docs && !!query.folderId && !folders.some((f) => f.id === query.folderId)
  useEffect(() => { if (gone) change({ folderId: null }) }, [gone, change])

  const on = useMemo<DocumentHandlers>(() => ({
    star: (doc) => act(library?.star(doc.id, !doc.starred)),
    share: (doc) => onShare(doc.id),
    renamed: (doc, title) => {
      setRenaming(null)
      if (title !== null) act(library?.rename(doc.id, title))
    },
    menu: (doc, at) => setMenu({ id: doc.id, at }),
  }), [library, act, onShare])

  const doings: DocumentDoings = {
    rename: (doc) => setRenaming(doc.id),
    tags: tagging.show,
    status: (doc, status) => act(library?.setStatus(doc.id, status)),
    move: (doc, to) => act(library?.move(doc.id, to)),
    share: on.share,
    office: onOffice,
    remove: removing.show,
  }

  const onFolder: FolderDoings = {
    choose: (id) => change({ folderId: id }),
    drop: (id, to) => { if (docs?.find((d) => d.id === id)?.folder_id !== to) act(library?.move(id, to)) },
    add: () => folder.show(null),
    change: folder.show,
    remove: removingFolder.show,
  }

  const tabs = useMemo(() => {
    const count = (id: SectionId): number | null => {
      if (id === 'home' || !docs) return null
      if (id === 'folders') return folders.length
      return selectDocuments(docs, emptyQuery(id)).length
    }
    return SECTIONS.map(({ id, icon: Icon, labelKey }) => ({
      key: id,
      label: t(labelKey),
      icon: <Icon className="h-4 w-4" />,
      badge: (id === 'shared' ? state.shared?.length : count(id))?.toString(),
    }))
  }, [docs, folders.length, state.shared, t])

  return (
    <div
      ref={box}
      data-testid="workspace-library"
      onScroll={(e) => { scrolled.current = e.currentTarget.scrollTop }}
      className="min-h-0 flex-1 overflow-auto [scrollbar-gutter:stable]"
    >
      <div className="mx-auto max-w-[1500px] px-4 pb-10 sm:px-6 lg:px-8">
        <PageHeader
          flush
          eyebrow={<><ShieldCheck className="h-3.5 w-3.5 text-success" aria-hidden="true" />{t('workspace.e2eeBadge')}</>}
          title={t('nav.workspace')}
          description={t('workspace.subtitle')}
          actions={(
            <>
              <Button leadingIcon={<IconImport className="h-4 w-4" />} disabled={!library} onClick={onImport}>{t('workspace.import')}</Button>
              <CreateMenu onFolder={() => folder.show(null)} onImport={onImport} />
            </>
          )}
        />

        {state.replaced && <div className="mt-6"><Notice tone="danger">{t('workspace.err.replaced')}</Notice></div>}

        <div className="mb-6 mt-6">
          <TabBar tabs={tabs} value={query.section} onChange={goTo} label={t('nav.workspace')} idBase="workspace" />
        </div>

        <div role="tabpanel" id={`workspace-panel-${query.section}`} aria-labelledby={`workspace-tab-${query.section}`}>
          {query.section === 'shared' ? <SharedWithMe state={state} library={library} act={act} />
            : !docs ? <NotThere state={state} library={library} />
              : query.section === 'home' ? (
                <WorkspaceHome
                  docs={docs}
                  folders={folders}
                  identity={state.sharing?.identity ?? null}
                  onCreateFolder={() => folder.show(null)}
                  onImport={onImport}
                  onBrowse={browse.show}
                />
              ) : (
                <BrowseView docs={docs} folders={folders} browse={browse} on={on} onFolder={onFolder} active={menu?.id} renaming={renaming} onImport={onImport} />
              )}
        </div>
      </div>

      <DocumentMenu
        open={menu}
        doc={docs?.find((d) => d.id === menu?.id)}
        folders={folders}
        office={!!me?.company.office_editor}
        go={setMenu}
        on={doings}
      />
      {tagging.about && (
        <TagEditor
          key={`tags ${tagging.key}`}
          doc={tagging.about}
          known={allTags(docs ?? [])}
          open={tagging.open}
          onClose={tagging.hide}
          save={async (tags) => library?.setTags(tagging.about!.id, tags)}
        />
      )}
      {removing.about && (
        <ActionDialog
          key={`remove ${removing.key}`}
          open={removing.open}
          onClose={removing.hide}
          title={t('workspace.deleteTitle', { name: removing.about.title || t('workspace.untitled') })}
          confirm={t('workspace.deleteForGood')}
          danger
          run={async () => library?.remove(removing.about!.id)}
          errorText={errorText}
        >
          <p className="text-sm text-content-secondary">{t('workspace.deleteBody')}</p>
          {removing.about.share_count > 0 && <Notice tone="warning">{t('workspace.deleteShared', { n: removing.about.share_count })}</Notice>}
        </ActionDialog>
      )}
      {folder.key > 0 && (
        <FolderDialog
          key={`folder ${folder.key}`}
          folder={folder.about}
          open={folder.open}
          onClose={folder.hide}
          save={async (name, color) => {
            if (folder.about) return library?.changeFolder(folder.about.id, name, color)
            await library?.createFolder(name, color)
            goTo('folders')
          }}
        />
      )}
      {removingFolder.about && (
        <ActionDialog
          key={`remove folder ${removingFolder.key}`}
          open={removingFolder.open}
          onClose={removingFolder.hide}
          size="sm"
          title={t('workspace.deleteFolderTitle', { name: removingFolder.about.name || t('workspace.untitledFolder') })}
          description={t('workspace.deleteFolderBody')}
          confirm={t('workspace.deleteFolder')}
          danger
          run={async () => library?.removeFolder(removingFolder.about!.id)}
          errorText={errorText}
        />
      )}
    </div>
  )
}

/** While the documents are being read and opened, or why they were not. */
export function NotThere({ state, library }: { state: LibraryState; library: Library | null }) {
  const { t } = useLanguage()
  if (!state.failed) return <div className="grid place-items-center py-24"><Spinner size="lg" label={t('common.loading')} /></div>
  return (
    <EmptyState
      icon={<AlertTriangle className="h-6 w-6" />}
      title={t('workspace.loadError')}
      description={workspaceErrorText(state.failed, t)}
      action={<Button onClick={() => void library?.retry()}>{t('common.retry')}</Button>}
    />
  )
}
