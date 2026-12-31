import type { HTMLAttributes, ReactNode } from 'react'
import { cn } from './cn'

/**
 * Card — the app's default content container.
 *
 * Replaces `.glass` / `.glass-card`, which leaned on backdrop-filter. Depth
 * now comes from a solid surface plus a border and a shadow. That is
 * not only an aesthetic call: backdrop-filter forces
 * the element onto its own compositing layer and re-filters everything behind
 * it on each scroll frame, which is the main reason glassy dashboards feel
 * slightly heavy on mid-range hardware.
 *
 * `rounded-xl` here maps to --radius-lg, the "card" rung of the radius scale
 * (Tailwind's names are one step off ours; see tailwind.config.js). Dialogs
 * use 2xl (--radius-xl), controls md — so nesting reads correctly at a glance.
 */

export type CardPadding = 'none' | 'sm' | 'md' | 'lg'

const PADDING: Record<CardPadding, string> = {
  none: '',
  sm: 'p-3',
  md: 'p-4',
  lg: 'p-6',
}

export interface CardProps extends HTMLAttributes<HTMLDivElement> {
  padding?: CardPadding
  /** Adds hover feedback. Only for cards that are actually clickable. */
  interactive?: boolean
  /** Raises resting elevation — for cards that float above other cards. */
  elevated?: boolean
}

export function Card({ padding = 'md', interactive, elevated, className, children, ...rest }: CardProps) {
  return (
    <div
      className={cn(
        // Graphite: the surface colour with a faint wash of light across its
        // top (--card-sheen), at the card rung of the radius scale.
        'border border-line rounded-xl [background:var(--card-sheen),var(--bg-surface)]',
        // A 1px top highlight plus the elevation shadow: on a near-black canvas
        // the highlight is what actually separates a card from its background.
        elevated
          ? '[box-shadow:var(--surface-highlight),var(--shadow-md)]'
          : '[box-shadow:var(--surface-highlight),var(--shadow-sm)]',
        interactive &&
          'cursor-pointer transition-colors duration-fast ease-out ' +
          'hover:border-line-strong hover:bg-surface-elevated',
        PADDING[padding],
        className,
      )}
      {...rest}
    >
      {children}
    </div>
  )
}

export interface CardHeaderProps {
  title: ReactNode
  description?: ReactNode
  /** Trailing controls — keep to one or two; more belongs in a Dropdown. */
  actions?: ReactNode
  icon?: ReactNode
  className?: string
}

/**
 * Standard card heading. Exists so title size, description colour and the
 * gap between them are decided once — the audit found these three varying
 * independently across nearly every panel in the app.
 */
export function CardHeader({ title, description, actions, icon, className }: CardHeaderProps) {
  return (
    <div className={cn('flex items-start justify-between gap-3', className)}>
      <div className="flex items-start gap-2.5 min-w-0">
        {icon && <span className="shrink-0 mt-0.5 text-content-tertiary" aria-hidden="true">{icon}</span>}
        <div className="min-w-0">
          <h3 className="text-sm font-semibold text-content truncate">{title}</h3>
          {description && (
            <p className="text-xs text-content-tertiary mt-0.5">{description}</p>
          )}
        </div>
      </div>
      {actions && <div className="flex items-center gap-1.5 shrink-0">{actions}</div>}
    </div>
  )
}

/** Body slot. `mt-4` matches Card's own md padding so the rhythm stays even. */
export function CardBody({ className, children, ...rest }: HTMLAttributes<HTMLDivElement>) {
  return <div className={cn('mt-4', className)} {...rest}>{children}</div>
}

/** Footer with a hairline separator, for cards that end in actions. */
export function CardFooter({ className, children, ...rest }: HTMLAttributes<HTMLDivElement>) {
  return (
    <div className={cn('mt-4 pt-3 border-t border-line-subtle flex items-center gap-2', className)} {...rest}>
      {children}
    </div>
  )
}
