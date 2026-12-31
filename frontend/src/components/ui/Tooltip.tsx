import { cloneElement, useId, useRef, useState } from 'react'
import type { ReactElement, ReactNode } from 'react'
import { AnimatePresence, motion } from 'framer-motion'
import { cn } from './cn'

/**
 * Tooltip — supplementary text on hover *and* keyboard focus.
 *
 * The focus half is the part hand-rolled tooltips in this app skipped: several
 * were `group-hover:opacity-100` only, which means a keyboard user could tab
 * onto a control and never see its explanation. Here the same state drives
 * both, and the tooltip is wired with aria-describedby so a screen reader
 * reads it as part of the control rather than as stray text.
 *
 * Not a replacement for a label. If a control has no visible text, it needs an
 * aria-label (IconButton enforces one) — a tooltip is an enhancement, and
 * assistive tech is not guaranteed to surface it.
 */

export type TooltipSide = 'top' | 'bottom' | 'left' | 'right'

const SIDE: Record<TooltipSide, string> = {
  top:    'bottom-full left-1/2 -translate-x-1/2 mb-1.5',
  bottom: 'top-full left-1/2 -translate-x-1/2 mt-1.5',
  left:   'right-full top-1/2 -translate-y-1/2 mr-1.5',
  right:  'left-full top-1/2 -translate-y-1/2 ml-1.5',
}

const OFFSET: Record<TooltipSide, { x?: number; y?: number }> = {
  top: { y: 4 }, bottom: { y: -4 }, left: { x: 4 }, right: { x: -4 },
}

export interface TooltipProps {
  content: ReactNode
  side?: TooltipSide
  /** Hover open delay. Focus always opens immediately — a keyboard user has
   *  already committed to the control, so waiting only reads as lag. */
  delay?: number
  /** Single focusable element. Cloned with the handlers and aria wiring. */
  children: ReactElement
  className?: string
}

export function Tooltip({ content, side = 'top', delay = 400, children, className }: TooltipProps) {
  const [open, setOpen] = useState(false)
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null)
  const id = useId()

  const openLater = () => {
    if (timer.current) clearTimeout(timer.current)
    timer.current = setTimeout(() => setOpen(true), delay)
  }
  const closeNow = () => {
    if (timer.current) clearTimeout(timer.current)
    setOpen(false)
  }

  const trigger = cloneElement(children, {
    'aria-describedby': open ? id : undefined,
    onMouseEnter: openLater,
    onMouseLeave: closeNow,
    onFocus: () => setOpen(true),
    onBlur: closeNow,
    // Escape dismisses a tooltip without leaving the control — a WCAG 1.4.13
    // requirement that hand-rolled tooltips almost never implement.
    onKeyDown: (e: React.KeyboardEvent) => {
      if (e.key === 'Escape') closeNow()
      ;(children.props as { onKeyDown?: (e: React.KeyboardEvent) => void }).onKeyDown?.(e)
    },
  } as Partial<React.HTMLAttributes<HTMLElement>>)

  return (
    <span className="relative inline-flex">
      {trigger}
      <AnimatePresence>
        {open && (
          <motion.span
            id={id}
            role="tooltip"
            initial={{ opacity: 0, ...OFFSET[side] }}
            animate={{ opacity: 1, x: 0, y: 0 }}
            exit={{ opacity: 0, ...OFFSET[side] }}
            transition={{ duration: 0.12, ease: [0.22, 1, 0.36, 1] }}
            className={cn(
              'absolute z-[300] pointer-events-none',
              'px-2 py-1 rounded-md whitespace-nowrap',
              'bg-surface-elevated border border-line [box-shadow:var(--surface-highlight),var(--shadow-md)]',
              'text-2xs font-medium text-content-secondary',
              SIDE[side], className,
            )}
          >
            {content}
          </motion.span>
        )}
      </AnimatePresence>
    </span>
  )
}
