import { useState } from 'react'
import { useLanguage } from '../../context/LanguageContext'
import type { WorkspaceKind } from '../../utils/workspace/provider'
import { ActionDialog, Input } from '../ui'
import { KIND_META } from './kinds'
import KindIcon from './KindIcon'
import { workspaceErrorText } from './workspaceError'

export const MAX_TITLE_LENGTH = 120

/** "Report" → "Report (2)", or the next number that is free. */
export function suggestUniqueTitle(wanted: string, taken: readonly string[]): string {
  const title = wanted.trim()
  const used = new Set(taken.map((one) => one.trim().toLowerCase()))
  let free = title
  for (let n = 2; used.has(free.toLowerCase()); n++) free = `${title} (${n})`
  return free
}

/**
 * Asks for the name of a new document before there is one: afterwards hardly
 * anybody comes back to change it, and a library full of "Untitled" helps
 * nobody. Two documents may have the same name; the window says so.
 */
export default function NameDocumentDialog({ kind, taken, open, onClose, create }: {
  kind: WorkspaceKind
  /** The names there are. */
  taken: readonly string[]
  open: boolean
  onClose: () => void
  /** Opens the new document, which closes this window. */
  create: (title: string) => Promise<void>
}) {
  const { t } = useLanguage()
  const [title, setTitle] = useState('')
  const free = suggestUniqueTitle(title, taken)
  return (
    <ActionDialog
      open={open}
      onClose={onClose}
      title={(
        <span className="flex items-center gap-3">
          <KindIcon kind={kind} size={32} className="shrink-0" />
          {t('workspace.name.title', { kind: t(KIND_META[kind].labelKey) })}
        </span>
      )}
      description={t('workspace.name.subtitle')}
      confirm={t('workspace.name.create')}
      ready={!!title.trim()}
      run={async () => { await create(title.trim()); return false }}
      errorText={(err) => workspaceErrorText(err, t)}
    >
      <Input
        id="document-name"
        autoFocus
        label={t('workspace.name.label')}
        placeholder={t('workspace.name.placeholder')}
        value={title}
        maxLength={MAX_TITLE_LENGTH}
        autoComplete="off"
        onChange={(e) => setTitle(e.target.value)}
      />
      {free !== title.trim() && (
        <p className="flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-content-secondary">
          {t('workspace.name.duplicate')}
          <button type="button" onClick={() => setTitle(free)} className="font-medium text-content underline underline-offset-2">
            {t('workspace.name.useSuggested', { name: free })}
          </button>
        </p>
      )}
    </ActionDialog>
  )
}
