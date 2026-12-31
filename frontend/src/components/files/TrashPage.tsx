import { useMemo, useState, type ReactNode } from 'react'
import { useNavigate, useParams } from 'react-router-dom'
import { RotateCcw, Trash2 } from 'lucide-react'
import { itemsApi, spacesApi, type TrashEntry } from '../../api'
import { useAuth } from '../../context/AuthContext'
import { useLanguage } from '../../context/LanguageContext'
import { useFormat } from '../../context/PreferencesContext'
import { useSpaces } from '../../context/SpacesContext'
import { useToast } from '../../context/ToastContext'
import { usePages, type Page } from '../../hooks/usePages'
import { useSlow } from '../../hooks/useSlow'
import { filesChanged, useFilesChanged } from '../../services/fileChanges'
import { fileErrorText } from '../../utils/fileError'
import { formatBytes } from '../../utils/format'
import { trashPath } from '../../utils/places'
import { useFilesGoHere } from '../shell/shell'
import { Button, Dialog, EmptyState, IconButton, PageHeader, Select, SkeletonRow, cn } from '../ui'
import { ItemGlyph } from './FileTypeIcon'
import { canEdit, canManage, spaceName } from './names'
import TryAgain from './TryAgain'

const DAY = 24 * 60 * 60 * 1000
type Question = { kind: 'purge'; entries: TrashEntry[] } | { kind: 'empty' }

/** What was deleted, of one's own files or a team folder's. Everybody who may
 *  change files there can bring something back; deleting for good takes a
 *  manager. */
export default function TrashPage() {
  const { t } = useLanguage()
  const { space } = useParams()
  const { personal, teams, visits } = useSpaces()
  const navigate = useNavigate()
  const spaces = useMemo(() => [...(personal ? [personal] : []), ...[...teams, ...visits].filter(canEdit)], [personal, teams, visits])
  const id = space ?? personal?.id ?? ''
  const here = spaces.find((s) => s.id === id)
  useFilesGoHere(null)
  return (
    <TrashOf
      key={id}
      id={id}
      manages={!!here && canManage(here)}
      picker={spaces.length > 1 && (
        <Select
          aria-label={t('files.trashOf')}
          options={spaces.map((s) => ({ value: s.id, label: spaceName(s, t) }))}
          value={id}
          onChange={(e) => navigate(trashPath(e.target.value === personal?.id ? undefined : e.target.value))}
          containerClassName="w-56"
        />
      )}
    />
  )
}

function TrashOf({ id, manages, picker }: { id: string; manages: boolean; picker: ReactNode }) {
  const { t } = useLanguage()
  const { me } = useAuth()
  const fmt = useFormat()
  const { showToast } = useToast()
  const list = usePages<TrashEntry, Page<TrashEntry>>(id, async (offset, limit) => (id ? (await spacesApi.trash(id, limit, offset)).data : { items: [], more: false }), 200)
  useFilesChanged(list.reload)
  const [ticked, setTicked] = useState<ReadonlySet<string>>(new Set())
  const [question, setQuestion] = useState<Question | null>(null)
  const [busy, setBusy] = useState(false)
  const slow = useSlow(list.loading)
  const chosen = list.items.filter((e) => ticked.has(e.id))
  const all = list.items.length > 0 && chosen.length === list.items.length

  const act = async (does: () => Promise<unknown>, said: string) => {
    setBusy(true)
    try {
      await does()
      showToast(said)
      setTicked(new Set())
      setQuestion(null)
    } catch (err) {
      showToast(fileErrorText(err, t), 'error')
    } finally {
      setBusy(false)
      filesChanged()
    }
  }
  const named = (entries: TrashEntry[]) => (entries.length === 1 ? t('common.quoted', { name: entries[0].name }) : t('files.things', { count: entries.length }))
  const restore = (entries: TrashEntry[]) => act(() => itemsApi.restore(entries.map((e) => e.id)), t('files.restored', { what: named(entries) }))
  const days = (e: TrashEntry) => Math.max(0, Math.ceil((new Date(e.purge_at).getTime() - Date.now()) / DAY))

  return (
    <>
      <PageHeader
        eyebrow={t('files.title')}
        title={t('nav.trash')}
        description={t('files.trashAbout', { days: me!.company.trash_days })}
        actions={(
          <>
            {picker}
            {manages && list.items.length > 0 && <Button variant="danger" leadingIcon={<Trash2 className="h-4 w-4" />} onClick={() => setQuestion({ kind: 'empty' })}>{t('files.emptyTrash')}</Button>}
          </>
        )}
      />
      <div className="px-5 pb-8 sm:px-8">
        {list.loading ? slow && <SkeletonRow /> : (
          <>
            {!!list.error && <div className="pb-4"><TryAgain error={list.error} onRetry={list.reload} loading={list.busy} /></div>}
            {list.items.length === 0 && !list.error && <EmptyState icon={<Trash2 className="h-6 w-6" />} title={t('files.trashEmpty')} description={t('files.trashEmptyHint')} />}
          </>
        )}
        {list.items.length > 0 && (
          <>
            <div className="flex min-h-[2.75rem] flex-wrap items-center gap-2 pb-2">
              <label className="flex cursor-pointer items-center gap-2.5 pl-4 text-sm text-content-secondary">
                <input
                  type="checkbox"
                  checked={all}
                  ref={(el) => { if (el) el.indeterminate = chosen.length > 0 && !all }}
                  onChange={() => setTicked(all ? new Set() : new Set(list.items.map((e) => e.id)))}
                  className="h-4 w-4 rounded accent-[var(--color-accent)]"
                />
                {chosen.length ? t('bulk.selected', { count: chosen.length }) : t('bulk.selectAll')}
              </label>
              {chosen.length > 0 && (
                <>
                  <Button size="sm" leadingIcon={<RotateCcw className="h-4 w-4" />} loading={busy && !question} onClick={() => restore(chosen)}>{t('files.restore')}</Button>
                  {chosen.every(canManage) && <Button size="sm" variant="danger" onClick={() => setQuestion({ kind: 'purge', entries: chosen })}>{t('files.deleteForGood')}</Button>}
                </>
              )}
            </div>
            <ul className="divide-y divide-[var(--border-subtle)] overflow-hidden rounded-xl border border-line bg-surface [box-shadow:var(--surface-highlight),var(--shadow-sm)]">
              {list.items.map((e) => (
                <li key={e.id} data-trash={e.id} className={cn('flex items-center gap-3 px-4 py-2.5', ticked.has(e.id) && 'bg-[color-mix(in_srgb,var(--color-accent)_10%,transparent)]')}>
                  <input
                    type="checkbox"
                    checked={ticked.has(e.id)}
                    onChange={() => setTicked((was) => { const next = new Set(was); if (!next.delete(e.id)) next.add(e.id); return next })}
                    className="h-4 w-4 shrink-0 rounded accent-[var(--color-accent)]"
                    aria-label={t('files.select', { name: e.name })}
                  />
                  <ItemGlyph item={e} />
                  <span className="min-w-0 flex-1">
                    <span className="block truncate text-sm font-medium text-content" title={e.name}>{e.name}</span>
                    <span className="block truncate text-xs text-content-tertiary">
                      {[
                        e.path || t('files.atTop'),
                        e.kind === 'folder' && e.items > 1 && t('files.inside', { count: e.items - 1 }), // the folder itself counts as one
                        formatBytes(e.size),
                        e.deleted_by ? t('files.deletedBy', { who: e.deleted_by, when: fmt.relative(e.deleted_at) }) : fmt.relative(e.deleted_at),
                      ].filter(Boolean).join(' · ')}
                    </span>
                  </span>
                  <span className={cn('num hidden shrink-0 text-xs sm:block', days(e) <= 3 ? 'text-warning' : 'text-content-tertiary')} title={fmt.dateTime(e.purge_at)}>
                    {t('files.daysLeft', { count: days(e) })}
                  </span>
                  <span className="flex shrink-0 items-center gap-0.5">
                    <IconButton size="sm" label={t('files.restoreNamed', { name: e.name })} onClick={() => restore([e])}><RotateCcw className="h-4 w-4" /></IconButton>
                    {canManage(e) && <IconButton size="sm" label={t('files.purgeNamed', { name: e.name })} onClick={() => setQuestion({ kind: 'purge', entries: [e] })}><Trash2 className="h-4 w-4" /></IconButton>}
                  </span>
                </li>
              ))}
            </ul>
            {list.more && <div className="flex justify-center pt-4"><Button onClick={list.loadMore} loading={list.busy}>{t('common.showMore')}</Button></div>}
          </>
        )}
      </div>
      <Dialog
        open={question !== null}
        onClose={() => setQuestion(null)}
        dismissOnOverlayClick={false}
        title={question?.kind === 'purge' ? t('files.purgeAsk', { what: named(question.entries) }) : t('files.emptyTrashAsk')}
        description={t('files.purgeHint')}
        footer={(
          <>
            <Button onClick={() => setQuestion(null)}>{t('common.cancel')}</Button>
            <Button
              variant="danger"
              loading={busy}
              onClick={() => (question?.kind === 'purge'
                ? act(() => itemsApi.purge(question.entries.map((e) => e.id)), t('files.purged', { what: named(question.entries) }))
                : act(() => spacesApi.emptyTrash(id), t('files.trashEmptied')))}
            >
              {t(question?.kind === 'purge' ? 'files.deleteForGood' : 'files.emptyTrash')}
            </Button>
          </>
        )}
      />
    </>
  )
}
