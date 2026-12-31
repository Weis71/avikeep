import { useCallback, useEffect, useRef, useState, type ReactNode } from 'react'
import { useSearchParams } from 'react-router-dom'
import { Copy, Search, X } from 'lucide-react'
import { useLanguage } from '../../context/LanguageContext'
import { useToast } from '../../context/ToastContext'
import { useSlow } from '../../hooks/useSlow'
import { adminErrorText } from '../../utils/adminError'
import { copyText } from '../links/LinkCard'
import { ActionDialog, Button, IconButton, Input, Notice, PageHeader, Skeleton, cn, type ActionDialogProps } from '../ui'
import { UNITS, type Size } from './sizes'

/*
 * What the pages of Administration are made of.
 */

export function AdminPage({ title, description, actions, back, children, testId }: {
  title: ReactNode
  description?: ReactNode
  actions?: ReactNode
  /** The way back up, for a page about one thing of a list. */
  back?: ReactNode
  children: ReactNode
  testId: string
}) {
  const { t } = useLanguage()
  return (
    <div className="mx-auto w-full max-w-6xl space-y-5 px-5 pb-12 sm:px-8" data-testid={testId}>
      <PageHeader flush eyebrow={back ?? t('menu.administration')} title={title} description={description} actions={actions} />
      {children}
    </div>
  )
}

/** Stands where an answer will be, or says why there is none. */
export function Missing({ error, onRetry, busy, rows = 4 }: { error: unknown; onRetry: () => void; busy?: boolean; rows?: number }) {
  const { t } = useLanguage()
  const slow = useSlow(!error)
  if (error) {
    return (
      <Notice tone="danger" action={<Button size="sm" onClick={onRetry} loading={busy}>{t('common.retry')}</Button>}>
        {adminErrorText(error, t)}
      </Notice>
    )
  }
  return slow ? <div className="space-y-3" aria-busy="true">{Array.from({ length: rows }, (_, i) => <Skeleton key={i} height="h-14" />)}</div> : null
}

// ── Tables ──────────────────────────────────────────────────────────────────

export interface Column { label: string; className?: string; hidden?: boolean }

/** A list with columns. On a phone only the first one and the actions stay; the
 *  first one then says what matters of the others. */
export function Table({ label, columns, children, busy }: { label: string; columns: Column[]; children: ReactNode; busy?: boolean }) {
  return (
    <div className="overflow-hidden rounded-xl border border-line bg-surface [box-shadow:var(--surface-highlight),var(--shadow-sm)]">
      <table aria-label={label} aria-busy={busy} className={cn('w-full table-fixed text-left transition-opacity duration-base', busy && 'opacity-60')}>
        <thead className="border-b border-line-subtle bg-[var(--bg-glass)]">
          <tr>
            {columns.map((c) => (
              <th key={c.label} scope="col" className={cn('eyebrow px-4 py-2.5', c.className)}>
                {c.hidden ? <span className="sr-only">{c.label}</span> : c.label}
              </th>
            ))}
          </tr>
        </thead>
        <tbody className="divide-y divide-[var(--border-subtle)]">{children}</tbody>
      </table>
    </div>
  )
}

export const ROW = 'transition-colors duration-fast hover:bg-surface-hover'
export const CELL = 'px-4 py-3 text-sm text-content-secondary'

/** Facts about one thing: what it is, and the value. */
export function Facts({ facts }: { facts: [label: string, value: ReactNode][] }) {
  return (
    <dl className="grid gap-x-8 gap-y-3 sm:grid-cols-2">
      {facts.map(([label, value]) => (
        <div key={label} className="min-w-0">
          <dt className="text-xs text-content-tertiary">{label}</dt>
          <dd className="mt-0.5 break-words text-sm text-content">{value}</dd>
        </div>
      ))}
    </dl>
  )
}

// ── What a list is narrowed to ──────────────────────────────────────────────

/** Filters, kept in the address: a list one comes back to shows the same. */
export function useFilters<K extends string>(names: readonly K[]) {
  const [params, setParams] = useSearchParams()
  const set = useCallback((change: Partial<Record<K, string>>) => {
    setParams((was) => {
      const next = new URLSearchParams(was)
      for (const [name, value] of Object.entries(change) as [K, string][]) {
        if (value) next.set(name, value)
        else next.delete(name)
      }
      return next
    }, { replace: true })
  }, [setParams])
  const values = Object.fromEntries(names.map((n) => [n, params.get(n) ?? ''])) as Record<K, string>
  return { values, set, any: names.some((n) => values[n]) }
}

/** Looks for what is typed a moment after the last letter. */
export function SearchField({ value, onChange, label, className }: { value: string; onChange: (v: string) => void; label: string; className?: string }) {
  const { t } = useLanguage()
  const [text, setText] = useState(value)
  const tell = useRef(onChange)
  tell.current = onChange
  useEffect(() => setText(value), [value])
  useEffect(() => {
    if (text.trim() === value) return
    const timer = setTimeout(() => tell.current(text.trim()), 300)
    return () => clearTimeout(timer)
  }, [text, value])
  return (
    <Input
      type="search"
      aria-label={label}
      placeholder={label}
      value={text}
      maxLength={100}
      autoComplete="off"
      spellCheck={false}
      onChange={(e) => setText(e.target.value)}
      leadingIcon={<Search className="h-4 w-4" />}
      trailingSlot={text && <IconButton size="sm" label={t('admin.clearSearch')} onClick={() => { setText(''); onChange('') }}><X className="h-3.5 w-3.5" /></IconButton>}
      className="[&::-webkit-search-cancel-button]:hidden"
      containerClassName={className}
    />
  )
}

// ── Windows ─────────────────────────────────────────────────────────────────

export { useWindow } from '../ui'

/** A window of Administration that does something, with its words for what can go wrong. */
export function Doing(props: Omit<ActionDialogProps, 'errorText'>) {
  const { t } = useLanguage()
  return <ActionDialog {...props} errorText={(err) => adminErrorText(err, t)} />
}

// ── Sizes one types ─────────────────────────────────────────────────────────

export { bytesOf, sizeOf } from './sizes'

export function SizeField({ id, label, ariaLabel, hint, value, onChange, disabled, error, perSecond }: {
  id: string
  label?: string
  /** Instead of a label that is seen. */
  ariaLabel?: string
  hint?: string
  value: Size
  onChange: (v: Size) => void
  disabled?: boolean
  error?: string
  perSecond?: boolean
}) {
  const { t } = useLanguage()
  return (
    <Input
      id={id}
      label={label}
      aria-label={ariaLabel}
      hint={hint}
      error={error}
      value={value.text}
      inputMode="decimal"
      autoComplete="off"
      placeholder={t('admin.noLimit')}
      disabled={disabled}
      onChange={(e) => onChange({ ...value, text: e.target.value })}
      className="!pr-24"
      trailingSlot={(
        <select
          aria-label={t('admin.unit')}
          value={value.unit}
          disabled={disabled}
          onChange={(e) => onChange({ ...value, unit: Number(e.target.value) })}
          className="h-7 rounded-md border-0 bg-transparent pr-1 text-right text-sm text-content-secondary outline-none focus-visible:ring-2 focus-visible:ring-[var(--color-accent)]"
        >
          {UNITS.map(([name, unit]) => <option key={name} value={unit}>{perSecond ? `${name}/s` : name}</option>)}
        </select>
      )}
    />
  )
}

// ── A secret that is shown once ─────────────────────────────────────────────

/** A code to pass on or to write down. */
export function Code({ value, label, testId }: { value: string; label: string; testId?: string }) {
  const { t } = useLanguage()
  const { showToast } = useToast()
  const copy = () => copyText(value).then(() => showToast(t('admin.copied'))).catch(() => showToast(t('share.link.copyFailed'), 'error'))
  return (
    <div className="flex items-center gap-2 rounded-xl border border-line bg-surface-elevated px-4 py-3">
      <code aria-label={label} data-testid={testId} className="min-w-0 flex-1 select-all break-all font-mono text-sm tracking-wide text-content">{value}</code>
      <IconButton size="sm" label={t('admin.copy')} onClick={copy}><Copy className="h-4 w-4" /></IconButton>
    </div>
  )
}
