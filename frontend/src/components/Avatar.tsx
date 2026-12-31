import { useState } from 'react'
import { cn } from './ui'

const SIZES = { xs: 'h-6 w-6 text-2xs', sm: 'h-8 w-8 text-xs', md: 'h-10 w-10 text-sm', lg: 'h-20 w-20 text-2xl' }

/** Somebody's picture, or the first letter of their name. It never says more
 *  than the text beside it, so a screen reader skips it. */
export default function Avatar({ name, src, size = 'sm', className }: {
  name: string
  /** An address on this server, or "". */
  src?: string | null
  size?: keyof typeof SIZES
  className?: string
}) {
  const [broken, setBroken] = useState('')
  return (
    <span
      aria-hidden
      className={cn(
        'inline-flex shrink-0 select-none items-center justify-center overflow-hidden rounded-full bg-surface-elevated font-semibold text-content ring-1 ring-[var(--border-strong)]',
        SIZES[size], className,
      )}
    >
      {src && src !== broken
        ? <img src={src} alt="" className="h-full w-full object-cover" onError={() => setBroken(src)} />
        : ([...name.trim()][0] ?? '?').toUpperCase()}
    </span>
  )
}
