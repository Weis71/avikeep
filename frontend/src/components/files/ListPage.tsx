import { useEffect, useState, type ReactNode } from 'react'
import { useLocation, useNavigate } from 'react-router-dom'
import { FileText, FolderHeart, Image, Music, Search, Video } from 'lucide-react'
import { itemsApi, type Item, type SearchType } from '../../api'
import { useLanguage } from '../../context/LanguageContext'
import { usePages, type LoadPage, type Page } from '../../hooks/usePages'
import type { TranslationKey } from '../../i18n'
import { useFilesChanged } from '../../services/fileChanges'
import { KINDS, searchPath, searchWords, type Kind } from '../../utils/places'
import { Chip, EmptyState, Input, PageHeader } from '../ui'
import BulkBar from './BulkBar'
import ItemTable from './ItemTable'
import { useSelection } from './useSelection'

/** The size of a page the server gives out for searches. */
const PAGE = 50

/** A list of things that lie in different places. */
export function ItemList({ about, load, empty, children }: {
  /** What is listed; another one starts over. */
  about: string
  load: LoadPage<Page<Item>>
  empty: ReactNode
  /** Above the list. */
  children?: ReactNode
}) {
  const list = usePages<Item, Page<Item>>(about, load, PAGE, 200)
  useFilesChanged(list.reload)
  const selection = useSelection(list.items)
  return (
    <>
      {children}
      <BulkBar selection={selection} />
      <ItemTable
        items={list.items}
        selection={selection}
        loading={list.loading}
        error={list.error}
        onRetry={list.reload}
        more={list.more}
        busy={list.busy}
        onMore={list.loadMore}
        places
        people
        empty={empty}
      />
    </>
  )
}

export function StarredPage() {
  const { t } = useLanguage()
  return (
    <ItemList
      about="starred"
      load={async () => ({ items: (await itemsApi.starred()).data.items, more: false })}
      empty={<EmptyState icon={<FolderHeart className="h-6 w-6" />} title={t('files.noStars')} description={t('files.noStarsHint')} />}
    >
      <PageHeader eyebrow={t('files.title')} title={t('nav.favorites')} />
    </ItemList>
  )
}

const KIND: Record<Kind, { title: TranslationKey; Icon: typeof Image }> = {
  documents: { title: 'nav.documents', Icon: FileText },
  images: { title: 'filter.images', Icon: Image },
  videos: { title: 'filter.videos', Icon: Video },
  audio: { title: 'nav.audio', Icon: Music },
}

/** Every file of one kind, wherever it is, the latest first. */
export function KindPage({ kind }: { kind: Kind }) {
  const { t } = useLanguage()
  const { title, Icon } = KIND[kind]
  return (
    <ItemList
      about={kind}
      load={async (offset, limit, signal) => (await itemsApi.search('', KINDS[kind], { offset, limit, signal })).data}
      empty={<EmptyState icon={<Icon className="h-6 w-6" />} title={t('files.noneOfKind')} description={t('files.noneOfKindHint')} />}
    >
      <PageHeader eyebrow={t('files.title')} title={t(title)} description={t('files.kindHint')} />
    </ItemList>
  )
}

const TYPES: { type: SearchType; label: TranslationKey }[] = [
  { type: 'all', label: 'filter.all' },
  { type: 'folder', label: 'files.folders' },
  { type: 'office', label: 'nav.documents' },
  { type: 'image', label: 'filter.images' },
  { type: 'video', label: 'filter.videos' },
  { type: 'audio', label: 'nav.audio' },
  { type: 'archive', label: 'files.archives' },
]
const LEAST = 2 // characters the server searches for

/** All results of a search by name, in everything one gets to. */
export function SearchPage() {
  const { t } = useLanguage()
  const { hash } = useLocation()
  const navigate = useNavigate()
  const words = searchWords(hash).trim()
  const [text, setText] = useState(words)
  const [type, setType] = useState<SearchType>('all')
  useEffect(() => setText(words), [words])

  const field = (
    <PageHeader
      eyebrow={t('files.title')}
      title={t('dashboard.searchResults')}
      description={t('files.searchHint')}
      actions={(
        <form role="search" onSubmit={(e) => { e.preventDefault(); navigate(searchPath(text.trim()), { replace: true }) }} className="w-full lg:w-80">
          <Input type="search" aria-label={t('files.searchFor')} placeholder={t('files.searchFor')} leadingIcon={<Search className="h-4 w-4" />} value={text} maxLength={200} autoComplete="off" onChange={(e) => setText(e.target.value)} />
        </form>
      )}
    />
  )
  const chips = (
    <div role="group" aria-label={t('table.type')} className="flex flex-wrap gap-1.5 px-5 pb-4 sm:px-8">
      {TYPES.map((o) => <Chip key={o.type} selected={type === o.type} onClick={() => setType(o.type)}>{t(o.label)}</Chip>)}
    </div>
  )
  if ([...words].length < LEAST) {
    return <>{field}<EmptyState icon={<Search className="h-6 w-6" />} title={t('files.searchStart')} description={t('files.searchStartHint')} /></>
  }
  return (
    <ItemList
      about={`${type} ${words}`}
      load={async (offset, limit, signal) => (await itemsApi.search(words, type, { offset, limit, signal })).data}
      empty={<EmptyState icon={<Search className="h-6 w-6" />} title={t('files.searchNone', { words })} description={t('files.searchNoneHint')} />}
    >
      {field}
      {chips}
    </ItemList>
  )
}
