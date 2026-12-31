/**
 * Space Lens · Clean up: four places to get space back, each a real list of
 * real files with real actions.
 *
 *   Duplicates   same name + same size (the server's rule), one copy kept
 *   Large files  by size, filterable by size and type
 *   Old files    unchanged for 6 months / 1 year / 2 years
 *   Trash        what still uses space; restore, delete permanently, empty
 *
 * Nothing is removed without the confirmation in dialogs.tsx, files someone
 * starred or shared are never pre-selected, and moving to Trash can be taken
 * back (Undo in the banner, Restore here) until the Trash is emptied.
 */
import { useEffect, useMemo, useState, type ReactNode } from 'react'
import { ArchiveRestore, CheckCircle2, Clock, Copy, Database, ExternalLink, FolderOpen, RotateCcw, Trash2 } from 'lucide-react'
import type { TrashEntry } from '../../api'
import { ItemGlyph, CategoryGlyph } from '../files/FileTypeIcon'
import { Badge, Button, Card, EmptyState, IconButton, Notice, Select, Skeleton, cn } from '../ui'
import { useLanguage } from '../../context/LanguageContext'
import { useFormat } from '../../context/PreferencesContext'
import { useAuth } from '../../context/AuthContext'
import {
  CATEGORY_ORDER, DAY_MS, LARGE_FILE_BYTES, OLD_FILE_DAYS, duplicateSets, largeFiles, oldFiles,
  setsLeftWithoutCopy, sortFiles, totals, type CategoryFilter, type DuplicateSet, type LensFile, type LensIndex, type SortMode,
} from '../../utils/spaceLensAnalysis'
import type { TranslationKey } from '../../i18n'
import { AGE_STEPS, SIZE_STEPS, type CleanPreset, type CleanView } from './types'
import { useTrash, type LensData } from './useSpaceLens'
import { bytes, count, inDays } from './format'
import { Check, Flags } from './ui'

export interface CleanupActions {
  requestTrash: (files: LensFile[], lastCopySets?: number) => void
  restore: (ids: string[]) => void
  deleteForever: (items: { id: string; size: number }[]) => void
  emptyTrash: (count: number, bytes: number) => void
  /** Opens the folder in Files; with a file id, that file's row is brought into view there. */
  showInFiles: (folderId: string | null, fileId?: string) => void
  openTrashView: () => void
}

export default function CleanupTab({
  space, data, view, onView, preset, presetKey, version, busy, actions,
}: {
  space: string
  data: LensData
  view: CleanView
  onView: (v: CleanView) => void
  preset: CleanPreset | null
  /** Changes when another screen sends you here with filters, so the list re-opens with them. */
  presetKey: number
  version: number
  busy: boolean
  actions: CleanupActions
}) {
  const { t, currentLanguage: lang } = useLanguage()
  const r = data.report
  const index = data.index
  const sets = useMemo(() => (index ? duplicateSets(index.files) : []), [index])
  const large = useMemo(() => (index ? totals(largeFiles(index.files, LARGE_FILE_BYTES)) : null), [index])
  const dupCount = index ? sets.reduce((s, d) => s + d.copies.length - 1, 0) : r.duplicate_extra_copies
  const dupBytes = index ? sets.reduce((s, d) => s + d.reclaimable, 0) : r.duplicate_reclaimable

  // `rule` names what Large and Old count (100 MB+, 6 months+). Without it the
  // menu read "Large files 0 · 0 B" beside a list of files: the list follows
  // its filters (a type row on Overview opens it at any size), the count does not.
  const nav: { key: CleanView; icon: typeof Copy; label: string; rule?: string; n: number | null; size: number | null }[] = [
    { key: 'duplicates', icon: Copy, label: t('lens.clean.duplicates'), n: dupCount, size: dupBytes },
    { key: 'large', icon: Database, label: t('lens.clean.large'), rule: t('lens.size.100m'), n: large?.count ?? null, size: large?.bytes ?? null },
    { key: 'old', icon: Clock, label: t('lens.clean.old'), rule: t('lens.age.6m'), n: r.stale_count, size: r.stale_size },
    { key: 'trash', icon: Trash2, label: t('lens.clean.trash'), n: r.trash_count, size: r.trash_size },
  ]

  return (
    <div className="grid grid-cols-1 gap-5 lg:grid-cols-[15rem_minmax(0,1fr)]">
      <nav aria-label={t('lens.clean.nav')} className="lg:sticky lg:top-4 lg:self-start">
        {/* All four always in view: a grid on phones and tablets, a column beside the list on wide screens. */}
        <ul className="grid grid-cols-2 gap-2 sm:grid-cols-4 lg:flex lg:flex-col lg:gap-1">
          {nav.map((n) => {
            const Icon = n.icon
            const on = n.key === view
            return (
              <li key={n.key} className="min-w-0">
                <button
                  type="button"
                  onClick={() => onView(n.key)}
                  aria-current={on ? 'page' : undefined}
                  data-view={n.key}
                  className={cn(
                    'flex w-full items-center gap-3 rounded-lg border px-3 py-2.5 text-left transition-colors duration-fast ease-out',
                    on ? 'border-[color:var(--sel-border)] bg-[color:var(--sel-bg)]' : 'border-transparent hover:bg-surface-hover',
                  )}
                >
                  <Icon className={cn('h-4 w-4 shrink-0', on ? 'text-content' : 'text-content-tertiary')} aria-hidden="true" />
                  <span className="min-w-0 flex-1">
                    <span className={cn('block truncate text-sm', on ? 'font-medium text-content' : 'text-content-secondary')}>{n.label}</span>
                    {n.size !== null && (
                      <span className="block truncate text-2xs tabular-nums text-content-tertiary">
                        {n.rule ? `${n.rule} · ` : ''}{n.n !== null ? `${count(n.n, lang)} · ` : ''}{bytes(n.size)}
                      </span>
                    )}
                  </span>
                </button>
              </li>
            )
          })}
        </ul>
      </nav>

      <div className="min-w-0">
        {view === 'trash' ? (
          <TrashPanel space={space} version={version} busy={busy} actions={actions} />
        ) : !index ? (
          <Notice>{t('lens.indexError')}</Notice>
        ) : view === 'duplicates' ? (
          <DuplicatesPanel sets={sets} index={index} busy={busy} actions={actions} />
        ) : view === 'large' ? (
          <FilesPanel key={`large-${presetKey}`} mode="large" index={index} now={data.loadedAt} preset={preset} busy={busy} actions={actions} />
        ) : (
          <FilesPanel key={`old-${presetKey}`} mode="old" index={index} now={data.loadedAt} preset={preset} busy={busy} actions={actions} />
        )}
      </div>
    </div>
  )
}

// ─── Selection ──────────────────────────────────────────────────────────────

function useSelection(validIds: readonly string[]) {
  const [sel, setSel] = useState<Set<string>>(() => new Set())
  // Drop ids that left the list (moved to Trash, filtered out, deleted elsewhere).
  useEffect(() => {
    setSel((prev) => {
      if (prev.size === 0) return prev
      const valid = new Set(validIds)
      let changed = false
      const next = new Set<string>()
      for (const id of prev) { if (valid.has(id)) next.add(id); else changed = true }
      return changed ? next : prev
    })
  }, [validIds])
  return {
    sel,
    toggle: (id: string, on: boolean) => setSel((p) => { const n = new Set(p); if (on) n.add(id); else n.delete(id); return n }),
    setMany: (ids: readonly string[], on: boolean) => setSel((p) => { const n = new Set(p); for (const id of ids) { if (on) n.add(id); else n.delete(id) } return n }),
    replace: (ids: readonly string[]) => setSel(new Set(ids)),
    clear: () => setSel(new Set()),
  }
}

function SelectionBar({ n, size, onClear, children }: { n: number; size: number; onClear: () => void; children: ReactNode }) {
  const { t, currentLanguage: lang } = useLanguage()
  if (n === 0) return null
  return (
    <div className="sticky bottom-4 z-10 mt-4" data-testid="lens-selection">
      <div className="flex flex-wrap items-center gap-3 rounded-lg border border-line-strong bg-surface-overlay px-4 py-2.5 shadow-lg">
        <span className="text-sm font-medium tabular-nums text-content">{t('lens.sel.count', { n: count(n, lang), size: bytes(size) })}</span>
        <Button size="sm" variant="ghost" onClick={onClear}>{t('lens.sel.clear')}</Button>
        <div className="ml-auto flex items-center gap-2">{children}</div>
      </div>
    </div>
  )
}

// ─── A file row ─────────────────────────────────────────────────────────────

function FileRow({ file, checked, onCheck, sub, badge, disabled, onShowInFiles }: {
  file: LensFile; checked: boolean; onCheck: (v: boolean) => void
  sub: string; badge?: ReactNode; disabled?: boolean; onShowInFiles: () => void
}) {
  const { t } = useLanguage()
  return (
    // On a phone the type icon goes and the size moves under the name: with
    // both beside it, the name was cut to four letters ("Quar…").
    <li className={cn('group flex items-center gap-2 sm:gap-3 px-3 py-2.5 transition-colors duration-fast ease-out', checked ? 'bg-surface-selected' : 'hover:bg-surface-hover')} data-file-id={file.id}>
      <Check checked={checked} onChange={onCheck} label={t('lens.list.select', { name: file.name })} disabled={disabled} />
      <span className="hidden sm:contents"><CategoryGlyph category={file.category} size="sm" /></span>
      <span className="min-w-0 flex-1">
        <span className="flex min-w-0 items-center gap-2">
          <span className="truncate text-sm text-content" title={file.name}>{file.name}</span>
          <Flags starred={file.starred} shared={file.shared} />
          {badge}
        </span>
        <span className="block truncate text-2xs text-content-tertiary">
          <span className="tabular-nums text-content-secondary sm:hidden">{bytes(file.size)} · </span>{sub}
        </span>
      </span>
      <span className="hidden shrink-0 text-sm tabular-nums text-content sm:block">{bytes(file.size)}</span>
      <IconButton size="sm" variant="ghost" label={t('lens.showInFiles')} onClick={onShowInFiles} className="shrink-0">
        <FolderOpen className="h-4 w-4" />
      </IconButton>
    </li>
  )
}

const PAGE = 50

// ─── Large / Old ────────────────────────────────────────────────────────────

function FilesPanel({ mode, index, now, preset, busy, actions }: {
  mode: 'large' | 'old'; index: LensIndex; now: number; preset: CleanPreset | null; busy: boolean; actions: CleanupActions
}) {
  const { t, currentLanguage: lang } = useLanguage()
  const fmt = useFormat()
  const initialSize = SIZE_STEPS.find((s) => s.bytes === preset?.minBytes)?.key ?? (mode === 'large' ? '100m' : 'all')
  const initialAge = AGE_STEPS.find((s) => s.days === preset?.days)?.key ?? '6m'
  const [size, setSize] = useState<string>(initialSize)
  const [age, setAge] = useState<string>(initialAge)
  const [category, setCategory] = useState<CategoryFilter>(preset?.category ?? 'all')
  const [sort, setSort] = useState<SortMode>(preset?.sort ?? 'size')
  const [limit, setLimit] = useState(PAGE)

  const files = useMemo(() => {
    const minBytes = SIZE_STEPS.find((s) => s.key === size)?.bytes ?? 0
    const days = AGE_STEPS.find((s) => s.key === age)?.days ?? OLD_FILE_DAYS
    const list = mode === 'large'
      ? largeFiles(index.files, minBytes, category)
      : oldFiles(index.files, days, now, category).filter((f) => f.size >= minBytes)
    return sortFiles(list, sort)
  }, [mode, index, size, age, category, sort, now])

  useEffect(() => { setLimit(PAGE) }, [files])
  const ids = useMemo(() => files.map((f) => f.id), [files])
  const { sel, toggle, setMany, clear } = useSelection(ids)
  const shown = files.slice(0, limit)
  const shownIds = shown.map((f) => f.id)
  const allShown = shown.length > 0 && shownIds.every((id) => sel.has(id))
  const someShown = shownIds.some((id) => sel.has(id))
  const selFiles = files.filter((f) => sel.has(f.id))
  const selBytes = selFiles.reduce((s, f) => s + f.size, 0)
  const sum = useMemo(() => totals(files), [files])

  return (
    <Card padding="lg" data-testid={`lens-panel-${mode}`}>
      <h2 className="text-base font-semibold text-content">{mode === 'large' ? t('lens.clean.large') : t('lens.clean.old')}</h2>
      <p className="mt-1 text-sm text-content-tertiary">{mode === 'large' ? t('lens.large.intro') : t('lens.old.intro')}</p>

      <div className="mt-4 flex flex-wrap items-end gap-3">
        {mode === 'old' && (
          <Select
            size="sm" label={t('lens.filter.age')} value={age} onChange={(e) => setAge(e.target.value)}
            options={AGE_STEPS.map((s) => ({ value: s.key, label: t(`lens.age.${s.key}` as TranslationKey) }))}
            data-testid="lens-filter-age"
          />
        )}
        <Select
          size="sm" label={t('lens.filter.size')} value={size} onChange={(e) => setSize(e.target.value)}
          options={SIZE_STEPS.map((s) => ({ value: s.key, label: t(`lens.size.${s.key}` as TranslationKey) }))}
          data-testid="lens-filter-size"
        />
        <Select
          size="sm" label={t('lens.filter.type')} value={category} onChange={(e) => setCategory(e.target.value as CategoryFilter)}
          options={[{ value: 'all', label: t('lens.type.all') }, ...CATEGORY_ORDER.map((c) => ({ value: c, label: t(`lens.cat.${c}` as TranslationKey) }))]}
          data-testid="lens-filter-type"
        />
        <Select
          size="sm" label={t('lens.sort')} value={sort} onChange={(e) => setSort(e.target.value as SortMode)}
          options={[{ value: 'size', label: t('lens.sort.size') }, { value: 'oldest', label: t('lens.sort.oldest') }]}
          data-testid="lens-sort"
        />
        <span className="ml-auto pb-2 text-xs tabular-nums text-content-tertiary" data-testid="lens-list-total">
          {t('lens.trash.summary', { n: count(sum.count, lang), size: bytes(sum.bytes) })}
        </span>
      </div>

      {files.length === 0 ? (
        <EmptyState size="sm" className="mt-4" icon={<CheckCircle2 className="h-5 w-5" />} title={t('lens.list.none.title')} description={t('lens.list.none.body')} />
      ) : (
        <>
          <div className="mt-4 flex items-center gap-3 border-b border-line-subtle px-3 pb-2">
            <Check
              checked={allShown}
              indeterminate={someShown}
              onChange={(v) => setMany(shownIds, v)}
              label={t('lens.list.selectAll')}
              disabled={busy}
            />
            <span className="text-xs text-content-tertiary">{t('lens.list.selectAll')}</span>
          </div>
          <ul className="divide-y divide-[color:var(--border-subtle)]" data-testid="lens-file-list">
            {shown.map((f) => (
              <FileRow
                key={f.id}
                file={f}
                checked={sel.has(f.id)}
                onCheck={(v) => toggle(f.id, v)}
                disabled={busy}
                sub={`${index.path(f.folderId) || t('lens.map.root')} · ${t('lens.list.changed', { date: fmt.date(f.updatedAt) })}`}
                onShowInFiles={() => actions.showInFiles(f.folderId, f.id)}
              />
            ))}
          </ul>
          {files.length > limit && (
            <div className="mt-3 flex items-center justify-between gap-3">
              <span className="text-xs text-content-tertiary">{t('lens.list.showing', { shown: count(shown.length, lang), total: count(files.length, lang) })}</span>
              <Button size="sm" variant="secondary" onClick={() => setLimit((l) => l + PAGE)}>{t('common.showMore')}</Button>
            </div>
          )}
        </>
      )}

      <SelectionBar n={selFiles.length} size={selBytes} onClear={clear}>
        <Button size="sm" variant="danger" disabled={busy} onClick={() => actions.requestTrash(selFiles)} leadingIcon={<Trash2 className="h-3.5 w-3.5" />} data-testid="lens-trash-selected">
          {t('lens.trashAction')}
        </Button>
      </SelectionBar>
    </Card>
  )
}

// ─── Duplicates ─────────────────────────────────────────────────────────────

const SET_PAGE = 20

function DuplicatesPanel({ sets, index, busy, actions }: {
  sets: DuplicateSet[]; index: LensIndex; busy: boolean; actions: CleanupActions
}) {
  const { t, currentLanguage: lang } = useLanguage()
  const fmt = useFormat()
  const [limit, setLimit] = useState(SET_PAGE)
  const ids = useMemo(() => sets.flatMap((s) => s.copies.map((c) => c.id)), [sets])
  const { sel, toggle, replace, clear } = useSelection(ids)
  const suggested = useMemo(() => sets.flatMap((s) => s.suggested), [sets])
  const extra = sets.reduce((s, d) => s + d.copies.length - 1, 0)
  const reclaim = sets.reduce((s, d) => s + d.reclaimable, 0)
  const selFiles = useMemo(() => sets.flatMap((s) => s.copies.filter((c) => sel.has(c.id))), [sets, sel])
  const selBytes = selFiles.reduce((s, f) => s + f.size, 0)

  return (
    <Card padding="lg" data-testid="lens-panel-duplicates">
      <h2 className="text-base font-semibold text-content">{t('lens.clean.duplicates')}</h2>
      <p className="mt-1 text-sm text-content-tertiary">{t('lens.dup.intro')}</p>

      {sets.length === 0 ? (
        <EmptyState size="sm" className="mt-4" icon={<CheckCircle2 className="h-5 w-5" />} title={t('lens.dup.none.title')} description={t('lens.dup.none.body')} />
      ) : (
        <>
          <div className="mt-4 flex flex-wrap items-center gap-3">
            <span className="text-sm tabular-nums text-content-secondary" data-testid="lens-dup-summary">
              {t('lens.dup.summary', { sets: count(sets.length, lang), n: count(extra, lang), size: bytes(reclaim) })}
            </span>
            <Button
              size="sm" variant="secondary" className="ml-auto" disabled={busy || suggested.length === 0}
              onClick={() => replace(suggested)} data-testid="lens-dup-suggest"
            >
              {t('lens.dup.suggest')}
            </Button>
          </div>
          <ul className="mt-4 space-y-3">
            {sets.slice(0, limit).map((s) => (
              <li key={s.key} className="overflow-hidden rounded-lg border border-line" data-set={s.name}>
                {/* Wraps on a phone, so the name is not cut short by the counts. */}
                <div className="flex flex-wrap items-center gap-x-3 gap-y-0.5 border-b border-line-subtle bg-surface-elevated px-3 py-2">
                  <CategoryGlyph category={s.copies[0].category} size="sm" />
                  <span className="min-w-0 flex-1 basis-40 truncate text-sm font-medium text-content" title={s.name}>{s.name}</span>
                  <span className="shrink-0 text-xs tabular-nums text-content-tertiary">{t('lens.dup.each', { size: bytes(s.size), n: count(s.copies.length, lang) })}</span>
                </div>
                <ul className="divide-y divide-[color:var(--border-subtle)]">
                  {s.copies.map((c) => (
                    <FileRow
                      key={c.id}
                      file={c}
                      checked={sel.has(c.id)}
                      onCheck={(v) => toggle(c.id, v)}
                      disabled={busy}
                      sub={`${index.path(c.folderId) || t('lens.map.root')} · ${t('lens.detail.added')} ${fmt.date(c.createdAt)}`}
                      badge={c.id === s.keep ? <Badge tone="success">{t('lens.dup.keep')}</Badge> : undefined}
                      onShowInFiles={() => actions.showInFiles(c.folderId, c.id)}
                    />
                  ))}
                </ul>
              </li>
            ))}
          </ul>
          {sets.length > limit && (
            <div className="mt-3 flex items-center justify-between gap-3">
              <span className="text-xs text-content-tertiary">{t('lens.list.showing', { shown: count(Math.min(limit, sets.length), lang), total: count(sets.length, lang) })}</span>
              <Button size="sm" variant="secondary" onClick={() => setLimit((l) => l + SET_PAGE)}>{t('common.showMore')}</Button>
            </div>
          )}
        </>
      )}

      <SelectionBar n={selFiles.length} size={selBytes} onClear={clear}>
        <Button
          size="sm" variant="danger" disabled={busy}
          onClick={() => actions.requestTrash(selFiles, setsLeftWithoutCopy(sets, sel).length)}
          leadingIcon={<Trash2 className="h-3.5 w-3.5" />} data-testid="lens-trash-selected"
        >
          {t('lens.trashAction')}
        </Button>
      </SelectionBar>
    </Card>
  )
}

// ─── Trash ──────────────────────────────────────────────────────────────────

function TrashPanel({ space, version, busy, actions }: { space: string; version: number; busy: boolean; actions: CleanupActions }) {
  const { t, currentLanguage: lang } = useLanguage()
  const { me } = useAuth()
  const fmt = useFormat()
  const { items, failed, reload } = useTrash(space, version)
  const [limit, setLimit] = useState(PAGE)
  const sorted = useMemo(() => (items ? [...items].sort((a, b) => b.size - a.size || a.name.localeCompare(b.name)) : []), [items])
  const ids = useMemo(() => sorted.map((i) => i.id), [sorted])
  const { sel, toggle, setMany, clear } = useSelection(ids)
  const shown = sorted.slice(0, limit)
  const shownIds = shown.map((i) => i.id)
  const allShown = shown.length > 0 && shownIds.every((id) => sel.has(id))
  const someShown = shownIds.some((id) => sel.has(id))
  const selItems = sorted.filter((i) => sel.has(i.id))
  const selBytes = selItems.reduce((s, i) => s + i.size, 0)
  const total = sorted.reduce((s, i) => s + i.size, 0)

  const purge = (it: TrashEntry) => {
    const days = (Date.parse(it.purge_at) - Date.now()) / DAY_MS
    return days < 1 ? t('lens.trash.purgesSoon') : t('lens.trash.purges', { when: inDays(days, lang) })
  }

  return (
    <Card padding="lg" data-testid="lens-panel-trash">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0">
          <h2 className="text-base font-semibold text-content">{t('lens.clean.trash')}</h2>
          <p className="mt-1 text-sm text-content-tertiary">{t('lens.trash.intro', { days: me!.company.trash_days })}</p>
        </div>
        <div className="flex shrink-0 items-center gap-2">
          <Button size="sm" variant="ghost" onClick={actions.openTrashView} trailingIcon={<ExternalLink className="h-3.5 w-3.5" />}>
            {t('lens.trash.open')}
          </Button>
          {sorted.length > 0 && (
            <Button size="sm" variant="danger" disabled={busy} onClick={() => actions.emptyTrash(sorted.length, total)} data-testid="lens-empty-trash">
              {t('lens.trash.empty')}
            </Button>
          )}
        </div>
      </div>

      {items === null && !failed ? (
        <div className="mt-4 space-y-2">
          {[0, 1, 2].map((i) => <Skeleton key={i} height="h-10" />)}
        </div>
      ) : failed && items === null ? (
        <div className="mt-4">
          <Notice tone="warning" action={<Button size="sm" variant="secondary" onClick={() => void reload()}>{t('common.retry')}</Button>}>
            {t('lens.trash.loadError')}
          </Notice>
        </div>
      ) : sorted.length === 0 ? (
        <EmptyState size="sm" className="mt-4" icon={<Trash2 className="h-5 w-5" />} title={t('lens.trash.none.title')} description={t('lens.trash.none.body')} />
      ) : (
        <>
          <p className="mt-4 text-sm tabular-nums text-content-secondary" data-testid="lens-trash-summary">
            {t('lens.trash.summary', { n: count(sorted.length, lang), size: bytes(total) })}
          </p>
          <div className="mt-3 flex items-center gap-3 border-b border-line-subtle px-3 pb-2">
            <Check checked={allShown} indeterminate={someShown} onChange={(v) => setMany(shownIds, v)} label={t('lens.list.selectAll')} disabled={busy} />
            <span className="text-xs text-content-tertiary">{t('lens.list.selectAll')}</span>
          </div>
          <ul className="divide-y divide-[color:var(--border-subtle)]" data-testid="lens-trash-list">
            {shown.map((it) => (
              <li key={it.id} className={cn('flex items-center gap-3 px-3 py-2.5', sel.has(it.id) ? 'bg-surface-selected' : 'hover:bg-surface-hover')} data-trash-id={it.id}>
                <Check checked={sel.has(it.id)} onChange={(v) => toggle(it.id, v)} label={t('lens.list.select', { name: it.name })} disabled={busy} />
                <ItemGlyph item={it} size="sm" />
                <span className="min-w-0 flex-1">
                  <span className="block truncate text-sm text-content" title={it.name}>{it.name}</span>
                  <span className="block truncate text-2xs text-content-tertiary">
                    {[it.path || t('lens.map.root'), fmt.date(it.deleted_at), purge(it)].join(' · ')}
                  </span>
                </span>
                <span className="shrink-0 text-sm tabular-nums text-content">{bytes(it.size)}</span>
                <IconButton
                  size="sm" variant="ghost" label={t('lens.trash.restoreName', { name: it.name })} disabled={busy}
                  onClick={() => actions.restore([it.id])} className="shrink-0"
                >
                  <RotateCcw className="h-4 w-4" />
                </IconButton>
              </li>
            ))}
          </ul>
          {sorted.length > limit && (
            <div className="mt-3 flex items-center justify-between gap-3">
              <span className="text-xs text-content-tertiary">{t('lens.list.showing', { shown: count(shown.length, lang), total: count(sorted.length, lang) })}</span>
              <Button size="sm" variant="secondary" onClick={() => setLimit((l) => l + PAGE)}>{t('common.showMore')}</Button>
            </div>
          )}
        </>
      )}

      <SelectionBar n={selItems.length} size={selBytes} onClear={clear}>
        <Button size="sm" variant="secondary" disabled={busy} onClick={() => actions.restore(selItems.map((i) => i.id))} leadingIcon={<ArchiveRestore className="h-3.5 w-3.5" />} data-testid="lens-restore-selected">
          {t('lens.trash.restore')}
        </Button>
        <Button size="sm" variant="danger" disabled={busy} onClick={() => actions.deleteForever(selItems.map((i) => ({ id: i.id, size: i.size })))} data-testid="lens-forever-selected">
          {t('lens.result.deleteNow')}
        </Button>
      </SelectionBar>
    </Card>
  )
}

