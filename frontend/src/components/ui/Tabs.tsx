import { useRef, type KeyboardEvent, type ReactNode } from 'react'
import { cn } from './cn'

// ─── Tabs ───────────────────────────────────────────────────────────────────

export interface TabDef<K extends string> {
  key: K
  label: string
  icon?: ReactNode
  /** Trailing count or note, already formatted. */
  badge?: string
}

/** WAI-ARIA tabs: arrow keys move between tabs, only the selected one is in the tab order. */
export function TabBar<K extends string>({
  tabs, value, onChange, label, idBase,
}: { tabs: TabDef<K>[]; value: K; onChange: (k: K) => void; label: string; idBase: string }) {
  const refs = useRef<(HTMLButtonElement | null)[]>([])
  const onKey = (e: KeyboardEvent, i: number) => {
    const last = tabs.length - 1
    const j = e.key === 'ArrowRight' ? (i === last ? 0 : i + 1)
      : e.key === 'ArrowLeft' ? (i === 0 ? last : i - 1)
        : e.key === 'Home' ? 0
          : e.key === 'End' ? last
            : -1
    if (j < 0) return
    e.preventDefault()
    onChange(tabs[j].key)
    refs.current[j]?.focus()
  }
  return (
    // The base line is an inset shadow, not a border: the selected tab's underline
    // then covers it without overflowing the row, and a row that overflows by
    // even 1px in a scroll container shows a stray vertical scrollbar.
    <div role="tablist" aria-label={label} className="flex items-end gap-1 overflow-x-auto overflow-y-hidden shadow-[inset_0_-1px_0_var(--border-default)] [scrollbar-width:none]">
      {tabs.map((tab, i) => {
        const selected = tab.key === value
        return (
          <button
            key={tab.key}
            ref={(el) => { refs.current[i] = el }}
            type="button"
            role="tab"
            id={`${idBase}-tab-${tab.key}`}
            aria-selected={selected}
            aria-controls={`${idBase}-panel-${tab.key}`}
            tabIndex={selected ? 0 : -1}
            onClick={() => onChange(tab.key)}
            onKeyDown={(e) => onKey(e, i)}
            className={cn(
              'inline-flex h-10 shrink-0 items-center gap-2 border-b-2 px-3 text-sm font-medium',
              'transition-colors duration-fast ease-out',
              selected
                ? 'border-[color:var(--text-primary)] text-content'
                : 'border-transparent text-content-tertiary hover:text-content',
            )}
          >
            {tab.icon && <span aria-hidden="true">{tab.icon}</span>}
            {tab.label}
            {tab.badge && (
              <span className="rounded-full border border-line px-1.5 py-px text-2xs tabular-nums text-content-secondary">
                {tab.badge}
              </span>
            )}
          </button>
        )
      })}
    </div>
  )
}

// ─── Segmented toggle ───────────────────────────────────────────────────────

/** With an icon, an option shows that and says its label. */
export function Segmented<K extends string>({
  options, value, onChange, label,
}: { options: { key: K; label: string; icon?: ReactNode }[]; value: K; onChange: (k: K) => void; label: string }) {
  return (
    <div role="group" aria-label={label} className="inline-flex shrink-0 rounded-md border border-line bg-surface p-0.5">
      {options.map((o) => {
        const selected = o.key === value
        return (
          <button
            key={o.key}
            type="button"
            aria-pressed={selected}
            aria-label={o.icon ? o.label : undefined}
            title={o.icon ? o.label : undefined}
            onClick={() => onChange(o.key)}
            className={cn(
              'h-7 rounded-[5px] px-2.5 text-xs font-medium transition-colors duration-fast ease-out',
              selected ? 'bg-surface-selected text-content' : 'text-content-tertiary hover:text-content',
            )}
          >
            {o.icon ?? o.label}
          </button>
        )
      })}
    </div>
  )
}
