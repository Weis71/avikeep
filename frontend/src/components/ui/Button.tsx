import { forwardRef } from 'react'
import type { ButtonHTMLAttributes, ReactNode } from 'react'
import { Loader2 } from 'lucide-react'
import { cn } from './cn'

/**
 * Button / IconButton — the two most duplicated elements in the app.
 *
 * The audit counted 384 hand-written <button> tags and zero shared component,
 * which is why padding, radius, font size and hover treatment drifted apart
 * screen by screen. Everything a button can look like now lives here.
 *
 * Sizes are fixed-height rather than padding-derived. That is the single
 * detail that makes a toolbar look designed: a Button, an IconButton and an
 * Input of the same size sit on exactly the same baseline, so rows line up
 * without anyone nudging a margin.
 */

export type ButtonVariant = 'primary' | 'secondary' | 'ghost' | 'danger' | 'success' | 'subtle' | 'link'
export type ButtonSize = 'sm' | 'md' | 'lg'

/** Shared heights. Inputs use the same map — see Input.tsx. */
export const CONTROL_HEIGHT: Record<ButtonSize, string> = {
  sm: 'h-8',
  md: 'h-9',
  lg: 'h-11',
}

const VARIANT: Record<ButtonVariant, string> = {
  // The main action. With the default Ink accent it is the inverse of the
  // canvas (near-white on dark, near-black on light); a chosen accent colour
  // takes over via --btn-primary-* (see index.css). Reading tokens, not the raw
  // accent, is what stops a zinc accent from producing a button that looks
  // disabled.
  primary:
    'bg-[color:var(--btn-primary-bg)] text-[color:var(--btn-primary-fg)] border border-transparent shadow-xs ' +
    'hover:bg-[color:var(--btn-primary-hover)] active:bg-[color:var(--btn-primary-hover)]',
  // Bordered neutral — the default for anything that isn't the main action.
  secondary:
    'bg-surface-elevated text-content border border-line [box-shadow:var(--surface-highlight)] ' +
    'hover:border-line-strong hover:bg-surface',
  // No chrome until hovered. Toolbars, list-row actions, close buttons.
  ghost:
    'bg-transparent text-content-secondary border border-transparent ' +
    'hover:bg-surface-elevated hover:text-content',
  // Destructive. Tinted rather than filled: a wall of solid red reads as an
  // error state, not as an available action.
  danger:
    'bg-danger-soft text-danger border border-danger-border ' +
    'hover:bg-danger hover:text-white hover:border-danger',
  // Danger's counterpart, same tinted shape. For restorative actions that are
  // still consequential — Reactivate, Unban, Mark resolved — where `primary`
  // would say "this is the main thing to do here" and it isn't.
  success:
    'bg-success-soft text-success border border-success-border ' +
    'hover:bg-success hover:text-white hover:border-success',
  // Filled neutral, no border — for secondary actions inside already-bordered
  // containers, where another border would double up.
  subtle:
    'bg-surface-elevated text-content-secondary border border-transparent ' +
    'hover:text-content hover:bg-surface',
  // Text-only, for actions that sit inline with prose ("Forgot password?",
  // "Learn more"). It keeps the shared height and focus behaviour of a real
  // button while reading as a link — which is what the ~1 hand-written
  // underline-styled button in the app was reaching for.
  link:
    'bg-transparent border border-transparent text-[var(--color-accent-light)] ' +
    'underline underline-offset-2 decoration-[1.5px] ' +
    'hover:decoration-2 hover:text-[var(--color-accent)]',
}

const SIZE: Record<ButtonSize, string> = {
  sm: `${CONTROL_HEIGHT.sm} px-2.5 text-xs gap-1.5 rounded-md`,
  md: `${CONTROL_HEIGHT.md} px-3.5 text-sm gap-2 rounded-md`,
  lg: `${CONTROL_HEIGHT.lg} px-5 text-sm gap-2 rounded-lg`,
}

/** For `wrap`: the same box, which grows when the label takes a second line. */
const WRAP_SIZE: Record<ButtonSize, string> = {
  sm: 'min-h-8 px-2.5 py-1 text-xs gap-1.5 rounded-md',
  md: 'min-h-9 px-3.5 py-1.5 text-sm gap-2 rounded-md',
  lg: 'min-h-11 px-5 py-2 text-sm gap-2 rounded-lg',
}

/**
 * `link` needs its own sizes: a text link sitting inline with prose must not
 * carry a button's horizontal padding or fixed height, or it pushes the
 * surrounding sentence apart. Kept as a separate map rather than a `px-0`
 * override in the variant, because Tailwind emits `px-0` *before* `px-3.5`
 * in the stylesheet — the override would silently lose regardless of the
 * order the classes appear in the attribute.
 */
const LINK_SIZE: Record<ButtonSize, string> = {
  sm: 'text-xs gap-1 rounded-sm',
  md: 'text-sm gap-1.5 rounded-sm',
  lg: 'text-base gap-1.5 rounded-sm',
}

/** Every interactive control shares this. Keeps hover/disabled/motion uniform. */
const BASE =
  'inline-flex items-center justify-center font-medium whitespace-nowrap select-none ' +
  'transition-colors duration-fast ease-out active:translate-y-px ' +
  'disabled:opacity-50 disabled:pointer-events-none'

export interface ButtonProps extends ButtonHTMLAttributes<HTMLButtonElement> {
  variant?: ButtonVariant
  size?: ButtonSize
  /** Swaps content for a spinner and blocks interaction. */
  loading?: boolean
  /** Rendered before the label. Size it to the `size` prop's icon scale. */
  leadingIcon?: ReactNode
  trailingIcon?: ReactNode
  /** Stretches to the container width — common in forms and mobile sheets. */
  fullWidth?: boolean
  /** Lets a long label take a second line on a narrow phone, instead of pushing
   *  the page wider. For labels that are a phrase: German needs it first. */
  wrap?: boolean
}

export const Button = forwardRef<HTMLButtonElement, ButtonProps>(function Button(
  { variant = 'secondary', size = 'md', loading, leadingIcon, trailingIcon,
    fullWidth, wrap, className, children, disabled, type = 'button', ...rest },
  ref,
) {
  return (
    <button
      ref={ref}
      type={type}
      disabled={disabled || loading}
      // Screen readers otherwise announce a spinner-only button as unlabelled
      // and give no hint that the app is working.
      aria-busy={loading || undefined}
      className={cn(
        BASE,
        VARIANT[variant],
        variant === 'link' ? LINK_SIZE[size] : wrap ? WRAP_SIZE[size] : SIZE[size],
        wrap && '!whitespace-normal [&>svg]:shrink-0',
        fullWidth && 'w-full',
        className,
      )}
      {...rest}
    >
      {loading
        ? <Loader2 className="w-4 h-4 animate-spin" aria-hidden="true" />
        : leadingIcon}
      {children}
      {!loading && trailingIcon}
    </button>
  )
})

export interface IconButtonProps extends ButtonHTMLAttributes<HTMLButtonElement> {
  variant?: ButtonVariant
  size?: ButtonSize
  loading?: boolean
  /**
   * Required, not optional. An icon-only control has no text for a screen
   * reader to fall back on, and the audit found aria-label in 5 files out of
   * ~60 — making this mandatory is how that stops recurring.
   */
  label: string
  children: ReactNode
}

/** Square counterpart to Button: same heights, so they align in a row. */
export const IconButton = forwardRef<HTMLButtonElement, IconButtonProps>(function IconButton(
  { variant = 'ghost', size = 'md', loading, label, className, children, disabled, type = 'button', ...rest },
  ref,
) {
  const square: Record<ButtonSize, string> = {
    sm: 'h-8 w-8 rounded-md',
    md: 'h-9 w-9 rounded-md',
    lg: 'h-11 w-11 rounded-lg',
  }
  return (
    <button
      ref={ref}
      type={type}
      disabled={disabled || loading}
      aria-label={label}
      aria-busy={loading || undefined}
      title={label}
      className={cn(BASE, VARIANT[variant], square[size], className)}
      {...rest}
    >
      {loading
        ? <Loader2 className="w-4 h-4 animate-spin" aria-hidden="true" />
        : children}
    </button>
  )
})
