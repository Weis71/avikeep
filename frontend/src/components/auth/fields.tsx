import { useState } from 'react'
import { AlertTriangle, Check, Eye, EyeOff, Lock, X } from 'lucide-react'
import { useLanguage } from '../../context/LanguageContext'
import { LENGTH_LEAST } from '../../utils/passwordPolicy'
import { BITS_LEAST, estimateStrength } from '../../utils/passwordStrength'
import { ACCENT_TEXT, FIELD_HEIGHT, FOCUS_RING, INK, INK_DIM, INK_FAINT, floatingLabel, shell } from './authStyles'

/**
 * A text input with a floating label that doubles as its placeholder: the
 * label rests where the placeholder would be and lifts when there is content
 * or focus, so a field is always named, never "named by a placeholder that
 * vanishes".
 */
export function AuthField({
  icon: Icon, label, type = 'text', value, onChange, onBlur, required, disabled, autoComplete, spellCheck,
  id, name, mono, inputMode, autoFocus, invalid, describedBy, trailing,
}: {
  icon: React.ElementType
  label: string
  type?: string
  value: string
  onChange: (v: string) => void
  /** Called when the field loses focus (to check the value then). */
  onBlur?: () => void
  required?: boolean
  disabled?: boolean
  autoComplete?: string
  spellCheck?: boolean
  id?: string
  name?: string
  mono?: boolean
  inputMode?: 'text' | 'email' | 'numeric'
  autoFocus?: boolean
  invalid?: boolean
  describedBy?: string
  trailing?: React.ReactNode
}) {
  const [focused, setFocused] = useState(false)
  const active = focused || value.length > 0
  return (
    <div className="relative rounded-xl transition duration-200" style={shell({ focused, invalid })}>
      <Icon
        aria-hidden
        className="pointer-events-none absolute left-4 top-1/2 h-[17px] w-[17px] -translate-y-1/2 transition-colors duration-200"
        style={{ color: focused ? ACCENT_TEXT : 'var(--text-tertiary)' }}
      />
      <input
        id={id}
        name={name}
        type={type}
        value={value}
        onChange={(e) => onChange(e.target.value)}
        onFocus={() => setFocused(true)}
        onBlur={() => { setFocused(false); onBlur?.() }}
        required={required}
        disabled={disabled}
        autoComplete={autoComplete}
        spellCheck={spellCheck}
        inputMode={inputMode}
        autoFocus={autoFocus}
        aria-invalid={invalid || undefined}
        aria-describedby={describedBy}
        className={`w-full bg-transparent pl-11 text-base outline-none focus-visible:shadow-none ${trailing ? 'pr-12' : 'pr-4'} ${mono ? 'font-mono tracking-wider' : ''}`}
        style={{ height: FIELD_HEIGHT, paddingTop: 17, color: INK }}
      />
      <label
        htmlFor={id}
        className="pointer-events-none absolute left-11 select-none transition duration-200"
        style={floatingLabel(active, focused)}
      >
        {label}
      </label>
      {trailing}
    </div>
  )
}

/**
 * A password input with a show/hide toggle that the keyboard can reach (it used
 * to be skipped by Tab, so anyone not using a mouse could not check what they
 * typed) and a Caps Lock warning: the usual reason a correct password "does not
 * work".
 */
export function PasswordField({
  value, onChange, label, id, name, autoComplete = 'current-password', minLength, required = true,
  invalid, describedBy, autoFocus,
}: {
  value: string
  onChange: (v: string) => void
  label: string
  id?: string
  name?: string
  autoComplete?: string
  minLength?: number
  required?: boolean
  invalid?: boolean
  describedBy?: string
  autoFocus?: boolean
}) {
  const { t } = useLanguage()
  const [visible, setVisible] = useState(false)
  const [focused, setFocused] = useState(false)
  const [caps, setCaps] = useState(false)
  const active = focused || value.length > 0
  const capsId = id ? `${id}-caps` : undefined

  const noteCaps = (e: React.KeyboardEvent) => setCaps(e.getModifierState?.('CapsLock') ?? false)

  return (
    <div>
      <div className="relative rounded-xl transition duration-200" style={shell({ focused, invalid })}>
        <Lock
          aria-hidden
          className="pointer-events-none absolute left-4 top-1/2 h-[17px] w-[17px] -translate-y-1/2 transition-colors duration-200"
          style={{ color: focused ? ACCENT_TEXT : 'var(--text-tertiary)' }}
        />
        <input
          id={id}
          name={name}
          type={visible ? 'text' : 'password'}
          value={value}
          onChange={(e) => onChange(e.target.value)}
          onFocus={() => setFocused(true)}
          onBlur={() => { setFocused(false); setCaps(false) }}
          onKeyDown={noteCaps}
          onKeyUp={noteCaps}
          required={required}
          minLength={minLength}
          autoComplete={autoComplete}
          autoFocus={autoFocus}
          aria-invalid={invalid || undefined}
          aria-describedby={[describedBy, caps ? capsId : undefined].filter(Boolean).join(' ') || undefined}
          className="w-full bg-transparent pl-11 pr-12 text-base outline-none focus-visible:shadow-none"
          style={{ height: FIELD_HEIGHT, paddingTop: 17, color: INK }}
        />
        <label
          htmlFor={id}
          className="pointer-events-none absolute left-11 select-none transition duration-200"
          style={floatingLabel(active, focused)}
        >
          {label}
        </label>
        <button
          type="button"
          onClick={() => setVisible((v) => !v)}
          aria-pressed={visible}
          aria-label={visible ? t('login.hidePassword') : t('login.showPassword')}
          title={visible ? t('login.hidePassword') : t('login.showPassword')}
          className={`absolute right-2 top-1/2 grid h-9 w-9 -translate-y-1/2 place-items-center rounded-lg transition-colors hover:bg-line-subtle ${FOCUS_RING}`}
          style={{ color: INK_FAINT }}
        >
          {visible ? <EyeOff className="h-4 w-4" aria-hidden /> : <Eye className="h-4 w-4" aria-hidden />}
        </button>
      </div>
      {caps && (
        <p id={capsId} role="status" className="mt-1.5 flex items-center gap-1.5 pl-1 text-2xs" style={{ color: 'var(--color-warning)' }}>
          <AlertTriangle className="h-3 w-3 shrink-0" aria-hidden />
          {t('login.capsLock')}
        </p>
      )}
    </div>
  )
}

const STRENGTH = [
  { label: 'profile.strengthWeak', color: 'var(--color-danger)' },
  { label: 'profile.strengthFair', color: 'var(--color-warning)' },
  { label: 'profile.strengthGood', color: 'var(--color-accent)' },
  { label: 'profile.strengthStrong', color: 'var(--color-success)' },
  { label: 'login.strengthExcellent', color: 'var(--color-success)' },
] as const

/**
 * How strong a new password is, and the two things asked of it
 * (utils/passwordPolicy.ts), while there is something typed.
 * @param about the person's name and address: a password made of them is weak
 */
export function PasswordMeter({ password, about = [] }: { password: string; about?: readonly string[] }) {
  const { t } = useLanguage()
  if (!password) return null
  const { bits, score } = estimateStrength(password, about)
  const { label, color } = STRENGTH[score]
  const rules = [
    { label: 'pwRule.length', met: [...password].length >= LENGTH_LEAST },
    { label: 'pwRule.hard', met: bits >= BITS_LEAST },
  ] as const
  return (
    <div className="mt-3 px-1" aria-live="polite">
      <div className="mb-2.5 flex items-center gap-3">
        <div className="flex flex-1 gap-1" aria-hidden>
          {STRENGTH.map((s, i) => (
            <span
              key={s.label}
              className="h-1.5 flex-1 rounded-full transition-colors duration-300"
              style={{ background: i <= score ? color : 'var(--border-default)' }}
            />
          ))}
        </div>
        <span className="text-xs font-medium" style={{ color }}>{t(label)}</span>
      </div>
      <ul className="flex flex-wrap gap-x-4 gap-y-1">
        {rules.map((rule) => (
          <li key={rule.label} className="flex items-center gap-2 text-xs" style={{ color: rule.met ? INK_DIM : INK_FAINT }}>
            {rule.met
              ? <Check className="h-3.5 w-3.5 shrink-0" style={{ color: 'var(--color-success)' }} aria-label={t('login.ruleMet')} />
              : <X className="h-3.5 w-3.5 shrink-0" style={{ color: 'var(--text-tertiary)' }} aria-label={t('login.ruleNotMet')} />}
            <span>{t(rule.label)}</span>
          </li>
        ))}
      </ul>
    </div>
  )
}
