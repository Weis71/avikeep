import { useEffect, useState } from 'react'
import { RotateCcw, X } from 'lucide-react'
import { workspaceApi } from '../../api'
import { useLanguage } from '../../context/LanguageContext'
import { useFormat } from '../../context/PreferencesContext'
import { useAnswer } from '../../hooks/useAnswer'
import { formatBytes } from '../../utils/format'
import { Button, EmptyState, IconButton, SkeletonRow } from '../ui'
import TryAgain from '../files/TryAgain'
import { IconVersionHistory } from './icons'
import type { Library } from './library'
import type { Saving } from './saving'
import { workspaceErrorText } from './workspaceError'

/**
 * Earlier texts of the open document, for whoever made it. The server keeps one
 * every few minutes of writing, and the last fifteen. Putting one back keeps the
 * text it replaces, so that this can be taken back as well.
 */
export default function VersionHistoryPanel({ documentId, library, saving, onClose }: {
  documentId: string
  library: Library
  saving: Saving
  onClose: () => void
}) {
  const { t } = useLanguage()
  const fmt = useFormat()
  const { data, error, busy, reload } = useAnswer(`versions ${documentId}`, () => workspaceApi.versions(documentId))
  const [restoring, setRestoring] = useState<number | null>(null)
  const [problem, setProblem] = useState('')

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape' && !e.defaultPrevented) onClose() }
    document.addEventListener('keydown', onKey)
    return () => document.removeEventListener('keydown', onKey)
  }, [onClose])

  const restore = async (version: number) => {
    setRestoring(version)
    setProblem('')
    try {
      await saving.restore(await library.readVersion(documentId, version))
      reload()
    } catch (err) {
      setProblem(workspaceErrorText(err, t))
    } finally {
      setRestoring(null)
    }
  }

  return (
    <aside
      role="dialog"
      aria-label={t('workspace.versionHistory')}
      data-testid="versions"
      className="absolute inset-y-0 right-0 z-30 flex w-full flex-col border-l border-line bg-surface shadow-lg sm:w-[340px]"
    >
      <header className="flex h-12 shrink-0 items-center gap-2 border-b border-line px-3">
        <IconVersionHistory className="h-4 w-4 text-content-tertiary" aria-hidden="true" />
        <h2 className="flex-1 text-sm font-semibold text-content">{t('workspace.versionHistory')}</h2>
        <IconButton size="sm" variant="ghost" label={t('common.close')} onClick={onClose}><X className="h-4 w-4" /></IconButton>
      </header>
      {problem && <p role="alert" className="shrink-0 border-b border-line px-3 py-2 text-xs text-danger">{problem}</p>}
      <div className="min-h-0 flex-1 overflow-auto">
        {!data ? (error ? <TryAgain error={error} onRetry={reload} loading={busy} /> : <SkeletonRow count={4} />)
          : data.versions.length === 0 ? (
            <EmptyState size="sm" icon={<IconVersionHistory className="h-4 w-4" />} title={t('workspace.versionsEmpty')} description={t('workspace.versionsEmptyHint')} />
          ) : (
            <ul className="divide-y divide-line-subtle">
              {data.versions.map((v) => (
                <li key={v.id} data-version={v.revision} className="flex items-center gap-2 px-3 py-2.5">
                  <div className="min-w-0 flex-1">
                    <p className="truncate text-xs font-medium text-content">{fmt.dateTime(v.created_at)}</p>
                    <p className="mt-0.5 text-2xs tabular-nums text-content-tertiary">
                      {t('workspace.versionRevision', { n: v.revision })} · {formatBytes(v.size_bytes)}
                    </p>
                  </div>
                  <Button
                    size="sm"
                    variant="ghost"
                    loading={restoring === v.id}
                    disabled={restoring !== null}
                    leadingIcon={<RotateCcw className="h-3.5 w-3.5" />}
                    onClick={() => void restore(v.id)}
                  >
                    {t('workspace.restore')}
                  </Button>
                </li>
              ))}
            </ul>
          )}
      </div>
      <p className="shrink-0 border-t border-line px-3 py-2 text-2xs text-content-tertiary">{t('workspace.versionsNote')}</p>
    </aside>
  )
}
