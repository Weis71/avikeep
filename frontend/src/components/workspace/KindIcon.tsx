// workspace/KindIcon.tsx — the full-colour document icons.
//
// The library, the create menu, the editor header, Home, search and the AI
// picker all show a document's kind with this one component, so a spreadsheet
// looks the same everywhere it appears.
//
// The look follows the convention every office suite shares (blue for
// writing, green for spreadsheets, orange for slides), so people recognise
// the kind before they read a word. The drawings are our own: a coloured tile
// holding a white page, sheet or slide. There is no letter badge and no
// layered "W / X / P" tile, which are other companies' trademarks.
//
// The colours are fixed rather than theme tokens. An app icon keeps its
// colour on a dark or a light page, and each tile is saturated enough to
// stand out on both (graphite #0a0a0c and paper white). The white artwork on
// the tile is above 3:1 against the tile, the floor for graphics.
//
// Below 24 px the small details (bullet lines, the shaded header column)
// would blur into the page, so they are left out and the remaining lines get
// thicker. Gradient ids come from useId, so two icons on one page never share
// (and break) each other's gradient.

import { useId } from 'react'
import type { WorkspaceKind } from '../../utils/workspace/provider'

export interface KindPalette {
  /** Tile gradient, top. */
  from: string
  /** Tile gradient, bottom. */
  to: string
  /** Strong marks drawn on the white page (lines, grid, chart). */
  ink: string
  /** Pale fills on the page (fold, header row, pie). */
  tint: string
}

export const KIND_PALETTE: Record<WorkspaceKind, KindPalette> = {
  document: { from: '#5c9dff', to: '#1d58d6', ink: '#1f5fd6', tint: '#d3e3ff' },
  spreadsheet: { from: '#36c47f', to: '#0f8047', ink: '#12804a', tint: '#cdf2dd' },
  presentation: { from: '#ff9b57', to: '#de4f1a', ink: '#de501b', tint: '#ffdfcd' },
}

export interface KindIconProps {
  kind: WorkspaceKind
  /** Rendered size in px (square). */
  size?: number
  className?: string
  /** When set, the icon is announced with this name; otherwise it is decorative. */
  title?: string
}

export default function KindIcon({ kind, size = 40, className, title }: KindIconProps) {
  const raw = useId()
  const id = raw.replace(/[^a-zA-Z0-9_-]/g, '')
  const p = KIND_PALETTE[kind]
  const small = size < 24
  // Thicker strokes when small, so a 16 px icon still shows its lines.
  const w = (n: number) => (small ? n * 1.45 : n)

  return (
    <svg
      viewBox="0 0 48 48"
      width={size}
      height={size}
      className={className}
      role={title ? 'img' : undefined}
      aria-label={title}
      aria-hidden={title ? undefined : true}
      focusable="false"
      data-kind-icon={kind}
    >
      <defs>
        <linearGradient id={`${id}-tile`} x1="0" y1="0" x2="0.35" y2="1">
          <stop offset="0" stopColor={p.from} />
          <stop offset="1" stopColor={p.to} />
        </linearGradient>
        <linearGradient id={`${id}-edge`} x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stopColor="#fff" stopOpacity="0.5" />
          <stop offset="0.45" stopColor="#fff" stopOpacity="0" />
        </linearGradient>
      </defs>

      {/* The tile, with a light top edge so it reads as a raised object. */}
      <rect x="1" y="1" width="46" height="46" rx="12" fill={`url(#${id}-tile)`} />
      <rect x="1.75" y="1.75" width="44.5" height="44.5" rx="11.25" fill="none" stroke={`url(#${id}-edge)`} strokeWidth="1.5" />

      {kind === 'document' && (
        <>
          <path d="M15.75 10.75H28.25L35.25 17.75V36.75A3 3 0 0 1 32.25 39.75H15.75A3 3 0 0 1 12.75 36.75V13.75A3 3 0 0 1 15.75 10.75Z" fill="#000" fillOpacity="0.16" />
          <path d="M15.75 9.5H28.25L35.25 16.5V35.5A3 3 0 0 1 32.25 38.5H15.75A3 3 0 0 1 12.75 35.5V12.5A3 3 0 0 1 15.75 9.5Z" fill="#fff" />
          <path d="M28.25 9.5V14A2.5 2.5 0 0 0 30.75 16.5H35.25Z" fill={p.tint} />
          {small ? (
            <path d="M17 20.5H26M17 26.5H31M17 32.5H27" stroke={p.ink} strokeWidth={w(2.4)} strokeLinecap="round" fill="none" />
          ) : (
            <>
              <path d="M16.75 19.75H25.5" stroke={p.ink} strokeWidth="2.6" strokeLinecap="round" fill="none" />
              <path d="M16.75 24.75H31.25M16.75 29.25H31.25M16.75 33.75H26" stroke={p.ink} strokeOpacity="0.55" strokeWidth="2" strokeLinecap="round" fill="none" />
            </>
          )}
        </>
      )}

      {kind === 'spreadsheet' && (
        <>
          <rect x="10" y="11.75" width="28" height="27" rx="3" fill="#000" fillOpacity="0.16" />
          <rect x="10" y="10.5" width="28" height="27" rx="3" fill="#fff" />
          {/* Header row, and (when there is room) the row-number column. */}
          <path d="M13 10.5H35A3 3 0 0 1 38 13.5V17H10V13.5A3 3 0 0 1 13 10.5Z" fill={p.tint} />
          {!small && <path d="M10 17H17.5V37.5H13A3 3 0 0 1 10 34.5Z" fill={p.tint} fillOpacity="0.55" />}
          {small ? (
            <path d="M10 17H38M10 27.25H38M21.5 17V37.5" stroke={p.ink} strokeOpacity="0.7" strokeWidth={w(1.5)} fill="none" />
          ) : (
            <>
              <path d="M17.5 10.5V37.5M27.75 10.5V37.5M10 17H38M10 23.83H38M10 30.67H38" stroke={p.ink} strokeOpacity="0.5" strokeWidth="1.25" fill="none" />
              {/* A selected cell, the mark of a spreadsheet you can edit. */}
              <rect x="27.75" y="23.83" width="10.25" height="6.84" fill="none" stroke={p.ink} strokeWidth="2.1" strokeLinejoin="round" />
            </>
          )}
        </>
      )}

      {kind === 'presentation' && (
        <>
          <rect x="8" y="10.75" width="32" height="22" rx="3" fill="#000" fillOpacity="0.16" />
          <rect x="8" y="9.5" width="32" height="22" rx="3" fill="#fff" />
          {/* The stand: a screen shown to a room. */}
          <path d="M24 31.5V35.25M19.25 39 24 35.25 28.75 39" stroke="#fff" strokeWidth={w(2.3)} strokeLinecap="round" strokeLinejoin="round" fill="none" />
          {small ? (
            <path d="M12.5 16H21" stroke={p.ink} strokeWidth={w(2.4)} strokeLinecap="round" fill="none" />
          ) : (
            <>
              <path d="M12 15H23" stroke={p.ink} strokeWidth="2.6" strokeLinecap="round" fill="none" />
              <path d="M12 20.25H20M12 24.75H18.5" stroke={p.ink} strokeOpacity="0.55" strokeWidth="2" strokeLinecap="round" fill="none" />
            </>
          )}
          <circle cx="31" cy="21.25" r={small ? 6 : 5.5} fill={p.tint} />
          <path d={small ? 'M31 21.25V15.25A6 6 0 0 1 37 21.25Z' : 'M31 21.25V15.75A5.5 5.5 0 0 1 36.5 21.25Z'} fill={p.ink} />
        </>
      )}
    </svg>
  )
}
