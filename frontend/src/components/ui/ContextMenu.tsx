import { useEffect, useLayoutEffect, useRef, useState, type KeyboardEvent, type ReactNode } from 'react'
import { createPortal } from 'react-dom'
import { Check } from 'lucide-react'
import { cn } from './cn'
import type { DropdownItem } from './Dropdown'
import { overlayHost } from './overlay'

export interface ContextMenuProps {
  /** Where it opens, in the window; null while it is closed. */
  at: { x: number; y: number } | null
  onClose: () => void
  /** Says what the menu is about. */
  title: ReactNode
  label: string
  items: DropdownItem[]
}

/**
 * A menu at a point: for a right click, and for a row's "more" button.
 *
 * It is measured before it is painted and moved so that all of it is on the
 * screen. Arrow keys move, Home and End jump, Escape and Tab close; closing by
 * keyboard gives the focus back to where it was.
 */
export function ContextMenu({ at, onClose, title, label, items }: ContextMenuProps) {
  const box = useRef<HTMLDivElement>(null)
  const before = useRef<HTMLElement | null>(null)
  const [place, setPlace] = useState<{ left: number; top: number } | null>(null)
  const close = useRef(onClose)
  close.current = onClose

  useLayoutEffect(() => {
    if (!at || !box.current) { setPlace(null); return }
    const { offsetWidth: w, offsetHeight: h } = box.current
    setPlace({
      left: Math.max(8, Math.min(at.x, window.innerWidth - w - 8)),
      top: Math.max(8, Math.min(at.y, window.innerHeight - h - 8)),
    })
  }, [at])

  useEffect(() => {
    if (!at) return
    before.current = document.activeElement as HTMLElement | null
    box.current?.focus({ preventScroll: true })
    const away = (e: Event) => { if (!box.current?.contains(e.target as Node)) close.current() }
    const over = () => close.current()
    document.addEventListener('pointerdown', away, true)
    document.addEventListener('scroll', away, true)
    window.addEventListener('resize', over)
    window.addEventListener('blur', over)
    return () => {
      document.removeEventListener('pointerdown', away, true)
      document.removeEventListener('scroll', away, true)
      window.removeEventListener('resize', over)
      window.removeEventListener('blur', over)
    }
  }, [at])

  if (!at) return null

  const onKeyDown = (e: KeyboardEvent) => {
    const all = Array.from(box.current?.querySelectorAll<HTMLButtonElement>('button:not(:disabled)') ?? [])
    const now = all.indexOf(document.activeElement as HTMLButtonElement)
    const go = (i: number) => { e.preventDefault(); all[(i + all.length) % all.length]?.focus() }
    switch (e.key) {
      case 'ArrowDown': go(now + 1); break
      case 'ArrowUp': go(now < 0 ? -1 : now - 1); break
      case 'Home': go(0); break
      case 'End': go(-1); break
      case 'Escape':
      case 'Tab':
        e.preventDefault()
        e.stopPropagation()
        onClose()
        before.current?.focus({ preventScroll: true })
    }
  }

  return createPortal(
    <div
      ref={box}
      role="menu"
      aria-label={label}
      tabIndex={-1}
      onKeyDown={onKeyDown}
      onContextMenu={(e) => e.preventDefault()}
      style={place ?? { left: 0, top: 0, visibility: 'hidden' }}
      className="fixed z-[180] max-h-[calc(100dvh-16px)] w-60 overflow-y-auto rounded-xl border border-line bg-surface-elevated p-1 outline-none [box-shadow:var(--surface-highlight),var(--shadow-lg)]"
    >
      <p className="truncate border-b border-line-subtle px-2.5 pb-2 pt-1.5 text-xs font-medium text-content-tertiary">{title}</p>
      <div className="pt-1">
        {items.map((item) => (
          <div key={item.id}>
            {item.separatorBefore && <div className="my-1 h-px bg-[var(--border-subtle)]" />}
            <button
              type="button"
              role={item.selected === undefined ? 'menuitem' : 'menuitemradio'}
              aria-checked={item.selected}
              tabIndex={-1}
              disabled={item.disabled}
              // The focus goes back first: a dialog that opens now remembers
              // where to return it.
              onClick={() => { before.current?.focus({ preventScroll: true }); onClose(); item.onSelect?.() }}
              className={cn(
                'flex w-full items-center gap-2.5 rounded-md px-2.5 py-1.5 text-left text-sm outline-none transition-colors duration-fast ease-out',
                'disabled:pointer-events-none disabled:opacity-40',
                item.destructive
                  ? 'text-danger hover:bg-danger-soft focus:bg-danger-soft'
                  : 'text-content-secondary hover:bg-surface hover:text-content focus:bg-surface focus:text-content',
              )}
            >
              {item.icon && <span className="shrink-0" aria-hidden>{item.icon}</span>}
              <span className="min-w-0 flex-1 truncate">{item.label}</span>
              {item.meta && <span className="shrink-0 text-2xs text-content-tertiary">{item.meta}</span>}
              {item.selected && <Check className="h-3.5 w-3.5 shrink-0 text-[var(--color-accent-light)]" aria-hidden />}
            </button>
          </div>
        ))}
      </div>
    </div>,
    overlayHost(),
  )
}
