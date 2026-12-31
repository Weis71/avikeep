import { useState } from 'react'
import { Download, FileArchive, FolderInput, ShieldCheck } from 'lucide-react'
import { Button, Dialog, cn } from '../ui'
import { useLanguage } from '../../context/LanguageContext'
import { useFormat } from '../../context/PreferencesContext'
import { backupStore } from '../../services/backup/store'
import { canKeepFolders, downloadSink, folderSink, pickFolder, zipSink } from '../../services/backup/local'
import type { Manifest, ManifestFile } from '../../services/backup/types'
import { formatBytes, useBackupState } from './useBackup'

export interface RestoreRequest {
  planId: string
  planName: string
  snapshotId: string
  createdAt: number
  manifest: Manifest
  files: ManifestFile[]
  dirs?: string[]
  /** Restore a sub-folder as the root of the target. */
  stripPrefix?: string
}

type Target = 'folder' | 'zip' | 'download'

/** File and folder names cannot contain these on Windows; dates often do ("30/11/2026"). */
function safeName(s: string): string {
  return s.replace(/[\\/:*?"<>|]+/g, '-').replace(/\s+/g, ' ').trim().slice(0, 120) || 'AVIkeep'
}

export default function RestoreDialog({ request, onClose }: { request: RestoreRequest | null; onClose: () => void }) {
  const { t } = useLanguage()
  const fmt = useFormat()
  const { task } = useBackupState()
  const [error, setError] = useState('')
  const [started, setStarted] = useState(false)
  const single = request?.files.length === 1
  const [target, setTarget] = useState<Target>(canKeepFolders() ? 'folder' : 'zip')
  const effective: Target = single && target === 'zip' ? 'download' : target

  const running = started && task?.kind === 'restore' && !task.finished
  const finished = started && task?.kind === 'restore' && task.finished

  const close = () => {
    if (running) return
    backupStore.clearTask()
    setStarted(false)
    setError('')
    onClose()
  }

  const start = async () => {
    if (!request) return
    setError('')
    const date = safeName(fmt.date(request.createdAt))
    try {
      // Pickers need the click's user activation: open them before anything slow.
      let sink
      let label: string
      if (effective === 'folder') {
        const parent = await pickFolder('readwrite')
        const made = await folderSink(parent, safeName(t('backup.rd.folderName', { date })))
        sink = made.sink
        label = `${parent.name}/${made.name}`
      } else if (effective === 'zip') {
        const total = request.files.reduce((n, f) => n + f.s, 0)
        const name = `${safeName(request.planName)} ${date}.zip`
        sink = await zipSink(name, total > 3.5 * 1024 ** 3)
        label = name
      } else {
        sink = downloadSink()
        label = request.files[0].p.slice(request.files[0].p.lastIndexOf('/') + 1)
      }
      setStarted(true)
      await backupStore.restore(request.planId, request.snapshotId, request.manifest, request.files, sink, label, {
        dirs: effective === 'download' ? undefined : request.dirs,
        stripPrefix: request.stripPrefix,
      })
    } catch (err) {
      if ((err as Error)?.name === 'AbortError' && !started) return // the picker was dismissed
      setError(t('backup.error.generic', { message: (err as Error)?.message ?? '' }))
    }
  }

  const total = request?.files.reduce((n, f) => n + f.s, 0) ?? 0
  const options: { id: Target; icon: typeof Download; title: string; hint: string; show: boolean }[] = [
    { id: 'folder', icon: FolderInput, title: t('backup.rd.toFolder'), hint: t('backup.rd.toFolderHint'), show: canKeepFolders() },
    { id: 'zip', icon: FileArchive, title: t('backup.rd.toZip'), hint: t('backup.rd.toZipHint'), show: !single },
    { id: 'download', icon: Download, title: t('backup.rd.download'), hint: '', show: single },
  ]

  return (
    <Dialog
      open={!!request}
      onClose={close}
      dismissOnOverlayClick={!running}
      title={t('backup.rd.title', { count: request?.files.length ?? 0 })}
      description={request ? `${request.planName} · ${fmt.dateTime(request.createdAt)} · ${formatBytes(total)}` : undefined}
      footer={
        finished || error ? (
          <Button variant="primary" onClick={close}>{t('backup.rd.close')}</Button>
        ) : running ? (
          <Button variant="ghost" onClick={() => backupStore.stopTask()}>{t('backup.stop')}</Button>
        ) : (
          <>
            <Button variant="ghost" onClick={close}>{t('common.cancel')}</Button>
            <Button variant="primary" onClick={start}>{t('backup.rd.start')}</Button>
          </>
        )
      }
    >
      {!started && !error && (
        <div role="radiogroup" aria-label={t('backup.rd.start')} className="space-y-2">
          {options.filter((o) => o.show).map((o) => {
            const on = effective === o.id
            return (
              <button
                key={o.id}
                type="button"
                role="radio"
                aria-checked={on}
                onClick={() => setTarget(o.id)}
                className={cn(
                  'flex w-full items-start gap-3 rounded-lg border p-3 text-left transition-colors duration-fast',
                  on ? 'border-[color:var(--sel-border)] bg-[color:var(--sel-bg)]' : 'border-line bg-surface-elevated hover:border-line-strong',
                )}
              >
                <o.icon className={cn('mt-0.5 h-5 w-5 shrink-0', on ? 'text-[color:var(--sel-fg)]' : 'text-content-tertiary')} aria-hidden />
                <span className="min-w-0">
                  <span className="block text-sm font-medium text-content">{o.title}</span>
                  {o.hint && <span className="mt-0.5 block text-xs text-content-tertiary">{o.hint}</span>}
                </span>
              </button>
            )
          })}
          <p className="flex items-center gap-2 pt-2 text-xs text-content-tertiary">
            <ShieldCheck className="h-4 w-4 shrink-0" aria-hidden />
            {t('backup.rd.integrity')}
          </p>
        </div>
      )}

      {running && task && (
        <div className="space-y-3" aria-live="polite">
          <p className="text-sm text-content">{t('backup.rd.progress', { done: formatBytes(task.done), total: formatBytes(task.total) })}</p>
          <div className="h-1.5 overflow-hidden rounded-full bg-surface-elevated" role="progressbar" aria-valuemin={0} aria-valuemax={100} aria-valuenow={task.total ? Math.round((task.done / task.total) * 100) : 0}>
            <div className="h-full rounded-full bg-[color:var(--btn-primary-bg)] transition-[width] duration-base" style={{ width: `${task.total ? Math.min(100, (task.done / task.total) * 100) : 0}%` }} />
          </div>
          {task.currentPath && <p className="truncate font-mono text-2xs text-content-tertiary">{task.currentPath}</p>}
        </div>
      )}

      {finished && task?.restore && (
        <div className="space-y-3" aria-live="polite">
          <p className="text-sm text-content">
            {t('backup.rd.done', { count: task.restore.files, size: formatBytes(task.restore.bytes), target: task.restore.target })}
          </p>
          {task.restore.failures.length > 0 && (
            <div className="rounded-md border border-danger-border bg-danger-soft p-3">
              <p className="text-sm font-medium text-content">{t('backup.rd.failures', { count: task.restore.failures.length })}</p>
              <ul className="mt-1.5 max-h-40 space-y-1 overflow-auto font-mono text-2xs text-content-secondary">
                {task.restore.failures.slice(0, 50).map((f) => <li key={f.path}>{f.path} — {f.reason}</li>)}
              </ul>
            </div>
          )}
        </div>
      )}
      {finished && task?.error && task.error !== 'stopped' && <p role="alert" className="text-sm text-danger">{t('backup.error.generic', { message: task.error })}</p>}
      {finished && task?.error === 'stopped' && <p className="text-sm text-content-secondary">{t('backup.rd.stopped')}</p>}
      {error && <p role="alert" className="text-sm text-danger">{error}</p>}
    </Dialog>
  )
}
