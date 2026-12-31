import { useEffect, useRef, useState, type ReactNode } from 'react'
import { useNavigate } from 'react-router-dom'
import { Download, FolderOpen, RotateCcw } from 'lucide-react'
import { useAuth } from '../../context/AuthContext'
import { useLanguage } from '../../context/LanguageContext'
import { useFormat } from '../../context/PreferencesContext'
import { useToast } from '../../context/ToastContext'
import { useImportState } from '../../hooks/useImportState'
import { buildReport } from '../../services/import/report'
import { importStore } from '../../services/import/store'
import type { ImportSummary, SkipReason } from '../../services/import/types'
import type { Target } from '../../services/transfers'
import { fileErrorText } from '../../utils/fileError'
import { formatBytes } from '../../utils/format'
import { folderPath } from '../../utils/places'
import { saveTextFile } from '../../utils/saveTextFile'
import { Button, Dialog, Spinner } from '../ui'
import DoneStep from './DoneStep'
import { END_TITLE, SKIP_TEXT } from './format'
import ProgressStep from './ProgressStep'
import ReviewStep from './ReviewStep'
import SourceStep from './SourceStep'

/**
 * The window of the import (services/import/store.ts), which goes on without it.
 * Closing it while files are being sent changes nothing; opening it again shows
 * how far it is. What had not begun is dropped.
 */
export default function ImportWizard({ open, onClose, destination, freeBytes }: {
  open: boolean
  onClose: () => void
  /** The folder the person is looking at. */
  destination: Target
  /** Room that is left there; null: no limit. */
  freeBytes: number | null
}) {
  const { t } = useLanguage()
  const { me } = useAuth()
  const fmt = useFormat()
  const { showToast } = useToast()
  const navigate = useNavigate()
  const state = useImportState()
  const { phase, summary, plan } = state
  const [asking, setAsking] = useState(false)
  useEffect(() => setAsking(false), [phase])

  // Known when an import ends, which may be long after this was drawn.
  const seen = useRef(open)
  useEffect(() => { seen.current = open; return () => { seen.current = false } }, [open])

  const close = () => {
    if (phase !== 'running') importStore.reset()
    onClose()
  }

  const scan = { target: destination, largest: me!.company.max_file_bytes, unnamed: t('import.unnamed') }
  const onFinished = (s: ImportSummary) => {
    if (seen.current) return // the window says it
    const done = s.stopped === 'done'
    showToast(t(done ? 'import.toast.finished' : 'import.toast.stopped', { count: s.imported }), done && s.failures.length === 0 ? 'success' : 'info')
  }

  const saveReport = (s: ImportSummary) => {
    const now = new Date()
    saveTextFile(`avikeep-import-${now.toISOString().slice(0, 10)}.txt`, buildReport({
      source: state.label, when: fmt.dateTime(now), result: t(END_TITLE[s.stopped]), summary: s, bytes: formatBytes, why: (r) => fileErrorText(r, t),
    }, {
      title: t('import.report.title'),
      source: t('import.report.source'),
      date: t('import.report.date'),
      result: t('import.report.result'),
      imported: t('import.report.imported'),
      skipped: t('import.report.skipped'),
      failed: t('import.report.failed'),
      notStarted: t('import.report.notStarted'),
      reasons: Object.fromEntries((Object.keys(SKIP_TEXT) as SkipReason[]).map((r) => [r, t(SKIP_TEXT[r])])) as Record<SkipReason, string>,
    }))
  }

  let title = t('import.title')
  let description: string | undefined
  let body: ReactNode
  let footer: ReactNode

  if (phase === 'running') {
    body = <ProgressStep state={state} />
    footer = asking ? (
      <>
        <p className="mr-auto text-sm text-content-secondary">{t('import.cancel.confirm')}</p>
        <Button variant="ghost" onClick={() => setAsking(false)}>{t('import.keepWorking')}</Button>
        <Button id="import-stop-confirm" variant="danger" onClick={() => importStore.cancel()}>{t('import.stop')}</Button>
      </>
    ) : (
      <Button id="import-cancel" onClick={() => setAsking(true)}>{t('import.cancel')}</Button>
    )
  } else if (phase === 'done' && summary) {
    title = t(END_TITLE[summary.stopped])
    body = <DoneStep summary={summary} />
    const somethingThere = summary.imported > 0 || summary.rootFolder !== null
    footer = (
      <>
        <Button variant="ghost" onClick={() => saveReport(summary)} leadingIcon={<Download className="h-4 w-4" />} className="mr-auto">{t('import.done.report')}</Button>
        <Button onClick={() => importStore.reset()}>{t('import.done.another')}</Button>
        {summary.rest.length + summary.restFolders.length > 0 && (
          <Button id="import-retry" onClick={() => { void importStore.importRest({ onFinished }) }} leadingIcon={<RotateCcw className="h-4 w-4" />}>{t('import.done.rest')}</Button>
        )}
        {somethingThere ? (
          <Button
            id="import-open-folder" variant="primary" leadingIcon={<FolderOpen className="h-4 w-4" />}
            onClick={() => { navigate(folderPath(state.target.space, summary.rootFolder?.id ?? state.target.folder)); close() }}
          >
            {t('import.done.openFolder')}
          </Button>
        ) : (
          <Button id="import-close" variant="primary" onClick={close}>{t('import.done.close')}</Button>
        )}
      </>
    )
  } else if (phase === 'scanning') {
    body = (
      <div className="flex items-center gap-3 py-10 text-sm text-content-secondary" role="status">
        <Spinner size="sm" label={null} />
        {t('import.scanning', { name: state.label })}
      </div>
    )
  } else if (phase === 'review' && plan) {
    title = t('import.review.title')
    body = <ReviewStep state={state} freeBytes={freeBytes} />
    footer = (
      <>
        <Button variant="ghost" onClick={() => importStore.reset()}>{t('import.back')}</Button>
        <Button id="import-start" variant="primary" onClick={() => { void importStore.start({ onFinished }) }} disabled={plan.files.length + plan.folders.length === 0}>{t('import.start')}</Button>
      </>
    )
  } else {
    description = t('import.subtitle')
    body = (
      <SourceStep
        error={state.scanError}
        onFolder={(name, load) => { void importStore.scanFolder(name, load, scan) }}
        onZip={(file) => { void importStore.scanZip(file, scan) }}
      />
    )
  }

  return (
    <Dialog
      open={open}
      onClose={close}
      title={title}
      description={description}
      size="xl"
      // A click beside it throws nothing away that took time to read.
      dismissOnOverlayClick={phase === 'idle'}
      footer={footer}
    >
      {body}
    </Dialog>
  )
}
