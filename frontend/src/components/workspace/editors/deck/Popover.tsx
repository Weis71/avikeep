// deck/Popover.tsx — the toolbar's small menus and the colour picker.
//
// Anchored under their button (absolute, no portal: the toolbar wraps rather
// than scrolls, so nothing clips them). Buttons inside never take focus on
// mouse down, so text selected on the slide stays selected while a colour or
// a size is picked.

import { useEffect, useRef, useState, type ReactNode } from 'react'
import { ChevronDown } from 'lucide-react'
import { cn } from '../../../ui'

/** Keeps the text selection on the slide when a toolbar control is pressed. */
export const keepSelection = (e: React.MouseEvent) => e.preventDefault()

export function ToolButton({ label, active, disabled, onClick, children, className }: {
  label: string; active?: boolean; disabled?: boolean; onClick?: () => void; children: ReactNode; className?: string
}) {
  return (
    <button
      type="button"
      title={label}
      aria-label={label}
      aria-pressed={active === undefined ? undefined : active}
      disabled={disabled}
      onMouseDown={keepSelection}
      onClick={onClick}
      className={cn(
        'h-8 min-w-8 px-1.5 inline-flex items-center justify-center gap-1 rounded-md text-content-secondary',
        'transition-colors duration-fast ease-out hover:bg-surface-elevated hover:text-content',
        'disabled:opacity-40 disabled:pointer-events-none',
        active && 'bg-surface-elevated text-content ring-1 ring-line-strong',
        className,
      )}
    >
      {children}
    </button>
  )
}

export function Popover({ label, button, children, disabled, align = 'start', width }: {
  label: string
  button: ReactNode
  children: (close: () => void) => ReactNode
  disabled?: boolean
  align?: 'start' | 'end'
  width?: number
}) {
  const [open, setOpen] = useState(false)
  const root = useRef<HTMLDivElement>(null)
  useEffect(() => {
    if (!open) return
    const down = (e: PointerEvent) => { if (!root.current?.contains(e.target as Node)) setOpen(false) }
    const key = (e: KeyboardEvent) => { if (e.key === 'Escape') { e.stopPropagation(); setOpen(false) } }
    document.addEventListener('pointerdown', down)
    document.addEventListener('keydown', key, true)
    return () => { document.removeEventListener('pointerdown', down); document.removeEventListener('keydown', key, true) }
  }, [open])
  return (
    <div ref={root} className="relative inline-flex">
      <button
        type="button"
        title={label}
        aria-label={label}
        aria-haspopup="true"
        aria-expanded={open}
        disabled={disabled}
        onMouseDown={keepSelection}
        onClick={() => setOpen((o) => !o)}
        className={cn(
          'h-8 px-1.5 inline-flex items-center gap-0.5 rounded-md text-content-secondary',
          'transition-colors duration-fast ease-out hover:bg-surface-elevated hover:text-content',
          'disabled:opacity-40 disabled:pointer-events-none',
          open && 'bg-surface-elevated text-content',
        )}
      >
        {button}
        <ChevronDown className="w-3 h-3 opacity-60" aria-hidden="true" />
      </button>
      {open && (
        <div
          role="dialog"
          aria-label={label}
          onMouseDown={(e) => { if (!(e.target instanceof HTMLInputElement) && !(e.target instanceof HTMLSelectElement)) e.preventDefault() }}
          style={width ? { width } : undefined}
          className={cn(
            'absolute top-full mt-1 z-50 rounded-lg border border-line bg-surface shadow-md p-1.5',
            align === 'end' ? 'right-0' : 'left-0',
          )}
        >
          {children(() => setOpen(false))}
        </div>
      )}
    </div>
  )
}

export function MenuItem({ icon, label, onClick, active, danger, shortcut }: {
  icon?: ReactNode; label: string; onClick: () => void; active?: boolean; danger?: boolean; shortcut?: string
}) {
  return (
    <button
      type="button"
      onMouseDown={keepSelection}
      onClick={onClick}
      className={cn(
        'w-full flex items-center gap-2 px-2 py-1.5 rounded-md text-sm text-left whitespace-nowrap',
        'hover:bg-surface-elevated',
        danger ? 'text-danger' : 'text-content',
        active && 'bg-surface-elevated font-medium',
      )}
    >
      {icon && <span className="w-4 h-4 inline-flex items-center justify-center text-content-secondary" aria-hidden="true">{icon}</span>}
      <span className="flex-1">{label}</span>
      {shortcut && <span className="text-2xs text-content-muted tabular-nums">{shortcut}</span>}
    </button>
  )
}

// Office's standard palette: a grey ramp, then the ten standard colours.
const GREYS = ['#ffffff', '#f2f2f2', '#d9d9d9', '#bfbfbf', '#a6a6a6', '#808080', '#595959', '#404040', '#262626', '#000000']
const STANDARD = ['#c00000', '#ff0000', '#ffc000', '#ffff00', '#92d050', '#00b050', '#00b0f0', '#0070c0', '#002060', '#7030a0']

export function ColorGrid({ value, deckColors, noneLabel, customLabel, deckLabel, onPick, onNone }: {
  value?: string
  deckColors: string[]
  noneLabel?: string
  customLabel: string
  deckLabel: string
  onPick: (hex: string) => void
  onNone?: () => void
}) {
  const swatch = (c: string) => (
    <button
      key={c}
      type="button"
      title={c}
      aria-label={c}
      onMouseDown={keepSelection}
      onClick={() => onPick(c)}
      className={cn('w-5 h-5 rounded-sm border border-line hover:scale-110 transition-transform duration-fast', value === c && 'ring-2 ring-[var(--color-accent)] ring-offset-1')}
      style={{ background: c }}
    />
  )
  return (
    <div className="w-[236px] space-y-2 p-1">
      {onNone && noneLabel && (
        <button type="button" onMouseDown={keepSelection} onClick={onNone} className="w-full text-left text-sm px-2 py-1 rounded-md hover:bg-surface-elevated text-content">
          {noneLabel}
        </button>
      )}
      {deckColors.length > 0 && (
        <div>
          <div className="text-2xs text-content-muted px-0.5 pb-1">{deckLabel}</div>
          <div className="grid grid-cols-10 gap-1">{deckColors.slice(0, 10).map(swatch)}</div>
        </div>
      )}
      <div className="grid grid-cols-10 gap-1">{GREYS.map(swatch)}</div>
      <div className="grid grid-cols-10 gap-1">{STANDARD.map(swatch)}</div>
      <label className="flex items-center gap-2 text-sm text-content px-0.5 cursor-pointer">
        <input
          type="color"
          value={value && /^#[0-9a-f]{6}$/i.test(value) ? value : '#000000'}
          onChange={(e) => onPick(e.target.value.toLowerCase())}
          className="w-6 h-6 p-0 border border-line rounded-sm bg-transparent cursor-pointer"
        />
        {customLabel}
      </label>
    </div>
  )
}

/** A colour button: an icon with the current colour as a bar under it. */
export function ColorButtonFace({ icon, color }: { icon: ReactNode; color?: string | null }) {
  return (
    <span className="inline-flex flex-col items-center leading-none">
      {icon}
      <span className="mt-0.5 w-4 h-[3px] rounded-sm border border-line" style={{ background: color ?? 'transparent' }} />
    </span>
  )
}
