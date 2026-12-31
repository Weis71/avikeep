import { CircleCheck, CircleSlash, CircleX, Clock } from 'lucide-react'
import type { LucideIcon } from 'lucide-react'
import { useLanguage } from '../../context/LanguageContext'
import type { ImportSummary } from '../../services/import/types'
import { fileErrorText } from '../../utils/fileError'
import { formatBytes } from '../../utils/format'
import { cn, Notice } from '../ui'

/** The report lists all of them. */
const NAMED_MOST = 100

function Row({ icon: Icon, tone, children }: { icon: LucideIcon; tone: string; children: string }) {
  return (
    <li className="flex items-center gap-2.5 text-sm text-content">
      <Icon className={cn('h-4 w-4 shrink-0', tone)} aria-hidden />
      <span className="num">{children}</span>
    </li>
  )
}

/** How it ended: what came across, what did not, and why. */
export default function DoneStep({ summary }: { summary: ImportSummary }) {
  const { t, currentLanguage } = useLanguage()
  const number = (n: number) => n.toLocaleString(currentLanguage)
  const { failures, skipped, rest, why } = summary
  const notStarted = rest.length - failures.length
  const more = failures.length - NAMED_MOST

  return (
    <div className="space-y-5" data-testid="import-result" data-stopped={summary.stopped}>
      {why && <Notice tone="warning">{fileErrorText(why, t)}</Notice>}

      <ul className="space-y-2.5">
        <Row icon={CircleCheck} tone={summary.stopped === 'done' && failures.length === 0 ? 'text-success' : 'text-content-secondary'}>
          {t('import.done.imported', { count: number(summary.imported), size: formatBytes(summary.importedBytes) })}
        </Row>
        {skipped.length > 0 && <Row icon={CircleSlash} tone="text-content-tertiary">{t('import.done.skipped', { count: number(skipped.length) })}</Row>}
        {failures.length > 0 && <Row icon={CircleX} tone="text-danger">{t('import.done.failed', { count: number(failures.length) })}</Row>}
        {notStarted > 0 && <Row icon={Clock} tone="text-warning">{t('import.done.notStarted', { count: number(notStarted) })}</Row>}
      </ul>

      {failures.length > 0 && (
        <section>
          <h3 className="eyebrow mb-2">{t('import.done.failures')}</h3>
          <ul className="max-h-44 space-y-2 overflow-y-auto rounded-lg border border-line bg-surface-elevated p-3">
            {failures.slice(0, NAMED_MOST).map(({ file, why: reason }) => (
              <li key={file.entry.id} className="text-xs">
                <span className="block break-all text-content">{[...file.path, file.name].join('/')}</span>
                <span className="block break-words text-content-tertiary">{fileErrorText(reason, t)}</span>
              </li>
            ))}
            {more > 0 && <li className="text-xs text-content-tertiary">{t('import.done.moreFailures', { count: number(more) })}</li>}
          </ul>
        </section>
      )}
    </div>
  )
}
