// workspace/officeImport.ts — an Office file as a document of this app.
//
// For a file somebody imports, and for a document that comes back from the
// Office editor to end-to-end encryption. It is no general Office importer: it
// keeps what this app's own editors can show, and there is much they cannot,
// such as comments, charts or a second sheet. So whatever is not kept is
// counted (ImportResult.dropped), and people are told before they decide.

import type {
  DocumentBody, PresentationBody, SpreadsheetBody,
} from './localProvider'
import {
  SHEET_DEFAULT_COLS, SHEET_DEFAULT_ROWS, newSlideId, MAX_IMAGE_DIMENSION,
} from './localProvider'
import { decodeText } from '../decodeText'
import { counted } from './dropped'
import type { Dropped } from './dropped'
import { SHEET_MOST_COLS, SHEET_MOST_ROWS, canCalculate, cellKey } from './formula'
import type { DocumentModel } from './provider'
import type { OfficeFormat } from './office'
import { importPptxParts } from './slides/importPptx'
import { shrinkPicture } from './slides/images'
import { workbookSheets } from './readWorkbook'
import { readZipEntries } from './zip'

const dec = new TextDecoder()

// ── Shared XML helpers ───────────────────────────────────────────────────────

function parseXml(bytes: Uint8Array | undefined): Document | null {
  if (!bytes) return null
  const doc = new DOMParser().parseFromString(dec.decode(bytes), 'application/xml')
  return doc.querySelector('parsererror') ? null : doc
}

/**
 * Namespace-agnostic child lookup.
 *
 * OOXML from different producers binds the same namespaces to different
 * prefixes, so matching on `w:p` is a bug waiting for the first file another
 * tool wrote. localName ignores the prefix entirely.
 */
function children(node: Element, localName: string): Element[] {
  return Array.from(node.children).filter((el) => el.localName === localName)
}

function descendants(root: Element | Document, localName: string): Element[] {
  return Array.from(root.getElementsByTagName('*')).filter((el) => el.localName === localName)
}

function attr(el: Element | null | undefined, localName: string): string | null {
  if (!el) return null
  for (const a of Array.from(el.attributes)) {
    if (a.localName === localName) return a.value
  }
  return null
}

const htmlEscape = (s: string) =>
  s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')

/**
 * Escaping for a value going inside a double-quoted attribute.
 *
 * `htmlEscape` is for text nodes and leaves `"` alone, which is fine there and
 * wrong here: alt text comes from the source file's `descr`, so a crafted
 * .docx could close the attribute and start writing markup of its own. The
 * load-path sanitizer would clean up after it, but emitting broken HTML and
 * relying on a later pass to contain it is not a thing to do on purpose.
 */
const attrEscape = (s: string) => htmlEscape(s).replace(/"/g, '&quot;')

// ── Pictures ─────────────────────────────────────────────────────────────────
//
// Images travel INLINE, as base64 `data:` URIs inside the document model.
//
// That is a deliberate choice over uploading them as separate blobs. The model
// is sealed as one AES-GCM payload, so an inline image is encrypted by exactly
// the same operation that encrypts the text — no second key to manage, no
// second object whose lifetime has to be kept in step with the document, and
// nothing to leak if a blob endpoint is ever mis-scoped. It also means a
// picture cannot phone home: there is no URL to fetch. The cost is ~33% base64
// overhead, which is what the byte budgets below exist to bound.

/** OOXML measures in English Metric Units: 914400 per inch, 96 px per inch. */
const EMU_PER_PX = 9525

/** Per-image and per-document ceilings on DECODED bytes. */
const MAX_IMAGE_BYTES = 4 * 1024 * 1024
const MAX_TOTAL_IMAGE_BYTES = 12 * 1024 * 1024

/**
 * Identified from magic bytes, not the file extension.
 *
 * The extension inside the archive is whatever the authoring tool wrote; the
 * bytes are what the browser will actually try to decode. Sniffing also means
 * a part named .png that is really an EMF is rejected rather than emitted as a
 * broken `data:image/png`. Returns null for anything not renderable as a raster
 * image in an <img> — EMF/WMF (vector, Windows-only), TIFF, and SVG.
 */
function sniffImageMime(b: Uint8Array): string | null {
  const at = (i: number) => (i < b.length ? b[i] : -1)
  if (at(0) === 0x89 && at(1) === 0x50 && at(2) === 0x4e && at(3) === 0x47) return 'image/png'
  if (at(0) === 0xff && at(1) === 0xd8 && at(2) === 0xff) return 'image/jpeg'
  if (at(0) === 0x47 && at(1) === 0x49 && at(2) === 0x46 && at(3) === 0x38) return 'image/gif'
  if (at(0) === 0x52 && at(1) === 0x49 && at(2) === 0x46 && at(3) === 0x46
    && at(8) === 0x57 && at(9) === 0x45 && at(10) === 0x42 && at(11) === 0x50) return 'image/webp'
  if (at(0) === 0x42 && at(1) === 0x4d) return 'image/bmp'
  return null
}

/** Chunked so a multi-megabyte image cannot blow the argument limit. */
function toBase64(bytes: Uint8Array): string {
  const CHUNK = 0x8000
  let s = ''
  for (let i = 0; i < bytes.length; i += CHUNK) {
    s += String.fromCharCode(...bytes.subarray(i, i + CHUNK))
  }
  return btoa(s)
}

/** Resolves a relationship Target against the owning part's directory. */
function resolvePartPath(baseDir: string, target: string): string {
  if (target.startsWith('/')) return target.slice(1)
  const segs = baseDir ? baseDir.split('/').filter(Boolean) : []
  for (const seg of target.split('/')) {
    if (!seg || seg === '.') continue
    if (seg === '..') segs.pop()
    else segs.push(seg)
  }
  return segs.join('/')
}

/**
 * rId → part path, for the part that owns `ownerPath`.
 *
 * External relationships are skipped on purpose: TargetMode="External" means
 * the picture lives at a URL, and importing it would either fetch on open
 * (leaking the reader's IP to that host) or store a src the sanitizer rejects.
 * Either way it cannot be kept, so it is counted as dropped instead.
 */
function readRels(parts: Map<string, Uint8Array>, ownerPath: string): Map<string, string> {
  const cut = ownerPath.lastIndexOf('/')
  const dir = cut < 0 ? '' : ownerPath.slice(0, cut)
  const file = cut < 0 ? ownerPath : ownerPath.slice(cut + 1)
  const xml = parseXml(parts.get(`${dir}/_rels/${file}.rels`))
  const map = new Map<string, string>()
  if (!xml) return map
  for (const rel of descendants(xml, 'Relationship')) {
    const id = attr(rel, 'Id')
    const target = attr(rel, 'Target')
    if (!id || !target) continue
    if ((attr(rel, 'TargetMode') ?? '').toLowerCase() === 'external') continue
    map.set(id, resolvePartPath(dir, target))
  }
  return map
}

export interface LoadedImage {
  src: string
  mime: string
}

/**
 * Tracks what was kept and what had to go, so the caller can report honestly
 * instead of guessing from the element count.
 */
interface MediaContext {
  parts: Map<string, Uint8Array>
  rels: Map<string, string>
  usedBytes: number
  unsupported: number
  tooLarge: number
  missing: number
  /** Same bytes referenced twice (common in decks) reuse one data URI. */
  cache: Map<string, LoadedImage | null>
}

function newMediaContext(parts: Map<string, Uint8Array>, rels: Map<string, string>): MediaContext {
  return { parts, rels, usedBytes: 0, unsupported: 0, tooLarge: 0, missing: 0, cache: new Map() }
}

/** Resolves an r:embed/r:id into an inline image, or null with a reason counted. */
function loadImage(ctx: MediaContext, relId: string | null): LoadedImage | null {
  if (!relId) { ctx.missing += 1; return null }
  const path = ctx.rels.get(relId)
  if (!path) { ctx.missing += 1; return null }
  const cached = ctx.cache.get(path)
  if (cached !== undefined) return cached

  const bytes = ctx.parts.get(path)
  let result: LoadedImage | null = null
  if (!bytes) {
    ctx.missing += 1
  } else if (bytes.length > MAX_IMAGE_BYTES) {
    ctx.tooLarge += 1
  } else if (ctx.usedBytes + bytes.length > MAX_TOTAL_IMAGE_BYTES) {
    ctx.tooLarge += 1
  } else {
    const mime = sniffImageMime(bytes)
    if (!mime) {
      ctx.unsupported += 1
    } else {
      ctx.usedBytes += bytes.length
      result = { src: `data:${mime};base64,${toBase64(bytes)}`, mime }
    }
  }
  ctx.cache.set(path, result)
  return result
}

/** EMU pair → integer CSS pixels, clamped to something a layout can hold. */
function emuToPx(cx: string | null, cy: string | null): { width: number; height: number } | null {
  const w = Number(cx)
  const h = Number(cy)
  if (!Number.isFinite(w) || !Number.isFinite(h) || w <= 0 || h <= 0) return null
  return {
    width: Math.max(1, Math.min(Math.round(w / EMU_PER_PX), MAX_IMAGE_DIMENSION)),
    height: Math.max(1, Math.min(Math.round(h / EMU_PER_PX), MAX_IMAGE_DIMENSION)),
  }
}

/** Pictures that could not be kept, for ImportResult.dropped. */
const mediaDropped = (ctx: MediaContext): Dropped[] => counted({
  picture: ctx.unsupported, largePicture: ctx.tooLarge, linkedPicture: ctx.missing,
})

/** What the import could not represent, so the UI can say so out loud. */
export interface ImportResult {
  model: DocumentModel
  dropped: Dropped[]
}

// ── DOCX → DocumentBody ──────────────────────────────────────────────────────

/** Maps a w:pStyle value onto the block we can render. */
function blockForStyle(style: string | null): 'p' | 'h1' | 'h2' | 'h3' | 'blockquote' | 'pre' {
  const s = (style ?? '').toLowerCase().replace(/[\s_-]/g, '')
  if (s === 'heading1' || s === 'title') return 'h1'
  if (s === 'heading2' || s === 'subtitle') return 'h2'
  if (s === 'heading3') return 'h3'
  if (s === 'quote' || s === 'intensequote') return 'blockquote'
  if (s === 'code' || s === 'sourcecode' || s === 'htmlpreformatted') return 'pre'
  return 'p'
}

/**
 * A picture inside a run, as inline HTML.
 *
 * Handles both shapes a .docx can use: the modern DrawingML `w:drawing`
 * (whether `wp:inline` or a floating `wp:anchor` — both carry `wp:extent`), and
 * the legacy VML `w:pict`, which Word still emits for older content and whose
 * size lives in a CSS-ish `style` attribute rather than in EMUs.
 *
 * Emitted where the run sits, so a picture between two paragraphs lands between
 * those paragraphs instead of being collected at the end.
 */
function pictureHtml(el: Element, ctx: MediaContext): string {
  const isVml = el.localName === 'pict'
  // DrawingML references the part with r:embed; VML's v:imagedata uses r:id.
  const blip = descendants(el, 'blip')[0]
  const relId = isVml
    ? attr(descendants(el, 'imagedata')[0], 'id')
    : attr(blip, 'embed')

  const img = loadImage(ctx, relId)
  if (!img) return ''

  let size = emuToPx(
    attr(descendants(el, 'extent')[0], 'cx'),
    attr(descendants(el, 'extent')[0], 'cy'),
  )
  if (!size && isVml) {
    // style="width:120pt;height:80pt" — points, 96/72 px per point.
    const style = attr(descendants(el, 'shape')[0], 'style') ?? ''
    const pt = (name: string) => {
      const m = new RegExp(`${name}\\s*:\\s*([0-9.]+)pt`, 'i').exec(style)
      return m ? Number(m[1]) * (96 / 72) : NaN
    }
    const w = pt('width')
    const h = pt('height')
    if (Number.isFinite(w) && Number.isFinite(h) && w > 0 && h > 0) {
      size = {
        width: Math.min(Math.round(w), MAX_IMAGE_DIMENSION),
        height: Math.min(Math.round(h), MAX_IMAGE_DIMENSION),
      }
    }
  }

  // Alt text from the drawing's non-visual properties, when the author set one.
  const docPr = descendants(el, 'docPr')[0] ?? descendants(el, 'cNvPr')[0]
  const alt = attr(docPr, 'descr') || attr(docPr, 'name') || ''

  const dims = size ? ` width="${size.width}" height="${size.height}"` : ''
  return `<img src="${img.src}"${dims} alt="${attrEscape(alt)}">`
}

function runHtml(run: Element, ctx: MediaContext): string {
  const rPr = children(run, 'rPr')[0]
  // Escaped piecewise, with breaks emitted as they are met.
  //
  // This used to mark a <w:br> by appending the literal characters "BR" to the
  // text and splitting on them afterwards. An in-band sentinel cannot work
  // here: document text is arbitrary, so every real "BR" was deleted and
  // replaced by a line break — "BRAVO" imported as a break followed by "AVO".
  // Corrupting text is worse than losing formatting, and this path also runs
  // on Return to E2EE, where the DOCX is the only copy of the user's edits.
  const parts: string[] = []
  let text = ''
  for (const child of Array.from(run.children)) {
    if (child.localName === 't') text += child.textContent ?? ''
    else if (child.localName === 'tab') text += ' '
    else if (child.localName === 'br') {
      parts.push(htmlEscape(text), '<br>')
      text = ''
    } else if (child.localName === 'drawing' || child.localName === 'pict') {
      // Flush pending text first so the picture keeps its position relative to
      // the words around it.
      parts.push(htmlEscape(text))
      text = ''
      parts.push(pictureHtml(child, ctx))
    }
  }
  parts.push(htmlEscape(text))

  let html = parts.join('')
  if (!html) return ''
  if (!rPr) return html
  // Innermost first so the nesting reads b > i > u > s from the outside in,
  // matching what the editor's own serializer produces.
  if (children(rPr, 'strike').length) html = `<s>${html}</s>`
  if (children(rPr, 'u').length) html = `<u>${html}</u>`
  if (children(rPr, 'i').length) html = `<em>${html}</em>`
  if (children(rPr, 'b').length) html = `<strong>${html}</strong>`
  return html
}

function importDocx(parts: Map<string, Uint8Array>): ImportResult {
  const xml = parseXml(parts.get('word/document.xml'))
  if (!xml) throw new Error('IMPORT_DOCX_UNREADABLE')
  const body = descendants(xml, 'body')[0]
  if (!body) throw new Error('IMPORT_DOCX_UNREADABLE')

  const dropped = counted({ table: children(body, 'tbl').length })
  // Pictures are imported now, so nothing is reported here up front — only what
  // `loadImage` actually had to refuse gets added, after the walk.
  const media = newMediaContext(parts, readRels(parts, 'word/document.xml'))

  const out: string[] = []
  let listOpen = false
  const closeList = () => { if (listOpen) { out.push('</ul>'); listOpen = false } }

  for (const p of children(body, 'p')) {
    const pPr = children(p, 'pPr')[0]
    const style = attr(children(pPr ?? p, 'pStyle')[0], 'val')
    const isList = !!pPr && children(pPr, 'numPr').length > 0

    // A hyperlink wraps its runs, so collect runs from both levels or the link
    // text disappears entirely.
    const runs: Element[] = []
    for (const child of Array.from(p.children)) {
      if (child.localName === 'r') runs.push(child)
      else if (child.localName === 'hyperlink') runs.push(...children(child, 'r'))
    }
    const inner = runs.map((r) => runHtml(r, media)).join('')
    if (!inner.trim()) {
      // Preserve deliberate blank lines, but never as an open list item.
      closeList()
      out.push('<p><br></p>')
      continue
    }

    if (isList) {
      if (!listOpen) { out.push('<ul>'); listOpen = true }
      out.push(`<li>${inner}</li>`)
      continue
    }
    closeList()
    const block = blockForStyle(style)
    // Alignment is part of how the document LOOKS, and dropping it was a real
    // fidelity loss: a centred title or right-aligned caption came back
    // left-aligned. `w:jc val="both"` is Word's name for justified.
    const jc = attr(children(pPr ?? p, 'jc')[0], 'val')
    const align = jc === 'center' ? 'center'
      : jc === 'right' ? 'right'
        : jc === 'both' || jc === 'distribute' ? 'justify'
          : null
    const styleAttr = align ? ` style="text-align:${align}"` : ''
    out.push(block === 'pre'
      ? `<pre${styleAttr}>${inner}</pre>`
      : `<${block}${styleAttr}>${inner}</${block}>`)
  }
  closeList()
  dropped.push(...mediaDropped(media))

  const model: DocumentBody = {
    schema: 1,
    kind: 'document',
    html: out.join('') || '<p><br></p>',
  }
  return { model, dropped }
}

// ── XLSX → SpreadsheetBody ───────────────────────────────────────────────────

/**
 * The first sheet one can see. A formula that this app can work out stays one;
 * any other becomes what it last showed, because an error in its place would
 * help nobody. That is counted, like the further sheets.
 */
function importXlsx(parts: Map<string, Uint8Array>): ImportResult {
  const sheets = workbookSheets(parts) ?? []
  const sheet = sheets.find((s) => !s.hidden) ?? sheets[0]
  if (!sheet) throw new Error('IMPORT_XLSX_UNREADABLE')
  const filled: Filled[] = []
  let formula = 0
  for (const cell of sheet.cells()) {
    if (cell.formula && (canCalculate(cell.formula) || !cell.value)) {
      filled.push([cell.row, cell.col, `=${cell.formula}`])
      continue
    }
    if (cell.formula !== undefined) formula += 1
    filled.push([cell.row, cell.col, cell.value.startsWith('=') ? `'${cell.value}` : cell.value])
  }
  return sheetOf(filled, counted({ sheet: sheets.length - 1, formula }))
}

/** RFC 4180 parse. Handles quoted fields, embedded quotes, CRLF and a BOM. */
export function parseCsv(text: string, delimiter = ','): string[][] {
  const src = text.charCodeAt(0) === 0xfeff ? text.slice(1) : text
  const rows: string[][] = []
  let row: string[] = []
  let field = ''
  let quoted = false
  for (let i = 0; i < src.length; i += 1) {
    const ch = src[i]
    if (quoted) {
      if (ch === '"') {
        if (src[i + 1] === '"') { field += '"'; i += 1 } else quoted = false
      } else field += ch
      continue
    }
    if (ch === '"') { quoted = true; continue }
    if (ch === delimiter) { row.push(field); field = ''; continue }
    if (ch === '\r') continue
    if (ch === '\n') { row.push(field); rows.push(row); row = []; field = ''; continue }
    field += ch
  }
  if (field !== '' || row.length) { row.push(field); rows.push(row) }
  return rows
}

/** What separates the fields: Excel writes a semicolon wherever the comma is
 *  the decimal sign, and still calls the file .csv. */
export function delimiterOf(text: string): string {
  const first = text.replace(/"[^"]*"/g, '').split(/\r?\n/).find((line) => line.trim()) ?? ''
  const times = (d: string) => first.split(d).length
  return [',', ';', '\t'].reduce((best, d) => (times(d) > times(best) ? d : best))
}

/** A sheet from a text file. A formula in one stays the text that it is. */
export function sheetOfText(text: string): ImportResult {
  return sheetOf(parseCsv(text, delimiterOf(text)).flatMap((row, r) =>
    row.map((v, c): Filled => [r, c, v.trim().startsWith('=') ? `'${v.trim()}` : v.trim()])))
}

type Filled = [row: number, col: number, value: string]

/** A sheet from its cells. What lies beyond the largest one is counted. */
function sheetOf(filled: Filled[], dropped: Dropped[] = []): ImportResult {
  const cells: Record<string, string> = {}
  let [rows, cols] = [0, 0]
  for (const [r, c, value] of filled) {
    if (!value) continue
    rows = Math.max(rows, r + 1)
    cols = Math.max(cols, c + 1)
    if (r < SHEET_MOST_ROWS && c < SHEET_MOST_COLS) cells[cellKey(r, c)] = value
  }
  const model: SpreadsheetBody = {
    schema: 1,
    kind: 'spreadsheet',
    rows: Math.min(Math.max(SHEET_DEFAULT_ROWS, rows), SHEET_MOST_ROWS),
    cols: Math.min(Math.max(SHEET_DEFAULT_COLS, cols), SHEET_MOST_COLS),
    cells,
  }
  return { model, dropped: [...dropped, ...counted({ row: rows - SHEET_MOST_ROWS, column: cols - SHEET_MOST_COLS })] }
}

// ── PPTX → PresentationBody ──────────────────────────────────────────────────
//
// Delegated to slides/importPptx.ts, which reads a deck the way PowerPoint
// draws it: backgrounds, every shape, master/layout artwork, placeholder
// inheritance, rich text, pictures (stored once per deck), tables, groups and
// SmartArt's saved drawing. The old reader kept only pictures and text boxes,
// which left designed decks as text floating on a blank white slide.

async function importPptx(parts: Map<string, Uint8Array>): Promise<ImportResult> {
  const r = await importPptxParts(parts, { shrink: shrinkPicture })
  const model: PresentationBody = {
    schema: 1,
    kind: 'presentation',
    slides: r.slides.length
      ? r.slides.map((s) => ({
          id: s.id,
          title: s.title,
          body: s.body,
          aspect: s.aspect,
          elements: s.elements,
          ...(s.background ? { background: s.background } : {}),
          ...(s.notes ? { notes: s.notes } : {}),
          ...(s.hidden ? { hidden: true } : {}),
        }))
      : [{ id: newSlideId(), title: '', body: '' }],
    ...(Object.keys(r.media).length ? { media: r.media } : {}),
    slideWidthEmu: r.slideWidthEmu,
  }
  return { model, dropped: r.dropped }
}

// ── Entry point ──────────────────────────────────────────────────────────────

/**
 * Formats this module can read back. Anything absent here must NOT be offered a
 * Return-to-E2EE button: the alternative is deleting the server copy of a
 * document we cannot reconstruct, which is data loss dressed as a privacy win.
 */
export const IMPORTABLE_FORMATS: readonly OfficeFormat[] = ['docx', 'xlsx', 'csv', 'pptx']

export function canImportFormat(format: string): format is OfficeFormat {
  return (IMPORTABLE_FORMATS as readonly string[]).includes(format)
}

/** Parses an exported Office file back into the model its editor understands. */
export async function importOfficeFile(
  format: string,
  data: ArrayBuffer,
): Promise<ImportResult> {
  if (!canImportFormat(format)) throw new Error(`IMPORT_FORMAT_UNSUPPORTED:${format}`)
  if (format === 'csv') return sheetOfText(decodeText(data))
  // Films and embedded files can be huge, and nothing here can show them.
  const parts = await readZipEntries(data, (name) => !/(^|\/)(embeddings|fonts)\/|\.(mp4|m4v|mov|avi|wmv|mpe?g|mkv|webm|mp3|m4a|wav|wma|aac|ogg)$/i.test(name))
  if (format === 'docx') return importDocx(parts)
  if (format === 'xlsx') return importXlsx(parts)
  return importPptx(parts)
}
