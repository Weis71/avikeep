import { useCallback, useEffect, useRef, useState } from 'react'
import type { ReactNode } from 'react'
import { AnimatePresence, motion } from 'framer-motion'
import { Check } from 'lucide-react'
import { cn } from './cn'

/**
 * Dropdown — a keyboard-navigable menu.
 *
 * The app already had several dropdowns (agent selector, profile menu, file
 * context menu), each with its own click-outside handler and none with arrow-
 * key navigation or menu semantics. This implements the WAI-ARIA menu button
 * pattern once:
 *
 *  - Trigger carries aria-haspopup + aria-expanded.
 *  - ArrowDown/ArrowUp move between items and wrap.
 *  - Home/End jump to the ends.
 *  - Escape closes and returns focus to the trigger.
 *  - Enter/Space activate; Tab closes and moves on naturally.
 *
 * Positioning is CSS-only (absolute, anchored to the trigger). No floating-ui
 * dependency: every menu in this app opens against a known edge, and 4KB of
 * collision detection to handle a case that doesn't occur isn't worth it.
 */

export interface DropdownItem {
  id: string
  label: ReactNode
  icon?: ReactNode
  /** Right-aligned hint — keyboard shortcut, count, or current value. */
  meta?: ReactNode
  onSelect?: () => void
  disabled?: boolean
  /** Shows a check. For menus that represent a current selection. */
  selected?: boolean
  /** Renders in the danger tone — destructive actions. */
  destructive?: boolean
  /** Draws a separator above this item. */
  separatorBefore?: boolean
}

export interface DropdownProps {
  /**
   * Renders the trigger. Spread the supplied props onto a focusable element.
   *
   * Deliberately no `ref` in this object. React 18 does extract a `ref` from
   * spread props, so passing one would work — but it relies on version-
   * specific behaviour that quietly changes in React 19, and a design-system
   * primitive is the wrong place for that kind of cleverness. Focus
   * restoration finds the trigger through the wrapper instead.
   */
  trigger: (props: {
    onClick: () => void
    'aria-haspopup': 'menu'
    'aria-expanded': boolean
  }) => ReactNode
  items: DropdownItem[]
  align?: 'start' | 'end'
  /** Accessible name for the menu itself. */
  label: string
  className?: string
  menuClassName?: string
}

export function Dropdown({ trigger, items, align = 'end', label, className, menuClassName }: DropdownProps) {
  const [open, setOpen] = useState(false)
  const [activeIndex, setActiveIndex] = useState(-1)
  const rootRef = useRef<HTMLDivElement>(null)
  const menuRef = useRef<HTMLDivElement>(null)
  const itemRefs = useRef<(HTMLButtonElement | null)[]>([])

  const enabled = items.map((it, i) => (it.disabled ? -1 : i)).filter(i => i >= 0)

  const close = useCallback((restoreFocus = true) => {
    setOpen(false)
    setActiveIndex(-1)
    if (!restoreFocus) return
    // The trigger is the first focusable node inside the wrapper that isn't
    // part of the menu — the menu is unmounting on this tick, so anything
    // still in the DOM outside menuRef is the trigger.
    const root = rootRef.current
    if (!root) return
    const candidates = Array.from(root.querySelectorAll<HTMLElement>('button,[tabindex]:not([tabindex="-1"])'))
    const trigger = candidates.find(el => !menuRef.current?.contains(el))
    trigger?.focus()
  }, [])

  // Click-outside. Pointerdown rather than click so the menu closes before a
  // click on another control lands, which stops the "two clicks to move on"
  // feeling every hand-rolled version of this had.
  useEffect(() => {
    if (!open) return
    const onPointerDown = (e: PointerEvent) => {
      if (rootRef.current && !rootRef.current.contains(e.target as Node)) close(false)
    }
    document.addEventListener('pointerdown', onPointerDown)
    return () => document.removeEventListener('pointerdown', onPointerDown)
  }, [open, close])

  // Move DOM focus to follow activeIndex, so the reader tracks the highlight.
  useEffect(() => {
    if (open && activeIndex >= 0) itemRefs.current[activeIndex]?.focus()
  }, [open, activeIndex])

  const step = (dir: 1 | -1) => {
    if (enabled.length === 0) return
    const pos = enabled.indexOf(activeIndex)
    const next = pos === -1
      ? (dir === 1 ? enabled[0] : enabled[enabled.length - 1])
      : enabled[(pos + dir + enabled.length) % enabled.length]
    setActiveIndex(next)
  }

  const onKeyDown = (e: React.KeyboardEvent) => {
    switch (e.key) {
      case 'Escape':   e.preventDefault(); close(); break
      case 'ArrowDown':e.preventDefault(); if (!open) setOpen(true); else step(1); break
      case 'ArrowUp':  e.preventDefault(); if (!open) setOpen(true); else step(-1); break
      case 'Home':     if (open) { e.preventDefault(); setActiveIndex(enabled[0]) } break
      case 'End':      if (open) { e.preventDefault(); setActiveIndex(enabled[enabled.length - 1]) } break
      case 'Tab':      if (open) close(false); break
    }
  }

  const activate = (item: DropdownItem) => {
    if (item.disabled) return
    item.onSelect?.()
    close()
  }

  return (
    <div ref={rootRef} className={cn('relative', className)} onKeyDown={onKeyDown}>
      {trigger({
        onClick: () => setOpen(v => !v),
        'aria-haspopup': 'menu',
        'aria-expanded': open,
      })}

      <AnimatePresence>
        {open && (
          <motion.div
            ref={menuRef}
            role="menu"
            aria-label={label}
            initial={{ opacity: 0, y: -4, scale: 0.98 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={{ opacity: 0, y: -4, scale: 0.98 }}
            transition={{ duration: 0.12, ease: [0.22, 1, 0.36, 1] }}
            className={cn(
              'absolute top-full mt-1.5 z-50 min-w-[13rem] p-1',
              'bg-surface-elevated border border-line rounded-xl [box-shadow:var(--surface-highlight),var(--shadow-md)]',
              align === 'end' ? 'right-0' : 'left-0',
              menuClassName,
            )}
          >
            {items.map((item, i) => (
              <div key={item.id}>
                {item.separatorBefore && <div className="my-1 h-px bg-[var(--border-subtle)]" />}
                <button
                  ref={el => { itemRefs.current[i] = el }}
                  role="menuitem"
                  type="button"
                  disabled={item.disabled}
                  // Roving tabindex: only the active item is tabbable, so Tab
                  // exits the menu instead of walking every entry.
                  tabIndex={activeIndex === i ? 0 : -1}
                  onClick={() => activate(item)}
                  onMouseEnter={() => !item.disabled && setActiveIndex(i)}
                  className={cn(
                    'w-full flex items-center gap-2.5 px-2.5 py-1.5 rounded-md text-left',
                    'text-sm transition-colors duration-fast ease-out',
                    'disabled:opacity-40 disabled:pointer-events-none',
                    item.destructive ? 'text-danger hover:bg-danger-soft' : 'text-content-secondary hover:bg-surface hover:text-content',
                    activeIndex === i && (item.destructive ? 'bg-danger-soft' : 'bg-surface text-content'),
                  )}
                >
                  {item.icon && <span className="shrink-0" aria-hidden="true">{item.icon}</span>}
                  <span className="flex-1 min-w-0 truncate">{item.label}</span>
                  {item.meta && <span className="text-2xs text-content-tertiary shrink-0">{item.meta}</span>}
                  {item.selected && <Check className="w-3.5 h-3.5 shrink-0 text-[var(--color-accent-light)]" aria-hidden="true" />}
                </button>
              </div>
            ))}
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  )
}
