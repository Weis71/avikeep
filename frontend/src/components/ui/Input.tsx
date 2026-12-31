import { forwardRef, useId } from 'react'
import type { InputHTMLAttributes, TextareaHTMLAttributes, SelectHTMLAttributes, ReactNode } from 'react'
import { ChevronDown } from 'lucide-react'
import { cn } from './cn'
import { CONTROL_HEIGHT } from './Button'
import type { ButtonSize } from './Button'

/**
 * Input / Textarea / Select.
 *
 * All three share Field, which owns the label, hint and error chrome. That
 * sharing is the point: previously each form in the app invented its own
 * label spacing and error colour, so no two forms agreed.
 *
 * Field also wires the accessibility relationships that hand-written markup
 * almost always omits — htmlFor, aria-describedby, aria-invalid, and
 * role="alert" on the error so a screen reader announces validation failures
 * instead of leaving them purely visual.
 */

const CONTROL_BASE =
  'w-full bg-surface-elevated text-content placeholder:text-content-muted ' +
  'border border-line rounded-md ' +
  'transition-colors duration-fast ease-out ' +
  'hover:border-line-strong ' +
  'focus:border-[var(--color-accent)] focus:outline-none ' +
  'disabled:opacity-50 disabled:pointer-events-none'

const INVALID = 'border-danger-border focus:border-danger'

interface FieldProps {
  label?: string
  /** Helper text under the control. Hidden while an error is showing. */
  hint?: string
  error?: string
  required?: boolean
  /** Set by the control so the label's htmlFor points at the right node. */
  htmlFor: string
  describedBy?: string
  children: ReactNode
  className?: string
}

function Field({ label, hint, error, required, htmlFor, describedBy, children, className }: FieldProps) {
  return (
    <div className={cn('flex flex-col gap-1.5', className)}>
      {label && (
        <label htmlFor={htmlFor} className="text-xs font-medium text-content-secondary">
          {label}
          {/* aria-hidden: `required` on the control already announces this.
              The asterisk is a visual affordance only, so reading it aloud
              would just be noise. */}
          {required && <span className="text-danger ml-0.5" aria-hidden="true">*</span>}
        </label>
      )}
      {children}
      {error
        ? <p id={describedBy} role="alert" className="text-xs text-danger">{error}</p>
        : hint
          ? <p id={describedBy} className="text-xs text-content-tertiary">{hint}</p>
          : null}
    </div>
  )
}

export interface InputProps extends Omit<InputHTMLAttributes<HTMLInputElement>, 'size'> {
  label?: string
  hint?: string
  error?: string
  size?: ButtonSize
  /** Icon rendered inside the field, left side. Padding adjusts around it. */
  leadingIcon?: ReactNode
  /** Usually a reveal/clear IconButton. */
  trailingSlot?: ReactNode
  containerClassName?: string
}

export const Input = forwardRef<HTMLInputElement, InputProps>(function Input(
  { label, hint, error, size = 'md', leadingIcon, trailingSlot,
    className, containerClassName, id, required, ...rest },
  ref,
) {
  const auto = useId()
  const inputId = id ?? auto
  const describedBy = hint || error ? `${inputId}-desc` : undefined

  return (
    <Field label={label} hint={hint} error={error} required={required}
           htmlFor={inputId} describedBy={describedBy} className={containerClassName}>
      <div className="relative flex items-center">
        {leadingIcon && (
          <span className="absolute left-3 flex items-center pointer-events-none text-content-tertiary" aria-hidden="true">
            {leadingIcon}
          </span>
        )}
        <input
          ref={ref}
          id={inputId}
          required={required}
          aria-invalid={error ? true : undefined}
          aria-describedby={describedBy}
          className={cn(
            CONTROL_BASE, CONTROL_HEIGHT[size], 'text-sm',
            leadingIcon ? 'pl-9' : 'pl-3',
            trailingSlot ? 'pr-10' : 'pr-3',
            error && INVALID,
            className,
          )}
          {...rest}
        />
        {trailingSlot && (
          <span className="absolute right-1.5 flex items-center">{trailingSlot}</span>
        )}
      </div>
    </Field>
  )
})

export interface TextareaProps extends TextareaHTMLAttributes<HTMLTextAreaElement> {
  label?: string
  hint?: string
  error?: string
  containerClassName?: string
}

export const Textarea = forwardRef<HTMLTextAreaElement, TextareaProps>(function Textarea(
  { label, hint, error, className, containerClassName, id, required, rows = 4, ...rest },
  ref,
) {
  const auto = useId()
  const areaId = id ?? auto
  const describedBy = hint || error ? `${areaId}-desc` : undefined

  return (
    <Field label={label} hint={hint} error={error} required={required}
           htmlFor={areaId} describedBy={describedBy} className={containerClassName}>
      <textarea
        ref={ref}
        id={areaId}
        rows={rows}
        required={required}
        aria-invalid={error ? true : undefined}
        aria-describedby={describedBy}
        // resize-y only: horizontal resizing breaks every layout it lives in.
        className={cn(CONTROL_BASE, 'px-3 py-2 text-sm resize-y', error && INVALID, className)}
        {...rest}
      />
    </Field>
  )
})

export interface SelectOption {
  value: string
  label: string
  disabled?: boolean
}

export interface SelectProps extends Omit<SelectHTMLAttributes<HTMLSelectElement>, 'size' | 'children'> {
  label?: string
  hint?: string
  error?: string
  size?: ButtonSize
  options: SelectOption[]
  /** Shown as a disabled first entry when the value is empty. */
  placeholder?: string
  containerClassName?: string
}

/**
 * Native <select>, deliberately.
 *
 * A custom listbox would match the visual language more tightly, but it also
 * means reimplementing type-ahead, mobile pickers and screen-reader semantics
 * that the platform already gets right. The chevron is ours; the behaviour is
 * the browser's. Dropdown (in Dropdown.tsx) covers the cases that genuinely
 * need custom rendering, like icons or multi-line rows.
 */
export const Select = forwardRef<HTMLSelectElement, SelectProps>(function Select(
  { label, hint, error, size = 'md', options, placeholder,
    className, containerClassName, id, required, value, ...rest },
  ref,
) {
  const auto = useId()
  const selectId = id ?? auto
  const describedBy = hint || error ? `${selectId}-desc` : undefined

  return (
    <Field label={label} hint={hint} error={error} required={required}
           htmlFor={selectId} describedBy={describedBy} className={containerClassName}>
      <div className="relative flex items-center">
        <select
          ref={ref}
          id={selectId}
          required={required}
          value={value}
          aria-invalid={error ? true : undefined}
          aria-describedby={describedBy}
          className={cn(
            CONTROL_BASE, CONTROL_HEIGHT[size],
            'appearance-none pl-3 pr-9 text-sm cursor-pointer',
            error && INVALID, className,
          )}
          {...rest}
        >
          {placeholder && <option value="" disabled>{placeholder}</option>}
          {options.map(o => (
            <option key={o.value} value={o.value} disabled={o.disabled}>{o.label}</option>
          ))}
        </select>
        <ChevronDown
          className="absolute right-3 w-4 h-4 pointer-events-none text-content-tertiary"
          aria-hidden="true"
        />
      </div>
    </Field>
  )
})
