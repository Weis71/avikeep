import { useEffect, useMemo, useState } from 'react'
import {
  AlertTriangle, ArrowLeft, CheckCircle2, CircleSlash, Lock, Pin, PinOff, ShieldCheck, Trash2, XCircle,
} from 'lucide-react'
import { Badge, Button, Dialog, Input, PageBody, PageHeader, Spinner, cn } from '../ui'
import { useLanguage } from '../../context/LanguageContext'
import { useFormat } from '../../context/PreferencesContext'
import { useToast } from '../../context/ToastContext'
import { BackupLockedError, PlanChangedError, backupStore, type PlanView, type SnapshotView } from '../../services/backup/store'
import { canKeepFolders, pickFolder } from '../../services/backup/local'
import type { Retention, RunRecord, RunStatus } from '../../services/backup/types'
import type { TranslationKey } from '../../i18n'
import { GuardFindings } from './GuardDialog'
import { HealthBadge, useDeviceLine } from './PlanCard'
import { ExcludeFields, HistoryFields, ProtectionFields, ScheduleFields, Toggle, draftExcludes, type PlanDraft } from './PlanForm'
import RestoreDialog, { type RestoreRequest } from './RestoreDialog'
import RunProgress from './RunProgress'
import SnapshotBrowser from './SnapshotBrowser'
import { changesText, formatBytes, formatDuration, runErrorText, scheduleText, useBackupState } from './useBackup'
import { usePlanActions } from './usePlanActions'

type Tab = 'overview' | 'versions' | 'restore' | 'activity' | 'settings'

const TABS: { id: Tab; key: TranslationKey }[] = [
  { id: 'overview', key: 'backup.tab.overview' },
  { id: 'versions', key: 'backup.tab.versions' },
  { id: 'restore', key: 'backup.tab.restore' },
  { id: 'activity', key: 'backup.tab.activity' },
  { id: 'settings', key: 'backup.tab.settings' },
]

export default function PlanDetail({ planId, onBack }: { planId: string; onBack: () => void }) {
  const { t, currentLanguage } = useLanguage()
  const state = useBackupState()
  const plan = state.plans.find((p) => p.id === planId)
  const run = state.runs[planId]
  const snapshots = state.snapshots[planId]
  const [tab, setTab] = useState<Tab>('overview')
  const [browseAt, setBrowseAt] = useState<string | undefined>()
  const [restore, setRestore] = useState<RestoreRequest | null>(null)
  const actions = usePlanActions()
  const device = useDeviceLine(plan ?? ({} as PlanView))

  useEffect(() => {
    void backupStore.loadSnapshots(planId).catch(() => undefined)
  }, [planId])

  if (!plan) {
    return (
      <PageBody className="pt-8">
        <Button variant="ghost" leadingIcon={<ArrowLeft className="h-4 w-4" />} onClick={onBack}>{t('backup.back')}</Button>
      </PageBody>
    )
  }
  const c = plan.config

  return (
    <div className="flex-1 overflow-auto">
      {actions.input}
      <PageHeader
        eyebrow={
          <button type="button" onClick={onBack} className="flex items-center gap-1.5 hover:text-content">
            <ArrowLeft className="h-3.5 w-3.5" aria-hidden /> {t('backup.back')}
          </button>
        }
        title={c?.name ?? t('backup.health.unreadable')}
        description={c ? `${c.folderName} · ${device} · ${scheduleText(c.schedule, t, currentLanguage)}` : undefined}
        actions={
          <>
            <HealthBadge kind={plan.health} />
            {plan.onThisDevice && c && (run
              ? <Button variant="secondary" onClick={() => backupStore.stop(planId)} disabled={run.stopping}>{run.stopping ? t('backup.stopping') : t('backup.stop')}</Button>
              : <Button variant="primary" onClick={() => void actions.runNow(plan)}>{t('backup.runNow')}</Button>)}
          </>
        }
      />
      <PageBody>
        <div role="tablist" aria-label={c?.name} className="mb-6 flex gap-1 overflow-x-auto overflow-y-hidden border-b border-line [scrollbar-width:none]">
          {TABS.map((x) => (
            <button
              key={x.id}
              type="button"
              role="tab"
              aria-selected={tab === x.id}
              onClick={() => setTab(x.id)}
              className={cn(
                '-mb-px whitespace-nowrap border-b-2 px-3 py-2 text-sm transition-colors duration-fast',
                tab === x.id ? 'border-[color:var(--color-accent)] font-medium text-content' : 'border-transparent text-content-tertiary hover:text-content',
              )}
            >
              {t(x.key)}
            </button>
          ))}
        </div>

        {tab === 'overview' && <OverviewTab plan={plan} snapshots={snapshots} actions={actions} onReview={() => backupStore.openGuard(planId)} />}
        {tab === 'versions' && (
          <VersionsTab plan={plan} snapshots={snapshots} onBrowse={(id) => { setBrowseAt(id); setTab('restore') }} />
        )}
        {tab === 'restore' && (snapshots
          ? <SnapshotBrowser planId={planId} planName={c?.name ?? ''} snapshots={snapshots} initialSnapshot={browseAt} onRestore={setRestore} />
          : <div className="flex justify-center py-10"><Spinner /></div>)}
        {tab === 'activity' && <ActivityTab plan={plan} />}
        {tab === 'settings' && c && <SettingsTab plan={plan} onDeleted={onBack} actions={actions} />}
      </PageBody>

      <RestoreDialog request={restore} onClose={() => setRestore(null)} />
    </div>
  )
}

// ── Overview ──────────────────────────────────────────────────────────────────

function Panel({ title, children, className }: { title: string; children: React.ReactNode; className?: string }) {
  return (
    <section className={cn('rounded-xl border border-line bg-surface p-4 sm:p-5', className)}>
      <h2 className="eyebrow mb-3">{title}</h2>
      {children}
    </section>
  )
}

function OverviewTab({ plan, snapshots, actions, onReview }: {
  plan: PlanView
  snapshots: SnapshotView[] | undefined
  actions: ReturnType<typeof usePlanActions>
  onReview: () => void
}) {
  const { t, currentLanguage } = useLanguage()
  const fmt = useFormat()
  const state = useBackupState()
  const run = state.runs[plan.id]
  const c = plan.config
  const last = plan.state.runs[0]
  const verify = plan.state.lastVerify
  const task = state.task?.kind === 'verify' && state.task.planId === plan.id ? state.task : null
  const latest = snapshots?.[0]

  let fix: React.ReactNode = null
  if (plan.health === 'access') fix = <FixRow text={t('backup.fix.access', { folder: c?.folderName ?? '' })} cta={t('backup.fix.accessCta')} onClick={() => void actions.allowAccess(plan)} />
  else if (plan.health === 'folder') fix = <FixRow text={t('backup.fix.folder')} cta={t('backup.fix.folderCta')} onClick={() => void actions.chooseFolder(plan)} />
  else if (plan.health === 'guard') fix = <FixRow text={t('backup.guard.waiting')} cta={t('backup.guard.review')} onClick={onReview} />
  else if (plan.health === 'overdue' && c) fix = <FixRow text={t('backup.fix.overdue', { when: plan.lastSnapshotAt ? fmt.relative(plan.lastSnapshotAt) : '', device: c.deviceLabel })} />
  else if (!plan.onThisDevice && c) fix = <FixRow tone="info" text={t('backup.fix.otherDevice', { device: c.deviceLabel })} />

  return (
    <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
      {(run || fix) && (
        <div className="space-y-3 lg:col-span-2">
          {run && run.progress.phase !== 'guard' && <Panel title={t('backup.health.running')}><RunProgress run={run} /></Panel>}
          {fix}
        </div>
      )}

      <Panel title={t('backup.ov.lastRun')}>
        {last ? <RunSummary run={last} /> : <p className="text-sm text-content-tertiary">{t('backup.ov.noRuns')}</p>}
      </Panel>

      <Panel title={t('backup.ov.verification')}>
        {task && !task.finished ? (
          <div className="space-y-2">
            <p className="text-sm text-content">{t('backup.ov.verifying', { done: task.done, total: task.total })}</p>
            <Button size="sm" variant="ghost" onClick={() => backupStore.stopTask()}>{t('backup.stop')}</Button>
          </div>
        ) : (
          <div className="space-y-3">
            {verify ? (
              verify.failures.length === 0 ? (
                <p className="flex items-start gap-2 text-sm text-content">
                  <ShieldCheck className="mt-0.5 h-4 w-4 shrink-0 text-success" aria-hidden />
                  {t('backup.ov.verifyOk', { files: verify.files.toLocaleString(currentLanguage), when: fmt.relative(verify.at) })}
                </p>
              ) : (
                <div className="space-y-2">
                  <p className="flex items-start gap-2 text-sm text-content">
                    <XCircle className="mt-0.5 h-4 w-4 shrink-0 text-danger" aria-hidden />
                    {t('backup.ov.verifyBad', { count: verify.failures.length, when: fmt.relative(verify.at) })}
                  </p>
                  <ul className="max-h-32 overflow-auto font-mono text-2xs text-content-secondary">
                    {verify.failures.slice(0, 20).map((f, i) => <li key={`${f.path}${i}`}>{f.path || '—'} — {f.reason}</li>)}
                  </ul>
                </div>
              )
            ) : <p className="text-sm text-content-tertiary">{t('backup.ov.verifyNever')}</p>}
            {task?.finished && task.error && task.error !== 'stopped' && <p className="text-sm text-danger">{t('backup.error.generic', { message: task.error })}</p>}
            {latest && (
              <Button size="sm" variant="secondary" disabled={!!state.task && !state.task.finished} onClick={() => { backupStore.clearTask(); void backupStore.verifySnapshot(plan.id, latest.id).catch(() => undefined) }}>
                {t('backup.ov.verifyAll')}
              </Button>
            )}
            <p className="text-xs text-content-tertiary">{t('backup.ov.verifyHint')}</p>
          </div>
        )}
      </Panel>

      {c && (
        <Panel title={t('backup.ov.protection')}>
          <ul className="space-y-2 text-sm text-content">
            <li className="flex items-start gap-2">
              <Lock className="mt-0.5 h-4 w-4 shrink-0 text-content-tertiary" aria-hidden />
              <span>
                {plan.wire.lock_days > 0 ? t('backup.ov.lockOn', { count: plan.wire.lock_days }) : t('backup.ov.lockOff')}
                {plan.wire.locked_count > 0 && plan.wire.locked_until && (
                  <span className="block text-xs text-content-tertiary">{t('backup.ov.lockedNow', { count: plan.wire.locked_count, date: fmt.date(plan.wire.locked_until) })}</span>
                )}
              </span>
            </li>
            <li className="flex items-start gap-2">
              <ShieldCheck className="mt-0.5 h-4 w-4 shrink-0 text-content-tertiary" aria-hidden />
              <span>{c.guard === 'off' ? t('backup.ov.guardOff') : t('backup.ov.guardOn', { level: c.guard === 'strict' ? t('backup.set.guardStrict') : t('backup.set.guardStandard') })}</span>
            </li>
            <li className="flex items-start gap-2">
              <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-content-tertiary" aria-hidden />
              <span>{c.verifyAfterRun ? t('backup.ov.verifyOn') : t('backup.ov.verifyOffText')}</span>
            </li>
            <li className="flex items-start gap-2">
              <Pin className="mt-0.5 h-4 w-4 shrink-0 text-content-tertiary" aria-hidden />
              <span>{retentionText(c.retention, t)}</span>
            </li>
          </ul>
        </Panel>
      )}

      <Panel title={t('backup.ov.storage')}>
        <p className="text-sm text-content">{t('backup.ov.storedValue', { size: formatBytes(plan.wire.stored_bytes), versions: plan.wire.snapshot_count })}</p>
        {latest?.summary && plan.wire.snapshot_count > 1 && (
          <p className="mt-1 text-xs text-content-tertiary">{t('backup.ov.dedup', { size: formatBytes(latest.summary.bytes) })}</p>
        )}
        {plan.wire.pending_bytes > 0 && <p className="mt-2 text-xs text-content-tertiary">{t('backup.ov.pending', { size: formatBytes(plan.wire.pending_bytes) })}</p>}
      </Panel>
    </div>
  )
}

function FixRow({ text, cta, onClick, tone = 'warning' }: { text: string; cta?: string; onClick?: () => void; tone?: 'warning' | 'info' }) {
  return (
    <div className={cn(
      'flex flex-wrap items-center justify-between gap-3 rounded-lg border px-4 py-3',
      tone === 'warning' ? 'border-warning-border bg-warning-soft' : 'border-info-border bg-info-soft',
    )}>
      <p className="flex items-start gap-2 text-sm text-content">
        <AlertTriangle className={cn('mt-0.5 h-4 w-4 shrink-0', tone === 'warning' ? 'text-warning' : 'text-info')} aria-hidden />
        {text}
      </p>
      {cta && onClick && <Button size="sm" variant="primary" onClick={onClick}>{cta}</Button>}
    </div>
  )
}

export function retentionText(r: Retention, t: (k: TranslationKey, p?: Record<string, string | number>) => string): string {
  switch (r.kind) {
    case 'smart': return t('backup.set.smart')
    case 'count': return t('backup.set.count', { count: r.count ?? 30 })
    case 'days': return t('backup.set.days', { count: r.days ?? 90 })
    default: return t('backup.set.forever')
  }
}

const STATUS_KEY: Record<RunStatus, TranslationKey> = {
  success: 'backup.act.status.success',
  failed: 'backup.act.status.failed',
  stopped: 'backup.act.status.stopped',
  discarded: 'backup.act.status.discarded',
}

function StatusIcon({ status }: { status: RunStatus }) {
  if (status === 'success') return <CheckCircle2 className="h-4 w-4 shrink-0 text-success" aria-hidden />
  if (status === 'failed') return <XCircle className="h-4 w-4 shrink-0 text-danger" aria-hidden />
  if (status === 'discarded') return <ShieldCheck className="h-4 w-4 shrink-0 text-warning" aria-hidden />
  return <CircleSlash className="h-4 w-4 shrink-0 text-content-tertiary" aria-hidden />
}

function RunSummary({ run, detailed = false }: { run: RunRecord; detailed?: boolean }) {
  const { t, currentLanguage } = useLanguage()
  const fmt = useFormat()
  const duration = run.finishedAt && run.startedAt ? Date.parse(run.finishedAt) - Date.parse(run.startedAt) : 0
  const lines: string[] = []
  if (run.status === 'success') {
    lines.push(changesText(run, t))
    if (run.uploadedBytes !== undefined) lines.push(t('backup.act.uploaded', { size: formatBytes(run.uploadedBytes) }))
    if (run.skipped) lines.push(t('backup.act.skipped', { count: run.skipped }))
    if (run.pruned) lines.push(t('backup.act.pruned', { count: run.pruned, size: formatBytes(run.freedBytes ?? 0) }))
    if (run.verify) lines.push(run.verify.failures.length ? t('backup.act.verifyFailed', { count: run.verify.failures.length }) : t('backup.act.verified', { count: run.verify.files }))
    if (run.resumedChunks) lines.push(t('backup.act.resumed'))
  }
  return (
    <div className="space-y-1.5">
      <p className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-sm font-medium text-content">
        <StatusIcon status={run.status} />
        <span className="whitespace-nowrap">{t(STATUS_KEY[run.status])}</span>
        <span className="font-normal text-content-tertiary">
          {run.startedAt ? fmt.dateTime(run.startedAt) : ''}{duration > 0 ? ` · ${t('backup.ov.duration', { duration: formatDuration(duration, currentLanguage) })}` : ''}
        </span>
      </p>
      {run.status === 'success' && run.files !== undefined && (
        <p className="text-sm text-content-secondary">{t('backup.ver.summary', { files: run.files.toLocaleString(currentLanguage), size: formatBytes(run.bytes ?? 0) })}</p>
      )}
      {lines.map((l) => <p key={l} className="text-xs text-content-tertiary">{l}</p>)}
      {run.status === 'failed' && <p className="text-sm text-danger">{runErrorText(run.error, t)}</p>}
      {run.status === 'stopped' && <p className="text-xs text-content-tertiary">{t('backup.act.stoppedHint')}</p>}
      {run.warning && <p className="text-xs text-warning">{t('backup.act.warning', { message: run.warning })}</p>}
      {detailed && run.guard && run.guard.findings.length > 0 && <div className="pt-1"><GuardFindings report={run.guard} /></div>}
      {detailed && run.skippedList && run.skippedList.length > 0 && (
        <ul className="max-h-28 overflow-auto font-mono text-2xs text-content-tertiary">
          {run.skippedList.map((s) => <li key={s.path}>{s.path} — {s.reason}</li>)}
        </ul>
      )}
    </div>
  )
}

// ── Versions ──────────────────────────────────────────────────────────────────

function VersionsTab({ plan, snapshots, onBrowse }: { plan: PlanView; snapshots: SnapshotView[] | undefined; onBrowse: (id: string) => void }) {
  const { t, currentLanguage } = useLanguage()
  const fmt = useFormat()
  const { showToast } = useToast()
  const [toDelete, setToDelete] = useState<SnapshotView | null>(null)
  const [toLock, setToLock] = useState<SnapshotView | null>(null)
  const [busy, setBusy] = useState(false)
  const now = Date.now()

  if (!snapshots) return <div className="flex justify-center py-10"><Spinner /></div>
  if (!snapshots.length) return <p className="py-10 text-center text-sm text-content-tertiary">{t('backup.ver.empty')}</p>

  const remove = async () => {
    if (!toDelete) return
    setBusy(true)
    try {
      const res = await backupStore.deleteSnapshots(plan.id, [toDelete.id])
      if (res.locked) showToast(t('backup.ver.deleteLocked', { date: toDelete.lockedUntil ? fmt.date(toDelete.lockedUntil) : '' }), 'error')
      else showToast(t('backup.ver.deleted', { size: formatBytes(res.freed) }))
    } catch (err) {
      showToast(t('backup.error.generic', { message: (err as Error)?.message ?? '' }), 'error')
    } finally {
      setBusy(false)
      setToDelete(null)
    }
  }
  const lock = async (days: number) => {
    if (!toLock) return
    setBusy(true)
    try {
      await backupStore.extendLock(plan.id, toLock.id, days)
    } catch (err) {
      showToast(t('backup.error.generic', { message: (err as Error)?.message ?? '' }), 'error')
    } finally {
      setBusy(false)
      setToLock(null)
    }
  }

  return (
    <>
      <ul className="divide-y divide-[var(--hairline)] overflow-hidden rounded-xl border border-line bg-surface">
        {snapshots.map((s, i) => {
          const locked = s.lockedUntil !== null && s.lockedUntil > now
          const sum = s.summary
          return (
            <li key={s.id} className="flex flex-col gap-3 px-4 py-3 sm:flex-row sm:items-center sm:justify-between">
              <div className="min-w-0">
                <p className="flex flex-wrap items-center gap-2 text-sm font-medium text-content">
                  {fmt.dateTime(s.createdAt)}
                  {i === 0 && <Badge tone="accent">{t('backup.ver.latest')}</Badge>}
                  {s.pinned && <Badge tone="info"><Pin className="mr-1 inline h-3 w-3" aria-hidden />{t('backup.ver.pinned')}</Badge>}
                  {locked && <Badge tone="neutral"><Lock className="mr-1 inline h-3 w-3" aria-hidden />{t('backup.ver.lockedUntil', { date: fmt.date(s.lockedUntil!) })}</Badge>}
                  {sum?.guardOverride && <Badge tone="warning">{t('backup.ver.guardOverride')}</Badge>}
                </p>
                <p className="mt-0.5 text-xs text-content-tertiary">
                  {sum ? `${t('backup.ver.summary', { files: sum.files.toLocaleString(currentLanguage), size: formatBytes(sum.bytes) })} · ${changesText(sum, t)} · ${t(`backup.ver.trigger.${sum.trigger}` as TranslationKey)}` : '—'}
                </p>
              </div>
              <div className="flex shrink-0 flex-wrap gap-1.5">
                <Button size="sm" variant="secondary" onClick={() => onBrowse(s.id)}>{t('backup.ver.browse')}</Button>
                <Button size="sm" variant="ghost" leadingIcon={s.pinned ? <PinOff className="h-3.5 w-3.5" /> : <Pin className="h-3.5 w-3.5" />}
                  onClick={() => void backupStore.setPinned(plan.id, s.id, !s.pinned).catch(() => undefined)}>
                  {s.pinned ? t('backup.ver.unpin') : t('backup.ver.pin')}
                </Button>
                <Button size="sm" variant="ghost" leadingIcon={<Lock className="h-3.5 w-3.5" />} onClick={() => setToLock(s)}>{t('backup.ver.lock')}</Button>
                <Button size="sm" variant="ghost" leadingIcon={<Trash2 className="h-3.5 w-3.5" />} disabled={locked} onClick={() => setToDelete(s)}
                  title={locked ? t('backup.ver.deleteLocked', { date: fmt.date(s.lockedUntil!) }) : undefined}>
                  {t('backup.ver.delete')}
                </Button>
              </div>
            </li>
          )
        })}
      </ul>

      <Dialog
        open={!!toDelete}
        onClose={() => !busy && setToDelete(null)}
        dismissOnOverlayClick={false}
        title={t('backup.ver.deleteTitle')}
        description={toDelete ? fmt.dateTime(toDelete.createdAt) : undefined}
        footer={
          <>
            <Button variant="ghost" onClick={() => setToDelete(null)} disabled={busy}>{t('common.cancel')}</Button>
            <Button variant="danger" onClick={remove} loading={busy}>{t('backup.ver.delete')}</Button>
          </>
        }
      >
        <p className="text-sm text-content-secondary">{t('backup.ver.deleteBody')}</p>
      </Dialog>

      <Dialog
        open={!!toLock}
        onClose={() => !busy && setToLock(null)}
        title={t('backup.ver.lockTitle')}
        description={toLock ? fmt.dateTime(toLock.createdAt) : undefined}
      >
        <p className="text-sm text-content-secondary">{t('backup.ver.lockBody')}</p>
        <div className="mt-4 flex flex-wrap gap-2">
          {[7, 30, 90, 365].map((d) => (
            <Button key={d} variant="secondary" disabled={busy} onClick={() => void lock(d)}>{t('backup.ver.lockFor', { count: d })}</Button>
          ))}
        </div>
      </Dialog>
    </>
  )
}

// ── Activity ──────────────────────────────────────────────────────────────────

function ActivityTab({ plan }: { plan: PlanView }) {
  const { t } = useLanguage()
  const runs = plan.state.runs
  if (!runs.length) return <p className="py-10 text-center text-sm text-content-tertiary">{t('backup.act.empty')}</p>
  return (
    <ul className="divide-y divide-[var(--hairline)] rounded-xl border border-line bg-surface">
      {runs.map((r) => (
        <li key={r.id} className="px-4 py-3"><RunSummary run={r} detailed /></li>
      ))}
    </ul>
  )
}

// ── Settings ──────────────────────────────────────────────────────────────────

function SettingsTab({ plan, onDeleted, actions }: { plan: PlanView; onDeleted: () => void; actions: ReturnType<typeof usePlanActions> }) {
  const { t } = useLanguage()
  const fmt = useFormat()
  const { showToast } = useToast()
  const c = plan.config!
  const initial = useMemo<PlanDraft>(() => ({
    name: c.name,
    schedule: { ...c.schedule },
    retention: { ...c.retention },
    guard: c.guard,
    verifyAfterRun: c.verifyAfterRun,
    skipSystemFiles: c.skipSystemFiles,
    excludesText: c.excludes.join('\n'),
    maxFileMB: c.maxFileMB,
    lockDays: plan.wire.lock_days,
    paused: c.paused,
  }), [c, plan.wire.lock_days])
  const [draft, setDraft] = useState<PlanDraft>(initial)
  const [saving, setSaving] = useState(false)
  const [message, setMessage] = useState('')
  const [confirmDelete, setConfirmDelete] = useState(false)
  const [deleting, setDeleting] = useState(false)
  const [deleteError, setDeleteError] = useState('')
  useEffect(() => setDraft(initial), [initial])

  const dirty = JSON.stringify(draft) !== JSON.stringify(initial)
  // The server refuses to delete a plan with locked versions; say so up front
  // rather than offering a button that can only fail.
  const locked = plan.wire.locked_count > 0 && !!plan.wire.locked_until

  const save = async () => {
    setSaving(true)
    setMessage('')
    try {
      await backupStore.updateConfig(plan.id, {
        name: draft.name.trim() || c.name,
        schedule: draft.schedule,
        retention: draft.retention,
        guard: draft.guard,
        verifyAfterRun: draft.verifyAfterRun,
        skipSystemFiles: draft.skipSystemFiles,
        excludes: draftExcludes(draft),
        maxFileMB: draft.maxFileMB,
        paused: draft.paused,
      })
      if (draft.lockDays !== plan.wire.lock_days) await backupStore.setLockDays(plan.id, draft.lockDays)
      setMessage(t('backup.set.saved'))
    } catch (err) {
      setMessage(err instanceof PlanChangedError ? t('backup.set.changedElsewhere') : t('backup.error.generic', { message: (err as Error)?.message ?? '' }))
    } finally {
      setSaving(false)
    }
  }

  const remove = async () => {
    setDeleting(true)
    setDeleteError('')
    try {
      const freed = await backupStore.deletePlan(plan.id)
      showToast(t('backup.set.deleted', { size: formatBytes(freed) }))
      onDeleted()
    } catch (err) {
      setDeleteError(err instanceof BackupLockedError
        ? t('backup.set.deleteLocked', { date: err.lockedUntil ? fmt.date(err.lockedUntil) : '' })
        : t('backup.error.generic', { message: (err as Error)?.message ?? '' }))
    } finally {
      setDeleting(false)
    }
  }

  return (
    <div className="max-w-2xl space-y-8">
      <section className="space-y-3">
        <Input label={t('backup.set.name')} value={draft.name} maxLength={80} onChange={(e) => setDraft({ ...draft, name: e.target.value })} />
        <div>
          <span className="mb-1.5 block text-xs font-medium text-content-secondary">{t('backup.set.folder')}</span>
          <div className="flex flex-wrap items-center justify-between gap-3 rounded-md border border-line bg-surface-elevated px-3 py-2">
            <span className="min-w-0 truncate text-sm text-content">{t('backup.set.folderOnDevice', { folder: c.folderName, device: c.deviceLabel })}</span>
            {canKeepFolders() && (
              <Button size="sm" variant="ghost" onClick={() => void actions.chooseFolder(plan)}>
                {plan.onThisDevice ? t('backup.set.changeFolder') : t('backup.fix.useHere')}
              </Button>
            )}
          </div>
          {!plan.onThisDevice && <p className="mt-1.5 text-xs text-content-tertiary">{t('backup.set.moveHint', { device: c.deviceLabel })}</p>}
        </div>
      </section>

      <ScheduleFields draft={draft} onChange={setDraft} />
      {draft.schedule.kind !== 'manual' && (
        <Toggle checked={draft.paused} onChange={(paused) => setDraft({ ...draft, paused })} label={t('backup.set.paused')} />
      )}
      <HistoryFields draft={draft} onChange={setDraft} />
      <ProtectionFields draft={draft} onChange={setDraft} />
      <ExcludeFields draft={draft} onChange={setDraft} />

      <div className="flex flex-wrap items-center gap-3 border-t border-line-subtle pt-5">
        <Button variant="primary" onClick={save} loading={saving} disabled={!dirty}>{t('backup.set.save')}</Button>
        {message && <span className="text-sm text-content-secondary" role="status">{message}</span>}
      </div>

      <section className="rounded-xl border border-danger-border p-4">
        <h3 className="text-sm font-semibold text-content">{t('backup.set.delete')}</h3>
        <p className="mt-1 text-xs text-content-tertiary">{t('backup.set.deleteHint')}</p>
        {locked && (
          <p className="mt-2 flex items-start gap-1.5 text-xs text-content-secondary">
            <Lock className="mt-px h-3.5 w-3.5 shrink-0" aria-hidden />
            {t('backup.set.deleteLocked', { date: fmt.date(plan.wire.locked_until!) })}
          </p>
        )}
        <Button className="mt-3" size="sm" variant="danger" disabled={locked} leadingIcon={<Trash2 className="h-3.5 w-3.5" />} onClick={() => { setDeleteError(''); setConfirmDelete(true) }}>
          {t('backup.set.delete')}
        </Button>
      </section>

      <Dialog
        open={confirmDelete}
        onClose={() => !deleting && setConfirmDelete(false)}
        dismissOnOverlayClick={false}
        title={t('backup.set.deleteTitle', { name: c.name })}
        footer={
          <>
            <Button variant="ghost" onClick={() => setConfirmDelete(false)} disabled={deleting}>{t('common.cancel')}</Button>
            <Button variant="danger" onClick={remove} loading={deleting}>{t('backup.set.danger')}</Button>
          </>
        }
      >
        <p className="text-sm text-content-secondary">{t('backup.set.deleteBody', { size: formatBytes(plan.wire.stored_bytes) })}</p>
        {deleteError && <p role="alert" className="mt-3 text-sm text-danger">{deleteError}</p>}
      </Dialog>
    </div>
  )
}
