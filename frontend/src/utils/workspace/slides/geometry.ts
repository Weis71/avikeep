// slides/geometry.ts — shape outlines.
//
// PowerPoint stores most shapes as a PRESET name plus adjust values
// ("roundRect" with adj 16667 = corners 16.667% of the short side). The deck
// keeps that name, so a shape this file cannot draw still round-trips to
// PowerPoint intact; here we turn the common presets into SVG path data at the
// element's size. Free-form shapes (custGeom) are converted once, at import,
// into M/L/C/Q/Z paths (see customPathsFromXml).

import type { GeoPath, Geometry } from './model'
import type { XNode } from './xml'
import { attr, child, kids, num } from './xml'

export interface DrawPath { d: string; fill: boolean; stroke: boolean; evenOdd?: boolean }

const f = (n: number) => (Math.round(n * 100) / 100).toString()
const P = (x: number, y: number) => `${f(x)} ${f(y)}`

/** Adjust value as a fraction (OOXML stores them ×100000). */
const adjv = (adj: Record<string, number> | undefined, key: string, def: number) =>
  (adj && Number.isFinite(adj[key]) ? adj[key] : def) / 100000

function poly(pts: [number, number][]): string {
  return `M ${pts.map(([x, y]) => P(x, y)).join(' L ')} Z`
}

function ellipsePath(cx: number, cy: number, rx: number, ry: number): string {
  return `M ${P(cx - rx, cy)} A ${f(rx)} ${f(ry)} 0 1 0 ${P(cx + rx, cy)} A ${f(rx)} ${f(ry)} 0 1 0 ${P(cx - rx, cy)} Z`
}

function roundRectPath(w: number, h: number, r: number, corners: [boolean, boolean, boolean, boolean] = [true, true, true, true]): string {
  r = Math.max(0, Math.min(r, w / 2, h / 2))
  const [tl, tr, br, bl] = corners.map((c) => (c ? r : 0))
  return [
    `M ${P(tl, 0)}`, `L ${P(w - tr, 0)}`, tr ? `A ${f(tr)} ${f(tr)} 0 0 1 ${P(w, tr)}` : '',
    `L ${P(w, h - br)}`, br ? `A ${f(br)} ${f(br)} 0 0 1 ${P(w - br, h)}` : '',
    `L ${P(bl, h)}`, bl ? `A ${f(bl)} ${f(bl)} 0 0 1 ${P(0, h - bl)}` : '',
    `L ${P(0, tl)}`, tl ? `A ${f(tl)} ${f(tl)} 0 0 1 ${P(tl, 0)}` : '', 'Z',
  ].filter(Boolean).join(' ')
}

function star(w: number, h: number, points: number, inner: number): string {
  const cx = w / 2, cy = h / 2
  const pts: [number, number][] = []
  for (let i = 0; i < points * 2; i++) {
    const r = i % 2 === 0 ? 1 : inner
    const a = -Math.PI / 2 + (i * Math.PI) / points
    pts.push([cx + (w / 2) * r * Math.cos(a), cy + (h / 2) * r * Math.sin(a)])
  }
  return poly(pts)
}

function regular(w: number, h: number, sides: number, rot = -Math.PI / 2): string {
  const pts: [number, number][] = []
  for (let i = 0; i < sides; i++) {
    const a = rot + (i * 2 * Math.PI) / sides
    pts.push([w / 2 + (w / 2) * Math.cos(a), h / 2 + (h / 2) * Math.sin(a)])
  }
  return poly(pts)
}

function arcPoint(w: number, h: number, deg: number): [number, number] {
  const a = (deg * Math.PI) / 180
  return [w / 2 + (w / 2) * Math.cos(a), h / 2 + (h / 2) * Math.sin(a)]
}

/** SVG paths for a preset at w × h px. Unknown presets draw as a rectangle. */
export function presetPaths(preset: string, w: number, h: number, adj?: Record<string, number>): DrawPath[] {
  const ss = Math.min(w, h)
  const shape = (d: string, evenOdd = false): DrawPath[] => [{ d, fill: true, stroke: true, ...(evenOdd ? { evenOdd } : {}) }]
  const line = (d: string): DrawPath[] => [{ d, fill: false, stroke: true }]
  switch (preset) {
    case 'rect': case 'flowChartProcess': case 'textBox': case 'flowChartPredefinedProcess':
      return shape(poly([[0, 0], [w, 0], [w, h], [0, h]]))
    case 'roundRect': return shape(roundRectPath(w, h, ss * adjv(adj, 'adj', 16667)))
    case 'flowChartAlternateProcess': return shape(roundRectPath(w, h, ss / 6))
    case 'flowChartTerminator': return shape(roundRectPath(w, h, Math.min(w, h) / 2))
    case 'round1Rect': return shape(roundRectPath(w, h, ss * adjv(adj, 'adj', 16667), [false, true, false, false]))
    case 'round2SameRect': return shape(roundRectPath(w, h, ss * adjv(adj, 'adj1', 16667), [true, true, false, false]))
    case 'round2DiagRect': return shape(roundRectPath(w, h, ss * adjv(adj, 'adj1', 16667), [true, false, true, false]))
    case 'snip1Rect': { const x = ss * adjv(adj, 'adj', 16667); return shape(poly([[0, 0], [w - x, 0], [w, x], [w, h], [0, h]])) }
    case 'snip2SameRect': { const x = ss * adjv(adj, 'adj1', 16667); return shape(poly([[x, 0], [w - x, 0], [w, x], [w, h], [0, h], [0, x]])) }
    case 'plaque': { const x = ss * adjv(adj, 'adj', 16667); return shape(`M ${P(x, 0)} L ${P(w - x, 0)} A ${f(x)} ${f(x)} 0 0 0 ${P(w, x)} L ${P(w, h - x)} A ${f(x)} ${f(x)} 0 0 0 ${P(w - x, h)} L ${P(x, h)} A ${f(x)} ${f(x)} 0 0 0 ${P(0, h - x)} L ${P(0, x)} A ${f(x)} ${f(x)} 0 0 0 ${P(x, 0)} Z`) }
    case 'ellipse': case 'flowChartConnector': return shape(ellipsePath(w / 2, h / 2, w / 2, h / 2))
    case 'triangle': case 'flowChartExtract': { const x = w * adjv(adj, 'adj', 50000); return shape(poly([[x, 0], [w, h], [0, h]])) }
    case 'flowChartMerge': return shape(poly([[0, 0], [w, 0], [w / 2, h]]))
    case 'rtTriangle': return shape(poly([[0, 0], [w, h], [0, h]]))
    case 'diamond': case 'flowChartDecision': return shape(poly([[w / 2, 0], [w, h / 2], [w / 2, h], [0, h / 2]]))
    case 'parallelogram': case 'flowChartInputOutput': { const x = Math.min(w, ss * adjv(adj, 'adj', 25000)); return shape(poly([[x, 0], [w, 0], [w - x, h], [0, h]])) }
    case 'trapezoid': { const x = Math.min(w / 2, ss * adjv(adj, 'adj', 25000)); return shape(poly([[0, h], [x, 0], [w - x, 0], [w, h]])) }
    case 'pentagon': return shape(regular(w, h, 5))
    case 'hexagon': { const x = Math.min(w / 2, ss * adjv(adj, 'adj', 25000)); return shape(poly([[0, h / 2], [x, 0], [w - x, 0], [w, h / 2], [w - x, h], [x, h]])) }
    case 'heptagon': return shape(regular(w, h, 7))
    case 'octagon': { const x = Math.min(w / 2, h / 2, ss * adjv(adj, 'adj', 29289)); return shape(poly([[x, 0], [w - x, 0], [w, x], [w, h - x], [w - x, h], [x, h], [0, h - x], [0, x]])) }
    case 'decagon': return shape(regular(w, h, 10))
    case 'dodecagon': return shape(regular(w, h, 12))
    case 'homePlate': { const x = Math.min(w, ss * adjv(adj, 'adj', 50000)); return shape(poly([[0, 0], [w - x, 0], [w, h / 2], [w - x, h], [0, h]])) }
    case 'chevron': { const x = Math.min(w, ss * adjv(adj, 'adj', 50000)); return shape(poly([[0, 0], [w - x, 0], [w, h / 2], [w - x, h], [0, h], [x, h / 2]])) }
    case 'plus': case 'mathPlus': case 'flowChartOr': { const x = ss * adjv(adj, 'adj', 25000); return shape(poly([[x, 0], [w - x, 0], [w - x, x], [w, x], [w, h - x], [w - x, h - x], [w - x, h], [x, h], [x, h - x], [0, h - x], [0, x], [x, x]])) }
    case 'rightArrow': case 'leftArrow': case 'upArrow': case 'downArrow': {
      const thick = adjv(adj, 'adj1', 50000)
      const head = adjv(adj, 'adj2', 50000)
      const horizontal = preset === 'rightArrow' || preset === 'leftArrow'
      const L = horizontal ? w : h
      const T = horizontal ? h : w
      const hl = Math.min(L, Math.min(w, h) * head)
      const t0 = T * (0.5 - thick / 2), t1 = T * (0.5 + thick / 2)
      // Built as a right arrow in (along, across) space, then mapped.
      const pts: [number, number][] = [[0, t0], [L - hl, t0], [L - hl, 0], [L, T / 2], [L - hl, T], [L - hl, t1], [0, t1]]
      const map = (p: [number, number]): [number, number] => {
        if (preset === 'rightArrow') return p
        if (preset === 'leftArrow') return [L - p[0], p[1]]
        if (preset === 'downArrow') return [p[1], p[0]]
        return [p[1], L - p[0]]
      }
      return shape(poly(pts.map(map)))
    }
    case 'leftRightArrow': {
      const thick = adjv(adj, 'adj1', 50000)
      const hl = Math.min(w / 2, ss * adjv(adj, 'adj2', 50000))
      const t0 = h * (0.5 - thick / 2), t1 = h * (0.5 + thick / 2)
      return shape(poly([[0, h / 2], [hl, 0], [hl, t0], [w - hl, t0], [w - hl, 0], [w, h / 2], [w - hl, h], [w - hl, t1], [hl, t1], [hl, h]]))
    }
    case 'star4': return shape(star(w, h, 4, adjv(adj, 'adj', 12500) * 3))
    case 'star5': return shape(star(w, h, 5, 0.382))
    case 'star6': return shape(star(w, h, 6, 0.5))
    case 'star7': return shape(star(w, h, 7, 0.5))
    case 'star8': return shape(star(w, h, 8, 0.6))
    case 'star10': return shape(star(w, h, 10, 0.6))
    case 'star12': return shape(star(w, h, 12, 0.65))
    case 'donut': {
      const t = ss * adjv(adj, 'adj', 25000)
      return shape(`${ellipsePath(w / 2, h / 2, w / 2, h / 2)} ${ellipsePath(w / 2, h / 2, Math.max(0, w / 2 - t), Math.max(0, h / 2 - t))}`, true)
    }
    case 'frame': {
      const t = Math.min(w / 2, h / 2, ss * adjv(adj, 'adj1', 12500))
      return shape(`${poly([[0, 0], [w, 0], [w, h], [0, h]])} ${poly([[t, t], [t, h - t], [w - t, h - t], [w - t, t]])}`, true)
    }
    case 'pie': case 'blockArc': case 'arc': case 'chord': {
      const st = (adj?.adj1 ?? (preset === 'arc' ? 16200000 : 0)) / 60000
      const en = (adj?.adj2 ?? (preset === 'arc' ? 0 : 16200000)) / 60000
      const sweep = ((en - st) % 360 + 360) % 360 || 360
      const [x1, y1] = arcPoint(w, h, st)
      const [x2, y2] = arcPoint(w, h, st + sweep)
      const large = sweep > 180 ? 1 : 0
      const arc = `M ${P(x1, y1)} A ${f(w / 2)} ${f(h / 2)} 0 ${large} 1 ${P(x2, y2)}`
      if (preset === 'arc') return line(arc)
      if (preset === 'chord') return shape(`${arc} Z`)
      return shape(`${arc} L ${P(w / 2, h / 2)} Z`)
    }
    case 'teardrop': return shape(`M ${P(0, h / 2)} A ${f(w / 2)} ${f(h / 2)} 0 0 1 ${P(w / 2, 0)} L ${P(w, 0)} L ${P(w, h / 2)} A ${f(w / 2)} ${f(h / 2)} 0 1 1 ${P(0, h / 2)} Z`)
    case 'heart': return shape(`M ${P(w / 2, h * 0.25)} C ${P(w * 0.5, 0)} ${P(0, 0)} ${P(0, h * 0.3)} C ${P(0, h * 0.6)} ${P(w * 0.4, h * 0.75)} ${P(w / 2, h)} C ${P(w * 0.6, h * 0.75)} ${P(w, h * 0.6)} ${P(w, h * 0.3)} C ${P(w, 0)} ${P(w * 0.5, 0)} ${P(w / 2, h * 0.25)} Z`)
    case 'cloud': case 'cloudCallout': return shape(ellipsePath(w / 2, h / 2, w / 2, h / 2))
    case 'can': {
      const ry = Math.min(h / 2, ss * adjv(adj, 'adj', 25000) / 2)
      return [
        { d: `M 0 ${f(ry)} A ${f(w / 2)} ${f(ry)} 0 0 1 ${P(w, ry)} L ${P(w, h - ry)} A ${f(w / 2)} ${f(ry)} 0 0 1 ${P(0, h - ry)} Z`, fill: true, stroke: true },
        { d: `M 0 ${f(ry)} A ${f(w / 2)} ${f(ry)} 0 0 0 ${P(w, ry)}`, fill: false, stroke: true },
      ]
    }
    case 'wedgeRectCallout': case 'wedgeRoundRectCallout': case 'wedgeEllipseCallout': {
      const tx = w / 2 + w * adjv(adj, 'adj1', -20833)
      const ty = h / 2 + h * adjv(adj, 'adj2', 62500)
      const body = preset === 'wedgeEllipseCallout' ? ellipsePath(w / 2, h / 2, w / 2, h / 2)
        : preset === 'wedgeRoundRectCallout' ? roundRectPath(w, h, ss * 0.16667) : poly([[0, 0], [w, 0], [w, h], [0, h]])
      const bx = Math.min(Math.max(tx, w * 0.25), w * 0.75)
      return shape(`${body} M ${P(bx - w * 0.08, h / 2)} L ${P(tx, ty)} L ${P(bx + w * 0.08, h / 2)} Z`)
    }
    case 'line': case 'straightConnector1': case 'bentConnector2': case 'bentConnector3': case 'curvedConnector3':
      return line(`M 0 0 L ${P(w, h)}`)
    case 'bracketPair': { const r = ss * adjv(adj, 'adj', 16667); return line(`M ${P(r, 0)} A ${f(r)} ${f(r)} 0 0 0 ${P(0, r)} L ${P(0, h - r)} A ${f(r)} ${f(r)} 0 0 0 ${P(r, h)} M ${P(w - r, 0)} A ${f(r)} ${f(r)} 0 0 1 ${P(w, r)} L ${P(w, h - r)} A ${f(r)} ${f(r)} 0 0 1 ${P(w - r, h)}`) }
    default:
      return shape(poly([[0, 0], [w, 0], [w, h], [0, h]]))
  }
}

/** The presets drawn above, for tests and for the "shapes" menu. */
export const DRAWN_PRESETS = new Set([
  'rect', 'flowChartProcess', 'textBox', 'flowChartPredefinedProcess', 'roundRect', 'flowChartAlternateProcess', 'flowChartTerminator',
  'round1Rect', 'round2SameRect', 'round2DiagRect', 'snip1Rect', 'snip2SameRect', 'plaque', 'ellipse', 'flowChartConnector', 'triangle',
  'flowChartExtract', 'flowChartMerge', 'rtTriangle', 'diamond', 'flowChartDecision', 'parallelogram', 'flowChartInputOutput', 'trapezoid',
  'pentagon', 'hexagon', 'heptagon', 'octagon', 'decagon', 'dodecagon', 'homePlate', 'chevron', 'plus', 'mathPlus', 'flowChartOr',
  'rightArrow', 'leftArrow', 'upArrow', 'downArrow', 'leftRightArrow', 'star4', 'star5', 'star6', 'star7', 'star8', 'star10', 'star12',
  'donut', 'frame', 'pie', 'blockArc', 'arc', 'chord', 'teardrop', 'heart', 'cloud', 'cloudCallout', 'can', 'wedgeRectCallout',
  'wedgeRoundRectCallout', 'wedgeEllipseCallout', 'line', 'straightConnector1', 'bentConnector2', 'bentConnector3', 'curvedConnector3', 'bracketPair',
])

export const LINE_PRESETS = new Set(['line', 'straightConnector1', 'bentConnector2', 'bentConnector3', 'curvedConnector3', 'arc', 'bracketPair'])

/** Paths for any geometry at w × h px. Custom paths are scaled from their own space. */
export function geometryPaths(geom: Geometry, w: number, h: number): DrawPath[] {
  if ('preset' in geom) return presetPaths(geom.preset, w, h, geom.adj)
  return geom.paths.map((p) => ({
    d: scalePath(p.d, p.w > 0 ? w / p.w : 1, p.h > 0 ? h / p.h : 1),
    fill: p.fill !== false,
    stroke: p.stroke !== false,
  }))
}

/** Scales the numbers of an M/L/C/Q/Z path. Only those commands can appear. */
export function scalePath(d: string, sx: number, sy: number): string {
  const tokens = d.match(/[MLCQZmlcqz]|-?\d*\.?\d+(?:e[-+]?\d+)?/gi) ?? []
  const out: string[] = []
  let axis = 0
  for (const t of tokens) {
    if (/^[MLCQZ]$/i.test(t)) { out.push(t.toUpperCase()); axis = 0; continue }
    const v = Number(t) * (axis % 2 === 0 ? sx : sy)
    out.push(f(v))
    axis++
  }
  return out.join(' ')
}

/**
 * The inner rectangle PowerPoint lays text into, for the presets where it is
 * not the whole box (an ellipse's text sits in its inscribed rectangle).
 */
export function textRect(geom: Geometry, w: number, h: number): { x: number; y: number; w: number; h: number } {
  if ('preset' in geom && (geom.preset === 'ellipse' || geom.preset === 'flowChartConnector')) {
    const k = 0.1464 // (1 - cos 45°) / 2
    return { x: w * k, y: h * k, w: w * (1 - 2 * k), h: h * (1 - 2 * k) }
  }
  return { x: 0, y: 0, w, h }
}

// ── custGeom (free-form) → M/L/C/Q/Z ───────────────────────────────────────

/**
 * Converts a:custGeom paths into our restricted path form. arcTo has no
 * equivalent there, so arcs become cubic Béziers (≤ 90° each). Returns null
 * if a point is not a plain number (guide formulas are not evaluated).
 */
export function customPathsFromXml(custGeom: XNode): GeoPath[] | null {
  const list = child(custGeom, 'pathLst')
  if (!list) return null
  const out: GeoPath[] = []
  for (const p of kids(list, 'path')) {
    const w = num(p, 'w') ?? 0
    const h = num(p, 'h') ?? 0
    const parts: string[] = []
    let cx = 0, cy = 0, sx = 0, sy = 0
    const pt = (n: XNode | null): [number, number] | null => {
      const x = Number(attr(n, 'x')), y = Number(attr(n, 'y'))
      return Number.isFinite(x) && Number.isFinite(y) ? [x, y] : null
    }
    for (const cmd of p.children) {
      if (cmd.local === 'moveTo' || cmd.local === 'lnTo') {
        const q = pt(child(cmd, 'pt'))
        if (!q) return null
        parts.push(`${cmd.local === 'moveTo' ? 'M' : 'L'} ${P(q[0], q[1])}`)
        ;[cx, cy] = q
        if (cmd.local === 'moveTo') { sx = cx; sy = cy }
      } else if (cmd.local === 'cubicBezTo' || cmd.local === 'quadBezTo') {
        const pts = kids(cmd, 'pt').map(pt)
        if (pts.some((q) => !q) || pts.length !== (cmd.local === 'cubicBezTo' ? 3 : 2)) return null
        parts.push(`${cmd.local === 'cubicBezTo' ? 'C' : 'Q'} ${(pts as [number, number][]).map((q) => P(q[0], q[1])).join(' ')}`)
        ;[cx, cy] = pts[pts.length - 1] as [number, number]
      } else if (cmd.local === 'arcTo') {
        const wR = num(cmd, 'wR'), hR = num(cmd, 'hR'), st = num(cmd, 'stAng'), sw = num(cmd, 'swAng')
        if (wR === null || hR === null || st === null || sw === null) return null
        const t0 = (st / 60000) * Math.PI / 180
        const dt = (sw / 60000) * Math.PI / 180
        const ox = cx - wR * Math.cos(t0), oy = cy - hR * Math.sin(t0)
        const segs = Math.max(1, Math.ceil(Math.abs(dt) / (Math.PI / 2)))
        for (let i = 0; i < segs; i++) {
          const a1 = t0 + (dt * i) / segs, a2 = t0 + (dt * (i + 1)) / segs
          const k = (4 / 3) * Math.tan((a2 - a1) / 4)
          const p1: [number, number] = [ox + wR * Math.cos(a1), oy + hR * Math.sin(a1)]
          const p4: [number, number] = [ox + wR * Math.cos(a2), oy + hR * Math.sin(a2)]
          const c1: [number, number] = [p1[0] - k * wR * Math.sin(a1), p1[1] + k * hR * Math.cos(a1)]
          const c2: [number, number] = [p4[0] + k * wR * Math.sin(a2), p4[1] - k * hR * Math.cos(a2)]
          parts.push(`C ${P(c1[0], c1[1])} ${P(c2[0], c2[1])} ${P(p4[0], p4[1])}`)
          ;[cx, cy] = p4
        }
      } else if (cmd.local === 'close') {
        parts.push('Z')
        cx = sx; cy = sy
      }
    }
    if (!parts.length) continue
    out.push({
      w, h, d: parts.join(' '),
      ...(attr(p, 'fill') === 'none' ? { fill: false } : {}),
      ...(attr(p, 'stroke') === '0' || attr(p, 'stroke') === 'false' ? { stroke: false } : {}),
    })
  }
  return out.length ? out : null
}

/** M/L/C/Q/Z path → DrawingML path commands, for export. */
export function pathToDrawingML(d: string): string {
  const tokens = d.match(/[MLCQZ]|-?\d*\.?\d+(?:e[-+]?\d+)?/gi) ?? []
  const out: string[] = []
  let i = 0
  const nums = (n: number) => {
    const v: number[] = []
    for (let k = 0; k < n; k++) v.push(Math.round(Number(tokens[i++])))
    return v
  }
  const pt = (x: number, y: number) => `<a:pt x="${x}" y="${y}"/>`
  while (i < tokens.length) {
    const c = tokens[i++].toUpperCase()
    if (c === 'M') { const [x, y] = nums(2); out.push(`<a:moveTo>${pt(x, y)}</a:moveTo>`) }
    else if (c === 'L') { const [x, y] = nums(2); out.push(`<a:lnTo>${pt(x, y)}</a:lnTo>`) }
    else if (c === 'C') { const v = nums(6); out.push(`<a:cubicBezTo>${pt(v[0], v[1])}${pt(v[2], v[3])}${pt(v[4], v[5])}</a:cubicBezTo>`) }
    else if (c === 'Q') { const v = nums(4); out.push(`<a:quadBezTo>${pt(v[0], v[1])}${pt(v[2], v[3])}</a:quadBezTo>`) }
    else if (c === 'Z') out.push('<a:close/>')
  }
  return out.join('')
}
