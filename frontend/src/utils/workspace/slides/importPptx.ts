// slides/importPptx.ts — a .pptx, read the way PowerPoint draws it.
//
// A slide's look is spread over four parts: the slide itself, its layout, the
// layout's master and the master's theme. A text box on the slide may carry no
// position, size, font or colour of its own and get all of them from a
// placeholder on the layout, which gets the rest from the master, whose colours
// are theme slots remapped by the master's colour map. Drawing only what is on
// the slide (what version 1 did) is how a deck ends up as white text on white.
//
// So for every slide this resolves, in order: background (slide → layout →
// master), the master's and layout's own artwork, then the slide's shapes,
// pictures, groups, tables and SmartArt drawings, with text styles merged down
// the same inheritance chain PowerPoint uses. What cannot be represented
// (charts, video, OLE objects, unsupported picture formats) is counted and
// reported, never silently dropped.
//
// Runs anywhere: no DOM is needed (see ./xml), so it is unit-tested in Node.

import type {
  Bullet, Fill, Geometry, ImageElement, Paragraph, Run, Shadow, ShapeElement, SlideElement, Stroke, TableCell,
  TableElement, TextBody,
} from './model'
import { counted } from '../dropped'
import type { Dropped, Lost } from '../dropped'
import { STAGE_W, bodyText, deriveTitle, elementTexts, newElementId } from './model'
import type { ColorContext, ColorMap, Rgba, ThemeColors } from './color'
import { DEFAULT_CLR_MAP, readColorMap, readThemeColors, resolveColor, toHex } from './color'
import { customPathsFromXml } from './geometry'
import type { XNode } from './xml'
import { attr, bool, child, deep, firstDeep, kids, num, parseXmlBytes, path } from './xml'

export interface ImportedSlide {
  id: string
  title: string
  body: string
  aspect: number
  elements: SlideElement[]
  background?: Fill
  notes?: string
  hidden?: boolean
}

export interface PptxImportResult {
  slides: ImportedSlide[]
  /** media id → data: URI */
  media: Record<string, string>
  slideWidthEmu: number
  aspect: number
  dropped: Dropped[]
}

export interface MediaShrinker {
  /** Returns smaller bytes for a picture, or null to keep it as it is. */
  (bytes: Uint8Array, mime: string): Promise<{ bytes: Uint8Array; mime: string } | null>
}

export interface PptxImportOptions {
  shrink?: MediaShrinker
  /** Ceiling on the decoded bytes of all pictures together. */
  maxMediaBytes?: number
}

/** Pictures are inlined; the encrypted document must stay under 8 MB. */
export const DEFAULT_MAX_MEDIA_BYTES = 4_400_000

// ── Package plumbing ─────────────────────────────────────────────────────────

type Parts = Map<string, Uint8Array>

function dirOf(p: string) { const i = p.lastIndexOf('/'); return i < 0 ? '' : p.slice(0, i) }

function resolveTarget(base: string, target: string): string {
  if (target.startsWith('/')) return target.slice(1)
  const segs = base ? base.split('/').filter(Boolean) : []
  for (const s of target.split('/')) {
    if (!s || s === '.') continue
    if (s === '..') segs.pop()
    else segs.push(s)
  }
  return segs.join('/')
}

interface Rel { target: string; type: string; external: boolean }

function readRels(parts: Parts, owner: string): Map<string, Rel> {
  const dir = dirOf(owner)
  const file = owner.slice(dir.length ? dir.length + 1 : 0)
  const xml = parseXmlBytes(parts.get(`${dir ? `${dir}/` : ''}_rels/${file}.rels`))
  const out = new Map<string, Rel>()
  if (!xml) return out
  for (const r of kids(xml, 'Relationship')) {
    const id = attr(r, 'Id'); const target = attr(r, 'Target')
    if (!id || !target) continue
    const external = (attr(r, 'TargetMode') ?? '').toLowerCase() === 'external'
    out.set(id, { target: external ? target : resolveTarget(dir, target), type: attr(r, 'Type') ?? '', external })
  }
  return out
}

const relOfType = (rels: Map<string, Rel>, suffix: string) =>
  [...rels.values()].find((r) => r.type.endsWith(suffix) && !r.external)?.target ?? null

// ── Pictures ─────────────────────────────────────────────────────────────────

export function sniffMime(b: Uint8Array): string | null {
  const at = (i: number) => (i < b.length ? b[i] : -1)
  if (at(0) === 0x89 && at(1) === 0x50 && at(2) === 0x4e && at(3) === 0x47) return 'image/png'
  if (at(0) === 0xff && at(1) === 0xd8 && at(2) === 0xff) return 'image/jpeg'
  if (at(0) === 0x47 && at(1) === 0x49 && at(2) === 0x46 && at(3) === 0x38) return 'image/gif'
  if (at(0) === 0x52 && at(1) === 0x49 && at(2) === 0x46 && at(3) === 0x46 && at(8) === 0x57 && at(9) === 0x45 && at(10) === 0x42 && at(11) === 0x50) return 'image/webp'
  if (at(0) === 0x42 && at(1) === 0x4d) return 'image/bmp'
  return null
}

function toBase64(bytes: Uint8Array): string {
  let s = ''
  for (let i = 0; i < bytes.length; i += 0x8000) s += String.fromCharCode(...bytes.subarray(i, i + 0x8000))
  return btoa(s)
}

interface MediaStore {
  byPath: Map<string, string | null>
  items: Map<string, { bytes: Uint8Array; mime: string }>
  unsupported: number
  missing: number
}

function mediaRef(parts: Parts, store: MediaStore, rels: Map<string, Rel>, relId: string | null): string | null {
  if (!relId) return null
  const rel = rels.get(relId)
  if (!rel || rel.external) { store.missing++; return null }
  // A picture used again (a master logo on every slide, a repeated icon)
  // refers to the entry made the first time.
  if (store.byPath.has(rel.target)) {
    const known = store.byPath.get(rel.target)
    return known ? `media:${known}` : null
  }
  const bytes = parts.get(rel.target)
  const mime = bytes ? sniffMime(bytes) : null
  let id: string | null = null
  if (!bytes) store.missing++
  else if (!mime) store.unsupported++
  else {
    id = `m${store.items.size.toString(36)}`
    store.items.set(id, { bytes, mime })
  }
  store.byPath.set(rel.target, id)
  return id ? `media:${id}` : null
}

// ── Theme, style and text-style context ──────────────────────────────────────

interface ThemeInfo {
  colors: ThemeColors
  majorFont: string
  minorFont: string
  fillStyles: XNode[]
  lineStyles: XNode[]
  bgFillStyles: XNode[]
  effectStyles: XNode[]
}

function readTheme(xml: XNode | null): ThemeInfo {
  const font = (kind: 'majorFont' | 'minorFont') => attr(firstDeep(firstDeep(xml, kind), 'latin'), 'typeface') ?? ''
  const fmt = firstDeep(xml, 'fmtScheme')
  return {
    colors: readThemeColors(xml),
    majorFont: font('majorFont') || 'Calibri Light',
    minorFont: font('minorFont') || 'Calibri',
    fillStyles: child(fmt, 'fillStyleLst')?.children ?? [],
    lineStyles: child(fmt, 'lnStyleLst')?.children ?? [],
    bgFillStyles: child(fmt, 'bgFillStyleLst')?.children ?? [],
    effectStyles: child(fmt, 'effectStyleLst')?.children ?? [],
  }
}

/** Placeholder identity: matched by idx when present, else by type. */
interface PhKey { type: string; idx: string | null }

function phOf(node: XNode): PhKey | null {
  const nv = node.children.find((c) => /^nv[A-Za-z]*Pr$/.test(c.local))
  const ph = path(nv, 'nvPr', 'ph')
  if (!ph) return null
  return { type: attr(ph, 'type') ?? 'obj', idx: attr(ph, 'idx') }
}

const normType = (t: string) => (t === 'ctrTitle' ? 'title' : t)

function findPh(tree: XNode | null, key: PhKey, byTypeOnly = false): XNode | null {
  if (!tree) return null
  const cands = deep(tree, 'sp').concat(deep(tree, 'pic'))
  if (!byTypeOnly && key.idx !== null) {
    const hit = cands.find((n) => phOf(n)?.idx === key.idx)
    if (hit) return hit
  }
  const want = normType(key.type)
  const typed = cands.find((n) => { const k = phOf(n); return k && normType(k.type) === want })
  if (typed) return typed
  // A body-ish placeholder (subTitle, obj) falls back to the master's body.
  if (byTypeOnly && ['subTitle', 'obj', 'body', 'tbl', 'chart', 'pic', 'media', 'clipArt', 'dgm'].includes(key.type)) {
    return cands.find((n) => phOf(n)?.type === 'body') ?? null
  }
  return null
}

interface PartCtx {
  parts: Parts
  rels: Map<string, Rel>
  media: MediaStore
  colors: ColorContext
  theme: ThemeInfo
  /** px per EMU */
  k: number
  dropped: Partial<Record<Lost, number>>
  /** Text-style chain shared by the slide part (defaultTextStyle, master txStyles). */
  defaultTextStyle: XNode | null
  masterTxStyles: XNode | null
  /** For slide parts: the layout and master spTrees for placeholder inheritance. */
  layoutTree: XNode | null
  masterTree: XNode | null
  tableStyles: XNode | null
}

const drop = (ctx: PartCtx, what: Lost) => { ctx.dropped[what] = (ctx.dropped[what] ?? 0) + 1 }

// ── Fills, lines, effects ────────────────────────────────────────────────────

const rgbaFill = (c: Rgba): Fill => (c.a < 1 ? { kind: 'solid', color: toHex(c), alpha: Math.round(c.a * 1000) / 1000 } : { kind: 'solid', color: toHex(c) })

function readFill(node: XNode | null, ctx: PartCtx, colors: ColorContext = ctx.colors): Fill | null {
  if (!node) return null
  for (const c of node.children) {
    switch (c.local) {
      case 'noFill': return { kind: 'none' }
      case 'solidFill': {
        const col = resolveColor(c, colors)
        return col ? rgbaFill(col) : null
      }
      case 'gradFill': {
        const stops = kids(child(c, 'gsLst'), 'gs').flatMap((gs) => {
          const col = resolveColor(gs, colors)
          return col ? [{ at: Math.min(1, Math.max(0, (num(gs, 'pos') ?? 0) / 100000)), color: toHex(col), ...(col.a < 1 ? { alpha: Math.round(col.a * 1000) / 1000 } : {}) }] : []
        }).sort((a, b) => a.at - b.at)
        if (!stops.length) return null
        if (stops.length === 1) return { kind: 'solid', color: stops[0].color }
        const lin = child(c, 'lin')
        const radial = !!child(c, 'path')
        return { kind: 'gradient', angle: lin ? (num(lin, 'ang') ?? 0) / 60000 : 90, ...(radial ? { radial: true } : {}), stops }
      }
      case 'blipFill': {
        const ref = mediaRef(ctx.parts, ctx.media, ctx.rels, attr(child(c, 'blip'), 'embed'))
        return ref ? { kind: 'image', src: ref, ...(child(c, 'tile') ? { tile: true } : {}) } : null
      }
      case 'pattFill': {
        const fg = resolveColor(child(c, 'fgClr'), colors)
        return fg ? rgbaFill(fg) : null
      }
      case 'grpFill': return { kind: 'none' }
    }
  }
  return null
}

/** A style matrix reference (fillRef / lnRef / effectRef idx) → the theme entry with phClr bound. */
function styleRef(ref: XNode | null, list: XNode[], ctx: PartCtx): { node: XNode | null; colors: ColorContext } {
  const idx = num(ref, 'idx') ?? 0
  const node = idx > 0 ? list[(idx >= 1000 ? idx - 1001 : idx - 1)] ?? null : null
  return { node, colors: { ...ctx.colors, ph: resolveColor(ref, ctx.colors) } }
}

const DASH: Record<string, Stroke['dash']> = { dash: 'dash', sysDash: 'dash', lgDash: 'longDash', lgDashDot: 'dashDot', lgDashDotDot: 'dashDot', dot: 'dot', sysDot: 'dot', dashDot: 'dashDot', sysDashDot: 'dashDot', sysDashDotDot: 'dashDot' }
const ARROW = new Set(['triangle', 'arrow', 'stealth', 'diamond', 'oval'])

function readLine(ln: XNode | null, ctx: PartCtx, colors: ColorContext = ctx.colors): Stroke | 'none' | null {
  if (!ln) return null
  if (child(ln, 'noFill')) return 'none'
  const fill = readFill(ln, ctx, colors)
  if (!fill || fill.kind === 'none') return fill?.kind === 'none' ? 'none' : null
  const color = fill.kind === 'solid' ? fill.color : fill.kind === 'gradient' ? fill.stops[0].color : '#000000'
  const alpha = fill.kind === 'solid' ? fill.alpha : undefined
  const wEmu = num(ln, 'w') ?? 9525
  const dash = DASH[attr(child(ln, 'prstDash'), 'val') ?? '']
  const head = attr(child(ln, 'headEnd'), 'type') ?? ''
  const tail = attr(child(ln, 'tailEnd'), 'type') ?? ''
  return {
    color,
    ...(alpha !== undefined ? { alpha } : {}),
    width: Math.max(0.25, Math.round(wEmu * ctx.k * 100) / 100),
    ...(dash ? { dash } : {}),
    ...(ARROW.has(head) ? { head: head as Stroke['head'] } : {}),
    ...(ARROW.has(tail) ? { tail: tail as Stroke['tail'] } : {}),
  }
}

function readShadow(effectLst: XNode | null, ctx: PartCtx, colors: ColorContext = ctx.colors): Shadow | undefined {
  const sh = child(effectLst, 'outerShdw')
  if (!sh) return undefined
  const c = resolveColor(sh, colors)
  if (!c) return undefined
  const dist = (num(sh, 'dist') ?? 0) * ctx.k
  const dir = ((num(sh, 'dir') ?? 0) / 60000) * Math.PI / 180
  return {
    color: toHex(c),
    alpha: Math.round(c.a * 1000) / 1000,
    blur: Math.round((num(sh, 'blurRad') ?? 0) * ctx.k * 100) / 100,
    dx: Math.round(dist * Math.cos(dir) * 100) / 100,
    dy: Math.round(dist * Math.sin(dir) * 100) / 100,
  }
}

// ── Geometry and transforms ──────────────────────────────────────────────────

interface Box { x: number; y: number; w: number; h: number; rot: number; flipH: boolean; flipV: boolean }

/** Maps a child's EMU box into slide EMU (identity for top-level shapes). */
type Tf = (b: Box) => Box

const identity: Tf = (b) => b

function readXfrm(x: XNode | null): Box | null {
  if (!x) return null
  const off = child(x, 'off'); const ext = child(x, 'ext')
  const ox = num(off, 'x'); const oy = num(off, 'y'); const cx = num(ext, 'cx'); const cy = num(ext, 'cy')
  if (ox === null || oy === null || cx === null || cy === null) return null
  return { x: ox, y: oy, w: Math.max(0, cx), h: Math.max(0, cy), rot: (num(x, 'rot') ?? 0) / 60000, flipH: bool(x, 'flipH') === true, flipV: bool(x, 'flipV') === true }
}

/** The transform a group applies to its children (child space → parent space). */
function groupTf(grpSpPr: XNode | null, outer: Tf): Tf {
  const x = child(grpSpPr, 'xfrm')
  const g = readXfrm(x)
  if (!g) return outer
  const chOff = child(x, 'chOff'); const chExt = child(x, 'chExt')
  const cox = num(chOff, 'x') ?? 0; const coy = num(chOff, 'y') ?? 0
  const sx = (num(chExt, 'cx') ?? 0) > 0 ? g.w / (num(chExt, 'cx') as number) : 1
  const sy = (num(chExt, 'cy') ?? 0) > 0 ? g.h / (num(chExt, 'cy') as number) : 1
  const gcx = g.x + g.w / 2; const gcy = g.y + g.h / 2
  const rad = (g.rot * Math.PI) / 180
  return (b) => {
    let x0 = g.x + (b.x - cox) * sx
    let y0 = g.y + (b.y - coy) * sy
    const w = b.w * sx; const h = b.h * sy
    let flipH = b.flipH; let flipV = b.flipV
    if (g.flipH) { x0 = g.x + g.w - (x0 - g.x) - w; flipH = !flipH }
    if (g.flipV) { y0 = g.y + g.h - (y0 - g.y) - h; flipV = !flipV }
    let rot = b.rot
    if (g.rot) {
      // Rotate the child's centre about the group's centre.
      const cx = x0 + w / 2 - gcx; const cy = y0 + h / 2 - gcy
      const nx = cx * Math.cos(rad) - cy * Math.sin(rad); const ny = cx * Math.sin(rad) + cy * Math.cos(rad)
      x0 = gcx + nx - w / 2; y0 = gcy + ny - h / 2
      rot += g.rot
    }
    return outer({ x: x0, y: y0, w, h, rot, flipH, flipV })
  }
}

function readGeometry(spPr: XNode | null): Geometry | null {
  const prst = child(spPr, 'prstGeom')
  if (prst) {
    const name = attr(prst, 'prst') ?? 'rect'
    const adj: Record<string, number> = {}
    for (const gd of kids(child(prst, 'avLst'), 'gd')) {
      const m = /^val\s+(-?\d+)$/.exec(attr(gd, 'fmla') ?? '')
      const key = attr(gd, 'name') ?? ''
      if (m && /^adj\d?$/.test(key)) adj[key] = Number(m[1])
    }
    return { preset: /^[A-Za-z0-9]{1,40}$/.test(name) ? name : 'rect', ...(Object.keys(adj).length ? { adj } : {}) }
  }
  const cust = child(spPr, 'custGeom')
  if (cust) {
    const paths = customPathsFromXml(cust)
    return paths ? { paths } : { preset: 'rect' }
  }
  return null
}

/**
 * A custom path with no w/h of its own is drawn in the shape's own extents
 * (EMU), so the renderer and the exporter can always scale by w/h.
 */
function sizedGeometry(geom: Geometry, box: Box): Geometry {
  if (!('paths' in geom)) return geom
  return { paths: geom.paths.map((p) => ({ ...p, w: p.w || box.w || 1, h: p.h || box.h || 1 })) }
}

// ── Text ─────────────────────────────────────────────────────────────────────

/** Level style lists, lowest priority first. Each is an XNode with lvl1pPr..lvl9pPr. */
type StyleChain = (XNode | null)[]

const lvlNode = (list: XNode | null, level: number) => child(list, `lvl${level + 1}pPr`)

/** Merged paragraph properties for a level: attributes + the latest child of each kind. */
function mergeLevel(chain: StyleChain, level: number): { attrs: Record<string, string>; parts: Map<string, XNode>; rpr: XNode[] } {
  const attrs: Record<string, string> = {}
  const parts = new Map<string, XNode>()
  const rpr: XNode[] = []
  for (const list of chain) {
    const n = lvlNode(list, level)
    if (!n) continue
    Object.assign(attrs, n.attrs)
    for (const c of n.children) {
      if (c.local === 'defRPr') rpr.push(c)
      else if (c.local === 'buNone' || c.local === 'buChar' || c.local === 'buAutoNum' || c.local === 'buBlip') {
        parts.delete('buNone'); parts.delete('buChar'); parts.delete('buAutoNum'); parts.delete('buBlip')
        parts.set(c.local, c)
      } else parts.set(c.local, c)
    }
  }
  return { attrs, parts, rpr }
}

const WINGDINGS: Record<string, string> = { '§': '▪', 'Ø': '➢', 'ü': '✓', 'q': '❑', 'v': '❖', 'n': '■', 'l': '●', 'Ÿ': '•', 'ð': '➢', 'ä': '➤', 'ê': '✦', '': '•' }

interface RunCtx {
  ctx: PartCtx
  /** text colour from the shape style's fontRef */
  fontRefColor: Rgba | null
  fontRefFont: string | null
}

function applyRunProps(run: Run, rpr: XNode | null, rc: RunCtx): void {
  if (!rpr) return
  const { ctx } = rc
  const sz = num(rpr, 'sz')
  if (sz !== null && sz > 0) run.size = sz / 100
  const b = attr(rpr, 'b'); if (b !== null) run.bold = b === '1' || b === 'true' ? true : undefined
  const i = attr(rpr, 'i'); if (i !== null) run.italic = i === '1' || i === 'true' ? true : undefined
  const u = attr(rpr, 'u'); if (u !== null) run.underline = u !== 'none' ? true : undefined
  const st = attr(rpr, 'strike'); if (st !== null) run.strike = st !== 'noStrike' ? true : undefined
  const bl = num(rpr, 'baseline'); if (bl !== null) run.baseline = bl / 1000 || undefined
  const spc = num(rpr, 'spc'); if (spc !== null) run.spacing = spc / 100 || undefined
  const cap = attr(rpr, 'cap'); if (cap !== null) run.caps = cap === 'all' ? true : undefined
  const fill = readFill(rpr, ctx)
  if (fill?.kind === 'solid') { run.color = fill.color; run.alpha = fill.alpha }
  else if (fill?.kind === 'gradient') run.color = fill.stops[0].color
  const latin = attr(child(rpr, 'latin'), 'typeface')
  if (latin) run.font = resolveFont(latin, ctx.theme)
  const hl = resolveColor(child(rpr, 'highlight'), ctx.colors)
  if (hl) run.highlight = toHex(hl)
  const link = attr(child(rpr, 'hlinkClick'), 'id')
  if (link) {
    const rel = ctx.rels.get(link)
    if (rel?.external && /^(https?:\/\/|mailto:)/i.test(rel.target)) run.link = rel.target
  }
}

function resolveFont(face: string, theme: ThemeInfo): string {
  if (face.startsWith('+mj')) return theme.majorFont
  if (face.startsWith('+mn')) return theme.minorFont
  return face
}

function readTextBody(txBody: XNode | null, chain: StyleChain, inheritedBodyPr: XNode[], rc: RunCtx): TextBody | undefined {
  if (!txBody) return undefined
  const { ctx } = rc
  const bodyPrs = [...inheritedBodyPr, child(txBody, 'bodyPr')].filter((x): x is XNode => !!x)
  const ba = (name: string) => { let v: string | null = null; for (const b of bodyPrs) { const x = attr(b, name); if (x !== null) v = x } return v }
  const insetPx = (name: string, def: number) => { const v = ba(name); return Math.round((v !== null ? Number(v) : def) * ctx.k * 100) / 100 }
  const anchorRaw = ba('anchor')
  const lastBody = bodyPrs[bodyPrs.length - 1]
  const autofit = child(lastBody, 'normAutofit')
  const fullChain: StyleChain = [...chain, child(txBody, 'lstStyle')]

  const paragraphs: Paragraph[] = []
  for (const p of kids(txBody, 'p')) {
    const pPr = child(p, 'pPr')
    const level = Math.min(8, Math.max(0, num(pPr, 'lvl') ?? 0))
    const merged = mergeLevel(fullChain, level)
    const pa = { ...merged.attrs, ...(pPr?.attrs ?? {}) }
    const partOf = (name: string) => child(pPr, name) ?? merged.parts.get(name) ?? null
    // Bullet choice: the paragraph's own beats the inherited one.
    let bulletNode: XNode | null = null
    for (const k of ['buNone', 'buChar', 'buAutoNum']) if (child(pPr, k)) bulletNode = child(pPr, k)
    if (!bulletNode) for (const k of ['buNone', 'buChar', 'buAutoNum']) if (merged.parts.has(k)) bulletNode = merged.parts.get(k) ?? null

    // Base run: inherited level defaults, then the shape style's fontRef, then pPr's defRPr.
    const base: Run = { text: '' }
    for (const r of merged.rpr) applyRunProps(base, r, rc)
    if (rc.fontRefColor && !merged.rpr.some((r) => child(r, 'solidFill'))) base.color = toHex(rc.fontRefColor)
    if (!base.font) base.font = rc.fontRefFont ?? ctx.theme.minorFont
    applyRunProps(base, child(pPr, 'defRPr'), rc)

    const runs: Run[] = []
    for (const c of p.children) {
      if (c.local === 'r' || c.local === 'fld') {
        const run: Run = { ...base, text: child(c, 't')?.text ?? '' }
        applyRunProps(run, child(c, 'rPr'), rc)
        if (run.text) runs.push(cleanRun(run))
      } else if (c.local === 'br') {
        const run: Run = { ...base, text: '\n' }
        applyRunProps(run, child(c, 'rPr'), rc)
        runs.push(cleanRun(run))
      }
    }
    const endRun: Run = { ...base, text: '' }
    applyRunProps(endRun, child(p, 'endParaRPr'), rc)

    const firstSize = runs[0]?.size ?? endRun.size ?? 18
    const spacing = (node: XNode | null): number | undefined => {
      if (!node) return undefined
      const pts = num(child(node, 'spcPts'), 'val'); if (pts !== null) return pts / 100
      const pct = num(child(node, 'spcPct'), 'val'); if (pct !== null) return (pct / 100000) * firstSize * 1.2
      return undefined
    }
    const lnSpc = partOf('lnSpc')
    const lnPct = num(child(lnSpc, 'spcPct'), 'val')
    const lnPts = num(child(lnSpc, 'spcPts'), 'val')
    const algn = pa.algn
    const bullet = readBullet(bulletNode, partOf('buClr'), partOf('buSzPct'), partOf('buFont'), ctx)

    const para: Paragraph = {
      runs,
      ...(algn === 'ctr' ? { align: 'center' as const } : algn === 'r' ? { align: 'right' as const } : algn === 'just' || algn === 'dist' ? { align: 'justify' as const } : {}),
      ...(level ? { level } : {}),
      ...(Number(pa.marL) ? { marginLeft: Math.round(Number(pa.marL) * ctx.k * 100) / 100 } : {}),
      ...(Number(pa.indent) ? { indent: Math.round(Number(pa.indent) * ctx.k * 100) / 100 } : {}),
      ...(spacing(partOf('spcBef')) ? { spaceBefore: spacing(partOf('spcBef')) } : {}),
      ...(spacing(partOf('spcAft')) ? { spaceAfter: spacing(partOf('spcAft')) } : {}),
      ...(lnPct !== null ? { lineHeight: lnPct / 100000 } : {}),
      ...(lnPts !== null ? { lineHeightPt: lnPts / 100 } : {}),
      ...(bullet && runs.some((r) => r.text.trim()) ? { bullet } : {}),
      ...(!runs.length && endRun.size ? { endSize: endRun.size } : {}),
    }
    paragraphs.push(para)
  }
  if (!paragraphs.length) return undefined
  const anchor = anchorRaw === 'ctr' ? 'middle' : anchorRaw === 'b' ? 'bottom' : undefined
  const vert = ba('vert')
  const fontScale = num(autofit, 'fontScale')
  const lnRed = num(autofit, 'lnSpcReduction')
  return {
    paragraphs,
    ...(anchor ? { anchor } : {}),
    insets: [insetPx('lIns', 91440), insetPx('tIns', 45720), insetPx('rIns', 91440), insetPx('bIns', 45720)],
    ...(ba('wrap') === 'none' ? { wrap: false } : {}),
    ...(fontScale !== null && fontScale < 100000 ? { fontScale: fontScale / 100000 } : {}),
    ...(lnRed !== null && lnRed > 0 ? { lineReduction: lnRed / 100000 } : {}),
    ...(vert === 'vert' || vert === 'eaVert' ? { vertical: 'vert' as const } : vert === 'vert270' ? { vertical: 'vert270' as const } : {}),
  }
}

function cleanRun(r: Run): Run {
  for (const k of Object.keys(r) as (keyof Run)[]) if (r[k] === undefined) delete r[k]
  return r
}

function readBullet(node: XNode | null, clr: XNode | null, sz: XNode | null, font: XNode | null, ctx: PartCtx): Bullet | undefined {
  if (!node || node.local === 'buNone') return undefined
  const color = resolveColor(clr, ctx.colors)
  const sizePct = num(sz, 'val')
  const extra: { color?: string; sizePct?: number; font?: string } = {
    ...(color ? { color: toHex(color) } : {}),
    ...(sizePct !== null ? { sizePct: sizePct / 1000 } : {}),
  }
  if (node.local === 'buChar') {
    let ch = attr(node, 'char') ?? '•'
    const face = attr(font, 'typeface') ?? ''
    // Symbol fonts are mapped to the Unicode character they draw, so their
    // name is not kept; any other bullet font is what PowerPoint draws it in.
    if (/wingdings|symbol/i.test(face)) ch = WINGDINGS[ch] ?? '•'
    else if (face) extra.font = resolveFont(face, ctx.theme)
    return { kind: 'char', char: ch || '•', ...extra }
  }
  if (node.local === 'buAutoNum') {
    return { kind: 'number', scheme: attr(node, 'type') ?? 'arabicPeriod', start: num(node, 'startAt') ?? 1, ...extra }
  }
  return undefined
}

// ── Shapes ───────────────────────────────────────────────────────────────────

const round2 = (n: number) => Math.round(n * 100) / 100

function boxToPx(b: Box, ctx: PartCtx) {
  return {
    x: round2(b.x * ctx.k), y: round2(b.y * ctx.k), w: round2(b.w * ctx.k), h: round2(b.h * ctx.k),
    ...(b.rot ? { rot: round2(b.rot) } : {}),
    ...(b.flipH ? { flipH: true } : {}),
    ...(b.flipV ? { flipV: true } : {}),
  }
}

/** The style chain for a shape's text, by what kind of shape it is. */
function textChain(node: XNode, ctx: PartCtx, isSlidePart: boolean): { chain: StyleChain; bodyPr: XNode[]; inheritedSpPr: XNode[] } {
  const ph = isSlidePart ? phOf(node) : null
  const tx = ctx.masterTxStyles
  if (!ph) {
    return { chain: [ctx.defaultTextStyle, child(tx, 'otherStyle')], bodyPr: [], inheritedSpPr: [] }
  }
  const layoutPh = findPh(ctx.layoutTree, ph)
  const masterPh = findPh(ctx.masterTree, ph, true)
  const cat = normType(ph.type) === 'title' ? 'titleStyle' : ['dt', 'ftr', 'sldNum'].includes(ph.type) ? 'otherStyle' : 'bodyStyle'
  const lst = (n: XNode | null) => path(n, 'txBody', 'lstStyle')
  const bp = (n: XNode | null) => path(n, 'txBody', 'bodyPr')
  return {
    chain: [ctx.defaultTextStyle, child(tx, cat), lst(masterPh), lst(layoutPh)],
    bodyPr: [bp(masterPh), bp(layoutPh)].filter((x): x is XNode => !!x),
    inheritedSpPr: [child(masterPh, 'spPr'), child(layoutPh, 'spPr')].filter((x): x is XNode => !!x),
  }
}

function parseTree(tree: XNode | null, ctx: PartCtx, tf: Tf, opts: { isSlidePart: boolean; skipPlaceholders: boolean }, out: SlideElement[]): void {
  if (!tree) return
  for (const raw of tree.children) {
    let node = raw
    if (node.local === 'AlternateContent') {
      const choice = child(node, 'Choice')
      const usable = choice?.children.find((c) => ['sp', 'pic', 'grpSp', 'graphicFrame', 'cxnSp'].includes(c.local))
      node = usable ?? child(node, 'Fallback')?.children[0] ?? node
      if (node.local === 'AlternateContent') continue
    }
    switch (node.local) {
      case 'sp': case 'cxnSp': {
        if (opts.skipPlaceholders && phOf(node)) break
        const el = parseShape(node, ctx, tf, opts.isSlidePart)
        if (el) out.push(el)
        break
      }
      case 'pic': {
        if (opts.skipPlaceholders && phOf(node)) break
        const el = parsePicture(node, ctx, tf, opts.isSlidePart)
        if (el) out.push(el)
        break
      }
      case 'grpSp':
        parseTree(node, ctx, groupTf(child(node, 'grpSpPr'), tf), opts, out)
        break
      case 'graphicFrame': {
        if (opts.skipPlaceholders && phOf(node)) break
        parseGraphicFrame(node, ctx, tf, out)
        break
      }
      case 'contentPart':
        drop(ctx, 'ink')
        break
    }
  }
}

function inheritedBox(node: XNode, ctx: PartCtx, isSlidePart: boolean): Box | null {
  const own = readXfrm(path(node, 'spPr', 'xfrm'))
  if (own) return own
  if (!isSlidePart) return null
  const ph = phOf(node)
  if (!ph) return null
  return readXfrm(path(findPh(ctx.layoutTree, ph), 'spPr', 'xfrm')) ?? readXfrm(path(findPh(ctx.masterTree, ph, true), 'spPr', 'xfrm'))
}

function parseShape(node: XNode, ctx: PartCtx, tf: Tf, isSlidePart: boolean): ShapeElement | null {
  const box = inheritedBox(node, ctx, isSlidePart)
  if (!box) return null
  const spPr = child(node, 'spPr')
  const style = child(node, 'style')
  const { chain, bodyPr, inheritedSpPr } = textChain(node, ctx, isSlidePart)

  const geom = sizedGeometry(readGeometry(spPr) ?? inheritedSpPr.map(readGeometry).filter(Boolean).pop() ?? { preset: 'rect' }, box)
  // Fill: own, then inherited placeholder spPr, then the style's fillRef.
  let fill = readFill(spPr, ctx)
  for (const s of [...inheritedSpPr].reverse()) if (!fill) fill = readFill(s, ctx)
  if (!fill && style) {
    const ref = styleRef(child(style, 'fillRef'), ctx.theme.fillStyles, ctx)
    if (ref.node) fill = readFill({ ...ref.node, children: [ref.node] }, ctx, ref.colors)
  }
  // Line: own, inherited, then lnRef.
  let line = readLine(child(spPr, 'ln'), ctx)
  for (const s of [...inheritedSpPr].reverse()) if (line === null) line = readLine(child(s, 'ln'), ctx)
  if (line === null && style) {
    const ref = styleRef(child(style, 'lnRef'), ctx.theme.lineStyles, ctx)
    if (ref.node) {
      // The theme's line has no colour of its own here: phClr is the ref colour.
      const merged: XNode = { ...ref.node, children: ref.node.children }
      line = readLine(merged, ctx, ref.colors)
    }
  }
  let shadow = readShadow(child(spPr, 'effectLst'), ctx)
  if (!shadow && style && !child(spPr, 'effectLst')) {
    const ref = styleRef(child(style, 'effectRef'), ctx.theme.effectStyles, ctx)
    if (ref.node) shadow = readShadow(child(ref.node, 'effectLst'), ctx, ref.colors)
  }
  const fontRef = child(style, 'fontRef')
  const rc: RunCtx = {
    ctx,
    fontRefColor: resolveColor(fontRef, ctx.colors),
    fontRefFont: fontRef ? (attr(fontRef, 'idx') === 'major' ? ctx.theme.majorFont : ctx.theme.minorFont) : null,
  }
  const text = readTextBody(child(node, 'txBody'), chain, bodyPr, rc)
  const hasText = !!text && text.paragraphs.some((p) => p.runs.some((r) => r.text.trim()))
  const visibleFill = !!fill && fill.kind !== 'none'
  const visibleLine = !!line && line !== 'none'
  if (!hasText && !visibleFill && !visibleLine) return null

  const ph = isSlidePart ? phOf(node) : null
  const name = attr(path(node.children.find((c) => /^nv[A-Za-z]*Pr$/.test(c.local)) ?? null, 'cNvPr'), 'name')
  return {
    id: newElementId(),
    type: 'shape',
    ...boxToPx(tf(box), ctx),
    geom,
    fill: fill ?? { kind: 'none' },
    ...(visibleLine ? { stroke: line as Stroke } : {}),
    ...(shadow ? { shadow } : {}),
    ...(text && hasText ? { text } : {}),
    ...(name ? { name: name.slice(0, 120) } : {}),
    ...(ph ? { ph: /^[A-Za-z0-9]{1,40}$/.test(ph.type) ? ph.type : 'obj' } : {}),
  }
}

function parsePicture(node: XNode, ctx: PartCtx, tf: Tf, isSlidePart: boolean): ImageElement | null {
  const box = inheritedBox(node, ctx, isSlidePart)
  if (!box) return null
  const blipFill = child(node, 'blipFill')
  const blip = child(blipFill, 'blip')
  const ref = mediaRef(ctx.parts, ctx.media, ctx.rels, attr(blip, 'embed'))
  if (!ref) return null
  const src = child(blipFill, 'srcRect')
  const c = (k: string) => (num(src, k) ?? 0) / 100000
  const crop: [number, number, number, number] = [c('l'), c('t'), c('r'), c('b')]
  const spPr = child(node, 'spPr')
  const rawGeom = readGeometry(spPr)
  const geom = rawGeom ? sizedGeometry(rawGeom, box) : null
  const line = readLine(child(spPr, 'ln'), ctx)
  const shadow = readShadow(child(spPr, 'effectLst'), ctx)
  const alphaFix = num(child(blip, 'alphaModFix'), 'amt')
  const cNvPr = path(child(node, 'nvPicPr'), 'cNvPr')
  const alt = attr(cNvPr, 'descr') || ''
  return {
    id: newElementId(),
    type: 'image',
    ...boxToPx(tf(box), ctx),
    src: ref,
    ...(crop.some((v) => v !== 0) ? { crop } : {}),
    ...(alphaFix !== null && alphaFix < 100000 ? { alpha: alphaFix / 100000 } : {}),
    ...(geom && !('preset' in geom && geom.preset === 'rect') ? { geom } : {}),
    ...(line && line !== 'none' ? { stroke: line } : {}),
    ...(shadow ? { shadow } : {}),
    ...(alt ? { alt: alt.slice(0, 300) } : {}),
    ...(attr(cNvPr, 'name') ? { name: (attr(cNvPr, 'name') as string).slice(0, 120) } : {}),
  }
}

function parseGraphicFrame(node: XNode, ctx: PartCtx, tf: Tf, out: SlideElement[]): void {
  const box = readXfrm(child(node, 'xfrm'))
  const data = path(node, 'graphic', 'graphicData')
  const uri = attr(data, 'uri') ?? ''
  if (!box || !data) return
  if (uri.endsWith('/table')) {
    const t = parseTable(child(data, 'tbl'), box, ctx, tf)
    const name = attr(path(node, 'nvGraphicFramePr', 'cNvPr'), 'name')
    if (t) out.push(name ? { ...t, name: name.slice(0, 120) } : t)
    return
  }
  if (uri.endsWith('/diagram')) {
    if (!parseSmartArt(data, box, ctx, tf, out)) drop(ctx, 'smartArt')
    return
  }
  if (uri.endsWith('/chart')) { drop(ctx, 'chart'); return }
  drop(ctx, 'object')
}

/** SmartArt: PowerPoint saves a ready-drawn copy of the graphic; draw that. */
function parseSmartArt(data: XNode, box: Box, ctx: PartCtx, tf: Tf, out: SlideElement[]): boolean {
  const relIds = child(data, 'relIds')
  const dm = attr(relIds, 'dm')
  const dataPart = dm ? ctx.rels.get(dm)?.target : null
  const dataXml = dataPart ? parseXmlBytes(ctx.parts.get(dataPart)) : null
  const ext = firstDeep(dataXml, 'dataModelExt')
  const drawingRel = attr(ext, 'relId')
  const drawingPath = drawingRel ? ctx.rels.get(drawingRel)?.target : null
  if (!drawingPath) return false
  const drawing = parseXmlBytes(ctx.parts.get(drawingPath))
  const tree = firstDeep(drawing, 'spTree')
  if (!tree) return false
  // The drawing's coordinates are relative to the frame.
  const inner: Tf = (b) => tf({ ...b, x: box.x + b.x, y: box.y + b.y })
  const sub: PartCtx = { ...ctx, rels: readRels(ctx.parts, drawingPath) }
  const before = out.length
  parseTree(tree, sub, inner, { isSlidePart: false, skipPlaceholders: false }, out)
  return out.length > before
}

function parseTable(tbl: XNode | null, box: Box, ctx: PartCtx, tf: Tf): TableElement | null {
  if (!tbl) return null
  const cols = kids(child(tbl, 'tblGrid'), 'gridCol').map((c) => round2((num(c, 'w') ?? 0) * ctx.k))
  if (!cols.length) return null
  const tblPr = child(tbl, 'tblPr')
  const styleId = path(tblPr, 'tableStyleId')?.text?.trim() ?? ''
  const style = styleId ? kids(ctx.tableStyles, 'tblStyle').find((s) => attr(s, 'styleId') === styleId) ?? null : null
  const flags = { firstRow: bool(tblPr, 'firstRow') === true, bandRow: bool(tblPr, 'bandRow') === true, firstCol: bool(tblPr, 'firstCol') === true, lastRow: bool(tblPr, 'lastRow') === true }
  const trs = kids(tbl, 'tr')
  const rows: TableElement['rows'] = trs.map((tr, ri) => {
    const tcs = kids(tr, 'tc')
    const cells: TableCell[] = tcs.slice(0, cols.length).map((tc, ci) => {
      const tcPr = child(tc, 'tcPr')
      const parts: XNode[] = []
      // Table-style layers, lowest first.
      const layer = (name: string) => child(style, name)
      parts.push(...[layer('wholeTbl')].filter((x): x is XNode => !!x))
      if (flags.bandRow && !(flags.firstRow && ri === 0)) {
        const band = (flags.firstRow ? ri - 1 : ri) % 2 === 0 ? layer('band1H') : layer('band2H')
        if (band) parts.push(band)
      }
      if (flags.firstCol && ci === 0 && layer('firstCol')) parts.push(layer('firstCol') as XNode)
      if (flags.lastRow && ri === trs.length - 1 && layer('lastRow')) parts.push(layer('lastRow') as XNode)
      if (flags.firstRow && ri === 0 && layer('firstRow')) parts.push(layer('firstRow') as XNode)
      let fill: Fill | null = null
      let txColor: Rgba | null = null
      let txBold = false
      const borders: TableCell['borders'] = {}
      for (const p of parts) {
        const f = readFill(path(p, 'tcStyle', 'fill'), ctx)
        if (f) fill = f
        const tx = child(p, 'tcTxStyle')
        const c = resolveColor(tx, ctx.colors)
        if (c) txColor = c
        if (attr(tx, 'b') === 'on') txBold = true
        const bdr = path(p, 'tcStyle', 'tcBdr')
        for (const [side, key] of [['left', 'l'], ['right', 'r'], ['top', 't'], ['bottom', 'b']] as const) {
          const ln = readLine(path(bdr, side, 'ln'), ctx)
          if (ln && ln !== 'none') borders[key] = ln
        }
      }
      const own = readFill(tcPr, ctx)
      if (own) fill = own
      for (const [tag, key] of [['lnL', 'l'], ['lnR', 'r'], ['lnT', 't'], ['lnB', 'b']] as const) {
        const ln = readLine(child(tcPr, tag), ctx)
        if (ln === 'none') delete borders[key]
        else if (ln) borders[key] = ln
      }
      const rc: RunCtx = { ctx, fontRefColor: txColor, fontRefFont: null }
      const insets = (name: string, def: number) => round2((num(tcPr, name) ?? def) * ctx.k)
      let text = readTextBody(child(tc, 'txBody'), [ctx.defaultTextStyle, child(ctx.masterTxStyles, 'otherStyle')], [], rc)
      if (text) {
        text.insets = [insets('marL', 91440), insets('marT', 45720), insets('marR', 91440), insets('marB', 45720)]
        const anchor = attr(tcPr, 'anchor')
        if (anchor === 'ctr') text.anchor = 'middle'
        else if (anchor === 'b') text.anchor = 'bottom'
        if (txBold) text = { ...text, paragraphs: text.paragraphs.map((p) => ({ ...p, runs: p.runs.map((r) => (r.bold === undefined ? { ...r, bold: true } : r)) })) }
      }
      const gs = num(tc, 'gridSpan') ?? 1
      const rs = num(tc, 'rowSpan') ?? 1
      const merged = bool(tc, 'hMerge') === true || bool(tc, 'vMerge') === true
      return {
        ...(text && bodyText(text).trim() ? { text } : {}),
        ...(fill ? { fill } : {}),
        ...(Object.keys(borders).length ? { borders } : {}),
        ...(gs > 1 || rs > 1 ? { span: [gs, rs] as [number, number] } : {}),
        ...(merged ? { merged: true } : {}),
      }
    })
    while (cells.length < cols.length) cells.push({})
    return { h: round2((num(tr, 'h') ?? 0) * ctx.k), cells }
  })
  return { id: newElementId(), type: 'table', ...boxToPx(tf(box), ctx), cols, rows }
}

// ── Backgrounds ──────────────────────────────────────────────────────────────

function readBackground(cSld: XNode | null, ctx: PartCtx): Fill | null {
  const bg = child(cSld, 'bg')
  if (!bg) return null
  const bgPr = child(bg, 'bgPr')
  if (bgPr) return readFill(bgPr, ctx)
  const ref = child(bg, 'bgRef')
  if (ref) {
    const r = styleRef(ref, ctx.theme.bgFillStyles.length ? ctx.theme.bgFillStyles : ctx.theme.fillStyles, ctx)
    if (r.node) return readFill({ ...r.node, children: [r.node] }, ctx, r.colors)
    const c = resolveColor(ref, ctx.colors)
    if (c) return rgbaFill(c)
  }
  return null
}

// ── Entry point ──────────────────────────────────────────────────────────────

export async function importPptxParts(parts: Parts, opts: PptxImportOptions = {}): Promise<PptxImportResult> {
  const pres = parseXmlBytes(parts.get('ppt/presentation.xml'))
  if (!pres) throw new Error('IMPORT_PPTX_UNREADABLE')
  const presRels = readRels(parts, 'ppt/presentation.xml')
  const sz = child(pres, 'sldSz')
  const cx = num(sz, 'cx') || 12192000
  const cy = num(sz, 'cy') || 6858000
  const k = STAGE_W / cx
  const stageH = cy * k

  // Slide order is the presentation's list, not the file names: a reordered
  // deck keeps its old file names.
  let slidePaths = kids(child(pres, 'sldIdLst'), 'sldId')
    .map((s) => presRels.get(attr(s, 'r:id') ?? attr(s, 'id') ?? '')?.target)
    .filter((p): p is string => !!p && parts.has(p))
  if (!slidePaths.length) {
    slidePaths = [...parts.keys()].filter((n) => /^ppt\/slides\/slide\d+\.xml$/.test(n))
      .sort((a, b) => Number(/(\d+)\.xml$/.exec(a)![1]) - Number(/(\d+)\.xml$/.exec(b)![1]))
  }
  if (!slidePaths.length) throw new Error('IMPORT_PPTX_UNREADABLE')

  const media: MediaStore = { byPath: new Map(), items: new Map(), unsupported: 0, missing: 0 }
  const dropped: PartCtx['dropped'] = {}
  const defaultTextStyle = child(pres, 'defaultTextStyle')
  const tableStyles = parseXmlBytes(parts.get('ppt/tableStyles.xml'))
  const cache = new Map<string, XNode | null>()
  const load = (p: string | null) => {
    if (!p) return null
    if (!cache.has(p)) cache.set(p, parseXmlBytes(parts.get(p)))
    return cache.get(p) ?? null
  }

  const slides: ImportedSlide[] = []
  for (const slidePath of slidePaths) {
    const slide = load(slidePath)
    if (!slide) continue
    const slideRels = readRels(parts, slidePath)
    const layoutPath = relOfType(slideRels, '/slideLayout')
    const layout = load(layoutPath)
    const layoutRels = layoutPath ? readRels(parts, layoutPath) : new Map<string, Rel>()
    const masterPath = relOfType(layoutRels, '/slideMaster')
    const master = load(masterPath)
    const masterRels = masterPath ? readRels(parts, masterPath) : new Map<string, Rel>()
    const theme = readTheme(load(relOfType(masterRels, '/theme')))

    let map: ColorMap = readColorMap(child(master, 'clrMap'), DEFAULT_CLR_MAP)
    const ovr = (n: XNode | null) => path(n, 'clrMapOvr', 'overrideClrMapping')
    if (ovr(layout)) map = readColorMap(ovr(layout), map)
    if (ovr(slide)) map = readColorMap(ovr(slide), map)
    const colors: ColorContext = { theme: theme.colors, map }

    const masterTree = path(master, 'cSld', 'spTree')
    const layoutTree = path(layout, 'cSld', 'spTree')
    const baseCtx = { parts, media, colors, theme, k, dropped, defaultTextStyle, masterTxStyles: child(master, 'txStyles'), layoutTree, masterTree, tableStyles }
    const slideCtx: PartCtx = { ...baseCtx, rels: slideRels }
    const layoutCtx: PartCtx = { ...baseCtx, rels: layoutRels }
    const masterCtx: PartCtx = { ...baseCtx, rels: masterRels }

    const background = readBackground(child(slide, 'cSld'), slideCtx)
      ?? readBackground(child(layout, 'cSld'), layoutCtx)
      ?? readBackground(child(master, 'cSld'), masterCtx)
      ?? undefined

    const elements: SlideElement[] = []
    const showMaster = (n: XNode | null) => attr(n, 'showMasterSp') !== '0'
    if (showMaster(slide) && showMaster(layout)) parseTree(masterTree, masterCtx, identity, { isSlidePart: false, skipPlaceholders: true }, elements)
    if (showMaster(slide)) parseTree(layoutTree, layoutCtx, identity, { isSlidePart: false, skipPlaceholders: true }, elements)
    parseTree(path(slide, 'cSld', 'spTree'), slideCtx, identity, { isSlidePart: true, skipPlaceholders: false }, elements)

    // Speaker notes: the notes page's body placeholder.
    let notes: string | undefined
    const notesPath = relOfType(slideRels, '/notesSlide')
    const notesXml = load(notesPath)
    if (notesXml) {
      const body = deep(notesXml, 'sp').find((sp) => phOf(sp)?.type === 'body')
      const txt = kids(child(body, 'txBody'), 'p').map((p) => p.children.filter((c) => c.local === 'r' || c.local === 'fld').map((r) => child(r, 't')?.text ?? '').join('')).join('\n').trim()
      if (txt) notes = txt.slice(0, 20000)
    }
    for (const r of slideRels.values()) {
      if (/\/(video|audio|media)$/.test(r.type)) drop(slideCtx, 'clip')
    }

    const title = deriveTitle(elements, stageH)
    const body = elementTexts(elements).filter((t) => t.split('\n')[0] !== title).join('\n').slice(0, 20000)
    slides.push({
      id: `s_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 8)}`,
      title,
      body,
      aspect: cx / cy,
      elements,
      ...(background ? { background } : {}),
      ...(notes ? { notes } : {}),
      ...(attr(slide, 'show') === '0' ? { hidden: true } : {}),
    })
  }

  // Pictures: shrink what is oversized, enforce the budget, inline the rest.
  const mediaOut: Record<string, string> = {}
  const max = opts.maxMediaBytes ?? DEFAULT_MAX_MEDIA_BYTES
  let total = 0
  let overBudget = 0
  for (const [id, item] of media.items) {
    let { bytes, mime } = item
    if (opts.shrink) {
      try {
        const smaller = await opts.shrink(bytes, mime)
        if (smaller && smaller.bytes.length < bytes.length) ({ bytes, mime } = smaller)
      } catch { /* keep the original */ }
    }
    if (total + bytes.length > max) { overBudget++; continue }
    total += bytes.length
    mediaOut[id] = `data:${mime};base64,${toBase64(bytes)}`
  }
  if (overBudget) {
    // Pictures that did not fit are removed from the slides, and counted.
    for (const s of slides) {
      s.elements = s.elements.filter((e) => !(e.type === 'image' && e.src.startsWith('media:') && !mediaOut[e.src.slice(6)]))
      for (const e of s.elements) if (e.type === 'shape' && e.fill.kind === 'image' && !mediaOut[e.fill.src.slice(6)]) e.fill = { kind: 'none' }
      if (s.background?.kind === 'image' && !mediaOut[s.background.src.slice(6)]) delete s.background
    }
  }

  return {
    slides, media: mediaOut, slideWidthEmu: cx, aspect: cx / cy,
    dropped: counted({ ...dropped, picture: media.unsupported, linkedPicture: media.missing, largePicture: overBudget }),
  }
}
