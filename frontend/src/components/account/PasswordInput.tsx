import { forwardRef, useState } from 'react'
import { Eye, EyeOff } from 'lucide-react'
import { IconButton, Input } from '../ui'
import type { InputProps } from '../ui/Input'
import { useLanguage } from '../../context/LanguageContext'

/** A password field for windows and settings, with a button to show what was
 *  typed. (The sign-in pages have their own, components/auth/fields.) */
export const PasswordInput = forwardRef<HTMLInputElement, Omit<InputProps, 'type' | 'trailingSlot'>>(function PasswordInput(props, ref) {
  const { t } = useLanguage()
  const [visible, setVisible] = useState(false)
  return (
    <Input
      ref={ref}
      autoComplete="current-password"
      {...props}
      type={visible ? 'text' : 'password'}
      trailingSlot={
        <IconButton size="sm" label={visible ? t('login.hidePassword') : t('login.showPassword')} onClick={() => setVisible((v) => !v)}>
          {visible ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
        </IconButton>
      }
    />
  )
})

/** The second factor next to a password: a code from the app, or a backup code. */
export function SecondFactorInput({ value, onChange, id, disabled }: {
  value: string
  onChange: (v: string) => void
  id?: string
  disabled?: boolean
}) {
  const { t } = useLanguage()
  return (
    <Input
      id={id}
      label={t('account.code.label')}
      hint={t('account.code.hint')}
      value={value}
      onChange={(e) => onChange(e.target.value.slice(0, 32))}
      autoComplete="one-time-code"
      autoCapitalize="none"
      spellCheck={false}
      disabled={disabled}
    />
  )
}
