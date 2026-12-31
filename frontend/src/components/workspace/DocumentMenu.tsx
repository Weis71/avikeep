import { MonitorUp, Pencil, ShieldCheck, Tag, Trash2 } from 'lucide-react'
import type { WorkspaceStatus } from '../../api'
import { useLanguage } from '../../context/LanguageContext'
import { ContextMenu, cn } from '../ui'
import type { DropdownItem } from '../ui'
import { IconFolder, IconSharedByMe } from './icons'
import { FOLDER_COLORS, STATUS_META, STATUS_ORDER } from './model'
import type { WorkspaceDoc, WorkspaceFolderView } from './model'

/** Whose menu is open, where, and which part of it. */
export interface OpenMenu {
  id: string
  at: { x: number; y: number }
  part?: 'status' | 'folder'
}

export interface DocumentDoings {
  rename: (doc: WorkspaceDoc) => void
  tags: (doc: WorkspaceDoc) => void
  status: (doc: WorkspaceDoc, status: WorkspaceStatus) => void
  move: (doc: WorkspaceDoc, folder: string | null) => void
  share: (doc: WorkspaceDoc) => void
  /** To the Office editor, or back from it. */
  office: (doc: WorkspaceDoc) => void
  remove: (doc: WorkspaceDoc) => void
}

/** Everything that can be done with a document, in one menu for the whole page. */
export default function DocumentMenu({ open, doc, folders, office, go, on }: {
  open: OpenMenu | null
  doc: WorkspaceDoc | undefined
  folders: WorkspaceFolderView[]
  /** This server has an Office editor. */
  office: boolean
  go: (menu: OpenMenu | null) => void
  on: DocumentDoings
}) {
  const { t } = useLanguage()
  if (!open || !doc) return null

  const folder = folders.find((f) => f.id === doc.folder_id)
  const folderName = (f: WorkspaceFolderView) => f.name || t('workspace.untitledFolder')
  // `at` anew: the menu opens where it stood, with the other part in it.
  const show = (part: OpenMenu['part']) => () => go({ ...open, at: { ...open.at }, part })

  const all: DropdownItem[] = [
    { id: 'rename', icon: <Pencil className="h-4 w-4" />, label: t('action.rename'), onSelect: () => on.rename(doc) },
    { id: 'tags', icon: <Tag className="h-4 w-4" />, label: t('workspace.menu.tags'), meta: doc.tags.length || undefined, onSelect: () => on.tags(doc) },
    { id: 'status', icon: part(STATUS_META[doc.status].icon), label: t('workspace.menu.status'), meta: t(STATUS_META[doc.status].labelKey), separatorBefore: true, onSelect: show('status') },
    { id: 'move', icon: <IconFolder className="h-4 w-4" />, label: t('workspace.menu.moveTo'), meta: folder && <span className="inline-block max-w-[84px] truncate align-bottom">{folderName(folder)}</span>, onSelect: show('folder') },
    { id: 'share', icon: <IconSharedByMe className="h-4 w-4" />, label: t('workspace.share.menuItem'), separatorBefore: true, onSelect: () => on.share(doc) },
    // Without the editor a document still finds the way back.
    ...(doc.edit_mode === 'collaborative'
      ? [{ id: 'office', icon: <ShieldCheck className="h-4 w-4" />, label: t('workspace.menu.returnE2ee'), onSelect: () => on.office(doc) }]
      : office ? [{ id: 'office', icon: <MonitorUp className="h-4 w-4" />, label: t('workspace.collab.openIn'), onSelect: () => on.office(doc) }] : []),
    { id: 'remove', icon: <Trash2 className="h-4 w-4" />, label: t('action.delete'), destructive: true, separatorBefore: true, onSelect: () => on.remove(doc) },
  ]
  const statuses: DropdownItem[] = STATUS_ORDER.map((status) => ({
    id: status, icon: part(STATUS_META[status].icon, STATUS_META[status].fg), label: t(STATUS_META[status].labelKey),
    selected: doc.status === status, onSelect: () => on.status(doc, status),
  }))
  const places: DropdownItem[] = [
    { id: 'none', icon: <IconFolder className="h-4 w-4" />, label: t('workspace.noFolder'), selected: !folder, onSelect: () => on.move(doc, null) },
    ...folders.map((f) => ({
      id: f.id, icon: <IconFolder className={cn('h-4 w-4', FOLDER_COLORS[f.color].fg)} />, label: folderName(f),
      selected: f === folder, onSelect: () => on.move(doc, f.id),
    })),
  ]

  const name = doc.title || t('workspace.untitled')
  return (
    <ContextMenu
      at={open.at}
      onClose={() => go(null)}
      title={name}
      label={name}
      items={open.part === 'status' ? statuses : open.part === 'folder' ? places : all}
    />
  )
}

const part = (Icon: (typeof STATUS_META)[WorkspaceStatus]['icon'], look?: string) => <Icon className={cn('h-4 w-4', look)} />
