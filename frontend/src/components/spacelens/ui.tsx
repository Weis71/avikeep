/**
 * Charts: the usage bar, the column chart, ranked rows and a table with the same
 * numbers.
 *
 * Chart rules followed throughout (see the dataviz method):
 *   - one hue per file type, fixed order, from --viz-* (index.css, per theme);
 *   - thin marks with a 2px surface gap between fills;
 *   - figures are printed in text colours beside the marks, never in the mark
 *     colour, and every chart has a hover/focus readout plus a table twin;
 *   - a refresh dims the old render instead of blanking it.
 */
import { useId, useState, type KeyboardEvent, type ReactNode } from 'react'
import { Star, Users } from 'lucide-react'
import { useLanguage } from '../../context/LanguageContext'
import { cn } from '../ui'

/** A legend swatch. */
export function Swatch({ fill, className }: { fill: string; className?: string }) {
  return <span aria-hidden="true" className={cn('inline-block h-2.5 w-2.5 shrink-0 rounded-[3px]', className)} style={{ background: fill }} />
}

/** Small signs beside a name, each with words for a screen reader. */
export function Flags({ starred, shared }: { starred: boolean; shared: boolean }) {
  const { t } = useLanguage()
  const flag = (Icon: typeof Star, label: string) => (
    <span role="img" aria-label={label} title={label} className="shrink-0"><Icon className="h-3 w-3 text-content-tertiary" aria-hidden /></span>
  )
  if (!starred && !shared) return null
  return (
    <span className="flex shrink-0 items-center gap-1">
      {starred && flag(Star, t('lens.flag.starred'))}
      {shared && flag(Users, t('lens.flag.shared'))}
    </span>
  )
}

// ─── Usage bar ──────────────────────────────────────────────────────────────

export interface BarSegment {
  key: string
  label: string
  value: number
  fill: string
  /** Already-formatted readout for the hover box ("4.2 GB · 34%"). */
  readout: string
}

/**
 * A meter split by type: each segment is its share of `total` (the quota), and
 * the rest of the track is free space. No text inside; the list printed beside
 * it carries the figures, and the hover box repeats one of them.
 */
export function UsageBar({ segments, total, label }: { segments: BarSegment[]; total: number; label: string }) {
  const [hover, setHover] = useState<number | null>(null)
  const shown = segments.filter((s) => s.value > 0)
  const sum = shown.reduce((a, s) => a + s.value, 0)
  const scale = Math.max(total, sum, 1)
  const h = hover === null ? null : shown[hover]
  let left = 0
  const lefts = shown.map((s) => { const l = left; left += (s.value / scale) * 100; return l })
  return (
    <div className="relative" onMouseLeave={() => setHover(null)}>
      <div role="img" aria-label={label} className="flex h-2.5 w-full gap-[2px]">
        {shown.map((s, i) => (
          <span
            key={s.key}
            onMouseEnter={() => setHover(i)}
            className={cn(
              'h-full min-w-[3px] transition-opacity duration-fast ease-out first:rounded-l-full',
              hover !== null && hover !== i && 'opacity-50',
            )}
            style={{ flex: `0 1 ${(s.value / scale) * 100}%`, background: s.fill }}
          />
        ))}
        <span className="h-full flex-1 rounded-r-full first:rounded-l-full" style={{ background: 'var(--viz-track)' }} />
      </div>
      {h && hover !== null && (
        <div
          aria-hidden="true"
          className="pointer-events-none absolute bottom-full z-10 mb-2 whitespace-nowrap rounded-md border border-line bg-surface-overlay px-2.5 py-1.5 text-xs shadow-md"
          style={{
            left: `${Math.min(90, Math.max(10, lefts[hover] + ((h.value / scale) * 100) / 2))}%`,
            transform: 'translateX(-50%)',
          }}
        >
          <span className="font-medium text-content">{h.label}</span>
          <span className="text-content-tertiary"> · {h.readout}</span>
        </div>
      )}
    </div>
  )
}

// ─── Ranked row ─────────────────────────────────────────────────────────────

/** A name, a figure and a thin bar: for "largest folders" and "file formats". */
export function RankRow({
  icon, label, sub, value, share, fill = 'var(--viz-series)', onClick, title,
}: {
  icon?: ReactNode; label: string; sub?: string; value: string
  /** 0–1 of the longest bar in the list. */
  share: number
  fill?: string
  onClick?: () => void
  title?: string
}) {
  const body = (
    <>
      <span className="flex min-w-0 items-center gap-2.5">
        {icon}
        <span className="min-w-0">
          <span className="block truncate text-sm text-content" title={title ?? label}>{label}</span>
          {sub && <span className="block truncate text-2xs text-content-tertiary">{sub}</span>}
        </span>
      </span>
      <span className="self-center text-sm tabular-nums text-content">{value}</span>
      <span className="col-span-2 block h-1.5 w-full rounded-full" style={{ background: 'var(--viz-track)' }}>
        <span
          className="block h-full rounded-full"
          style={{ width: `${Math.max(share > 0 ? 1.5 : 0, Math.min(1, share) * 100)}%`, background: fill }}
        />
      </span>
    </>
  )
  const cls = 'grid w-full grid-cols-[minmax(0,1fr)_auto] items-start gap-x-3 gap-y-2 rounded-md px-2 py-2 text-left'
  return onClick ? (
    <button type="button" onClick={onClick} className={cn(cls, '-mx-2 w-[calc(100%+1rem)] transition-colors duration-fast ease-out hover:bg-surface-hover')}>
      {body}
    </button>
  ) : (
    <div className={cn(cls, '-mx-2 w-[calc(100%+1rem)]')}>{body}</div>
  )
}

// ─── Column chart ───────────────────────────────────────────────────────────

export interface ColumnPoint {
  key: string
  /** Axis label ("Dec"). */
  label: string
  /** Readout label when it should be longer than the axis one ("December 2026"). */
  title?: string
  value: number
  /** Tooltip line under the value ("Files: 3"). */
  detail?: string
  /** Print this point's label on the axis. */
  tick?: boolean
}

/**
 * Columns from a zero baseline, ≤24px wide with a 4px rounded top. Hover or
 * arrow keys pick a column and its value appears above it; the table view
 * (rendered by the caller) carries the same numbers for anyone who prefers it.
 */
export function ColumnChart({
  points, label, format, height = 148,
}: { points: ColumnPoint[]; label: string; format: (v: number) => string; height?: number }) {
  const [active, setActive] = useState<number | null>(null)
  const liveId = useId()
  const max = Math.max(0, ...points.map((p) => p.value))
  const n = points.length
  const a = active === null ? null : points[active]
  const move = (e: KeyboardEvent) => {
    if (!n) return
    const cur = active ?? (e.key === 'ArrowLeft' || e.key === 'End' ? n : -1)
    const next = e.key === 'ArrowRight' ? Math.min(n - 1, cur + 1)
      : e.key === 'ArrowLeft' ? Math.max(0, cur - 1)
        : e.key === 'Home' ? 0
          : e.key === 'End' ? n - 1
            : null
    if (next === null) return
    e.preventDefault()
    setActive(next)
  }
  // Keep the readout inside the chart at both ends.
  const align = active === null ? 'center' : active < 2 ? 'start' : active > n - 3 ? 'end' : 'center'
  return (
    <div className="relative">
      <div
        role="group"
        aria-label={label}
        aria-describedby={liveId}
        tabIndex={0}
        onKeyDown={move}
        onFocus={() => setActive((v) => v ?? n - 1)}
        onBlur={() => setActive(null)}
        onMouseLeave={() => setActive(null)}
        className="relative rounded-md outline-none"
      >
        <div className="relative" style={{ height }}>
          {/* The scale sits above the plot, so the tallest column never runs into it. */}
          <span aria-hidden="true" className="pointer-events-none absolute right-0 top-0 text-2xs leading-none tabular-nums text-content-tertiary">
            {max > 0 ? format(max) : ''}
          </span>
          {/* Recessive grid: the top line carries the scale, the baseline anchors the columns. */}
          <div className="absolute inset-x-0 bottom-0 top-4">
            <div className="pointer-events-none absolute inset-x-0 top-0 border-t border-dashed border-line-subtle" />
            <div className="pointer-events-none absolute inset-x-0 top-1/2 border-t border-dashed border-line-subtle" />
            <div className="absolute inset-0 flex items-end gap-[2px] border-b border-line">
              {points.map((p, i) => {
                const h = max > 0 ? (p.value / max) * 100 : 0
                return (
                  <div
                    key={p.key}
                    className="flex h-full min-w-0 flex-1 items-end justify-center"
                    onMouseEnter={() => setActive(i)}
                  >
                    {p.value > 0 && (
                      <div
                        className="w-full max-w-[24px] rounded-t-[4px] transition-colors duration-fast ease-out"
                        style={{
                          height: `${Math.max(2, h)}%`,
                          background: active === i ? 'var(--text-primary)' : 'var(--viz-series)',
                        }}
                      />
                    )}
                  </div>
                )
              })}
            </div>
            {a && (
              <div
                aria-hidden="true"
                className="pointer-events-none absolute z-10 whitespace-nowrap rounded-md border border-line bg-surface-overlay px-2.5 py-1.5 text-xs shadow-md"
                style={{
                  bottom: `calc(${max > 0 ? Math.max(2, (a.value / max) * 100) : 0}% + 8px)`,
                  left: `${((active! + 0.5) / n) * 100}%`,
                  transform: align === 'start' ? 'translateX(-12px)' : align === 'end' ? 'translateX(calc(-100% + 12px))' : 'translateX(-50%)',
                }}
              >
                <div className="font-medium text-content">{a.title ?? a.label}</div>
                <div className="tabular-nums text-content-secondary">{format(a.value)}</div>
                {a.detail && <div className="text-content-tertiary">{a.detail}</div>}
              </div>
            )}
          </div>
        </div>
        <div className="mt-1.5 flex gap-[2px]" aria-hidden="true">
          {points.map((p) => (
            <div key={p.key} className="relative h-4 min-w-0 flex-1">
              {p.tick && (
                <span className="absolute left-1/2 top-0 -translate-x-1/2 whitespace-nowrap text-2xs text-content-tertiary">
                  {p.label}
                </span>
              )}
            </div>
          ))}
        </div>
      </div>
      {/* Spoken readout for keyboard users; positioned inside this box so it cannot stretch the page. */}
      <span id={liveId} aria-live="polite" className="absolute left-0 top-0 h-px w-px overflow-hidden whitespace-nowrap [clip:rect(0,0,0,0)]">
        {a ? `${a.title ?? a.label}: ${format(a.value)}${a.detail ? `, ${a.detail}` : ''}` : ''}
      </span>
    </div>
  )
}

/** The chart's table twin. */
export function DataTable({ head, rows }: { head: string[]; rows: (string | number)[][] }) {
  return (
    <div className="max-h-72 overflow-auto rounded-md border border-line">
      <table className="w-full text-left text-xs">
        <thead className="sticky top-0 bg-surface-elevated">
          <tr>
            {head.map((h, i) => (
              <th key={h} scope="col" className={cn('px-3 py-2 font-medium text-content-secondary', i > 0 && 'text-right')}>{h}</th>
            ))}
          </tr>
        </thead>
        <tbody>
          {rows.map((r, ri) => (
            <tr key={ri} className="border-t border-line-subtle">
              {r.map((c, ci) => (
                <td key={ci} className={cn('px-3 py-1.5 tabular-nums', ci === 0 ? 'text-content' : 'text-right text-content-secondary')}>{c}</td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  )
}

// ─── Checkbox ───────────────────────────────────────────────────────────────

export function Check({ checked, onChange, label, disabled, indeterminate }: {
  checked: boolean; onChange: (v: boolean) => void; label: string; disabled?: boolean; indeterminate?: boolean
}) {
  return (
    <input
      type="checkbox"
      ref={(el) => { if (el) el.indeterminate = !!indeterminate && !checked }}
      checked={checked}
      disabled={disabled}
      onChange={(e) => onChange(e.target.checked)}
      aria-label={label}
      className="h-4 w-4 shrink-0 cursor-pointer rounded accent-[var(--color-accent)] disabled:cursor-not-allowed"
    />
  )
}
