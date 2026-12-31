// deck/render.tsx — draws a slide the way PowerPoint does.
//
// Pure rendering: background, then every element in paint order, at stage
// pixels (1280 wide). Used by the editor canvas, the slide rail, the library
// thumbnail and the slideshow, so all of them always agree.
//
// Everything here takes VALIDATED model data (slides/model.ts sanitizes on
// load): colours are #rrggbb, paths are numbers and M/L/C/Q/Z, pictures are
// data: URIs or references into the deck's own picture table. Text is rendered
// as React text nodes, never as HTML.

import { memo, useId, type CSSProperties, type ReactNode } from 'react'
import type { Fill, ImageElement, Paragraph, Run, ShapeElement, SlideElement, Stroke, TableElement, TextBody } from '../../../../utils/workspace/slides/model'
import { STAGE_W, plainSlideElements } from '../../../../utils/workspace/slides/model'
import { geometryPaths, textRect } from '../../../../utils/workspace/slides/geometry'
import type { Slide } from '../../../../utils/workspace/localProvider'

export interface DeckContext {
  media?: Record<string, string>
  slideWidthEmu?: number
}

export const pxPerPtFor = (deck: DeckContext) => (STAGE_W * 12700) / (deck.slideWidthEmu ?? 12192000)

export function resolveSrc(src: string, deck: DeckContext): string {
  return src.startsWith('media:') ? deck.media?.[src.slice(6)] ?? '' : src
}

const rgba = (hex: string, alpha = 1) => {
  if (alpha >= 1) return hex
  const n = parseInt(hex.slice(1), 16)
  return `rgba(${(n >> 16) & 255}, ${(n >> 8) & 255}, ${n & 255}, ${alpha})`
}

// Office fonts the browser may not have, with metric-compatible free fonts
// (same widths, so lines break where PowerPoint breaks them) and system ones.
const FALLBACKS: Record<string, string> = {
  calibri: "Carlito, 'Segoe UI', Arial, sans-serif",
  'calibri light': "'Calibri Light', Carlito, 'Segoe UI Light', 'Segoe UI', Arial, sans-serif",
  cambria: "Caladea, Georgia, 'Times New Roman', serif",
  'cambria math': "Caladea, Georgia, serif",
  arial: "Arimo, 'Liberation Sans', Helvetica, sans-serif",
  'arial narrow': "'Liberation Sans Narrow', 'Arial Narrow', sans-serif",
  'times new roman': "Tinos, 'Liberation Serif', Times, serif",
  'courier new': "Cousine, 'Liberation Mono', 'Courier New', monospace",
  georgia: "Gelasio, Georgia, serif",
  verdana: "'DejaVu Sans', Verdana, sans-serif",
  tahoma: "'DejaVu Sans', Tahoma, sans-serif",
  'segoe ui': "'Segoe UI', 'Open Sans', Arial, sans-serif",
  'century gothic': "'Century Gothic', 'URW Gothic', 'Futura', sans-serif",
  garamond: "Garamond, 'EB Garamond', serif",
}

export function fontStack(font: string | undefined): string {
  // Named first, so text edited in place keeps "Calibri" rather than its stand-in.
  if (!font) return `Calibri, ${FALLBACKS.calibri}`
  const key = font.toLowerCase()
  const generic = /serif|times|georgia|garamond|cambria|book|roman/.test(key) && !/sans/.test(key) ? 'Georgia, serif' : 'Arial, sans-serif'
  return `"${font}", ${FALLBACKS[key] ?? generic}`
}

// ── Fills ────────────────────────────────────────────────────────────────────

/** CSS background for a slide or table cell. */
export function cssFill(fill: Fill | undefined, deck: DeckContext): CSSProperties {
  if (!fill || fill.kind === 'none') return {}
  if (fill.kind === 'solid') return { background: rgba(fill.color, fill.alpha) }
  if (fill.kind === 'gradient') {
    const stops = fill.stops.map((s) => `${rgba(s.color, s.alpha)} ${Math.round(s.at * 1000) / 10}%`).join(', ')
    return { background: fill.radial ? `radial-gradient(circle, ${stops})` : `linear-gradient(${fill.angle + 90}deg, ${stops})` }
  }
  const src = resolveSrc(fill.src, deck)
  if (!src) return {}
  return { backgroundImage: `url("${src}")`, backgroundSize: fill.tile ? 'auto' : '100% 100%', backgroundRepeat: fill.tile ? 'repeat' : 'no-repeat' }
}

/** SVG paint for a fill, defining a gradient/pattern when needed. */
function svgPaint(fill: Fill, id: string, deck: DeckContext): { paint: string; def: ReactNode; opacity?: number } {
  if (fill.kind === 'none') return { paint: 'none', def: null }
  if (fill.kind === 'solid') return { paint: fill.color, def: null, ...(fill.alpha !== undefined ? { opacity: fill.alpha } : {}) }
  if (fill.kind === 'gradient') {
    const stops = fill.stops.map((s, i) => <stop key={i} offset={s.at} stopColor={s.color} stopOpacity={s.alpha ?? 1} />)
    if (fill.radial) return { paint: `url(#${id})`, def: <radialGradient id={id} cx="0.5" cy="0.5" r="0.5">{stops}</radialGradient> }
    const a = (fill.angle * Math.PI) / 180
    const dx = Math.cos(a) / 2, dy = Math.sin(a) / 2
    return {
      paint: `url(#${id})`,
      def: <linearGradient id={id} x1={0.5 - dx} y1={0.5 - dy} x2={0.5 + dx} y2={0.5 + dy}>{stops}</linearGradient>,
    }
  }
  const src = resolveSrc(fill.src, deck)
  if (!src) return { paint: 'none', def: null }
  return {
    paint: `url(#${id})`,
    def: (
      <pattern id={id} patternContentUnits="objectBoundingBox" width="1" height="1">
        <image href={src} width="1" height="1" preserveAspectRatio="none" />
      </pattern>
    ),
  }
}

function dashArray(s: Stroke): string | undefined {
  const w = Math.max(1, s.width)
  switch (s.dash) {
    case 'dash': return `${4 * w} ${3 * w}`
    case 'longDash': return `${8 * w} ${3 * w}`
    case 'dot': return `${w} ${w}`
    case 'dashDot': return `${4 * w} ${3 * w} ${w} ${3 * w}`
    default: return undefined
  }
}

function marker(id: string, kind: NonNullable<Stroke['head']>, color: string, start: boolean): ReactNode {
  const shape = kind === 'oval' ? <circle cx="5" cy="5" r="4" fill={color} />
    : kind === 'diamond' ? <path d="M5 0 L10 5 L5 10 L0 5 Z" fill={color} />
      : kind === 'arrow' ? <path d="M0 0 L10 5 L0 10" fill="none" stroke={color} strokeWidth="1.5" />
        : kind === 'stealth' ? <path d="M0 0 L10 5 L0 10 L3 5 Z" fill={color} />
          : <path d="M0 0 L10 5 L0 10 Z" fill={color} />
  return (
    <marker key={id} id={id} viewBox="0 0 10 10" refX={start ? 0 : 10} refY="5" markerWidth="4" markerHeight="4" orient={start ? 'auto-start-reverse' : 'auto'} markerUnits="strokeWidth">
      {shape}
    </marker>
  )
}

const shadowFilter = (s: ShapeElement['shadow']) => (s ? `drop-shadow(${s.dx}px ${s.dy}px ${s.blur / 2}px ${rgba(s.color, s.alpha)})` : undefined)

// ── Text ─────────────────────────────────────────────────────────────────────

const ROMAN: [number, string][] = [[1000, 'm'], [900, 'cm'], [500, 'd'], [400, 'cd'], [100, 'c'], [90, 'xc'], [50, 'l'], [40, 'xl'], [10, 'x'], [9, 'ix'], [5, 'v'], [4, 'iv'], [1, 'i']]
const roman = (n: number) => { let s = ''; for (const [v, r] of ROMAN) while (n >= v) { s += r; n -= v } return s }
const alpha = (n: number) => { let s = ''; while (n > 0) { n--; s = String.fromCharCode(97 + (n % 26)) + s; n = Math.floor(n / 26) } return s }

/** The label for an auto-numbered paragraph (arabicPeriod, romanUcParenR, ...). */
export function numberLabel(scheme: string, n: number): string {
  const s = scheme.toLowerCase()
  const core = s.startsWith('roman') ? (s.includes('uc') ? roman(n).toUpperCase() : roman(n))
    : s.startsWith('alpha') ? (s.includes('uc') ? alpha(n).toUpperCase() : alpha(n)) : String(n)
  if (s.endsWith('parenboth')) return `(${core})`
  if (s.endsWith('parenr')) return `${core})`
  if (s.endsWith('plain')) return core
  return `${core}.`
}

export function runStyle(r: Run, pxPerPt: number, scale: number): CSSProperties {
  const size = (r.size ?? 18) * scale * (r.baseline ? 0.7 : 1)
  return {
    fontFamily: fontStack(r.font),
    fontSize: `${Math.max(1, size * pxPerPt)}px`,
    color: r.color ? rgba(r.color, r.alpha) : '#000000',
    fontWeight: r.bold ? 700 : 400,
    fontStyle: r.italic ? 'italic' : 'normal',
    textDecoration: [r.underline ? 'underline' : '', r.strike ? 'line-through' : ''].filter(Boolean).join(' ') || undefined,
    verticalAlign: r.baseline ? (r.baseline > 0 ? 'super' : 'sub') : undefined,
    letterSpacing: r.spacing ? `${r.spacing * pxPerPt}px` : undefined,
    textTransform: r.caps ? 'uppercase' : undefined,
    backgroundColor: r.highlight,
  }
}

/** The run that sets a paragraph's line: the first with text, else the first. */
export const leadRunOf = (p: Paragraph) => p.runs.find((r) => r.text.trim()) ?? p.runs[0]

/**
 * A paragraph's box. Spacing is padding, not margin: the in-place editor lays
 * paragraphs out as blocks, where margins would collapse into each other and
 * the caret would stop lining up with the text it edits.
 */
export function paragraphStyle(p: Paragraph, pxPerPt: number, scale: number, lineReduction: number): CSSProperties {
  const first = leadRunOf(p)
  const baseSize = (first?.size ?? p.endSize ?? 18) * scale
  return {
    textAlign: p.align ?? 'left',
    paddingLeft: p.marginLeft ? `${p.marginLeft}px` : undefined,
    textIndent: p.indent ? `${p.indent}px` : undefined,
    paddingTop: p.spaceBefore ? `${p.spaceBefore * pxPerPt * scale}px` : undefined,
    paddingBottom: p.spaceAfter ? `${p.spaceAfter * pxPerPt * scale}px` : undefined,
    lineHeight: p.lineHeightPt ? `${p.lineHeightPt * pxPerPt * scale}px` : `${Math.max(0.5, (p.lineHeight ?? 1) * 1.2 * (1 - lineReduction))}`,
    fontSize: `${baseSize * pxPerPt}px`,
    whiteSpace: 'pre-wrap',
    overflowWrap: 'break-word',
  }
}

/** How a paragraph's bullet is drawn: its label and the style of that label. */
export function bulletStyle(p: Paragraph, pxPerPt: number, scale: number, number?: number): { label: string; style: CSSProperties } | null {
  if (!p.bullet) return null
  const first = leadRunOf(p)
  const baseSize = (first?.size ?? p.endSize ?? 18) * scale
  const hang = p.indent && p.indent < 0 ? -p.indent : undefined
  return {
    label: p.bullet.kind === 'char' ? p.bullet.char : numberLabel(p.bullet.scheme, number ?? p.bullet.start),
    style: {
      display: 'inline-block',
      minWidth: hang ? `${hang}px` : undefined,
      textIndent: 0,
      fontSize: `${baseSize * ((p.bullet.sizePct ?? 100) / 100) * pxPerPt}px`,
      color: p.bullet.color ?? (first?.color ? rgba(first.color, first.alpha) : '#000000'),
      fontFamily: p.bullet.kind === 'char' ? fontStack(p.bullet.font) : fontStack(first?.font),
      paddingRight: hang ? undefined : '0.4em',
    },
  }
}

export function ParagraphView({ p, pxPerPt, scale, lineReduction, number }: { p: Paragraph; pxPerPt: number; scale: number; lineReduction: number; number?: number }) {
  const style = paragraphStyle(p, pxPerPt, scale, lineReduction)
  const b = bulletStyle(p, pxPerPt, scale, number)
  const bullet: ReactNode = b ? <span aria-hidden="true" style={b.style}>{b.label}</span> : null
  return (
    <div style={style}>
      {bullet}
      {/* An empty line still has its height (a new text box, a blank line). */}
      {!p.runs.some((r) => r.text) && <span style={{ fontSize: style.fontSize }}>{'​'}</span>}
      {p.runs.map((r, i) => (r.text === '\n'
        ? <br key={i} />
        : <span key={i} style={runStyle(r, pxPerPt, scale)}>{r.text}</span>))}
    </div>
  )
}

/** Numbers for auto-numbered paragraphs: consecutive runs of the same scheme and level. */
export function paragraphNumbers(paras: Paragraph[]): (number | undefined)[] {
  const out: (number | undefined)[] = []
  const counters = new Map<string, number>()
  for (const p of paras) {
    if (p.bullet?.kind === 'number') {
      const key = `${p.level ?? 0}:${p.bullet.scheme}`
      const n = counters.has(key) ? (counters.get(key) as number) + 1 : p.bullet.start
      counters.set(key, n)
      out.push(n)
    } else {
      if (p.runs.some((r) => r.text.trim())) counters.clear()
      out.push(undefined)
    }
  }
  return out
}

export function TextView({ body, x, y, w, h, pxPerPt }: { body: TextBody; x: number; y: number; w: number; h: number; pxPerPt: number }) {
  const [l, t, r, b] = body.insets ?? [9.6, 4.8, 9.6, 4.8]
  const scale = body.fontScale ?? 1
  const numbers = paragraphNumbers(body.paragraphs)
  const vertical = body.vertical
  return (
    <div
      style={{
        position: 'absolute',
        left: x + l,
        top: y + t,
        width: Math.max(0, w - l - r),
        height: Math.max(0, h - t - b),
        display: 'flex',
        flexDirection: 'column',
        justifyContent: body.anchor === 'middle' ? 'center' : body.anchor === 'bottom' ? 'flex-end' : 'flex-start',
        whiteSpace: body.wrap === false ? 'pre' : undefined,
        writingMode: vertical ? 'vertical-rl' : undefined,
        transform: vertical === 'vert270' ? 'rotate(180deg)' : undefined,
        pointerEvents: 'none',
      }}
    >
      {body.paragraphs.map((p, i) => (
        <ParagraphView key={i} p={p} pxPerPt={pxPerPt} scale={scale} lineReduction={body.lineReduction ?? 0} number={numbers[i]} />
      ))}
    </div>
  )
}

// ── Elements ─────────────────────────────────────────────────────────────────

function boxStyle(e: SlideElement): CSSProperties {
  return {
    position: 'absolute',
    left: e.x,
    top: e.y,
    width: Math.max(e.w, 0),
    height: Math.max(e.h, 0),
    transform: e.rot ? `rotate(${e.rot}deg)` : undefined,
  }
}

const flipTransform = (e: SlideElement) =>
  e.flipH || e.flipV ? `scale(${e.flipH ? -1 : 1}, ${e.flipV ? -1 : 1})` : undefined

function ShapeView({ e, deck, pxPerPt, hideText }: { e: ShapeElement; deck: DeckContext; pxPerPt: number; hideText?: boolean }) {
  const uid = useId().replace(/[^a-zA-Z0-9_-]/g, '')
  const paths = geometryPaths(e.geom, e.w, e.h)
  const fill = svgPaint(e.fill, `${uid}f`, deck)
  const s = e.stroke
  const headId = `${uid}h`, tailId = `${uid}t`
  const tr = textRect(e.geom, e.w, e.h)
  return (
    <div style={boxStyle(e)}>
      <svg
        width={Math.max(e.w, 1)}
        height={Math.max(e.h, 1)}
        style={{ position: 'absolute', left: 0, top: 0, overflow: 'visible', transform: flipTransform(e), transformOrigin: 'center', filter: shadowFilter(e.shadow) }}
        aria-hidden="true"
      >
        <defs>
          {fill.def}
          {s?.head && marker(headId, s.head, s.color, true)}
          {s?.tail && marker(tailId, s.tail, s.color, false)}
        </defs>
        {paths.map((p, i) => (
          <path
            key={i}
            d={p.d}
            fill={p.fill ? fill.paint : 'none'}
            fillOpacity={p.fill ? fill.opacity : undefined}
            fillRule={p.evenOdd ? 'evenodd' : undefined}
            stroke={p.stroke && s ? s.color : 'none'}
            strokeOpacity={s?.alpha}
            strokeWidth={s ? s.width : undefined}
            strokeDasharray={s ? dashArray(s) : undefined}
            strokeLinejoin="round"
            markerStart={s?.head && p.stroke ? `url(#${headId})` : undefined}
            markerEnd={s?.tail && p.stroke ? `url(#${tailId})` : undefined}
          />
        ))}
      </svg>
      {e.text && !hideText && <TextView body={e.text} x={tr.x} y={tr.y} w={tr.w} h={tr.h} pxPerPt={pxPerPt} />}
    </div>
  )
}

function ImageView({ e, deck }: { e: ImageElement; deck: DeckContext }) {
  const src = resolveSrc(e.src, deck)
  const [l, t, r, b] = e.crop ?? [0, 0, 0, 0]
  const vw = Math.max(0.01, 1 - l - r), vh = Math.max(0.01, 1 - t - b)
  const clip = e.geom ? geometryPaths(e.geom, e.w, e.h).filter((p) => p.fill).map((p) => p.d).join(' ') : ''
  const s = e.stroke
  return (
    <div style={{ ...boxStyle(e), filter: shadowFilter(e.shadow) }}>
      <div style={{ position: 'absolute', inset: 0, overflow: 'hidden', opacity: e.alpha, clipPath: clip ? `path('${clip}')` : undefined, transform: flipTransform(e) }}>
        {src && (
          <img
            src={src}
            alt={e.alt ?? ''}
            draggable={false}
            style={{ position: 'absolute', left: (-l / vw) * e.w, top: (-t / vh) * e.h, width: e.w / vw, height: e.h / vh, maxWidth: 'none', userSelect: 'none', pointerEvents: 'none' }}
          />
        )}
      </div>
      {s && (
        <svg width={Math.max(e.w, 1)} height={Math.max(e.h, 1)} style={{ position: 'absolute', left: 0, top: 0, overflow: 'visible' }} aria-hidden="true">
          {(e.geom ? geometryPaths(e.geom, e.w, e.h) : [{ d: `M0 0 H${e.w} V${e.h} H0 Z`, fill: false, stroke: true }]).map((p, i) => (
            <path key={i} d={p.d} fill="none" stroke={s.color} strokeOpacity={s.alpha} strokeWidth={s.width} strokeDasharray={dashArray(s)} />
          ))}
        </svg>
      )}
    </div>
  )
}

const cssBorder = (s: Stroke | undefined) => (s ? `${Math.max(0.5, s.width)}px ${s.dash === 'dot' ? 'dotted' : s.dash ? 'dashed' : 'solid'} ${rgba(s.color, s.alpha)}` : undefined)

/** Cell boxes of a table in its own coordinates (merged cells skipped). */
export function tableCells(e: TableElement): { r: number; c: number; x: number; y: number; w: number; h: number }[] {
  const xs = [0]
  for (const c of e.cols) xs.push(xs[xs.length - 1] + c)
  const ys = [0]
  for (const r of e.rows) ys.push(ys[ys.length - 1] + r.h)
  const sx = xs[xs.length - 1] > 0 ? e.w / xs[xs.length - 1] : 1
  const out: { r: number; c: number; x: number; y: number; w: number; h: number }[] = []
  e.rows.forEach((row, ri) => row.cells.forEach((cell, ci) => {
    if (cell.merged) return
    const [cs, rs] = cell.span ?? [1, 1]
    out.push({
      r: ri, c: ci,
      x: xs[ci] * sx, w: (xs[Math.min(xs.length - 1, ci + cs)] - xs[ci]) * sx,
      y: ys[ri], h: ys[Math.min(ys.length - 1, ri + rs)] - ys[ri],
    })
  }))
  return out
}

function TableView({ e, deck, pxPerPt, hideCell }: { e: TableElement; deck: DeckContext; pxPerPt: number; hideCell?: string }) {
  return (
    <div style={boxStyle(e)}>
      {tableCells(e).map(({ r, c, x, y, w, h }) => {
        const cell = e.rows[r].cells[c]
        return (
          <div
            key={`${r}-${c}`}
            style={{
              position: 'absolute', left: x, top: y, width: w, height: h, boxSizing: 'border-box',
              ...cssFill(cell.fill, deck),
              borderLeft: cssBorder(cell.borders?.l), borderRight: cssBorder(cell.borders?.r),
              borderTop: cssBorder(cell.borders?.t), borderBottom: cssBorder(cell.borders?.b),
            }}
          >
            {cell.text && hideCell !== `${r}:${c}` && <TextView body={cell.text} x={0} y={0} w={w} h={h} pxPerPt={pxPerPt} />}
          </div>
        )
      })}
    </div>
  )
}

/**
 * One element. Memoised: elements are immutable, so while one shape is being
 * dragged only that shape re-renders, not every picture on the slide.
 */
export const ElementView = memo(function ElementView({ e, deck, pxPerPt, hideText }: { e: SlideElement; deck: DeckContext; pxPerPt: number; hideText?: string | null }) {
  if (e.type === 'shape') return <ShapeView e={e} deck={deck} pxPerPt={pxPerPt} hideText={hideText === e.id} />
  if (e.type === 'image') return <ImageView e={e} deck={deck} />
  const prefix = `${e.id}:`
  return <TableView e={e} deck={deck} pxPerPt={pxPerPt} hideCell={hideText?.startsWith(prefix) ? hideText.slice(prefix.length) : undefined} />
})

/**
 * The whole slide at stage size: background and elements. `hideTextOf` is the
 * text being edited in place ("<id>" or "<id>:<row>:<col>" for a table cell),
 * which the editor draws itself.
 */
export function SlideView({ slide, deck, hideTextOf }: { slide: Slide; deck: DeckContext; hideTextOf?: string | null }) {
  const aspect = slide.aspect && slide.aspect > 0.2 ? slide.aspect : 16 / 9
  const stageH = STAGE_W / aspect
  const pxPerPt = pxPerPtFor(deck)
  const elements = slide.elements ?? plainSlideElements(slide, stageH)
  const owner = hideTextOf?.split(':')[0]
  return (
    <div style={{ position: 'absolute', left: 0, top: 0, width: STAGE_W, height: stageH, overflow: 'hidden', background: '#ffffff', ...cssFill(slide.background, deck) }}>
      {elements.map((e) => <ElementView key={e.id} e={e} deck={deck} pxPerPt={pxPerPt} hideText={e.id === owner ? hideTextOf : null} />)}
    </div>
  )
}
