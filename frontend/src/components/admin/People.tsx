import { useEffect, useState } from 'react'
import { Download, UserPlus, Users } from 'lucide-react'
import { Link, useNavigate } from 'react-router-dom'
import { adminPeopleApi, peopleApi, type Group, type Role, type StaffPerson, type StaffSession } from '../../api'
import { useAuth } from '../../context/AuthContext'
import { useLanguage } from '../../context/LanguageContext'
import { useFormat } from '../../context/PreferencesContext'
import { useToast } from '../../context/ToastContext'
import { useAnswer } from '../../hooks/useAnswer'
import { usePages } from '../../hooks/usePages'
import { adminErrorText } from '../../utils/adminError'
import { deviceText, whereText } from '../../utils/device'
import { formatBytes } from '../../utils/format'
import { personPath } from '../../utils/places'
import { roleText } from '../../utils/roles'
import { saveAddress } from '../../utils/saveAddress'
import Avatar from '../Avatar'
import { count } from '../spacelens/format'
import { Badge, Button, EmptyState, Select, TabBar, cn } from '../ui'
import AddPerson from './AddPerson'
import { AdminPage, CELL, Missing, ROW, SearchField, Table, useFilters, useWindow } from './kit'

export const ROLES: Role[] = ['owner', 'admin', 'auditor', 'member']

type Tab = 'all' | 'signed-in'

/** Everybody with an account, and who is signed in now. */
export default function People() {
  const { t } = useLanguage()
  const { can } = useAuth()
  const [tab, setTab] = useState<Tab>('all')
  const adding = useWindow<true>()
  const [added, setAdded] = useState(0)
  return (
    <AdminPage
      title={t('admin.people')}
      description={t('admin.people.about')}
      testId="admin-people-page"
      actions={(
        <>
          <Button leadingIcon={<Download className="h-4 w-4" />} onClick={() => saveAddress(adminPeopleApi.exportAddress)}>{t('admin.exportCsv')}</Button>
          {can('people.manage') && <Button id="add-person" variant="primary" leadingIcon={<UserPlus className="h-4 w-4" />} onClick={() => adding.show(true)}>{t('admin.add')}</Button>}
        </>
      )}
    >
      <TabBar
        tabs={[{ key: 'all', label: t('admin.people.all') }, { key: 'signed-in', label: t('admin.people.signedIn') }]}
        value={tab} onChange={setTab} label={t('admin.people')} idBase="people"
      />
      <div role="tabpanel" id={`people-panel-${tab}`} aria-labelledby={`people-tab-${tab}`}>
        {tab === 'all' ? <Everybody key={added} /> : <SignedIn />}
      </div>
      {adding.about && <AddPerson key={adding.key} open={adding.open} onClose={adding.hide} onAdded={() => setAdded((n) => n + 1)} />}
    </AdminPage>
  )
}

function Everybody() {
  const { t, currentLanguage: lang } = useLanguage()
  const fmt = useFormat()
  const navigate = useNavigate()
  const { values, set, any } = useFilters(['q', 'role', 'status', 'group'] as const)
  const [groups, setGroups] = useState<Group[]>([])
  useEffect(() => { peopleApi.groups().then(({ data }) => setGroups(data.groups)).catch(() => {}) }, []) // the list works without
  const list = usePages<StaffPerson, { items: StaffPerson[]; more: boolean; total: number }>(JSON.stringify(values), async (offset, limit) => {
    const { data } = await adminPeopleApi.list({ ...values, limit, offset })
    return { items: data.people, more: offset + data.people.length < data.total, total: data.total }
  }, 50, 200)

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center gap-2">
        <SearchField value={values.q} onChange={(q) => set({ q })} label={t('admin.people.search')} className="min-w-[14rem] flex-1" />
        <Select
          aria-label={t('admin.role')} value={values.role} onChange={(e) => set({ role: e.target.value })} containerClassName="w-44"
          options={[{ value: '', label: t('admin.anyRole') }, ...ROLES.map((r) => ({ value: r, label: roleText(r, t) }))]}
        />
        <Select
          aria-label={t('admin.status')} value={values.status} onChange={(e) => set({ status: e.target.value })} containerClassName="w-40"
          options={[{ value: '', label: t('admin.anyStatus') }, { value: 'active', label: t('admin.active') }, { value: 'suspended', label: t('admin.suspended') }]}
        />
        {groups.length > 0 && (
          <Select
            aria-label={t('admin.group')} value={values.group} onChange={(e) => set({ group: e.target.value })} containerClassName="w-44"
            options={[{ value: '', label: t('admin.anyGroup') }, ...groups.map((g) => ({ value: g.id, label: g.name }))]}
          />
        )}
      </div>
      {list.error || list.loading ? <Missing error={list.error} onRetry={list.reload} busy={list.busy} rows={6} /> : (
        list.items.length === 0 ? <EmptyState icon={<Users className="h-6 w-6" />} title={t(any ? 'admin.nothingFound' : 'admin.people.none')} /> : (
          <>
            <Table
              label={t('admin.people')} busy={list.busy}
              columns={[
                { label: t('table.name') },
                { label: t('admin.role'), className: 'hidden w-[17%] md:table-cell' },
                { label: t('admin.storage'), className: 'hidden w-[19%] lg:table-cell' },
                { label: t('admin.lastSeen'), className: 'hidden w-[17%] sm:table-cell' },
              ]}
            >
              {list.items.map((p) => (
                <tr key={p.id} data-person={p.email} className={cn(ROW, 'cursor-pointer')} onClick={() => navigate(personPath(p.id))}>
                  <td className="max-w-0 px-4 py-2.5">
                    <div className="flex items-center gap-3">
                      <Avatar name={p.name} src={p.avatar} />
                      <div className="min-w-0 flex-1">
                        <p className="flex min-w-0 items-center gap-2">
                          <Link to={personPath(p.id)} onClick={(e) => e.stopPropagation()} className="truncate text-sm font-medium text-content hover:underline">{p.name}</Link>
                          <PersonBadges person={p} />
                        </p>
                        <p className="truncate text-xs text-content-tertiary">{p.email}<span className="md:hidden">{` · ${roleText(p.role, t)}`}</span></p>
                      </div>
                    </div>
                  </td>
                  <td className={cn(CELL, 'hidden truncate md:table-cell')}>{roleText(p.role, t)}</td>
                  <td className={cn(CELL, 'num hidden lg:table-cell')}>{usedOf(p.used_bytes, p.quota_bytes, t('admin.noLimit'))}</td>
                  <td className={cn(CELL, 'hidden truncate sm:table-cell')} title={p.last_seen ? fmt.dateTime(p.last_seen) : undefined}>{p.last_seen ? fmt.relative(p.last_seen) : t('admin.never')}</td>
                </tr>
              ))}
            </Table>
            <div className="flex flex-wrap items-center justify-between gap-3 text-xs text-content-tertiary">
              <span className="num">{t('admin.shown', { n: count(list.items.length, lang), total: count(list.head!.total, lang) })}</span>
              {list.more && <Button size="sm" onClick={list.loadMore} loading={list.busy}>{t('common.showMore')}</Button>}
            </div>
          </>
        )
      )}
    </div>
  )
}

/** "1.2 GB / 50 GB". */
export const usedOf = (used: number, quota: number | null, noLimit: string) => `${formatBytes(used, 1)} / ${quota === null ? noLimit : formatBytes(quota, 1)}`

/** What is unusual about an account. */
export function PersonBadges({ person: p }: { person: StaffPerson }) {
  const { t } = useLanguage()
  return (
    <>
      {p.status === 'suspended' && <Badge tone="danger">{t('admin.suspended')}</Badge>}
      {p.status === 'active' && p.must_change_password && <Badge tone="neutral">{t('admin.firstPassword')}</Badge>}
    </>
  )
}

/** Every open sign-in, the latest activity first. */
function SignedIn() {
  const { t } = useLanguage()
  const fmt = useFormat()
  const { me, can } = useAuth()
  const { showToast } = useToast()
  const [ending, setEnding] = useState('')
  const { data, error, busy, reload } = useAnswer('sessions', adminPeopleApi.sessions)
  if (!data) return <Missing error={error} onRetry={reload} busy={busy} rows={6} />

  const end = async (s: StaffSession) => {
    setEnding(s.id)
    try {
      await adminPeopleApi.endSession(s.id)
      showToast(t('admin.session.ended', { name: s.full_name }))
      await reload()
    } catch (err) {
      showToast(adminErrorText(err, t), 'error')
    } finally {
      setEnding('')
    }
  }
  return (
    <Table
      label={t('admin.people.signedIn')}
      columns={[
        { label: t('table.name') },
        { label: t('admin.device'), className: 'hidden w-[24%] md:table-cell' },
        { label: t('admin.place'), className: 'hidden w-[22%] lg:table-cell' },
        { label: t('admin.lastSeen'), className: 'hidden w-[16%] sm:table-cell' },
        { label: t('table.actions'), className: 'w-28', hidden: true },
      ]}
    >
      {data.sessions.map((s) => (
        <tr key={s.id} data-session={s.id} className={ROW}>
          <td className="max-w-0 px-4 py-2.5">
            <Link to={personPath(s.user_id)} className="block truncate text-sm font-medium text-content hover:underline">{s.full_name}</Link>
            <span className="block truncate text-xs text-content-tertiary">{s.email}<span className="md:hidden">{` · ${deviceText(s.device)}`}</span></span>
          </td>
          <td className={cn(CELL, 'hidden truncate md:table-cell')}>{deviceText(s.device) || t('sec.unknownDevice')}</td>
          <td className={cn(CELL, 'hidden truncate lg:table-cell')}>{[whereText(s.location, t), s.ip].filter(Boolean).join(' · ')}</td>
          <td className={cn(CELL, 'hidden truncate sm:table-cell')} title={fmt.dateTime(s.last_activity)}>{fmt.relative(s.last_activity)}</td>
          <td className="px-3 py-2 text-right">
            {can('people.manage') && s.id !== me!.session_id && <Button size="sm" variant="ghost" loading={ending === s.id} disabled={!!ending} onClick={() => end(s)}>{t('admin.session.end')}</Button>}
          </td>
        </tr>
      ))}
    </Table>
  )
}
