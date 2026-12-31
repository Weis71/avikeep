// deck/textDom.ts — a text body ↔ the editable DOM the in-place editor uses.
//
// Typing happens in a contentEditable laid out exactly like the renderer's
// TextView (same paragraph and run styles), so the caret sits on the text the
// slide shows. The DOM is only a working surface: after every change it is
// read back into plain runs (text + known style properties) and the model is
// never HTML. Nothing here uses innerHTML; text goes in through textContent.

import type { Bullet, Paragraph, Run, TextBody } from '../../../../utils/workspace/slides/model'
import { sanitizeTextBody } from '../../../../utils/workspace/slides/model'
import { bulletStyle, fontStack, paragraphNumbers, paragraphStyle, runStyle } from './render'

/** Paragraph properties kept on the paragraph's element (everything but runs). */
type ParaProps = Omit<Paragraph, 'runs'>
/** Run properties kept on a run's element (everything but text). */
type RunProps = Omit<Run, 'text'>

const BULLET_CSS_ID = 'avikeep-text-editor-css'

/** The bullet of a paragraph is drawn by CSS, so a new line made by Enter gets it too. */
export function ensureEditorCss(): void {
  if (document.getElementById(BULLET_CSS_ID)) return
  const style = document.createElement('style')
  style.id = BULLET_CSS_ID
  style.textContent = '.avikeep-te [data-bullet]::before{content:attr(data-bullet);display:inline-block;text-indent:0;min-width:var(--b-hang,0);padding-right:var(--b-pad,0);font-size:var(--b-size);color:var(--b-color);font-family:var(--b-font);}'
  document.head.appendChild(style)
}

function setStyles(el: HTMLElement, css: Record<string, unknown>) {
  for (const [k, v] of Object.entries(css)) {
    if (v === undefined || v === null || v === '') continue
    ;(el.style as unknown as Record<string, string>)[k] = String(v)
  }
}

const runPropsOf = (r: Run): RunProps => { const { text: _t, ...rest } = r; return rest }
const paraPropsOf = (p: Paragraph): ParaProps => { const { runs: _r, ...rest } = p; return rest }

/** Styles a paragraph element from its properties (and its bullet, if any). */
export function decorateParagraph(div: HTMLElement, p: Paragraph, pxPerPt: number, scale: number, lineReduction: number, number?: number) {
  div.removeAttribute('style')
  const lead = p.runs.find((r) => r.text.trim()) ?? p.runs[0]
  // Text typed straight into the line (a new box, an emptied line) inherits
  // the look of the run it will become.
  if (lead) {
    const rs = runStyle(lead, pxPerPt, scale)
    setStyles(div, { fontFamily: rs.fontFamily, color: rs.color, fontWeight: rs.fontWeight, fontStyle: rs.fontStyle })
  }
  setStyles(div, paragraphStyle(p, pxPerPt, scale, lineReduction) as Record<string, unknown>)
  div.dataset.p = JSON.stringify(paraPropsOf(p))
  div.dataset.r = JSON.stringify(lead ? runPropsOf(lead) : (p.endSize ? { size: p.endSize } : {}))
  const b = bulletStyle(p, pxPerPt, scale, number)
  if (b) {
    div.dataset.bullet = b.label
    div.style.setProperty('--b-hang', String(b.style.minWidth ?? '0px'))
    div.style.setProperty('--b-pad', String(b.style.paddingRight ?? '0px'))
    div.style.setProperty('--b-size', String(b.style.fontSize))
    div.style.setProperty('--b-color', String(b.style.color))
    div.style.setProperty('--b-font', String(b.style.fontFamily))
  } else {
    delete div.dataset.bullet
  }
}

function runElement(r: Run, pxPerPt: number, scale: number): HTMLElement {
  const span = document.createElement('span')
  setStyles(span, runStyle(r, pxPerPt, scale) as Record<string, unknown>)
  // What CSS cannot carry exactly (a link, the precise baseline shift).
  const extra: RunProps = {}
  if (r.link) extra.link = r.link
  if (r.baseline) extra.baseline = r.baseline
  if (Object.keys(extra).length) span.dataset.r = JSON.stringify(extra)
  span.textContent = r.text
  return span
}

/** Fills `root` with editable paragraphs for `body`. */
export function buildDom(root: HTMLElement, body: TextBody, pxPerPt: number): void {
  root.textContent = ''
  const scale = body.fontScale ?? 1
  const numbers = paragraphNumbers(body.paragraphs)
  body.paragraphs.forEach((p, i) => {
    const div = document.createElement('div')
    decorateParagraph(div, p, pxPerPt, scale, body.lineReduction ?? 0, numbers[i])
    let any = false
    for (const r of p.runs) {
      if (r.text === '\n') { div.appendChild(document.createElement('br')); continue }
      if (!r.text) continue
      div.appendChild(runElement(r, pxPerPt, scale))
      any = true
    }
    // An empty line needs a placeholder to have a caret position.
    if (!any || div.lastChild?.nodeName === 'BR') div.appendChild(document.createElement('br'))
    root.appendChild(div)
  })
}

/** Re-labels numbered paragraphs after lines were added or removed. */
export function renumber(root: HTMLElement): void {
  const paras = paragraphElements(root).map((div) => ({ div, p: readParaProps(div) }))
  const numbers = paragraphNumbers(paras.map(({ p, div }) => ({ ...p, runs: div.textContent?.trim() ? [{ text: 'x' }] : [] })))
  paras.forEach(({ div, p }, i) => {
    if (p.bullet?.kind === 'number' && numbers[i] !== undefined) {
      const label = bulletLabel(p.bullet, numbers[i] as number)
      if (div.dataset.bullet !== label) div.dataset.bullet = label
    }
  })
}

function bulletLabel(b: Bullet, n: number): string {
  if (b.kind === 'char') return b.char
  // Same labels as the renderer (kept in one place there).
  return bulletStyle({ runs: [], bullet: b }, 1, 1, n)?.label ?? String(n)
}

export function paragraphElements(root: HTMLElement): HTMLElement[] {
  return Array.from(root.children).filter((c): c is HTMLElement => c instanceof HTMLElement && (c.tagName === 'DIV' || c.tagName === 'P'))
}

function readJson<T>(s: string | undefined): T | null {
  if (!s) return null
  try { const v = JSON.parse(s) as unknown; return v && typeof v === 'object' ? v as T : null } catch { return null }
}

export function readParaProps(div: HTMLElement): ParaProps {
  return readJson<ParaProps>(div.dataset.p) ?? {}
}

// ── DOM → runs ───────────────────────────────────────────────────────────────

function cssColor(v: string): { hex: string; a: number } | null {
  const m = /^rgba?\(\s*(\d+(?:\.\d+)?)\s*,\s*(\d+(?:\.\d+)?)\s*,\s*(\d+(?:\.\d+)?)\s*(?:,\s*(\d*\.?\d+)\s*)?\)$/.exec(v.trim())
  if (m) {
    const h = (n: string) => Math.max(0, Math.min(255, Math.round(Number(n)))).toString(16).padStart(2, '0')
    return { hex: `#${h(m[1])}${h(m[2])}${h(m[3])}`, a: m[4] !== undefined ? Number(m[4]) : 1 }
  }
  const hx = /^#([0-9a-f]{6})$/i.exec(v.trim())
  return hx ? { hex: `#${hx[1].toLowerCase()}`, a: 1 } : null
}

/** The first family of a CSS font-family list, unquoted. */
function firstFamily(v: string): string {
  return (v.split(',')[0] ?? '').trim().replace(/^["']|["']$/g, '')
}

const KEYWORD_PX: Record<string, number> = { 'xx-small': 9, 'x-small': 10, small: 13, medium: 16, large: 18, 'x-large': 24, 'xx-large': 32, 'xxx-large': 48 }

function applyElementStyle(el: HTMLElement, run: Run, pxPerPt: number, scale: number) {
  const extra = readJson<RunProps>(el.dataset.r)
  if (extra) Object.assign(run, extra)
  const st = el.style
  if (st.fontFamily) { const f = firstFamily(st.fontFamily); if (f) run.font = f }
  if (st.fontSize) {
    const px = st.fontSize.endsWith('px') ? parseFloat(st.fontSize) : KEYWORD_PX[st.fontSize]
    // The renderer draws a raised/lowered run at 0.7 of its size on that same element.
    const shifted = st.verticalAlign === 'super' || st.verticalAlign === 'sub' ? 0.7 : 1
    if (px > 0) run.size = Math.round((px / pxPerPt / scale / shifted) * 10) / 10
  }
  if (st.color) { const c = cssColor(st.color); if (c) { run.color = c.hex; run.alpha = c.a < 1 ? c.a : undefined } }
  if (st.fontWeight) run.bold = st.fontWeight === 'bold' || Number(st.fontWeight) >= 600 ? true : undefined
  if (st.fontStyle) run.italic = st.fontStyle === 'italic' ? true : undefined
  const deco = st.textDecorationLine || st.textDecoration
  if (deco) {
    run.underline = deco.includes('underline') ? true : undefined
    run.strike = deco.includes('line-through') ? true : undefined
  }
  if (st.verticalAlign) {
    if (st.verticalAlign === 'super') run.baseline = run.baseline && run.baseline > 0 ? run.baseline : 30
    else if (st.verticalAlign === 'sub') run.baseline = run.baseline && run.baseline < 0 ? run.baseline : -25
    else run.baseline = undefined
  }
  if (st.letterSpacing) { const px = parseFloat(st.letterSpacing); run.spacing = Number.isFinite(px) && px ? Math.round((px / pxPerPt) * 10) / 10 : undefined }
  if (st.textTransform) run.caps = st.textTransform === 'uppercase' ? true : undefined
  if (st.backgroundColor) { const c = cssColor(st.backgroundColor); run.highlight = c && c.a > 0 ? c.hex : undefined }
  switch (el.tagName) {
    case 'B': case 'STRONG': run.bold = true; break
    case 'I': case 'EM': run.italic = true; break
    case 'U': run.underline = true; break
    case 'S': case 'STRIKE': case 'DEL': run.strike = true; break
    case 'SUP': run.baseline = 30; break
    case 'SUB': run.baseline = -25; break
    case 'FONT': {
      const c = el.getAttribute('color'); const cc = c ? cssColor(c) : null
      if (cc) run.color = cc.hex
      const face = el.getAttribute('face'); if (face) run.font = firstFamily(face)
      break
    }
  }
}

const sameStyle = (a: Run, b: Run) => JSON.stringify(runPropsOf(a)) === JSON.stringify(runPropsOf(b))
const clean = (r: Run): Run => { for (const k of Object.keys(r) as (keyof Run)[]) if (r[k] === undefined) delete r[k]; return r }

function readRuns(div: HTMLElement, base: Run, pxPerPt: number, scale: number): Run[] {
  const runs: Run[] = []
  const push = (r: Run) => {
    const last = runs[runs.length - 1]
    if (last && last.text !== '\n' && r.text !== '\n' && sameStyle(last, r)) last.text += r.text
    else runs.push(clean(r))
  }
  const styleAt = (node: Node): Run => {
    const chain: HTMLElement[] = []
    for (let el = node.parentElement; el && el !== div; el = el.parentElement) chain.unshift(el)
    const run: Run = { ...base, text: '' }
    for (const el of chain) applyElementStyle(el, run, pxPerPt, scale)
    return run
  }
  const walk = (node: Node) => {
    for (const child of Array.from(node.childNodes)) {
      if (child.nodeType === Node.TEXT_NODE) {
        const text = (child.nodeValue ?? '').replace(/​/g, '')
        if (text) push({ ...styleAt(child), text })
      } else if (child instanceof HTMLElement) {
        if (child.tagName === 'BR') {
          // The browser's placeholder at the end of a line is not a line break.
          if (isTrailing(child, div)) continue
          push({ ...styleAt(child), text: '\n' })
        } else {
          walk(child)
        }
      }
    }
  }
  walk(div)
  return runs
}

function isTrailing(br: HTMLElement, div: HTMLElement): boolean {
  // Nothing but empty text after it, up to the end of the paragraph.
  let n: Node | null = br
  while (n && n !== div) {
    let s = n.nextSibling
    while (s) {
      if (s.nodeType === Node.TEXT_NODE ? (s.nodeValue ?? '').replace(/​/g, '') : true) return false
      s = s.nextSibling
    }
    n = n.parentNode
  }
  return true
}

/**
 * Reads the editable DOM back into a text body. `base` supplies what the DOM
 * does not hold (insets, anchor, autofit), and the result goes through the
 * same sanitizer as a stored deck.
 */
export function readDom(root: HTMLElement, base: TextBody, pxPerPt: number): TextBody {
  const scale = base.fontScale ?? 1
  const first = base.paragraphs[0]
  const firstProps: ParaProps = first ? paraPropsOf(first) : {}
  const firstRun: Run = { text: '', ...(first?.runs[0] ? runPropsOf(first.runs[0]) : {}) }
  const paragraphs: Paragraph[] = []

  const readBlock = (div: HTMLElement | null, nodes: Node[]) => {
    const props = div ? readParaProps(div) : firstProps
    const baseRun: Run = { text: '', ...(div ? readJson<RunProps>(div.dataset.r) ?? {} : runPropsOf(firstRun)) }
    let runs: Run[]
    if (div) runs = readRuns(div, baseRun, pxPerPt, scale)
    else {
      const holder = document.createElement('div')
      for (const n of nodes) holder.appendChild(n.cloneNode(true))
      runs = readRuns(holder, baseRun, pxPerPt, scale)
    }
    const align = div?.style.textAlign
    const p: Paragraph = { ...props, runs }
    if (align === 'center' || align === 'right' || align === 'justify' || align === 'left') p.align = align === 'left' ? undefined : align
    if (!runs.some((r) => r.text)) {
      // Keep the style an empty line will be typed in.
      const inner = div?.querySelector('span') as HTMLElement | null
      const style: Run = { ...baseRun, text: '' }
      if (inner) applyElementStyle(inner, style, pxPerPt, scale)
      p.runs = [clean(style)]
    }
    paragraphs.push(p)
  }

  let loose: Node[] = []
  for (const n of Array.from(root.childNodes)) {
    if (n instanceof HTMLElement && (n.tagName === 'DIV' || n.tagName === 'P')) {
      if (loose.length) { readBlock(null, loose); loose = [] }
      readBlock(n, [])
    } else {
      loose.push(n)
    }
  }
  if (loose.length && loose.some((n) => (n.textContent ?? '').length)) readBlock(null, loose)
  if (!paragraphs.length) paragraphs.push({ ...firstProps, runs: [clean({ ...firstRun })] })

  return sanitizeTextBody({ ...base, paragraphs }) ?? { ...base, paragraphs: [{ runs: [] }] }
}

/** For the toolbar: the font a run is drawn in, as CSS. */
export const cssFont = fontStack
