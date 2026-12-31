import { Button } from '../ui'
import { useLanguage } from '../../context/LanguageContext'
import { backupStore, type ActiveRun } from '../../services/backup/store'
import { formatBytes, useBackupState } from './useBackup'

/** A running backup: what it is doing, how far it got, and a way to stop it. */
export default function RunProgress({ run, compact = false }: { run: ActiveRun; compact?: boolean }) {
  const { t } = useLanguage()
  const { rateLimitedUntil } = useBackupState()
  const p = run.progress
  let text: string
  switch (p.phase) {
    case 'scanning': text = t('backup.phase.scanning', { count: p.scanned }); break
    case 'uploading': text = t('backup.phase.uploading', { done: p.filesDone, total: p.filesTotal }); break
    case 'guard': text = t('backup.phase.guard'); break
    case 'saving': text = t('backup.phase.saving'); break
    case 'cleaning': text = t('backup.phase.cleaning'); break
    case 'verifying': text = t('backup.phase.verifying'); break
    default: text = t('backup.phase.preparing')
  }
  const determinate = p.phase === 'uploading' && p.bytesTotal > 0
  const pct = determinate ? Math.min(100, (p.bytesDone / p.bytesTotal) * 100) : 0
  const waiting = rateLimitedUntil > Date.now()

  return (
    <div className="space-y-2" aria-live="polite">
      <div className="flex items-center justify-between gap-3">
        <p className="min-w-0 truncate text-sm text-content">{text}</p>
        {!compact && p.phase !== 'guard' && (
          <Button size="sm" variant="ghost" onClick={() => backupStore.stop(run.planId)} disabled={run.stopping}>
            {run.stopping ? t('backup.stopping') : t('backup.stop')}
          </Button>
        )}
      </div>
      <div
        className="h-1.5 overflow-hidden rounded-full bg-surface-elevated"
        role="progressbar"
        aria-label={text}
        aria-valuemin={0}
        aria-valuemax={100}
        aria-valuenow={determinate ? Math.round(pct) : undefined}
      >
        {determinate
          ? <div className="h-full rounded-full bg-[color:var(--btn-primary-bg)] transition-[width] duration-base" style={{ width: `${pct}%` }} />
          : <div className="h-full w-1/3 animate-pulse rounded-full bg-[color:var(--btn-primary-bg)] opacity-60" />}
      </div>
      <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1 text-xs text-content-tertiary">
        <span className="min-w-0 truncate font-mono">{p.currentPath}</span>
        {p.uploadedBytes > 0 && <span className="num shrink-0">{t('backup.progress.uploaded', { size: formatBytes(p.uploadedBytes) })}</span>}
      </div>
      {waiting && <p className="text-xs text-warning">{t('backup.progress.waiting')}</p>}
    </div>
  )
}
