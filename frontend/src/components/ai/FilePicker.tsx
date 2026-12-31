import { useEffect, useMemo, useState } from 'react'
import { Check, File as FileIcon, FileSpreadsheet, FileText, Image as ImageIcon, Presentation, Search } from 'lucide-react'
import { aiStore } from '../../services/ai/store'
import { formatBytes, type DriveFile } from '../../services/ai/fileIndex'
import { useLanguage } from '../../context/LanguageContext'
import { Button, Dialog, Spinner, cn } from '../ui'

export const MAX_SELECTED_FILES = 10
const SHOWN = 400

export function fileGlyph(name: string, className = 'h-4 w-4') {
  const ext = /\.([a-z0-9]+)$/i.exec(name)?.[1]?.toLowerCase() ?? ''
  if (['xlsx', 'xlsm', 'xls', 'csv', 'tsv', 'ods'].includes(ext)) return <FileSpreadsheet className={className} />
  if (['pptx', 'ppt', 'odp'].includes(ext)) return <Presentation className={className} />
  if (['png', 'jpg', 'jpeg', 'gif', 'webp', 'heic', 'svg', 'bmp', 'tif', 'tiff'].includes(ext)) return <ImageIcon className={className} />
  if (['pdf', 'docx', 'docm', 'doc', 'txt', 'md', 'rtf', 'odt'].includes(ext)) return <FileText className={className} />
  return <FileIcon className={className} />
}

interface Props {
  open: boolean
  /** Who receives what XWork reads, named in the dialog. */
  recipient: string
  /** Ids already in the message, shown as selected. */
  already: string[]
  onClose: () => void
  onAdd: (files: DriveFile[]) => void
}

/** Pick files from Files for XWork. Picking is sharing in this conversation: the dialog says with whom. */
export default function FilePicker({ open, recipient, already, onClose, onAdd }: Props) {
  const { t } = useLanguage()
  const [files, setFiles] = useState<DriveFile[] | null>(null)
  const [failed, setFailed] = useState(false)
  const [query, setQuery] = useState('')
  const [picked, setPicked] = useState<string[]>([])

  useEffect(() => {
    if (!open) return
    let live = true
    setFailed(false)
    aiStore.files.ensure(0)
      .then(() => { if (live) setFiles([...aiStore.files.fileList].sort((a, b) => b.updatedAt.localeCompare(a.updatedAt))) })
      .catch(() => { if (live) setFailed(true) })
    return () => { live = false }
  }, [open])

  const shown = useMemo(() => {
    const words = query.trim().toLowerCase().split(/\s+/).filter(Boolean)
    const list = (files ?? []).filter((f) => {
      if (!words.length) return true
      const hay = `${f.name} ${aiStore.files.path(f.folderId)}`.toLowerCase()
      return words.every((w) => hay.includes(w))
    })
    return list.slice(0, SHOWN)
  }, [files, query])

  const room = MAX_SELECTED_FILES - already.length
  const toggle = (id: string) => setPicked((cur) => (cur.includes(id) ? cur.filter((x) => x !== id) : cur.length >= room ? cur : [...cur, id]))

  return (
    <Dialog
      open={open}
      onClose={onClose}
      title={t('xwork.picker.title')}
      description={t('xwork.picker.lead', { recipient })}
      size="md"
      footer={(
        <>
          <Button variant="ghost" onClick={onClose}>{t('common.cancel')}</Button>
          <Button variant="primary" disabled={!picked.length} onClick={() => onAdd((files ?? []).filter((f) => picked.includes(f.id)))}>
            {t('xwork.picker.add', { count: picked.length })}
          </Button>
        </>
      )}
    >
      <div className="space-y-3">
        <label className="flex items-center gap-2 rounded-lg border border-line bg-surface px-3 py-2">
          <Search className="h-4 w-4 text-content-muted" />
          <input
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder={t('xwork.picker.search')}
            aria-label={t('xwork.picker.search')}
            className="min-w-0 flex-1 bg-transparent text-sm text-content outline-none placeholder:text-content-muted"
            autoFocus
          />
        </label>
        {picked.length >= room && room > 0 && <p className="text-xs text-content-tertiary">{t('xwork.picker.max', { count: MAX_SELECTED_FILES })}</p>}
        <div className="max-h-80 overflow-y-auto rounded-lg border border-line-subtle">
          {failed ? (
            <p className="px-3 py-6 text-center text-sm text-danger">{t('xwork.picker.error')}</p>
          ) : files === null ? (
            <div className="flex items-center justify-center gap-2 px-3 py-6 text-sm text-content-tertiary"><Spinner size="sm" /> {t('xwork.picker.loading')}</div>
          ) : shown.length === 0 ? (
            <p className="px-3 py-6 text-center text-sm text-content-tertiary">{files.length ? t('xwork.picker.noMatch') : t('xwork.picker.empty')}</p>
          ) : (
            <ul>
              {shown.map((f) => {
                const inMessage = already.includes(f.id)
                const on = inMessage || picked.includes(f.id)
                const folder = aiStore.files.path(f.folderId)
                return (
                  <li key={f.id} className="border-b border-line-subtle last:border-0">
                    <button
                      type="button"
                      disabled={inMessage}
                      onClick={() => toggle(f.id)}
                      aria-pressed={on}
                      className={cn('flex w-full items-center gap-3 px-3 py-2 text-left transition-colors enabled:hover:bg-surface-hover disabled:opacity-60', on && 'bg-surface-selected')}
                    >
                      <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-md border border-line-subtle bg-surface-elevated text-content-secondary">
                        {fileGlyph(f.name)}
                      </span>
                      <span className="min-w-0 flex-1">
                        <span className="block truncate text-sm text-content">{f.name}</span>
                        <span className="block truncate text-xs text-content-tertiary">
                          {formatBytes(f.size)}{folder ? ` · ${folder}` : ''}
                        </span>
                      </span>
                      <span className={cn('flex h-4 w-4 shrink-0 items-center justify-center rounded border', on ? 'border-transparent bg-[color:var(--btn-primary-bg)] text-[color:var(--btn-primary-fg)]' : 'border-line-strong')}>
                        {on && <Check className="h-3 w-3" strokeWidth={3} />}
                      </span>
                    </button>
                  </li>
                )
              })}
            </ul>
          )}
        </div>
      </div>
    </Dialog>
  )
}
