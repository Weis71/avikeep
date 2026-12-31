// workspace/localProvider.ts — the private editor.
//
// Client-side only, which is exactly why it can keep the E2EE guarantee: the
// document model never leaves the browser except as ciphertext the shell
// seals with the document's key. Nothing here talks to the network.
//
// The models below are deliberately small and boring. They are a serialization
// contract, not an attempt at OOXML — the point is that they round-trip
// losslessly through AES-GCM and are easy to migrate. Each carries `schema`, so
// a later version can recognize and convert documents written by this one.

import type {
  DocumentModel,
  WorkspaceEditorProvider,
  WorkspaceKind,
} from './provider'
import { SHEET_MOST_COLS, SHEET_MOST_ROWS } from './formula'
import { isSafeImageSrc } from './safeImage'
import type { Fill, SlideElement } from './slides/model'
import { STAGE_W, migrateBlocks, sanitizeBackground, sanitizeElements, sanitizeMedia } from './slides/model'

// ── Document (word-processor) ────────────────────────────────────────────────
// Body is a single HTML string produced by a contentEditable surface. HTML
// rather than a block tree because it survives copy/paste from real word
// processors and maps cleanly onto .docx paragraphs later.

export interface DocumentBody extends DocumentModel {
  kind: 'document'
  html: string
}

/**
 * Conservative allowlist sanitizer, applied on every load.
 *
 * THIS IS A SECURITY BOUNDARY, NOT TIDINESS. Do not weaken it, and do not skip
 * it on the load path.
 *
 * It was originally written when a document could only ever be your own, and
 * the comment here said so — that only paste hygiene was at stake. Sharing
 * changed that and the note was left behind. A document you open may have been
 * written by someone ELSE: any collaborator holding the editor role can put
 * arbitrary bytes in the body, and `DocumentEditor` puts that body into the DOM
 * with `innerHTML`. Without this pass, "share a document with someone" would be
 * a stored-XSS delivery mechanism, and in a zero-knowledge app script execution
 * in the victim's origin means their account key — every file, every vault
 * entry — not just their session.
 *
 * So the allowlist is deliberately tiny: no event handlers, and href restricted
 * to http(s)/mailto so `javascript:` and `data:` cannot survive. Unknown tags
 * are unwrapped rather than dropped, which keeps text but strips capability.
 * Parsing happens in an inert DOMParser document, so nothing executes or
 * fetches while we inspect it.
 *
 * `style` is on the list, but not as a pass-through: the only declaration this
 * app stores is paragraph alignment, and it is matched against an enum and
 * RE-EMITTED rather than filtered — see ALIGN_VALUES below. Treat that as the
 * rule for any future addition here: canonical re-emission, never a filter on
 * attacker-supplied CSS.
 *
 * ON <img>, ADDED FOR OFFICE IMPORT
 * --------------------------------
 * This list originally excluded <img> outright, reasoning "no <img>, no
 * `onerror`". Importing pictures from .docx/.pptx needs it, so it is allowed
 * now — but deliberately, and narrowly, because two separate properties have
 * to keep holding:
 *
 *  1. NO SCRIPT EXECUTION. `onerror` was never actually reachable: attributes
 *     are an allowlist, so every `on*` handler is stripped regardless of tag.
 *     Tag exclusion was belt-and-braces on top of that. To keep the belt, an
 *     <img> gets its OWN attribute allowlist (src/alt/width/height) rather
 *     than inheriting the global one.
 *  2. NO NETWORK FETCH. This matters as much as XSS here and is easy to miss.
 *     A remote `src` in a document someone SHARED with you would fetch on
 *     open — handing that third party your IP address and the fact and time
 *     you read it, from inside a zero-knowledge app. So `src` must be an inline
 *     `data:` image and nothing else: no http(s), no protocol-relative, no
 *     javascript:. An imported picture carries its own bytes, so it never
 *     needs the network.
 *
 * SVG is excluded from the accepted types: it is a document format that can
 * carry script and its safety in <img> context is a browser-behaviour
 * argument rather than a structural one. Raster only.
 */
const ALLOWED_TAGS = new Set([
  'P', 'BR', 'B', 'STRONG', 'I', 'EM', 'U', 'S', 'H1', 'H2', 'H3',
  'UL', 'OL', 'LI', 'BLOCKQUOTE', 'CODE', 'PRE', 'A', 'SPAN', 'DIV', 'IMG',
])
const ALLOWED_ATTRS = new Set(['href', 'title', 'style'])

/**
 * The only CSS this app stores, and the only reason `style` is allowed at all:
 * paragraph alignment.
 *
 * A centred heading or right-aligned caption is a big part of whether an
 * imported document still looks like the original, and there is nowhere else in
 * an HTML body to put it. It is safe because the value is never passed through
 * — it is matched against this enum and RE-EMITTED canonically, so whatever
 * else was in the attribute (url(), expression(), extra declarations, a
 * behaviour) is discarded rather than filtered. Anything unmatched drops the
 * attribute entirely.
 */
const ALIGN_VALUES = new Set(['left', 'center', 'right', 'justify'])

function canonicalTextAlign(style: string): string | null {
  const m = /(?:^|;)\s*text-align\s*:\s*([a-z]+)\s*(?:;|$)/i.exec(style)
  const v = m?.[1]?.toLowerCase()
  return v && ALIGN_VALUES.has(v) ? `text-align:${v}` : null
}
/** <img> does not inherit ALLOWED_ATTRS — see the note above. */
const ALLOWED_IMG_ATTRS = new Set(['src', 'alt', 'width', 'height'])

/**
 * The only `src` shape allowed to survive, anywhere in the app.
 *
 * Anchored at both ends, raster types only, and the payload restricted to the
 * base64 alphabet so nothing can be smuggled after the comma. Exported because
 * slide images are validated against the exact same rule — one definition, so
 * the HTML path and the deck path cannot drift.
 */
export { SAFE_IMAGE_DATA_URI, isSafeImageSrc } from './safeImage'

/** Upper bound on a stored pixel dimension, so a bad value can't bomb layout. */
export const MAX_IMAGE_DIMENSION = 4096

export function sanitizeDocumentHtml(dirty: string): string {
  const doc = new DOMParser().parseFromString(`<body>${dirty}</body>`, 'text/html')
  const walk = (node: Element) => {
    // Snapshot children first: we mutate the tree while iterating.
    for (const child of Array.from(node.children)) walk(child)

    if (!ALLOWED_TAGS.has(node.tagName)) {
      // Unwrap rather than delete, so text inside an unknown tag survives.
      node.replaceWith(...Array.from(node.childNodes))
      return
    }
    // An <img> whose src isn't an inline raster image is removed outright
    // rather than stripped down to a broken-image icon: there is nothing
    // salvageable in it, and leaving the element invites a later reader of
    // this code to "fix" it by restoring the attribute.
    if (node.tagName === 'IMG') {
      for (const attr of Array.from(node.attributes)) {
        const name = attr.name.toLowerCase()
        if (!ALLOWED_IMG_ATTRS.has(name)) { node.removeAttribute(attr.name); continue }
        if (name === 'src' && !isSafeImageSrc(attr.value)) { node.remove(); return }
        if (name === 'width' || name === 'height') {
          const n = Number(attr.value)
          if (!Number.isInteger(n) || n <= 0 || n > MAX_IMAGE_DIMENSION) node.removeAttribute(attr.name)
        }
      }
      // A src-less <img> is just a broken icon; drop it.
      if (!node.hasAttribute('src')) { node.remove() }
      return
    }

    for (const attr of Array.from(node.attributes)) {
      const name = attr.name.toLowerCase()
      if (!ALLOWED_ATTRS.has(name)) {
        node.removeAttribute(attr.name)
        continue
      }
      if (name === 'href') {
        // Anything that isn't plainly http(s)/mailto goes — this is where
        // javascript: and data: URLs would otherwise slip through.
        const v = attr.value.trim().toLowerCase()
        if (!/^(https?:|mailto:)/.test(v)) node.removeAttribute(attr.name)
      }
      if (name === 'style') {
        // Re-emitted from the enum, never passed through.
        const canon = canonicalTextAlign(attr.value)
        if (canon) node.setAttribute('style', canon)
        else node.removeAttribute(attr.name)
      }
    }
    if (node.tagName === 'A') {
      node.setAttribute('rel', 'noopener noreferrer')
      node.setAttribute('target', '_blank')
    }
  }
  for (const child of Array.from(doc.body.children)) walk(child)
  return doc.body.innerHTML
}

// ── Spreadsheet ──────────────────────────────────────────────────────────────
// Cells are a sparse map keyed "row,col" so an empty 100×26 grid costs nothing
// to store. Raw input is kept verbatim (including the leading "=" of a
// formula); evaluation happens at render time in formula.ts.

export interface SpreadsheetBody extends DocumentModel {
  kind: 'spreadsheet'
  rows: number
  cols: number
  cells: Record<string, string>
}

export const SHEET_DEFAULT_ROWS = 100
export const SHEET_DEFAULT_COLS = 26

// ── Presentation ─────────────────────────────────────────────────────────────

/**
 * A picture on a slide.
 *
 * Carries its own bytes as an inline `data:` image for the same reason the
 * document HTML does — a slide you were shown must never cause a network
 * fetch. `width`/`height` are the imported render size in CSS pixels, already
 * converted from OOXML's EMUs, so a deck keeps the proportions it was authored
 * with instead of every picture collapsing to one default size.
 */
export interface SlideImage {
  src: string
  width: number
  height: number
  alt?: string
  /**
   * Where the picture sat on the original slide, as FRACTIONS of the slide's
   * width and height (0–1), not pixels.
   *
   * Fractions rather than absolute units because a .pptx canvas can be 16:9 or
   * 4:3 and is measured in EMUs, while the editor draws in CSS pixels at
   * whatever width the window happens to be. A fraction is the one
   * representation that means the same thing in both, so a picture can be put
   * back on export exactly where it was found — and drawn in the editor in the
   * same relative place, which is what makes the slide still look like the
   * slide.
   *
   * Absent for pictures with no explicit position (or slides authored here), and
   * the editor then falls back to laying them out in reading order.
   */
  frame?: { x: number; y: number; w: number; h: number }
}

/**
 * One positioned element on a slide — the representation a real deck needs.
 *
 * WHY THIS EXISTS
 * ───────────────
 * A slide was modelled as `title` + `body`, which quietly assumed every deck
 * uses PowerPoint's title/content placeholders. Real decks frequently use none:
 * a designed slide is a dozen or more free-floating text boxes, each with its
 * own coordinates, size and colour. Flattening those into one title and one
 * newline-joined blob threw the layout away, and then drawing pictures at their
 * true coordinates on top of re-flowed text made them collide.
 *
 * A block keeps what the source actually said: what it is, where it is, how big
 * the type was. Positions and sizes are FRACTIONS of the slide (see
 * SlideImage.frame for why fractions rather than EMUs or pixels).
 */
export interface SlideBlock {
  kind: 'text' | 'image'
  frame: { x: number; y: number; w: number; h: number }
  /** kind === 'text' */
  text?: string
  /** Point size from the source (OOXML `sz` / 100), so type keeps its scale. */
  fontPt?: number
  bold?: boolean
  align?: 'left' | 'center' | 'right' | 'justify'
  /** `#rrggbb`, validated on load. */
  color?: string
  /** kind === 'image' — an inline data: URI, same rule as everywhere else. */
  src?: string
  alt?: string
}

export interface Slide {
  id: string
  /**
   * Kept alongside `blocks` because the library card, the slide rail and search
   * all need one short label and one summary per slide. Derived at import from
   * the blocks rather than being the storage format.
   */
  title: string
  /** One bullet per line; kept as plain text so it stays trivially portable. */
  body: string
  /**
   * Legacy: decks imported before `blocks` existed. `normalizeModel` upgrades
   * these into image blocks, so nothing below has to handle both shapes.
   */
  images?: SlideImage[]
  /**
   * Legacy (v1): positioned text and picture blocks. `normalizeModel` upgrades
   * them into `elements`, so nothing below has to handle both shapes.
   */
  blocks?: SlideBlock[]
  /** Slide width ÷ height, so a 4:3 source is not stretched into 16:9. */
  aspect?: number
  /**
   * The slide as PowerPoint draws it (see utils/workspace/slides/model.ts):
   * shapes, pictures and tables in paint order, in px on a 1280-wide stage.
   * Absent for a plain title + body slide (authored here or by the assistant),
   * which the editor lays out and turns into elements on its first visual edit.
   */
  elements?: SlideElement[]
  background?: Fill
  /** Speaker notes. */
  notes?: string
  /** Skipped in the slideshow. */
  hidden?: boolean
}

/** Cap per slide: a deck stays editable, and a hostile blob can't unbound the DOM. */
const MAX_IMAGES_PER_SLIDE = 24
/** Text boxes are cheap, but not unlimited — a designed slide is tens, not thousands. */
const MAX_BLOCKS_PER_SLIDE = 120

/** Fractions of the slide; a little out of range is legal (decks bleed art off the edge). */
function frameOf(raw: unknown): SlideBlock['frame'] | null {
  if (!raw || typeof raw !== 'object') return null
  const o = raw as Record<string, unknown>
  const num = (v: unknown) =>
    (typeof v === 'number' && Number.isFinite(v) && v >= -2 && v <= 3 ? v : null)
  const x = num(o.x); const y = num(o.y); const w = num(o.w); const h = num(o.h)
  if (x === null || y === null || w === null || h === null || w <= 0 || h <= 0) return null
  return { x, y, w, h }
}

const ALIGNS = new Set(['left', 'center', 'right', 'justify'])

/**
 * Same trust boundary as `sanitizeDocumentHtml`: a shared deck is bytes chosen
 * by whoever last held the editor role, so every block is re-validated on load
 * — image sources against the one safe-URI rule, and every number bounded.
 */
function sanitizeSlideBlocks(raw: unknown): SlideBlock[] {
  if (!Array.isArray(raw)) return []
  const out: SlideBlock[] = []
  for (const item of raw) {
    if (!item || typeof item !== 'object') continue
    const o = item as Record<string, unknown>
    const frame = frameOf(o.frame)
    if (!frame) continue

    if (o.kind === 'image') {
      if (!isSafeImageSrc(o.src)) continue
      out.push({
        kind: 'image',
        frame,
        src: o.src.trim(),
        ...(typeof o.alt === 'string' && o.alt ? { alt: o.alt.slice(0, 300) } : {}),
      })
    } else if (o.kind === 'text') {
      const text = typeof o.text === 'string' ? o.text.slice(0, 8000) : ''
      const pt = typeof o.fontPt === 'number' && Number.isFinite(o.fontPt)
        ? Math.min(Math.max(o.fontPt, 4), 400) : undefined
      const color = typeof o.color === 'string' && /^#[0-9a-f]{6}$/i.test(o.color)
        ? o.color.toLowerCase() : undefined
      const align = typeof o.align === 'string' && ALIGNS.has(o.align)
        ? (o.align as SlideBlock['align']) : undefined
      out.push({
        kind: 'text',
        frame,
        text,
        ...(pt !== undefined ? { fontPt: pt } : {}),
        ...(o.bold === true ? { bold: true } : {}),
        ...(align ? { align } : {}),
        ...(color ? { color } : {}),
      })
    }
    if (out.length >= MAX_BLOCKS_PER_SLIDE) break
  }
  return out
}

function sanitizeSlideImages(raw: unknown): SlideImage[] {
  if (!Array.isArray(raw)) return []
  const out: SlideImage[] = []
  for (const item of raw) {
    if (!item || typeof item !== 'object') continue
    const o = item as Record<string, unknown>
    if (!isSafeImageSrc(o.src)) continue
    const dim = (v: unknown): number | null => {
      const n = typeof v === 'number' ? v : Number(v)
      return Number.isFinite(n) && n > 0 ? Math.min(Math.round(n), MAX_IMAGE_DIMENSION) : null
    }
    const width = dim(o.width)
    const height = dim(o.height)
    if (width === null || height === null) continue
    out.push({
      src: o.src.trim(),
      width,
      height,
      ...(typeof o.alt === 'string' && o.alt ? { alt: o.alt.slice(0, 300) } : {}),
      ...(() => {
        const f = o.frame as Record<string, unknown> | undefined
        if (!f || typeof f !== 'object') return {}
        // Fractions, so a sane range is 0–1. A little outside is allowed
        // because a real deck may bleed a picture off the slide edge; wildly
        // out-of-range values are dropped rather than clamped, since they mean
        // the blob is not what we think it is.
        const num = (v: unknown) =>
          (typeof v === 'number' && Number.isFinite(v) && v >= -1 && v <= 2 ? v : null)
        const x = num(f.x); const y = num(f.y)
        const w = num(f.w); const h = num(f.h)
        if (x === null || y === null || w === null || h === null || w <= 0 || h <= 0) return {}
        return { frame: { x, y, w, h } }
      })(),
    })
    if (out.length >= MAX_IMAGES_PER_SLIDE) break
  }
  return out
}

export interface PresentationBody extends DocumentModel {
  kind: 'presentation'
  slides: Slide[]
  /**
   * Pictures stored once for the whole deck (id → data: URI); elements refer to
   * them as "media:<id>". A logo on the master is on every slide, and an icon
   * is often reused: inlining each use would multiply the document's size.
   */
  media?: Record<string, string>
  /**
   * The source slide width in EMU. Type sizes are in points, and how many
   * stage pixels a point is depends on the physical slide width (16:9 at
   * 13.333 in → 96/72; a 10 in 4:3 slide → 1.78).
   */
  slideWidthEmu?: number
}

export function newSlideId(): string {
  return `s_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 8)}`
}

// ── The provider ─────────────────────────────────────────────────────────────

export const localProvider: WorkspaceEditorProvider = {
  id: 'avikeep-local-v1',
  label: 'AVIkeep Editor',
  supports: ['document', 'spreadsheet', 'presentation'] as const,
  capabilities: {
    // All false by design, not by omission: real-time collaboration and
    // server-side comment threads require a server that can read the
    // document, which is the one thing this provider guarantees never happens.
    realtime: false,
    comments: false,
    versionHistory: false,
    aiAssist: false,
    fidelity: 'basic',
    privacy: 'e2ee',
  },

  createEmptyModel(kind: WorkspaceKind): DocumentModel {
    switch (kind) {
      case 'document':
        return { schema: 1, kind: 'document', html: '' } satisfies DocumentBody
      case 'spreadsheet':
        return {
          schema: 1,
          kind: 'spreadsheet',
          rows: SHEET_DEFAULT_ROWS,
          cols: SHEET_DEFAULT_COLS,
          cells: {},
        } satisfies SpreadsheetBody
      case 'presentation':
        return {
          schema: 1,
          kind: 'presentation',
          slides: [{ id: newSlideId(), title: '', body: '' }],
        } satisfies PresentationBody
    }
  },

  /**
   * Defensive on purpose. A body is opaque ciphertext to the server, so the
   * only shape guarantee is whatever this client wrote last — and that may be
   * an older schema, or (once a second provider exists) a different provider's
   * format entirely. Anything unrecognised degrades to an empty document of
   * the right kind rather than throwing inside a render.
   */
  normalizeModel(kind: WorkspaceKind, model: unknown): DocumentModel {
    const m = (model ?? {}) as Record<string, unknown>
    switch (kind) {
      case 'document':
        return {
          schema: 1,
          kind: 'document',
          html: typeof m.html === 'string' ? sanitizeDocumentHtml(m.html) : '',
        } satisfies DocumentBody
      case 'spreadsheet': {
        const cells: Record<string, string> = {}
        if (m.cells && typeof m.cells === 'object') {
          for (const [k, v] of Object.entries(m.cells as Record<string, unknown>)) {
            // Keys must be "row,col"; drop anything else so a malformed blob
            // can't produce phantom cells outside the grid.
            if (/^\d+,\d+$/.test(k) && typeof v === 'string') cells[k] = v
          }
        }
        return {
          schema: 1,
          kind: 'spreadsheet',
          rows: typeof m.rows === 'number' && m.rows > 0 ? Math.min(Math.ceil(m.rows), SHEET_MOST_ROWS) : SHEET_DEFAULT_ROWS,
          cols: typeof m.cols === 'number' && m.cols > 0 ? Math.min(Math.ceil(m.cols), SHEET_MOST_COLS) : SHEET_DEFAULT_COLS,
          cells,
        } satisfies SpreadsheetBody
      }
      case 'presentation': {
        // Pictures first: elements may refer to them, and every reference is
        // checked against this (validated) table.
        const media = sanitizeMedia(m.media)
        const raw = Array.isArray(m.slides) ? m.slides : []
        const slides: Slide[] = raw
          .filter((s): s is Record<string, unknown> => !!s && typeof s === 'object')
          .slice(0, 1000)
          .map((s) => {
            const aspect = typeof s.aspect === 'number' && Number.isFinite(s.aspect)
              && s.aspect > 0.2 && s.aspect < 5 ? s.aspect : undefined
            // A designed slide whose elements were all deleted stays an empty
            // designed slide: falling back to the plain layout would bring its
            // derived title and text back to life.
            const designed = Array.isArray(s.elements)
            let elements = sanitizeElements(s.elements, media)
            if (!designed) {
              // Upgrade an older deck in place. v1 positioned blocks — and the
              // pre-blocks `images` list before them — become elements, so
              // everything downstream sees one representation. Done here
              // because normalizeModel IS the single funnel every stored body
              // passes through.
              let blocks = sanitizeSlideBlocks(s.blocks)
              const images = sanitizeSlideImages(s.images)
              if (!blocks.length && images.length) {
                blocks = images.flatMap((img) => (img.frame
                  ? [{ kind: 'image' as const, frame: img.frame, src: img.src, ...(img.alt ? { alt: img.alt } : {}) }]
                  : []))
              }
              if (blocks.length) elements = migrateBlocks(blocks, aspect ?? 16 / 9)
            }
            const background = sanitizeBackground(s.background, media)
            return {
              id: typeof s.id === 'string' ? s.id : newSlideId(),
              title: typeof s.title === 'string' ? s.title : '',
              body: typeof s.body === 'string' ? s.body : '',
              // Each omitted entirely when empty, so a plain deck authored here
              // serializes exactly as it did before these fields existed.
              ...(designed || elements.length ? { elements } : {}),
              ...(aspect ? { aspect } : {}),
              ...(background ? { background } : {}),
              ...(typeof s.notes === 'string' && s.notes ? { notes: s.notes.slice(0, 20000) } : {}),
              ...(s.hidden === true ? { hidden: true } : {}),
            }
          })
        // Keep only the pictures something still shows.
        const used = new Set<string>()
        const note = (src: string | undefined) => { if (src?.startsWith('media:')) used.add(src.slice(6)) }
        for (const s of slides) {
          if (s.background?.kind === 'image') note(s.background.src)
          for (const e of s.elements ?? []) {
            if (e.type === 'image') note(e.src)
            else if (e.type === 'shape' && e.fill.kind === 'image') note(e.fill.src)
            else if (e.type === 'table') for (const r of e.rows) for (const c of r.cells) if (c.fill?.kind === 'image') note(c.fill.src)
          }
        }
        const keptMedia = Object.fromEntries(Object.entries(media).filter(([id]) => used.has(id)))
        const w = m.slideWidthEmu
        const slideWidthEmu = typeof w === 'number' && Number.isFinite(w) && w >= 914400 && w <= 51206400 ? Math.round(w) : undefined
        return {
          schema: 1,
          kind: 'presentation',
          // A deck with zero slides has no valid UI state; seed one.
          slides: slides.length ? slides : [{ id: newSlideId(), title: '', body: '' }],
          ...(Object.keys(keptMedia).length ? { media: keptMedia } : {}),
          ...(slideWidthEmu ? { slideWidthEmu } : {}),
        } satisfies PresentationBody
      }
    }
  },
}

/** Every provider the app knows about. `selectProvider` picks from this. */
export const WORKSPACE_PROVIDERS = [localProvider] as const
