import { Copy, Download, FolderInput, Star, Trash2, X } from 'lucide-react'
import { useLanguage } from '../../context/LanguageContext'
import { Button, IconButton } from '../ui'
import { useItemActions } from './ItemActions'
import { canEdit } from './names'
import type { Selection } from './useSelection'

/** What can be done with everything that is ticked. It stays at the top while
 *  the list scrolls. */
export default function BulkBar({ selection }: { selection: Selection }) {
  const { t } = useLanguage()
  const actions = useItemActions()
  const { list } = selection
  if (list.length === 0) return null
  const edit = list.every(canEdit)
  const starred = list.every((i) => i.starred)
  return (
    <div className="sticky top-0 z-10 bg-surface-base px-5 pb-3 pt-1 sm:px-8">
      <div role="toolbar" aria-label={t('bulk.selected', { count: list.length })} className="flex flex-wrap items-center gap-1 rounded-xl border border-line bg-surface-elevated py-1.5 pl-4 pr-1.5 [box-shadow:var(--surface-highlight),var(--shadow-sm)]">
        <span className="num mr-auto text-sm font-medium text-content" role="status">{t('bulk.selected', { count: list.length })}</span>
        <Button size="sm" variant="ghost" leadingIcon={<Download className="h-4 w-4" />} onClick={() => actions.download(list)}>{t('action.download')}</Button>
        {edit && <Button size="sm" variant="ghost" leadingIcon={<FolderInput className="h-4 w-4" />} onClick={() => actions.move(list)}>{t('bulk.move')}</Button>}
        <Button size="sm" variant="ghost" leadingIcon={<Copy className="h-4 w-4" />} onClick={() => actions.copy(list)}>{t('files.copy')}</Button>
        <Button size="sm" variant="ghost" leadingIcon={<Star className="h-4 w-4" />} onClick={() => actions.star(list, !starred)}>{t(starred ? 'action.unstar' : 'action.star')}</Button>
        {edit && <Button size="sm" variant="ghost" className="!text-danger" leadingIcon={<Trash2 className="h-4 w-4" />} onClick={() => actions.trash(list)}>{t('files.toTrash')}</Button>}
        <IconButton size="sm" label={t('bulk.clear')} onClick={selection.clear}><X className="h-4 w-4" /></IconButton>
      </div>
    </div>
  )
}
