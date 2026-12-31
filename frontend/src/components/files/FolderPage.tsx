import { useRef, useState, type DragEvent } from 'react'
import { Link, useParams } from 'react-router-dom'
import { ChevronRight, FilePlus2, FolderOpen, FolderPlus, FolderUp, Info, Upload, UserPlus } from 'lucide-react'
import { spacesApi, type FolderListing, type Item } from '../../api'
import { useAuth } from '../../context/AuthContext'
import { useLanguage } from '../../context/LanguageContext'
import { usePages } from '../../hooks/usePages'
import { useFilesChanged } from '../../services/fileChanges'
import { folderPath, PLACES } from '../../utils/places'
import { refusalOf } from '../../utils/refusal'
import { useFilesGoHere, useShell } from '../shell/shell'
import { Badge, Button, Dropdown, EmptyState, PageHeader, cn } from '../ui'
import BulkBar from './BulkBar'
import { useItemActions, type PlaceRef } from './ItemActions'
import ItemTable, { DRAGGED_ITEMS } from './ItemTable'
import { canEdit, canManage, spaceName } from './names'
import { useSelection } from './useSelection'
import VisitBanner from './VisitBanner'

const SORT_KEY = 'avikeep-files-sort'
const readSort = () => { try { return localStorage.getItem(SORT_KEY) || 'name' } catch { return 'name' } }

/** A folder, or the top of a space: one's own files, or a team folder. */
export default function FolderPage() {
  const { me } = useAuth()
  const { space = me!.storage.space_id, folder } = useParams()
  // One page for all of them, but another folder starts afresh.
  return <Folder key={`${space}/${folder ?? ''}`} space={space} folder={folder ?? null} />
}

function Folder({ space: id, folder }: { space: string; folder: string | null }) {
  const { t } = useLanguage()
  const actions = useItemActions()
  const [sort, setSort] = useState(readSort)
  const list = usePages<Item, FolderListing>(
    `${id}/${folder ?? ''}?${sort}`,
    async (offset, limit, signal) => (await spacesApi.items(id, { parent: folder, sort, limit, offset, signal })).data,
    200,
  )
  useFilesChanged(list.reload)
  // While another order loads, the page stays as it was.
  const last = useRef<{ head: FolderListing | null; items: Item[] }>({ head: null, items: [] })
  if (list.head) last.current = { head: list.head, items: list.items }
  const { head, items } = last.current
  const selection = useSelection(items)
  const here = head ? head.folder ?? head.space : null
  const name = !head ? '' : head.folder ? head.folder.name : spaceName(head.space, t)
  const edit = !!here && canEdit(here)
  const place: PlaceRef = { space: id, folder, name }
  useFilesGoHere(edit ? place : null)

  if (!head && list.error && [400, 403, 404].includes(refusalOf(list.error).status)) {
    return (
      <EmptyState
        className="flex-1"
        icon={<FolderOpen className="h-6 w-6" />}
        title={t('files.gone')}
        description={t('files.goneHint')}
        action={<Link to={PLACES.files} className="text-sm font-medium text-content underline underline-offset-4">{t('files.toMine')}</Link>}
      />
    )
  }

  const upload = (id?: string) => edit && <UploadButton id={id} />
  const newFolder = (id?: string) => edit && (
    <Button id={id} leadingIcon={<FolderPlus className="h-4 w-4" />} onClick={() => actions.newFolder(place)}>{t('files.newFolder')}</Button>
  )
  const shareable = head && here && canManage(here) && !head.space.visit && (head.folder || head.space.kind === 'team')
  return (
    <>
      {head?.space.visit && <VisitBanner space={head.space} />}
      <PageHeader
        eyebrow={head ? <Trail head={head} /> : t('files.title')}
        title={name || ' '}
        description={head && !edit ? <Badge>{t('files.lookOnly')}</Badge> : head?.space.kind === 'team' && !head.folder ? head.space.description || undefined : undefined}
        actions={head && (
          <>
            {head.folder && <Button variant="ghost" aria-label={t('files.details')} title={t('files.details')} onClick={() => actions.details(head.folder!)}><Info className="h-4 w-4" aria-hidden /></Button>}
            {shareable && <Button leadingIcon={<UserPlus className="h-4 w-4" />} onClick={() => actions.share(head.folder ? { item: head.folder } : { space: head.space })}>{t('action.share')}</Button>}
            {newFolder('new-folder-btn')}
            {upload('upload-btn')}
          </>
        )}
      />
      <BulkBar selection={selection} />
      <ItemTable
        items={items}
        selection={selection}
        loading={!head && list.loading}
        error={list.error}
        onRetry={list.reload}
        more={list.more}
        busy={list.busy}
        onMore={list.loadMore}
        sort={sort}
        onSort={(next) => { setSort(next); try { localStorage.setItem(SORT_KEY, next) } catch { /* only for now */ } }}
        movable={edit}
        people={head?.space.kind === 'team' || !head?.space.mine}
        empty={(
          <EmptyState
            icon={<FolderOpen className="h-6 w-6" />}
            title={t(edit ? 'files.emptyTitle' : 'files.emptyLook')}
            description={edit ? t('files.emptyHint') : undefined}
            action={upload()}
            secondaryAction={newFolder()}
          />
        )}
      />
    </>
  )
}

/** The way to a folder. Rows can be dropped onto each part of it. */
function Trail({ head }: { head: FolderListing }) {
  const { t } = useLanguage()
  const actions = useItemActions()
  const [over, setOver] = useState('')
  const { space, folder, path } = head
  const steps = !folder ? [] : [...(space.role ? [{ id: '', name: spaceName(space, t) }] : []), ...path.slice(0, -1)]

  const drop = (e: DragEvent, step: { id: string; name: string }) => {
    setOver('')
    try {
      const ids = new Set(JSON.parse(e.dataTransfer.getData(DRAGGED_ITEMS)) as string[])
      const items = head.items.filter((i) => ids.has(i.id))
      e.preventDefault()
      actions.moveInto(items, { space: space.id, folder: step.id || null, name: step.name })
    } catch { /* something else was dropped */ }
  }
  return (
    <nav aria-label={t('files.way')} className="contents">
      <Link to={space.kind === 'team' || space.mine ? PLACES.files : PLACES.shared} className="transition-colors hover:text-content">{t('files.title')}</Link>
      {steps.map((s) => (
        <span key={s.id} className="contents">
          <ChevronRight className="h-3 w-3 shrink-0" aria-hidden />
          <Link
            to={space.mine && !s.id ? PLACES.files : folderPath(space.id, s.id)}
            onDragOver={(e) => { if (e.dataTransfer.types.includes(DRAGGED_ITEMS)) { e.preventDefault(); setOver(s.id || 'top') } }}
            onDragLeave={() => setOver('')}
            onDrop={(e) => drop(e, s)}
            className={cn('max-w-[14rem] truncate rounded-sm transition-colors hover:text-content', over === (s.id || 'top') && 'bg-surface-selected text-content outline outline-1 outline-offset-2 outline-[var(--color-accent)]')}
          >
            {s.name}
          </Link>
        </span>
      ))}
    </nav>
  )
}

function UploadButton({ id }: { id?: string }) {
  const { t } = useLanguage()
  const { upload } = useShell()
  return (
    <Dropdown
      align="end"
      label={t('action.upload')}
      trigger={(props) => <Button id={id} variant="primary" leadingIcon={<Upload className="h-4 w-4" />} {...props}>{t('action.upload')}</Button>}
      items={[
        { id: 'files', label: t('files.uploadFiles'), icon: <FilePlus2 className="h-4 w-4" />, onSelect: () => upload('files') },
        { id: 'folder', label: t('files.uploadFolder'), icon: <FolderUp className="h-4 w-4" />, onSelect: () => upload('folder') },
      ]}
    />
  )
}
