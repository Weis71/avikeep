import { useMemo } from 'react'
import { Link } from 'react-router-dom'
import { AlertTriangle, Bell, CheckCircle2, Clock, Database, Info, RefreshCw, Wrench, XCircle } from 'lucide-react'
import { useLanguage } from '../../context/LanguageContext'
import { useFormat } from '../../context/PreferencesContext'
import type { TranslationKey } from '../../i18n'
import type { HealthDay, ServiceStatusReport } from '../../api'
import { Button, IconButton, Skeleton, cn } from '../ui'
import AskAdministrator from './AskAdministrator'
import { useAnnouncements, useServiceStatus } from './hooks'
import { PARTS, PART_STATE } from './serverParts'

// ─── Shared vocabulary ──────────────────────────────────────────────────────────

const OVERALL: Record<ServiceStatusReport['overall'], { key: TranslationKey; tone: string; soft: string; icon: typeof CheckCircle2 }> = {
  operational:    { key: 'sc.status.overall.operational', tone: 'var(--color-success)', soft: 'var(--color-success-soft)', icon: CheckCircle2 },
  degraded:       { key: 'sc.status.overall.degraded',    tone: 'var(--color-warning)', soft: 'var(--color-warning-soft)', icon: AlertTriangle },
  partial_outage: { key: 'sc.status.overall.partial',     tone: 'var(--color-warning)', soft: 'var(--color-warning-soft)', icon: AlertTriangle },
  major_outage:   { key: 'sc.status.overall.major',       tone: 'var(--color-danger)',  soft: 'var(--color-danger-soft)',  icon: XCircle },
  maintenance:    { key: 'sc.status.overall.maintenance', tone: 'var(--color-info)',    soft: 'var(--color-info-soft)',    icon: Wrench },
}

/** The small live indicator used in the Help Center's hero and in Settings. */
export function StatusPill({ report, error, loading, className, from }: {
  report: ServiceStatusReport | null
  error: boolean
  loading: boolean
  className?: string
  /** Set when the pill sits outside the Help Center: the page it is on. */
  from?: string
}) {
  const { t } = useLanguage()
  if (loading && !report) return <Skeleton width="w-48" height="h-7" className="rounded-full" />
  const o = report && !error ? OVERALL[report.overall] : null
  return (
    <Link
      to="/support/status"
      state={from ? { from } : undefined}
      className={cn('inline-flex items-center gap-2 rounded-full border border-line-subtle bg-surface px-3 py-1 text-xs font-medium text-content-secondary shadow-xs transition-colors duration-base hover:border-line hover:text-content', className)}
    >
      <span className="relative flex h-2 w-2">
        {o && report?.overall === 'operational' && (
          <span className="absolute inline-flex h-full w-full animate-ping rounded-full opacity-40" style={{ background: o.tone, animationDuration: '2.4s' }} />
        )}
        <span className="relative inline-flex h-2 w-2 rounded-full" style={{ background: o ? o.tone : 'var(--text-tertiary)' }} />
      </span>
      {o ? t(o.key) : t('sc.status.unavailable')}
    </Link>
  )
}

function dayTone(d: HealthDay): string {
  if (d.checks === 0) return 'var(--border-default)'
  if (d.outage > 0) return 'var(--color-danger)'
  if (d.degraded > 0) return 'var(--color-warning)'
  return 'var(--color-success)'
}

function HistoryBars({ days }: { days: HealthDay[] }) {
  const { t } = useLanguage()
  const fmt = useFormat()
  return (
    <div>
      <div className="flex h-8 items-end gap-[2px]" role="img" aria-label={t('sc.status.historyLabel', { n: days.length })}>
        {days.map((d) => {
          const before = d.expected === 0 && d.checks === 0
          const partial = !before && d.checks > 0 && d.checks < d.expected * 0.9
          const label = before
            ? `${fmt.date(d.date + 'T12:00:00Z')}: ${t('sc.status.day.before')}`
            : d.checks === 0
              ? `${fmt.date(d.date + 'T12:00:00Z')}: ${t('sc.status.day.noData')}`
              : `${fmt.date(d.date + 'T12:00:00Z')}: ${t('sc.status.day.summary', { checks: d.checks, expected: Math.max(d.expected, d.checks), degraded: d.degraded, outage: d.outage })}`
          return (
            <span
              key={d.date}
              title={label}
              className="h-full min-w-0 flex-1 rounded-[2px] transition-opacity hover:opacity-70"
              style={{ background: before ? 'var(--border-subtle)' : dayTone(d), opacity: partial ? 0.55 : 1 }}
            />
          )
        })}
      </div>
      <div className="mt-1.5 flex justify-between text-2xs text-content-tertiary">
        <span>{t('sc.status.daysAgo', { n: days.length })}</span>
        <span>{t('sc.status.today')}</span>
      </div>
    </div>
  )
}

function ComponentRow({ c }: { c: ServiceStatusReport['components'][number] }) {
  const { t } = useLanguage()
  const meta = PARTS[c.id] // a check added on the server later still shows, under its id
  const state = PART_STATE[c.status]
  const Icon = meta?.icon ?? Database
  return (
    <div className="px-5 py-5">
      <div className="flex flex-wrap items-start gap-3">
        <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl border border-line-subtle bg-surface-elevated text-content-secondary">
          <Icon className="h-4 w-4" />
        </span>
        <div className="min-w-0 flex-1">
          <p className="text-sm font-semibold text-content">{meta ? t(meta.name) : c.id}</p>
          {meta && <p className="mt-0.5 text-xs text-content-tertiary">{t(meta.desc)}</p>}
        </div>
        <div className="flex shrink-0 flex-col items-end gap-1">
          <span className="inline-flex items-center gap-1.5 text-xs font-medium" style={{ color: state.tone }}>
            <span className="h-1.5 w-1.5 rounded-full" style={{ background: state.tone }} />
            {t(state.key)}
          </span>
          <span className="num text-2xs text-content-tertiary">{t('sc.status.latency', { ms: c.latency_ms })}</span>
        </div>
      </div>
      <div className="mt-4">
        <HistoryBars days={c.history} />
        <p className="mt-2 text-2xs text-content-secondary">
          {c.uptime_pct != null
            ? t('sc.status.uptime', { pct: formatPct(c.uptime_pct), n: c.history.length })
            : t('sc.status.noHistory')}
        </p>
      </div>
    </div>
  )
}

function formatPct(p: number): string {
  if (p >= 99.995) return '100'
  return (Math.floor(p * 100) / 100).toFixed(2)
}

export default function StatusPage() {
  const { t } = useLanguage()
  const fmt = useFormat()
  const { report, error, loading, refresh } = useServiceStatus(60_000)
  const announcements = useAnnouncements()
  const overall = report ? OVERALL[report.overall] : null
  const OverallIcon = overall?.icon ?? Info
  const intervalMin = report ? Math.max(1, Math.round(report.interval_sec / 60)) : 5

  const legend = useMemo(() => ([
    { tone: 'var(--color-success)', key: 'sc.status.legend.ok' as TranslationKey },
    { tone: 'var(--color-warning)', key: 'sc.status.legend.degraded' as TranslationKey },
    { tone: 'var(--color-danger)', key: 'sc.status.legend.outage' as TranslationKey },
    { tone: 'var(--border-default)', key: 'sc.status.legend.noData' as TranslationKey },
  ]), [])

  return (
    <div className="mx-auto max-w-4xl px-4 py-8 sm:px-6 sm:py-10 animate-fade-in">
      <p className="eyebrow">{t('sc.status.eyebrow')}</p>
      <div className="mt-2 flex flex-wrap items-end justify-between gap-3">
        <div className="min-w-0">
          <h1 className="text-2xl font-semibold tracking-[-0.022em] text-content">{t('sc.status.title')}</h1>
          <p className="mt-1.5 text-sm text-content-tertiary">{t('sc.status.subtitle', { n: intervalMin })}</p>
        </div>
        <IconButton label={t('sc.status.refresh')} variant="secondary" onClick={() => refresh()}>
          <RefreshCw className="h-4 w-4" />
        </IconButton>
      </div>

      {/* Overall */}
      <div className="mt-6 rounded-2xl border p-5 shadow-xs" style={{ borderColor: overall ? `color-mix(in srgb, ${overall.tone} 35%, transparent)` : 'var(--border-subtle)', background: overall ? overall.soft : 'var(--bg-surface)' }}>
        {loading && !report ? (
          <Skeleton height="h-10" />
        ) : error && !report ? (
          <div className="flex flex-wrap items-center gap-3">
            <Info className="h-6 w-6 text-content-tertiary" aria-hidden />
            <div className="min-w-0 flex-1">
              <p className="text-base font-semibold text-content">{t('sc.status.unavailable')}</p>
              <p className="mt-0.5 text-sm text-content-secondary">{t('sc.status.unavailableBody')}</p>
            </div>
            <Button variant="secondary" size="sm" onClick={() => refresh()}>{t('common.retry')}</Button>
          </div>
        ) : report && overall ? (
          <div className="flex flex-wrap items-center gap-3">
            <OverallIcon className="h-7 w-7 shrink-0" style={{ color: overall.tone }} aria-hidden />
            <div className="min-w-0 flex-1">
              <p className="text-lg font-semibold tracking-[-0.015em] text-content">{t(overall.key)}</p>
              <p className="mt-0.5 flex items-center gap-1.5 text-xs text-content-secondary">
                <Clock className="h-3.5 w-3.5" aria-hidden />
                {t('sc.status.checked', { when: fmt.relative(report.checked_at) })}
                {error && <span className="text-warning">· {t('sc.status.stale')}</span>}
              </p>
            </div>
          </div>
        ) : null}
      </div>

      {/* Notices */}
      {announcements.length > 0 && (
        <section className="mt-6 space-y-2" aria-label={t('sc.home.notices')}>
          {announcements.map((a) => (
            <div key={a.id} className="flex items-start gap-3 rounded-2xl border border-info-border bg-info-soft px-4 py-3">
              <Bell className="mt-0.5 h-4 w-4 shrink-0 text-info" aria-hidden />
              <div className="min-w-0">
                <p className="text-sm font-semibold text-content">{a.title}</p>
                <p className="mt-0.5 whitespace-pre-wrap text-sm text-content-secondary">{a.body}</p>
                <p className="mt-1 text-2xs text-content-tertiary">{fmt.dateTime(a.created_at)}</p>
              </div>
            </div>
          ))}
        </section>
      )}

      {/* Components */}
      {report && (
        <section className="mt-6 overflow-hidden rounded-2xl border border-line-subtle bg-surface shadow-xs">
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-line-subtle px-5 py-3">
            <h2 className="text-sm font-semibold text-content">{t('sc.status.components')}</h2>
            <div className="flex flex-wrap items-center gap-3">
              {legend.map((l) => (
                <span key={l.key} className="inline-flex items-center gap-1.5 text-2xs text-content-tertiary">
                  <span className="h-2 w-2 rounded-[2px]" style={{ background: l.tone }} />{t(l.key)}
                </span>
              ))}
            </div>
          </div>
          <div className="divide-y divide-[color:var(--border-subtle)]">
            {report.components.map((c) => <ComponentRow key={c.id} c={c} />)}
          </div>
        </section>
      )}

      {/* How it works: what the history can and cannot tell you. */}
      <section className="mt-6 rounded-2xl border border-line-subtle bg-surface-elevated p-5">
        <h2 className="text-sm font-semibold text-content">{t('sc.status.howTitle')}</h2>
        <ul className="mt-3 space-y-2 text-xs leading-relaxed text-content-secondary">
          <li>{t('sc.status.how1', { n: intervalMin })}</li>
          <li>{t('sc.status.how2')}</li>
          <li>{t('sc.status.how3')}</li>
          {report?.monitoring_since && <li>{t('sc.status.since', { date: fmt.date(report.monitoring_since) })}</li>}
        </ul>
      </section>
      <AskAdministrator title={t('sc.status.stillProblem')} source="Status" className="mt-4" />
    </div>
  )
}
