import { useCallback, useEffect, useId, useRef } from 'react'
import type { ReactNode } from 'react'
import { createPortal } from 'react-dom'
import { AnimatePresence, motion } from 'framer-motion'
import { X } from 'lucide-react'
import { useLanguage } from '../../context/LanguageContext'
import { cn } from './cn'
import { IconButton } from './Button'

/**
 * Dialog — one accessible overlay, replacing 21 hand-rolled `fixed inset-0`
 * implementations that between them had zero role="dialog", no focus trap and
 * inconsistent Escape handling.
 *
 * What each hand-rolled copy was missing, and this gets right once:
 *
 *  - role="dialog" + aria-modal, so assistive tech announces a mode change
 *    rather than reading the dialog as more page content.
 *  - aria-labelledby pointing at the real title node.
 *  - A focus trap. Without one, Tab walks straight out of the dialog and into
 *    the page behind it — which is still visible, still focusable, and now
 *    completely disorienting.
 *  - Focus restoration. On close, focus returns to whatever opened the dialog
 *    instead of resetting to <body>, which would drop a keyboard user at the
 *    top of the page.
 *  - `inert`-style isolation via body scroll lock, so the background doesn't
 *    scroll under the overlay on wheel or touch.
 *
 * Modal and Sheet below are presets, not separate implementations — same
 * behaviour, different geometry.
 */

export type DialogSize = 'sm' | 'md' | 'lg' | 'xl'

const SIZE: Record<DialogSize, string> = {
  sm: 'max-w-sm',
  md: 'max-w-md',
  lg: 'max-w-lg',
  xl: 'max-w-2xl',
}

/** Elements that can hold focus, for the trap's tab-cycle. */
const FOCUSABLE =
  'a[href],button:not([disabled]),textarea:not([disabled]),input:not([disabled]),' +
  'select:not([disabled]),[tabindex]:not([tabindex="-1"])'

export interface DialogProps {
  open: boolean
  onClose: () => void
  title: ReactNode
  description?: ReactNode
  children?: ReactNode
  /** Action row pinned to the bottom, separated by a hairline. */
  footer?: ReactNode
  size?: DialogSize
  /** Set false for destructive confirmations that need a deliberate choice. */
  dismissOnOverlayClick?: boolean
  /** sheet: slides up from the bottom edge instead of centring (Sheet). full:
   *  takes the whole screen, for looking at something. */
  variant?: 'center' | 'sheet' | 'full'
  /** Controls beside the close button. */
  actions?: ReactNode
  /** Lies above every other window: for one that any of them can bring up. */
  above?: boolean
  className?: string
}

/** The open windows, the one on top last. */
const windows: symbol[] = []

export function Dialog({
  open, onClose, title, description, children, footer,
  size = 'md', dismissOnOverlayClick = true, variant = 'center', actions, above = false, className,
}: DialogProps) {
  const { t } = useLanguage()
  const panelRef = useRef<HTMLDivElement>(null)
  const restoreFocusRef = useRef<HTMLElement | null>(null)
  const titleId = useId()
  const descId = useId()

  // Remember the trigger before the overlay steals focus, so it can be handed
  // back on close. Read while rendering: by the time an effect runs, an
  // autoFocus field inside the panel has the focus already.
  const wasOpen = useRef(false)
  if (open && !wasOpen.current) restoreFocusRef.current = document.activeElement as HTMLElement | null
  wasOpen.current = open

  // Lock background scroll. Padding compensation avoids the layout jump you
  // get when the scrollbar disappears.
  useEffect(() => {
    if (!open) return
    const { body } = document
    const prevOverflow = body.style.overflow
    const prevPad = body.style.paddingRight
    const gap = window.innerWidth - document.documentElement.clientWidth
    body.style.overflow = 'hidden'
    if (gap > 0) body.style.paddingRight = `${gap}px`
    return () => {
      body.style.overflow = prevOverflow
      body.style.paddingRight = prevPad
    }
  }, [open])

  // Move focus into the panel on open, and restore it on close.
  useEffect(() => {
    if (!open) {
      restoreFocusRef.current?.focus?.()
      return
    }
    const id = window.requestAnimationFrame(() => {
      const panel = panelRef.current
      // An autoFocus field inside is where the person is meant to start.
      if (!panel || panel.contains(document.activeElement)) return
      const first = panel.querySelector<HTMLElement>(FOCUSABLE)
      // Fall back to the panel itself (tabIndex -1) when there is nothing
      // focusable inside — an informational dialog still needs to receive
      // focus so Escape works and the reader starts in the right place.
      ;(first ?? panel).focus()
    })
    return () => window.cancelAnimationFrame(id)
  }, [open])

  const onKeyDown = useCallback((e: React.KeyboardEvent) => {
    if (e.key === 'Escape') {
      e.stopPropagation()
      onClose()
      return
    }
    if (e.key !== 'Tab') return
    const panel = panelRef.current
    if (!panel) return
    const nodes = Array.from(panel.querySelectorAll<HTMLElement>(FOCUSABLE))
      .filter(n => n.offsetParent !== null)
    if (nodes.length === 0) {
      e.preventDefault()
      return
    }
    const first = nodes[0]
    const last = nodes[nodes.length - 1]
    // Wrap at both ends — this is what keeps Tab inside the dialog.
    if (e.shiftKey && document.activeElement === first) {
      e.preventDefault()
      last.focus()
    } else if (!e.shiftKey && document.activeElement === last) {
      e.preventDefault()
      first.focus()
    }
  }, [onClose])

  // A control that is switched off while it works loses the focus, and what is
  // typed then goes to the page. The window on top still has to hear it.
  const close = useRef(onClose)
  close.current = onClose
  useEffect(() => {
    if (!open) return
    const self = Symbol('window')
    windows.push(self)
    const onLostKey = (e: KeyboardEvent) => {
      const at = document.activeElement
      if (windows.at(-1) !== self || (at && at !== document.body)) return
      if (e.key === 'Escape') {
        close.current()
      } else if (e.key === 'Tab') {
        e.preventDefault()
        ;(panelRef.current?.querySelector<HTMLElement>(FOCUSABLE) ?? panelRef.current)?.focus()
      }
    }
    document.addEventListener('keydown', onLostKey)
    return () => {
      windows.splice(windows.indexOf(self), 1)
      document.removeEventListener('keydown', onLostKey)
    }
  }, [open])

  const isSheet = variant === 'sheet'
  const isFull = variant === 'full'

  return createPortal(
    <AnimatePresence>
      {open && (
        <div
          className={cn(
            'fixed inset-0 flex', !isFull && 'p-4', above ? 'z-[10010]' : isFull ? 'z-[190]' : 'z-[200]',
            isSheet ? 'items-end justify-center sm:items-center' : 'items-center justify-center',
          )}
          onKeyDown={onKeyDown}
        >
          {/* Overlay. A plain tint, not a blur — see Card for why. */}
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            transition={{ duration: 0.15 }}
            className="absolute inset-0 bg-black/55"
            onClick={dismissOnOverlayClick ? onClose : undefined}
            aria-hidden="true"
          />
          <motion.div
            ref={panelRef}
            role="dialog"
            aria-modal="true"
            aria-labelledby={titleId}
            aria-describedby={description ? descId : undefined}
            tabIndex={-1}
            initial={isFull ? { opacity: 0 } : isSheet ? { opacity: 0, y: 24 } : { opacity: 0, y: 8, scale: 0.98 }}
            animate={isFull ? { opacity: 1 } : isSheet ? { opacity: 1, y: 0 } : { opacity: 1, y: 0, scale: 1 }}
            exit={isFull ? { opacity: 0 } : isSheet ? { opacity: 0, y: 24 } : { opacity: 0, y: 8, scale: 0.98 }}
            transition={{ duration: 0.18, ease: [0.22, 1, 0.36, 1] }}
            className={cn(
              // Graphite: the dialog is the highest surface, lit from above (sheen +
              // 1px top highlight) and dropped with the deepest shadow.
              'relative flex w-full flex-col outline-none',
              isFull
                ? 'h-full bg-surface-base'
                : 'max-h-[85vh] rounded-2xl border border-line [background:var(--card-sheen),var(--bg-surface)] [box-shadow:var(--surface-highlight),var(--shadow-lg)]',
              !isFull && SIZE[size],
              className,
            )}
          >
            <div className={cn('flex justify-between gap-3', isFull ? 'items-center border-b border-line-subtle px-4 py-2.5' : 'items-start p-5 pb-3')}>
              <div className="min-w-0">
                <h2 id={titleId} className={cn('font-semibold text-content', isFull ? 'truncate text-sm' : 'break-words text-lg')}>{title}</h2>
                {description && (
                  <p id={descId} className={isFull ? 'truncate text-xs text-content-tertiary' : 'mt-1 text-sm text-content-tertiary'}>{description}</p>
                )}
              </div>
              <div className="flex shrink-0 items-center gap-1">
                {actions}
                <IconButton label={t('common.close')} size="sm" onClick={onClose} className={cn('shrink-0', !isFull && '-mr-1 -mt-1')}>
                  <X className="w-4 h-4" />
                </IconButton>
              </div>
            </div>

            {/* The 4px at the top are room for the focus ring of the first field: what scrolls is cut off at its edge. */}
            {children && <div className={isFull ? 'relative min-h-0 flex-1' : '-mt-1 overflow-y-auto px-5 pb-5 pt-1'}>{children}</div>}

            {footer && (
              <div className="px-5 py-3.5 border-t border-line-subtle flex items-center justify-end gap-2 shrink-0">
                {footer}
              </div>
            )}
          </motion.div>
        </div>
      )}
    </AnimatePresence>,
    document.body,
  )
}

/** Centred dialog — the default shape for forms and confirmations. */
export function Modal(props: Omit<DialogProps, 'variant'>) {
  return <Dialog {...props} variant="center" />
}

/**
 * Bottom sheet on mobile, centred dialog from `sm` up. Same component, so a
 * sheet can never drift out of sync with a modal.
 */
export function Sheet(props: Omit<DialogProps, 'variant'>) {
  return <Dialog {...props} variant="sheet" />
}
