import { useEffect, useMemo, useRef, useState, type DragEvent, type MouseEvent } from 'react'
import { ChevronRight, Download, FilePlus2, Folder, FolderInput, FolderOpen, FolderPlus, FolderUp, History, MoreHorizontal, Pencil, Trash2, Upload, X } from 'lucide-react'
import { useLanguage } from '../../../context/LanguageContext'
import { useFormat } from '../../../context/PreferencesContext'
import { useToast } from '../../../context/ToastContext'
import { collectDropped, type PickedFile } from '../../../services/import/sources/folder'
import {
  above, bringBack, dropVersion, goodName, inOrder, inTrash, listIn, makeFolder, moveTo, rename, toTrash, type Entry, type Plan,
} from '../../../services/spaces/files'
import { noteOf, type Note, type Space } from '../../../services/spaces/space'
import { readContent, zipOf } from '../../../services/spaces/transfers'
import { previewOf } from '../../../utils/fileTypes'
import { formatBytes } from '../../../utils/format'
import type { Content } from '../../../utils/spaces/content'
import { atLeast } from '../../../utils/spaces/texts'
import AskName from '../../files/AskName'
import { ItemGlyph } from '../../files/FileTypeIcon'
import FileViewer from '../../files/FileViewer'
import { incoming } from '../../files/incoming'
import { useSelection } from '../../files/useSelection'
import { Button, ContextMenu, Dialog, Dropdown, EmptyState, IconButton, Spinner, cn, useWindow, type DropdownItem } from '../../ui'
import type { PartProps } from './SpacePage'
import { saveBlob, spaceErrorText } from './spaceText'

/** Larger ones are only downloaded: a preview needs all of it opened at once. */
const PREVIEW_MOST = 256 << 20

type Asked = { is: 'folder' } | { is: 'rename'; entry: Entry } | { is: 'move'; entries: Entry[] } | { is: 'versions'; id: string }

export default function SpaceFiles({ spaces, space, now, place, goTo }: PartProps) {
  const { t } = useLanguage()
  const fmt = useFormat()
  const { showToast } = useToast()
  const { entries } = now
  const edit = atLeast(now.role, 'editor') && !now.problem

  const at = place.folder ? entries.get(place.folder) : undefined
  const here = at?.kind === 'folder' && !inTrash(entries, at) ? at : null
  const folder = here?.id ?? null
  const rows = useMemo(() => listIn(entries, folder).sort(inOrder), [entries, folder])
  const files = useMemo(() => rows.filter((e) => e.kind === 'file'), [rows])
  const selection = useSelection(rows)
  const nameOf = (id: string) => now.members.find((m) => m.id === id)?.name ?? t('vs.former')
  const enter = (id: string | null) => goTo({ view: 'spaces', space: space.id, folder: id })

  const asked = useWindow<Asked>()
  const [menu, setMenu] = useState<{ x: number; y: number; entries: Entry[] } | null>(null)
  const [shown, setShown] = useState<Entry | null>(null)
  const [over, setOver] = useState(false)
  const fileInput = useRef<HTMLInputElement>(null)
  const folderInput = useRef<HTMLInputElement | null>(null)
  const versionInput = useRef<HTMLInputElement>(null)
  const versionOf = useRef<Entry | null>(null)

  const say = (err: unknown) => showToast(spaceErrorText(err, t), 'error')
  const what = (list: readonly Entry[]) => (list.length === 1 ? t('common.quoted', { name: list[0].name }) : t('files.things', { count: list.length }))
  const act = async (plan: Plan, note: Note, said: string) => {
    try { await space.change(plan, note); selection.clear(); showToast(said) } catch (err) { say(err) }
  }

  // ── In ──
  const add = (picked: PickedFile[], emptyFolders?: string[][]) => { spaces.transfers.add(space, folder, incoming(picked), emptyFolders).catch(say) }
  const chosen = (list: FileList | null) => add([...(list ?? [])].map((file) => ({ file, relativePath: file.webkitRelativePath || file.name })))
  const takes = (e: DragEvent) => edit && e.dataTransfer.types.includes('Files')
  const drop = async (e: DragEvent) => {
    setOver(false)
    if (!takes(e)) return
    e.preventDefault()
    try {
      const { picked, emptyFolders } = await collectDropped(e.dataTransfer.items)
      add(picked, emptyFolders)
    } catch { showToast(t('files.dropFailed'), 'error') }
  }

  // ── Out ──
  const [loading, setLoading] = useState<{ name: string; percent: number; stop: AbortController } | null>(null)
  useEffect(() => () => loading?.stop.abort(), []) // eslint-disable-line react-hooks/exhaustive-deps
  const load = async (name: string, get: (onRead: (bytes: number, of: number) => void, signal: AbortSignal) => Promise<Blob>) => {
    const stop = new AbortController()
    setLoading({ name, percent: 0, stop })
    try {
      const blob = await get((bytes, of) => setLoading((l) => l && { ...l, percent: of ? Math.min(99, Math.floor((bytes / of) * 100)) : 0 }), stop.signal)
      if (!stop.signal.aborted) saveBlob(blob, name)
    } catch (err) {
      if (!stop.signal.aborted) say(err)
    } finally {
      setLoading(null)
    }
  }
  const save = (name: string, c: Content) => load(name, (onRead, signal) => readContent(space, c, undefined, (bytes) => onRead(bytes, c.size), signal))
  const download = (list: readonly Entry[]) => (list.length === 1 && list[0].content
    ? save(list[0].name, list[0].content)
    : load(`${list.length === 1 ? list[0].name : here?.name ?? now.name}.zip`, (onRead, signal) => zipOf(space, entries, list.map((e) => e.id), onRead, signal)))

  const open = (e: Entry) => (e.kind === 'folder' ? enter(e.id) : setShown(e))
  const newVersion = (e: Entry) => { versionOf.current = e; versionInput.current?.click() }
  const trash = (list: readonly Entry[]) => act(toTrash(list.map((e) => e.id), space.me.user), noteOf('trash', list.map((e) => e.name)), t('files.trashed', { what: what(list) }))

  const actions = (list: Entry[]): DropdownItem[] => {
    const one = list.length === 1 ? list[0] : null
    return [
      ...(one ? [{ id: 'open', label: t('files.open'), icon: <FolderOpen className="h-4 w-4" />, onSelect: () => open(one) }] : []),
      { id: 'download', label: t('action.download'), icon: <Download className="h-4 w-4" />, onSelect: () => { void download(list) } },
      ...(one?.kind === 'file' ? [{ id: 'versions', label: t('files.versions'), icon: <History className="h-4 w-4" />, onSelect: () => asked.show({ is: 'versions', id: one.id }) }] : []),
      ...(edit ? [
        ...(one?.kind === 'file' ? [{ id: 'new-version', label: t('vs.newVersion'), icon: <Upload className="h-4 w-4" />, onSelect: () => newVersion(one) }] : []),
        ...(one ? [{ id: 'rename', label: t('action.rename'), icon: <Pencil className="h-4 w-4" />, onSelect: () => asked.show({ is: 'rename', entry: one }) }] : []),
        { id: 'move', label: t('files.moveTo'), icon: <FolderInput className="h-4 w-4" />, onSelect: () => asked.show({ is: 'move', entries: list }) },
        { id: 'trash', label: t('files.toTrash'), icon: <Trash2 className="h-4 w-4" />, destructive: true, separatorBefore: true, onSelect: () => { void trash(list) } },
      ] : []),
    ]
  }
  const openMenu = (e: MouseEvent, entry: Entry) => {
    e.preventDefault()
    const box = e.type === 'click' ? e.currentTarget.getBoundingClientRect() : null
    setMenu({ x: box ? box.right : e.clientX, y: box ? box.bottom + 4 : e.clientY, entries: selection.has(entry.id) ? selection.list : [entry] })
  }

  const folderButton = <Button id="space-new-folder" leadingIcon={<FolderPlus className="h-4 w-4" />} onClick={() => asked.show({ is: 'folder' })}>{t('files.newFolder')}</Button>
  const uploadButton = (
    <Dropdown
      align="end" label={t('action.upload')}
      trigger={(p) => <Button id="space-upload" variant="primary" leadingIcon={<Upload className="h-4 w-4" />} {...p}>{t('action.upload')}</Button>}
      items={[
        { id: 'files', label: t('files.uploadFiles'), icon: <FilePlus2 className="h-4 w-4" />, onSelect: () => fileInput.current?.click() },
        { id: 'folder', label: t('files.uploadFolder'), icon: <FolderUp className="h-4 w-4" />, onSelect: () => folderInput.current?.click() },
      ]}
    />
  )
  const { about } = asked
  return (
    <div
      onDragOver={(e) => { if (takes(e)) { e.preventDefault(); setOver(true) } }}
      onDragLeave={(e) => { if (!e.currentTarget.contains(e.relatedTarget as Node | null)) setOver(false) }}
      onDrop={(e) => { void drop(e) }}
      className={cn('space-y-3 rounded-xl', over && 'outline-dashed outline-2 outline-offset-4 outline-[var(--border-strong)]')}
    >
      <div className="flex flex-wrap items-center gap-2 pt-1">
        <Way of={here ? [...above(entries, here), here] : []} top={now.name} onGo={enter} className="mr-auto" />
        {edit && <>{folderButton}{uploadButton}</>}
      </div>

      {selection.list.length > 0 && (
        <div role="toolbar" aria-label={t('bulk.selected', { count: selection.list.length })} className="flex flex-wrap items-center gap-1 rounded-xl border border-line bg-surface-elevated py-1.5 pl-4 pr-1.5">
          <span className="num mr-auto text-sm font-medium text-content" role="status">{t('bulk.selected', { count: selection.list.length })}</span>
          <Button size="sm" variant="ghost" leadingIcon={<Download className="h-4 w-4" />} onClick={() => { void download(selection.list) }}>{t('action.download')}</Button>
          {edit && <Button size="sm" variant="ghost" leadingIcon={<FolderInput className="h-4 w-4" />} onClick={() => asked.show({ is: 'move', entries: selection.list })}>{t('bulk.move')}</Button>}
          {edit && <Button size="sm" variant="ghost" className="!text-danger" leadingIcon={<Trash2 className="h-4 w-4" />} onClick={() => { void trash(selection.list) }}>{t('files.toTrash')}</Button>}
          <IconButton size="sm" label={t('bulk.clear')} onClick={selection.clear}><X className="h-4 w-4" /></IconButton>
        </div>
      )}
      {loading && (
        <div role="status" className="num flex items-center gap-3 rounded-xl border border-line bg-surface-elevated px-3.5 py-2 text-sm text-content-secondary">
          <Spinner size="sm" label={null} />
          <span className="min-w-0 flex-1 truncate">{t('vs.loading', { name: loading.name, percent: loading.percent })}</span>
          <Button size="sm" variant="ghost" onClick={() => loading.stop.abort()}>{t('common.cancel')}</Button>
        </div>
      )}

      {rows.length === 0 ? (
        <EmptyState icon={<FolderOpen className="h-6 w-6" />} title={t(edit ? 'files.emptyTitle' : 'files.emptyLook')} description={edit ? t('vs.emptyFiles') : undefined} />
      ) : (
        <div className="overflow-hidden rounded-xl border border-line bg-surface [box-shadow:var(--surface-highlight),var(--shadow-sm)]">
          <table className="w-full table-fixed text-left">
            <thead className="border-b border-[var(--border-subtle)] bg-[var(--bg-glass)]">
              <tr>
                <th scope="col" className="w-10 py-2.5 pl-4 pr-1">
                  <input type="checkbox" checked={selection.all} ref={(el) => { if (el) el.indeterminate = selection.some }} onChange={selection.toggleAll} className="h-4 w-4 cursor-pointer rounded align-middle accent-[var(--color-accent)]" aria-label={t('bulk.selectAll')} />
                </th>
                <th scope="col" className="eyebrow px-2 py-2.5">{t('table.name')}</th>
                <th scope="col" className="eyebrow hidden w-[24%] px-4 py-2.5 md:table-cell">{t('table.modified')}</th>
                <th scope="col" className="eyebrow hidden w-[13%] px-4 py-2.5 sm:table-cell">{t('table.size')}</th>
                <th scope="col" className="w-14 px-2 py-2.5"><span className="sr-only">{t('table.actions')}</span></th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[var(--border-subtle)]">
              {rows.map((e) => (
                <tr key={e.id} data-entry={e.id} onContextMenu={(ev) => openMenu(ev, e)} onDoubleClick={() => open(e)} className={cn('group transition-colors duration-fast', selection.has(e.id) ? 'bg-[color-mix(in_srgb,var(--color-accent)_10%,transparent)]' : 'hover:bg-surface-hover')}>
                  <td className="py-3 pl-4 pr-1" onDoubleClick={(ev) => ev.stopPropagation()}>
                    <input type="checkbox" checked={selection.has(e.id)} onChange={() => {}} onClick={(ev) => selection.toggle(e.id, ev.shiftKey)} className="h-4 w-4 cursor-pointer rounded align-middle accent-[var(--color-accent)]" aria-label={t('files.select', { name: e.name })} />
                  </td>
                  <td className="max-w-0 px-2 py-2.5">
                    <div className="flex min-w-0 items-center gap-3">
                      <ItemGlyph item={e} />
                      <div className="min-w-0 flex-1">
                        <button type="button" title={e.name} onClick={() => open(e)} onDoubleClick={(ev) => ev.stopPropagation()} className="block max-w-full truncate rounded-sm text-left text-sm font-medium text-content outline-offset-2 hover:underline">{e.name}</button>
                        {e.content && <span className="num mt-0.5 block truncate text-xs text-content-tertiary sm:hidden">{formatBytes(e.content.size)} · {fmt.date(e.content.at)}</span>}
                      </div>
                    </div>
                  </td>
                  <td className="hidden max-w-0 px-4 py-2.5 text-sm text-content-tertiary md:table-cell">
                    {e.content && <><span className="block truncate" title={fmt.dateTime(e.content.at)}>{fmt.date(e.content.at)}</span><span className="block truncate text-xs text-content-muted">{nameOf(e.content.by)}</span></>}
                  </td>
                  <td className="num hidden px-4 py-3 text-sm text-content-secondary sm:table-cell">{e.content ? formatBytes(e.content.size) : '—'}</td>
                  <td className="px-2 py-2 text-right" onDoubleClick={(ev) => ev.stopPropagation()}>
                    <IconButton size="sm" aria-haspopup="menu" label={t('fileList.moreFor', { name: e.name })} onClick={(ev) => openMenu(ev, e)}><MoreHorizontal className="h-4 w-4" /></IconButton>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      <ContextMenu at={menu} onClose={() => setMenu(null)} title={menu ? what(menu.entries) : ''} label={t('table.actions')} items={menu ? actions(menu.entries) : []} />
      <input ref={fileInput} type="file" multiple hidden data-testid="space-files" onChange={(e) => { chosen(e.target.files); e.target.value = '' }} />
      <input ref={(el) => { folderInput.current = el; el?.setAttribute('webkitdirectory', '') }} type="file" multiple hidden data-testid="space-folder" onChange={(e) => { chosen(e.target.files); e.target.value = '' }} />
      <input
        ref={versionInput} type="file" hidden data-testid="space-version"
        onChange={(e) => { const [file] = e.target.files ?? []; if (file && versionOf.current) spaces.transfers.newVersion(space, versionOf.current, file); e.target.value = '' }}
      />

      {about?.is === 'folder' && (
        <AskName
          key={asked.key} open={asked.open} title={t('files.newFolder')} description={t('files.newFolderIn', { place: here?.name ?? now.name })} label={t('table.name')} start=""
          confirm={t('common.create')} save={(name) => space.change(makeFolder(crypto.randomUUID(), folder, goodName(name)), noteOf('folder', [name]))} onClose={asked.hide}
        />
      )}
      {about?.is === 'rename' && (
        <AskName
          key={asked.key} open={asked.open} title={t(about.entry.kind === 'folder' ? 'files.renameFolder' : 'files.renameFile')} label={t('files.newName')} start={about.entry.name} file={about.entry.kind === 'file'}
          confirm={t('action.rename')} save={(name) => space.change(rename(about.entry.id, name), noteOf('rename', [about.entry.name, name]))} onClose={asked.hide}
        />
      )}
      {about?.is === 'move' && (
        <MoveDialog
          key={asked.key} open={asked.open} onClose={asked.hide} title={t('files.moveTitle', { what: what(about.entries) })} space={now} moving={about.entries} start={folder}
          onPick={(to, name) => act(moveTo(about.entries.map((e) => e.id), to), noteOf('move', about.entries.map((e) => e.name)), t('files.moved', { what: what(about.entries), place: name }))}
        />
      )}
      {about?.is === 'versions' && (
        <Versions
          key={asked.key} open={asked.open} onClose={asked.hide} entry={entries.get(about.id) ?? null} nameOf={nameOf} edit={edit} onSave={save}
          onBack={(e, c, n) => act(bringBack(e.id, c), noteOf('version', [e.name]), t('files.versionRestored', { n }))}
          onDrop={(e, c) => act(dropVersion(e.id, c), noteOf('versions', [e.name]), t('files.versionDeleted'))}
        />
      )}
      {shown && <Viewer space={space} entry={shown} among={files} description={nameOf(shown.content!.by)} onShow={setShown} onClose={() => setShown(null)} onDownload={(e) => { void save(e.name, e.content!) }} />}
    </div>
  )
}

/** The way to a folder; every part of it leads there. */
function Way({ of, top, onGo, className }: { of: readonly Entry[]; top: string; onGo: (folder: string | null) => void; className?: string }) {
  const { t } = useLanguage()
  const step = (label: string, here: boolean, go: () => void) => (here
    ? <span aria-current="location" className="max-w-[14rem] truncate px-1 font-medium text-content">{label}</span>
    : <button type="button" onClick={go} className="max-w-[14rem] truncate rounded px-1 text-content-tertiary transition-colors hover:text-content">{label}</button>)
  return (
    <nav aria-label={t('files.way')} className={cn('flex min-w-0 flex-wrap items-center gap-x-1 gap-y-0.5 text-sm', className)}>
      {step(top, of.length === 0, () => onGo(null))}
      {of.map((f, i) => (
        <span key={f.id} className="contents">
          <ChevronRight className="h-3.5 w-3.5 shrink-0 text-content-muted" aria-hidden />
          {step(f.name, i === of.length - 1, () => onGo(f.id))}
        </span>
      ))}
    </nav>
  )
}

function MoveDialog({ open, onClose, title, space, moving, start, onPick }: {
  open: boolean
  onClose: () => void
  title: string
  space: PartProps['now']
  moving: readonly Entry[]
  start: string | null
  onPick: (folder: string | null, name: string) => Promise<void>
}) {
  const { t } = useLanguage()
  const [spot, setSpot] = useState(start)
  const [busy, setBusy] = useState(false)
  const { entries } = space
  const at = spot ? entries.get(spot) ?? null : null
  const folders = listIn(entries, at?.id ?? null).filter((e) => e.kind === 'folder').sort(inOrder)
  const ids = new Set(moving.map((e) => e.id))
  const there = moving.every((e) => (e.parent && entries.has(e.parent) ? e.parent : null) === (at?.id ?? null))
  const pick = async () => { setBusy(true); await onPick(at?.id ?? null, at?.name ?? space.name); setBusy(false); onClose() }
  return (
    <Dialog
      open={open} onClose={onClose} title={title}
      footer={<><Button onClick={onClose}>{t('common.cancel')}</Button><Button variant="primary" id="space-move-here" onClick={() => { void pick() }} loading={busy} disabled={there}>{t('files.moveHere')}</Button></>}
    >
      <Way of={at ? [...above(entries, at), at] : []} top={space.name} onGo={setSpot} className="pb-2" />
      <div className="h-64 overflow-y-auto rounded-xl border border-line bg-surface-base p-1.5">
        {folders.length === 0 && <p className="px-3 py-10 text-center text-sm text-content-tertiary">{t('files.noFolders')}</p>}
        <ul>
          {folders.map((f) => (
            <li key={f.id}>
              <button type="button" disabled={ids.has(f.id)} onClick={() => setSpot(f.id)} className="flex w-full items-center gap-3 rounded-lg px-3 py-2 text-left text-sm text-content transition-colors duration-fast hover:bg-surface-hover disabled:pointer-events-none disabled:opacity-40">
                <Folder className="h-4 w-4 shrink-0 text-content-tertiary" aria-hidden />
                <span className="min-w-0 flex-1 truncate">{f.name}</span>
                <ChevronRight className="h-4 w-4 shrink-0 text-content-muted" aria-hidden />
              </button>
            </li>
          ))}
        </ul>
      </div>
      <p className="min-h-[1.25rem] pt-2 text-xs text-content-tertiary" role="status">{there ? t('files.alreadyHere') : ''}</p>
    </Dialog>
  )
}

function Versions({ open, onClose, entry, nameOf, edit, onSave, onBack, onDrop }: {
  open: boolean
  onClose: () => void
  entry: Entry | null
  nameOf: (id: string) => string
  edit: boolean
  onSave: (name: string, c: Content) => Promise<void>
  onBack: (e: Entry, content: string, n: number) => Promise<void>
  onDrop: (e: Entry, content: string) => Promise<void>
}) {
  const { t } = useLanguage()
  const fmt = useFormat()
  const all = entry?.content ? [entry.content, ...(entry.earlier ?? [])] : []
  return (
    <Dialog open={open} onClose={onClose} title={t('files.versions')} description={entry?.name}>
      <p className="pb-3 text-sm text-content-tertiary">{t(all.length > 1 ? 'files.versionsHint' : 'files.noVersions')}</p>
      <ul className="divide-y divide-[var(--border-subtle)] rounded-xl border border-line">
        {all.map((c, i) => {
          const n = all.length - i
          return (
            <li key={c.id} className="flex flex-wrap items-center gap-2 px-3.5 py-2.5">
              <span className="min-w-0 flex-1">
                <span className="block text-sm font-medium text-content">{t('files.version', { n })}{i === 0 && ` · ${t('files.current')}`}</span>
                <span className="num block truncate text-xs text-content-tertiary">{formatBytes(c.size)} · {t('files.byAt', { when: fmt.dateTime(c.at), who: nameOf(c.by) })}</span>
              </span>
              <IconButton size="sm" label={t('files.versionDownload', { n })} onClick={() => { void onSave(entry!.name, c) }}><Download className="h-4 w-4" /></IconButton>
              {edit && i > 0 && <Button size="sm" onClick={() => { void onBack(entry!, c.id, n) }} aria-label={t('files.versionRestore', { n })}>{t('files.restore')}</Button>}
              {edit && i > 0 && <IconButton size="sm" label={t('files.versionDelete', { n })} onClick={() => { void onDrop(entry!, c.id) }}><Trash2 className="h-4 w-4" /></IconButton>}
            </li>
          )
        })}
      </ul>
    </Dialog>
  )
}

/** Shows a file. It is opened in this browser first, so its address leads to
 *  nothing outside this tab. */
function Viewer({ space, entry, among, description, onShow, onClose, onDownload }: {
  space: Space
  entry: Entry
  among: readonly Entry[]
  description: string
  onShow: (e: Entry) => void
  onClose: () => void
  onDownload: (e: Entry) => void
}) {
  const { t } = useLanguage()
  const content = entry.content!
  const show = !!previewOf(entry.mime) && content.size <= PREVIEW_MOST
  const [state, setState] = useState<{ of: string; address: string; blob: Blob | null; read: number; error: unknown }>({ of: '', address: '', blob: null, read: 0, error: null })
  useEffect(() => {
    if (!show) return
    const stop = new AbortController()
    let address = ''
    const fresh = { of: content.id, address: '', blob: null, read: 0, error: null }
    setState(fresh)
    readContent(space, content, entry.mime, (read) => { if (!stop.signal.aborted) setState((s) => ({ ...s, read })) }, stop.signal)
      .then((blob) => {
        if (stop.signal.aborted) return
        address = URL.createObjectURL(blob)
        setState({ ...fresh, address, blob })
      })
      .catch((error) => { if (!stop.signal.aborted) setState({ ...fresh, error }) })
    return () => { stop.abort(); if (address) URL.revokeObjectURL(address) }
  }, [space, content, entry.mime, show])

  const view = (e: Entry) => ({ id: e.id, name: e.name, mime: e.content!.size <= PREVIEW_MOST ? e.mime : undefined, size: e.content!.size })
  const ready = !show || (state.of === content.id && !!state.blob)
  const back = (v: { id: string }) => onShow(among.find((e) => e.id === v.id)!)
  return (
    <FileViewer
      open
      file={view(entry)}
      among={among.map(view)}
      description={description}
      actions={<Button size="sm" leadingIcon={<Download className="h-4 w-4" />} onClick={() => onDownload(entry)}>{t('action.download')}</Button>}
      source={ready ? { address: state.address || entry.id, begin: async (most) => state.blob!.slice(0, most), onDownload: () => onDownload(entry) } : null}
      waiting={(
        <div className="flex h-full flex-col items-center justify-center gap-3 p-6 text-center text-sm text-content-secondary">
          {state.error ? <p role="alert">{spaceErrorText(state.error, t)}</p>
            : <><Spinner label={null} /><p role="status" className="num">{t('vs.loading', { name: entry.name, percent: content.size ? Math.min(99, Math.floor((state.read / content.size) * 100)) : 0 })}</p></>}
        </div>
      )}
      onShow={back}
      onClose={onClose}
    />
  )
}
