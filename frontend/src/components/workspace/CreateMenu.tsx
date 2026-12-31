import type { ReactNode } from 'react'
import { ChevronDown, FolderPlus, Plus } from 'lucide-react'
import { useNavigate } from 'react-router-dom'
import { useLanguage } from '../../context/LanguageContext'
import { newDocumentPath } from '../../utils/places'
import { Button, Dropdown } from '../ui'
import { IconImport } from './icons'
import KindIcon from './KindIcon'
import { KIND_META, KIND_ORDER } from './kinds'

/** Everything new: a document of each kind, a folder, a file from this device. */
export default function CreateMenu({ onFolder, onImport }: { onFolder: () => void; onImport: () => void }) {
  const { t } = useLanguage()
  const navigate = useNavigate()
  const line = (label: string, hint?: string) => (
    <>
      <span className="block truncate font-medium text-content">{label}</span>
      {hint && <span className="block whitespace-normal text-2xs text-content-tertiary">{hint}</span>}
    </>
  )
  return (
    <Dropdown
      label={t('workspace.new')}
      menuClassName="w-72 max-w-[calc(100vw-2rem)]"
      trigger={(props) => (
        <Button {...props} id="workspace-new" variant="primary" leadingIcon={<Plus className="h-4 w-4" />} trailingIcon={<ChevronDown className="h-3.5 w-3.5" />}>
          {t('workspace.new')}
        </Button>
      )}
      items={[
        ...KIND_ORDER.map((kind) => ({
          id: kind, icon: <KindIcon kind={kind} size={32} />, label: line(t(KIND_META[kind].labelKey), t('workspace.createBlank')),
          onSelect: () => navigate(newDocumentPath(kind)),
        })),
        { id: 'folder', icon: <Tile><FolderPlus className="h-4 w-4" /></Tile>, label: line(t('workspace.newFolder')), separatorBefore: true, onSelect: onFolder },
        { id: 'import', icon: <Tile><IconImport className="h-4 w-4" /></Tile>, label: line(t('workspace.import'), t('workspace.importHint')), onSelect: onImport },
      ]}
    />
  )
}

function Tile({ children }: { children: ReactNode }) {
  return <span className="grid h-8 w-8 place-items-center rounded-md border border-line bg-surface text-content-secondary">{children}</span>
}
