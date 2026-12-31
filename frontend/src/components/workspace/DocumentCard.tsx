import { memo, useState } from 'react'
import type { DragEvent, MouseEvent, ReactNode } from 'react'
import { Link } from 'react-router-dom'
import { ArrowDown, MoreHorizontal, ShieldCheck, ShieldOff } from 'lucide-react'
import { IconFavorites, IconFolder, IconSharedByMe } from './icons'
import { IconButton, cn } from '../ui'
import type { WorkspaceStatus } from '../../api'
import { useLanguage } from '../../context/LanguageContext'
import { useFormat } from '../../context/PreferencesContext'
import { formatBytes } from '../../utils/format'
import { workspacePath } from '../../utils/places'
import { relativeTime } from '../home/homeLogic'
import { KIND_META } from './kinds'
import KindArt from './KindArt'
import KindIcon from './KindIcon'
import { FOLDER_COLORS, STATUS_META } from './model'
import type { SortKey, WorkspaceDoc, WorkspaceFolderView } from './model'

/**
 * One document, as a card or as a line of the list. Both are a link that covers
 * all of it, with a few buttons on top; what else can be done with a document
 * is in one menu (DocumentMenu.tsx), opened by the button or a right click.
 */

/** What is dragged onto a folder: a document's id. */
export const DRAGGED_DOCUMENT = 'application/x-avikeep-doc'

export interface DocumentHandlers {
  star: (doc: WorkspaceDoc) => void
  share: (doc: WorkspaceDoc) => void
  /** Its new title, or null when it keeps the old one. */
  renamed: (doc: WorkspaceDoc, title: string | null) => void
  menu: (doc: WorkspaceDoc, at: { x: number; y: number }) => void
}

interface DocumentProps {
  doc: WorkspaceDoc
  folder?: WorkspaceFolderView
  renaming: boolean
  /** Its menu is open. */
  active: boolean
  on: DocumentHandlers
}

// ── Small marks ──────────────────────────────────────────────────────────────

function Pill({ look, title, children }: { look: string; title?: string; children: ReactNode }) {
  return (
    <span title={title} className={cn('inline-flex items-center gap-1 rounded-full border px-2 py-0.5 text-2xs font-medium text-content', look)}>
      {children}
    </span>
  )
}

export function StatusBadge({ status }: { status: WorkspaceStatus }) {
  const { t } = useLanguage()
  const meta = STATUS_META[status]
  return (
    <Pill look={cn(meta.bg, meta.border)}>
      <meta.icon className={cn('h-3 w-3', meta.fg)} aria-hidden="true" />
      {t(meta.labelKey)}
    </Pill>
  )
}

/** The server can read this document. It is said here and not only inside it:
 *  what to write into a document is decided before it is opened. */
export function CollabBadge() {
  const { t } = useLanguage()
  return (
    <Pill look="border-warning-border bg-warning-soft" title={t('workspace.collab.badgeHint')}>
      <ShieldOff className="h-3 w-3 text-warning" aria-hidden="true" />
      {t('workspace.collab.badge')}
    </Pill>
  )
}

function PrivacyMark({ doc }: { doc: WorkspaceDoc }) {
  const { t } = useLanguage()
  if (doc.edit_mode === 'collaborative') return <CollabBadge />
  return (
    <span title={t('workspace.e2eeFooter')} className="inline-flex shrink-0 items-center text-success">
      <ShieldCheck className="h-3.5 w-3.5" aria-hidden="true" />
      <span className="sr-only">{t('workspace.mode.e2ee')}</span>
    </span>
  )
}

/** With how many people it is shared, and the way to who they are. */
export function SharedBadge({ count, onClick }: { count: number; onClick: () => void }) {
  const { t } = useLanguage()
  return (
    <button
      type="button"
      onClick={onClick}
      className="relative z-10 inline-flex items-center gap-1 rounded-full border border-info-border bg-info-soft px-2 py-0.5 text-2xs font-medium text-content transition-colors duration-fast hover:border-info"
    >
      <IconSharedByMe className="h-3 w-3 text-info" aria-hidden="true" />
      {count === 1 ? t('workspace.share.badgeOne') : t('workspace.share.badgeMany', { count })}
    </button>
  )
}

function FolderChip({ folder }: { folder: WorkspaceFolderView }) {
  const { t } = useLanguage()
  const name = folder.name || t('workspace.untitledFolder')
  return (
    <span title={name} className="inline-flex min-w-0 max-w-[140px] items-center gap-1 rounded-md border border-line bg-surface-elevated px-1.5 py-0.5 text-2xs font-medium text-content-secondary">
      <IconFolder className={cn('h-3 w-3 shrink-0', FOLDER_COLORS[folder.color].fg)} aria-hidden="true" />
      <span className="truncate">{name}</span>
    </span>
  )
}

function TagPills({ tags }: { tags: string[] }) {
  if (!tags.length) return null
  return (
    <span className="inline-flex min-w-0 items-center gap-1" title={tags.join(', ')}>
      {tags.slice(0, 2).map((tag) => (
        <span key={tag} className="max-w-[90px] truncate rounded border border-line bg-surface-elevated px-1.5 py-0.5 text-2xs text-content-secondary">{tag}</span>
      ))}
      {tags.length > 2 && <span className="text-2xs text-content-tertiary">+{tags.length - 2}</span>}
    </span>
  )
}

/** On a computer the star waits for the pointer; a finger has none. */
const ON_HOVER = '[@media(hover:hover)]:opacity-0 group-hover:!opacity-100 focus-within:!opacity-100 transition-opacity duration-fast'

function StarButton({ doc, on, className }: { doc: WorkspaceDoc; on: DocumentHandlers; className?: string }) {
  const { t } = useLanguage()
  return (
    <span className={cn('relative z-10', className, !doc.starred && ON_HOVER)}>
      <IconButton
        size="sm"
        variant="ghost"
        label={t(doc.starred ? 'action.unstar' : 'action.star')}
        aria-pressed={doc.starred}
        onClick={() => on.star(doc)}
        className={cn(doc.starred && '!text-warning')}
      >
        <IconFavorites className={cn('h-4 w-4', doc.starred && 'fill-current')} />
      </IconButton>
    </span>
  )
}

function MoreButton({ doc, on }: { doc: WorkspaceDoc; on: DocumentHandlers }) {
  const { t } = useLanguage()
  return (
    <IconButton
      size="sm"
      variant="ghost"
      label={t('workspace.moreActions')}
      aria-haspopup="menu"
      onClick={(e) => {
        const { right, bottom } = e.currentTarget.getBoundingClientRect()
        on.menu(doc, { x: right - 240, y: bottom + 4 })
      }}
      className="relative z-10"
    >
      <MoreHorizontal className="h-4 w-4" />
    </IconButton>
  )
}

/** The title: a link that covers the whole card, or a field to change it. */
function Title({ doc, renaming, on, className }: Pick<DocumentProps, 'doc' | 'renaming' | 'on'> & { className: string }) {
  const { t } = useLanguage()
  const [text, setText] = useState(doc.title)
  const name = doc.title || t('workspace.untitled')
  if (renaming) {
    const done = (title: string) => on.renamed(doc, title.trim() && title.trim() !== doc.title ? title.trim() : null)
    return (
      <input
        autoFocus
        aria-label={t('workspace.name.label')}
        maxLength={120}
        value={text}
        onFocus={(e) => e.target.select()}
        onChange={(e) => setText(e.target.value)}
        onBlur={() => done(text)}
        onKeyDown={(e) => {
          if (e.key === 'Enter') done(text)
          if (e.key === 'Escape') on.renamed(doc, null)
        }}
        className="relative z-10 h-7 w-full rounded-md border border-[var(--color-accent)] bg-surface px-1.5 text-sm font-semibold text-content outline-none"
      />
    )
  }
  return (
    <p className={cn('truncate text-sm text-content', className)} title={name}>
      <Link
        to={workspacePath(doc.id)}
        data-doc-link=""
        className="outline-none after:absolute after:inset-0 after:content-[''] focus-visible:shadow-none"
      >
        {name}
      </Link>
    </p>
  )
}

/** What makes something a document one can drag and right-click. */
const whole = ({ doc, renaming, on }: DocumentProps) => ({
  draggable: !renaming,
  onDragStart: (e: DragEvent<HTMLElement>) => {
    e.dataTransfer.setData(DRAGGED_DOCUMENT, doc.id)
    e.dataTransfer.effectAllowed = 'move'
    // Not the link alone, which is what the browser would show.
    const { left, top } = e.currentTarget.getBoundingClientRect()
    e.dataTransfer.setDragImage(e.currentTarget, e.clientX - left, e.clientY - top)
  },
  onContextMenu: (e: MouseEvent<HTMLElement>) => {
    if (renaming) return
    e.preventDefault()
    on.menu(doc, { x: e.clientX, y: e.clientY })
  },
})

const FOCUSED = 'has-[[data-doc-link]:focus-visible]:ring-2 has-[[data-doc-link]:focus-visible]:ring-[var(--color-accent-light)]'

function useEdited(doc: WorkspaceDoc) {
  const { t, currentLanguage } = useLanguage()
  const fmt = useFormat()
  return {
    edited: t('home.docs.edited', { when: relativeTime(doc.updated_at, currentLanguage) }),
    on: t('workspace.modifiedOn', { date: fmt.dateTime(doc.updated_at) }),
  }
}

// ── The card ─────────────────────────────────────────────────────────────────

export const DocumentCard = memo(function DocumentCard(props: DocumentProps) {
  const { doc, folder, on, active } = props
  const { t } = useLanguage()
  const when = useEdited(doc)
  return (
    <li
      {...whole(props)}
      data-doc-card={doc.id}
      className={cn(
        'group relative flex flex-col overflow-hidden rounded-2xl border bg-surface shadow-xs',
        'transition-[border-color,box-shadow,transform] duration-base ease-out hover:-translate-y-0.5 hover:border-line-strong hover:shadow-md',
        active ? 'border-line-strong shadow-md' : 'border-line',
        FOCUSED,
      )}
    >
      <div className="relative h-32 shrink-0 overflow-hidden">
        <KindArt kind={doc.kind} className="absolute inset-0 transition-transform duration-slow ease-out group-hover:scale-[1.03]" />
        {doc.status !== 'draft' && <span className="absolute left-2.5 top-2.5"><StatusBadge status={doc.status} /></span>}
        <StarButton doc={doc} on={on} className="!absolute right-2 top-2 rounded-full border border-line bg-surface shadow-xs" />
      </div>

      <div className="flex flex-1 items-start gap-3 border-t border-line-subtle p-3.5">
        <KindIcon kind={doc.kind} size={32} className="mt-0.5 shrink-0" />
        <div className="min-w-0 flex-1">
          <Title {...props} key={String(props.renaming)} className="font-semibold" />
          <p className="mt-0.5 flex min-w-0 items-center gap-1.5 text-xs text-content-tertiary">
            <span className="truncate" title={when.on}>{t(KIND_META[doc.kind].labelKey)} · {when.edited}</span>
            <PrivacyMark doc={doc} />
          </p>
          {(folder || doc.tags.length > 0 || doc.share_count > 0) && (
            <div className="mt-2 flex flex-wrap items-center gap-1">
              {folder && <FolderChip folder={folder} />}
              <TagPills tags={doc.tags} />
              {doc.share_count > 0 && <SharedBadge count={doc.share_count} onClick={() => on.share(doc)} />}
            </div>
          )}
        </div>
        <span className="-mr-1.5 shrink-0"><MoreButton doc={doc} on={on} /></span>
      </div>
    </li>
  )
})

// ── The list ─────────────────────────────────────────────────────────────────
// Every line puts the same fact in the same column; the widths stand once, so
// that the headings cannot drift away from them.

const COL = {
  type: 'hidden md:block w-28 shrink-0',
  status: 'hidden lg:block w-28 shrink-0',
  folder: 'hidden lg:block w-36 shrink-0',
  modified: 'hidden sm:block w-36 shrink-0',
  size: 'hidden xl:block w-20 shrink-0 text-right',
  actions: 'w-[72px] shrink-0',
}

export function DocumentListHeader({ sort, onSort }: { sort: SortKey; onSort: (key: SortKey) => void }) {
  const { t } = useLanguage()
  const head = 'text-2xs font-semibold uppercase tracking-wider text-content-tertiary'
  const by = (key: SortKey, label: string, className?: string) => (
    <button
      type="button"
      onClick={() => onSort(key)}
      aria-pressed={sort === key}
      className={cn(head, 'flex w-full items-center gap-1 rounded transition-colors duration-fast ease-out hover:text-content', sort === key && '!text-content', className)}
    >
      {label}
      {sort === key && <ArrowDown className="h-3 w-3" aria-hidden="true" />}
    </button>
  )
  return (
    <div className="flex items-center gap-3 border-b border-line px-3 py-2.5 sm:px-4">
      <span className="w-8 shrink-0" aria-hidden="true" />
      <span className="min-w-0 flex-1">{by('name', t('workspace.sort.name'))}</span>
      <span className={cn(COL.type, head)}>{t('workspace.filterKind')}</span>
      <span className={cn(COL.status, head)}>{t('workspace.filterStatus')}</span>
      <span className={cn(COL.folder, head)}>{t('wsx.col.folder')}</span>
      <span className={COL.modified}>{by('modified', t('workspace.sort.modified'))}</span>
      <span className={COL.size}>{by('size', t('workspace.stat.size'), 'justify-end')}</span>
      <span className={COL.actions} aria-hidden="true" />
    </div>
  )
}

export const DocumentRow = memo(function DocumentRow(props: DocumentProps) {
  const { doc, folder, on, active } = props
  const { t } = useLanguage()
  const when = useEdited(doc)
  const kind = t(KIND_META[doc.kind].labelKey)
  return (
    <li
      {...whole(props)}
      data-doc-row={doc.id}
      className={cn(
        'group relative flex items-center gap-3 px-3 py-2.5 transition-colors duration-fast ease-out hover:bg-surface-elevated sm:px-4',
        'border-t border-line-subtle first:border-t-0',
        active && 'bg-surface-elevated',
        FOCUSED, 'has-[[data-doc-link]:focus-visible]:ring-inset',
      )}
    >
      <KindIcon kind={doc.kind} size={32} className="shrink-0" />
      <div className="min-w-0 flex-1">
        <div className="flex min-w-0 items-center gap-2">
          <Title {...props} key={String(props.renaming)} className="font-medium" />
          <PrivacyMark doc={doc} />
          {doc.share_count > 0 && <span className="hidden shrink-0 sm:inline-flex"><SharedBadge count={doc.share_count} onClick={() => on.share(doc)} /></span>}
          <span className="hidden min-w-0 md:inline-flex"><TagPills tags={doc.tags} /></span>
        </div>
        {/* On a phone the columns are gone; what they say stands here. */}
        <p className="mt-0.5 truncate text-2xs text-content-tertiary sm:hidden">{kind} · {when.edited}</p>
      </div>
      <span className={cn(COL.type, 'text-xs text-content-secondary')}>{kind}</span>
      <span className={COL.status}><StatusBadge status={doc.status} /></span>
      <span className={cn(COL.folder, 'min-w-0')}>{folder ? <FolderChip folder={folder} /> : <span className="text-xs text-content-tertiary">—</span>}</span>
      <span className={cn(COL.modified, 'truncate text-xs text-content-secondary')} title={when.on}>{when.edited}</span>
      <span className={cn(COL.size, 'text-xs tabular-nums text-content-tertiary')}>{formatBytes(doc.size_bytes)}</span>
      <div className={cn(COL.actions, 'flex items-center justify-end')}>
        <StarButton doc={doc} on={on} />
        <MoreButton doc={doc} on={on} />
      </div>
    </li>
  )
})
