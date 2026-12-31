import type { ButtonHTMLAttributes, HTMLAttributes, ReactNode } from 'react'
import { X } from 'lucide-react'
import { useLanguage } from '../../context/LanguageContext'
import { cn } from './cn'

/**
 * Badge and Chip — visually similar, semantically opposite.
 *
 *   Badge  static. States the status of something ("Weak", "3 items").
 *   Chip   interactive. Toggles a filter or removes a selection.
 *
 * Keeping them apart matters for more than tidiness: the audit found status
 * pills built as <div>s with onClick, which are invisible to keyboard users
 * and unannounced by screen readers. Chip renders a real <button> with
 * aria-pressed; Badge renders a <span> and never takes focus.
 *
 * Tones map onto the semantic colour tokens, so the ~95 raw hex literals that
 * were used for status colours (#34d399, #fbbf24, #fb7185 …) collapse into a
 * single `tone` prop that follows the theme.
 */

export type Tone = 'neutral' | 'accent' | 'success' | 'warning' | 'danger' | 'info'

const TONE: Record<Tone, string> = {
  neutral: 'bg-surface-elevated text-content-secondary border-line',
  accent:  'bg-[color:var(--sel-bg)] text-[color:var(--sel-fg)] border-[color:var(--sel-border)]',
  success: 'bg-success-soft text-success border-success-border',
  warning: 'bg-warning-soft text-warning border-warning-border',
  danger:  'bg-danger-soft text-danger border-danger-border',
  info:    'bg-info-soft text-info border-info-border',
}

export interface BadgeProps extends HTMLAttributes<HTMLSpanElement> {
  tone?: Tone
  /** Small filled circle before the label — for live/health status. */
  dot?: boolean
  icon?: ReactNode
}

export function Badge({ tone = 'neutral', dot, icon, className, children, ...rest }: BadgeProps) {
  return (
    <span
      className={cn(
        'inline-flex items-center gap-1.5 border rounded-sm',
        'px-2 py-0.5 text-2xs font-semibold whitespace-nowrap',
        TONE[tone], className,
      )}
      {...rest}
    >
      {dot && <span className="w-1.5 h-1.5 rounded-full bg-current shrink-0" aria-hidden="true" />}
      {icon}
      {children}
    </span>
  )
}

export interface ChipProps extends Omit<ButtonHTMLAttributes<HTMLButtonElement>, 'onSelect'> {
  /** Drives both styling and aria-pressed. */
  selected?: boolean
  tone?: Tone
  icon?: ReactNode
  /** Shows a remove affordance. Fires instead of onClick when clicked. */
  onRemove?: () => void
  /** Trailing count, e.g. the number of items in a Space. */
  count?: number
}

export function Chip({
  selected, tone = 'neutral', icon, onRemove, count,
  className, children, ...rest
}: ChipProps) {
  const { t } = useLanguage()
  return (
    <button
      type="button"
      // aria-pressed is what turns this from "a button" into "a toggle that is
      // currently on" for a screen reader — the difference between a filter
      // being discoverable and being guesswork.
      aria-pressed={selected}
      className={cn(
        'inline-flex items-center gap-1.5 border rounded-full',
        'h-7 px-2.5 text-xs font-medium whitespace-nowrap',
        'transition-colors duration-fast ease-out',
        selected
          ? TONE[tone === 'neutral' ? 'accent' : tone]
          : 'bg-transparent text-content-secondary border-line hover:border-line-strong hover:text-content',
        className,
      )}
      {...rest}
    >
      {icon}
      {children}
      {count !== undefined && (
        <span className="text-content-tertiary tabular-nums">{count}</span>
      )}
      {onRemove && (
        // A nested <button> would be invalid inside a <button>, so this is a
        // span with an explicit role and keyboard handler.
        <span
          role="button"
          tabIndex={0}
          aria-label={t('common.remove')}
          onClick={e => { e.stopPropagation(); onRemove() }}
          onKeyDown={e => {
            if (e.key === 'Enter' || e.key === ' ') {
              e.preventDefault(); e.stopPropagation(); onRemove()
            }
          }}
          className="ml-0.5 -mr-1 p-0.5 rounded-full hover:bg-black/20 cursor-pointer"
        >
          <X className="w-3 h-3" />
        </span>
      )}
    </button>
  )
}
