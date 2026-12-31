import type { ReactNode } from 'react'
import { AlertTriangle, Info } from 'lucide-react'
import { cn } from './cn'

const LOOK = {
  info: { box: 'border-line bg-surface', icon: 'text-info' },
  warning: { box: 'border-line bg-surface', icon: 'text-warning' },
  danger: { box: 'border-danger-border bg-danger-soft', icon: 'text-danger' },
}

/** A sentence the page has to say, with something to do about it. A warning that
 *  comes up later is read out by a screen reader. */
export function Notice({ tone = 'info', children, action }: { tone?: keyof typeof LOOK; children: ReactNode; action?: ReactNode }) {
  const Icon = tone === 'info' ? Info : AlertTriangle
  return (
    <div role={tone === 'info' ? undefined : 'alert'} className={cn('flex items-start gap-3 rounded-lg border px-4 py-3', LOOK[tone].box)}>
      <Icon className={cn('mt-0.5 h-4 w-4 shrink-0', LOOK[tone].icon)} aria-hidden="true" />
      <div className="min-w-0 flex-1 text-sm text-content-secondary">{children}</div>
      {action && <div className="shrink-0">{action}</div>}
    </div>
  )
}
