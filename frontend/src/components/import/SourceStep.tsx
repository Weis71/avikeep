import { useRef, useState } from 'react'
import type { ChangeEvent, DragEvent } from 'react'
import { FileArchive, FolderUp } from 'lucide-react'
import type { LucideIcon } from 'lucide-react'
import { useLanguage } from '../../context/LanguageContext'
import type { TranslationKey } from '../../i18n'
import { collectDropped, type PickedFile } from '../../services/import/sources/folder'
import { fileErrorText } from '../../utils/fileError'
import type { Refusal } from '../../utils/refusal'
import { cn, Notice } from '../ui'

export type LoadFolder = () => Promise<{ picked: PickedFile[]; emptyFolders: string[][] }>

const GUIDES: TranslationKey[] = ['import.guide.google', 'import.guide.dropbox', 'import.guide.mega', 'import.guide.proton']

function Choice({ id, icon: Icon, title, hint, onClick }: { id: string; icon: LucideIcon; title: string; hint: string; onClick: () => void }) {
  return (
    <button
      id={id}
      type="button"
      onClick={onClick}
      className="group flex items-start gap-3 rounded-xl border border-line bg-surface-elevated p-4 text-left transition-colors duration-fast ease-out hover:border-line-strong hover:bg-surface-hover"
    >
      <span className="grid h-9 w-9 shrink-0 place-items-center rounded-lg bg-surface text-content-secondary transition-colors duration-fast group-hover:text-content">
        <Icon className="h-[18px] w-[18px]" aria-hidden />
      </span>
      <span className="min-w-0">
        <span className="block text-sm font-medium text-content">{title}</span>
        <span className="mt-0.5 block text-xs text-content-tertiary">{hint}</span>
      </span>
    </button>
  )
}

/** Where the files are: a folder or a ZIP file, chosen or dropped. Below, how to
 *  get there from the clouds that cannot be reached directly. */
export default function SourceStep({ error, onFolder, onZip }: {
  error: Refusal | null
  /** `name` is shown while it is being read. */
  onFolder: (name: string, load: LoadFolder) => void
  onZip: (file: File) => void
}) {
  const { t } = useLanguage()
  const folderInput = useRef<HTMLInputElement | null>(null)
  const zipInput = useRef<HTMLInputElement>(null)
  const [over, setOver] = useState(false)

  const pickedFolder = (e: ChangeEvent<HTMLInputElement>) => {
    const picked = Array.from(e.target.files ?? [], (file) => ({ file, relativePath: file.webkitRelativePath || file.name }))
    e.target.value = '' // the same folder again is a new wish
    if (picked.length) onFolder(picked[0].relativePath.split('/')[0], async () => ({ picked, emptyFolders: [] }))
  }

  const pickedZip = (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0]
    e.target.value = ''
    if (file) onZip(file)
  }

  const dropped = (e: DragEvent<HTMLDivElement>) => {
    e.preventDefault()
    setOver(false)
    const items = e.dataTransfer.items
    if (items.length === 0) return
    const only = items.length === 1 && items[0].webkitGetAsEntry?.()?.isFile ? items[0].getAsFile() : null
    if (only && /\.zip$/i.test(only.name)) return onZip(only)
    // The list is empty once this event is over: the walk begins now.
    const walk = collectDropped(items)
    walk.catch(() => {}) // the store waits for it and says so
    onFolder(items[0].webkitGetAsEntry?.()?.name ?? '', () => walk)
  }

  return (
    <div>
      {error && <div className="mb-4"><Notice tone="danger">{error.code ? fileErrorText(error, t) : t('files.dropFailed')}</Notice></div>}

      <div
        onDragOver={(e) => { e.preventDefault(); setOver(true) }}
        onDragLeave={(e) => { if (!e.currentTarget.contains(e.relatedTarget as Node | null)) setOver(false) }}
        onDrop={dropped}
        data-testid="import-drop"
        className={cn(
          'rounded-xl border border-dashed p-4 transition-colors duration-fast ease-out',
          over ? 'border-[color:var(--sel-border)] bg-[color:var(--sel-bg)]' : 'border-line',
        )}
      >
        <div className="grid gap-3 sm:grid-cols-2">
          <Choice id="import-pick-folder" icon={FolderUp} title={t('import.source.folder')} hint={t('import.source.folder.hint')} onClick={() => folderInput.current?.click()} />
          <Choice id="import-pick-zip" icon={FileArchive} title={t('import.source.zip')} hint={t('import.source.zip.hint')} onClick={() => zipInput.current?.click()} />
        </div>
        <p className="mt-3.5 text-center text-xs text-content-tertiary">{t('import.drop')}</p>
      </div>

      <input
        ref={(el) => { folderInput.current = el; el?.setAttribute('webkitdirectory', '') }}
        id="import-folder-input" type="file" multiple hidden onChange={pickedFolder}
      />
      <input ref={zipInput} id="import-zip-input" type="file" accept=".zip,application/zip,application/x-zip-compressed" hidden onChange={pickedZip} />

      <section className="mt-5" aria-labelledby="import-guides-title">
        <h3 id="import-guides-title" className="eyebrow">{t('import.guides.title')}</h3>
        <p className="mt-1.5 text-xs text-content-tertiary">{t('import.guides.intro')}</p>
        <ul className="mt-3 space-y-1.5">
          {GUIDES.map((key) => (
            <li key={key} className="flex gap-2 text-xs text-content-secondary">
              <span aria-hidden className="mt-[7px] h-1 w-1 shrink-0 rounded-full bg-content-muted" />
              <span>{t(key)}</span>
            </li>
          ))}
        </ul>
      </section>
    </div>
  )
}
