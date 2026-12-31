// slides/color.ts — DrawingML colours, resolved to #rrggbb + alpha.
//
// A colour in a .pptx is rarely a literal. It is usually a theme slot
// ("accent1", "tx1") looked up through the slide master's colour map, then
// adjusted by modifiers in order: lumMod/lumOff (the "lighter 40%" swatches),
// tint/shade, saturation and alpha. Getting these wrong is what turns a dark
// navy panel into black, or white text into grey.

import type { XNode } from './xml'
import { num } from './xml'

export interface Rgba { r: number; g: number; b: number; a: number }

/** Theme slot name → hex (dk1, lt1, dk2, lt2, accent1..6, hlink, folHlink). */
export type ThemeColors = Record<string, string>
/** Master colour map: bg1 → lt1, tx1 → dk1, ... */
export type ColorMap = Record<string, string>

export const DEFAULT_CLR_MAP: ColorMap = {
  bg1: 'lt1', tx1: 'dk1', bg2: 'lt2', tx2: 'dk2',
  accent1: 'accent1', accent2: 'accent2', accent3: 'accent3', accent4: 'accent4',
  accent5: 'accent5', accent6: 'accent6', hlink: 'hlink', folHlink: 'folHlink',
}

const PRESET: Record<string, string> = {
  black: '000000', white: 'ffffff', red: 'ff0000', green: '008000', blue: '0000ff', yellow: 'ffff00',
  gray: '808080', grey: '808080', silver: 'c0c0c0', navy: '000080', orange: 'ffa500', purple: '800080',
  darkGray: 'a9a9a9', lightGray: 'd3d3d3', dkGray: 'a9a9a9', ltGray: 'd3d3d3', maroon: '800000',
  teal: '008080', olive: '808000', lime: '00ff00', aqua: '00ffff', cyan: '00ffff', fuchsia: 'ff00ff', magenta: 'ff00ff',
}

const hexToRgb = (hex: string): Rgba | null => {
  const h = hex.replace(/^#/, '')
  if (!/^[0-9a-fA-F]{6}$/.test(h)) return null
  return { r: parseInt(h.slice(0, 2), 16), g: parseInt(h.slice(2, 4), 16), b: parseInt(h.slice(4, 6), 16), a: 1 }
}

export const toHex = (c: Rgba): string =>
  `#${[c.r, c.g, c.b].map((v) => Math.round(Math.min(255, Math.max(0, v))).toString(16).padStart(2, '0')).join('')}`

function rgbToHsl({ r, g, b }: Rgba): [number, number, number] {
  const R = r / 255, G = g / 255, B = b / 255
  const max = Math.max(R, G, B), min = Math.min(R, G, B)
  const l = (max + min) / 2
  if (max === min) return [0, 0, l]
  const d = max - min
  const s = l > 0.5 ? d / (2 - max - min) : d / (max + min)
  let h = max === R ? (G - B) / d + (G < B ? 6 : 0) : max === G ? (B - R) / d + 2 : (R - G) / d + 4
  h /= 6
  return [h, s, l]
}

function hslToRgb(h: number, s: number, l: number, a: number): Rgba {
  if (s === 0) return { r: l * 255, g: l * 255, b: l * 255, a }
  const hue = (p: number, q: number, t: number) => {
    if (t < 0) t += 1
    if (t > 1) t -= 1
    if (t < 1 / 6) return p + (q - p) * 6 * t
    if (t < 1 / 2) return q
    if (t < 2 / 3) return p + (q - p) * (2 / 3 - t) * 6
    return p
  }
  const q = l < 0.5 ? l * (1 + s) : l + s - l * s
  const p = 2 * l - q
  return { r: hue(p, q, h + 1 / 3) * 255, g: hue(p, q, h) * 255, b: hue(p, q, h - 1 / 3) * 255, a }
}

// sRGB <-> linear, which is what Office's tint/shade operate on.
const toLin = (v: number) => { const c = v / 255; return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4 }
const toSrgb = (v: number) => 255 * (v <= 0.0031308 ? v * 12.92 : 1.055 * v ** (1 / 2.4) - 0.055)

/** Applies one colour modifier element (lumMod, tint, alpha, ...). */
function applyMod(c: Rgba, mod: XNode): Rgba {
  const val = (num(mod, 'val') ?? 0) / 100000
  switch (mod.local) {
    case 'alpha': return { ...c, a: val }
    case 'alphaMod': return { ...c, a: c.a * val }
    case 'alphaOff': return { ...c, a: Math.min(1, Math.max(0, c.a + val)) }
    case 'lumMod': { const [h, s, l] = rgbToHsl(c); return hslToRgb(h, s, Math.min(1, l * val), c.a) }
    case 'lumOff': { const [h, s, l] = rgbToHsl(c); return hslToRgb(h, s, Math.min(1, Math.max(0, l + val)), c.a) }
    case 'satMod': { const [h, s, l] = rgbToHsl(c); return hslToRgb(h, Math.min(1, s * val), l, c.a) }
    case 'satOff': { const [h, s, l] = rgbToHsl(c); return hslToRgb(h, Math.min(1, Math.max(0, s + val)), l, c.a) }
    case 'hueMod': { const [h, s, l] = rgbToHsl(c); return hslToRgb((h * val) % 1, s, l, c.a) }
    case 'hueOff': { const [h, s, l] = rgbToHsl(c); return hslToRgb((h + (num(mod, 'val') ?? 0) / 60000 / 360 + 1) % 1, s, l, c.a) }
    case 'tint': {
      // Towards white, in linear light.
      const t = (v: number) => toSrgb(toLin(v) * val + (1 - val))
      return { r: t(c.r), g: t(c.g), b: t(c.b), a: c.a }
    }
    case 'shade': {
      const s = (v: number) => toSrgb(toLin(v) * val)
      return { r: s(c.r), g: s(c.g), b: s(c.b), a: c.a }
    }
    case 'inv': return { r: 255 - c.r, g: 255 - c.g, b: 255 - c.b, a: c.a }
    case 'gray': { const y = 0.299 * c.r + 0.587 * c.g + 0.114 * c.b; return { r: y, g: y, b: y, a: c.a } }
    case 'comp': { const [h, s, l] = rgbToHsl(c); return hslToRgb((h + 0.5) % 1, s, l, c.a) }
    default: return c
  }
}

export interface ColorContext {
  theme: ThemeColors
  map: ColorMap
  /** The colour a style reference supplies for `phClr`, if any. */
  ph?: Rgba | null
}

/**
 * Resolves a colour choice element (srgbClr, schemeClr, ...) — or a parent
 * that contains one, such as solidFill — to RGBA. Null when there is none.
 */
export function resolveColor(node: XNode | null | undefined, ctx: ColorContext): Rgba | null {
  if (!node) return null
  const choice = ['srgbClr', 'schemeClr', 'sysClr', 'prstClr', 'scrgbClr', 'hslClr'].includes(node.local)
    ? node
    : node.children.find((c) => ['srgbClr', 'schemeClr', 'sysClr', 'prstClr', 'scrgbClr', 'hslClr'].includes(c.local))
  if (!choice) return null
  let c: Rgba | null = null
  switch (choice.local) {
    case 'srgbClr': c = hexToRgb(choice.attrs.val ?? ''); break
    case 'sysClr': c = hexToRgb(choice.attrs.lastClr ?? '') ?? (choice.attrs.val === 'window' ? hexToRgb('ffffff') : hexToRgb('000000')); break
    case 'prstClr': c = hexToRgb(PRESET[choice.attrs.val ?? ''] ?? ''); break
    case 'scrgbClr': {
      const p = (k: string) => toSrgb(Math.min(1, Math.max(0, (num(choice, k) ?? 0) / 100000)))
      c = { r: p('r'), g: p('g'), b: p('b'), a: 1 }
      break
    }
    case 'hslClr': c = hslToRgb((num(choice, 'hue') ?? 0) / 60000 / 360, (num(choice, 'sat') ?? 0) / 100000, (num(choice, 'lum') ?? 0) / 100000, 1); break
    case 'schemeClr': {
      const v = choice.attrs.val ?? ''
      if (v === 'phClr') { c = ctx.ph ? { ...ctx.ph } : null; break }
      const slot = ctx.map[v] ?? v
      c = hexToRgb(ctx.theme[slot] ?? ctx.theme[v] ?? '')
      break
    }
  }
  if (!c) return null
  for (const mod of choice.children) c = applyMod(c, mod)
  return c
}

/** Reads a theme part's colour scheme (dk1 ... folHlink). */
export function readThemeColors(theme: XNode | null): ThemeColors {
  const out: ThemeColors = {}
  const scheme = theme ? findLocal(theme, 'clrScheme') : null
  if (!scheme) return out
  for (const slot of scheme.children) {
    const c = resolveColor(slot, { theme: {}, map: {} })
    if (c) out[slot.local] = toHex(c).slice(1)
  }
  return out
}

function findLocal(node: XNode, local: string): XNode | null {
  for (const c of node.children) {
    if (c.local === local) return c
    const hit = findLocal(c, local)
    if (hit) return hit
  }
  return null
}

/** Master clrMap / slide clrMapOvr overrideClrMapping → map. */
export function readColorMap(node: XNode | null | undefined, base: ColorMap = DEFAULT_CLR_MAP): ColorMap {
  if (!node) return base
  const out: ColorMap = { ...base }
  for (const [k, v] of Object.entries(node.attrs)) if (k in DEFAULT_CLR_MAP || /^(bg|tx)[12]$/.test(k)) out[k] = v
  return out
}
