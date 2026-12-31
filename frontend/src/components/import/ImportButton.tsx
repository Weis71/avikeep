import { CircleCheck, CloudDownload, TriangleAlert } from 'lucide-react'
import { useLanguage } from '../../context/LanguageContext'
import { useImportState } from '../../hooks/useImportState'
import { formatBytes } from '../../utils/format'
import { cn } from '../ui/cn'
import { END_TITLE, handledFiles, importPercent } from './format'

/** Opens the import. While one runs, it says how far it is, and at the end how it
 *  went, for whoever closed its window meanwhile. */
export default function ImportButton({ onClick }: { onClick: () => void }) {
  const { t } = useLanguage()
  const s = useImportState()
  const running = s.phase === 'running'
  const percent = importPercent(s)

  let Icon = CloudDownload
  let tone = 'text-content-secondary group-hover:text-content'
  let title = t('import.button')
  let hint = t('import.button.hint')
  if (running) {
    title = t('import.button.running', { percent })
    hint = t('import.progress.files', { done: handledFiles(s), total: s.plan?.files.length ?? 0 })
  } else if (s.summary) {
    const { stopped, failures, imported, importedBytes } = s.summary
    const clean = stopped === 'done' && failures.length === 0
    Icon = clean ? CircleCheck : TriangleAlert
    tone = clean ? 'text-success' : 'text-warning'
    title = t(END_TITLE[stopped])
    hint = failures.length > 0
      ? t('import.done.failed', { count: failures.length })
      : t('import.done.imported', { count: imported, size: formatBytes(importedBytes) })
  }

  return (
    <button
      id="import-btn"
      type="button"
      onClick={onClick}
      className="group w-full rounded-xl border border-line bg-surface p-3 text-left transition-colors duration-fast ease-out [box-shadow:var(--surface-highlight)] hover:border-line-strong hover:bg-surface-hover"
    >
      <span className="flex items-center gap-2.5">
        <span className="grid h-8 w-8 shrink-0 place-items-center rounded-lg bg-surface-elevated">
          <Icon className={cn('h-4 w-4 transition-colors duration-fast', tone)} aria-hidden />
        </span>
        <span className="min-w-0 flex-1">
          <span className="block truncate text-sm font-medium text-content">{title}</span>
          <span className="num block truncate text-xs text-content-tertiary">{hint}</span>
        </span>
      </span>
      {running && (
        <span aria-hidden className="mt-2.5 block h-1 overflow-hidden rounded-full bg-surface-elevated">
          <span className="block h-full rounded-full bg-[color:var(--inverse-bg)] transition-[width] duration-slow ease-out" style={{ width: `${percent}%` }} />
        </span>
      )}
    </button>
  )
}
