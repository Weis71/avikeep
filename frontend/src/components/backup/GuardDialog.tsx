import { ShieldAlert } from 'lucide-react'
import { Button, Dialog } from '../ui'
import { useLanguage } from '../../context/LanguageContext'
import type { TranslationKey } from '../../i18n'
import type { GuardFinding, GuardReport } from '../../services/backup/types'

const FINDING_KEY: Record<GuardFinding['kind'], TranslationKey> = {
  encrypted: 'backup.guard.encrypted',
  note: 'backup.guard.note',
  extension: 'backup.guard.extension',
  deleted: 'backup.guard.deleted',
  changed: 'backup.guard.changed',
}

/** The findings, one line each with a few example paths. Also used in the activity log. */
export function GuardFindings({ report }: { report: GuardReport }) {
  const { t } = useLanguage()
  return (
    <ul className="space-y-3">
      {report.findings.map((f) => (
        <li key={f.kind} className="rounded-md border border-danger-border bg-danger-soft p-3">
          <p className="text-sm font-medium text-content">
            {t(FINDING_KEY[f.kind], {
              count: f.count,
              share: report.previousFiles ? Math.round((f.count / report.previousFiles) * 100) : 0,
            })}
          </p>
          {f.examples.length > 0 && (
            <p className="mt-1.5 break-all font-mono text-2xs leading-relaxed text-content-secondary">
              <span className="font-sans text-content-tertiary">{t('backup.guard.examples')}: </span>
              {f.examples.join(' · ')}
            </p>
          )}
        </li>
      ))}
    </ul>
  )
}

/**
 * Shown when the ransomware guard stopped a run. Discarding is the safe choice
 * and the primary button. Closing the dialog decides nothing: the run stays
 * paused (and keeps nothing) until the person comes back to it, so they can
 * look at their files first.
 */
export default function GuardDialog({ open, planName, report, onDecide, onClose }: {
  open: boolean
  planName: string
  report: GuardReport | null
  onDecide: (decision: 'keep' | 'discard') => void
  onClose: () => void
}) {
  const { t } = useLanguage()
  return (
    <Dialog
      open={open && !!report}
      onClose={onClose}
      dismissOnOverlayClick={false}
      size="lg"
      title={
        <span className="flex items-center gap-2.5">
          <ShieldAlert className="h-5 w-5 shrink-0 text-danger" aria-hidden />
          {t('backup.guard.title')}
        </span>
      }
      description={planName}
      footer={
        <div className="flex w-full flex-col-reverse gap-2 sm:flex-row sm:justify-between">
          <Button variant="ghost" onClick={() => onDecide('keep')}>{t('backup.guard.keep')}</Button>
          <Button variant="primary" onClick={() => onDecide('discard')}>{t('backup.guard.discard')}</Button>
        </div>
      }
    >
      {report && (
        <div className="space-y-4">
          <p className="text-sm leading-relaxed text-content-secondary">{t('backup.guard.body')}</p>
          <GuardFindings report={report} />
          <p className="text-xs leading-relaxed text-content-tertiary">{t('backup.guard.advice')}</p>
        </div>
      )}
    </Dialog>
  )
}
