import { ChevronRight, Lock, Monitor } from 'lucide-react'
import { Badge, Button } from '../ui'
import { useLanguage } from '../../context/LanguageContext'
import { useFormat } from '../../context/PreferencesContext'
import { healthTone, type HealthKind } from '../../services/backup/health'
import type { ActiveRun, PlanView } from '../../services/backup/store'
import type { TranslationKey } from '../../i18n'
import { BackupIcon } from '../icons/AppIcons'
import RunProgress from './RunProgress'
import { formatBytes, scheduleText } from './useBackup'

export const HEALTH_KEY: Record<HealthKind, TranslationKey> = {
  running: 'backup.health.running',
  guard: 'backup.health.guard',
  paused: 'backup.health.paused',
  access: 'backup.health.access',
  folder: 'backup.health.folder',
  failed: 'backup.health.failed',
  verify: 'backup.health.verify',
  overdue: 'backup.health.overdue',
  never: 'backup.health.never',
  healthy: 'backup.health.healthy',
  unreadable: 'backup.health.unreadable',
}

export function HealthBadge({ kind }: { kind: HealthKind }) {
  const { t } = useLanguage()
  return <Badge tone={healthTone(kind)}>{t(HEALTH_KEY[kind])}</Badge>
}

/** "This device" or the other device's name. */
export function useDeviceLine(plan: PlanView): string {
  const { t } = useLanguage()
  if (!plan.config) return ''
  return plan.onThisDevice ? t('backup.plan.thisDevice') : t('backup.plan.otherDevice', { device: plan.config.deviceLabel })
}

export default function PlanCard({ plan, run, latest, onOpen, onRunNow, onFix, onReview }: {
  plan: PlanView
  run: ActiveRun | undefined
  /** Files and size of the latest saved version, from the plan's history. */
  latest: { files: number; bytes: number } | undefined
  onOpen: () => void
  onRunNow: () => void
  onFix: () => void
  onReview: () => void
}) {
  const { t, currentLanguage } = useLanguage()
  const fmt = useFormat()
  const device = useDeviceLine(plan)
  const c = plan.config
  const summary = latest

  return (
    <article className="rounded-xl border border-line bg-surface p-4 shadow-xs sm:p-5">
      <div className="flex items-start justify-between gap-3">
        <button type="button" onClick={onOpen} className="group flex min-w-0 items-start gap-3 text-left">
          <span className="grid h-10 w-10 shrink-0 place-items-center rounded-lg bg-surface-elevated text-content-secondary">
            <BackupIcon className="h-5 w-5" />
          </span>
          <span className="min-w-0">
            <span className="flex items-center gap-1 text-base font-semibold text-content">
              <span className="truncate">{c?.name ?? t('backup.health.unreadable')}</span>
              <ChevronRight className="h-4 w-4 shrink-0 text-content-muted transition-transform duration-fast group-hover:translate-x-0.5" aria-hidden />
            </span>
            {c && (
              <span className="mt-0.5 flex items-center gap-1.5 text-xs text-content-tertiary">
                <Monitor className="h-3.5 w-3.5 shrink-0" aria-hidden />
                <span className="truncate">{c.folderName} · {device}</span>
              </span>
            )}
          </span>
        </button>
        <HealthBadge kind={plan.health} />
      </div>

      {c && (
        <dl className="mt-4 grid grid-cols-2 gap-x-4 gap-y-3 text-sm sm:grid-cols-3">
          <div className="min-w-0">
            <dt className="text-2xs uppercase tracking-wide text-content-tertiary">{t('backup.stat.lastBackup')}</dt>
            <dd className="truncate text-content">{plan.lastSnapshotAt ? fmt.relative(plan.lastSnapshotAt) : t('backup.stat.never')}</dd>
          </div>
          <div className="min-w-0">
            <dt className="text-2xs uppercase tracking-wide text-content-tertiary">{t('backup.stat.protected')}</dt>
            <dd className="num truncate text-content">
              {summary ? t('backup.stat.protectedValue', { files: summary.files.toLocaleString(currentLanguage), size: formatBytes(summary.bytes) }) : '—'}
            </dd>
          </div>
          <div className="min-w-0">
            <dt className="text-2xs uppercase tracking-wide text-content-tertiary">{t('backup.tab.versions')}</dt>
            <dd className="flex items-center gap-1.5 truncate text-content">
              <span className="num">{plan.wire.snapshot_count}</span>
              <span className="text-content-tertiary">· {formatBytes(plan.wire.stored_bytes)}</span>
              {plan.wire.locked_count > 0 && <Lock className="h-3.5 w-3.5 text-content-tertiary" aria-label={t('backup.plan.locked', { date: plan.wire.locked_until ? fmt.date(plan.wire.locked_until) : '' })} />}
            </dd>
          </div>
        </dl>
      )}

      {run && run.progress.phase !== 'guard' && <div className="mt-4"><RunProgress run={run} /></div>}

      {(plan.health === 'access' || plan.health === 'folder' || plan.health === 'guard') && (
        <div className="mt-4 flex flex-wrap items-center justify-between gap-3 rounded-md border border-warning-border bg-warning-soft px-3 py-2">
          <p className="text-sm text-content">
            {plan.health === 'access' && t('backup.fix.access', { folder: c?.folderName ?? '' })}
            {plan.health === 'folder' && t('backup.fix.folder')}
            {plan.health === 'guard' && t('backup.guard.waiting')}
          </p>
          <Button size="sm" variant="primary" onClick={plan.health === 'guard' ? onReview : onFix}>
            {plan.health === 'access' ? t('backup.fix.accessCta') : plan.health === 'folder' ? t('backup.fix.folderCta') : t('backup.guard.review')}
          </Button>
        </div>
      )}

      {!run && c && (
        <div className="mt-4 flex flex-wrap items-center justify-between gap-3 border-t border-line-subtle pt-3">
          <p className="text-xs text-content-tertiary">
            {plan.onThisDevice
              ? (plan.nextRunAt && c.schedule.kind !== 'manual' ? t('backup.plan.next', { when: fmt.relative(plan.nextRunAt) }) : scheduleText(c.schedule, t, currentLanguage))
              : t('backup.plan.runsThere', { device: c.deviceLabel })}
          </p>
          {plan.onThisDevice && (
            <Button size="sm" variant="secondary" onClick={onRunNow}>{t('backup.runNow')}</Button>
          )}
        </div>
      )}
    </article>
  )
}
