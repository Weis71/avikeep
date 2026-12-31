import { useState } from 'react'
import { BellRing, Check, Lock } from 'lucide-react'
import { Link } from 'react-router-dom'
import { alertsApi, overviewApi, type Alert, type AlertSeverity, type SecurityAnswer } from '../../api'
import { useAuth } from '../../context/AuthContext'
import { useLanguage } from '../../context/LanguageContext'
import { useFormat } from '../../context/PreferencesContext'
import { useToast } from '../../context/ToastContext'
import type { TranslationKey } from '../../i18n'
import { useAnswer } from '../../hooks/useAnswer'
import { usePages } from '../../hooks/usePages'
import { adminErrorText } from '../../utils/adminError'
import { alertText } from '../../utils/alerts'
import { whereText } from '../../utils/device'
import { personPath } from '../../utils/places'
import { count } from '../spacelens/format'
import { ColumnChart, DataTable } from '../spacelens/ui'
import { Badge, Button, Card, CardHeader, EmptyState, Segmented, TabBar, type Tone } from '../ui'
import { alertAdvice, alertFacts } from './alertFacts'
import { AdminPage, Facts, Missing, useFilters } from './kit'
import { reloadOverview, useOverview } from './overviewStore'

const SEVERITY: Record<AlertSeverity, { name: TranslationKey; tone: Tone }> = {
  low: { name: 'admin.severity.low', tone: 'neutral' },
  medium: { name: 'admin.severity.medium', tone: 'info' },
  high: { name: 'admin.severity.high', tone: 'warning' },
  critical: { name: 'admin.severity.critical', tone: 'danger' },
}

/** What the server warns about, and the last 24 hours at the door. */
export default function Alerts() {
  const { t } = useLanguage()
  const { can } = useAuth()
  const { values, set } = useFilters(['show'] as const)
  const all = values.show === 'all'
  const open = useOverview().data?.now.alerts_open ?? 0
  const list = usePages<Alert, { items: Alert[]; more: boolean }>(all ? 'all' : 'open', async (offset, limit) => {
    const { data } = await alertsApi.list({ open: !all, limit, offset })
    return { items: data.alerts, more: offset + data.alerts.length < data.total }
  }, 50, 200)
  const tab = all ? 'all' : 'open'
  return (
    <AdminPage title={t('admin.alerts')} description={t('admin.alerts.about')} testId="admin-alerts-page">
      <TabBar<'open' | 'all'>
        tabs={[{ key: 'open', label: t('admin.alerts.open'), badge: open > 0 ? String(open) : undefined }, { key: 'all', label: t('admin.alerts.all') }]}
        value={tab} onChange={(key) => set({ show: key === 'all' ? 'all' : '' })} label={t('admin.alerts')} idBase="alerts"
      />
      <div role="tabpanel" id={`alerts-panel-${tab}`} aria-labelledby={`alerts-tab-${tab}`} className="space-y-3">
        {list.error || list.loading ? <Missing error={list.error} onRetry={list.reload} busy={list.busy} />
          : list.items.length === 0 ? <EmptyState icon={<BellRing className="h-6 w-6" />} title={t(all ? 'admin.alerts.never' : 'admin.alerts.none')} description={t('admin.alerts.noneHint')} />
            : <ul className="space-y-3">{list.items.map((a) => <AlertRow key={a.id} alert={a} may={can('alerts.manage')} onDone={list.reload} />)}</ul>}
        {list.more && <div className="flex justify-center"><Button size="sm" onClick={list.loadMore} loading={list.busy}>{t('common.showMore')}</Button></div>}
      </div>
      <LastDay />
    </AdminPage>
  )
}

function AlertRow({ alert: a, may, onDone }: { alert: Alert; may: boolean; onDone: () => void }) {
  const { t, currentLanguage: lang } = useLanguage()
  const fmt = useFormat()
  const { can } = useAuth()
  const { showToast } = useToast()
  const [busy, setBusy] = useState(false)
  const { name, tone } = SEVERITY[a.severity]
  const done = async () => {
    setBusy(true)
    try {
      await alertsApi.resolve(a.id)
      void reloadOverview()
      onDone()
    } catch (err) {
      showToast(adminErrorText(err, t), 'error')
    } finally {
      setBusy(false)
    }
  }
  const facts = alertFacts(a, t, lang)
  if (a.ip) facts.push([t('admin.audit.address'), a.ip])
  if (a.count > 1) facts.push([t('admin.alert.times'), t('admin.alert.since', { n: count(a.count, lang), when: fmt.dateTime(a.first_seen) })])
  const advice = a.resolved_at ? '' : alertAdvice(a.category, t)
  return (
    <li>
      <Card padding="md" data-alert={a.category} data-open={!a.resolved_at}>
        <div className="flex flex-wrap items-start justify-between gap-x-4 gap-y-3">
          <div className="min-w-0 flex-1">
            <div className="flex flex-wrap items-center gap-2">
              <Badge tone={a.resolved_at ? 'neutral' : tone}>{t(name)}</Badge>
              <h2 className="text-sm font-semibold text-content">{alertText(a.category, t)}</h2>
            </div>
            <p className="mt-1 text-xs text-content-tertiary">
              {fmt.dateTime(a.last_seen)}
              {a.user_email && <>{' · '}{a.user_id && can('people.view') ? <Link to={personPath(a.user_id)} className="underline underline-offset-2 hover:text-content">{a.user_email}</Link> : a.user_email}</>}
              {a.resolved_at && ` · ${a.resolved_by ? t('admin.alert.doneBy', { who: a.resolved_by, when: fmt.dateTime(a.resolved_at) }) : t('admin.alert.over', { when: fmt.dateTime(a.resolved_at) })}`}
            </p>
          </div>
          {may && !a.resolved_at && <Button size="sm" leadingIcon={<Check className="h-3.5 w-3.5" />} onClick={() => void done()} loading={busy}>{t('admin.alert.done')}</Button>}
        </div>
        {facts.length > 0 && <div className="mt-4"><Facts facts={facts} /></div>}
        {advice && <p className="mt-4 max-w-[80ch] border-t border-line-subtle pt-3 text-sm leading-relaxed text-content-secondary">{advice}</p>}
      </Card>
    </li>
  )
}

// ── The last 24 hours ───────────────────────────────────────────────────────

function LastDay() {
  const { t } = useLanguage()
  const { data, error, busy, reload } = useAnswer('security', overviewApi.security)
  return (
    <section className="space-y-5 pt-4" aria-label={t('admin.day.title')}>
      <h2 className="text-lg font-semibold tracking-tight text-content">{t('admin.day.title')}</h2>
      {!data ? <Missing error={error} onRetry={reload} busy={busy} /> : <Day data={data} />}
    </section>
  )
}

function Day({ data: { day, watched } }: { data: SecurityAnswer }) {
  const { t, currentLanguage: lang } = useLanguage()
  const fmt = useFormat()
  const [as, setAs] = useState<'chart' | 'table'>('chart')
  const n = (value: number) => count(value, lang)
  const locked = watched.filter((w) => w.locked)
  const charts = [
    { label: t('admin.trend.signIns'), of: (h: SecurityAnswer['day']['hours'][number]) => h.success },
    { label: t('admin.trend.failed'), of: (h: SecurityAnswer['day']['hours'][number]) => h.failed },
  ]
  const counted: [TranslationKey, number][] = [
    ['admin.day.blocked', day.actions['signin.blocked'] ?? 0],
    ['admin.day.denied', day.actions['access.denied'] ?? 0],
    ['admin.day.limited', day.actions['request.limited'] ?? 0],
    ['admin.day.confirm', day.actions['confirm.failed'] ?? 0],
    ['admin.day.vault', day.actions['vault.unlock_failed'] ?? 0],
  ]
  return (
    <div className="grid items-start gap-5 lg:grid-cols-2">
      <Card padding="lg">
        <CardHeader
          title={t('admin.day.signIns')}
          actions={<Segmented label={t('admin.showAs')} value={as} onChange={setAs} options={[{ key: 'chart', label: t('admin.chart') }, { key: 'table', label: t('admin.table') }]} />}
        />
        {as === 'table' ? (
          <div className="mt-4">
            <DataTable head={[t('admin.audit.when'), ...charts.map((c) => c.label)]} rows={[...day.hours].reverse().map((h) => [fmt.dateTime(h.hour), ...charts.map((c) => n(c.of(h)))])} />
          </div>
        ) : (
          <div className="mt-4 space-y-6">
            {charts.map((c) => (
              <figure key={c.label}>
                <figcaption className="mb-1 text-xs font-medium text-content-secondary">{c.label}</figcaption>
                <ColumnChart
                  label={c.label} format={n} height={76}
                  points={day.hours.map((h, i) => ({ key: h.hour, label: fmt.time(h.hour), title: fmt.dateTime(h.hour), value: c.of(h), tick: i % 6 === 3 }))}
                />
              </figure>
            ))}
          </div>
        )}
      </Card>
      <div className="space-y-5">
        <Card padding="lg">
          <CardHeader title={t('admin.day.refused')} />
          <div className="mt-4"><Facts facts={counted.map(([label, value]) => [t(label), n(value)])} /></div>
        </Card>
        <Card padding="lg">
          <CardHeader title={t('admin.day.locked')} description={t('admin.day.lockedHint')} />
          {locked.length === 0 ? <p className="mt-4 text-sm text-content-tertiary">{t('admin.day.lockedNone')}</p> : (
            <ul className="mt-4 space-y-2">
              {locked.map((w) => (
                <li key={`${w.kind} ${w.key}`} data-locked={w.key} className="flex items-center gap-3 rounded-lg border border-line-subtle bg-surface-elevated p-3">
                  <Lock className="h-4 w-4 shrink-0 text-warning" aria-hidden />
                  <span className="min-w-0 flex-1">
                    <span className="block truncate text-sm text-content">{w.key}</span>
                    <span className="block text-xs text-content-tertiary">
                      {t(w.kind === 'ip' ? 'admin.day.lockedAddress' : 'admin.day.lockedAccount')}{w.locked_until && ` · ${t('admin.day.until', { when: fmt.time(w.locked_until) })}`}
                    </span>
                  </span>
                  <span className="num shrink-0 text-xs text-content-tertiary">{t('admin.day.tries', { n: n(w.failures) })}</span>
                </li>
              ))}
            </ul>
          )}
        </Card>
        {day.addresses.length > 0 && (
          <Card padding="lg">
            <CardHeader title={t('admin.day.addresses')} />
            <div className="mt-4">
              <DataTable
                head={[t('admin.audit.address'), t('admin.place'), t('admin.trend.failed')]}
                rows={day.addresses.map((a) => [a.ip, whereText(a.location, t), n(a.count)])}
              />
            </div>
          </Card>
        )}
      </div>
    </div>
  )
}
