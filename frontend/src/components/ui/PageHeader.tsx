import type { ReactNode } from 'react'
import { cn } from './cn'

/**
 * PageHeader / PageBody / SectionLabel — the frame every module sits in.
 *
 * Before this, each module drew its own top: Files had a sticky bar plus a
 * second title, Space Lens and AVIkeep AI had an icon tile with a subtitle,
 * Settings had its own bar again. Same product, five different headers, none
 * lined up. Now a page is always:
 *
 *     EYEBROW            (where you are — the product, or a folder trail)
 *     Title              (what this page is)
 *     One line of context                          [actions]
 *
 * with the same padding and the same baseline on every screen, so moving
 * between products never makes the layout jump.
 */

export interface PageHeaderProps {
  /** Small uppercase line above the title: the product name or a breadcrumb trail. */
  eyebrow?: ReactNode
  title: ReactNode
  /** One line of context under the title. Stats and counts belong here. */
  description?: ReactNode
  /** Right-aligned controls. Wraps under the title on narrow screens. */
  actions?: ReactNode
  /**
   * For a page that already pads its own content: drops the header's own
   * horizontal padding and bottom spacing so the header lines up with what is
   * below it and the parent decides the gap (a `space-y-*` or a margin).
   * Passing a `px-*` through className instead would lose to the built-in one,
   * because Tailwind emits `px-8` after `px-0` in the stylesheet.
   */
  flush?: boolean
  /**
   * `display` sets the title at the display step (40px, Inter's display cut)
   * for the few pages that greet rather than label (Home). Default: the
   * standard page title (26px).
   */
  size?: 'default' | 'display'
  className?: string
}

export function PageHeader({ eyebrow, title, description, actions, flush, size = 'default', className }: PageHeaderProps) {
  return (
    <header
      className={cn(
        'flex flex-col gap-4 pt-6 lg:flex-row lg:items-end lg:justify-between lg:pt-8',
        flush ? 'pb-0' : 'px-5 pb-5 sm:px-8',
        className,
      )}
    >
      <div className="min-w-0">
        {eyebrow && (
          <div className="eyebrow mb-2.5 flex min-w-0 flex-wrap items-center gap-x-1.5 gap-y-1">{eyebrow}</div>
        )}
        <h1
          className={cn(
            'truncate font-semibold text-content',
            size === 'display' ? 'text-display tracking-[-0.032em]' : 'text-title tracking-[-0.024em]',
          )}
        >
          {title}
        </h1>
        {description && (
          <div className="mt-1.5 max-w-[92ch] text-sm text-content-tertiary">{description}</div>
        )}
      </div>
      {actions && <div className="flex shrink-0 flex-wrap items-center gap-2">{actions}</div>}
    </header>
  )
}

/** Standard horizontal gutter + bottom room, so content lines up with the header. */
export function PageBody({ className, children }: { className?: string; children: ReactNode }) {
  return <div className={cn('px-5 pb-10 sm:px-8', className)}>{children}</div>
}

/**
 * Names a group inside a page. Same voice as the header eyebrow, so a page
 * reads as one hierarchy: eyebrow, title, then labelled sections.
 */
export function SectionLabel({
  children, count, action, className,
}: { children: ReactNode; count?: number; action?: ReactNode; className?: string }) {
  return (
    <div className={cn('mb-3 flex items-center justify-between gap-3', className)}>
      <h2 className="eyebrow flex items-center gap-2">
        {children}
        {count !== undefined && (
          <span className="num rounded-full bg-surface-elevated px-1.5 py-px text-2xs font-medium normal-case tracking-normal text-content-secondary">
            {count}
          </span>
        )}
      </h2>
      {action}
    </div>
  )
}
