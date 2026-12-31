import { useRef, useState } from 'react'
import { Check, FolderOpen } from 'lucide-react'
import { Button, Dialog, Input, cn } from '../ui'
import { useLanguage } from '../../context/LanguageContext'
import { useToast } from '../../context/ToastContext'
import { backupStore } from '../../services/backup/store'
import { canKeepFolders, pickFolder } from '../../services/backup/local'
import { defaultDraft, draftExcludes, ExcludeFields, HistoryFields, ProtectionFields, ScheduleFields, type PlanDraft } from './PlanForm'

interface Props {
  open: boolean
  onClose: () => void
  onCreated: (planId: string) => void
}

type Step = 0 | 1 | 2

export default function PlanWizard({ open, onClose, onCreated }: Props) {
  const { t } = useLanguage()
  const { showToast } = useToast()
  const keep = canKeepFolders()
  const [step, setStep] = useState<Step>(0)
  const [handle, setHandle] = useState<FileSystemDirectoryHandle | null>(null)
  const [picked, setPicked] = useState<File[] | null>(null)
  const [folderName, setFolderName] = useState('')
  const [draft, setDraft] = useState<PlanDraft>(() => {
    const d = defaultDraft()
    if (!keep) d.schedule = { ...d.schedule, kind: 'manual' }
    return d
  })
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const fileInput = useRef<HTMLInputElement>(null)

  const reset = () => {
    setStep(0)
    setHandle(null)
    setPicked(null)
    setFolderName('')
    setDraft(() => {
      const d = defaultDraft()
      if (!keep) d.schedule = { ...d.schedule, kind: 'manual' }
      return d
    })
    setError('')
    setBusy(false)
  }
  const close = () => {
    if (busy) return
    reset()
    onClose()
  }

  const choose = async () => {
    setError('')
    if (!keep) {
      fileInput.current?.click()
      return
    }
    try {
      const h = await pickFolder('read')
      setHandle(h)
      setFolderName(h.name)
      setDraft((d) => ({ ...d, name: d.name || h.name }))
    } catch (err) {
      if ((err as Error)?.name !== 'AbortError') setError(t('backup.error.generic', { message: (err as Error)?.message ?? '' }))
    }
  }

  const onFiles = (list: FileList | null) => {
    const files = list ? Array.from(list) : []
    if (!files.length) return
    const rel = (files[0] as File & { webkitRelativePath?: string }).webkitRelativePath || ''
    const name = rel.split('/')[0] || 'Folder'
    setPicked(files)
    setFolderName(name)
    setDraft((d) => ({ ...d, name: d.name || name }))
  }

  const create = async () => {
    setBusy(true)
    setError('')
    try {
      const id = await backupStore.createPlan({
        config: {
          name: draft.name.trim() || folderName,
          folderName,
          schedule: draft.schedule,
          paused: false,
          retention: draft.retention,
          guard: draft.guard,
          verifyAfterRun: draft.verifyAfterRun,
          skipSystemFiles: draft.skipSystemFiles,
          excludes: draftExcludes(draft),
          maxFileMB: draft.maxFileMB,
        },
        folder: handle,
        lockDays: draft.lockDays,
      })
      showToast(t('backup.wiz.created'))
      void backupStore.runNow(id, picked ?? undefined)
      reset()
      onCreated(id)
    } catch (err) {
      setBusy(false)
      setError(t('backup.error.generic', { message: (err as Error)?.message ?? '' }))
    }
  }

  const steps = [t('backup.wiz.step1'), t('backup.wiz.step2'), t('backup.wiz.step3')]
  const canNext = step === 0 ? !!folderName && draft.name.trim().length > 0 : true

  return (
    <Dialog
      open={open}
      onClose={close}
      title={t('backup.wiz.title')}
      size="lg"
      footer={
        <div className="flex w-full items-center justify-between gap-3">
          <Button variant="ghost" onClick={() => (step === 0 ? close() : setStep((step - 1) as Step))} disabled={busy}>
            {step === 0 ? t('common.cancel') : t('backup.wiz.back')}
          </Button>
          {step < 2 ? (
            <Button variant="primary" onClick={() => setStep((step + 1) as Step)} disabled={!canNext}>{t('backup.wiz.next')}</Button>
          ) : (
            <Button variant="primary" onClick={create} loading={busy}>{busy ? t('backup.wiz.creating') : t('backup.wiz.create')}</Button>
          )}
        </div>
      }
    >
      <ol className="mb-6 flex items-center gap-2" aria-label={t('backup.wiz.title')}>
        {steps.map((label, i) => (
          <li key={label} className="flex min-w-0 items-center gap-2" aria-current={i === step ? 'step' : undefined}>
            <span
              className={cn(
                'grid h-6 w-6 shrink-0 place-items-center rounded-full border text-2xs font-semibold',
                i < step ? 'border-transparent bg-[color:var(--btn-primary-bg)] text-[color:var(--btn-primary-fg)]'
                  : i === step ? 'border-[color:var(--sel-border)] bg-[color:var(--sel-bg)] text-[color:var(--sel-fg)]'
                    : 'border-line text-content-tertiary',
              )}
            >
              {i < step ? <Check className="h-3.5 w-3.5" aria-hidden /> : i + 1}
            </span>
            <span className={cn('truncate text-sm', i === step ? 'font-medium text-content' : 'text-content-tertiary')}>{label}</span>
            {i < steps.length - 1 && <span className="mx-1 h-px w-6 shrink-0 bg-line" aria-hidden />}
          </li>
        ))}
      </ol>

      {step === 0 && (
        <div className="space-y-5">
          <div>
            <h3 className="text-sm font-semibold text-content">{t('backup.wiz.pickTitle')}</h3>
            <p className="mt-1 text-xs text-content-tertiary">{t('backup.wiz.pickHint')}</p>
          </div>
          <button
            type="button"
            onClick={choose}
            className="flex w-full items-center gap-3 rounded-lg border border-dashed border-line-strong bg-surface-elevated px-4 py-5 text-left transition-colors duration-fast hover:border-[var(--color-accent)]"
          >
            <span className="grid h-10 w-10 shrink-0 place-items-center rounded-md bg-[color:var(--btn-primary-bg)] text-[color:var(--btn-primary-fg)]">
              <FolderOpen className="h-5 w-5" aria-hidden />
            </span>
            <span className="min-w-0">
              <span className="block truncate text-sm font-medium text-content">
                {folderName ? t('backup.wiz.picked', { folder: folderName }) : t('backup.set.chooseFolder')}
              </span>
              {!keep && <span className="mt-0.5 block text-xs text-content-tertiary">{t('backup.wiz.manualPick')}</span>}
            </span>
          </button>
          <input
            ref={fileInput}
            type="file"
            hidden
            multiple
            // @ts-expect-error webkitdirectory is not in the DOM typings
            webkitdirectory=""
            onChange={(e) => { onFiles(e.target.files); e.target.value = '' }}
          />
          <Input
            label={t('backup.set.name')}
            value={draft.name}
            maxLength={80}
            onChange={(e) => setDraft({ ...draft, name: e.target.value })}
          />
        </div>
      )}
      {step === 1 && (
        <div className="space-y-6">
          {keep ? <ScheduleFields draft={draft} onChange={setDraft} /> : (
            <p className="rounded-md border border-line bg-surface-elevated p-3 text-sm text-content-secondary">{t('backup.unsupported.body')}</p>
          )}
          <HistoryFields draft={draft} onChange={setDraft} />
        </div>
      )}
      {step === 2 && (
        <div className="space-y-6">
          <ProtectionFields draft={draft} onChange={setDraft} />
          <ExcludeFields draft={draft} onChange={setDraft} />
        </div>
      )}
      {error && <p role="alert" className="mt-4 text-sm text-danger">{error}</p>}
    </Dialog>
  )
}
