import { useMemo } from 'react'
import { RotateCcw, Trash2 } from 'lucide-react'
import { useLanguage } from '../../../context/LanguageContext'
import { useFormat } from '../../../context/PreferencesContext'
import { useToast } from '../../../context/ToastContext'
import { deleteForGood, restore, trashed, type Entry } from '../../../services/spaces/files'
import { noteOf } from '../../../services/spaces/space'
import { atLeast } from '../../../utils/spaces/texts'
import { ItemGlyph } from '../../files/FileTypeIcon'
import { ActionDialog, Button, EmptyState, IconButton, useWindow } from '../../ui'
import type { PartProps } from './SpacePage'
import { spaceErrorText } from './spaceText'

/** What members put in the Trash of a space. It stays until one of them
 *  deletes it: the server does not know what lies here. */
export default function SpaceTrash({ space, now }: PartProps) {
  const { t } = useLanguage()
  const fmt = useFormat()
  const { showToast } = useToast()
  const rows = useMemo(() => trashed(now.entries), [now.entries])
  const edit = atLeast(now.role, 'editor') && !now.problem
  const asked = useWindow<Entry[]>()
  const nameOf = (id: string) => now.members.find((m) => m.id === id)?.name ?? t('vs.former')
  const what = (list: readonly Entry[]) => (list.length === 1 ? t('common.quoted', { name: list[0].name }) : t('files.things', { count: list.length }))
  const back = async (e: Entry) => {
    try {
      await space.change(restore([e.id]), noteOf('restore', [e.name]))
      showToast(t('files.restored', { what: what([e]) }))
    } catch (err) {
      showToast(spaceErrorText(err, t), 'error')
    }
  }

  if (rows.length === 0) return <EmptyState icon={<Trash2 className="h-6 w-6" />} title={t('files.trashEmpty')} description={t('files.trashEmptyHint')} />
  return (
    <div className="space-y-3 pt-1">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <p className="text-sm text-content-tertiary">{t('vs.trashHint')}</p>
        {edit && <Button size="sm" variant="danger" id="space-empty-trash" onClick={() => asked.show(rows)}>{t('files.emptyTrash')}</Button>}
      </div>
      <ul className="divide-y divide-[var(--border-subtle)] rounded-xl border border-line bg-surface">
        {rows.map((e) => (
          <li key={e.id} data-trashed={e.id} className="flex items-center gap-3 px-3.5 py-2.5">
            <ItemGlyph item={e} />
            <span className="min-w-0 flex-1">
              <span className="block truncate text-sm font-medium text-content" title={e.name}>{e.name}</span>
              <span className="block truncate text-xs text-content-tertiary">{t('files.deletedBy', { who: nameOf(e.deleted!.by), when: fmt.relative(e.deleted!.at) })}</span>
            </span>
            {edit && <IconButton size="sm" label={t('files.restoreNamed', { name: e.name })} onClick={() => { void back(e) }}><RotateCcw className="h-4 w-4" /></IconButton>}
            {edit && <IconButton size="sm" label={t('files.purgeNamed', { name: e.name })} onClick={() => asked.show([e])}><Trash2 className="h-4 w-4 text-danger" /></IconButton>}
          </li>
        ))}
      </ul>
      {asked.about && (
        <ActionDialog
          key={asked.key} open={asked.open} onClose={asked.hide} danger title={t('files.purgeAsk', { what: what(asked.about) })} description={t('files.purgeHint')} confirm={t('files.deleteForGood')}
          errorText={(err) => spaceErrorText(err, t)}
          run={async () => {
            const list = asked.about!
            await space.change(deleteForGood(list.map((e) => e.id)), noteOf('delete', list.map((e) => e.name)))
            showToast(t('files.purged', { what: what(list) }))
          }}
        />
      )}
    </div>
  )
}
