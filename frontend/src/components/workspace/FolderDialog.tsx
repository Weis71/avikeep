import { useState } from 'react'
import type { WorkspaceFolderColor } from '../../api'
import { useLanguage } from '../../context/LanguageContext'
import { ActionDialog, Input, cn } from '../ui'
import { FOLDER_COLORS, FOLDER_COLOR_ORDER } from './model'
import type { WorkspaceFolderView } from './model'
import { workspaceErrorText } from './workspaceError'

/** A new folder, or another name and colour for one that is there. */
export default function FolderDialog({ folder, open, onClose, save }: {
  folder: WorkspaceFolderView | null
  open: boolean
  onClose: () => void
  save: (name: string, color: WorkspaceFolderColor) => Promise<void>
}) {
  const { t } = useLanguage()
  const [name, setName] = useState(folder?.name ?? '')
  const [color, setColor] = useState<WorkspaceFolderColor>(folder?.color ?? 'slate')
  return (
    <ActionDialog
      open={open}
      onClose={onClose}
      size="sm"
      title={t(folder ? 'workspace.changeFolder' : 'workspace.newFolder')}
      confirm={t(folder ? 'common.save' : 'common.create')}
      ready={!!name.trim()}
      run={() => save(name.trim(), color)}
      errorText={(err) => workspaceErrorText(err, t)}
    >
      <Input id="folder-name" autoFocus label={t('workspace.folderNamePlaceholder')} value={name} maxLength={80} autoComplete="off" onChange={(e) => setName(e.target.value)} />
      <fieldset>
        <legend className="text-xs font-medium text-content-secondary">{t('workspace.folderColor')}</legend>
        <div className="mt-1.5 flex gap-1.5">
          {FOLDER_COLOR_ORDER.map((one) => (
            <label key={one} title={t(FOLDER_COLORS[one].labelKey)} className={cn('grid h-8 w-8 cursor-pointer place-items-center rounded-full border-2 has-[:focus-visible]:ring-2 has-[:focus-visible]:ring-[var(--color-accent-light)]', color === one ? 'border-[var(--color-accent)]' : 'border-transparent hover:border-line-strong')}>
              <input type="radio" name="folder-color" value={one} checked={color === one} onChange={() => setColor(one)} aria-label={t(FOLDER_COLORS[one].labelKey)} className="absolute h-px w-px appearance-none opacity-0" />
              <span className={cn('h-4 w-4 rounded-full', FOLDER_COLORS[one].dot)} />
            </label>
          ))}
        </div>
      </fieldset>
    </ActionDialog>
  )
}
