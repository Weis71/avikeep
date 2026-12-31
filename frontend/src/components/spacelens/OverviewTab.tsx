/**
 * Space Lens · Overview: how full a space is and why, where it is going, and
 * where to get room back. Every figure is either an exact total from the
 * server or computed from the list of files; nothing is estimated except the
 * forecast, which says how much to trust it.
 */
import { useMemo, useState, type ReactNode } from 'react'
import {
  ChartColumn, CheckCircle2, ChevronRight, Clock, Copy, Database, Folder, Gauge, HardDrive,
  History, Info, Recycle, Star, Table2, Trash2, Users,
} from 'lucide-react'
import { Badge, Button, Card, CardBody, CardHeader, EmptyState, IconButton, Segmented, cn } from '../ui'
import { useLanguage } from '../../context/LanguageContext'
import { usePreferences } from '../../context/PreferencesContext'
import { formatDayKey, formatMonthKey, inLanguage, monthKey } from '../../utils/datetime'
import { forecastStorage, freeBytes, reclaimableTotal, restParts, storageParts } from '../../utils/spaceLens'
import {
  LARGE_FILE_BYTES, OLD_FILE_DAYS, extensionStats, monthlyAdditions, suggestions,
  topLevelBreakdown, totals, type LensIndex, type SuggestionKind,
} from '../../utils/spaceLensAnalysis'
import type { TranslationKey } from '../../i18n'
import type { LensData } from './useSpaceLens'
import type { CleanPreset, CleanView } from './types'
import { CATEGORY_COLOR, bytes, count, inDays, partFill, percent } from './format'
import { partName } from './partName'
import { ColumnChart, DataTable, RankRow, Swatch, UsageBar, type BarSegment, type ColumnPoint } from './ui'

export default function OverviewTab({
  data, onOpenCleanup, onOpenMap,
}: {
  data: LensData
  onOpenCleanup: (view: CleanView, preset?: CleanPreset) => void
  onOpenMap: (folderId: string | null) => void
}) {
  return (
    <div className="space-y-5">
      <UsageCard data={data} onOpenCleanup={onOpenCleanup} />
      <KpiRow data={data} onOpenCleanup={onOpenCleanup} />
      <div className={cn('grid grid-cols-1 gap-5', data.index && 'lg:grid-cols-3')}>
        <SuggestionsCard data={data} onOpenCleanup={onOpenCleanup} className="lg:col-span-2" />
        {data.index && <CareCard index={data.index} />}
      </div>
      <ActivityCard data={data} />
      {data.index && (
        <div className="grid grid-cols-1 gap-5 lg:grid-cols-2">
          <FoldersCard data={data} onOpenMap={onOpenMap} />
          <FormatsCard data={data} />
        </div>
      )}
    </div>
  )
}

// ─── Usage ──────────────────────────────────────────────────────────────────

function UsageCard({ data, onOpenCleanup }: { data: LensData; onOpenCleanup: (v: CleanView, p?: CleanPreset) => void }) {
  const { t, currentLanguage: lang } = useLanguage()
  const r = data.report
  const free = freeBytes(r)
  const scale = Math.max(r.quota ?? 0, r.used, 1)
  const usedPct = r.quota ? (r.used / r.quota) * 100 : 0
  const status = usedPct >= 100 ? 'full' : usedPct >= 90 ? 'almost' : null

  const counted = new Map<string, number>(r.categories.map((c) => [c.category, c.count]))
  const rest = restParts(r)
  const parts = storageParts(r)
    .filter((p) => p.bytes > 0 || (counted.get(p.key) ?? 0) > 0)
    .map((p) => ({ ...p, label: partName(p.key, r, t), fill: partFill(p.key) }))

  // The parts are drawn in proportion, so that the bar ends exactly at "used"
  // whatever they add up to.
  const sum = parts.reduce((s, p) => s + p.bytes, 0)
  const segments: BarSegment[] = parts.map((p) => ({
    key: p.key,
    label: p.label,
    fill: p.fill,
    value: sum > 0 ? (p.bytes / sum) * Math.min(r.used, scale) : 0,
    readout: `${bytes(p.bytes)} · ${percent(p.bytes, scale)}%`,
  }))
  const barLabel = t('lens.usage.bar', {
    parts: [...parts.map((p) => `${p.label} ${bytes(p.bytes)}`), ...(free !== null ? [`${t('lens.free')} ${bytes(free)}`] : [])].join(', '),
  })

  return (
    <Card padding="lg">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0">
          <p className="eyebrow">{t('lens.usage.title')}</p>
          <p className="mt-2 flex flex-wrap items-baseline gap-x-2">
            <span className="text-3xl font-semibold tabular-nums tracking-tight text-content" data-testid="lens-used">{bytes(r.used)}</span>
            {!!r.quota && <span className="text-sm text-content-tertiary">{t('lens.usage.of', { quota: bytes(r.quota) })}</span>}
          </p>
          <p className="mt-1 text-xs text-content-tertiary">
            {t('lens.usage.counts', { files: count(r.file_count, lang), folders: count(r.folder_count, lang) })}
          </p>
        </div>
        {status && (
          <Badge tone={status === 'full' ? 'danger' : 'warning'} dot>
            {status === 'full' ? t('lens.usage.full') : t('lens.usage.almostFull')}
          </Badge>
        )}
      </div>

      <div className="mt-5">
        <UsageBar segments={segments} total={scale} label={barLabel} />
      </div>

      <p className="mt-5 text-xs text-content-tertiary">{t('lens.types.desc')}</p>
      <ul className="mt-2 grid grid-cols-1 gap-x-4 gap-y-0.5 sm:grid-cols-2 xl:grid-cols-4" data-testid="lens-types">
        {parts.map((p) => {
          const { key } = p
          const row = { fill: p.fill, label: p.label, value: bytes(p.bytes), share: `${percent(p.bytes, scale)}%` }
          return (
            <li key={key} data-part={key}>
              {key === 'rest' ? (
                <LegendRow {...row} sub={rest.length > 1 ? rest.map((q) => `${t(`lens.rest.${q.key}`)} ${bytes(q.bytes)}`).join(' · ') : ''} />
              ) : key === 'trash' ? (
                <LegendRow {...row} sub={t('lens.types.count', { n: count(r.trash_count, lang) })} onClick={() => onOpenCleanup('trash')} />
              ) : (
                <LegendRow
                  {...row}
                  sub={t('lens.types.count', { n: count(counted.get(key) ?? 0, lang) })}
                  onClick={() => onOpenCleanup('large', { minBytes: 0, category: key, sort: 'size' })}
                />
              )}
            </li>
          )
        })}
        {free !== null && (
          <li data-part="free">
            <LegendRow fill="var(--viz-track)" framed label={t('lens.free')} sub="" value={bytes(free)} share={`${percent(free, scale)}%`} />
          </li>
        )}
      </ul>
    </Card>
  )
}

function LegendRow({ fill, framed, label, sub, value, share, onClick }: {
  fill: string; framed?: boolean; label: string; sub: string; value: string; share: string; onClick?: () => void
}) {
  const body = (
    <>
      <Swatch fill={fill} className={framed ? 'border border-line' : undefined} />
      <span className="min-w-0 flex-1">
        <span className="block truncate text-sm text-content" title={label}>{label}</span>
        {sub && <span className="block truncate text-2xs text-content-tertiary" title={sub}>{sub}</span>}
      </span>
      <span className="text-right">
        <span className="block text-sm tabular-nums text-content">{value}</span>
        <span className="block text-2xs tabular-nums text-content-tertiary">{share}</span>
      </span>
    </>
  )
  if (!onClick) return <div className="flex items-center gap-2.5 rounded-md px-2 py-1.5 pr-8">{body}</div>
  return (
    <button
      type="button"
      onClick={onClick}
      className="group flex w-full items-center gap-2.5 rounded-md px-2 py-1.5 text-left transition-colors duration-fast ease-out hover:bg-surface-hover"
    >
      {body}
      <ChevronRight className="h-3.5 w-3.5 shrink-0 text-content-tertiary opacity-0 transition-opacity duration-fast group-hover:opacity-100 group-focus-visible:opacity-100" aria-hidden="true" />
    </button>
  )
}

// ─── Key figures ────────────────────────────────────────────────────────────

function KpiRow({ data, onOpenCleanup }: { data: LensData; onOpenCleanup: (v: CleanView, p?: CleanPreset) => void }) {
  const { t, currentLanguage: lang } = useLanguage()
  const r = data.report
  const free = freeBytes(r)
  const forecast = useMemo(() => forecastStorage(r.growth, r.used + r.reserved, r.quota ?? 0), [r])
  const reclaim = reclaimableTotal(r)

  let fValue = t('lens.forecast.plenty')
  let fSub = t('lens.forecast.quiet')
  if (free === null) {
    fSub = t('lens.kpi.noLimit')
  } else if (forecast.daysToFull === 0) {
    fValue = t('lens.forecast.full')
    fSub = t('lens.forecast.good')
  } else if (forecast.daysToFull !== null) {
    fValue = t('lens.forecast.fullIn', { when: inDays(forecast.daysToFull, lang) })
    fSub = forecast.confidence === 'good' ? t('lens.forecast.good') : t('lens.forecast.rough')
  } else if (forecast.perDay > 0) {
    fSub = t('lens.forecast.growing', { rate: bytes(forecast.perDay) })
  }

  return (
    <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-4">
      <Kpi
        icon={<HardDrive className="h-4 w-4" />}
        label={t('lens.kpi.free')}
        value={free === null ? t('lens.kpi.noLimit') : bytes(free)}
        sub={free !== null && r.quota ? t('lens.kpi.free.sub', { p: percent(free, r.quota) }) : ''}
      />
      <Kpi
        icon={<Gauge className={cn('h-4 w-4', forecast.soon && 'text-warning')} />}
        label={t('lens.kpi.forecast')}
        value={fValue}
        sub={fSub}
        testId="lens-forecast"
      />
      <Kpi
        icon={<Recycle className="h-4 w-4" />}
        label={t('lens.kpi.reclaim')}
        value={reclaim > 0 ? bytes(reclaim) : t('lens.kpi.reclaim.none')}
        sub={t('lens.kpi.reclaim.sub')}
        onClick={reclaim > 0 ? () => onOpenCleanup(r.trash_size >= r.duplicate_reclaimable ? 'trash' : 'duplicates') : undefined}
        testId="lens-reclaim"
      />
      <Kpi
        icon={<History className="h-4 w-4" />}
        label={t('lens.kpi.versions')}
        value={bytes(r.version_size)}
        sub={t('lens.kpi.versions.sub', { n: count(r.version_count, lang) })}
        testId="lens-versions"
      />
    </div>
  )
}

function Kpi({ icon, label, value, sub, onClick, testId }: {
  icon: ReactNode; label: string; value: string; sub: string; onClick?: () => void; testId?: string
}) {
  const body = (
    <>
      <span className="flex items-center gap-2 text-xs font-medium text-content-tertiary">
        <span aria-hidden="true" className="text-content-tertiary">{icon}</span>
        {label}
      </span>
      <span className="mt-2 block truncate text-xl font-semibold tabular-nums tracking-tight text-content" data-testid={testId}>{value}</span>
      {sub && <span className="mt-0.5 block truncate text-xs text-content-tertiary" title={sub}>{sub}</span>}
    </>
  )
  return onClick ? (
    <Card padding="none" interactive>
      <button type="button" onClick={onClick} className="block w-full rounded-lg p-4 text-left">{body}</button>
    </Card>
  ) : (
    <Card padding="md">{body}</Card>
  )
}

// ─── Suggestions ────────────────────────────────────────────────────────────

const SUGGESTION_META: Record<SuggestionKind, { icon: typeof Trash2; title: TranslationKey; desc: TranslationKey; view: CleanView; preset?: CleanPreset }> = {
  trash: { icon: Trash2, title: 'lens.suggest.trash', desc: 'lens.suggest.trash.desc', view: 'trash' },
  duplicates: { icon: Copy, title: 'lens.suggest.duplicates', desc: 'lens.suggest.duplicates.desc', view: 'duplicates' },
  large: { icon: Database, title: 'lens.suggest.large', desc: 'lens.suggest.large.desc', view: 'large', preset: { minBytes: LARGE_FILE_BYTES, category: 'all', sort: 'size' } },
  old: { icon: Clock, title: 'lens.suggest.old', desc: 'lens.suggest.old.desc', view: 'old', preset: { days: OLD_FILE_DAYS, category: 'all', sort: 'size' } },
}

function SuggestionsCard({ data, onOpenCleanup, className }: {
  data: LensData; onOpenCleanup: (v: CleanView, p?: CleanPreset) => void; className?: string
}) {
  const { t, currentLanguage: lang } = useLanguage()
  const list = useMemo(() => suggestions(data.report, data.index), [data.report, data.index])
  return (
    <Card padding="lg" className={className}>
      <CardHeader title={t('lens.suggest.title')} description={t('lens.suggest.desc')} />
      <CardBody>
        {list.length === 0 ? (
          <EmptyState
            size="sm"
            icon={<CheckCircle2 className="h-5 w-5" />}
            title={t('lens.suggest.none.title')}
            description={t('lens.suggest.none.body')}
          />
        ) : (
          <ul className="divide-y divide-[color:var(--border-subtle)]" data-testid="lens-suggestions">
            {list.map((s) => {
              const meta = SUGGESTION_META[s.kind]
              const Icon = meta.icon
              return (
                <li key={s.kind} className="flex items-center gap-3 py-3 first:pt-0 last:pb-0" data-kind={s.kind}>
                  <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-md bg-surface-elevated text-content-secondary" aria-hidden="true">
                    <Icon className="h-4 w-4" />
                  </span>
                  <span className="min-w-0 flex-1">
                    <span className="block truncate text-sm font-medium text-content">{t(meta.title)}</span>
                    <span className="block truncate text-xs text-content-tertiary">
                      {t(meta.desc, { n: count(s.count, lang), size: bytes(s.bytes) })}
                    </span>
                  </span>
                  <span className="hidden text-sm font-medium tabular-nums text-content sm:block">{bytes(s.bytes)}</span>
                  <Button
                    size="sm"
                    variant="secondary"
                    onClick={() => onOpenCleanup(meta.view, meta.preset)}
                    trailingIcon={<ChevronRight className="h-3.5 w-3.5" />}
                    aria-label={`${t('lens.suggest.review')}: ${t(meta.title)}`}
                  >
                    {t('lens.suggest.review')}
                  </Button>
                </li>
              )
            })}
          </ul>
        )}
      </CardBody>
    </Card>
  )
}

// ─── What is left alone ─────────────────────────────────────────────────────

function CareCard({ index }: { index: LensIndex }) {
  const { t, currentLanguage: lang } = useLanguage()
  const sum = useMemo(() => totals(index.files), [index])
  const rows = [
    { Icon: Star, label: t('lens.care.starred'), n: sum.starred },
    { Icon: Users, label: t('lens.care.shared'), n: sum.shared },
  ]
  return (
    <Card padding="lg">
      <CardHeader title={t('lens.care.title')} />
      <CardBody className="space-y-4">
        <ul className="space-y-2" data-testid="lens-care">
          {rows.map(({ Icon, label, n }) => (
            <li key={label} className="flex items-center gap-2.5 text-sm">
              <Icon className="h-4 w-4 shrink-0 text-content-tertiary" aria-hidden="true" />
              <span className="min-w-0 flex-1 truncate text-content-secondary">{label}</span>
              <span className="tabular-nums text-content">{count(n, lang)}</span>
            </li>
          ))}
        </ul>
        <p className="flex items-start gap-2 border-t border-line-subtle pt-3 text-xs text-content-tertiary">
          <Info className="mt-0.5 h-3.5 w-3.5 shrink-0" aria-hidden="true" />
          {t('lens.care.body')}
        </p>
      </CardBody>
    </Card>
  )
}

// ─── Activity ───────────────────────────────────────────────────────────────

type Range = 'days' | 'months'

function ActivityCard({ data }: { data: LensData }) {
  const { t, currentLanguage: lang } = useLanguage()
  const { preferences } = usePreferences()
  const [range, setRange] = useState<Range>('days')
  const [asTable, setAsTable] = useState(false)
  const canMonths = data.index !== null
  const view: Range = canMonths ? range : 'days'

  const { points, monthCounts } = useMemo((): { points: ColumnPoint[]; monthCounts: number[] | null } => {
    if (view === 'days') {
      const g = data.report.growth
      return {
        points: g.map((p, i) => ({
          key: p.date,
          label: formatDayKey(p.date, inLanguage(preferences, lang)),
          value: Math.max(0, p.bytes),
          // A tick a week apart, counted back from today so the last column is always labelled.
          tick: (g.length - 1 - i) % 7 === 0,
        })),
        monthCounts: null,
      }
    }
    const months = monthlyAdditions(data.index!.files, 12, data.loadedAt, (ms) => monthKey(ms, preferences))
    return {
      points: months.map((m) => ({
        key: m.key,
        label: formatMonthKey(m.key, inLanguage(preferences, lang), 'short'),
        title: formatMonthKey(m.key, inLanguage(preferences, lang), 'long'),
        value: m.bytes,
        detail: t('lens.types.count', { n: count(m.count, lang) }),
        tick: true,
      })),
      monthCounts: months.map((m) => m.count),
    }
  }, [view, data.report.growth, data.index, data.loadedAt, preferences, t, lang])

  const total = points.reduce((s, p) => s + p.value, 0)

  return (
    <Card padding="lg">
      <CardHeader
        // On a phone the controls go under the title instead of cutting it short.
        className="flex-wrap"
        title={t('lens.activity.title')}
        description={t('lens.activity.total', { size: bytes(total) })}
        actions={
          <>
            {canMonths && (
              <Segmented
                label={t('lens.activity.title')}
                value={view}
                onChange={setRange}
                options={[{ key: 'days', label: t('lens.activity.days') }, { key: 'months', label: t('lens.activity.months') }]}
              />
            )}
            <IconButton
              size="sm"
              variant="ghost"
              label={asTable ? t('lens.activity.showChart') : t('lens.activity.showTable')}
              onClick={() => setAsTable((v) => !v)}
            >
              {asTable ? <ChartColumn className="h-4 w-4" /> : <Table2 className="h-4 w-4" />}
            </IconButton>
          </>
        }
      />
      <CardBody>
        {asTable ? (
          <DataTable
            head={view === 'months'
              ? [t('lens.activity.col.period'), t('lens.activity.col.added'), t('lens.activity.col.files')]
              : [t('lens.activity.col.period'), t('lens.activity.col.added')]}
            rows={points.map((p, i) => (monthCounts
              ? [p.title ?? p.label, bytes(p.value), count(monthCounts[i], lang)]
              : [p.title ?? p.label, bytes(p.value)]))}
          />
        ) : total === 0 ? (
          <div className="flex h-[172px] items-center justify-center rounded-md border border-dashed border-line text-sm text-content-tertiary">
            {t('lens.activity.none')}
          </div>
        ) : (
          <ColumnChart
            points={points}
            label={view === 'days' ? t('lens.activity.aria.days') : t('lens.activity.aria.months')}
            format={bytes}
          />
        )}
        <p className="mt-3 text-2xs text-content-tertiary">{t('lens.activity.note')}</p>
      </CardBody>
    </Card>
  )
}

// ─── Folders & formats ──────────────────────────────────────────────────────

function FoldersCard({ data, onOpenMap }: { data: LensData; onOpenMap: (id: string | null) => void }) {
  const { t, currentLanguage: lang } = useLanguage()
  // An empty folder (every account starts with "My Files") uses no space, so it
  // is not among the largest; it is still on the Map.
  const rows = useMemo(() => topLevelBreakdown(data.index!.root).filter((r) => r.bytes > 0 || r.fileCount > 0).slice(0, 6), [data.index])
  const max = Math.max(1, ...rows.map((r) => r.bytes))
  return (
    <Card padding="lg">
      <CardHeader title={t('lens.folders.title')} description={t('lens.folders.desc')} />
      <CardBody>
        {data.index!.root.folders.length === 0 || rows.length === 0 ? (
          <p className="py-6 text-center text-sm text-content-tertiary">{t('lens.folders.none')}</p>
        ) : (
          <div className="space-y-0.5" data-testid="lens-folders">
            {rows.map((row) => (
              <RankRow
                key={row.folder?.id ?? 'loose'}
                icon={<Folder className="h-4 w-4 shrink-0 text-content-tertiary" aria-hidden="true" />}
                label={row.folder ? row.folder.name : t('lens.folders.loose')}
                sub={t('lens.types.count', { n: count(row.fileCount, lang) })}
                value={bytes(row.bytes)}
                share={row.bytes / max}
                onClick={() => onOpenMap(row.folder?.id ?? null)}
              />
            ))}
          </div>
        )}
      </CardBody>
    </Card>
  )
}

function FormatsCard({ data }: { data: LensData }) {
  const { t, currentLanguage: lang } = useLanguage()
  const rows = useMemo(() => extensionStats(data.index!.files, 8), [data.index])
  const max = Math.max(1, ...rows.map((r) => r.bytes))
  return (
    <Card padding="lg">
      <CardHeader title={t('lens.formats.title')} description={t('lens.formats.desc')} />
      <CardBody>
        {rows.length === 0 ? (
          <p className="py-6 text-center text-sm text-content-tertiary">{t('lens.list.none.title')}</p>
        ) : (
          <div className="space-y-0.5" data-testid="lens-formats">
            {rows.map((row) => (
              <RankRow
                key={row.ext || '∅'}
                icon={<Swatch fill={CATEGORY_COLOR[row.category]} />}
                label={row.ext ? row.ext.toUpperCase() : t('lens.formats.none')}
                sub={`${t(`lens.cat.${row.category}` as TranslationKey)} · ${t('lens.types.count', { n: count(row.count, lang) })}`}
                value={bytes(row.bytes)}
                share={row.bytes / max}
                fill={CATEGORY_COLOR[row.category]}
              />
            ))}
          </div>
        )}
      </CardBody>
    </Card>
  )
}
