import { useEffect, useRef, useState, type DragEvent, type ReactNode } from 'react'
import { Link, useLocation } from 'react-router-dom'
import { ArrowDown, ArrowUp, Download, Link2, MoreHorizontal, Star, UserPlus, Users } from 'lucide-react'
import type { Item } from '../../api'
import { useAuth } from '../../context/AuthContext'
import { useLanguage } from '../../context/LanguageContext'
import { useFormat } from '../../context/PreferencesContext'
import { useSlow } from '../../hooks/useSlow'
import { formatBytes } from '../../utils/format'
import { fileErrorText } from '../../utils/fileError'
import { folderPath } from '../../utils/places'
import { Button, Notice, Skeleton, cn } from '../ui'
import { ItemGlyph } from './FileTypeIcon'
import { useItemActions } from './ItemActions'
import { keepInView } from './keepInView'
import { canManage, placeText } from './names'
import type { Selection } from './useSelection'

/**
 * Folders and files as a table: the one list every page of Files uses.
 *
 * A name opens what it names; folders are real links, so they open in a new
 * tab as well. On phones the table keeps three columns (tick, name, more): the
 * rest moves under the name and into the menu.
 */

/** What is dragged from one place in the app to another. */
export const DRAGGED_ITEMS = 'application/x-avikeep-items'

/** Touch screens have no hover: there a tap opens a row. */
const noHover = () => window.matchMedia('(hover: none)').matches

// Row actions appear on hover, when one of them has the keyboard focus, and
// always on phones and other touch screens.
const REVEAL = 'transition-opacity duration-base sm:opacity-0 sm:group-hover:opacity-100 sm:focus-within:opacity-100 sm:[@media(hover:none)]:opacity-100'
const ROW_BUTTON = 'grid h-8 w-8 place-items-center rounded-lg text-content-tertiary transition-colors duration-fast hover:bg-surface-hover hover:text-content'

export type SortKey = 'name' | 'modified' | 'size'

export interface ItemTableProps {
  items: readonly Item[]
  selection: Selection
  /** Nothing has arrived yet. */
  loading: boolean
  error: unknown
  onRetry: () => void
  more: boolean
  busy: boolean
  onMore: () => void
  /** Says where each thing lies, for lists across spaces. */
  places?: boolean
  /** "name", or "-name" the other way round; only when the server sorts. */
  sort?: string
  onSort?: (sort: string) => void
  /** Rows can be dragged onto folders here. */
  movable?: boolean
  /** Names who changed something, where several people work. */
  people?: boolean
  empty: ReactNode
}

export default function ItemTable({
  items, selection, loading, error, onRetry, more, busy, onMore, places, sort, onSort, movable, people, empty,
}: ItemTableProps) {
  const { t } = useLanguage()
  const { user } = useAuth()
  const fmt = useFormat()
  const actions = useItemActions()
  const slow = useSlow(loading)
  const root = useRef<HTMLDivElement>(null)
  const files = items.filter((i) => i.kind === 'file')

  // ── The item an address points at ──
  const { hash, key: visit } = useLocation()
  const wanted = hash.slice(1)
  const brought = useRef('')
  const [marked, setMarked] = useState('')
  const stopKeeping = useRef<(() => void) | null>(null)
  useEffect(() => () => stopKeeping.current?.(), [])
  useEffect(() => {
    if (!wanted || brought.current === visit || !items.some((i) => i.id === wanted)) return
    brought.current = visit
    const row = root.current?.querySelector<HTMLElement>(`[data-item="${CSS.escape(wanted)}"]`)
    stopKeeping.current?.()
    stopKeeping.current = row ? keepInView(row) : null
    setMarked(wanted)
  }, [wanted, visit, items])
  useEffect(() => {
    if (!marked) return
    const timer = window.setTimeout(() => setMarked(''), 2400)
    return () => window.clearTimeout(timer)
  }, [marked])

  // ── Dragging rows onto a folder ──
  const [dragging, setDragging] = useState<ReadonlySet<string>>(new Set())
  const [over, setOver] = useState('')
  const onDragStart = (e: DragEvent, it: Item) => {
    const ids = selection.has(it.id) ? selection.list.map((i) => i.id) : [it.id]
    e.dataTransfer.setData(DRAGGED_ITEMS, JSON.stringify(ids))
    e.dataTransfer.effectAllowed = 'move'
    setDragging(new Set(ids))
  }
  const takes = (it: Item) => dragging.size > 0 && it.kind === 'folder' && !dragging.has(it.id)

  if (loading) {
    if (!slow) return null
    return (
      <div className="mx-5 mb-8 divide-y divide-[var(--border-subtle)] overflow-hidden rounded-xl border border-line bg-surface sm:mx-8" role="status" aria-label={t('common.loading')}>
        {Array.from({ length: 6 }, (_, i) => (
          <div key={i} className="flex items-center gap-3 px-4 py-3">
            <Skeleton width="w-8" height="h-8" className="rounded-md" />
            <Skeleton width="w-1/3" height="h-3.5" />
            <Skeleton width="w-20" height="h-3" className="ml-auto hidden sm:block" />
          </div>
        ))}
      </div>
    )
  }

  const failed = !!error && (
    <div className="mb-4">
      <Notice tone="warning" action={<Button size="sm" onClick={onRetry} loading={busy}>{t('common.retry')}</Button>}>{fileErrorText(error, t)}</Notice>
    </div>
  )
  if (items.length === 0) return <div className="px-5 pb-8 sm:px-8">{failed || empty}</div>

  const [sortKey, down] = sort?.startsWith('-') ? [sort.slice(1), true] : [sort ?? '', false]
  const head = (key: SortKey, label: string, className: string) => {
    if (!onSort) return <th scope="col" className={cn('px-4 py-2.5 eyebrow', className)}>{label}</th>
    const active = sortKey === key
    // The latest and the largest come first at the first click.
    const next = active ? (down ? key : `-${key}`) : key === 'name' ? key : `-${key}`
    const Arrow = down ? ArrowDown : ArrowUp
    return (
      <th scope="col" aria-sort={active ? (down ? 'descending' : 'ascending') : undefined} className={cn('px-4 py-2.5', className)}>
        <button type="button" onClick={() => onSort(next)} className={cn('eyebrow inline-flex items-center gap-1 transition-colors hover:text-content', active && 'text-content')}>
          {label}
          <Arrow className={cn('h-3 w-3', !active && 'opacity-0')} aria-hidden />
        </button>
      </th>
    )
  }

  return (
    <div ref={root} className="px-5 pb-8 sm:px-8">
      {failed}
      <div className="overflow-hidden rounded-xl border border-[var(--border-default)] bg-surface [box-shadow:var(--surface-highlight),var(--shadow-sm)]">
        <table className="w-full table-fixed text-left">
          <thead className="border-b border-[var(--border-subtle)] bg-[var(--bg-glass)]">
            <tr>
              <th scope="col" className="w-10 py-2.5 pl-4 pr-1">
                <input
                  type="checkbox"
                  checked={selection.all}
                  ref={(el) => { if (el) el.indeterminate = selection.some }}
                  onChange={selection.toggleAll}
                  className="h-4 w-4 cursor-pointer rounded align-middle accent-[var(--color-accent)]"
                  aria-label={t('bulk.selectAll')}
                />
              </th>
              {head('name', t('table.name'), '!px-2')}
              {places && <th scope="col" className="eyebrow hidden w-[24%] px-4 py-2.5 lg:table-cell">{t('files.where')}</th>}
              {head('modified', t('table.modified'), 'hidden w-[17%] md:table-cell')}
              {head('size', t('table.size'), 'hidden w-[12%] sm:table-cell')}
              <th scope="col" className="w-12 px-2 py-2.5 sm:w-44 sm:px-4"><span className="sr-only">{t('table.actions')}</span></th>
            </tr>
          </thead>
          <tbody className="divide-y divide-[var(--border-subtle)]">
            {items.map((it) => {
              const selected = selection.has(it.id)
              const name = 'block truncate rounded-sm text-sm font-medium text-content outline-offset-2 hover:underline'
              return (
                <tr
                  key={it.id}
                  data-item={it.id}
                  draggable={movable}
                  onDragStart={movable ? (e) => onDragStart(e, it) : undefined}
                  onDragEnd={() => { setDragging(new Set()); setOver('') }}
                  onDragOver={(e) => { if (takes(it)) { e.preventDefault(); e.dataTransfer.dropEffect = 'move'; setOver(it.id) } }}
                  onDragLeave={() => setOver((was) => (was === it.id ? '' : was))}
                  onDrop={(e) => {
                    if (!takes(it)) return
                    e.preventDefault()
                    const moved = items.filter((i) => dragging.has(i.id))
                    setOver('')
                    setDragging(new Set())
                    actions.moveInto(moved, { space: it.space_id, folder: it.id, name: it.name })
                  }}
                  onContextMenu={(e) => { e.preventDefault(); actions.menu({ x: e.clientX, y: e.clientY }, selected ? selection.list : [it], files) }}
                  onDoubleClick={() => actions.open(it, files)}
                  onClick={() => { if (noHover()) actions.open(it, files) }}
                  className={cn(
                    'group transition-colors duration-500 [@media(hover:none)]:cursor-pointer',
                    over === it.id ? 'bg-[color-mix(in_srgb,var(--color-accent)_16%,transparent)]'
                      : marked === it.id ? 'bg-[color-mix(in_srgb,var(--text-primary)_12%,transparent)]'
                        : selected ? 'bg-[color-mix(in_srgb,var(--color-accent)_10%,transparent)]' : 'hover:bg-surface-hover',
                    dragging.has(it.id) && 'opacity-50',
                  )}
                >
                  <td className="py-3 pl-4 pr-1" onClick={(e) => e.stopPropagation()} onDoubleClick={(e) => e.stopPropagation()}>
                    <input
                      type="checkbox"
                      checked={selected}
                      onChange={() => {}}
                      onClick={(e) => selection.toggle(it.id, e.shiftKey)}
                      className="h-4 w-4 cursor-pointer rounded align-middle accent-[var(--color-accent)]"
                      aria-label={t('files.select', { name: it.name })}
                    />
                  </td>
                  <td className="max-w-0 px-2 py-2.5">
                    <div className="flex min-w-0 items-center gap-3">
                      <ItemGlyph item={it} />
                      <div className="min-w-0 flex-1">
                        <div className="flex min-w-0 items-center gap-1.5">
                          {it.kind === 'folder' ? (
                            <Link to={folderPath(it.space_id, it.id)} draggable={false} title={it.name} className={name} onClick={(e) => e.stopPropagation()} onDoubleClick={(e) => e.stopPropagation()}>
                              {it.name}
                            </Link>
                          ) : (
                            <button type="button" title={it.name} className={cn(name, 'text-left')} onClick={(e) => { e.stopPropagation(); actions.open(it, files) }} onDoubleClick={(e) => e.stopPropagation()}>
                              {it.name}
                            </button>
                          )}
                          <Marks item={it} />
                        </div>
                        <span className={cn('num mt-0.5 block truncate text-xs text-content-tertiary', places ? 'lg:hidden' : 'sm:hidden')}>
                          <span className="sm:hidden">
                            {it.kind === 'file' && `${formatBytes(it.size)} · `}{fmt.date(it.updated_at)}{places && ' · '}
                          </span>
                          {places && placeText(it, t)}
                        </span>
                      </div>
                    </div>
                  </td>
                  {places && <td className="hidden max-w-0 truncate px-4 py-3 text-sm text-content-tertiary lg:table-cell" title={placeText(it, t)}>{placeText(it, t)}</td>}
                  <td className="hidden max-w-0 px-4 py-2.5 text-sm text-content-tertiary md:table-cell" title={fmt.dateTime(it.updated_at)}>
                    <span className="block truncate">{fmt.date(it.updated_at)}</span>
                    {people && it.updated_by && it.updated_by !== user?.full_name && <span className="block truncate text-xs text-content-muted">{it.updated_by}</span>}
                  </td>
                  <td className="num hidden px-4 py-3 text-sm text-content-secondary sm:table-cell">{it.kind === 'file' ? formatBytes(it.size) : '—'}</td>
                  <td className="whitespace-nowrap px-2 py-2 sm:px-4" onClick={(e) => e.stopPropagation()} onDoubleClick={(e) => e.stopPropagation()}>
                    <div className={cn('flex items-center justify-end gap-0.5', REVEAL)}>
                      <span className="hidden items-center gap-0.5 sm:flex">
                        {canManage(it) && !it.visit && (
                          <button type="button" className={ROW_BUTTON} onClick={() => actions.share({ item: it })} title={t('action.share')} aria-label={t('files.shareNamed', { name: it.name })}>
                            <UserPlus className="h-4 w-4" aria-hidden />
                          </button>
                        )}
                        <button type="button" className={ROW_BUTTON} onClick={() => actions.download([it])} title={t('action.download')} aria-label={t('files.downloadNamed', { name: it.name })}>
                          <Download className="h-4 w-4" aria-hidden />
                        </button>
                        <button
                          type="button"
                          className={cn(ROW_BUTTON, it.starred && 'text-yellow-400 hover:text-yellow-300')}
                          onClick={() => actions.star([it], !it.starred)}
                          title={it.starred ? t('action.unstar') : t('action.star')}
                          aria-label={t(it.starred ? 'files.unstarNamed' : 'files.starNamed', { name: it.name })}
                          aria-pressed={it.starred}
                        >
                          <Star className={cn('h-4 w-4', it.starred && 'fill-current')} aria-hidden />
                        </button>
                      </span>
                      <button
                        type="button"
                        className={cn(ROW_BUTTON, 'h-9 w-9 sm:h-8 sm:w-8')}
                        onClick={(e) => {
                          const at = e.currentTarget.getBoundingClientRect()
                          actions.menu({ x: at.right, y: at.bottom + 4 }, selected ? selection.list : [it], files)
                        }}
                        title={t('files.more')}
                        aria-label={t('fileList.moreFor', { name: it.name })}
                        aria-haspopup="menu"
                      >
                        <MoreHorizontal className="h-4 w-4" aria-hidden />
                      </button>
                    </div>
                  </td>
                </tr>
              )
            })}
          </tbody>
        </table>
      </div>
      {more && (
        <div className="mt-4 flex justify-center">
          <Button variant="secondary" onClick={onMore} loading={busy}>{t('common.showMore')}</Button>
        </div>
      )}
    </div>
  )
}

/** Small signs beside a name, each with words for a screen reader. */
function Marks({ item }: { item: Item }) {
  const { t } = useLanguage()
  const mark = (Icon: typeof Star, text: string, className = '') => (
    <span role="img" aria-label={text} title={text} className="shrink-0"><Icon className={cn('h-3.5 w-3.5 text-content-tertiary', className)} aria-hidden /></span>
  )
  return (
    <>
      {item.starred && mark(Star, t('files.mark.starred'), '!text-yellow-400 fill-current')}
      {item.shared && mark(Users, t('files.mark.shared'))}
      {item.linked && mark(Link2, t('files.mark.linked'))}
    </>
  )
}
