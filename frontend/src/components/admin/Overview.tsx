import { useState, type ReactNode } from 'react'
import { AlertTriangle, CheckCircle2, ChevronRight, Info } from 'lucide-react'
import { Link } from 'react-router-dom'
import type { OverviewAnswer, Permission } from '../../api'
import { useAuth } from '../../context/AuthContext'
import { useLanguage } from '../../context/LanguageContext'
import { useFormat } from '../../context/PreferencesContext'
import { formatBytes } from '../../utils/format'
import { ADMIN } from '../../utils/places'
import { count } from '../spacelens/format'
import { ColumnChart, DataTable, RankRow } from '../spacelens/ui'
import { Card, CardHeader, Segmented, cn } from '../ui'
import { AdminPage, Missing } from './kit'
import { reloadOverview, useOverview } from './overviewStore'

/** The first page of Administration: what needs somebody, and how it goes. */
export default function Overview() {
  const { t } = useLanguage()
  const { me } = useAuth()
  const { data, error, busy } = useOverview(true)
  return (
    <AdminPage title={me!.company.name} description={t('admin.overview.about')} testId="admin-overview-page">
      {!data ? <Missing error={error} onRetry={reloadOverview} busy={busy} /> : (
        <>
          <ToDo data={data} />
          <Numbers data={data} />
          <div className="grid items-start gap-5 lg:grid-cols-[2fr_3fr]">
            <Storage data={data} />
            <Trends data={data} />
          </div>
        </>
      )}
    </AdminPage>
  )
}

// ── What needs somebody ─────────────────────────────────────────────────────

interface Wish { tone: 'danger' | 'warning' | 'info'; text: string; to?: string; need?: Permission }

function ToDo({ data: { now, storage, backups } }: { data: OverviewAnswer }) {
  const { t, currentLanguage: lang } = useLanguage()
  const { me, can } = useAuth()
  const fmt = useFormat()
  const n = (value: number) => count(value, lang)
  const backup = !backups.on ? t('admin.todo.backupsOff')
    : backups.last === 'failed' ? t('admin.todo.backupFailed')
      : !backups.last_good_at ? t('admin.todo.noBackup')
        : backups.late ? t('admin.todo.backupOld', { when: fmt.relative(backups.last_good_at) }) : ''
  const wishes: (Wish | false)[] = [
    me!.company.maintenance && { tone: 'warning', text: t('admin.todo.maintenance'), to: ADMIN.settings, need: 'settings.manage' },
    now.alerts_open > 0 && { tone: 'danger', text: t('admin.todo.alerts', { n: n(now.alerts_open) }), to: ADMIN.alerts, need: 'alerts.view' },
    !!storage.disk?.shortage && {
      tone: 'danger', text: t('admin.todo.disk', { free: formatBytes(storage.disk.free_bytes, 1), total: formatBytes(storage.disk.total_bytes, 1) }),
      to: ADMIN.server, need: 'system.view',
    },
    !!backup && { tone: 'warning', text: backup, to: ADMIN.backups, need: 'backups.manage' },
    backups.on && !backups.key_saved && { tone: 'warning', text: t('admin.todo.backupKey'), to: ADMIN.backups, need: 'backups.manage' },
    now.links_pending > 0 && { tone: 'info', text: t('admin.todo.links', { n: n(now.links_pending) }), to: `${ADMIN.links}?state=pending`, need: 'links.view' },
    now.without_2fa > 0 && !me!.company.two_factor_required && { tone: 'info', text: t('admin.todo.twoFactor', { n: n(now.without_2fa) }), to: ADMIN.rules, need: 'policies.view' },
    now.visits_open > 0 && { tone: 'info', text: t('admin.todo.visits', { n: n(now.visits_open) }), to: ADMIN.visits, need: 'audit.view' },
  ]
  const shown = wishes.filter((w): w is Wish => !!w)
  return (
    <Card padding="none" data-testid="admin-todo">
      <h2 className="sr-only">{t('admin.todo')}</h2>
      {shown.length === 0 ? (
        <p className="flex items-center gap-3 px-5 py-4 text-sm text-content"><CheckCircle2 className="h-4 w-4 shrink-0 text-success" aria-hidden />{t('admin.todo.none')}</p>
      ) : (
        <ul className="divide-y divide-[var(--border-subtle)]">
          {shown.map((w) => {
            const Icon = w.tone === 'info' ? Info : AlertTriangle
            const body = (
              <>
                <Icon className={cn('mt-0.5 h-4 w-4 shrink-0', { danger: 'text-danger', warning: 'text-warning', info: 'text-info' }[w.tone])} aria-hidden />
                <span className="min-w-0 flex-1">{w.text}</span>
              </>
            )
            const row = 'flex items-start gap-3 px-5 py-3.5 text-sm text-content'
            return (
              <li key={w.text}>
                {w.to && w.need && can(w.need)
                  ? <Link to={w.to} className={cn(row, 'transition-colors duration-fast hover:bg-surface-hover')}>{body}<ChevronRight className="mt-0.5 h-4 w-4 shrink-0 text-content-tertiary" aria-hidden /></Link>
                  : <div className={row}>{body}</div>}
              </li>
            )
          })}
        </ul>
      )}
    </Card>
  )
}

// ── Numbers ─────────────────────────────────────────────────────────────────

function Tile({ label, value, detail }: { label: string; value: ReactNode; detail?: ReactNode }) {
  return (
    <Card padding="md">
      <dt className="eyebrow">{label}</dt>
      <dd className="num mt-2 text-2xl font-semibold tracking-tight text-content">{value}</dd>
      {detail && <dd className="mt-1 text-xs text-content-tertiary">{detail}</dd>}
    </Card>
  )
}

function Numbers({ data: { now, storage } }: { data: OverviewAnswer }) {
  const { t, currentLanguage: lang } = useLanguage()
  const n = (value: number) => count(value, lang)
  return (
    <dl className="grid grid-cols-2 gap-3 lg:grid-cols-3 xl:grid-cols-6">
      <Tile label={t('admin.people')} value={n(now.owners + now.admins + now.auditors + now.members)} detail={now.suspended > 0 && t('admin.num.suspended', { n: n(now.suspended) })} />
      <Tile label={t('admin.num.today')} value={n(now.active_today)} detail={t('admin.num.sessions', { n: n(now.sessions) })} />
      <Tile label={t('admin.num.files')} value={n(now.files)} detail={t('admin.num.teams', { n: n(now.team_folders) })} />
      <Tile label={t('admin.num.stored')} value={formatBytes(now.stored_bytes, 1)} detail={storage.disk && t('admin.num.free', { size: formatBytes(storage.disk.free_bytes, 1) })} />
      <Tile label={t('admin.num.links')} value={n(now.links_open)} detail={now.links_pending > 0 && t('admin.num.waiting', { n: n(now.links_pending) })} />
      <Tile label={t('admin.num.confidential')} value={n(now.confidential_spaces)} detail={t('admin.num.confidentialHint')} />
    </dl>
  )
}

function Storage({ data: { now } }: { data: OverviewAnswer }) {
  const { t } = useLanguage()
  const parts: [string, number][] = [
    [t('admin.part.files'), now.files_bytes],
    [t('admin.use.versions'), now.versions_bytes],
    [t('nav.trash'), now.trash_bytes],
    [t('admin.use.backups'), now.backups_bytes],
    [t('admin.use.confidential'), now.confidential_bytes],
  ]
  const most = Math.max(1, ...parts.map(([, size]) => size))
  return (
    <Card padding="lg">
      <CardHeader title={t('admin.use')} description={t('admin.use.hint')} />
      <div className="mt-3 space-y-1">
        {parts.map(([label, size]) => <RankRow key={label} label={label} value={formatBytes(size, 1)} share={size / most} />)}
      </div>
    </Card>
  )
}

/** Three numbers for each of the last 30 days, one chart for each. */
function Trends({ data: { trends } }: { data: OverviewAnswer }) {
  const { t, currentLanguage: lang } = useLanguage()
  const fmt = useFormat()
  const [as, setAs] = useState<'chart' | 'table'>('chart')
  const n = (value: number) => count(value, lang)
  const charts = [
    { label: t('admin.trend.signIns'), days: trends.sign_ins, format: n },
    { label: t('admin.trend.failed'), days: trends.failed_sign_ins, format: n },
    { label: t('admin.trend.added'), days: trends.added_bytes, format: (v: number) => formatBytes(v, 1) },
  ]
  // A day of the server's calendar, whatever the time zone here.
  const day = (date: string) => fmt.date(`${date}T12:00:00Z`)
  return (
    <Card padding="lg">
      <CardHeader
        title={t('admin.trend')}
        actions={<Segmented label={t('admin.showAs')} value={as} onChange={setAs} options={[{ key: 'chart', label: t('admin.chart') }, { key: 'table', label: t('admin.table') }]} />}
      />
      {as === 'table' ? (
        <div className="mt-4">
          <DataTable
            head={[t('admin.day'), ...charts.map((c) => c.label)]}
            rows={[...trends.sign_ins].reverse().map(({ date }) => [day(date), ...charts.map((c) => c.format(c.days.find((d) => d.date === date)?.value ?? 0))])}
          />
        </div>
      ) : (
        <div className="mt-4 space-y-6">
          {charts.map((c) => (
            <figure key={c.label}>
              <figcaption className="mb-1 text-xs font-medium text-content-secondary">{c.label}</figcaption>
              <ColumnChart
                label={c.label} format={c.format} height={84}
                points={c.days.map((d, i) => ({ key: d.date, label: day(d.date), title: day(d.date), value: d.value, tick: i === 4 || i === c.days.length - 5 || i === Math.floor(c.days.length / 2) }))}
              />
            </figure>
          ))}
        </div>
      )}
    </Card>
  )
}
