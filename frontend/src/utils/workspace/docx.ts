// workspace/docx.ts — build a real .docx in the browser, with no dependencies.
//
// WHY THIS EXISTS
// ───────────────
// Converting a document to collaborative mode is the one moment the client has
// to hand the server an Office file. Until that instant the server has never
// been able to read the document, so it CANNOT produce the .docx itself — only
// the browser holds the plaintext. So the browser has to write OOXML.
//
// WHY NO LIBRARY
// ──────────────
// A .docx is a ZIP of XML parts. The ZIP spec allows compression method 0
// ("stored"), so an archive needs only CRC-32 and the record framing — no
// DEFLATE, no zlib, no dependency. And the HTML we have to translate is not
// arbitrary: `sanitizeDocumentHtml` in localProvider.ts already restricts it to
// a fixed tag allowlist, so the mapping is finite and knowable rather than
// open-ended.
//
// FIDELITY, HONESTLY
// ──────────────────
// This is a one-way boundary crossing, not a round-trip format. It maps the
// sanitized subset (paragraphs, bold/italic/underline/strike, h1–h3, lists,
// blockquote, code) into WordprocessingML. Hyperlink targets are preserved as
// visible text rather than as real relationships, so no information is lost
// even though the link is not clickable. After conversion, Document Server owns
// the file and full Office fidelity applies from then on — this function only
// has to produce a faithful *starting point*.

// ── CRC-32 ───────────────────────────────────────────────────────────────────

const CRC_TABLE = (() => {
  const t = new Uint32Array(256)
  for (let i = 0; i < 256; i += 1) {
    let c = i
    for (let k = 0; k < 8; k += 1) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1
    t[i] = c >>> 0
  }
  return t
})()

function crc32(bytes: Uint8Array): number {
  let c = 0xffffffff
  for (let i = 0; i < bytes.length; i += 1) c = CRC_TABLE[(c ^ bytes[i]) & 0xff] ^ (c >>> 8)
  return (c ^ 0xffffffff) >>> 0
}

// ── Minimal ZIP writer (stored entries only) ─────────────────────────────────

interface ZipEntry {
  name: string
  data: Uint8Array
  crc: number
  offset: number
}

const enc = new TextEncoder()

/**
 * One part of the package: XML as text, or raw bytes for an image.
 *
 * Images have to be BYTES, not text. The writer used to accept only `text` and
 * ran it through TextEncoder, which silently mangles binary — a PNG pushed
 * through UTF-8 encoding is no longer a PNG. That is the reason pictures could
 * not reach Document Server at all.
 */
export interface ZipPart {
  name: string
  text?: string
  bytes?: Uint8Array
}

/**
 * Writes a ZIP archive with every entry STORED (method 0).
 *
 * Uncompressed is a deliberate trade: a document large enough for compression
 * to matter is already past the point where this client-side path is the right
 * tool, and avoiding DEFLATE removes the only reason this file would need a
 * dependency. It costs nothing for images either — PNG and JPEG are already
 * compressed, so DEFLATE would gain almost nothing on the bytes that dominate
 * the package size.
 */
export function writeZip(files: ZipPart[], mime: string): Blob {
  const entries: ZipEntry[] = []
  const chunks: Uint8Array[] = []
  let offset = 0

  const push = (b: Uint8Array) => {
    chunks.push(b)
    offset += b.length
  }

  // DOS timestamp: a fixed value. A real clock here would make the output
  // non-deterministic for no benefit, and leak the local time into the file.
  const dosTime = 0
  const dosDate = (1 << 5) | 1 | ((1980 - 1980) << 9) // 1980-01-01

  for (const f of files) {
    const nameBytes = enc.encode(f.name)
    const data = f.bytes ?? enc.encode(f.text ?? '')
    const crc = crc32(data)
    const start = offset

    const local = new DataView(new ArrayBuffer(30))
    local.setUint32(0, 0x04034b50, true) // local file header signature
    local.setUint16(4, 20, true) // version needed
    local.setUint16(6, 0x0800, true) // flags: UTF-8 names
    local.setUint16(8, 0, true) // method: stored
    local.setUint16(10, dosTime, true)
    local.setUint16(12, dosDate, true)
    local.setUint32(14, crc, true)
    local.setUint32(18, data.length, true) // compressed size
    local.setUint32(22, data.length, true) // uncompressed size
    local.setUint16(26, nameBytes.length, true)
    local.setUint16(28, 0, true) // extra length
    push(new Uint8Array(local.buffer))
    push(nameBytes)
    push(data)

    entries.push({ name: f.name, data, crc, offset: start })
  }

  const cdStart = offset
  for (const e of entries) {
    const nameBytes = enc.encode(e.name)
    const cd = new DataView(new ArrayBuffer(46))
    cd.setUint32(0, 0x02014b50, true) // central directory signature
    cd.setUint16(4, 20, true) // version made by
    cd.setUint16(6, 20, true) // version needed
    cd.setUint16(8, 0x0800, true) // flags: UTF-8
    cd.setUint16(10, 0, true) // method: stored
    cd.setUint16(12, dosTime, true)
    cd.setUint16(14, dosDate, true)
    cd.setUint32(16, e.crc, true)
    cd.setUint32(20, e.data.length, true)
    cd.setUint32(24, e.data.length, true)
    cd.setUint16(28, nameBytes.length, true)
    cd.setUint16(30, 0, true) // extra
    cd.setUint16(32, 0, true) // comment
    cd.setUint16(34, 0, true) // disk number
    cd.setUint16(36, 0, true) // internal attrs
    cd.setUint32(38, 0, true) // external attrs
    cd.setUint32(42, e.offset, true)
    push(new Uint8Array(cd.buffer))
    push(nameBytes)
  }
  const cdSize = offset - cdStart

  const eocd = new DataView(new ArrayBuffer(22))
  eocd.setUint32(0, 0x06054b50, true)
  eocd.setUint16(4, 0, true)
  eocd.setUint16(6, 0, true)
  eocd.setUint16(8, entries.length, true)
  eocd.setUint16(10, entries.length, true)
  eocd.setUint32(12, cdSize, true)
  eocd.setUint32(16, cdStart, true)
  eocd.setUint16(20, 0, true)
  push(new Uint8Array(eocd.buffer))

  return new Blob(chunks as BlobPart[], { type: mime })
}

// ── HTML → WordprocessingML ──────────────────────────────────────────────────

export const xmlEscape = (s: string) => s
  // Characters XML cannot carry at all: with one in it, Office refuses the file.
  // eslint-disable-next-line no-control-regex
  .replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\ufffe\uffff]/g, '')
  .replace(/[\ud800-\udbff](?![\udc00-\udfff])|(?<![\ud800-\udbff])[\udc00-\udfff]/g, '')
  .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;')

// ── Pictures ─────────────────────────────────────────────────────────────────
//
// The model stores pictures as inline `data:` URIs (see officeImport.ts for why).
// Going the other way, each one becomes a real part in the package plus a
// relationship, because that is the only shape Word and Document Server
// understand. Nothing here trusts the URI: it is re-validated and decoded, and
// anything unparseable is skipped rather than written as a broken part.

/** OOXML English Metric Units per CSS pixel (914400 per inch / 96 dpi). */
export const EMU_PER_PX = 9525

const MIME_EXT: Record<string, string> = {
  'image/png': 'png',
  'image/jpeg': 'jpeg',
  'image/gif': 'gif',
  'image/bmp': 'bmp',
  'image/webp': 'webp',
}

export interface MediaPart {
  /** Package-relative path, e.g. "word/media/image1.png". */
  path: string
  /** Relationship id referenced from the document/slide XML. */
  relId: string
  bytes: Uint8Array
  ext: string
}

/** Decodes `data:image/png;base64,…` into bytes. Returns null if malformed. */
export function decodeDataUri(src: string): { bytes: Uint8Array; ext: string } | null {
  const m = /^data:([a-z/+-]+);base64,([A-Za-z0-9+/=]+)$/i.exec(src.trim())
  if (!m) return null
  const ext = MIME_EXT[m[1].toLowerCase()]
  if (!ext) return null
  try {
    const raw = atob(m[2])
    const bytes = new Uint8Array(raw.length)
    for (let i = 0; i < raw.length; i += 1) bytes[i] = raw.charCodeAt(i)
    return bytes.length ? { bytes, ext } : null
  } catch {
    return null
  }
}

/**
 * Collects pictures for one package, assigning stable ids.
 *
 * Identical bytes are emitted ONCE and share a relationship — a deck that
 * repeats a logo on every slide should not carry twelve copies of it into
 * Document Server.
 */
export class MediaCollector {
  private parts: MediaPart[] = []
  private byKey = new Map<string, MediaPart>()

  constructor(private dir: string, private firstRelId: number) {}

  add(src: string): MediaPart | null {
    const decoded = decodeDataUri(src)
    if (!decoded) return null
    // The base64 payload is the identity; same bytes, same part.
    const key = src.trim()
    const existing = this.byKey.get(key)
    if (existing) return existing
    const n = this.parts.length + 1
    const part: MediaPart = {
      path: `${this.dir}/image${n}.${decoded.ext}`,
      relId: `rId${this.firstRelId + this.parts.length}`,
      bytes: decoded.bytes,
      ext: decoded.ext,
    }
    this.parts.push(part)
    this.byKey.set(key, part)
    return part
  }

  all(): MediaPart[] { return this.parts }

  /** Extensions needing a Default entry in [Content_Types].xml. */
  extensions(): string[] { return [...new Set(this.parts.map((p) => p.ext))] }

  zipParts(): ZipPart[] {
    return this.parts.map((p) => ({ name: p.path, bytes: p.bytes }))
  }
}

/** `<Default Extension="png" ContentType="image/png"/>` entries. */
export function imageContentTypeDefaults(exts: string[]): string {
  const mimeFor = (ext: string) =>
    Object.entries(MIME_EXT).find(([, e]) => e === ext)?.[0] ?? 'application/octet-stream'
  return exts.map((e) => `<Default Extension="${e}" ContentType="${mimeFor(e)}"/>`).join('')
}

/** Inline formatting accumulated while descending the tree. */
interface RunStyle {
  b?: boolean
  i?: boolean
  u?: boolean
  strike?: boolean
  mono?: boolean
}

/**
 * CT_RPr is an ordered SEQUENCE, not a bag: rFonts, b, i, strike, u — in that
 * order. ONLYOFFICE's x2t validates the order and rejects the whole package
 * with "the file content does not match the file extension" if it is wrong,
 * which reads like a corrupt-upload problem rather than a schema one. Keep the
 * pushes in schema order; do not reorder for readability.
 */
function runProps(s: RunStyle): string {
  const parts: string[] = []
  if (s.mono) parts.push('<w:rFonts w:ascii="Consolas" w:hAnsi="Consolas"/>')
  if (s.b) parts.push('<w:b/>')
  if (s.i) parts.push('<w:i/>')
  if (s.strike) parts.push('<w:strike/>')
  if (s.u) parts.push('<w:u w:val="single"/>')
  return parts.length ? `<w:rPr>${parts.join('')}</w:rPr>` : ''
}

/** One <w:r> run. xml:space="preserve" so leading/trailing spaces survive. */
const run = (text: string, s: RunStyle) =>
  `<w:r>${runProps(s)}<w:t xml:space="preserve">${xmlEscape(text)}</w:t></w:r>`

type ParaKind = 'body' | 'h1' | 'h2' | 'h3' | 'quote' | 'code' | 'ul' | 'ol'

/** Horizontal alignment, carried across the boundary in both directions. */
export type ParaAlign = 'left' | 'center' | 'right' | 'justify' | null

/** CSS `text-align` → the `w:jc` value Word uses. */
const JC: Record<string, string> = {
  left: 'left', center: 'center', right: 'right', justify: 'both',
}

/**
 * CT_PPr is an ordered SEQUENCE. The order used here is
 * pStyle → numPr → ind → jc, which is the schema's order for these four.
 * Emitting `ind` before `pStyle` is what once made every document containing a
 * blockquote refuse to open, so this is not cosmetic: get it wrong and x2t
 * rejects the whole package as "content does not match the extension".
 */
function paraProps(kind: ParaKind, align: ParaAlign): string {
  const parts: string[] = []
  if (kind === 'h1') parts.push('<w:pStyle w:val="Heading1"/>')
  if (kind === 'h2') parts.push('<w:pStyle w:val="Heading2"/>')
  if (kind === 'h3') parts.push('<w:pStyle w:val="Heading3"/>')
  if (kind === 'quote') parts.push('<w:pStyle w:val="Quote"/>')
  if (kind === 'code') parts.push('<w:pStyle w:val="AvikeepCode"/>')
  // Real list numbering, so Word/Document Server render actual bullets and
  // auto-numbers that continue and re-indent like a native list. numId 1 is the
  // bullet definition and 2 the decimal one — see NUMBERING below.
  if (kind === 'ul') parts.push('<w:pStyle w:val="ListParagraph"/><w:numPr><w:ilvl w:val="0"/><w:numId w:val="1"/></w:numPr>')
  if (kind === 'ol') parts.push('<w:pStyle w:val="ListParagraph"/><w:numPr><w:ilvl w:val="0"/><w:numId w:val="2"/></w:numPr>')
  if (kind === 'quote') parts.push('<w:ind w:left="720"/>')
  if (kind === 'code') parts.push('<w:ind w:left="360"/>')
  if (align && JC[align]) parts.push(`<w:jc w:val="${JC[align]}"/>`)
  return parts.length ? `<w:pPr>${parts.join('')}</w:pPr>` : ''
}

/**
 * Reads alignment back off an element.
 *
 * The model keeps it as an inline `text-align` (the sanitizer permits exactly
 * that one declaration and nothing else — see localProvider), because it is the
 * shape a contentEditable naturally produces and the browser renders without
 * help. Anything unrecognised is treated as no alignment rather than guessed.
 */
export function alignOf(el: Element): ParaAlign {
  const style = el.getAttribute('style') ?? ''
  const m = /text-align\s*:\s*(left|center|right|justify)/i.exec(style)
  return m ? (m[1].toLowerCase() as ParaAlign) : null
}

/**
 * Walks the sanitized HTML and emits paragraphs.
 *
 * Parsed with DOMParser into an INERT document — the same reason
 * sanitizeDocumentHtml does: nothing loads, nothing executes while we inspect
 * it. The input is already sanitized, so this is belt-and-braces rather than
 * the primary control.
 */
export function htmlToWordXml(html: string, media?: MediaCollector): string {
  const doc = new DOMParser().parseFromString(`<body>${html}</body>`, 'text/html')
  const paragraphs: string[] = []

  // Runs for the paragraph currently being built.
  let current: string[] = []
  let currentKind: ParaKind = 'body'
  let currentAlign: ParaAlign = null
  let drawingId = 1

  const flush = () => {
    if (current.length === 0) return
    paragraphs.push(`<w:p>${paraProps(currentKind, currentAlign)}${current.join('')}</w:p>`)
    current = []
    currentKind = 'body'
    currentAlign = null
  }

  /** An <img> as a real inline DrawingML picture. */
  const picture = (el: Element): string => {
    const src = el.getAttribute('src') ?? ''
    const part = media?.add(src)
    if (!part) return ''
    // Fall back to a readable default rather than zero, which Word renders as
    // an invisible frame.
    const w = Number(el.getAttribute('width')) || 320
    const h = Number(el.getAttribute('height')) || 240
    const cx = Math.max(1, Math.round(w * EMU_PER_PX))
    const cy = Math.max(1, Math.round(h * EMU_PER_PX))
    const id = drawingId
    drawingId += 1
    const alt = xmlEscape(el.getAttribute('alt') ?? '')
    const name = `Picture ${id}`
    return `<w:r><w:drawing><wp:inline distT="0" distB="0" distL="0" distR="0">`
      + `<wp:extent cx="${cx}" cy="${cy}"/>`
      + `<wp:effectExtent l="0" t="0" r="0" b="0"/>`
      + `<wp:docPr id="${id}" name="${name}" descr="${alt}"/>`
      + `<wp:cNvGraphicFramePr><a:graphicFrameLocks xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" noChangeAspect="1"/></wp:cNvGraphicFramePr>`
      + `<a:graphic xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main">`
      + `<a:graphicData uri="http://schemas.openxmlformats.org/drawingml/2006/picture">`
      + `<pic:pic xmlns:pic="http://schemas.openxmlformats.org/drawingml/2006/picture">`
      + `<pic:nvPicPr><pic:cNvPr id="${id}" name="${name}" descr="${alt}"/><pic:cNvPicPr/></pic:nvPicPr>`
      + `<pic:blipFill><a:blip r:embed="${part.relId}"/><a:stretch><a:fillRect/></a:stretch></pic:blipFill>`
      + `<pic:spPr><a:xfrm><a:off x="0" y="0"/><a:ext cx="${cx}" cy="${cy}"/></a:xfrm>`
      + `<a:prstGeom prst="rect"><a:avLst/></a:prstGeom></pic:spPr>`
      + `</pic:pic></a:graphicData></a:graphic></wp:inline></w:drawing></w:r>`
  }

  const walkInline = (node: Node, style: RunStyle) => {
    if (node.nodeType === Node.TEXT_NODE) {
      const t = node.textContent ?? ''
      if (t) current.push(run(t, style))
      return
    }
    if (node.nodeType !== Node.ELEMENT_NODE) return
    const el = node as Element
    const tag = el.tagName.toUpperCase()

    if (tag === 'BR') {
      current.push('<w:r><w:br/></w:r>')
      return
    }
    if (tag === 'IMG') {
      current.push(picture(el))
      return
    }
    const next: RunStyle = { ...style }
    if (tag === 'B' || tag === 'STRONG') next.b = true
    if (tag === 'I' || tag === 'EM') next.i = true
    if (tag === 'U') next.u = true
    if (tag === 'S') next.strike = true
    if (tag === 'CODE' || tag === 'PRE') next.mono = true

    for (const child of Array.from(el.childNodes)) walkInline(child, next)

    // A link's target is kept as visible text. It is not a real w:hyperlink
    // (that needs a relationship part), but nothing is silently lost — which
    // matters more than clickability at a one-time conversion boundary.
    if (tag === 'A') {
      const href = el.getAttribute('href')
      if (href && el.textContent && href !== el.textContent) {
        current.push(run(` (${href})`, { ...next, i: true }))
      }
    }
  }

  const walkBlock = (node: Node) => {
    if (node.nodeType === Node.TEXT_NODE) {
      const t = node.textContent ?? ''
      if (t.trim()) walkInline(node, {})
      return
    }
    if (node.nodeType !== Node.ELEMENT_NODE) return
    const el = node as Element
    const tag = el.tagName.toUpperCase()

    switch (tag) {
      case 'H1': case 'H2': case 'H3': {
        flush()
        currentKind = tag.toLowerCase() as ParaKind
        currentAlign = alignOf(el)
        for (const c of Array.from(el.childNodes)) walkInline(c, {})
        flush()
        return
      }
      case 'BLOCKQUOTE': {
        flush()
        currentKind = 'quote'
        currentAlign = alignOf(el)
        for (const c of Array.from(el.childNodes)) walkInline(c, {})
        flush()
        return
      }
      case 'PRE': {
        flush()
        currentKind = 'code'
        for (const c of Array.from(el.childNodes)) walkInline(c, { mono: true })
        flush()
        return
      }
      case 'UL': case 'OL': {
        flush()
        // Real numbering via numPr now, not a literal "• " typed into the text.
        // The old approach put a character in the content, so Document Server
        // saw a paragraph that merely LOOKED like a list: no continuation, no
        // re-indent, and the bullet was editable text the user could delete
        // half of.
        const listKind: ParaKind = tag === 'UL' ? 'ul' : 'ol'
        for (const li of Array.from(el.children)) {
          if (li.tagName.toUpperCase() !== 'LI') continue
          currentKind = listKind
          currentAlign = alignOf(li)
          for (const c of Array.from(li.childNodes)) walkInline(c, {})
          flush()
        }
        return
      }
      case 'P': case 'DIV': {
        flush()
        const align = alignOf(el)
        for (const c of Array.from(el.childNodes)) walkBlockOrInline(c)
        // Set after the walk: a nested block may have flushed and reset it.
        if (current.length) currentAlign = align
        flush()
        return
      }
      default:
        walkInline(el, {})
    }
  }

  // A DIV/P may contain either more blocks or inline content; decide per child.
  const BLOCKS = new Set(['H1', 'H2', 'H3', 'BLOCKQUOTE', 'PRE', 'UL', 'OL', 'P', 'DIV'])
  const walkBlockOrInline = (node: Node) => {
    if (node.nodeType === Node.ELEMENT_NODE
      && BLOCKS.has((node as Element).tagName.toUpperCase())) {
      walkBlock(node)
    } else {
      walkInline(node, {})
    }
  }

  for (const child of Array.from(doc.body.childNodes)) walkBlockOrInline(child)
  flush()

  // Word requires at least one paragraph; an empty document is still valid.
  if (paragraphs.length === 0) paragraphs.push('<w:p/>')
  return paragraphs.join('')
}

// ── The three OOXML parts ────────────────────────────────────────────────────

const RELS = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="word/document.xml"/></Relationships>`

/**
 * word/styles.xml — the part whose absence made every heading look like body
 * text.
 *
 * `<w:pStyle w:val="Heading1"/>` is a REFERENCE. Without a styles part defining
 * that id, Word and Document Server resolve it to nothing and render the
 * paragraph with default formatting, so a document that was structurally
 * correct still opened looking wrong. These definitions are what make an
 * imported document actually read like a Word document: real heading sizes and
 * colour, a real Quote style, a monospaced code style, and docDefaults so body
 * text has sane spacing instead of Word's cramped fallback.
 */
const STYLES = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<w:styles xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:docDefaults><w:rPrDefault><w:rPr><w:rFonts w:ascii="Calibri" w:hAnsi="Calibri" w:cs="Calibri"/><w:sz w:val="22"/><w:szCs w:val="22"/></w:rPr></w:rPrDefault><w:pPrDefault><w:pPr><w:spacing w:after="160" w:line="259" w:lineRule="auto"/></w:pPr></w:pPrDefault></w:docDefaults><w:style w:type="paragraph" w:default="1" w:styleId="Normal"><w:name w:val="Normal"/><w:qFormat/></w:style><w:style w:type="paragraph" w:styleId="Heading1"><w:name w:val="heading 1"/><w:basedOn w:val="Normal"/><w:next w:val="Normal"/><w:uiPriority w:val="9"/><w:qFormat/><w:pPr><w:keepNext/><w:keepLines/><w:spacing w:before="360" w:after="120"/><w:outlineLvl w:val="0"/></w:pPr><w:rPr><w:rFonts w:asciiTheme="majorHAnsi" w:hAnsiTheme="majorHAnsi"/><w:b/><w:color w:val="1F2430"/><w:sz w:val="52"/><w:szCs w:val="52"/></w:rPr></w:style><w:style w:type="paragraph" w:styleId="Heading2"><w:name w:val="heading 2"/><w:basedOn w:val="Normal"/><w:next w:val="Normal"/><w:uiPriority w:val="9"/><w:qFormat/><w:pPr><w:keepNext/><w:keepLines/><w:spacing w:before="320" w:after="80"/><w:outlineLvl w:val="1"/></w:pPr><w:rPr><w:rFonts w:asciiTheme="majorHAnsi" w:hAnsiTheme="majorHAnsi"/><w:b/><w:color w:val="1F2430"/><w:sz w:val="40"/><w:szCs w:val="40"/></w:rPr></w:style><w:style w:type="paragraph" w:styleId="Heading3"><w:name w:val="heading 3"/><w:basedOn w:val="Normal"/><w:next w:val="Normal"/><w:uiPriority w:val="9"/><w:qFormat/><w:pPr><w:keepNext/><w:keepLines/><w:spacing w:before="280" w:after="80"/><w:outlineLvl w:val="2"/></w:pPr><w:rPr><w:rFonts w:asciiTheme="majorHAnsi" w:hAnsiTheme="majorHAnsi"/><w:b/><w:color w:val="374151"/><w:sz w:val="30"/><w:szCs w:val="30"/></w:rPr></w:style><w:style w:type="paragraph" w:styleId="Quote"><w:name w:val="Quote"/><w:basedOn w:val="Normal"/><w:next w:val="Normal"/><w:uiPriority w:val="29"/><w:qFormat/><w:pPr><w:spacing w:before="120" w:after="120"/></w:pPr><w:rPr><w:i/><w:color w:val="4B5563"/></w:rPr></w:style><w:style w:type="paragraph" w:styleId="AvikeepCode"><w:name w:val="Code"/><w:basedOn w:val="Normal"/><w:next w:val="Normal"/><w:qFormat/><w:pPr><w:spacing w:after="120" w:line="240" w:lineRule="auto"/></w:pPr><w:rPr><w:rFonts w:ascii="Consolas" w:hAnsi="Consolas"/><w:sz w:val="20"/><w:szCs w:val="20"/></w:rPr></w:style><w:style w:type="paragraph" w:styleId="ListParagraph"><w:name w:val="List Paragraph"/><w:basedOn w:val="Normal"/><w:uiPriority w:val="34"/><w:qFormat/><w:pPr><w:ind w:left="720"/><w:contextualSpacing/></w:pPr></w:style></w:styles>`

/**
 * word/numbering.xml — numId 1 is a bullet list, numId 2 a decimal one.
 *
 * Needed so `numPr` resolves; without this part a list paragraph is just an
 * indented paragraph with no marker at all.
 */
const NUMBERING = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<w:numbering xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:abstractNum w:abstractNumId="0"><w:multiLevelType w:val="hybridMultilevel"/><w:lvl w:ilvl="0"><w:start w:val="1"/><w:numFmt w:val="bullet"/><w:lvlText w:val="&#xF0B7;"/><w:lvlJc w:val="left"/><w:pPr><w:ind w:left="720" w:hanging="360"/></w:pPr><w:rPr><w:rFonts w:ascii="Symbol" w:hAnsi="Symbol" w:hint="default"/></w:rPr></w:lvl></w:abstractNum><w:abstractNum w:abstractNumId="1"><w:multiLevelType w:val="hybridMultilevel"/><w:lvl w:ilvl="0"><w:start w:val="1"/><w:numFmt w:val="decimal"/><w:lvlText w:val="%1."/><w:lvlJc w:val="left"/><w:pPr><w:ind w:left="720" w:hanging="360"/></w:pPr></w:lvl></w:abstractNum><w:num w:numId="1"><w:abstractNumId w:val="0"/></w:num><w:num w:numId="2"><w:abstractNumId w:val="1"/></w:num></w:numbering>`

/**
 * Builds a .docx Blob from sanitized document HTML.
 *
 * Pictures become real `word/media/*` parts wired by `word/_rels/document.xml.rels`.
 * Before this, the package had no rels part at all, so a picture had nowhere to
 * live and every image was dropped on the way into Document Server.
 */
export function buildDocx(html: string): Blob {
  // rId1/rId2 are taken by styles and numbering, so images start at rId3.
  const media = new MediaCollector('word/media', 3)
  const body = htmlToWordXml(html, media)

  const imageRels = media.all()
    .map((p) => `<Relationship Id="${p.relId}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/image" Target="media/${p.path.split('/').pop()}"/>`)
    .join('')

  const docRels = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/><Relationship Id="rId2" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/numbering" Target="numbering.xml"/>${imageRels}</Relationships>`

  const contentTypes = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/>${imageContentTypeDefaults(media.extensions())}<Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/><Override PartName="/word/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.styles+xml"/><Override PartName="/word/numbering.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.numbering+xml"/></Types>`

  // The drawing markup references r:, wp:, a: and pic:. Declaring them on the
  // root keeps the per-element declarations minimal and is what Word emits.
  const document = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships" xmlns:wp="http://schemas.openxmlformats.org/drawingml/2006/wordprocessingDrawing"><w:body>${body}<w:sectPr><w:pgSz w:w="11906" w:h="16838"/><w:pgMar w:top="1134" w:right="1134" w:bottom="1134" w:left="1134"/></w:sectPr></w:body></w:document>`

  return writeZip(
    [
      { name: '[Content_Types].xml', text: contentTypes },
      { name: '_rels/.rels', text: RELS },
      { name: 'word/document.xml', text: document },
      { name: 'word/_rels/document.xml.rels', text: docRels },
      { name: 'word/styles.xml', text: STYLES },
      { name: 'word/numbering.xml', text: NUMBERING },
      ...media.zipParts(),
    ],
    'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  )
}
