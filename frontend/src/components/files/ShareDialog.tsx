import { useCallback, useEffect, useMemo, useState, type ReactNode } from 'react'
import { Copy, Link2, Plus, X } from 'lucide-react'
import { accessApi, linksApi, type AccessGrant, type AccessRole, type GrantTo, type Item, type PublicLink, type Space } from '../../api'
import { useAuth } from '../../context/AuthContext'
import { useLanguage } from '../../context/LanguageContext'
import { useToast } from '../../context/ToastContext'
import { filesChanged } from '../../services/fileChanges'
import { fileErrorText } from '../../utils/fileError'
import Avatar from '../Avatar'
import LinkCard, { copyText } from '../links/LinkCard'
import LinkForm from '../links/LinkForm'
import PeoplePicker, { GroupMark, type Picked } from '../PeoplePicker'
import { Button, Dialog, EmptyState, IconButton, Notice, Select, SkeletonText, TabBar } from '../ui'
import type { SharedThing } from './ItemActions'
import { spaceName } from './names'
import TryAgain from './TryAgain'

/** Who may use something: colleagues and groups, and public links for people
 *  without an account. */
export default function ShareDialog({ open, what, onClose }: { open: boolean; what: SharedThing; onClose: () => void }) {
  const { t } = useLanguage()
  const { me } = useAuth()
  const [tab, setTab] = useState<'people' | 'links'>('people')
  const item = 'item' in what ? what.item : null
  const name = item ? item.name : spaceName((what as { space: Space }).space, t)
  const linksThere = item && me!.company.public_links !== 'disabled'

  return (
    <Dialog open={open} onClose={onClose} title={t('share.title', { name })} size="lg" className="sm:min-h-[28rem]">
      {item && (
        <TabBar
          tabs={[{ key: 'people', label: t('share.people') }, { key: 'links', label: t('share.links') }]}
          value={tab} onChange={setTab} label={t('share.title', { name })} idBase="share"
        />
      )}
      <div className="pt-4" {...(item ? { role: 'tabpanel', id: `share-panel-${tab}`, 'aria-labelledby': `share-tab-${tab}` } : {})}>
        {tab === 'people' && <People what={what} />}
        {tab === 'links' && item && (linksThere ? <Links item={item} /> : <Notice>{t('share.err.linksOff')}</Notice>)}
      </div>
    </Dialog>
  )
}

// ── Colleagues ──────────────────────────────────────────────────────────────

function People({ what }: { what: SharedThing }) {
  const { t } = useLanguage()
  const { me, user } = useAuth()
  const { showToast } = useToast()
  const [kind, id] = 'item' in what ? (['item', what.item.id] as const) : (['space', what.space.id] as const)
  const [space, setSpace] = useState<Space | null>(null)
  const [grants, setGrants] = useState<AccessGrant[] | null>(null)
  const [error, setError] = useState<unknown>(null)
  const [role, setRole] = useState<AccessRole>('viewer')
  const [busy, setBusy] = useState('')

  const load = useCallback(async () => {
    try {
      const { data } = await accessApi.list(kind, id)
      setSpace(data.space)
      setGrants(data.grants)
      setError(null)
    } catch (err) {
      setError(err)
    }
  }, [kind, id])
  useEffect(() => { void load() }, [load])

  const act = async (which: string, does: () => Promise<unknown>, said: string) => {
    setBusy(which)
    try {
      await does()
      showToast(said)
      filesChanged()
    } catch (err) {
      showToast(fileErrorText(err, t), 'error')
    } finally {
      await load()
      setBusy('')
    }
  }

  const here = useMemo(() => (grants ?? []).filter((g) => g.from === null), [grants])
  const above = useMemo(() => (grants ?? []).filter((g) => g.from !== null), [grants])
  const without = useMemo(() => new Set([
    user?.id ?? '', space?.owner_id ?? '', ...here.flatMap((g) => [g.user_id, g.group_id]),
  ].filter((v): v is string => !!v)), [here, space, user])
  const everyone = t('share.everyone', { company: me!.company.name })

  const give = (who: Picked) => {
    const [to, name]: [GrantTo, string] = who.kind === 'person' ? [{ user_id: who.person.id }, who.person.name]
      : who.kind === 'group' ? [{ group_id: who.group.id }, who.group.name] : [{ everyone: true }, everyone]
    void act('new', () => accessApi.give(kind, id, to, role), t('share.given', { name }))
  }
  const target = (g: AccessGrant): GrantTo => (g.user_id ? { user_id: g.user_id } : g.group_id ? { group_id: g.group_id } : { everyone: true })
  const nameOf = (g: AccessGrant) => (g.everyone ? everyone : g.name)
  const roles = (['viewer', 'editor', 'manager'] as const).map((value) => ({ value, label: t(ROLE[value]) }))

  if (error && !grants) return <TryAgain error={error} onRetry={load} />
  if (!grants) return <SkeletonText />
  return (
    <>
      <div className="flex items-start gap-2">
        <PeoplePicker label={t('share.find')} groups everyone={here.some((g) => g.everyone) ? undefined : everyone} without={without} onPick={give} disabled={busy === 'new'} />
        <Select aria-label={t('share.newMay')} options={roles} value={role} onChange={(e) => setRole(e.target.value as AccessRole)} containerClassName="w-36 shrink-0" />
      </div>
      <p className="pt-1.5 text-xs text-content-tertiary">{t(ROLE_HINT[role])}</p>

      <ul className="mt-4 divide-y divide-[var(--border-subtle)]" aria-label={t('share.whoMay')}>
        {space?.kind === 'personal' && (
          <Row name={space.mine ? t('share.you', { name: space.owner_name }) : space.owner_name} more={space.owner_email} right={<Fixed text={t('share.owner')} />} />
        )}
        {here.map((g) => (
          <Row
            key={g.id}
            grant={g}
            name={nameOf(g)}
            more={g.email || (g.group_id ? t('share.members', { count: g.members ?? 0 }) : t('share.everyoneHint'))}
            right={(
              <>
                <Select
                  size="sm"
                  aria-label={t('share.mayNamed', { name: nameOf(g) })}
                  options={roles}
                  value={g.role}
                  disabled={busy === g.id}
                  onChange={(e) => act(g.id, () => accessApi.give(kind, id, target(g), e.target.value as AccessRole), t('share.changed', { name: nameOf(g) }))}
                  containerClassName="w-32"
                />
                <IconButton size="sm" label={t('share.takeAway', { name: nameOf(g) })} loading={busy === g.id} onClick={() => act(g.id, () => accessApi.remove(g.id), t('share.taken', { name: nameOf(g) }))}>
                  <X className="h-4 w-4" />
                </IconButton>
              </>
            )}
          />
        ))}
        {above.map((g) => (
          <Row
            key={g.id}
            grant={g}
            name={nameOf(g)}
            more={g.from ? t('share.fromFolder', { name: g.from }) : t('share.fromSpace', { name: space ? spaceName(space, t) : '' })}
            right={<Fixed text={t(ROLE[g.role])} />}
          />
        ))}
      </ul>
      {here.length === 0 && above.length === 0 && <p className="pt-3 text-sm text-content-tertiary">{t(space?.kind === 'personal' ? 'share.onlyYou' : 'share.nobodyYet')}</p>}
    </>
  )
}

const ROLE = { viewer: 'share.role.viewer', editor: 'share.role.editor', manager: 'share.role.manager' } as const
const ROLE_HINT = { viewer: 'share.role.viewerHint', editor: 'share.role.editorHint', manager: 'share.role.managerHint' } as const

const Fixed = ({ text }: { text: string }) => <span className="pr-1 text-xs text-content-tertiary">{text}</span>

function Row({ grant, name, more, right }: { grant?: AccessGrant; name: string; more: string; right: ReactNode }) {
  return (
    <li className="flex items-center gap-3 py-2.5">
      {!grant || grant.user_id ? <Avatar name={name} src={grant?.avatar} /> : <GroupMark everyone={grant.everyone} />}
      <span className="min-w-0 flex-1">
        <span className="block truncate text-sm text-content">{name}</span>
        <span className="block truncate text-xs text-content-tertiary">{more}</span>
      </span>
      <span className="flex shrink-0 items-center gap-1">{right}</span>
    </li>
  )
}

// ── People without an account ───────────────────────────────────────────────

function Links({ item }: { item: Item }) {
  const { t } = useLanguage()
  const { showToast } = useToast()
  const [links, setLinks] = useState<PublicLink[] | null>(null)
  const [error, setError] = useState<unknown>(null)
  const [making, setMaking] = useState(false)
  const [made, setMade] = useState<{ link: PublicLink; address: string } | null>(null)

  const load = useCallback(async () => {
    try {
      const { data } = await linksApi.ofItem(item.id)
      setLinks(data.links)
      setError(null)
    } catch (err) {
      setError(err)
    }
  }, [item.id])
  useEffect(() => { void load() }, [load])

  if (error && !links) return <TryAgain error={error} onRetry={load} />
  if (!links) return <SkeletonText />
  if (making) {
    return (
      <LinkForm
        onCancel={() => setMaking(false)}
        onSave={async (settings) => {
          const { data } = await linksApi.create(item.id, settings)
          setMade(data)
          setMaking(false)
          filesChanged()
          void load()
        }}
      />
    )
  }
  const make = <Button variant="primary" size="sm" leadingIcon={<Plus className="h-4 w-4" />} onClick={() => { setMade(null); setMaking(true) }}>{t('share.link.new')}</Button>
  return (
    <>
      {made && (
        <div className="mb-4 rounded-xl border border-line bg-surface-elevated p-4" role="status">
          <p className="text-sm font-medium text-content">{t(made.link.state === 'pending' ? 'share.link.madePending' : 'share.link.made')}</p>
          <div className="flex items-center gap-2 pt-2">
            <input
              readOnly
              aria-label={t('share.link.address')}
              value={made.address}
              onFocus={(e) => e.currentTarget.select()}
              className="h-8 min-w-0 flex-1 rounded-md border border-line bg-surface px-2.5 font-mono text-xs text-content"
            />
            <Button
              size="sm"
              leadingIcon={<Copy className="h-3.5 w-3.5" />}
              onClick={() => copyText(made.address).then(() => showToast(t('share.link.copied')), () => showToast(t('share.link.copyFailed'), 'error'))}
            >
              {t('share.link.copy')}
            </Button>
          </div>
        </div>
      )}
      {links.length === 0 ? (
        <EmptyState size="sm" icon={<Link2 className="h-5 w-5" />} title={t('share.link.none')} description={t('share.link.noneHint')} action={make} />
      ) : (
        <>
          <div className="flex items-center justify-between gap-3">
            <p className="text-sm text-content-tertiary">{t('share.link.hint')}</p>
            {make}
          </div>
          <ul className="mt-2 divide-y divide-[var(--border-subtle)]">
            {links.map((l) => <LinkCard key={l.id} link={l} onChanged={() => { setMade(null); void load() }} />)}
          </ul>
        </>
      )}
    </>
  )
}
