import { forwardRef } from 'react'
import { Eye, EyeOff } from 'lucide-react'
import { cn } from '../ui'
import { PIN_MAX, sanitizePin } from '../../utils/vaultPin'

const fieldCls =
  'w-full px-3 py-3 rounded-xl text-lg tracking-[0.3em] text-center font-mono dark:bg-white/5 bg-gray-50 border dark:border-white/10 border-gray-300 dark:text-white text-gray-900 outline-none focus:border-[var(--color-accent)] transition-colors disabled:opacity-50'

/** A PIN (or authenticator code) field: digits only, never autofilled, with
 * an optional show/hide button. The visible placeholder is not a label, so
 * `label` names the field for screen readers. */
export const PinField = forwardRef<HTMLInputElement, {
  value: string
  onChange: (v: string) => void
  label: string
  placeholder?: string
  max?: number
  show?: boolean
  onToggleShow?: () => void
  toggleLabel?: string
  onEnter?: () => void
  autoFocus?: boolean
  disabled?: boolean
  /** 'one-time-code' for an authenticator code; PINs are never autofilled. */
  autoComplete?: 'off' | 'one-time-code'
  id?: string
}>(function PinField({
  value, onChange, label, placeholder, max = PIN_MAX, show = false, onToggleShow, toggleLabel, onEnter, autoFocus, disabled,
  autoComplete = 'off', id,
}, ref) {
  return (
    <div className="relative">
      <input
        ref={ref}
        id={id}
        type={show ? 'text' : 'password'}
        inputMode="numeric"
        value={value}
        onChange={(e) => onChange(sanitizePin(e.target.value, max))}
        onKeyDown={(e) => { if (e.key === 'Enter' && onEnter) { e.preventDefault(); onEnter() } }}
        placeholder={placeholder}
        aria-label={label}
        className={cn(fieldCls, onToggleShow && 'pr-10')}
        autoFocus={autoFocus}
        autoComplete={autoComplete}
        spellCheck={false}
        disabled={disabled}
        maxLength={max}
      />
      {onToggleShow && (
        <button
          type="button"
          onClick={onToggleShow}
          aria-label={toggleLabel}
          aria-pressed={show}
          className="absolute right-3 top-1/2 -translate-y-1/2 text-gray-500 hover:text-content transition-colors"
          tabIndex={-1}
        >
          {show ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
        </button>
      )}
    </div>
  )
})

/** The account password, for "Forgot PIN". The browser may fill it. */
export function PasswordField({ id, value, onChange, label, onEnter, autoFocus, disabled }: {
  id?: string
  value: string
  onChange: (v: string) => void
  label: string
  onEnter?: () => void
  autoFocus?: boolean
  disabled?: boolean
}) {
  return (
    <input
      id={id}
      type="password"
      value={value}
      onChange={(e) => onChange(e.target.value.slice(0, 1024))}
      onKeyDown={(e) => { if (e.key === 'Enter' && onEnter) { e.preventDefault(); onEnter() } }}
      placeholder={label}
      aria-label={label}
      autoComplete="current-password"
      autoFocus={autoFocus}
      disabled={disabled}
      className="w-full px-3 py-3 rounded-xl text-sm dark:bg-white/5 bg-gray-50 border dark:border-white/10 border-gray-300 dark:text-white text-gray-900 outline-none focus:border-[var(--color-accent)] transition-colors disabled:opacity-50"
    />
  )
}

export const primaryBtnCls =
  'w-full px-4 py-3 rounded-xl text-sm font-semibold disabled:opacity-50 disabled:cursor-not-allowed transition-transform hover:-translate-y-px bg-[color:var(--btn-primary-bg)] text-[color:var(--btn-primary-fg)] hover:bg-[color:var(--btn-primary-hover)]'

export const linkBtnCls = 'text-xs text-gray-500 hover:text-content transition-colors'
