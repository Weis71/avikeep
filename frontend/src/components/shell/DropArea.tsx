import { useEffect, useRef, useState } from 'react'
import { EyeOff, Upload } from 'lucide-react'
import { useLanguage } from '../../context/LanguageContext'
import { useToast } from '../../context/ToastContext'
import { collectDropped } from '../../services/import/sources/folder'
import { transfers, type Target } from '../../services/transfers'
import { incoming } from '../files/incoming'

/** The browser says every few hundred milliseconds that something is still
 *  being dragged over the page. */
const STILL_OVER_MS = 900

/**
 * Takes files and folders that are dragged onto the window from this device.
 * Wherever they are let go, the browser never opens them by itself: that would
 * replace the app, and with it everything that is not saved yet.
 */
export default function DropArea({ target, active }: {
  /** null: nothing can be put where the person is. */
  target: Target | null
  /** Whether the page that is open takes files at all. */
  active: boolean
}) {
  const { t } = useLanguage()
  const { showToast } = useToast()
  const [over, setOver] = useState(false)
  const now = useRef({ target, active, failed: () => {} })
  now.current = { target, active, failed: () => showToast(t('files.dropFailed'), 'error') }

  useEffect(() => {
    let own = false // a picture of the page itself is dragged
    let timer: ReturnType<typeof setTimeout> | undefined
    const files = (e: DragEvent) => !own && !!e.dataTransfer?.types.includes('Files')
    const hide = () => { clearTimeout(timer); setOver(false) }

    const onStart = () => { own = true }
    const onEnd = () => { own = false }
    const onOver = (e: DragEvent) => {
      if (!files(e)) return
      if (e.defaultPrevented) return hide() // a part of the page takes it
      e.preventDefault()
      const { active, target } = now.current
      e.dataTransfer!.dropEffect = active && target ? 'copy' : 'none'
      if (!active) return
      setOver(true)
      clearTimeout(timer)
      timer = setTimeout(hide, STILL_OVER_MS)
    }
    const onLeave = (e: DragEvent) => {
      if (e.clientX <= 0 || e.clientY <= 0 || e.clientX >= window.innerWidth || e.clientY >= window.innerHeight) hide()
    }
    const onDrop = async (e: DragEvent) => {
      hide()
      if (!files(e) || e.defaultPrevented) return
      e.preventDefault()
      const { active, target, failed } = now.current
      if (!active || !target) return
      try {
        const { picked, emptyFolders } = await collectDropped(e.dataTransfer!.items)
        transfers.add(target, incoming(picked), emptyFolders)
      } catch {
        failed()
      }
    }
    window.addEventListener('dragstart', onStart)
    window.addEventListener('dragend', onEnd)
    window.addEventListener('dragover', onOver)
    window.addEventListener('dragleave', onLeave)
    window.addEventListener('drop', onDrop)
    return () => {
      hide()
      window.removeEventListener('dragstart', onStart)
      window.removeEventListener('dragend', onEnd)
      window.removeEventListener('dragover', onOver)
      window.removeEventListener('dragleave', onLeave)
      window.removeEventListener('drop', onDrop)
    }
  }, [])

  if (!over) return null
  return (
    <div className="pointer-events-none fixed inset-0 z-[170] grid place-items-center bg-[color-mix(in_srgb,var(--bg-base)_72%,transparent)] p-4" data-testid="drop-area" data-takes={target !== null}>
      <div className="absolute inset-3 rounded-2xl border-2 border-dashed border-line-strong" aria-hidden />
      <div className="flex max-w-md items-center gap-3 rounded-xl border border-line bg-surface-elevated px-5 py-4 text-sm font-medium text-content [box-shadow:var(--surface-highlight),var(--shadow-lg)]" role="status">
        {target ? <Upload className="h-5 w-5 shrink-0" aria-hidden /> : <EyeOff className="h-5 w-5 shrink-0" aria-hidden />}
        <span className="min-w-0 break-words">{target ? t('files.dropHere', { place: target.name }) : t('files.dropNot')}</span>
      </div>
    </div>
  )
}
