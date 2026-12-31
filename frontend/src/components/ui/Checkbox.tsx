import type { ReactNode } from 'react'

/** Something to tick, with what it means beside it. */
export function Checkbox({ id, checked, onChange, children }: {
  id?: string
  checked: boolean
  onChange: (checked: boolean) => void
  children: ReactNode
}) {
  return (
    <label className="flex cursor-pointer items-start gap-2.5 text-sm text-content">
      <input
        id={id}
        type="checkbox"
        checked={checked}
        onChange={(e) => onChange(e.target.checked)}
        className="mt-0.5 h-4 w-4 shrink-0 accent-[var(--color-accent)]"
      />
      <span className="min-w-0">{children}</span>
    </label>
  )
}
