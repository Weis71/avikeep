// slides/model.ts — the presentation model, version 2.
//
// A slide is what PowerPoint draws: positioned ELEMENTS (shapes with text,
// pictures, tables) on a background, in paint order. Version 1 kept only
// pictures and loose text boxes, which is why an imported deck lost its cards,
// panels, circles and backgrounds and could end up as white text on white.
//
// COORDINATES are CSS pixels on a stage 1280 px wide (a 16:9 slide is 13.333 in
// wide, and 13.333 in × 96 dpi = 1280), so 1 pt of type is exactly 96/72 px
// and nothing has to be re-measured at another window size.
//
// TRUST: a deck is shared data. Whatever another editor saved is re-validated
// here on every load (sanitizeElements): colours must be #rrggbb, paths may
// contain only path commands and numbers, pictures only safe data: URIs, links
// only http(s)/mailto, and every number is bounded. Text is stored as plain
// runs, never HTML, so there is no markup to inject.

import { isSafeImageSrc } from '../safeImage'

/**
 * A picture source: an inline safe data: URI, or "media:<id>" naming a picture
 * stored once in the deck's media table (a logo on every slide is stored once).
 */
export type ImageCheck = (src: unknown) => src is string

export function imageCheckFor(media: Record<string, string> | undefined): ImageCheck {
  return (src: unknown): src is string => {
    if (typeof src !== 'string') return false
    const s = src.trim()
    if (s.startsWith('media:')) return /^media:m[0-9a-z]{1,12}$/.test(s) && !!media && isSafeImageSrc(media[s.slice(6)])
    return isSafeImageSrc(s)
  }
}

let currentCheck: ImageCheck = isSafeImageSrc

export const STAGE_W = 1280
export const PT_TO_PX = 96 / 72
export const EMU_PER_PX = 9525 // 914400 EMU per inch / 96 px per inch

export type Color = string // '#rrggbb'

export interface GradientStop { at: number; color: Color; alpha?: number }

export type Fill =
  | { kind: 'none' }
  | { kind: 'solid'; color: Color; alpha?: number }
  | { kind: 'gradient'; angle: number; radial?: boolean; stops: GradientStop[] }
  | { kind: 'image'; src: string; tile?: boolean }

export type ArrowEnd = 'triangle' | 'arrow' | 'stealth' | 'diamond' | 'oval'

export interface Stroke {
  color: Color
  alpha?: number
  /** px */
  width: number
  dash?: 'dash' | 'dot' | 'dashDot' | 'longDash'
  head?: ArrowEnd
  tail?: ArrowEnd
}

export interface Shadow { color: Color; alpha: number; blur: number; dx: number; dy: number }

export interface Run {
  text: string
  font?: string
  /** points */
  size?: number
  color?: Color
  alpha?: number
  bold?: boolean
  italic?: boolean
  underline?: boolean
  strike?: boolean
  /** percent; positive = superscript */
  baseline?: number
  /** letter spacing, points */
  spacing?: number
  caps?: boolean
  highlight?: Color
  link?: string
  /** a:br — a line break inside the paragraph, carried as a run of "\n" */
}

export type Bullet =
  | { kind: 'char'; char: string; color?: Color; font?: string; sizePct?: number }
  | { kind: 'number'; scheme: string; start: number; color?: Color; sizePct?: number }

export interface Paragraph {
  runs: Run[]
  align?: 'left' | 'center' | 'right' | 'justify'
  level?: number
  /** px */
  marginLeft?: number
  /** px, negative = hanging */
  indent?: number
  /** points */
  spaceBefore?: number
  spaceAfter?: number
  /** multiple of single spacing (1 = 100%) */
  lineHeight?: number
  /** exact line height, points */
  lineHeightPt?: number
  bullet?: Bullet
  /** size of an empty paragraph's line, points */
  endSize?: number
}

export interface TextBody {
  paragraphs: Paragraph[]
  anchor?: 'top' | 'middle' | 'bottom'
  /** px: left, top, right, bottom */
  insets?: [number, number, number, number]
  wrap?: boolean
  /** normAutofit: scale fonts and line spacing the way PowerPoint saved it */
  fontScale?: number
  lineReduction?: number
  vertical?: 'vert' | 'vert270'
}

/** Preset geometry by name (rect, roundRect, ellipse, ...) or explicit paths. */
export type Geometry =
  | { preset: string; adj?: Record<string, number> }
  | { paths: GeoPath[] }

/** One custom path, drawn in its own w × h coordinate space. */
export interface GeoPath {
  w: number
  h: number
  /** SVG path data restricted to M, L, C, Q, Z and numbers. */
  d: string
  fill?: boolean
  stroke?: boolean
}

interface ElementBase {
  id: string
  /** px on the stage */
  x: number
  y: number
  w: number
  h: number
  /** degrees, clockwise */
  rot?: number
  flipH?: boolean
  flipV?: boolean
  name?: string
  /** placeholder type from the source (title, body, ...): used to derive the slide title */
  ph?: string
}

export interface ShapeElement extends ElementBase {
  type: 'shape'
  geom: Geometry
  fill: Fill
  stroke?: Stroke
  shadow?: Shadow
  text?: TextBody
}

export interface ImageElement extends ElementBase {
  type: 'image'
  src: string
  /** fractions trimmed from each edge: left, top, right, bottom */
  crop?: [number, number, number, number]
  alpha?: number
  /** clip shape (a picture cropped to a circle or rounded card) */
  geom?: Geometry
  stroke?: Stroke
  shadow?: Shadow
  alt?: string
}

export interface TableCell {
  text?: TextBody
  fill?: Fill
  borders?: { l?: Stroke; t?: Stroke; r?: Stroke; b?: Stroke }
  /** [columns, rows] this cell spans */
  span?: [number, number]
  /** covered by another cell's span: not drawn */
  merged?: boolean
}

export interface TableElement extends ElementBase {
  type: 'table'
  /** px widths */
  cols: number[]
  rows: { h: number; cells: TableCell[] }[]
}

export type SlideElement = ShapeElement | ImageElement | TableElement

// ── Limits ──────────────────────────────────────────────────────────────────

export const MAX_ELEMENTS_PER_SLIDE = 600
const MAX_RUNS = 400
const MAX_PARAGRAPHS = 200
const MAX_TEXT = 20000
const MAX_PATH_D = 20000
const MAX_TABLE_CELLS = 2500

// ── Validation ──────────────────────────────────────────────────────────────

const HEX = /^#[0-9a-f]{6}$/
const PATH_D = /^[MLCQZmlcqz0-9eE.,\s+-]*$/
const NAME = /^[A-Za-z0-9]{1,40}$/
const FONT = /^[\p{L}\p{N} ._'+-]{1,64}$/u
const SAFE_LINK = /^(https?:\/\/|mailto:)[^\s<>"'`]{1,2000}$/i

const isObj = (v: unknown): v is Record<string, unknown> => !!v && typeof v === 'object' && !Array.isArray(v)
const finite = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v)
const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v))
/** A bounded number, or undefined. */
const bnum = (v: unknown, lo: number, hi: number): number | undefined => (finite(v) ? clamp(v, lo, hi) : undefined)
const color = (v: unknown): Color | undefined => (typeof v === 'string' && HEX.test(v.toLowerCase()) ? v.toLowerCase() : undefined)
const alpha = (v: unknown): number | undefined => {
  const a = bnum(v, 0, 1)
  return a === undefined || a >= 1 ? undefined : Math.round(a * 1000) / 1000
}
const str = (v: unknown, max: number): string | undefined => (typeof v === 'string' && v ? v.slice(0, max) : undefined)
const ARROWS = new Set(['triangle', 'arrow', 'stealth', 'diamond', 'oval'])
const DASHES = new Set(['dash', 'dot', 'dashDot', 'longDash'])
const ALIGNS = new Set(['left', 'center', 'right', 'justify'])
const ANCHORS = new Set(['top', 'middle', 'bottom'])

/** Drops undefined keys so stored JSON stays small and stable. */
function compact<T extends Record<string, unknown>>(o: T): T {
  for (const k of Object.keys(o)) if (o[k] === undefined) delete o[k]
  return o
}

export function sanitizeFill(v: unknown): Fill | undefined {
  if (!isObj(v)) return undefined
  switch (v.kind) {
    case 'none': return { kind: 'none' }
    case 'solid': {
      const c = color(v.color)
      return c ? compact({ kind: 'solid' as const, color: c, alpha: alpha(v.alpha) }) : undefined
    }
    case 'gradient': {
      if (!Array.isArray(v.stops)) return undefined
      const stops = v.stops.slice(0, 16).flatMap((s): GradientStop[] => {
        if (!isObj(s)) return []
        const c = color(s.color)
        const at = bnum(s.at, 0, 1)
        return c && at !== undefined ? [compact({ at, color: c, alpha: alpha(s.alpha) })] : []
      })
      if (stops.length < 2) return stops.length === 1 ? compact({ kind: 'solid' as const, color: stops[0].color, alpha: stops[0].alpha }) : undefined
      return compact({ kind: 'gradient' as const, angle: bnum(v.angle, -360, 360) ?? 90, radial: v.radial === true ? true : undefined, stops })
    }
    case 'image':
      return currentCheck(v.src) ? compact({ kind: 'image' as const, src: (v.src as string).trim(), tile: v.tile === true ? true : undefined }) : undefined
  }
  return undefined
}

export function sanitizeStroke(v: unknown): Stroke | undefined {
  if (!isObj(v)) return undefined
  const c = color(v.color)
  const width = bnum(v.width, 0, 200)
  if (!c || width === undefined) return undefined
  return compact({
    color: c,
    alpha: alpha(v.alpha),
    width,
    dash: typeof v.dash === 'string' && DASHES.has(v.dash) ? (v.dash as Stroke['dash']) : undefined,
    head: typeof v.head === 'string' && ARROWS.has(v.head) ? (v.head as ArrowEnd) : undefined,
    tail: typeof v.tail === 'string' && ARROWS.has(v.tail) ? (v.tail as ArrowEnd) : undefined,
  })
}

function sanitizeShadow(v: unknown): Shadow | undefined {
  if (!isObj(v)) return undefined
  const c = color(v.color)
  const a = bnum(v.alpha, 0, 1)
  if (!c || a === undefined) return undefined
  return { color: c, alpha: a, blur: bnum(v.blur, 0, 200) ?? 0, dx: bnum(v.dx, -400, 400) ?? 0, dy: bnum(v.dy, -400, 400) ?? 0 }
}

function sanitizeRun(v: unknown): Run | undefined {
  if (!isObj(v) || typeof v.text !== 'string') return undefined
  return compact({
    text: v.text.slice(0, MAX_TEXT),
    font: typeof v.font === 'string' && FONT.test(v.font) ? v.font : undefined,
    size: bnum(v.size, 1, 400),
    color: color(v.color),
    alpha: alpha(v.alpha),
    bold: v.bold === true ? true : undefined,
    italic: v.italic === true ? true : undefined,
    underline: v.underline === true ? true : undefined,
    strike: v.strike === true ? true : undefined,
    baseline: bnum(v.baseline, -100, 100),
    spacing: bnum(v.spacing, -100, 400),
    caps: v.caps === true ? true : undefined,
    highlight: color(v.highlight),
    link: typeof v.link === 'string' && SAFE_LINK.test(v.link.trim()) ? v.link.trim() : undefined,
  })
}

function sanitizeBullet(v: unknown): Bullet | undefined {
  if (!isObj(v)) return undefined
  if (v.kind === 'char' && typeof v.char === 'string' && v.char.length > 0) {
    return compact({ kind: 'char' as const, char: Array.from(v.char)[0], color: color(v.color), font: typeof v.font === 'string' && FONT.test(v.font) ? v.font : undefined, sizePct: bnum(v.sizePct, 10, 400) })
  }
  if (v.kind === 'number' && typeof v.scheme === 'string' && NAME.test(v.scheme)) {
    return compact({ kind: 'number' as const, scheme: v.scheme, start: Math.round(bnum(v.start, 1, 10000) ?? 1), color: color(v.color), sizePct: bnum(v.sizePct, 10, 400) })
  }
  return undefined
}

function sanitizeParagraph(v: unknown): Paragraph | undefined {
  if (!isObj(v)) return undefined
  const runs = Array.isArray(v.runs) ? v.runs.slice(0, MAX_RUNS).map(sanitizeRun).filter((r): r is Run => !!r) : []
  return compact({
    runs,
    align: typeof v.align === 'string' && ALIGNS.has(v.align) ? (v.align as Paragraph['align']) : undefined,
    level: bnum(v.level, 0, 8),
    marginLeft: bnum(v.marginLeft, 0, 5000),
    indent: bnum(v.indent, -5000, 5000),
    spaceBefore: bnum(v.spaceBefore, 0, 1000),
    spaceAfter: bnum(v.spaceAfter, 0, 1000),
    lineHeight: bnum(v.lineHeight, 0.1, 10),
    lineHeightPt: bnum(v.lineHeightPt, 1, 1000),
    bullet: sanitizeBullet(v.bullet),
    endSize: bnum(v.endSize, 1, 400),
  })
}

export function sanitizeTextBody(v: unknown): TextBody | undefined {
  if (!isObj(v) || !Array.isArray(v.paragraphs)) return undefined
  const paragraphs = v.paragraphs.slice(0, MAX_PARAGRAPHS).map(sanitizeParagraph).filter((p): p is Paragraph => !!p)
  if (!paragraphs.length) return undefined
  const ins = Array.isArray(v.insets) && v.insets.length === 4 && v.insets.every(finite)
    ? (v.insets.map((n) => clamp(n as number, 0, 500)) as [number, number, number, number]) : undefined
  return compact({
    paragraphs,
    anchor: typeof v.anchor === 'string' && ANCHORS.has(v.anchor) ? (v.anchor as TextBody['anchor']) : undefined,
    insets: ins,
    wrap: v.wrap === false ? false : undefined,
    fontScale: bnum(v.fontScale, 0.05, 1),
    lineReduction: bnum(v.lineReduction, 0, 0.9),
    vertical: v.vertical === 'vert' || v.vertical === 'vert270' ? (v.vertical as 'vert' | 'vert270') : undefined,
  })
}

export function sanitizeGeometry(v: unknown): Geometry | undefined {
  if (!isObj(v)) return undefined
  if (typeof v.preset === 'string' && NAME.test(v.preset)) {
    let adj: Record<string, number> | undefined
    if (isObj(v.adj)) {
      adj = {}
      for (const [k, n] of Object.entries(v.adj).slice(0, 8)) {
        if (/^adj\d?$/.test(k) && finite(n)) adj[k] = clamp(n, -1e7, 1e7)
      }
      if (!Object.keys(adj).length) adj = undefined
    }
    return compact({ preset: v.preset, adj })
  }
  if (Array.isArray(v.paths)) {
    let budget = MAX_PATH_D
    const paths = v.paths.slice(0, 32).flatMap((p): GeoPath[] => {
      if (!isObj(p) || typeof p.d !== 'string' || !PATH_D.test(p.d)) return []
      const w = bnum(p.w, 0, 1e9)
      const h = bnum(p.h, 0, 1e9)
      if (w === undefined || h === undefined) return []
      budget -= p.d.length
      if (budget < 0) return []
      return [compact({ w, h, d: p.d, fill: p.fill === false ? false : undefined, stroke: p.stroke === false ? false : undefined })]
    })
    return paths.length ? { paths } : undefined
  }
  return undefined
}

function base(v: Record<string, unknown>): Omit<ElementBase, 'id'> & { id: string } | null {
  const x = bnum(v.x, -20000, 20000)
  const y = bnum(v.y, -20000, 20000)
  const w = bnum(v.w, 0, 40000)
  const h = bnum(v.h, 0, 40000)
  if (x === undefined || y === undefined || w === undefined || h === undefined) return null
  return compact({
    id: typeof v.id === 'string' && /^[A-Za-z0-9_-]{1,40}$/.test(v.id) ? v.id : newElementId(),
    x, y, w, h,
    rot: bnum(v.rot, -3600, 3600) || undefined,
    flipH: v.flipH === true ? true : undefined,
    flipV: v.flipV === true ? true : undefined,
    name: str(v.name, 120),
    ph: typeof v.ph === 'string' && NAME.test(v.ph) ? v.ph : undefined,
  })
}

function sanitizeCell(v: unknown): TableCell {
  if (!isObj(v)) return {}
  const b = isObj(v.borders) ? v.borders : {}
  const borders = compact({ l: sanitizeStroke(b.l), t: sanitizeStroke(b.t), r: sanitizeStroke(b.r), b: sanitizeStroke(b.b) })
  const span = Array.isArray(v.span) && v.span.length === 2 && v.span.every(finite)
    ? ([clamp(Math.round(v.span[0] as number), 1, 100), clamp(Math.round(v.span[1] as number), 1, 100)] as [number, number]) : undefined
  return compact({
    text: sanitizeTextBody(v.text),
    fill: sanitizeFill(v.fill),
    borders: Object.keys(borders).length ? borders : undefined,
    span: span && (span[0] > 1 || span[1] > 1) ? span : undefined,
    merged: v.merged === true ? true : undefined,
  })
}

export function sanitizeElement(v: unknown): SlideElement | undefined {
  if (!isObj(v)) return undefined
  const b = base(v)
  if (!b) return undefined
  if (v.type === 'shape') {
    const geom = sanitizeGeometry(v.geom) ?? { preset: 'rect' }
    return compact({ ...b, type: 'shape' as const, geom, fill: sanitizeFill(v.fill) ?? { kind: 'none' as const }, stroke: sanitizeStroke(v.stroke), shadow: sanitizeShadow(v.shadow), text: sanitizeTextBody(v.text) })
  }
  if (v.type === 'image') {
    if (!currentCheck(v.src)) return undefined
    const crop = Array.isArray(v.crop) && v.crop.length === 4 && v.crop.every(finite)
      ? (v.crop.map((n) => clamp(n as number, -1, 1)) as [number, number, number, number]) : undefined
    return compact({ ...b, type: 'image' as const, src: (v.src as string).trim(), crop: crop && crop.some((n) => n !== 0) ? crop : undefined, alpha: alpha(v.alpha), geom: sanitizeGeometry(v.geom), stroke: sanitizeStroke(v.stroke), shadow: sanitizeShadow(v.shadow), alt: str(v.alt, 300) })
  }
  if (v.type === 'table') {
    if (!Array.isArray(v.cols) || !Array.isArray(v.rows)) return undefined
    const cols = v.cols.slice(0, 64).map((c) => bnum(c, 0, 20000) ?? 0)
    if (!cols.length) return undefined
    let cells = 0
    const rows = v.rows.slice(0, 200).flatMap((r): TableElement['rows'] => {
      if (!isObj(r) || !Array.isArray(r.cells)) return []
      const list = r.cells.slice(0, cols.length).map(sanitizeCell)
      cells += list.length
      if (cells > MAX_TABLE_CELLS) return []
      while (list.length < cols.length) list.push({})
      return [{ h: bnum(r.h, 0, 20000) ?? 0, cells: list }]
    })
    if (!rows.length) return undefined
    return { ...b, type: 'table' as const, cols, rows }
  }
  return undefined
}

/** Validates a slide's elements; `media` is the deck's picture table. */
export function sanitizeElements(raw: unknown, media?: Record<string, string>): SlideElement[] {
  if (!Array.isArray(raw)) return []
  const previous = currentCheck
  currentCheck = imageCheckFor(media)
  try {
    const out: SlideElement[] = []
    for (const item of raw) {
      const el = sanitizeElement(item)
      if (el) out.push(el)
      if (out.length >= MAX_ELEMENTS_PER_SLIDE) break
    }
    return out
  } finally {
    currentCheck = previous
  }
}

/** Validates a background fill with the deck's picture table. */
export function sanitizeBackground(raw: unknown, media?: Record<string, string>): Fill | undefined {
  const previous = currentCheck
  currentCheck = imageCheckFor(media)
  try { return sanitizeFill(raw) } finally { currentCheck = previous }
}

/** Keeps only safe pictures, with well-formed ids. */
export function sanitizeMedia(raw: unknown): Record<string, string> {
  const out: Record<string, string> = {}
  if (!isObj(raw)) return out
  let n = 0
  for (const [id, src] of Object.entries(raw)) {
    if (/^m[0-9a-z]{1,12}$/.test(id) && isSafeImageSrc(src)) { out[id] = src.trim(); n++ }
    if (n >= 2000) break
  }
  return out
}

export function newElementId(): string {
  return `e${Date.now().toString(36)}${Math.random().toString(36).slice(2, 8)}`
}

// ── Helpers for building and reading text ─────────────────────────────────────

/** Plain text of a body: paragraphs joined by newlines, line breaks kept. */
export function bodyText(body: TextBody | undefined): string {
  if (!body) return ''
  return body.paragraphs.map((p) => p.runs.map((r) => r.text).join('')).join('\n')
}

export function plainBody(text: string, style: Partial<Run> = {}, para: Partial<Paragraph> = {}): TextBody {
  return { paragraphs: text.split('\n').map((line) => ({ ...para, runs: line ? [{ ...style, text: line }] : [] })) }
}

/** Every piece of text on a slide, in paint order (for search, the rail and the assistant). */
export function elementTexts(elements: SlideElement[]): string[] {
  const out: string[] = []
  for (const el of elements) {
    if (el.type === 'shape' && el.text) {
      const t = bodyText(el.text).trim()
      if (t) out.push(t)
    } else if (el.type === 'table') {
      for (const row of el.rows) {
        const line = row.cells.map((c) => bodyText(c.text).trim()).filter(Boolean).join(' | ')
        if (line) out.push(line)
      }
    }
  }
  return out
}

/**
 * The slide's title, as a person would read it: the title placeholder's text
 * if there is one, else the largest type in the upper half of the slide.
 */
export function deriveTitle(elements: SlideElement[], stageH: number): string {
  const titled = elements.find((e) => e.type === 'shape' && (e.ph === 'title' || e.ph === 'ctrTitle') && bodyText(e.text).trim())
  if (titled && titled.type === 'shape') return bodyText(titled.text).trim().split('\n')[0].slice(0, 300)
  let best = ''
  let bestSize = -1
  for (const e of elements) {
    if (e.type !== 'shape' || !e.text || e.y > stageH / 2) continue
    const text = bodyText(e.text).trim()
    if (!text) continue
    const size = Math.max(0, ...e.text.paragraphs.flatMap((p) => p.runs.map((r) => r.size ?? 18)))
    if (size > bestSize) { bestSize = size; best = text.split('\n')[0] }
  }
  return best.slice(0, 300)
}

// ── Upgrading version-1 decks ────────────────────────────────────────────────

/** A v1 block, as it was stored (fractions of the slide). */
export interface LegacyBlock {
  kind: 'text' | 'image'
  frame: { x: number; y: number; w: number; h: number }
  text?: string
  fontPt?: number
  bold?: boolean
  align?: 'left' | 'center' | 'right' | 'justify'
  color?: string
  src?: string
  alt?: string
}

/** v1 blocks → elements, drawn the way the v1 editor drew them. */
export function migrateBlocks(blocks: LegacyBlock[], aspect: number): SlideElement[] {
  const H = STAGE_W / aspect
  const r = (n: number) => Math.round(n * 100) / 100
  return blocks.map((b): SlideElement => {
    const box = { x: r(b.frame.x * STAGE_W), y: r(b.frame.y * H), w: r(b.frame.w * STAGE_W), h: r(b.frame.h * H) }
    if (b.kind === 'image' && b.src) {
      return { id: newElementId(), type: 'image', ...box, src: b.src, ...(b.alt ? { alt: b.alt } : {}) }
    }
    const style: Run = { text: '', size: b.fontPt ?? 14, ...(b.bold ? { bold: true } : {}), color: b.color ?? '#1f2430' }
    return {
      id: newElementId(),
      type: 'shape',
      ...box,
      geom: { preset: 'rect' },
      fill: { kind: 'none' },
      text: {
        paragraphs: (b.text ?? '').split('\n').map((line) => ({
          runs: line ? [{ ...style, text: line }] : [],
          ...(b.align && b.align !== 'left' ? { align: b.align } : {}),
          lineHeight: 1.04,
          ...(line ? {} : { endSize: style.size }),
        })),
        insets: [0, 0, 0, 0],
      },
    }
  })
}

// ── Plain slides ─────────────────────────────────────────────────────────────

/**
 * A plain title + body slide (authored here or by the assistant) laid out as
 * elements: what the editor shows and the exporter writes. Not stored until
 * the slide is edited visually, so the assistant can keep editing it as text.
 */
export function plainSlideElements(slide: { title: string; body: string }, stageH: number): SlideElement[] {
  const pad = 64
  const titleH = stageH * 0.2
  const bodyTop = pad * 0.75 + titleH + 24
  return [
    {
      id: 'plain-title', type: 'shape', ph: 'title', x: pad, y: pad * 0.75, w: STAGE_W - pad * 2, h: titleH,
      geom: { preset: 'rect' }, fill: { kind: 'none' },
      text: { ...plainBody(slide.title, { size: 36, bold: true, color: '#1f2430' }), anchor: 'bottom' },
    },
    {
      id: 'plain-body', type: 'shape', ph: 'body', x: pad, y: bodyTop, w: STAGE_W - pad * 2, h: Math.max(40, stageH - bodyTop - pad),
      geom: { preset: 'rect' }, fill: { kind: 'none' },
      text: {
        paragraphs: slide.body.split('\n').map((line) => ({
          runs: line ? [{ text: line, size: 22, color: '#374151' }] : [],
          ...(line.trim() ? { bullet: { kind: 'char' as const, char: '•' }, marginLeft: 28, indent: -28 } : {}),
          spaceBefore: 6,
          ...(line ? {} : { endSize: 22 }),
        })),
      },
    },
  ]
}
