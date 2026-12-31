// workspace/KindArt.tsx — the picture at the top of a document card.
//
// Every card shows the same drawing for its kind: a page of text, a grid, a
// slide. It says what kind of file this is at a glance, the way a file
// manager's large icons do. It is NOT a thumbnail of the document: bodies are
// encrypted and only opened in the editor, so the library never has the
// content to draw. The lines are grey bars, never words, so nobody mistakes
// the drawing for their text.
//
// Colours come from the --ws-* variables in index.css (a desk, a page lighter
// than the desk, grey lines) plus the kind's own colour from KIND_PALETTE, so
// the drawing is right in light, dark and Midnight without any `dark:` rules.
// It is decoration only: aria-hidden, no text, no focus.

import type { CSSProperties } from 'react'
import { cn } from '../ui'
import KindIcon, { KIND_PALETTE } from './KindIcon'
import type { WorkspaceKind } from '../../utils/workspace/provider'

/** #rrggbb → rgba() with the given alpha. */
export function hexAlpha(hex: string, alpha: number): string {
  const n = parseInt(hex.slice(1), 16)
  return `rgba(${(n >> 16) & 255}, ${(n >> 8) & 255}, ${n & 255}, ${alpha})`
}

const PAPER = 'bg-[var(--ws-paper)] shadow-[0_1px_2px_rgba(0,0,0,0.10),0_10px_24px_-10px_rgba(0,0,0,0.35)] ring-1 ring-[var(--ws-paper-edge)]'
const LINE = 'h-[4px] rounded-full bg-[var(--ws-paper-line)]'

export default function KindArt({
  kind, blank = false, className,
}: {
  kind: WorkspaceKind
  /** An empty page with the kind's icon on it, for the "create new" tiles. */
  blank?: boolean
  className?: string
}) {
  const p = KIND_PALETTE[kind]
  const desk: CSSProperties = {
    backgroundImage: `radial-gradient(120% 85% at 50% 0%, ${hexAlpha(p.from, 0.2)}, transparent 72%)`,
  }
  const accent: CSSProperties = { backgroundColor: p.from }

  return (
    // Fills its positioned parent. Always absolute, never 'relative': cn() does
    // not resolve conflicts, and Tailwind emits .relative after .absolute, so a
    // caller's 'absolute' would lose and the picture would collapse to 0px.
    <div aria-hidden="true" className={cn('absolute inset-0 overflow-hidden bg-[var(--ws-desk)]', className)} style={desk}>
      {kind === 'document' && (
        <div className={cn('absolute left-1/2 top-[16%] h-[112%] w-[54%] -translate-x-1/2 rounded-md px-[9%] pt-[10%]', PAPER)}>
          {!blank && (
            <>
              <div className="h-[6px] w-[50%] rounded-full" style={accent} />
              <div className={cn(LINE, 'mt-[12%] w-full')} />
              <div className={cn(LINE, 'mt-[7%] w-[92%]')} />
              <div className={cn(LINE, 'mt-[7%] w-[97%]')} />
              <div className={cn(LINE, 'mt-[7%] w-[64%]')} />
              <div className={cn(LINE, 'mt-[14%] w-full')} />
              <div className={cn(LINE, 'mt-[7%] w-[84%]')} />
            </>
          )}
        </div>
      )}

      {kind === 'spreadsheet' && (
        <div className={cn('absolute left-1/2 top-[16%] h-[112%] w-[70%] -translate-x-1/2 overflow-hidden rounded-md', PAPER)}>
          {!blank && (
            <div className="grid h-full grid-cols-[18%_1fr_1fr_1fr] grid-rows-[repeat(7,minmax(0,1fr))]">
              {Array.from({ length: 28 }, (_, i) => {
                const row = Math.floor(i / 4)
                const col = i % 4
                const header = row === 0 || col === 0
                const selected = row === 3 && col === 2
                // A few cells hold a "value" bar, right-aligned like numbers.
                const value = !header && (row + col) % 2 === 1
                return (
                  <div
                    key={i}
                    className="relative border-b border-r border-[var(--ws-paper-line)]"
                    style={header ? { backgroundColor: hexAlpha(p.from, row === 0 ? 0.22 : 0.1) } : undefined}
                  >
                    {value && <span className="absolute right-[12%] top-1/2 h-[3px] w-[46%] -translate-y-1/2 rounded-full bg-[var(--ws-paper-line)]" />}
                    {selected && <span className="absolute inset-0" style={{ boxShadow: `inset 0 0 0 2px ${p.from}` }} />}
                  </div>
                )
              })}
            </div>
          )}
        </div>
      )}

      {kind === 'presentation' && (
        <div className={cn('absolute left-1/2 top-1/2 aspect-[16/9] w-[72%] -translate-x-1/2 -translate-y-[46%] rounded-md p-[6%]', PAPER)}>
          {!blank && (
            <div className="flex h-full gap-[8%]">
              <div className="flex-1">
                <div className="h-[6px] w-[78%] rounded-full" style={accent} />
                <div className={cn(LINE, 'mt-[16%] w-[70%]')} />
                <div className={cn(LINE, 'mt-[10%] w-[86%]')} />
                <div className={cn(LINE, 'mt-[10%] w-[58%]')} />
              </div>
              <div
                className="aspect-square h-[78%] self-center rounded-full"
                // The rest of the pie is the page's own grey, so it reads as a
                // chart in every theme (a tint of orange turned brown on dark paper).
                style={{ backgroundImage: `conic-gradient(${p.from} 0 28%, var(--ws-paper-line) 28% 100%)` }}
              />
            </div>
          )}
        </div>
      )}

      {blank && (
        <div className={cn(
          'absolute left-1/2 -translate-x-1/2 -translate-y-1/2',
          kind === 'presentation' ? 'top-1/2' : 'top-[58%]',
        )}>
          <KindIcon kind={kind} size={44} />
        </div>
      )}
    </div>
  )
}
