// slides/exportPptx.ts — a deck back to a real .pptx.
//
// Writes every element the model holds as PowerPoint XML: shapes (preset or
// custom geometry) with fills, gradients, outlines, arrowheads and shadows;
// text with per-run fonts, sizes, colours and styles, bullets and spacing;
// pictures with crops and clip shapes; tables with merged cells and borders;
// backgrounds; hidden slides; links; speaker notes. Pictures are written once
// per package, however many slides use them.
//
// Units: the model is in px on a 1280-wide stage; the file is in EMU on the
// deck's own slide width (slideWidthEmu), so a 4:3 deck stays 4:3.

import type {
  Fill, ImageElement, Paragraph, Run, Shadow, ShapeElement, SlideElement, Stroke, TableElement, TextBody,
} from './model'
import { STAGE_W, plainSlideElements } from './model'
import { pathToDrawingML, scalePath } from './geometry'
import type { PresentationBody, Slide } from '../localProvider'
import { decodeDataUri, imageContentTypeDefaults, writeZip, xmlEscape } from '../docx'
import type { ZipPart } from '../docx'

const NS = 'xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships" xmlns:p="http://schemas.openxmlformats.org/presentationml/2006/main"'
const REL = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships'
const XML_HEAD = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n'

const THEME = `${XML_HEAD}<a:theme xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" name="AVIkeep"><a:themeElements><a:clrScheme name="AVIkeep"><a:dk1><a:sysClr val="windowText" lastClr="000000"/></a:dk1><a:lt1><a:sysClr val="window" lastClr="FFFFFF"/></a:lt1><a:dk2><a:srgbClr val="1F2430"/></a:dk2><a:lt2><a:srgbClr val="EEECE1"/></a:lt2><a:accent1><a:srgbClr val="4472C4"/></a:accent1><a:accent2><a:srgbClr val="ED7D31"/></a:accent2><a:accent3><a:srgbClr val="A5A5A5"/></a:accent3><a:accent4><a:srgbClr val="FFC000"/></a:accent4><a:accent5><a:srgbClr val="5B9BD5"/></a:accent5><a:accent6><a:srgbClr val="70AD47"/></a:accent6><a:hlink><a:srgbClr val="0563C1"/></a:hlink><a:folHlink><a:srgbClr val="954F72"/></a:folHlink></a:clrScheme><a:fontScheme name="AVIkeep"><a:majorFont><a:latin typeface="Calibri Light"/><a:ea typeface=""/><a:cs typeface=""/></a:majorFont><a:minorFont><a:latin typeface="Calibri"/><a:ea typeface=""/><a:cs typeface=""/></a:minorFont></a:fontScheme><a:fmtScheme name="AVIkeep"><a:fillStyleLst><a:solidFill><a:schemeClr val="phClr"/></a:solidFill><a:solidFill><a:schemeClr val="phClr"/></a:solidFill><a:solidFill><a:schemeClr val="phClr"/></a:solidFill></a:fillStyleLst><a:lnStyleLst><a:ln w="9525"><a:solidFill><a:schemeClr val="phClr"/></a:solidFill></a:ln><a:ln w="19050"><a:solidFill><a:schemeClr val="phClr"/></a:solidFill></a:ln><a:ln w="28575"><a:solidFill><a:schemeClr val="phClr"/></a:solidFill></a:ln></a:lnStyleLst><a:effectStyleLst><a:effectStyle><a:effectLst/></a:effectStyle><a:effectStyle><a:effectLst/></a:effectStyle><a:effectStyle><a:effectLst/></a:effectStyle></a:effectStyleLst><a:bgFillStyleLst><a:solidFill><a:schemeClr val="phClr"/></a:solidFill><a:solidFill><a:schemeClr val="phClr"/></a:solidFill><a:solidFill><a:schemeClr val="phClr"/></a:solidFill></a:bgFillStyleLst></a:fmtScheme></a:themeElements></a:theme>`

const CLR_MAP = 'bg1="lt1" tx1="dk1" bg2="lt2" tx2="dk2" accent1="accent1" accent2="accent2" accent3="accent3" accent4="accent4" accent5="accent5" accent6="accent6" hlink="hlink" folHlink="folHlink"'
const EMPTY_TREE = '<p:spTree><p:nvGrpSpPr><p:cNvPr id="1" name=""/><p:cNvGrpSpPr/><p:nvPr/></p:nvGrpSpPr><p:grpSpPr/></p:spTree>'
// What the renderer assumes for a run that names nothing: 18 pt, black, the
// theme's body font, no indent, no bullet. Written for all nine levels so
// every reader (PowerPoint, Document Server, LibreOffice) agrees.
const LEVELS = Array.from({ length: 9 }, (_, i) => `<a:lvl${i + 1}pPr marL="0" indent="0" algn="l"><a:buNone/><a:defRPr sz="1800"><a:solidFill><a:schemeClr val="tx1"/></a:solidFill><a:latin typeface="+mn-lt"/><a:ea typeface="+mn-ea"/><a:cs typeface="+mn-cs"/></a:defRPr></a:lvl${i + 1}pPr>`).join('')

const MASTER = `${XML_HEAD}<p:sldMaster ${NS}><p:cSld>${EMPTY_TREE}</p:cSld><p:clrMap ${CLR_MAP}/><p:sldLayoutIdLst><p:sldLayoutId id="2147483649" r:id="rId1"/></p:sldLayoutIdLst><p:txStyles><p:titleStyle>${LEVELS}</p:titleStyle><p:bodyStyle>${LEVELS}</p:bodyStyle><p:otherStyle>${LEVELS}</p:otherStyle></p:txStyles></p:sldMaster>`
const MASTER_RELS = `${XML_HEAD}<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="${REL}/slideLayout" Target="../slideLayouts/slideLayout1.xml"/><Relationship Id="rId2" Type="${REL}/theme" Target="../theme/theme1.xml"/></Relationships>`
const LAYOUT = `${XML_HEAD}<p:sldLayout ${NS} type="blank" preserve="1"><p:cSld name="Blank">${EMPTY_TREE}</p:cSld><p:clrMapOvr><a:masterClrMapping/></p:clrMapOvr></p:sldLayout>`
const LAYOUT_RELS = `${XML_HEAD}<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="${REL}/slideMaster" Target="../slideMasters/slideMaster1.xml"/></Relationships>`
const NOTES_MASTER = `${XML_HEAD}<p:notesMaster ${NS}><p:cSld>${EMPTY_TREE}</p:cSld><p:clrMap ${CLR_MAP}/></p:notesMaster>`
const NOTES_MASTER_RELS = `${XML_HEAD}<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="${REL}/theme" Target="../theme/theme2.xml"/></Relationships>`
const ROOT_RELS = `${XML_HEAD}<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="${REL}/officeDocument" Target="ppt/presentation.xml"/></Relationships>`

// ── Units ────────────────────────────────────────────────────────────────────

interface Units { emu: (px: number) => number }

const hex = (c: string) => c.replace('#', '').toUpperCase()
const pct = (f: number) => Math.round(f * 100000)

function colorXml(color: string, alpha?: number): string {
  return alpha !== undefined && alpha < 1
    ? `<a:srgbClr val="${hex(color)}"><a:alpha val="${pct(alpha)}"/></a:srgbClr>`
    : `<a:srgbClr val="${hex(color)}"/>`
}

// ── Pictures ─────────────────────────────────────────────────────────────────

class Media {
  private byKey = new Map<string, { path: string; ext: string; bytes: Uint8Array }>()
  constructor(private deck: PresentationBody) {}
  /** Package path for a picture source, or null if it cannot be decoded. */
  path(src: string): string | null {
    const data = src.startsWith('media:') ? this.deck.media?.[src.slice(6)] : src
    if (!data) return null
    const hit = this.byKey.get(data)
    if (hit) return hit.path
    const decoded = decodeDataUri(data)
    if (!decoded) return null
    const path = `ppt/media/image${this.byKey.size + 1}.${decoded.ext}`
    this.byKey.set(data, { path, ext: decoded.ext, bytes: decoded.bytes })
    return path
  }
  parts(): ZipPart[] { return [...this.byKey.values()].map((m) => ({ name: m.path, bytes: m.bytes })) }
  extensions(): string[] { return [...new Set([...this.byKey.values()].map((m) => m.ext))] }
}

/** One slide's relationships. rId1 is always the layout. */
class SlideRels {
  private rows: string[] = []
  private byTarget = new Map<string, string>()
  constructor(layoutTarget: string) { this.rows.push(`<Relationship Id="rId1" Type="${REL}/slideLayout" Target="${layoutTarget}"/>`) }
  image(path: string): string {
    const target = `../media/${path.split('/').pop()}`
    const key = `img:${target}`
    const have = this.byTarget.get(key)
    if (have) return have
    const id = `rId${this.rows.length + 1}`
    this.rows.push(`<Relationship Id="${id}" Type="${REL}/image" Target="${target}"/>`)
    this.byTarget.set(key, id)
    return id
  }
  link(url: string): string {
    const key = `url:${url}`
    const have = this.byTarget.get(key)
    if (have) return have
    const id = `rId${this.rows.length + 1}`
    this.rows.push(`<Relationship Id="${id}" Type="${REL}/hyperlink" Target="${xmlEscape(url)}" TargetMode="External"/>`)
    this.byTarget.set(key, id)
    return id
  }
  other(type: string, target: string): string {
    const id = `rId${this.rows.length + 1}`
    this.rows.push(`<Relationship Id="${id}" Type="${REL}/${type}" Target="${target}"/>`)
    return id
  }
  xml(): string {
    return `${XML_HEAD}<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">${this.rows.join('')}</Relationships>`
  }
}

interface Ctx {
  u: Units
  media: Media
  rels: SlideRels
  nextId: () => number
  /** a title placeholder was written on this slide (only one may be) */
  titled: boolean
  /** last body placeholder index used on this slide */
  phIdx: number
}

// ── Pieces ───────────────────────────────────────────────────────────────────

function fillXml(fill: Fill | undefined, ctx: Ctx): string {
  if (!fill || fill.kind === 'none') return '<a:noFill/>'
  if (fill.kind === 'solid') return `<a:solidFill>${colorXml(fill.color, fill.alpha)}</a:solidFill>`
  if (fill.kind === 'gradient') {
    const stops = fill.stops.map((s) => `<a:gs pos="${pct(s.at)}">${colorXml(s.color, s.alpha)}</a:gs>`).join('')
    const shade = fill.radial
      ? '<a:path path="circle"><a:fillToRect l="50000" t="50000" r="50000" b="50000"/></a:path>'
      : `<a:lin ang="${Math.round((((fill.angle % 360) + 360) % 360) * 60000)}" scaled="0"/>`
    return `<a:gradFill rotWithShape="1"><a:gsLst>${stops}</a:gsLst>${shade}</a:gradFill>`
  }
  const path = ctx.media.path(fill.src)
  if (!path) return '<a:noFill/>'
  return `<a:blipFill rotWithShape="1"><a:blip r:embed="${ctx.rels.image(path)}"/>${fill.tile ? '<a:tile/>' : '<a:stretch><a:fillRect/></a:stretch>'}</a:blipFill>`
}

const DASH_OUT: Record<string, string> = { dash: 'dash', longDash: 'lgDash', dot: 'sysDot', dashDot: 'dashDot' }

function lineXml(s: Stroke | undefined, ctx: Ctx, tag = 'a:ln'): string {
  if (!s) return `<${tag}><a:noFill/></${tag}>`
  return `<${tag} w="${ctx.u.emu(s.width)}"><a:solidFill>${colorXml(s.color, s.alpha)}</a:solidFill>${s.dash ? `<a:prstDash val="${DASH_OUT[s.dash]}"/>` : ''}${s.head ? `<a:headEnd type="${s.head}"/>` : ''}${s.tail ? `<a:tailEnd type="${s.tail}"/>` : ''}</${tag}>`
}

function shadowXml(sh: Shadow | undefined, ctx: Ctx): string {
  if (!sh) return ''
  const dist = Math.hypot(sh.dx, sh.dy)
  const dir = Math.round(((Math.atan2(sh.dy, sh.dx) * 180) / Math.PI + 360) % 360 * 60000)
  return `<a:effectLst><a:outerShdw blurRad="${ctx.u.emu(sh.blur)}" dist="${ctx.u.emu(dist)}" dir="${dir}" algn="ctr" rotWithShape="0">${colorXml(sh.color, sh.alpha)}</a:outerShdw></a:effectLst>`
}

function geomXml(geom: ShapeElement['geom'], ctx: Ctx, w: number, h: number): string {
  if ('preset' in geom) {
    const gd = Object.entries(geom.adj ?? {}).map(([k, v]) => `<a:gd name="${k}" fmla="val ${Math.round(v)}"/>`).join('')
    return `<a:prstGeom prst="${geom.preset}"><a:avLst>${gd}</a:avLst></a:prstGeom>`
  }
  const paths = geom.paths.map((p) => {
    // A path without a size is drawn in the element's own px (as the renderer
    // does). DrawingML points are integers, so a small coordinate space is
    // scaled up first: arcs converted to Béziers keep their fractions.
    const pw = p.w || w || 1
    const ph = p.h || h || 1
    const k = Math.max(1, Math.ceil(100000 / Math.max(1, Math.min(pw, ph))))
    const d = k > 1 ? scalePath(p.d, k, k) : p.d
    return `<a:path w="${Math.round(pw * k)}" h="${Math.round(ph * k)}"${p.fill === false ? ' fill="none"' : ''}${p.stroke === false ? ' stroke="0"' : ''}>${pathToDrawingML(d)}</a:path>`
  }).join('')
  return `<a:custGeom><a:avLst/><a:gdLst/><a:ahLst/><a:cxnLst/><a:rect l="l" t="t" r="r" b="b"/><a:pathLst>${paths}</a:pathLst></a:custGeom>`
}

function xfrmXml(e: SlideElement, ctx: Ctx, tag = 'a:xfrm'): string {
  const rot = e.rot ? Math.round((((e.rot % 360) + 360) % 360) * 60000) : 0
  return `<${tag}${rot ? ` rot="${rot}"` : ''}${e.flipH ? ' flipH="1"' : ''}${e.flipV ? ' flipV="1"' : ''}><a:off x="${ctx.u.emu(e.x)}" y="${ctx.u.emu(e.y)}"/><a:ext cx="${ctx.u.emu(e.w)}" cy="${ctx.u.emu(e.h)}"/></${tag}>`
}

function runPropsXml(r: Run, ctx: Ctx, tag = 'a:rPr'): string {
  const attrs = [
    'lang="en-US"',
    r.size ? `sz="${Math.round(r.size * 100)}"` : '',
    r.bold ? 'b="1"' : '',
    r.italic ? 'i="1"' : '',
    r.underline ? 'u="sng"' : '',
    r.strike ? 'strike="sngStrike"' : '',
    r.baseline ? `baseline="${Math.round(r.baseline * 1000)}"` : '',
    r.spacing ? `spc="${Math.round(r.spacing * 100)}"` : '',
    r.caps ? 'cap="all"' : '',
    'dirty="0"',
  ].filter(Boolean).join(' ')
  const inner = [
    r.color ? `<a:solidFill>${colorXml(r.color, r.alpha)}</a:solidFill>` : '',
    r.highlight ? `<a:highlight>${colorXml(r.highlight)}</a:highlight>` : '',
    r.font ? `<a:latin typeface="${xmlEscape(r.font)}"/><a:cs typeface="${xmlEscape(r.font)}"/>` : '',
    r.link ? `<a:hlinkClick r:id="${ctx.rels.link(r.link)}"/>` : '',
  ].join('')
  return inner ? `<${tag} ${attrs}>${inner}</${tag}>` : `<${tag} ${attrs}/>`
}

function paragraphXml(p: Paragraph, ctx: Ctx): string {
  const a = [
    p.level ? `lvl="${p.level}"` : '',
    p.marginLeft ? `marL="${ctx.u.emu(p.marginLeft)}"` : '',
    p.indent ? `indent="${ctx.u.emu(p.indent)}"` : '',
    p.align === 'center' ? 'algn="ctr"' : p.align === 'right' ? 'algn="r"' : p.align === 'justify' ? 'algn="just"' : '',
  ].filter(Boolean).join(' ')
  const ln = p.lineHeightPt ? `<a:lnSpc><a:spcPts val="${Math.round(p.lineHeightPt * 100)}"/></a:lnSpc>` : p.lineHeight ? `<a:lnSpc><a:spcPct val="${pct(p.lineHeight)}"/></a:lnSpc>` : ''
  const bef = p.spaceBefore ? `<a:spcBef><a:spcPts val="${Math.round(p.spaceBefore * 100)}"/></a:spcBef>` : ''
  const aft = p.spaceAfter ? `<a:spcAft><a:spcPts val="${Math.round(p.spaceAfter * 100)}"/></a:spcAft>` : ''
  let bu = '<a:buNone/>'
  if (p.bullet) {
    const clr = p.bullet.color ? `<a:buClr>${colorXml(p.bullet.color)}</a:buClr>` : ''
    const sz = p.bullet.sizePct ? `<a:buSzPct val="${Math.round(p.bullet.sizePct * 1000)}"/>` : ''
    bu = p.bullet.kind === 'char'
      ? `${clr}${sz}${p.bullet.font ? `<a:buFont typeface="${xmlEscape(p.bullet.font)}"/>` : ''}<a:buChar char="${xmlEscape(p.bullet.char) || '•'}"/>`
      : `${clr}${sz}<a:buAutoNum type="${p.bullet.scheme}"${p.bullet.start !== 1 ? ` startAt="${p.bullet.start}"` : ''}/>`
  }
  const pPr = `<a:pPr${a ? ` ${a}` : ''}>${ln}${bef}${aft}${bu}</a:pPr>`
  // A line break is a run of "\n"; a run holding text and newlines (pasted)
  // becomes text runs with a:br between them.
  const runs = p.runs.map((r) => {
    const rPr = runPropsXml(r, ctx)
    return r.text.split('\n').map((piece, i) => `${i ? `<a:br>${rPr}</a:br>` : ''}${piece ? `<a:r>${rPr}<a:t>${xmlEscape(piece)}</a:t></a:r>` : ''}`).join('')
  }).join('')
  const lastSize = p.runs.length ? p.runs[p.runs.length - 1].size : p.endSize
  return `<a:p>${pPr}${runs}<a:endParaRPr lang="en-US"${lastSize ? ` sz="${Math.round(lastSize * 100)}"` : ''} dirty="0"/></a:p>`
}

/** `cell`: a table cell's body, whose margins and anchor live in its tcPr. */
function txBodyXml(body: TextBody | undefined, ctx: Ctx, cell = false): string {
  if (!body) return ''
  const paras = body.paragraphs.map((p) => paragraphXml(p, ctx)).join('') || '<a:p><a:endParaRPr lang="en-US" dirty="0"/></a:p>'
  if (cell) return `<a:txBody><a:bodyPr/><a:lstStyle/>${paras}</a:txBody>`
  const [l, t, r, b] = body.insets ?? [9.6, 4.8, 9.6, 4.8]
  const attrs = [
    `wrap="${body.wrap === false ? 'none' : 'square'}"`,
    `lIns="${ctx.u.emu(l)}" tIns="${ctx.u.emu(t)}" rIns="${ctx.u.emu(r)}" bIns="${ctx.u.emu(b)}"`,
    `anchor="${body.anchor === 'middle' ? 'ctr' : body.anchor === 'bottom' ? 'b' : 't'}"`,
    body.vertical ? `vert="${body.vertical}"` : '',
    'rtlCol="0"',
  ].filter(Boolean).join(' ')
  const fit = body.fontScale || body.lineReduction
    ? `<a:normAutofit${body.fontScale ? ` fontScale="${pct(body.fontScale)}"` : ''}${body.lineReduction ? ` lnSpcReduction="${pct(body.lineReduction)}"` : ''}/>`
    : '<a:noAutofit/>'
  return `<p:txBody><a:bodyPr ${attrs}>${fit}</a:bodyPr><a:lstStyle/>${paras}</p:txBody>`
}

const nameAttr = (e: SlideElement, fallback: string) => xmlEscape((e.name ?? fallback).slice(0, 120))

/**
 * Title and body placeholders are written as real placeholders: PowerPoint's
 * outline, its accessibility checker and screen readers find slide titles
 * through them. Other placeholder kinds (date, footer, slide number...) are
 * written as plain shapes holding the text they showed.
 */
function placeholderXml(e: ShapeElement, ctx: Ctx): string {
  if (e.ph === 'title' || e.ph === 'ctrTitle') {
    if (ctx.titled) return ''
    ctx.titled = true
    return `<p:ph type="${e.ph}"/>`
  }
  if (e.ph === 'body' || e.ph === 'subTitle' || e.ph === 'obj') {
    ctx.phIdx += 1
    return `<p:ph${e.ph === 'obj' ? '' : ` type="${e.ph}"`} idx="${ctx.phIdx}"/>`
  }
  return ''
}

function shapeXml(e: ShapeElement, ctx: Ctx): string {
  const id = ctx.nextId()
  const ph = placeholderXml(e, ctx)
  const isText = !ph && !!e.text && e.fill.kind === 'none' && !e.stroke
  const locks = ph ? '<a:spLocks noGrp="1"/>' : ''
  return `<p:sp><p:nvSpPr><p:cNvPr id="${id}" name="${nameAttr(e, `Shape ${id}`)}"/><p:cNvSpPr${isText ? ' txBox="1"' : ''}>${locks}</p:cNvSpPr><p:nvPr>${ph}</p:nvPr></p:nvSpPr>`
    + `<p:spPr>${xfrmXml(e, ctx)}${geomXml(e.geom, ctx, e.w, e.h)}${fillXml(e.fill, ctx)}${lineXml(e.stroke, ctx)}${shadowXml(e.shadow, ctx)}</p:spPr>`
    + `${e.text ? txBodyXml(e.text, ctx) : ''}</p:sp>`
}

function imageXml(e: ImageElement, ctx: Ctx): string {
  const path = ctx.media.path(e.src)
  if (!path) return ''
  const id = ctx.nextId()
  const [l, t, r, b] = e.crop ?? [0, 0, 0, 0]
  const crop = e.crop ? `<a:srcRect l="${pct(l)}" t="${pct(t)}" r="${pct(r)}" b="${pct(b)}"/>` : ''
  const alpha = e.alpha !== undefined && e.alpha < 1 ? `<a:alphaModFix amt="${pct(e.alpha)}"/>` : ''
  const geom = e.geom ? geomXml(e.geom, ctx, e.w, e.h) : '<a:prstGeom prst="rect"><a:avLst/></a:prstGeom>'
  return `<p:pic><p:nvPicPr><p:cNvPr id="${id}" name="${nameAttr(e, `Picture ${id}`)}"${e.alt ? ` descr="${xmlEscape(e.alt)}"` : ''}/><p:cNvPicPr><a:picLocks noChangeAspect="1"/></p:cNvPicPr><p:nvPr/></p:nvPicPr>`
    + `<p:blipFill><a:blip r:embed="${ctx.rels.image(path)}">${alpha}</a:blip>${crop}<a:stretch><a:fillRect/></a:stretch></p:blipFill>`
    + `<p:spPr>${xfrmXml(e, ctx)}${geom}${e.stroke ? lineXml(e.stroke, ctx) : ''}${shadowXml(e.shadow, ctx)}</p:spPr></p:pic>`
}

function tableXml(e: TableElement, ctx: Ctx): string {
  const id = ctx.nextId()
  const rowsN = e.rows.length
  const colsN = e.cols.length
  // Which cells are covered by a span, and from which direction.
  const cover: ('h' | 'v' | 'hv' | '')[][] = e.rows.map(() => e.cols.map(() => ''))
  e.rows.forEach((row, ri) => row.cells.forEach((c, ci) => {
    if (c.merged || !c.span) return
    const [cs, rs] = c.span
    for (let r = ri; r < Math.min(rowsN, ri + rs); r++) {
      for (let k = ci; k < Math.min(colsN, ci + cs); k++) {
        if (r === ri && k === ci) continue
        cover[r][k] = r === ri ? 'h' : k === ci ? 'v' : 'hv'
      }
    }
  }))
  const scale = e.cols.reduce((s, c) => s + c, 0) > 0 ? e.w / e.cols.reduce((s, c) => s + c, 0) : 1
  const grid = e.cols.map((c) => `<a:gridCol w="${ctx.u.emu(c * scale)}"/>`).join('')
  const rows = e.rows.map((row, ri) => {
    const cells = row.cells.slice(0, colsN).map((c, ci) => {
      const cv = cover[ri][ci]
      const span = !cv && c.span ? `${c.span[0] > 1 ? ` gridSpan="${c.span[0]}"` : ''}${c.span[1] > 1 ? ` rowSpan="${c.span[1]}"` : ''}` : ''
      const merge = cv === 'h' ? ' hMerge="1"' : cv === 'v' ? ' vMerge="1"' : cv === 'hv' ? ' hMerge="1" vMerge="1"' : ''
      const ins = c.text?.insets ?? [9.6, 4.8, 9.6, 4.8]
      const anchor = c.text?.anchor === 'middle' ? ' anchor="ctr"' : c.text?.anchor === 'bottom' ? ' anchor="b"' : ''
      const bd = c.borders ?? {}
      const tcPr = `<a:tcPr marL="${ctx.u.emu(ins[0])}" marR="${ctx.u.emu(ins[2])}" marT="${ctx.u.emu(ins[1])}" marB="${ctx.u.emu(ins[3])}"${anchor}>${lineXml(bd.l, ctx, 'a:lnL')}${lineXml(bd.r, ctx, 'a:lnR')}${lineXml(bd.t, ctx, 'a:lnT')}${lineXml(bd.b, ctx, 'a:lnB')}${c.fill ? fillXml(c.fill, ctx) : ''}</a:tcPr>`
      const body = c.text ? txBodyXml(c.text, ctx, true) : '<a:txBody><a:bodyPr/><a:lstStyle/><a:p><a:endParaRPr lang="en-US" dirty="0"/></a:p></a:txBody>'
      return `<a:tc${span}${merge}>${body}${tcPr}</a:tc>`
    }).join('')
    return `<a:tr h="${ctx.u.emu(row.h)}">${cells}</a:tr>`
  }).join('')
  return `<p:graphicFrame><p:nvGraphicFramePr><p:cNvPr id="${id}" name="${nameAttr(e, `Table ${id}`)}"/><p:cNvGraphicFramePr><a:graphicFrameLocks noGrp="1"/></p:cNvGraphicFramePr><p:nvPr/></p:nvGraphicFramePr>`
    + `${xfrmXml(e, ctx, 'p:xfrm')}<a:graphic><a:graphicData uri="http://schemas.openxmlformats.org/drawingml/2006/table"><a:tbl><a:tblPr/><a:tblGrid>${grid}</a:tblGrid>${rows}</a:tbl></a:graphicData></a:graphic></p:graphicFrame>`
}

function elementXml(e: SlideElement, ctx: Ctx): string {
  if (e.type === 'shape') return shapeXml(e, ctx)
  if (e.type === 'image') return imageXml(e, ctx)
  return tableXml(e, ctx)
}

function notesXml(text: string): string {
  const paras = text.split('\n').map((line) => (line
    ? `<a:p><a:r><a:rPr lang="en-US" dirty="0"/><a:t>${xmlEscape(line)}</a:t></a:r></a:p>`
    : '<a:p><a:endParaRPr lang="en-US" dirty="0"/></a:p>')).join('')
  return `${XML_HEAD}<p:notes ${NS}><p:cSld><p:spTree><p:nvGrpSpPr><p:cNvPr id="1" name=""/><p:cNvGrpSpPr/><p:nvPr/></p:nvGrpSpPr><p:grpSpPr/><p:sp><p:nvSpPr><p:cNvPr id="2" name="Notes Placeholder 1"/><p:cNvSpPr><a:spLocks noGrp="1"/></p:cNvSpPr><p:nvPr><p:ph type="body" idx="1"/></p:nvPr></p:nvSpPr><p:spPr/><p:txBody><a:bodyPr/><a:lstStyle/>${paras}</p:txBody></p:sp></p:spTree></p:cSld><p:clrMapOvr><a:masterClrMapping/></p:clrMapOvr></p:notes>`
}

// ── Package ──────────────────────────────────────────────────────────────────

export function buildPptxFromDeck(deck: PresentationBody): Blob {
  const slides: Slide[] = deck.slides.length ? deck.slides : [{ id: 'empty', title: '', body: '' }]
  const aspect = slides[0].aspect && slides[0].aspect > 0.2 ? slides[0].aspect : 16 / 9
  // PowerPoint accepts slide sides from 1 to 56 inches.
  const side = (n: number) => Math.min(51206400, Math.max(914400, Math.round(n)))
  const cx = side(deck.slideWidthEmu ?? 12192000)
  const cy = side(cx / aspect)
  const u: Units = { emu: (px) => Math.round((px * cx) / STAGE_W) }
  const stageH = STAGE_W / aspect
  const media = new Media(deck)
  const files: ZipPart[] = []
  const anyNotes = slides.some((s) => s.notes?.trim())

  slides.forEach((slide, i) => {
    const rels = new SlideRels('../slideLayouts/slideLayout1.xml')
    let n = 1
    const ctx: Ctx = { u, media, rels, nextId: () => ++n, titled: false, phIdx: 0 }
    const elements = slide.elements ?? plainSlideElements(slide, stageH)
    const tree = elements.map((e) => elementXml(e, ctx)).join('')
    const bg = slide.background && slide.background.kind !== 'none'
      ? `<p:bg><p:bgPr>${fillXml(slide.background, ctx)}<a:effectLst/></p:bgPr></p:bg>` : ''
    if (slide.notes?.trim()) {
      rels.other('notesSlide', `../notesSlides/notesSlide${i + 1}.xml`)
      files.push({ name: `ppt/notesSlides/notesSlide${i + 1}.xml`, text: notesXml(slide.notes) })
      files.push({
        name: `ppt/notesSlides/_rels/notesSlide${i + 1}.xml.rels`,
        text: `${XML_HEAD}<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="${REL}/notesMaster" Target="../notesMasters/notesMaster1.xml"/><Relationship Id="rId2" Type="${REL}/slide" Target="../slides/slide${i + 1}.xml"/></Relationships>`,
      })
    }
    files.push({
      name: `ppt/slides/slide${i + 1}.xml`,
      text: `${XML_HEAD}<p:sld ${NS}${slide.hidden ? ' show="0"' : ''}><p:cSld>${bg}<p:spTree><p:nvGrpSpPr><p:cNvPr id="1" name=""/><p:cNvGrpSpPr/><p:nvPr/></p:nvGrpSpPr><p:grpSpPr><a:xfrm><a:off x="0" y="0"/><a:ext cx="0" cy="0"/><a:chOff x="0" y="0"/><a:chExt cx="0" cy="0"/></a:xfrm></p:grpSpPr>${tree}</p:spTree></p:cSld><p:clrMapOvr><a:masterClrMapping/></p:clrMapOvr></p:sld>`,
    })
    files.push({ name: `ppt/slides/_rels/slide${i + 1}.xml.rels`, text: rels.xml() })
  })

  const slideRels = slides.map((_, i) => `<Relationship Id="rId${i + 3}" Type="${REL}/slide" Target="slides/slide${i + 1}.xml"/>`).join('')
  const notesRel = anyNotes ? `<Relationship Id="rId${slides.length + 3}" Type="${REL}/notesMaster" Target="notesMasters/notesMaster1.xml"/>` : ''
  files.unshift(
    {
      name: '[Content_Types].xml',
      text: `${XML_HEAD}<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/>${imageContentTypeDefaults(media.extensions())}`
        + '<Override PartName="/ppt/presentation.xml" ContentType="application/vnd.openxmlformats-officedocument.presentationml.presentation.main+xml"/>'
        + '<Override PartName="/ppt/slideMasters/slideMaster1.xml" ContentType="application/vnd.openxmlformats-officedocument.presentationml.slideMaster+xml"/>'
        + '<Override PartName="/ppt/slideLayouts/slideLayout1.xml" ContentType="application/vnd.openxmlformats-officedocument.presentationml.slideLayout+xml"/>'
        + '<Override PartName="/ppt/theme/theme1.xml" ContentType="application/vnd.openxmlformats-officedocument.theme+xml"/>'
        + (anyNotes ? '<Override PartName="/ppt/theme/theme2.xml" ContentType="application/vnd.openxmlformats-officedocument.theme+xml"/><Override PartName="/ppt/notesMasters/notesMaster1.xml" ContentType="application/vnd.openxmlformats-officedocument.presentationml.notesMaster+xml"/>' : '')
        + slides.map((s, i) => `<Override PartName="/ppt/slides/slide${i + 1}.xml" ContentType="application/vnd.openxmlformats-officedocument.presentationml.slide+xml"/>${s.notes?.trim() ? `<Override PartName="/ppt/notesSlides/notesSlide${i + 1}.xml" ContentType="application/vnd.openxmlformats-officedocument.presentationml.notesSlide+xml"/>` : ''}`).join('')
        + '</Types>',
    },
    { name: '_rels/.rels', text: ROOT_RELS },
    {
      name: 'ppt/presentation.xml',
      text: `${XML_HEAD}<p:presentation ${NS} saveSubsetFonts="1"><p:sldMasterIdLst><p:sldMasterId id="2147483648" r:id="rId1"/></p:sldMasterIdLst>${anyNotes ? `<p:notesMasterIdLst><p:notesMasterId r:id="rId${slides.length + 3}"/></p:notesMasterIdLst>` : ''}<p:sldIdLst>${slides.map((_, i) => `<p:sldId id="${256 + i}" r:id="rId${i + 3}"/>`).join('')}</p:sldIdLst><p:sldSz cx="${cx}" cy="${cy}"/><p:notesSz cx="${cy}" cy="${cx}"/><p:defaultTextStyle><a:defPPr><a:defRPr lang="en-US"/></a:defPPr>${LEVELS}</p:defaultTextStyle></p:presentation>`,
    },
    {
      name: 'ppt/_rels/presentation.xml.rels',
      text: `${XML_HEAD}<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="${REL}/slideMaster" Target="slideMasters/slideMaster1.xml"/><Relationship Id="rId2" Type="${REL}/theme" Target="theme/theme1.xml"/>${slideRels}${notesRel}</Relationships>`,
    },
    { name: 'ppt/theme/theme1.xml', text: THEME },
    { name: 'ppt/slideMasters/slideMaster1.xml', text: MASTER },
    { name: 'ppt/slideMasters/_rels/slideMaster1.xml.rels', text: MASTER_RELS },
    { name: 'ppt/slideLayouts/slideLayout1.xml', text: LAYOUT },
    { name: 'ppt/slideLayouts/_rels/slideLayout1.xml.rels', text: LAYOUT_RELS },
  )
  if (anyNotes) {
    files.push(
      { name: 'ppt/notesMasters/notesMaster1.xml', text: NOTES_MASTER },
      { name: 'ppt/notesMasters/_rels/notesMaster1.xml.rels', text: NOTES_MASTER_RELS },
      { name: 'ppt/theme/theme2.xml', text: THEME },
    )
  }
  files.push(...media.parts())
  return writeZip(files, 'application/vnd.openxmlformats-officedocument.presentationml.presentation')
}
