import { Archive, Code2, File, FileText, Film, Folder, Image, Music } from 'lucide-react'
import { categoryOf, CATEGORY_COLOR, type FileCategory } from '../../utils/fileTypes'
import { cn } from '../ui/cn'

const ICON: Record<FileCategory, typeof File> = {
  images: Image, videos: Film, audio: Music, documents: FileText, archives: Archive, code: Code2, other: File,
}

/**
 * A file's type as an icon in its type colour: the validated `--viz-*` palette
 * Space Lens and the Home storage ring use, so a type looks the same wherever
 * it appears. Decorative: the file name next to it carries the meaning.
 */
export function FileTypeIcon({ mimeType, className }: { mimeType: string; className?: string }) {
  const category = categoryOf(mimeType)
  const Icon = ICON[category]
  return <Icon className={className} style={{ color: CATEGORY_COLOR[category] }} aria-hidden />
}

/** The type's icon on a faint wash of the type's colour. */
export function CategoryGlyph({ category, size = 'md' }: { category: FileCategory; size?: 'sm' | 'md' }) {
  const Icon = ICON[category]
  const color = CATEGORY_COLOR[category]
  return (
    <span
      aria-hidden
      className={cn('flex shrink-0 items-center justify-center rounded-md', size === 'sm' ? 'h-6 w-6' : 'h-8 w-8')}
      style={{ background: `color-mix(in srgb, ${color} 16%, transparent)`, color }}
    >
      <Icon className={size === 'sm' ? 'h-3.5 w-3.5' : 'h-4 w-4'} />
    </span>
  )
}

/** For a file its type's, for a folder a folder. */
export function ItemGlyph({ item, size = 'md' }: { item: { kind: 'file' | 'folder'; mime?: string }; size?: 'sm' | 'md' }) {
  if (item.kind === 'file') return <CategoryGlyph category={categoryOf(item.mime ?? '')} size={size} />
  return (
    <span aria-hidden className={cn('flex shrink-0 items-center justify-center rounded-md bg-surface-elevated text-content-secondary', size === 'sm' ? 'h-6 w-6' : 'h-8 w-8')}>
      <Folder className={size === 'sm' ? 'h-3.5 w-3.5' : 'h-4 w-4'} />
    </span>
  )
}

export default FileTypeIcon
