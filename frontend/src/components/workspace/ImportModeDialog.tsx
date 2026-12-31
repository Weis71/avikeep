import { useState } from 'react'
import type { ReactNode } from 'react'
import { Lock, ShieldOff } from 'lucide-react'
import { useLanguage } from '../../context/LanguageContext'
import { ActionDialog, Badge, cn } from '../ui'
import { CollabWarning } from './ConvertToCollabDialog'

type Mode = 'private' | 'office'

/**
 * How an Office file from this device will be edited. The private editor comes
 * first and is chosen already; it says what it does not keep. The Office editor
 * shows the file exactly as it is, and the server can read it: whoever wants
 * that sees next what it means.
 */
export default function ImportModeDialog({ file, open, onClose, privately, exactly, errorText }: {
  file: File
  open: boolean
  onClose: () => void
  /** Imports it into this app's own editor; says itself how that went. */
  privately: (file: File) => void
  exactly: (file: File) => Promise<void>
  errorText: (err: unknown) => string
}) {
  const { t } = useLanguage()
  const [mode, setMode] = useState<Mode>('private')
  const [warned, setWarned] = useState(false)
  const [agreed, setAgreed] = useState(false)

  const run = async () => {
    if (mode === 'private') return privately(file)
    if (warned) return exactly(file)
    setWarned(true)
    return false
  }
  const option = (value: Mode, icon: ReactNode, title: string, body: string, badge?: string) => (
    <label
      className={cn(
        'flex cursor-pointer gap-3 rounded-xl border p-4 transition-colors duration-fast ease-out has-[:focus-visible]:ring-2 has-[:focus-visible]:ring-[var(--color-accent-light)]',
        mode === value ? 'border-[var(--color-accent)] bg-surface-elevated' : 'border-line hover:border-line-strong',
      )}
    >
      <input type="radio" name="import-mode" value={value} checked={mode === value} onChange={() => setMode(value)} className="mt-1 h-4 w-4 shrink-0 accent-[var(--color-accent)] focus-visible:shadow-none" />
      <span className="min-w-0 flex-1">
        <span className="flex flex-wrap items-center gap-2 text-sm font-medium text-content">{icon}{title}{badge && <Badge>{badge}</Badge>}</span>
        <span className="mt-1 block text-xs leading-relaxed text-content-secondary">{body}</span>
      </span>
    </label>
  )

  return (
    <ActionDialog
      open={open}
      onClose={onClose}
      size="lg"
      title={warned ? t('workspace.collab.convertTitle') : t('importMode.title', { name: file.name })}
      description={t(warned ? 'importMode.officeSubtitle' : 'importMode.subtitle')}
      confirm={t(warned ? 'importMode.officeConfirm' : 'importMode.continue')}
      danger={warned}
      ready={!warned || agreed}
      run={run}
      errorText={errorText}
    >
      {warned ? <CollabWarning collaborators={0} agreed={agreed} onAgree={setAgreed} /> : (
        <div className="space-y-3">
          {option('private', <Lock className="h-4 w-4 text-success" aria-hidden="true" />, t('importMode.private'), t('importMode.privateBody'), t('importMode.recommended'))}
          {option('office', <ShieldOff className="h-4 w-4 text-warning" aria-hidden="true" />, t('importMode.office'), t('importMode.officeBody'))}
        </div>
      )}
    </ActionDialog>
  )
}
