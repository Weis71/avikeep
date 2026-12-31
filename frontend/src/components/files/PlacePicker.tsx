import { useEffect, useState, type FormEvent } from 'react'
import { ChevronRight, Folder, FolderPlus, HardDrive, Users } from 'lucide-react'
import { itemsApi, spacesApi, type FolderListing, type Item, type Space } from '../../api'
import { useLanguage } from '../../context/LanguageContext'
import { useSpaces } from '../../context/SpacesContext'
import { usePages, type Page } from '../../hooks/usePages'
import { useSlow } from '../../hooks/useSlow'
import { filesChanged } from '../../services/fileChanges'
import { fileErrorText } from '../../utils/fileError'
import { refusalOf } from '../../utils/refusal'
import { Button, Dialog, Input, SkeletonText, cn } from '../ui'
import type { PlaceRef } from './ItemActions'
import { canEdit, spaceName } from './names'
import TryAgain from './TryAgain'

interface Spot { space: string; folder: string | null }
/** A folder's subfolders; without `at` the folders others shared. */
interface Folders extends Page<Item> { at: FolderListing | null }

/** Asks where to move or copy something: through the spaces and their folders,
 *  beginning where it is now. */
export default function PlacePicker({ open, how, items, onPick, onClose }: {
  open: boolean
  how: 'move' | 'copy'
  items: readonly Item[]
  onPick: (to: PlaceRef) => Promise<void>
  onClose: () => void
}) {
  const { t } = useLanguage()
  const { personal, teams, visits } = useSpaces()
  // null: the list of all places.
  const [spot, setSpot] = useState<Spot | null>(() => (how === 'copy' && !canEdit(items[0]) ? null : { space: items[0].space_id, folder: items[0].parent_id }))
  const [naming, setNaming] = useState(false)
  const [busy, setBusy] = useState(false)

  const { head, items: folders, more, error, loading, busy: asking, reload, loadMore } = usePages<Item, Folders>(
    spot ? `${spot.space}/${spot.folder}` : '',
    async (offset, limit, signal) => {
      if (!spot) {
        const { data } = await itemsApi.sharedWithMe()
        return { at: null, items: data.items.filter((i) => i.kind === 'folder' && canEdit(i)), more: false }
      }
      const { data } = await spacesApi.items(spot.space, { parent: spot.folder, limit, offset, signal })
      // Folders come first: after the first file there are no more of them.
      return { at: data, items: data.items.filter((i) => i.kind === 'folder'), more: data.more && data.items[data.items.length - 1]?.kind === 'folder' }
    },
    200,
  )
  const slow = useSlow(loading)

  // The folder something was shared from need not be open to this person.
  const hidden = spot !== null && !!error && refusalOf(error).status === 404
  useEffect(() => { if (hidden) setSpot(null) }, [hidden])

  const at = head?.at ?? null
  const role = at ? (at.folder ?? at.space).role : null
  const writable = role === 'editor' || role === 'manager'
  const there = !!spot && how === 'move' && items.every((i) => i.space_id === spot.space && i.parent_id === spot.folder)
  // Rights belong to a space: the server does not take them along.
  const ends = how === 'move' && !!spot && items.some((i) => i.space_id !== spot.space && (i.kind === 'folder' || i.shared || i.linked))
  const moving = new Set(items.map((i) => i.id))
  const name = !at ? '' : at.folder ? at.folder.name : spaceName(at.space, t)

  const go = (next: Spot | null) => { setNaming(false); setSpot(next) }
  const pick = async () => {
    if (!spot) return
    setBusy(true)
    await onPick({ ...spot, name })
    setBusy(false)
  }

  const row = (key: string, Icon: typeof Folder, label: string, next: Spot, disabled = false) => (
    <li key={key}>
      <button
        type="button"
        disabled={disabled}
        onClick={() => go(next)}
        className="flex w-full items-center gap-3 rounded-lg px-3 py-2 text-left text-sm text-content transition-colors duration-fast hover:bg-surface-hover disabled:pointer-events-none disabled:opacity-40"
      >
        <Icon className="h-4 w-4 shrink-0 text-content-tertiary" aria-hidden />
        <span className="min-w-0 flex-1 truncate">{label}</span>
        <ChevronRight className="h-4 w-4 shrink-0 text-content-muted" aria-hidden />
      </button>
    </li>
  )
  const spaces = (list: Space[], Icon: typeof Folder) => list.filter(canEdit).map((s) => row(s.id, Icon, spaceName(s, t), { space: s.id, folder: null }))
  const heading = (text: string) => <p className="eyebrow px-3 pb-1 pt-3">{text}</p>

  const what = items.length === 1 ? t('common.quoted', { name: items[0].name }) : t('files.things', { count: items.length })
  return (
    <Dialog
      open={open}
      onClose={onClose}
      title={t(how === 'move' ? 'files.moveTitle' : 'files.copyTitle', { what })}
      footer={(
        <>
          {writable && !naming && (
            <Button variant="ghost" className="mr-auto" leadingIcon={<FolderPlus className="h-4 w-4" />} onClick={() => setNaming(true)}>{t('files.newFolder')}</Button>
          )}
          <Button onClick={onClose}>{t('common.cancel')}</Button>
          <Button variant="primary" onClick={pick} loading={busy} disabled={!writable || there || !!error}>
            {t(how === 'move' ? 'files.moveHere' : 'files.copyHere')}
          </Button>
        </>
      )}
    >
      <nav aria-label={t('files.way')} className="flex flex-wrap items-center gap-x-1 gap-y-0.5 pb-2 text-sm">
        <Step label={t('files.places')} onClick={spot ? () => go(null) : undefined} />
        {at && <Step label={spaceName(at.space, t)} onClick={at.folder && at.space.role ? () => go({ space: at.space.id, folder: null }) : undefined} next here={!at.folder} />}
        {at?.path.map((c, i) => (
          <Step key={c.id} label={c.name} next here={i === at.path.length - 1} onClick={i < at.path.length - 1 ? () => go({ space: at.space.id, folder: c.id }) : undefined} />
        ))}
      </nav>
      <div className="h-72 overflow-y-auto rounded-xl border border-line bg-surface-base p-1.5" aria-busy={loading}>
        {naming && spot && <NewFolder spot={spot} onDone={go} onCancel={() => setNaming(false)} />}
        {!spot && (
          <ul>
            {personal && spaces([personal], HardDrive)}
            {teams.some(canEdit) && heading(t('files.teams'))}
            {spaces(teams, Users)}
            {visits.length > 0 && heading(t('files.visits'))}
            {spaces(visits, Users)}
            {folders.length > 0 && heading(t('files.sharedFolders'))}
            {folders.map((f) => row(f.id, Folder, f.name, { space: f.space_id, folder: f.id }))}
          </ul>
        )}
        {spot && slow && <div className="p-3"><SkeletonText /></div>}
        {spot && !!error && !hidden && <div className="p-4"><TryAgain error={error} onRetry={reload} loading={asking} /></div>}
        {spot && at && (
          folders.length > 0
            ? <ul>{folders.map((f) => row(f.id, Folder, f.name, { space: f.space_id, folder: f.id }, moving.has(f.id)))}</ul>
            : !naming && <p className="px-3 py-10 text-center text-sm text-content-tertiary">{t('files.noFolders')}</p>
        )}
        {more && <div className="flex justify-center py-2"><Button size="sm" variant="ghost" onClick={loadMore} loading={asking}>{t('common.showMore')}</Button></div>}
      </div>
      <p className="min-h-[1.25rem] pt-2 text-xs text-content-tertiary" role="status">
        {there ? t('files.alreadyHere') : at && !writable ? t('files.lookOnly') : at && ends ? t('files.moveEnds') : ''}
      </p>
    </Dialog>
  )
}

/** One part of the way to a folder. */
function Step({ label, onClick, next, here }: { label: string; onClick?: () => void; next?: boolean; here?: boolean }) {
  return (
    <>
      {next && <ChevronRight className="h-3.5 w-3.5 shrink-0 text-content-muted" aria-hidden />}
      {onClick
        ? <button type="button" onClick={onClick} className="max-w-[12rem] truncate rounded px-1 text-content-tertiary transition-colors hover:text-content">{label}</button>
        : <span aria-current={here ? 'location' : undefined} className={cn('max-w-[12rem] truncate px-1', here ? 'font-medium text-content' : 'text-content-tertiary')}>{label}</span>}
    </>
  )
}

function NewFolder({ spot, onDone, onCancel }: { spot: Spot; onDone: (made: Spot) => void; onCancel: () => void }) {
  const { t } = useLanguage()
  const [name, setName] = useState('')
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const submit = async (e: FormEvent) => {
    e.preventDefault()
    if (!name.trim() || busy) return
    setBusy(true)
    try {
      const { data } = await itemsApi.createFolder(spot.space, spot.folder, name.trim())
      filesChanged()
      onDone({ space: data.space_id, folder: data.id })
    } catch (err) {
      setError(fileErrorText(err, t))
      setBusy(false)
    }
  }
  return (
    <form onSubmit={submit} className="flex items-start gap-2 p-1.5">
      <Input
        autoFocus
        size="sm"
        aria-label={t('modal.folderNamePlaceholder')}
        placeholder={t('modal.folderNamePlaceholder')}
        containerClassName="min-w-0 flex-1"
        maxLength={255}
        value={name}
        error={error || undefined}
        onChange={(e) => { setName(e.target.value); setError('') }}
        onKeyDown={(e) => { if (e.key === 'Escape') { e.stopPropagation(); onCancel() } }}
      />
      <Button type="submit" size="sm" loading={busy} disabled={!name.trim()}>{t('common.create')}</Button>
      <Button size="sm" variant="ghost" onClick={onCancel}>{t('common.cancel')}</Button>
    </form>
  )
}
