// deck/ops.ts — pure operations on slides and their elements.
//
// Everything the editor does to a deck goes through these: they never mutate,
// so undo is just keeping the previous object, and they keep a designed
// slide's `title`/`body` derived from its elements (the rail, the library
// card, search and the assistant read those).

import type { PresentationBody, Slide } from '../../../../utils/workspace/localProvider'
import { newSlideId } from '../../../../utils/workspace/localProvider'
import { isSafeImageSrc } from '../../../../utils/workspace/safeImage'
import type {
  ImageElement, Paragraph, Run, ShapeElement, SlideElement, Stroke, TableCell, TableElement, TextBody,
} from '../../../../utils/workspace/slides/model'
import {
  STAGE_W, bodyText, deriveTitle, elementTexts, newElementId, plainSlideElements, sanitizeElements, sanitizeMedia,
} from '../../../../utils/workspace/slides/model'

// ── Geometry of a slide ──────────────────────────────────────────────────────

export const aspectOf = (s: Slide) => (s.aspect && s.aspect > 0.2 ? s.aspect : 16 / 9)
export const stageHeightOf = (s: Slide) => STAGE_W / aspectOf(s)

/** What the slide shows, as elements (a plain slide is laid out). */
export const elementsOf = (s: Slide): SlideElement[] => s.elements ?? plainSlideElements(s, stageHeightOf(s))

export interface Box { x: number; y: number; w: number; h: number }

/** Axis-aligned bounds of an element, rotation included. */
export function aabb(e: SlideElement): Box {
  if (!e.rot) return { x: e.x, y: e.y, w: e.w, h: e.h }
  const a = (e.rot * Math.PI) / 180
  const c = Math.abs(Math.cos(a)), s = Math.abs(Math.sin(a))
  const w = e.w * c + e.h * s
  const h = e.w * s + e.h * c
  return { x: e.x + e.w / 2 - w / 2, y: e.y + e.h / 2 - h / 2, w, h }
}

export function unionBox(boxes: Box[]): Box | null {
  if (!boxes.length) return null
  const x0 = Math.min(...boxes.map((b) => b.x)), y0 = Math.min(...boxes.map((b) => b.y))
  const x1 = Math.max(...boxes.map((b) => b.x + b.w)), y1 = Math.max(...boxes.map((b) => b.y + b.h))
  return { x: x0, y: y0, w: x1 - x0, h: y1 - y0 }
}

const round2 = (n: number) => Math.round(n * 100) / 100

// ── Slides ───────────────────────────────────────────────────────────────────

/** Replaces a slide's elements: the slide becomes (or stays) designed. */
export function withElements(s: Slide, elements: SlideElement[]): Slide {
  const title = deriveTitle(elements, stageHeightOf(s))
  const body = elementTexts(elements).filter((t) => t.split('\n')[0] !== title).join('\n').slice(0, 20000)
  return { ...s, elements, title, body }
}

export function mapElements(s: Slide, ids: Iterable<string>, fn: (e: SlideElement) => SlideElement): Slide {
  const set = new Set(ids)
  return withElements(s, elementsOf(s).map((e) => (set.has(e.id) ? fn(e) : e)))
}

export function removeElements(s: Slide, ids: Iterable<string>): Slide {
  const set = new Set(ids)
  return withElements(s, elementsOf(s).filter((e) => !set.has(e.id)))
}

export function addElements(s: Slide, els: SlideElement[]): Slide {
  return withElements(s, [...elementsOf(s), ...els])
}

/** Copies of the given elements, offset, placed just above the originals. */
export function duplicateElements(s: Slide, ids: string[], offset = 16): { slide: Slide; ids: string[] } {
  const set = new Set(ids)
  const all = elementsOf(s)
  const copies = all.filter((e) => set.has(e.id)).map((e) => ({ ...structuredClone(e), id: newElementId(), x: round2(e.x + offset), y: round2(e.y + offset) }))
  return { slide: withElements(s, [...all, ...copies]), ids: copies.map((c) => c.id) }
}

export type ZOrder = 'front' | 'back' | 'forward' | 'backward'

export function reorder(s: Slide, ids: string[], how: ZOrder): Slide {
  const set = new Set(ids)
  const all = elementsOf(s)
  const moving = all.filter((e) => set.has(e.id))
  const rest = all.filter((e) => !set.has(e.id))
  if (how === 'front') return withElements(s, [...rest, ...moving])
  if (how === 'back') return withElements(s, [...moving, ...rest])
  const list = [...all]
  if (how === 'forward') {
    for (let i = list.length - 2; i >= 0; i--) {
      if (set.has(list[i].id) && !set.has(list[i + 1].id)) [list[i], list[i + 1]] = [list[i + 1], list[i]]
    }
  } else {
    for (let i = 1; i < list.length; i++) {
      if (set.has(list[i].id) && !set.has(list[i - 1].id)) [list[i], list[i - 1]] = [list[i - 1], list[i]]
    }
  }
  return withElements(s, list)
}

export type AlignMode = 'left' | 'center' | 'right' | 'top' | 'middle' | 'bottom'

/** One element aligns to the slide; several align to their common bounds. */
export function alignElements(s: Slide, ids: string[], mode: AlignMode): Slide {
  const set = new Set(ids)
  const all = elementsOf(s)
  const chosen = all.filter((e) => set.has(e.id))
  const ref = chosen.length > 1 ? unionBox(chosen.map(aabb)) : { x: 0, y: 0, w: STAGE_W, h: stageHeightOf(s) }
  if (!ref) return s
  return withElements(s, all.map((e) => {
    if (!set.has(e.id)) return e
    const b = aabb(e)
    let dx = 0, dy = 0
    if (mode === 'left') dx = ref.x - b.x
    else if (mode === 'center') dx = ref.x + ref.w / 2 - (b.x + b.w / 2)
    else if (mode === 'right') dx = ref.x + ref.w - (b.x + b.w)
    else if (mode === 'top') dy = ref.y - b.y
    else if (mode === 'middle') dy = ref.y + ref.h / 2 - (b.y + b.h / 2)
    else dy = ref.y + ref.h - (b.y + b.h)
    return { ...e, x: round2(e.x + dx), y: round2(e.y + dy) }
  }))
}

/** Spreads 3+ elements evenly between the outermost two. */
export function distribute(s: Slide, ids: string[], axis: 'h' | 'v'): Slide {
  const set = new Set(ids)
  const all = elementsOf(s)
  const chosen = all.filter((e) => set.has(e.id)).map((e) => ({ e, b: aabb(e) }))
  if (chosen.length < 3) return s
  chosen.sort((p, q) => (axis === 'h' ? p.b.x - q.b.x : p.b.y - q.b.y))
  const first = chosen[0].b, last = chosen[chosen.length - 1].b
  const span = axis === 'h' ? last.x + last.w - first.x : last.y + last.h - first.y
  const used = chosen.reduce((n, c) => n + (axis === 'h' ? c.b.w : c.b.h), 0)
  const gap = (span - used) / (chosen.length - 1)
  const moved = new Map<string, number>()
  let at = axis === 'h' ? first.x : first.y
  for (const c of chosen) {
    moved.set(c.e.id, at - (axis === 'h' ? c.b.x : c.b.y))
    at += (axis === 'h' ? c.b.w : c.b.h) + gap
  }
  return withElements(s, all.map((e) => {
    const d = moved.get(e.id)
    if (!d) return e
    return axis === 'h' ? { ...e, x: round2(e.x + d) } : { ...e, y: round2(e.y + d) }
  }))
}

// ── Text ─────────────────────────────────────────────────────────────────────

/** Applies a change to every run (and to the remembered size of empty lines). */
export function mapRuns(body: TextBody, fn: (r: Run) => Run): TextBody {
  return {
    ...body,
    paragraphs: body.paragraphs.map((p) => {
      const runs = p.runs.map(fn)
      if (p.runs.length) return { ...p, runs }
      const size = fn({ text: '', size: p.endSize }).size
      return { ...p, runs, ...(size ? { endSize: size } : {}) }
    }),
  }
}

export function mapParagraphs(body: TextBody, fn: (p: Paragraph, i: number) => Paragraph): TextBody {
  return { ...body, paragraphs: body.paragraphs.map(fn) }
}

/** Applies a text change to an element: a shape's text, or every cell of a table. */
export function mapElementText(e: SlideElement, fn: (b: TextBody) => TextBody): SlideElement {
  if (e.type === 'shape') return e.text ? { ...e, text: fn(e.text) } : e
  if (e.type === 'table') {
    return { ...e, rows: e.rows.map((r) => ({ ...r, cells: r.cells.map((c) => (c.text ? { ...c, text: fn(c.text) } : c)) })) }
  }
  return e
}

/** The first run that has text (or the first run) of an element: what the toolbar shows. */
export function leadRun(e: SlideElement | undefined): Run | undefined {
  if (!e) return undefined
  const bodies: TextBody[] = e.type === 'shape' && e.text ? [e.text]
    : e.type === 'table' ? e.rows.flatMap((r) => r.cells.flatMap((c) => (c.text ? [c.text] : []))) : []
  for (const b of bodies) for (const p of b.paragraphs) for (const r of p.runs) if (r.text.trim()) return r
  return bodies[0]?.paragraphs[0]?.runs[0]
}

export function leadParagraph(e: SlideElement | undefined): Paragraph | undefined {
  if (e?.type === 'shape') return e.text?.paragraphs.find((p) => p.runs.some((r) => r.text.trim())) ?? e.text?.paragraphs[0]
  return undefined
}

export const hasText = (b: TextBody | undefined) => !!b && bodyText(b).trim().length > 0

// ── New elements ─────────────────────────────────────────────────────────────

export interface TextDefaults { font: string; color: string }

/** The font and colour most of the deck's text uses, for new text to match. */
export function deckTextDefaults(body: PresentationBody): TextDefaults {
  const fonts = new Map<string, number>()
  const colors = new Map<string, number>()
  const count = (r: Run) => {
    const n = r.text.trim().length
    if (!n) return
    if (r.font) fonts.set(r.font, (fonts.get(r.font) ?? 0) + n)
    colors.set(r.color ?? '#000000', (colors.get(r.color ?? '#000000') ?? 0) + n)
  }
  for (const s of body.slides) {
    for (const e of s.elements ?? []) {
      if (e.type === 'shape' && e.text) e.text.paragraphs.forEach((p) => p.runs.forEach(count))
    }
  }
  const top = (m: Map<string, number>, fallback: string) => [...m.entries()].sort((a, b) => b[1] - a[1])[0]?.[0] ?? fallback
  return { font: top(fonts, 'Calibri'), color: top(colors, '#000000') }
}

const emptyBody = (style: Partial<Run>, para: Partial<Paragraph> = {}, extra: Partial<TextBody> = {}): TextBody => ({
  paragraphs: [{ ...para, runs: [{ ...style, text: '' }] }],
  ...extra,
})

export function newTextBox(x: number, y: number, d: TextDefaults): ShapeElement {
  return {
    id: newElementId(), type: 'shape', name: 'Text box', x: round2(x), y: round2(y), w: 480, h: 64,
    geom: { preset: 'rect' }, fill: { kind: 'none' },
    text: emptyBody({ font: d.font, size: 24, color: d.color }),
  }
}

/** Shapes offered by the Insert menu, with the size they start at. */
export const SHAPE_PRESETS: { preset: string; w: number; h: number; line?: boolean; arrow?: boolean }[] = [
  { preset: 'rect', w: 240, h: 150 },
  { preset: 'roundRect', w: 240, h: 150 },
  { preset: 'ellipse', w: 180, h: 180 },
  { preset: 'triangle', w: 200, h: 170 },
  { preset: 'diamond', w: 190, h: 190 },
  { preset: 'hexagon', w: 210, h: 180 },
  { preset: 'parallelogram', w: 240, h: 140 },
  { preset: 'chevron', w: 200, h: 140 },
  { preset: 'rightArrow', w: 240, h: 120 },
  { preset: 'star5', w: 190, h: 180 },
  { preset: 'wedgeRectCallout', w: 240, h: 140 },
  { preset: 'line', w: 260, h: 0, line: true },
  { preset: 'straightConnector1', w: 260, h: 0, line: true, arrow: true },
]

const ACCENT = '#4472c4'
const ACCENT_DARK = '#2f528f'

export function newShape(preset: string, cx: number, cy: number, d: TextDefaults): ShapeElement {
  const spec = SHAPE_PRESETS.find((p) => p.preset === preset) ?? SHAPE_PRESETS[0]
  const base = { id: newElementId(), type: 'shape' as const, name: spec.preset, x: round2(cx - spec.w / 2), y: round2(cy - spec.h / 2), w: spec.w, h: spec.h, geom: { preset: spec.preset } }
  if (spec.line) {
    return { ...base, fill: { kind: 'none' }, stroke: { color: ACCENT, width: 2.67, ...(spec.arrow ? { tail: 'triangle' as const } : {}) } }
  }
  return {
    ...base,
    fill: { kind: 'solid', color: ACCENT },
    stroke: { color: ACCENT_DARK, width: 1.33 },
    text: emptyBody({ font: d.font, size: 18, color: '#ffffff' }, { align: 'center' }, { anchor: 'middle' }),
  }
}

export function newImage(src: string, naturalW: number, naturalH: number, stageH: number): ImageElement {
  const maxW = STAGE_W * 0.6, maxH = stageH * 0.6
  const k = Math.min(1, maxW / Math.max(1, naturalW), maxH / Math.max(1, naturalH))
  const w = Math.max(8, naturalW * k), h = Math.max(8, naturalH * k)
  return { id: newElementId(), type: 'image', name: 'Picture', x: round2((STAGE_W - w) / 2), y: round2((stageH - h) / 2), w: round2(w), h: round2(h), src }
}

export function newTable(rows: number, cols: number, stageH: number, d: TextDefaults): TableElement {
  const w = Math.min(1100, cols * 170)
  const rowH = 44
  const line: Stroke = { color: '#ffffff', width: 1.33 }
  const cell = (r: number): TableCell => ({
    fill: { kind: 'solid', color: r === 0 ? ACCENT : r % 2 ? '#cfd5ea' : '#e9ebf5' },
    borders: { l: line, t: line, r: line, b: line },
    text: emptyBody({ font: d.font, size: 16, color: r === 0 ? '#ffffff' : '#000000', ...(r === 0 ? { bold: true } : {}) }, {}, { anchor: 'middle' }),
  })
  return {
    id: newElementId(), type: 'table', name: 'Table',
    x: round2((STAGE_W - w) / 2), y: round2(Math.max(20, (stageH - rows * rowH) / 2)), w, h: rows * rowH,
    cols: Array.from({ length: cols }, () => round2(w / cols)),
    rows: Array.from({ length: rows }, (_, r) => ({ h: rowH, cells: Array.from({ length: cols }, () => cell(r)) })),
  }
}

// ── Slides in the deck ───────────────────────────────────────────────────────

/**
 * A new slide after `after`. In a designed deck it is designed too: the same
 * background and a title + text box in the deck's own font and colour, so it
 * matches its neighbours. A plain deck gets a plain slide (still editable by
 * the assistant).
 */
export function newSlideLike(after: Slide | undefined, deck: PresentationBody): Slide {
  const base: Slide = { id: newSlideId(), title: '', body: '', ...(after?.aspect ? { aspect: after.aspect } : {}) }
  if (!after?.elements) return base
  const d = deckTextDefaults(deck)
  const stageH = stageHeightOf(base)
  const laid = plainSlideElements({ title: '', body: '' }, stageH).map((e): SlideElement => {
    if (e.type !== 'shape') return e
    const title = e.ph === 'title'
    return {
      ...e,
      id: newElementId(),
      text: { ...e.text, paragraphs: [{ runs: [{ text: '', font: d.font, color: d.color, size: title ? 36 : 22, ...(title ? { bold: true } : {}) }] }], anchor: title ? 'bottom' : 'top' },
    }
  })
  return { ...base, elements: laid, ...(after.background ? { background: after.background } : {}) }
}

export function duplicateSlide(s: Slide): Slide {
  return { ...structuredClone(s), id: newSlideId() }
}

export function moveSlide(slides: Slide[], from: number, to: number): Slide[] {
  if (from === to || from < 0 || from >= slides.length) return slides
  const next = [...slides]
  const [s] = next.splice(from, 1)
  next.splice(Math.max(0, Math.min(next.length, to)), 0, s)
  return next
}

// ── Pictures ─────────────────────────────────────────────────────────────────

/** Stores a picture once in the deck's media table; returns the reference. */
export function addMedia(body: PresentationBody, dataUri: string): { body: PresentationBody; ref: string } | null {
  if (!isSafeImageSrc(dataUri)) return null
  const media = body.media ?? {}
  for (const [id, v] of Object.entries(media)) if (v === dataUri) return { body, ref: `media:${id}` }
  let n = Object.keys(media).length
  let id = `m${n.toString(36)}`
  while (media[id]) id = `m${(++n).toString(36)}`
  return { body: { ...body, media: { ...media, [id]: dataUri } }, ref: `media:${id}` }
}

/**
 * One encrypted document may be ~8 MB of base64, i.e. about 6 MB of JSON.
 * Checked before a picture is added, so the deck never reaches a state that
 * can no longer be saved.
 */
export const MAX_DECK_JSON = 6_000_000
export const deckSize = (body: PresentationBody) => JSON.stringify(body).length

// ── Clipboard ────────────────────────────────────────────────────────────────

export const CLIP_TYPE = 'web application/x-avikeep-slide-elements'
export const CLIP_TYPE_PLAIN = 'application/x-avikeep-slide-elements'

/** Elements plus the pictures they use, so they can be pasted into another deck. */
export function clipPayload(els: SlideElement[], body: PresentationBody): string {
  const media: Record<string, string> = {}
  const note = (src: string | undefined) => { if (src?.startsWith('media:') && body.media?.[src.slice(6)]) media[src.slice(6)] = body.media[src.slice(6)] }
  for (const e of els) {
    if (e.type === 'image') note(e.src)
    if (e.type === 'shape' && e.fill.kind === 'image') note(e.fill.src)
    if (e.type === 'table') for (const r of e.rows) for (const c of r.cells) if (c.fill?.kind === 'image') note(c.fill.src)
  }
  return JSON.stringify({ v: 1, elements: els, media })
}

/**
 * Pasted elements: re-validated exactly like a stored deck (the clipboard is
 * untrusted), pictures re-homed into this deck's media table, new ids.
 */
export function readClipPayload(text: string, body: PresentationBody, offset: number): { body: PresentationBody; elements: SlideElement[] } | null {
  let raw: unknown
  try { raw = JSON.parse(text) } catch { return null }
  if (!raw || typeof raw !== 'object') return null
  const r = raw as { elements?: unknown; media?: unknown }
  const media = sanitizeMedia(r.media)
  const els = sanitizeElements(r.elements, media)
  if (!els.length) return null
  let next = body
  const remap = new Map<string, string>()
  for (const [id, uri] of Object.entries(media)) {
    const added = addMedia(next, uri)
    if (added) { next = added.body; remap.set(`media:${id}`, added.ref) }
  }
  const fix = (src: string) => remap.get(src) ?? src
  const out = els.map((e): SlideElement => {
    const moved = { ...e, id: newElementId(), x: round2(e.x + offset), y: round2(e.y + offset) }
    if (moved.type === 'image') return { ...moved, src: fix(moved.src) }
    if (moved.type === 'shape' && moved.fill.kind === 'image') return { ...moved, fill: { ...moved.fill, src: fix(moved.fill.src) } }
    if (moved.type === 'table') {
      return { ...moved, rows: moved.rows.map((row) => ({ ...row, cells: row.cells.map((c) => (c.fill?.kind === 'image' ? { ...c, fill: { ...c.fill, src: fix(c.fill.src) } } : c)) })) }
    }
    return moved
  })
  return { body: next, elements: out }
}
