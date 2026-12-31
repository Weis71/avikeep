import { createContext, lazy, Suspense, useCallback, useContext, useMemo, useRef, useState, type ReactNode } from 'react'
import { useLocation, useNavigate } from 'react-router-dom'
import { Copy, Download, Eye, FolderInput, FolderOpen, Info, MapPin, Pencil, Star, StarOff, Trash2, UserPlus } from 'lucide-react'
import { itemsApi, type Item, type Space } from '../../api'
import { useAuth } from '../../context/AuthContext'
import { useLanguage } from '../../context/LanguageContext'
import { useToast } from '../../context/ToastContext'
import { filesChanged } from '../../services/fileChanges'
import { fileErrorText } from '../../utils/fileError'
import { saveAddress } from '../../utils/saveAddress'
import { previewOf } from '../../utils/fileTypes'
import { folderPath, itemPath } from '../../utils/places'
import { refusalOf } from '../../utils/refusal'
import { Button, ContextMenu, Dialog, type DropdownItem } from '../ui'
import AskName from './AskName'
import { canEdit, canManage } from './names'

const PlacePicker = lazy(() => import('./PlacePicker'))
const PreviewDialog = lazy(() => import('./PreviewDialog'))
const DetailsSheet = lazy(() => import('./DetailsSheet'))
const ShareDialog = lazy(() => import('./ShareDialog'))

/**
 * What can be done with files and folders, wherever they are listed: in a
 * folder, on Home, in a search, in Space Lens. The dialogs live here once, so
 * the same action looks and behaves the same everywhere.
 */

/** Where something is put. `name` is for the person: "Plans". */
export interface PlaceRef { space: string; folder: string | null; name: string }
export type SharedThing = { item: Item } | { space: Space }

interface ItemActionsValue {
  /** Goes to a folder, or shows a file. `among` are the files one can step
   *  through from there. */
  open: (item: Item, among?: readonly Item[]) => void
  menu: (at: { x: number; y: number }, items: readonly Item[], among?: readonly Item[]) => void
  download: (items: readonly Item[]) => void
  star: (items: readonly Item[], on: boolean) => void
  rename: (item: Item) => void
  newFolder: (place: PlaceRef) => void
  /** Asks where to. */
  move: (items: readonly Item[]) => void
  copy: (items: readonly Item[]) => void
  moveInto: (items: readonly Item[], to: PlaceRef) => void
  trash: (items: readonly Item[]) => void
  share: (what: SharedThing) => void
  details: (item: Item) => void
}

const ItemActionsContext = createContext<ItemActionsValue | null>(null)

export function useItemActions(): ItemActionsValue {
  const value = useContext(ItemActionsContext)
  if (!value) throw new Error('useItemActions is only for what is inside the app shell')
  return value
}

type How = 'move' | 'copy'
type Open =
  | { kind: 'rename'; item: Item }
  | { kind: 'folder'; place: PlaceRef }
  | { kind: 'place'; how: How; items: readonly Item[] }
  | { kind: 'taken'; how: How; items: readonly Item[]; to: PlaceRef }
  | { kind: 'trash'; items: readonly Item[] }
  | { kind: 'share'; what: SharedThing }
  | { kind: 'details'; item: Item }

/** The most things one ZIP file may be made of (GET /api/archive). */
const ARCHIVE_MOST = 100

export function ItemActionsProvider({ children }: { children: ReactNode }) {
  const { t } = useLanguage()
  const { me } = useAuth()
  const { showToast } = useToast()
  const navigate = useNavigate()
  const { pathname } = useLocation()
  const path = useRef(pathname)
  path.current = pathname

  const [menu, setMenu] = useState<{ at: { x: number; y: number }; items: readonly Item[]; among?: readonly Item[] } | null>(null)
  const [shown, setShown] = useState<{ item: Item; among: readonly Item[]; open: boolean } | null>(null)
  // Counted, so that every dialog starts afresh. What was there last stays
  // while it fades away.
  const [dialog, setDialog] = useState<{ n: number; is: Open; open: boolean } | null>(null)
  const show = useCallback((is: Open) => setDialog((d) => ({ n: (d?.n ?? 0) + 1, is, open: true })), [])
  const close = useCallback(() => setDialog((d) => d && { ...d, open: false }), [])

  const failed = useCallback((err: unknown) => showToast(fileErrorText(err, t), 'error'), [showToast, t])
  const named = useCallback((items: readonly Item[]) => (items.length === 1 ? t('common.quoted', { name: items[0].name }) : t('files.things', { count: items.length })), [t])

  /** Moves or copies. When it does not work, the picker stays open for another
   *  try. */
  const put = useCallback(async (how: How, items: readonly Item[], to: PlaceRef, both = false) => {
    const ids = items.map((i) => i.id)
    try {
      if (how === 'move') await itemsApi.move(ids, to.space, to.folder, both ? 'rename' : 'ask')
      else await itemsApi.copy(ids, to.space, to.folder)
      showToast(t(how === 'move' ? 'files.moved' : 'files.copied', { what: named(items), place: to.name }))
      filesChanged()
      close()
    } catch (err) {
      if (refusalOf(err).code === 'NAME_TAKEN' && how === 'move') show({ kind: 'taken', how, items, to })
      else failed(err)
    }
  }, [close, failed, named, show, showToast, t])

  const value = useMemo<ItemActionsValue>(() => ({
    open: (item, among) => {
      if (item.kind === 'folder') {
        const to = folderPath(item.space_id, item.id)
        navigate(to, { replace: path.current === to })
      } else setShown({ item, among: among?.length ? among : [item], open: true })
    },
    menu: (at, items, among) => setMenu({ at, items, among }),
    download: (items) => {
      if (items.length > ARCHIVE_MOST) { showToast(t('files.archiveMost', { most: ARCHIVE_MOST }), 'error'); return }
      const one = items.length === 1 && items[0].kind === 'file'
      saveAddress(one ? itemsApi.downloadAddress(items[0].id) : itemsApi.archiveAddress(items.map((i) => i.id)))
    },
    star: async (items, on) => {
      const done = await Promise.allSettled(items.filter((i) => i.starred !== on).map((i) => itemsApi.setStar(i.id, on)))
      const wrong = done.find((d) => d.status === 'rejected')
      if (wrong) failed(wrong.reason)
      filesChanged()
    },
    rename: (item) => show({ kind: 'rename', item }),
    newFolder: (place) => show({ kind: 'folder', place }),
    move: (items) => show({ kind: 'place', how: 'move', items }),
    copy: (items) => show({ kind: 'place', how: 'copy', items }),
    moveInto: (items, to) => { if (items.length) void put('move', items, to) },
    trash: (items) => show({ kind: 'trash', items }),
    share: (what) => show({ kind: 'share', what }),
    details: (item) => show({ kind: 'details', item }),
  }), [navigate, failed, put, show, showToast, t])

  // ── The menu ──
  const entries = (items: readonly Item[], among?: readonly Item[]): DropdownItem[] => {
    const [one] = items
    const single = items.length === 1
    const edit = items.every(canEdit)
    const icon = (Icon: typeof Eye) => <Icon className="h-4 w-4" />
    const list: (DropdownItem | false)[] = [
      single && one.kind === 'folder' && { id: 'open', label: t('files.open'), icon: icon(FolderOpen), onSelect: () => value.open(one) },
      single && one.kind === 'file' && { id: 'preview', label: t(previewOf(one.mime) ? 'action.preview' : 'files.open'), icon: icon(Eye), onSelect: () => value.open(one, among) },
      { id: 'download', label: t('action.download'), icon: icon(Download), onSelect: () => value.download(items) },
      single && !path.current.startsWith(folderPath(one.space_id, one.parent_id)) && { id: 'locate', label: t('files.locate'), icon: icon(MapPin), onSelect: () => navigate(itemPath(one)) },
      single && canManage(one) && !one.visit && { id: 'share', label: t('action.share'), icon: icon(UserPlus), onSelect: () => value.share({ item: one }), separatorBefore: true },
      {
        id: 'star', separatorBefore: !(single && canManage(one) && !one.visit),
        ...(items.every((i) => i.starred)
          ? { label: t('action.unstar'), icon: icon(StarOff), onSelect: () => value.star(items, false) }
          : { label: t('action.star'), icon: icon(Star), onSelect: () => value.star(items, true) }),
      },
      single && edit && { id: 'rename', label: t('action.rename'), icon: icon(Pencil), onSelect: () => value.rename(one), separatorBefore: true },
      edit && { id: 'move', label: t('files.moveTo'), icon: icon(FolderInput), onSelect: () => value.move(items), separatorBefore: !single },
      { id: 'copy', label: t('files.copyTo'), icon: icon(Copy), onSelect: () => value.copy(items), separatorBefore: !edit },
      single && { id: 'details', label: t('files.details'), icon: icon(Info), onSelect: () => value.details(one) },
      edit && { id: 'trash', label: t('files.toTrash'), icon: icon(Trash2), onSelect: () => value.trash(items), destructive: true, separatorBefore: true },
    ]
    return list.filter((i): i is DropdownItem => !!i)
  }

  const d = dialog?.is
  const n = dialog?.n
  const isOpen = dialog?.open ?? false

  return (
    <ItemActionsContext.Provider value={value}>
      {children}

      <ContextMenu
        at={menu?.at ?? null}
        onClose={() => setMenu(null)}
        title={menu ? (menu.items.length === 1 ? menu.items[0].name : t('bulk.selected', { count: menu.items.length })) : ''}
        label={t('table.actions')}
        items={menu ? entries(menu.items, menu.among) : []}
      />

      {d?.kind === 'rename' && (
        <AskName
          key={n}
          open={isOpen}
          title={t(d.item.kind === 'folder' ? 'files.renameFolder' : 'files.renameFile')}
          label={t('files.newName')}
          start={d.item.name}
          file={d.item.kind === 'file'}
          confirm={t('action.rename')}
          onClose={close}
          save={async (name) => { await itemsApi.rename(d.item.id, name); filesChanged() }}
        />
      )}
      {d?.kind === 'folder' && (
        <AskName
          key={n}
          open={isOpen}
          title={t('files.newFolder')}
          description={t('files.newFolderIn', { place: d.place.name })}
          label={t('modal.folderNamePlaceholder')}
          start=""
          confirm={t('common.create')}
          onClose={close}
          save={async (name) => { await itemsApi.createFolder(d.place.space, d.place.folder, name); filesChanged() }}
        />
      )}
      {d?.kind === 'trash' && <TrashQuestion key={n} open={isOpen} items={d.items} days={me!.company.trash_days} named={named(d.items)} onClose={close} onError={failed} />}
      {d?.kind === 'taken' && (
        <Dialog
          open={isOpen}
          onClose={close}
          title={t('files.taken')}
          description={t('files.takenIn', { place: d.to.name })}
          footer={(
            <>
              <Button onClick={close}>{t('common.cancel')}</Button>
              <Button variant="primary" onClick={() => put(d.how, d.items, d.to, true)}>{t('files.keepBoth')}</Button>
            </>
          )}
        />
      )}

      <Suspense fallback={null}>
        {d?.kind === 'place' && <PlacePicker key={n} open={isOpen} how={d.how} items={d.items} onClose={close} onPick={(to) => put(d.how, d.items, to)} />}
        {d?.kind === 'share' && <ShareDialog key={n} open={isOpen} what={d.what} onClose={close} />}
        {d?.kind === 'details' && <DetailsSheet key={n} open={isOpen} item={d.item} onClose={close} />}
      </Suspense>
      {/* Apart from the dialogs above, which can be opened from it. */}
      <Suspense fallback={null}>
        {shown && <PreviewDialog {...shown} onShow={(item) => setShown({ ...shown, item })} onClose={() => setShown({ ...shown, open: false })} />}
      </Suspense>
    </ItemActionsContext.Provider>
  )
}

function TrashQuestion({ open, items, days, named, onClose, onError }: {
  open: boolean
  items: readonly Item[]
  /** Until it is deleted for good. */
  days: number
  named: string
  onClose: () => void
  onError: (err: unknown) => void
}) {
  const { t } = useLanguage()
  const { showToast } = useToast()
  const [busy, setBusy] = useState(false)
  const go = async () => {
    setBusy(true)
    try {
      await itemsApi.trash(items.map((i) => i.id))
      showToast(t('files.trashed', { what: named }))
      filesChanged()
      onClose()
    } catch (err) {
      onError(err)
      setBusy(false)
    }
  }
  return (
    <Dialog
      open={open}
      onClose={onClose}
      title={t('files.trashAsk', { what: named })}
      description={t('files.trashDays', { days })}
      footer={(
        <>
          <Button onClick={onClose}>{t('common.cancel')}</Button>
          <Button variant="danger" loading={busy} onClick={go}>{t('files.toTrash')}</Button>
        </>
      )}
    >
      {items.some((i) => i.shared || i.linked) && <p className="text-sm text-content-secondary">{t('files.trashShared')}</p>}
    </Dialog>
  )
}
