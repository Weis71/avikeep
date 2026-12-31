import { useCallback, useEffect, useState } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import { Link2, UserPlus, Users } from 'lucide-react'
import { itemsApi, linksApi, type PublicLink } from '../../api'
import { useLanguage } from '../../context/LanguageContext'
import { useFilesChanged } from '../../services/fileChanges'
import { findPath, PLACES } from '../../utils/places'
import LinkCard from '../links/LinkCard'
import { Card, EmptyState, PageHeader, SkeletonText, TabBar } from '../ui'
import { ItemList } from './ListPage'
import TryAgain from './TryAgain'

export type SharedTab = 'with-me' | 'by-me' | 'links'
const PATH: Record<SharedTab, string> = { 'with-me': PLACES.shared, 'by-me': `${PLACES.shared}/by-me`, links: `${PLACES.shared}/links` }

/** What others let one use, what one lets others use, and public links. */
export default function SharedPage({ tab }: { tab: SharedTab }) {
  const { t } = useLanguage()
  const navigate = useNavigate()
  const top = (
    <>
      <PageHeader eyebrow={t('files.title')} title={t('nav.shared')} className="!pb-3" />
      <div className="px-5 pb-5 sm:px-8">
        <TabBar<SharedTab>
          tabs={[
            { key: 'with-me', label: t('files.withMe') },
            { key: 'by-me', label: t('files.byMe') },
            { key: 'links', label: t('share.links') },
          ]}
          value={tab}
          onChange={(next) => navigate(PATH[next])}
          label={t('nav.shared')}
          idBase="shared"
        />
      </div>
    </>
  )
  const panel = { role: 'tabpanel', id: `shared-panel-${tab}`, 'aria-labelledby': `shared-tab-${tab}` } as const
  if (tab === 'links') return <>{top}<div {...panel}><MyLinks /></div></>
  return (
    <>
      {top}
      <div {...panel}>
        <ItemList
          key={tab}
          about={tab}
          load={async () => ({ items: (await (tab === 'by-me' ? itemsApi.sharedByMe() : itemsApi.sharedWithMe())).data.items, more: false })}
          empty={tab === 'by-me'
            ? <EmptyState icon={<UserPlus className="h-6 w-6" />} title={t('files.noneByMe')} description={t('files.noneByMeHint')} />
            : <EmptyState icon={<Users className="h-6 w-6" />} title={t('files.noneWithMe')} description={t('files.noneWithMeHint')} />}
        />
      </div>
    </>
  )
}

function MyLinks() {
  const { t } = useLanguage()
  const [links, setLinks] = useState<PublicLink[] | null>(null)
  const [error, setError] = useState<unknown>(null)
  const load = useCallback(() => {
    linksApi.mine().then(({ data }) => { setLinks(data.links); setError(null) }).catch(setError)
  }, [])
  useEffect(load, [load])
  useFilesChanged(load)

  if (!links) return <div className="px-5 pb-8 sm:px-8">{error ? <TryAgain error={error} onRetry={load} /> : <SkeletonText />}</div>
  if (links.length === 0) return <EmptyState icon={<Link2 className="h-6 w-6" />} title={t('files.noLinks')} description={t('files.noLinksHint')} />
  return (
    <div className="px-5 pb-8 sm:px-8">
      <Card padding="none" className="px-4">
        <ul className="divide-y divide-[var(--border-subtle)]">
          {links.map((l) => (
            <LinkCard
              key={l.id}
              link={l}
              onChanged={load}
              heading={(
                <Link
                  to={findPath(l.item_id)}
                  className="mb-1 block truncate text-sm font-semibold text-content hover:underline"
                >
                  {l.item_name}
                </Link>
              )}
            />
          ))}
        </ul>
      </Card>
    </div>
  )
}
