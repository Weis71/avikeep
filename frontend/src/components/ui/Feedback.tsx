import type { HTMLAttributes, ReactNode } from 'react'
import { Loader2 } from 'lucide-react'
import BrandKnot from '../BrandKnot'
import { useLanguage } from '../../context/LanguageContext'
import { cn } from './cn'

/**
 * Spinner, Skeleton, Divider and EmptyState — the "nothing to show yet"
 * vocabulary.
 *
 * The audit found four uses of animate-pulse in the whole app and two literal
 * "Loading..." strings, which means most screens simply showed nothing while
 * they fetched. A blank panel reads as broken; a skeleton reads as fast, even
 * at identical latency, because it tells the user the shape of what's coming.
 */

export type SpinnerSize = 'xs' | 'sm' | 'md' | 'lg'

const SPINNER_SIZE: Record<SpinnerSize, string> = {
  xs: 'w-3 h-3',
  sm: 'w-4 h-4',
  md: 'w-5 h-5',
  lg: 'w-8 h-8',
}

export interface SpinnerProps {
  size?: SpinnerSize
  className?: string
  /** Announced to assistive tech; "Loading" when it is left out. Pass null for
   *  purely decorative spinners. */
  label?: string | null
}

export function Spinner({ size = 'sm', className, label }: SpinnerProps) {
  const { t } = useLanguage()
  return (
    <>
      <Loader2
        className={cn('animate-spin text-content-tertiary', SPINNER_SIZE[size], className)}
        aria-hidden="true"
      />
      {/* Visually hidden live text. Without it a spinner is a silent, endless
          nothing for a screen-reader user. */}
      {label !== null && <span className="sr-only" role="status">{label ?? t('common.loading')}</span>}
    </>
  )
}

export interface SkeletonProps extends HTMLAttributes<HTMLDivElement> {
  /** Tailwind width class, e.g. "w-32" or "w-full". */
  width?: string
  height?: string
  /** Pill shape for avatars and circular placeholders. */
  circle?: boolean
}

export function Skeleton({ width = 'w-full', height = 'h-4', circle, className, ...rest }: SkeletonProps) {
  return (
    <div
      // aria-hidden: the surrounding region should own the loading
      // announcement (see SkeletonText / the list wrappers). Announcing every
      // individual bar would flood the reader.
      aria-hidden="true"
      className={cn(
        'animate-pulse bg-surface-elevated',
        circle ? 'rounded-full' : 'rounded-sm',
        width, height, className,
      )}
      {...rest}
    />
  )
}

export interface SkeletonTextProps {
  /** Number of lines. The last one is shortened, as real text would be. */
  lines?: number
  className?: string
}

export function SkeletonText({ lines = 3, className }: SkeletonTextProps) {
  const { t } = useLanguage()
  return (
    <div className={cn('space-y-2', className)} role="status" aria-label={t('common.loading')}>
      {Array.from({ length: lines }, (_, i) => (
        <Skeleton key={i} height="h-3.5" width={i === lines - 1 ? 'w-2/3' : 'w-full'} />
      ))}
    </div>
  )
}

/**
 * Row placeholder matching the app's standard list geometry (icon, two lines
 * of text, trailing action). Screens get a believable loading state from one
 * line of code, which is the only way skeletons actually get adopted.
 */
export function SkeletonRow({ count = 5 }: { count?: number }) {
  const { t } = useLanguage()
  return (
    <div className="space-y-1.5" role="status" aria-label={t('common.loading')}>
      {Array.from({ length: count }, (_, i) => (
        <div key={i} className="flex items-center gap-3 p-3 rounded-md border border-line-subtle">
          <Skeleton circle width="w-8" height="h-8" />
          <div className="flex-1 space-y-1.5">
            <Skeleton height="h-3.5" width="w-1/3" />
            <Skeleton height="h-3" width="w-1/2" />
          </div>
          <Skeleton height="h-7" width="w-16" />
        </div>
      ))}
    </div>
  )
}

export interface DividerProps {
  orientation?: 'horizontal' | 'vertical'
  /** Centred text inside the rule, e.g. "or". */
  label?: string
  className?: string
}

export function Divider({ orientation = 'horizontal', label, className }: DividerProps) {
  if (orientation === 'vertical') {
    return <span role="separator" aria-orientation="vertical" className={cn('w-px self-stretch bg-[var(--border-subtle)]', className)} />
  }
  if (label) {
    return (
      <div className={cn('flex items-center gap-3', className)}>
        <span className="h-px flex-1 bg-[var(--border-subtle)]" />
        <span className="text-2xs uppercase tracking-wide text-content-tertiary">{label}</span>
        <span className="h-px flex-1 bg-[var(--border-subtle)]" />
      </div>
    )
  }
  return <hr className={cn('border-0 h-px bg-[var(--border-subtle)]', className)} />
}

export interface EmptyStateProps {
  icon?: ReactNode
  title: string
  description?: string
  /** Primary action. An empty state without a way out is just a dead end. */
  action?: ReactNode
  secondaryAction?: ReactNode
  /** `sm` for empty states inside a panel, `md` for a full page. */
  size?: 'sm' | 'md'
  className?: string
}

export function EmptyState({
  icon, title, description, action, secondaryAction, size = 'md', className,
}: EmptyStateProps) {
  const compact = size === 'sm'
  return (
    <div
      className={cn(
        'flex flex-col items-center justify-center text-center',
        compact ? 'py-8 px-4' : 'py-16 px-6',
        className,
      )}
    >
      {icon && (
        // Graphite: on a full-page empty state the icon sits at the crossing of
        // a large, faint AVIkeep knot, so an empty screen still carries the brand
        // (the official mark, not a redrawing). Panels keep the plain chip.
        <div
          className={cn('relative grid place-items-center', compact ? 'mb-4' : 'mb-5 h-28 w-36')}
          aria-hidden="true"
        >
          {!compact && (
            <BrandKnot className="absolute inset-0 h-full w-full text-content opacity-[0.07]" />
          )}
          <div
            className={cn(
              'relative flex items-center justify-center rounded-full',
              'bg-surface-elevated text-content-tertiary ring-1 ring-[var(--border-default)]',
              '[box-shadow:var(--surface-highlight),var(--shadow-sm)]',
              compact ? 'w-10 h-10' : 'w-12 h-12',
            )}
          >
            {icon}
          </div>
        </div>
      )}
      <h3 className={cn('font-semibold tracking-[-0.01em] text-content', compact ? 'text-sm' : 'text-lg')}>
        {title}
      </h3>
      {description && (
        <p className={cn(
          'text-content-tertiary mt-1.5 max-w-sm',
          compact ? 'text-xs' : 'text-sm',
        )}>
          {description}
        </p>
      )}
      {(action || secondaryAction) && (
        <div className="flex items-center gap-2 mt-5">
          {action}
          {secondaryAction}
        </div>
      )}
    </div>
  )
}
