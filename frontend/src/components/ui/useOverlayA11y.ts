import { useEffect, type RefObject } from 'react'

/**
 * useOverlayA11y — the keyboard and screen-reader contract for an overlay,
 * for the overlays that are not built on <Dialog>.
 *
 * The audit found six hand-rolled `fixed inset-0` modals across the app. Every
 * one of them closed on a backdrop *click* and on nothing else: no Escape, no
 * role="dialog", no aria-modal, no focus handling. Opened with a keyboard,
 * they were a dead end — the only exit was a mouse.
 *
 * Those modals have bespoke layouts (a full-height workspace is not a
 * centred confirmation), so converting them to <Dialog> would be a rewrite of
 * each. This hook gives them Dialog's *behaviour* without touching their
 * markup:
 *
 *   - Escape closes.
 *   - Focus moves into the panel on open and returns to the trigger on close,
 *     so a keyboard user is not dropped at the top of the document.
 *   - Background scroll is locked, with scrollbar-width padding compensation
 *     so the page doesn't jump.
 *   - Tab cycles inside the panel instead of walking out into the page behind.
 *
 * Callers still add `role="dialog"`, `aria-modal="true"` and a label to the
 * panel element — those are markup, not behaviour, and belong at the call site
 * where the title node lives.
 *
 * NOTE: <Dialog> keeps its own copy of this logic rather than calling the hook.
 * It owns its DOM and scopes the handler to its own subtree via React's
 * onKeyDown, which is marginally safer than a document-level listener; it is
 * also the most-used component in the app and not worth destabilising for a
 * de-duplication that saves ~30 lines. If Dialog is ever reworked, folding it
 * onto this hook is the obvious first step.
 */

const FOCUSABLE =
  'a[href],button:not([disabled]),textarea:not([disabled]),input:not([disabled]),' +
  'select:not([disabled]),[tabindex]:not([tabindex="-1"])'

export interface OverlayA11yOptions {
  /** Whether the overlay is currently mounted/visible. */
  open: boolean
  /** Called on Escape. */
  onClose: () => void
  /** The panel element — the focus trap's boundary. */
  panelRef: RefObject<HTMLElement | null>
  /** Set false for a flow that must not be abandoned mid-way. */
  closeOnEscape?: boolean
  /** Set false when the overlay is not full-screen. */
  lockScroll?: boolean
}

export function useOverlayA11y({
  open, onClose, panelRef, closeOnEscape = true, lockScroll = true,
}: OverlayA11yOptions): void {
  // Escape + Tab containment, at the document level so it works no matter
  // where focus currently sits.
  useEffect(() => {
    if (!open) return
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && closeOnEscape) {
        e.stopPropagation()
        onClose()
        return
      }
      if (e.key !== 'Tab') return
      const panel = panelRef.current
      if (!panel) return
      const nodes = Array.from(panel.querySelectorAll<HTMLElement>(FOCUSABLE))
        .filter((n) => n.offsetParent !== null)
      if (nodes.length === 0) {
        e.preventDefault()
        return
      }
      const first = nodes[0]
      const last = nodes[nodes.length - 1]
      if (e.shiftKey && document.activeElement === first) {
        e.preventDefault()
        last.focus()
      } else if (!e.shiftKey && document.activeElement === last) {
        e.preventDefault()
        first.focus()
      }
    }
    document.addEventListener('keydown', onKeyDown, true)
    return () => document.removeEventListener('keydown', onKeyDown, true)
  }, [open, onClose, panelRef, closeOnEscape])

  // Background scroll lock.
  useEffect(() => {
    if (!open || !lockScroll) return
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
  }, [open, lockScroll])

  // Focus in on open, back to the trigger on close.
  useEffect(() => {
    if (!open) return
    const trigger = document.activeElement as HTMLElement | null
    const id = window.requestAnimationFrame(() => {
      const panel = panelRef.current
      if (!panel) return
      const first = panel.querySelector<HTMLElement>(FOCUSABLE)
      ;(first ?? panel).focus?.()
    })
    return () => {
      window.cancelAnimationFrame(id)
      trigger?.focus?.()
    }
  }, [open, panelRef])
}
