import type { ReactNode, Ref } from 'react'
import { ArrowUpDown, LayoutGrid, List, X } from 'lucide-react'
import { useLanguage } from '../../context/LanguageContext'
import type { TranslationKey } from '../../i18n'
import type { WorkspaceKind } from '../../utils/workspace/provider'
import { Button, Chip, Dropdown, IconButton, Input, Segmented, cn } from '../ui'
import { IconFilters, IconSearch } from './icons'
import KindIcon from './KindIcon'
import { KIND_META, KIND_ORDER } from './kinds'
import { STATUS_META, STATUS_ORDER, allTags, selectDocuments } from './model'
import type { SortKey, ViewMode, WorkspaceDoc } from './model'
import type { Browse } from './useBrowse'

const SORTS: Record<SortKey, TranslationKey> = {
  modified: 'workspace.sort.modified',
  created: 'workspace.sort.created',
  name: 'workspace.sort.name',
  size: 'workspace.sort.size',
}

/** The same set with one thing more, or without it. */
function toggled<T>(set: Set<T>, one: T): Set<T> {
  const next = new Set(set)
  if (!next.delete(one)) next.add(one)
  return next
}

/** Above the documents: search, filters, order, and how they are shown. */
export default function BrowseControls({ docs, browse, searchField }: {
  docs: WorkspaceDoc[]
  browse: Browse
  searchField: Ref<HTMLInputElement>
}) {
  const { t } = useLanguage()
  const { query, view, panel, change } = browse
  const chosen = query.statuses.size + query.tags.size

  return (
    <>
      <div className="mb-4 flex flex-wrap items-center gap-2">
        <Input
          ref={searchField}
          type="search"
          value={query.search}
          onChange={(e) => change({ search: e.target.value })}
          placeholder={t('workspace.searchPlaceholder')}
          aria-label={t('workspace.searchPlaceholder')}
          leadingIcon={<IconSearch className="h-4 w-4" />}
          trailingSlot={query.search ? (
            <IconButton size="sm" variant="ghost" label={t('workspace.clearSearch')} onClick={() => change({ search: '' })}>
              <X className="h-3.5 w-3.5" />
            </IconButton>
          ) : undefined}
          containerClassName="min-w-[140px] max-w-sm flex-1 sm:min-w-[200px]"
          className="[&::-webkit-search-cancel-button]:appearance-none"
        />

        {/* On a phone the word goes, so that search, filters, order and view
            fit in one line. */}
        <Button
          variant={panel || chosen ? 'secondary' : 'ghost'}
          leadingIcon={<IconFilters className="h-4 w-4" />}
          onClick={() => browse.setPanel(!panel)}
          aria-expanded={panel}
          aria-label={t('workspace.filters')}
          title={t('workspace.filters')}
        >
          <span className="hidden sm:inline">{t('workspace.filters')}</span>
          {chosen > 0 && <span className="num ml-1.5 rounded-full bg-surface-selected px-1.5 text-2xs">{chosen}</span>}
        </Button>

        <TypeSwitch docs={docs} browse={browse} />

        <div className="ml-auto flex items-center gap-1.5">
          <Dropdown
            label={t('workspace.sortBy')}
            trigger={(props) => (
              <Button {...props} aria-label={`${t('workspace.sortBy')}: ${t(SORTS[query.sort])}`} leadingIcon={<ArrowUpDown className="h-3.5 w-3.5" />}>
                <span className="hidden sm:inline">{t(SORTS[query.sort])}</span>
              </Button>
            )}
            items={(Object.keys(SORTS) as SortKey[]).map((sort) => ({
              id: sort, label: t(SORTS[sort]), selected: query.sort === sort, onSelect: () => change({ sort }),
            }))}
          />
          <Segmented<ViewMode>
            label={t('workspace.view.label')}
            value={view}
            onChange={browse.setView}
            options={[
              { key: 'grid', label: t('workspace.view.grid'), icon: <LayoutGrid className="h-4 w-4" /> },
              { key: 'list', label: t('workspace.view.list'), icon: <List className="h-4 w-4" /> },
            ]}
          />
        </div>
      </div>

      {panel && <Filters docs={docs} browse={browse} chosen={chosen} />}
    </>
  )
}

/**
 * All types, documents, spreadsheets, presentations: the filter used most, so
 * it is always there. Each says how many documents it would show.
 */
function TypeSwitch({ docs, browse: { query, change } }: { docs: WorkspaceDoc[]; browse: Browse }) {
  const { t } = useLanguage()
  const all = selectDocuments(docs, { ...query, kinds: new Set() })
  const option = (kind: WorkspaceKind | null, label: string, count: number) => {
    // Several at once (a link from Home can ask for that): then none is marked.
    const on = kind ? query.kinds.size === 1 && query.kinds.has(kind) : !query.kinds.size
    return (
      <button
        key={kind ?? 'all'}
        type="button"
        aria-pressed={on}
        onClick={() => change({ kinds: new Set(kind ? [kind] : []) })}
        className={cn(
          'inline-flex h-9 shrink-0 items-center gap-2 rounded-full border pr-3 text-xs font-medium transition-colors duration-fast ease-out',
          kind ? 'pl-2' : 'pl-3',
          on ? 'border-line-strong bg-surface-elevated text-content' : 'border-line bg-surface text-content-secondary hover:border-line-strong hover:text-content',
        )}
      >
        {kind && <KindIcon kind={kind} size={20} />}
        {label}
        <span className={cn('num', on ? 'text-content-secondary' : 'text-content-tertiary')}>{count}</span>
      </button>
    )
  }
  return (
    // A line of its own on small screens, swiped rather than wrapped: four
    // options on two lines look like two controls.
    <div role="group" aria-label={t('workspace.filterKind')} className="order-last flex w-full min-w-0 items-center gap-1 overflow-x-auto [scrollbar-width:none] xl:order-none xl:w-auto">
      {option(null, t('wsx.allTypes'), all.length)}
      {KIND_ORDER.map((kind) => option(kind, t(KIND_META[kind].pluralKey), all.filter((d) => d.kind === kind).length))}
    </div>
  )
}

/** As many tags as fit without becoming a wall; the search finds the others. */
const MOST_TAGS = 20

function Filters({ docs, browse: { query, change }, chosen }: { docs: WorkspaceDoc[]; browse: Browse; chosen: number }) {
  const { t } = useLanguage()
  const tags = allTags(docs)
  // One that is chosen is always there, to be taken away again.
  const shown = [...new Set([...query.tags, ...tags.slice(0, MOST_TAGS)])]
  return (
    <div className="mb-4 space-y-3 rounded-xl border border-line bg-surface p-3">
      <Row label={t('workspace.filterStatus')}>
        {STATUS_ORDER.map((status) => {
          const { icon: Icon, fg, labelKey } = STATUS_META[status]
          return (
            <Chip key={status} selected={query.statuses.has(status)} icon={<Icon className={cn('h-3.5 w-3.5', fg)} />} onClick={() => change({ statuses: toggled(query.statuses, status) })}>
              {t(labelKey)}
            </Chip>
          )
        })}
      </Row>
      {shown.length > 0 && (
        <Row label={t('workspace.filterTags')}>
          {shown.map((tag) => (
            <Chip key={tag} selected={query.tags.has(tag)} onClick={() => change({ tags: toggled(query.tags, tag) })}>{tag}</Chip>
          ))}
        </Row>
      )}
      {chosen > 0 && (
        <Button size="sm" variant="ghost" leadingIcon={<X className="h-3.5 w-3.5" />} onClick={() => change({ statuses: new Set(), tags: new Set() })}>
          {t('workspace.clearFilters')}
        </Button>
      )}
    </div>
  )
}

function Row({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div role="group" aria-label={label} className="flex items-start gap-3">
      <span aria-hidden="true" className="w-16 shrink-0 pt-1.5 text-2xs font-medium text-content-tertiary">{label}</span>
      <div className="flex flex-1 flex-wrap gap-1.5">{children}</div>
    </div>
  )
}
