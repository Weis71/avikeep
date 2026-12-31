import { useState } from 'react'
import type { DragEvent, MouseEvent } from 'react'
import { MoreHorizontal, Pencil, Plus, Trash2 } from 'lucide-react'
import { useLanguage } from '../../context/LanguageContext'
import { Button, ContextMenu, cn } from '../ui'
import { DRAGGED_DOCUMENT } from './DocumentCard'
import { IconFolder } from './icons'
import { FOLDER_COLORS } from './model'
import type { WorkspaceFolderView } from './model'

export interface FolderDoings {
  choose: (id: string | null) => void
  /** A document was dropped on a folder; null takes it out of its own. */
  drop: (document: string, folder: string | null) => void
  add: () => void
  change: (folder: WorkspaceFolderView) => void
  remove: (folder: WorkspaceFolderView) => void
}

/** The folders: a click shows what is in one, a document dropped on one goes
 *  into it. */
export default function FolderStrip({ folders, chosen, unfiled, on }: {
  folders: WorkspaceFolderView[]
  chosen: string | null
  /** How many documents are in no folder. */
  unfiled: number
  on: FolderDoings
}) {
  const { t } = useLanguage()
  const [menu, setMenu] = useState<{ folder: WorkspaceFolderView; at: { x: number; y: number } } | null>(null)
  const nameOf = (f: WorkspaceFolderView) => f.name || t('workspace.untitledFolder')
  const name = menu ? nameOf(menu.folder) : ''
  return (
    <div className="flex flex-wrap items-center gap-2">
      <Folder name={t('workspace.allFolders')} chosen={!chosen} onChoose={() => on.choose(null)} onDocument={(id) => on.drop(id, null)} />
      {folders.map((folder) => (
        <Folder
          key={folder.id}
          name={nameOf(folder)}
          color={folder.color}
          count={folder.count}
          chosen={chosen === folder.id}
          onChoose={() => on.choose(folder.id)}
          onDocument={(id) => on.drop(id, folder.id)}
          onMenu={(at) => setMenu({ folder, at })}
        />
      ))}
      <Button size="sm" variant="ghost" leadingIcon={<Plus className="h-3.5 w-3.5" />} onClick={on.add}>{t('workspace.newFolder')}</Button>
      {unfiled > 0 && folders.length > 0 && <span className="text-2xs text-content-tertiary">{t('workspace.unfiledCount', { n: unfiled })}</span>}

      <ContextMenu
        at={menu?.at ?? null}
        onClose={() => setMenu(null)}
        title={name}
        label={name}
        items={menu ? [
          { id: 'change', icon: <Pencil className="h-4 w-4" />, label: t('workspace.changeFolder'), onSelect: () => on.change(menu.folder) },
          { id: 'remove', icon: <Trash2 className="h-4 w-4" />, label: t('workspace.deleteFolder'), destructive: true, onSelect: () => on.remove(menu.folder) },
        ] : []}
      />
    </div>
  )
}

function Folder({ name, color, count, chosen, onChoose, onDocument, onMenu }: {
  name: string
  color?: WorkspaceFolderView['color']
  count?: number
  chosen: boolean
  onChoose: () => void
  onDocument: (id: string) => void
  onMenu?: (at: { x: number; y: number }) => void
}) {
  const { t } = useLanguage()
  const [over, setOver] = useState(false)
  const look = color && FOLDER_COLORS[color]
  const drop = {
    onDragOver: (e: DragEvent) => {
      if (!e.dataTransfer.types.includes(DRAGGED_DOCUMENT)) return
      e.preventDefault()
      e.dataTransfer.dropEffect = 'move'
      setOver(true)
    },
    onDragLeave: (e: DragEvent) => { if (!e.currentTarget.contains(e.relatedTarget as Node | null)) setOver(false) },
    onDrop: (e: DragEvent) => {
      setOver(false)
      const id = e.dataTransfer.getData(DRAGGED_DOCUMENT)
      if (!id) return
      e.preventDefault()
      onDocument(id)
    },
  }
  return (
    <div
      {...drop}
      onContextMenu={onMenu && ((e: MouseEvent) => { e.preventDefault(); onMenu({ x: e.clientX, y: e.clientY }) })}
      data-folder={name}
      className={cn(
        'group inline-flex h-8 items-center rounded-md border text-xs font-medium transition-colors duration-fast ease-out',
        over || chosen ? 'border-[var(--color-accent)] text-content' : 'border-line text-content-secondary hover:border-line-strong hover:text-content',
        over ? 'bg-surface-selected' : chosen ? look?.bg ?? 'bg-surface-elevated' : 'bg-surface',
      )}
    >
      <button type="button" aria-pressed={chosen} onClick={onChoose} className="inline-flex h-full items-center gap-1.5 rounded-md px-2.5">
        <IconFolder className={cn('h-3.5 w-3.5', look?.fg)} aria-hidden="true" />
        <span className="max-w-[140px] truncate">{name}</span>
        {count !== undefined && <span className="num text-content-tertiary">{count}</span>}
      </button>
      {onMenu && (
        // There for the folder one is in, so that a finger can reach it too.
        <button
          type="button"
          aria-label={t('workspace.folderMenu', { name })}
          title={t('workspace.moreActions')}
          aria-haspopup="menu"
          onClick={(e) => { const { left, bottom } = e.currentTarget.getBoundingClientRect(); onMenu({ x: left, y: bottom + 4 }) }}
          className={cn('mr-1 h-6 w-6 place-items-center rounded text-content-tertiary hover:bg-surface-selected hover:text-content', chosen ? 'grid' : 'hidden group-focus-within:grid group-hover:grid')}
        >
          <MoreHorizontal className="h-3.5 w-3.5" />
        </button>
      )}
    </div>
  )
}
