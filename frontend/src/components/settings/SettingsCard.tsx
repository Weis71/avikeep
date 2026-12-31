import { Children, type ReactNode } from 'react'
import type { LucideIcon } from 'lucide-react'
import { Card } from '../ui'

/** One topic of the settings. */
export default function SettingsCard({ icon: Icon, title, badge, description, children, testId }: {
  icon?: LucideIcon
  title: string
  badge?: ReactNode
  description?: ReactNode
  children?: ReactNode
  testId?: string
}) {
  return (
    <Card padding="lg" data-testid={testId}>
      <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1.5">
        <h2 className="flex min-w-0 items-center gap-2 text-base font-semibold text-content">
          {Icon && <Icon className="h-4 w-4 shrink-0 text-content-tertiary" aria-hidden />}
          {title}
        </h2>
        {badge}
      </div>
      {description && <div className="mt-1.5 max-w-[72ch] text-sm leading-relaxed text-content-secondary">{description}</div>}
      {Children.toArray(children).length > 0 && <div className="mt-5">{children}</div>}
    </Card>
  )
}

/** One line of a list inside such a card: a device, a passkey, a sign-in. */
export function SettingsRow({ icon: Icon, title, badges, detail, action, tone = 'neutral' }: {
  icon?: LucideIcon
  title: ReactNode
  badges?: ReactNode
  detail?: ReactNode
  action?: ReactNode
  tone?: 'neutral' | 'success' | 'danger'
}) {
  const color = { neutral: 'text-content-tertiary', success: 'text-success', danger: 'text-danger' }[tone]
  return (
    <li className="flex items-center gap-3 rounded-lg border border-line-subtle bg-surface-elevated p-3">
      {Icon && <Icon className={`h-4 w-4 shrink-0 ${color}`} aria-hidden />}
      <div className="min-w-0 flex-1">
        <p className="flex flex-wrap items-center gap-x-2 gap-y-1 text-sm text-content">
          <span className="min-w-0 max-w-full truncate">{title}</span>
          {badges}
        </p>
        {detail && <p className="mt-0.5 break-words text-xs text-content-tertiary">{detail}</p>}
      </div>
      {action && <div className="flex shrink-0 items-center gap-1.5">{action}</div>}
    </li>
  )
}
