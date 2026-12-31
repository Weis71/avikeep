import { useState } from 'react'
import { Lock, Plus, Users } from 'lucide-react'
import { useLanguage } from '../../../context/LanguageContext'
import { useFormat } from '../../../context/PreferencesContext'
import { useVaultEvents } from '../../../context/RealtimeContext'
import { useAnswer } from '../../../hooks/useAnswer'
import { useSlow } from '../../../hooks/useSlow'
import type { ConfidentialSpaces } from '../../../services/spaces/spaces'
import type { VaultPlace } from '../../../utils/places'
import AskName from '../../files/AskName'
import { Badge, Button, EmptyState, Notice, SkeletonText } from '../../ui'
import SpacePage from './SpacePage'
import { ROLE_TEXT, spaceErrorText } from './spaceText'

export interface SpacesProps {
  spaces: ConfidentialSpaces
  place: VaultPlace
  goTo: (place: VaultPlace, replace?: boolean) => void
}

/** The confidential spaces: a list of them, or the one that is open. */
export default function SpacesView({ paused, ...props }: SpacesProps & {
  /** The Vault itself does not fit its signed list. What it knows about other
   *  people's keys lies in it, so nothing is built on that now. */
  paused: boolean
}) {
  const { t } = useLanguage()
  const { space } = props.place
  return (
    <div id="vault-panel-spaces" role="tabpanel" aria-labelledby="vault-tab-spaces" className="space-y-5">
      {paused ? <Notice tone="warning">{t('vs.paused')}</Notice>
        : space ? <SpacePage key={space} id={space} {...props} />
          : <SpaceList {...props} />}
    </div>
  )
}

function SpaceList({ spaces, goTo }: SpacesProps) {
  const { t } = useLanguage()
  const fmt = useFormat()
  const { data, error, loading, busy, reload } = useAnswer('confidential spaces', async () => ({ data: await spaces.list() }))
  useVaultEvents(() => { void reload() })
  const slow = useSlow(loading)
  const [making, setMaking] = useState(false)

  const make = async (name: string) => {
    const space = await spaces.create(name)
    goTo({ view: 'spaces', space })
  }
  const button = data?.mayCreate && (
    <Button variant="primary" id="new-confidential" leadingIcon={<Plus className="h-4 w-4" />} onClick={() => setMaking(true)}>{t('vs.new')}</Button>
  )
  return (
    <>
      <div className="flex flex-wrap items-start justify-between gap-4">
        <p className="max-w-2xl text-sm leading-relaxed text-content-secondary">{t('vs.about')}</p>
        {!!data?.spaces.length && button}
      </div>
      {!!error && <Notice tone="warning" action={<Button size="sm" onClick={reload} loading={busy}>{t('common.retry')}</Button>}>{spaceErrorText(error, t)}</Notice>}
      {slow && <SkeletonText />}
      {data && !data.spaces.length && (
        <EmptyState icon={<Lock className="h-6 w-6" />} title={t('vs.emptyTitle')} description={t(data.mayCreate ? 'vs.emptyMay' : 'vs.emptyMayNot')} action={button || undefined} />
      )}
      {!!data?.spaces.length && (
        <ul className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
          {data.spaces.map(({ wire, name, isNew }) => (
            <li key={wire.id}>
              <button
                type="button"
                data-confidential={wire.id}
                onClick={() => goTo({ view: 'spaces', space: wire.id })}
                className="block w-full rounded-xl border border-line bg-surface p-4 text-left transition-colors duration-fast hover:border-line-strong hover:bg-surface-hover [box-shadow:var(--surface-highlight),var(--shadow-sm)]"
              >
                <span className="flex items-center gap-2.5">
                  <Lock className="h-4 w-4 shrink-0 text-content-tertiary" aria-hidden />
                  <span className="min-w-0 flex-1 truncate text-sm font-semibold text-content">{name ?? t('vs.noName')}</span>
                  {isNew && <Badge tone="info">{t('vs.isNew')}</Badge>}
                </span>
                <span className="num mt-2 block truncate text-xs text-content-tertiary">
                  {t('share.members', { count: wire.members })} · {t('files.things', { count: wire.items })} · {fmt.date(wire.changed_at)}
                </span>
                <span className="mt-3 flex items-center gap-2 text-xs text-content-secondary">
                  <Users className="h-3.5 w-3.5" aria-hidden />{t(ROLE_TEXT[wire.role])}
                </span>
              </button>
            </li>
          ))}
        </ul>
      )}
      {making && (
        <AskName open title={t('vs.new')} description={t('vs.nameHint')} label={t('vs.name')} start="" confirm={t('common.create')} save={make} onClose={() => setMaking(false)} />
      )}
    </>
  )
}
