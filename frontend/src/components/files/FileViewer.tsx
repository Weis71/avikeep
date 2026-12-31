import { useEffect, useRef, type ReactNode } from 'react'
import { ChevronLeft, ChevronRight } from 'lucide-react'
import { useLanguage } from '../../context/LanguageContext'
import { Dialog } from '../ui'
import FileView, { type FileSource, type Viewed } from './FileView'

/** A file on the whole screen, and the ones beside it in the list. */
export default function FileViewer<T extends Viewed & { id: string }>({ open, file, among, source, waiting, description, actions, onShow, onClose }: {
  open: boolean
  file: T
  among: readonly T[]
  /** null: it is not there yet, and `waiting` stands in its place. */
  source: FileSource | null
  waiting?: ReactNode
  description?: ReactNode
  actions?: ReactNode
  onShow: (file: T) => void
  onClose: () => void
}) {
  const { t } = useLanguage()
  const stage = useRef<HTMLDivElement>(null)
  const at = among.findIndex((i) => i.id === file.id)
  const before = at > 0 ? among[at - 1] : null
  const after = at >= 0 && at < among.length - 1 ? among[at + 1] : null

  useEffect(() => {
    if (!open) return
    const onKey = (e: KeyboardEvent) => {
      const to = e.key === 'ArrowLeft' ? before : e.key === 'ArrowRight' ? after : null
      const on = e.target as HTMLElement
      // Not while another window is in front, and not when the arrows wind a
      // film or a song.
      if (!to || !stage.current?.closest('[role=dialog]')?.contains(on) || on.closest('video, audio')) return
      e.preventDefault()
      onShow(to)
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [open, before, after, onShow])

  return (
    <Dialog open={open} onClose={onClose} variant="full" title={file.name} description={description} actions={actions}>
      <div ref={stage} className="absolute inset-0">
        {source ? <FileView key={source.address} file={file} source={source} /> : waiting}
        {before && <Turn side="left" label={t('files.previous')} onClick={() => onShow(before)} />}
        {after && <Turn side="right" label={t('files.next')} onClick={() => onShow(after)} />}
      </div>
    </Dialog>
  )
}

function Turn({ side, label, onClick }: { side: 'left' | 'right'; label: string; onClick: () => void }) {
  const Icon = side === 'left' ? ChevronLeft : ChevronRight
  return (
    <button
      type="button"
      onClick={onClick}
      title={label}
      aria-label={label}
      className={`absolute top-1/2 grid h-10 w-10 -translate-y-1/2 place-items-center rounded-full border border-line bg-surface-elevated text-content-secondary transition-colors duration-fast hover:text-content [box-shadow:var(--shadow-md)] ${side === 'left' ? 'left-3' : 'right-3'}`}
    >
      <Icon className="h-5 w-5" aria-hidden />
    </button>
  )
}
