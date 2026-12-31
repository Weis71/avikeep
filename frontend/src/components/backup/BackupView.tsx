import { useMemo, useState } from 'react'
import { Info, KeyRound, Lock, Plus, RefreshCw, ScanEye, ShieldAlert, ShieldCheck } from 'lucide-react'
import { Button, IconButton, PageBody, PageHeader, SectionLabel, Spinner, cn } from '../ui'
import { useLanguage } from '../../context/LanguageContext'
import { useFormat } from '../../context/PreferencesContext'
import { backupStore, type PlanView } from '../../services/backup/store'
import type { HealthKind } from '../../services/backup/health'
import { BackupIcon } from '../icons/AppIcons'
import PlanCard from './PlanCard'
import PlanDetail from './PlanDetail'
import PlanWizard from './PlanWizard'
import { formatBytes, useBackupState } from './useBackup'
import { usePlanActions } from './usePlanActions'

const ATTENTION: HealthKind[] = ['guard', 'access', 'folder', 'failed', 'verify', 'overdue', 'unreadable']

function latestSaved(plan: PlanView): { files: number; bytes: number } | undefined {
  const r = plan.state.runs.find((x) => x.status === 'success' && x.snapshotId && x.files !== undefined)
  return r ? { files: r.files ?? 0, bytes: r.bytes ?? 0 } : undefined
}

export default function BackupView() {
  const { t, currentLanguage } = useLanguage()
  const fmt = useFormat()
  const state = useBackupState()
  const [openPlan, setOpenPlan] = useState<string | null>(null)
  const [wizard, setWizard] = useState(false)
  const [refreshing, setRefreshing] = useState(false)
  const actions = usePlanActions()

  const stats = useMemo(() => {
    const attention = state.plans.filter((p) => ATTENTION.includes(p.health)).length
    const last = Math.max(0, ...state.plans.map((p) => p.lastSnapshotAt ?? 0))
    let files = 0
    let bytes = 0
    for (const p of state.plans) {
      const l = latestSaved(p)
      if (l) { files += l.files; bytes += l.bytes }
    }
    return { attention, last, files, bytes }
  }, [state.plans])

  if (openPlan && state.plans.some((p) => p.id === openPlan)) {
    return <PlanDetail planId={openPlan} onBack={() => setOpenPlan(null)} />
  }

  const refresh = async () => {
    setRefreshing(true)
    await backupStore.refresh()
    setRefreshing(false)
  }

  return (
    <div className="flex-1 overflow-auto [scrollbar-gutter:stable]">
      {actions.input}
      <PageHeader
        eyebrow={t('rail.backup')}
        title={t('backup.title')}
        description={t('backup.subtitle')}
        actions={
          <>
            <IconButton label={t('backup.refresh')} onClick={() => void refresh()}>
              <RefreshCw className={cn('h-4 w-4', refreshing && 'animate-spin')} />
            </IconButton>
            <Button variant="primary" leadingIcon={<Plus className="h-4 w-4" />} onClick={() => setWizard(true)}>{t('backup.new')}</Button>
          </>
        }
      />
      <PageBody className="space-y-6">
        {!state.canKeepFolders && (
          <div className="flex items-start gap-3 rounded-lg border border-info-border bg-info-soft px-4 py-3">
            <Info className="mt-0.5 h-4 w-4 shrink-0 text-info" aria-hidden />
            <div>
              <p className="text-sm font-medium text-content">{t('backup.unsupported.title')}</p>
              <p className="mt-0.5 text-sm text-content-secondary">{t('backup.unsupported.body')}</p>
            </div>
          </div>
        )}

        {(state.status === 'idle' || state.status === 'loading') && (
          <div className="flex items-center gap-2 py-16 text-sm text-content-tertiary justify-center"><Spinner /> {t('backup.loading')}</div>
        )}
        {state.status === 'error' && (
          <div className="flex flex-col items-center gap-3 py-16 text-center">
            <p className="text-sm text-danger">{t('backup.loadError')}</p>
            <Button variant="secondary" onClick={() => void refresh()}>{t('common.retry')}</Button>
          </div>
        )}

        {state.status === 'ready' && state.plans.length === 0 && <Welcome onCreate={() => setWizard(true)} />}

        {state.status === 'ready' && state.plans.length > 0 && (
          <>
            <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
              <Stat
                label={t('backup.stat.protection')}
                value={stats.attention ? t('backup.stat.attention', { count: stats.attention }) : t('backup.stat.allHealthy')}
                tone={stats.attention ? 'warning' : 'success'}
                icon={stats.attention ? ShieldAlert : ShieldCheck}
              />
              <Stat label={t('backup.stat.lastBackup')} value={stats.last ? fmt.relative(stats.last) : t('backup.stat.never')} />
              <Stat label={t('backup.stat.protected')} value={stats.files ? t('backup.stat.protectedValue', { files: stats.files.toLocaleString(currentLanguage), size: formatBytes(stats.bytes) }) : '—'} />
              <Stat label={t('backup.stat.stored')} value={formatBytes(state.storedBytes)} hint={t('backup.stat.storedHint')} />
            </div>

            <section>
              <SectionLabel count={state.plans.length}>{t('backup.plans')}</SectionLabel>
              <div className="grid grid-cols-1 gap-3 xl:grid-cols-2">
                {state.plans.map((p) => (
                  <PlanCard
                    key={p.id}
                    plan={p}
                    run={state.runs[p.id]}
                    latest={latestSaved(p)}
                    onOpen={() => setOpenPlan(p.id)}
                    onRunNow={() => void actions.runNow(p)}
                    onFix={() => void (p.health === 'access' ? actions.allowAccess(p) : actions.chooseFolder(p))}
                    onReview={() => backupStore.openGuard(p.id)}
                  />
                ))}
              </div>
            </section>
          </>
        )}
      </PageBody>
      <PlanWizard open={wizard} onClose={() => setWizard(false)} onCreated={(id) => { setWizard(false); setOpenPlan(id) }} />
    </div>
  )
}

function Stat({ label, value, hint, tone, icon: Icon }: {
  label: string
  value: string
  hint?: string
  tone?: 'success' | 'warning'
  icon?: typeof ShieldCheck
}) {
  return (
    <div className="rounded-xl border border-line bg-surface p-4">
      <p className="text-2xs uppercase tracking-wide text-content-tertiary">{label}</p>
      <p className={cn('mt-1.5 flex items-center gap-1.5 truncate text-base font-semibold', tone === 'warning' ? 'text-warning' : tone === 'success' ? 'text-success' : 'text-content')}>
        {Icon && <Icon className="h-4 w-4 shrink-0" aria-hidden />}
        <span className="truncate">{value}</span>
      </p>
      {hint && <p className="mt-0.5 truncate text-xs text-content-tertiary">{hint}</p>}
    </div>
  )
}

/** First visit: what AVIkeep Backup does, and why it is different. */
function Welcome({ onCreate }: { onCreate: () => void }) {
  const { t } = useLanguage()
  const points = [
    { icon: KeyRound, title: t('backup.why.e2ee.title'), body: t('backup.why.e2ee.body') },
    { icon: ShieldAlert, title: t('backup.why.guard.title'), body: t('backup.why.guard.body') },
    { icon: Lock, title: t('backup.why.lock.title'), body: t('backup.why.lock.body') },
    { icon: ScanEye, title: t('backup.why.verify.title'), body: t('backup.why.verify.body') },
  ]
  return (
    <div className="rounded-2xl border border-line bg-surface p-6 sm:p-8">
      <div className="flex flex-col items-start gap-4 sm:flex-row sm:items-center sm:justify-between">
        <div className="flex items-start gap-4">
          <span className="grid h-12 w-12 shrink-0 place-items-center rounded-xl bg-[color:var(--btn-primary-bg)] text-[color:var(--btn-primary-fg)]">
            <BackupIcon className="h-6 w-6" />
          </span>
          <div>
            <h2 className="text-lg font-semibold text-content">{t('backup.empty.title')}</h2>
            <p className="mt-1 max-w-xl text-sm text-content-secondary">{t('backup.empty.body')}</p>
          </div>
        </div>
        <Button variant="primary" leadingIcon={<Plus className="h-4 w-4" />} onClick={onCreate}>{t('backup.empty.cta')}</Button>
      </div>
      <div className="mt-6 grid grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-4">
        {points.map((p) => (
          <div key={p.title} className="rounded-xl border border-line-subtle bg-surface-elevated p-4">
            <p.icon className="h-5 w-5 text-content-secondary" aria-hidden />
            <h3 className="mt-3 text-sm font-semibold text-content">{p.title}</h3>
            <p className="mt-1 text-xs leading-relaxed text-content-tertiary">{p.body}</p>
          </div>
        ))}
      </div>
    </div>
  )
}
