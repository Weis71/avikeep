import type { ReactNode } from 'react'
import { NavLink } from 'react-router-dom'
import { cn } from '../ui/cn'

/*
 * The second level of navigation, beside the rail: what there is inside Files
 * or inside Administration.
 */

export function Panel({ label, foot, className, children }: { label: string; foot?: ReactNode; className?: string; children: ReactNode }) {
  return (
    <aside aria-label={label} className={cn('flex w-60 shrink-0 flex-col border-r border-[var(--hairline)] bg-surface-base', className)}>
      <div className="flex-1 space-y-6 overflow-auto px-3 pb-4 pt-6 lg:pt-8">{children}</div>
      {foot && <div className="space-y-2.5 p-3">{foot}</div>}
    </aside>
  )
}

export function PanelSection({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section aria-label={title}>
      <h2 className="eyebrow mb-1.5 px-3">{title}</h2>
      <div className="space-y-0.5">{children}</div>
    </section>
  )
}

export function PanelLink({ id, to, icon, end, active, badge, children }: {
  id: string
  to: string
  icon: ReactNode
  /** Only this very address, not what is below it. */
  end?: boolean
  /** Decided by the caller instead of the address. */
  active?: boolean
  badge?: ReactNode
  children: ReactNode
}) {
  return (
    <NavLink
      id={id}
      to={to}
      end={end}
      aria-current={active === undefined ? undefined : active ? 'page' : false}
      className={({ isActive }) => cn(
        'group relative flex h-9 w-full items-center gap-2.5 rounded-lg px-3 text-sm transition-colors duration-fast ease-out',
        active ?? isActive ? 'bg-[color:var(--sel-bg)] font-medium text-[color:var(--sel-fg)]' : 'text-content-secondary hover:bg-surface-hover hover:text-content',
      )}
    >
      {({ isActive }) => (
        <>
          {/* Says "here" without relying on colour alone. */}
          {(active ?? isActive) && <span aria-hidden className="absolute bottom-2 left-0 top-2 w-[2px] rounded-full bg-[color:var(--sel-fg)]" />}
          <span className="shrink-0 [&>svg]:h-4 [&>svg]:w-4" aria-hidden>{icon}</span>
          <span className="min-w-0 flex-1 truncate">{children}</span>
          {badge}
        </>
      )}
    </NavLink>
  )
}
