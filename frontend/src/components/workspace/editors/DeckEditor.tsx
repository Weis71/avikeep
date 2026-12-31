// DeckEditor — the presentation editor.
//
// A slide rail on the left, a ribbon on top, the slide in the middle (fitted
// to the window), speaker notes underneath. On the slide: click to select,
// drag to move (with snapping), handles to resize and rotate, double-click
// (or click again) to type in place with rich formatting. Insert text boxes,
// shapes, pictures and tables; arrange, align, duplicate, copy/paste between
// decks; undo everything; present full screen; download a real .pptx.
//
// Everything stays inside the browser: edits change the in-memory deck, the
// shell encrypts and saves it as before, and the .pptx download is built
// here from the decrypted deck. Nothing about the E2EE path changes.

import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { ChevronDown, ChevronUp, Download, Play, StickyNote, X } from 'lucide-react'
import type { PresentationBody, Slide } from '../../../utils/workspace/localProvider'
import { localProvider } from '../../../utils/workspace/localProvider'
import type { Fill, Paragraph, Run, ShapeElement, SlideElement, Stroke, TextBody } from '../../../utils/workspace/slides/model'
import { STAGE_W } from '../../../utils/workspace/slides/model'
import { LINE_PRESETS } from '../../../utils/workspace/slides/geometry'
import { buildPptxFromDeck } from '../../../utils/workspace/slides/exportPptx'
import { shrinkPicture } from '../../../utils/workspace/slides/images'
import { sniffMime } from '../../../utils/workspace/slides/importPptx'
import { useLanguage } from '../../../context/LanguageContext'
import type { DeckKey } from '../../../i18n/en/slides'
import { Button, cn } from '../../ui'
import SlideStage from './SlideStage'
import { MenuItem, Popover } from './deck/Popover'
import { pxPerPtFor, type DeckContext } from './deck/render'
import {
  CLIP_TYPE_PLAIN, MAX_DECK_JSON, addElements, addMedia, alignElements, clipPayload, deckSize, deckTextDefaults,
  distribute, duplicateElements, duplicateSlide, elementsOf, hasText, leadParagraph, leadRun, mapElementText,
  mapElements, mapParagraphs, mapRuns, moveSlide, newImage, newShape, newSlideLike, newTable, newTextBox,
  readClipPayload, removeElements, reorder, stageHeightOf, type AlignMode, type ZOrder,
} from './deck/ops'
import { useDeckHistory } from './deck/useDeckHistory'
import EditorCanvas, { editKey, type EditTarget } from './deck/EditorCanvas'
import type { RunFormat, TextEditorHandle, TextState } from './deck/TextEditor'
import Toolbar, { type ToolbarActions } from './deck/Toolbar'
import Rail from './deck/Rail'
import Present from './deck/Present'

const BASE_FONTS = ['Calibri', 'Calibri Light', 'Arial', 'Aptos', 'Cambria', 'Georgia', 'Segoe UI', 'Times New Roman', 'Verdana', 'Tahoma', 'Trebuchet MS', 'Garamond', 'Century Gothic', 'Courier New']
const NUDGE_GROUP = 'nudge'
const isLine = (e: SlideElement) => e.type === 'shape' && 'preset' in e.geom && LINE_PRESETS.has(e.geom.preset)
const isTyping = (t: EventTarget | null) => t instanceof HTMLElement && (t.isContentEditable || ['INPUT', 'TEXTAREA', 'SELECT'].includes(t.tagName))

function fileSafe(name: string): string {
  // eslint-disable-next-line no-control-regex
  const s = name.replace(/[\\/:*?"<>|\u0000-\u001f]/g, '_').replace(/\s+/g, ' ').trim().slice(0, 120)
  return s || 'Presentation'
}

function dataUrl(bytes: Uint8Array, mime: string): Promise<string> {
  return new Promise((resolve, reject) => {
    const fr = new FileReader()
    fr.onload = () => resolve(String(fr.result))
    fr.onerror = () => reject(fr.error)
    fr.readAsDataURL(new Blob([bytes as BlobPart], { type: mime }))
  })
}

/**
 * PowerPoint 2016/2019 cannot open WebP pictures (365 can). Pictures stored as
 * WebP (transparent ones re-encoded on import, or inserted as .webp) are
 * turned back into PNG for the downloaded file only; the stored deck keeps
 * the smaller WebP. A picture that cannot be converted is left as it is.
 */
async function webpToPng(deck: PresentationBody): Promise<PresentationBody> {
  const media = deck.media ?? {}
  let changed = false
  const out: Record<string, string> = {}
  for (const [id, uri] of Object.entries(media)) {
    out[id] = uri
    const m = /^data:image\/webp;base64,(.+)$/.exec(uri)
    if (!m || typeof createImageBitmap !== 'function') continue
    try {
      const bytes = Uint8Array.from(atob(m[1]), (c) => c.charCodeAt(0))
      const bmp = await createImageBitmap(new Blob([bytes], { type: 'image/webp' }))
      const canvas = document.createElement('canvas')
      canvas.width = bmp.width
      canvas.height = bmp.height
      canvas.getContext('2d')?.drawImage(bmp, 0, 0)
      bmp.close?.()
      const png = await new Promise<Blob | null>((res) => canvas.toBlob(res, 'image/png'))
      if (!png) continue
      out[id] = await dataUrl(new Uint8Array(await png.arrayBuffer()), 'image/png')
      changed = true
    } catch { /* keep the WebP */ }
  }
  return changed ? { ...deck, media: out } : deck
}

function naturalSize(src: string): Promise<{ w: number; h: number }> {
  return new Promise((resolve, reject) => {
    const im = new Image()
    im.onload = () => resolve({ w: im.naturalWidth || 1, h: im.naturalHeight || 1 })
    im.onerror = () => reject(new Error('decode'))
    im.src = src
  })
}

export default function DeckEditor({
  body,
  readOnly,
  onChange,
  title,
  actionsHost,
}: {
  body: PresentationBody
  readOnly: boolean
  onChange: (next: PresentationBody) => void
  /** The document's name, for the downloaded file. */
  title?: string
  /** The header bar's slot for document-level actions (Download, Present). */
  actionsHost?: HTMLElement | null
}) {
  const { t } = useLanguage()
  const td = useCallback((key: DeckKey, params?: Record<string, string | number>) => t(key, params), [t])
  const history = useDeckHistory(body, onChange)
  const { commit } = history

  const [activeId, setActiveId] = useState(body.slides[0]?.id ?? '')
  const [selection, setSelection] = useState<string[]>([])
  const [editing, setEditing] = useState<EditTarget | null>(null)
  const [preview, setPreview] = useState<Slide | null>(null)
  const [textState, setTextState] = useState<TextState | null>(null)
  const [scale, setScale] = useState(0)
  const [presenting, setPresenting] = useState<{ startId: string | null } | null>(null)
  const [notice, setNotice] = useState<string | null>(null)
  const [downloading, setDownloading] = useState(false)
  const [notesOpen, setNotesOpen] = useState(true)
  const [area, setArea] = useState({ w: 0, h: 0 })

  const rootRef = useRef<HTMLDivElement>(null)
  const areaRef = useRef<HTMLDivElement>(null)
  const fileRef = useRef<HTMLInputElement>(null)
  const textRef = useRef<TextEditorHandle>(null)
  const bodyRef = useRef(body)
  bodyRef.current = body
  const editingRef = useRef(editing)
  editingRef.current = editing
  const freshIds = useRef(new Set<string>())
  const pasteCount = useRef(0)

  // The active slide can vanish underneath us (undo, the assistant, another tab).
  useEffect(() => {
    if (!body.slides.some((s) => s.id === activeId)) setActiveId(body.slides[0]?.id ?? '')
  }, [body.slides, activeId])
  useEffect(() => { setSelection([]); setEditing(null); setPreview(null); setTextState(null) }, [activeId])

  const activeIndex = Math.max(0, body.slides.findIndex((s) => s.id === activeId))
  const active = body.slides[activeIndex] as Slide | undefined
  const activeRef = useRef(active)
  activeRef.current = active
  const stageH = active ? stageHeightOf(active) : STAGE_W / (16 / 9)
  const aspect = STAGE_W / stageH
  const elements = useMemo(() => (active ? elementsOf(active) : []), [active])
  const liveSelection = useMemo(() => selection.filter((id) => elements.some((e) => e.id === id)), [selection, elements])
  const selectedEls = useMemo(() => elements.filter((e) => liveSelection.includes(e.id)), [elements, liveSelection])

  const deck = useMemo<DeckContext>(() => ({ media: body.media, slideWidthEmu: body.slideWidthEmu }), [body.media, body.slideWidthEmu])
  const pxPerPt = pxPerPtFor(deck)
  const defaults = useMemo(() => deckTextDefaults(body), [body])

  // Fonts and colours the deck already uses come first in the pickers.
  const { fonts, deckColors } = useMemo(() => {
    const fontSet = new Set<string>()
    const colors = new Map<string, number>()
    const count = (c: string | undefined, n = 1) => { if (c) colors.set(c, (colors.get(c) ?? 0) + n) }
    for (const s of body.slides) {
      if (s.background?.kind === 'solid') count(s.background.color, 3)
      for (const e of s.elements ?? []) {
        if (e.type === 'shape') {
          if (e.fill.kind === 'solid') count(e.fill.color, 2)
          count(e.stroke?.color)
          e.text?.paragraphs.forEach((p) => p.runs.forEach((r) => { if (r.font) fontSet.add(r.font); if (r.text.trim()) count(r.color) }))
        }
      }
    }
    const used = [...colors.entries()].sort((a, b) => b[1] - a[1]).map(([c]) => c)
    return { fonts: [...new Set([...fontSet, ...BASE_FONTS])].sort((a, b) => a.localeCompare(b)), deckColors: used.slice(0, 10) }
  }, [body.slides])

  // The slide fits the space it has, like PowerPoint's "fit to window".
  useEffect(() => {
    const el = areaRef.current
    if (!el || typeof ResizeObserver === 'undefined') return
    const ro = new ResizeObserver(() => setArea({ w: el.clientWidth, h: el.clientHeight }))
    ro.observe(el)
    setArea({ w: el.clientWidth, h: el.clientHeight })
    return () => ro.disconnect()
  }, [])
  const pad = area.w < 640 ? 16 : 40
  const stageWidth = Math.max(240, Math.min(area.w - pad * 2, (area.h - pad * 2) * aspect, 1800))

  const toast = useCallback((msg: string) => setNotice(msg), [])
  useEffect(() => {
    if (!notice) return
    const id = window.setTimeout(() => setNotice(null), 7000)
    return () => window.clearTimeout(id)
  }, [notice])

  // ── Committing ───────────────────────────────────────────────────────────
  const commitSlide = useCallback((next: Slide, group?: string) => {
    const b = bodyRef.current
    commit({ ...b, slides: b.slides.map((s) => (s.id === next.id ? next : s)) }, group)
  }, [commit])

  const commitSlides = useCallback((slides: Slide[], group?: string) => {
    commit({ ...bodyRef.current, slides }, group)
  }, [commit])

  const focusEditor = useCallback(() => { rootRef.current?.focus({ preventScroll: true }) }, [])

  // ── Text editing ─────────────────────────────────────────────────────────
  const onEdit = useCallback((target: EditTarget | null) => {
    const cur = editingRef.current
    if (cur && (!target || target.id !== cur.id)) {
      // Leaving a text box this session created, still empty: it goes away.
      const s = activeRef.current
      const el = s ? elementsOf(s).find((e) => e.id === cur.id) : undefined
      if (s && el && el.type === 'shape' && freshIds.current.has(el.id) && el.fill.kind === 'none' && !el.stroke && !hasText(el.text)) {
        commitSlide(removeElements(s, [el.id]))
        setSelection((sel) => sel.filter((id) => id !== el.id))
      }
      history.seal()
    }
    setEditing(target)
    if (target) setSelection([target.id])
    else { setTextState(null); focusEditor() }
  }, [commitSlide, focusEditor, history])

  const onText = useCallback((target: EditTarget, b: TextBody) => {
    const s = activeRef.current
    if (!s) return
    const next = mapElements(s, [target.id], (e) => {
      if (e.type === 'shape') return { ...e, text: b }
      if (e.type === 'table' && target.cell) {
        const [r, c] = target.cell
        return { ...e, rows: e.rows.map((row, ri) => (ri !== r ? row : { ...row, cells: row.cells.map((cell, ci) => (ci !== c ? cell : { ...cell, text: b })) })) }
      }
      return e
    })
    commitSlide(next, `text:${editKey(target)}`)
  }, [commitSlide])

  const emptyBodyFor = useCallback((e: ShapeElement): TextBody => ({
    paragraphs: [{ runs: [{ text: '', font: defaults.font, size: 18, color: e.fill.kind === 'solid' ? '#ffffff' : defaults.color }], ...(e.fill.kind !== 'none' ? { align: 'center' as const } : {}) }],
    ...(e.fill.kind !== 'none' ? { anchor: 'middle' as const } : {}),
  }), [defaults])

  // ── Changes to the selection ─────────────────────────────────────────────
  const changeSelected = useCallback((fn: (e: SlideElement) => SlideElement, group?: string) => {
    const s = activeRef.current
    if (!s || !liveSelection.length) return
    commitSlide(mapElements(s, liveSelection, fn), group)
  }, [commitSlide, liveSelection])

  const targets = useMemo(() => (editing ? [editing.id] : liveSelection), [editing, liveSelection])

  const leadState = useMemo<TextState | null>(() => {
    const e = selectedEls.find((x) => x.type === 'table' || (x.type === 'shape' && !isLine(x)))
    if (!e) return null
    const r = leadRun(e)
    const p = leadParagraph(e)
    return {
      font: r?.font, size: r?.size, color: r?.color,
      bold: !!r?.bold, italic: !!r?.italic, underline: !!r?.underline, strike: !!r?.strike,
      align: p?.align ?? 'left', bullet: p?.bullet?.kind,
    }
  }, [selectedEls])
  const ts = editing ? textState ?? leadState : leadState

  const format = useCallback((f: RunFormat) => {
    if (editing && textRef.current) { textRef.current.format(f); return }
    const cur = leadState
    const fn = (r: Run): Run => {
      switch (f.kind) {
        case 'bold': return { ...r, bold: cur?.bold ? undefined : true }
        case 'italic': return { ...r, italic: cur?.italic ? undefined : true }
        case 'underline': return { ...r, underline: cur?.underline ? undefined : true }
        case 'strike': return { ...r, strike: cur?.strike ? undefined : true }
        case 'color': return { ...r, color: f.value, alpha: undefined }
        case 'highlight': return { ...r, highlight: f.value === 'transparent' ? undefined : f.value }
        case 'font': return { ...r, font: f.value }
        case 'size': return { ...r, size: f.value }
      }
    }
    changeSelected((e) => mapElementText(e, (b) => mapRuns(b, fn)))
  }, [changeSelected, editing, leadState])

  const paragraph = useCallback((fn: (p: Paragraph) => Paragraph) => {
    if (editing && textRef.current) { textRef.current.paragraphs(fn); return }
    changeSelected((e) => mapElementText(e, (b) => mapParagraphs(b, (p) => ({ ...fn(p), runs: p.runs }))))
  }, [changeSelected, editing])

  const setAnchor = useCallback((a: 'top' | 'middle' | 'bottom') => {
    const s = activeRef.current
    if (!s || !targets.length) return
    commitSlide(mapElements(s, targets, (e) => {
      if (e.type === 'shape') return { ...e, text: { ...(e.text ?? emptyBodyFor(e)), anchor: a === 'top' ? undefined : a } }
      return mapElementText(e, (b) => ({ ...b, anchor: a === 'top' ? undefined : a }))
    }))
  }, [commitSlide, emptyBodyFor, targets])

  // ── Inserting ────────────────────────────────────────────────────────────
  const insert = useCallback((els: SlideElement[], opts: { edit?: boolean; base?: PresentationBody } = {}) => {
    const s = activeRef.current
    if (!s || !els.length) return
    const b = opts.base ?? bodyRef.current
    const next = addElements(s, els)
    commit({ ...b, slides: b.slides.map((x) => (x.id === next.id ? next : x)) })
    setSelection(els.map((e) => e.id))
    setEditing(opts.edit ? { id: els[0].id } : null)
  }, [commit])

  const insertPictures = useCallback(async (files: File[]) => {
    let base = bodyRef.current
    const added: SlideElement[] = []
    for (const file of files) {
      try {
        let bytes: Uint8Array = new Uint8Array(await file.arrayBuffer())
        let mime = sniffMime(bytes)
        if (!mime || !/^image\/(png|jpeg|gif|webp)$/.test(mime)) { toast(td('deck.err.imageType')); continue }
        const smaller = await shrinkPicture(bytes, mime).catch(() => null)
        if (smaller) { bytes = smaller.bytes; mime = smaller.mime }
        const src = await dataUrl(bytes, mime)
        const size = await naturalSize(src)
        const stored = addMedia(base, src)
        if (!stored) { toast(td('deck.err.imageType')); continue }
        if (stored.body !== base && deckSize(stored.body) > MAX_DECK_JSON) { toast(td('deck.err.tooBig')); continue }
        base = stored.body
        const el = newImage(stored.ref, size.w, size.h, stageHeightOf(activeRef.current as Slide))
        added.push({ ...el, x: el.x + added.length * 16, y: el.y + added.length * 16 })
      } catch {
        toast(td('deck.err.imageRead'))
      }
    }
    if (added.length) insert(added, { base })
  }, [insert, td, toast])

  // ── Actions ──────────────────────────────────────────────────────────────
  const removeSelected = useCallback(() => {
    const s = activeRef.current
    if (!s || !liveSelection.length) return
    commitSlide(removeElements(s, liveSelection))
    setSelection([])
    setEditing(null)
  }, [commitSlide, liveSelection])

  const duplicate = useCallback(() => {
    const s = activeRef.current
    if (!s || !liveSelection.length) return
    const { slide, ids } = duplicateElements(s, liveSelection)
    commitSlide(slide)
    setSelection(ids)
  }, [commitSlide, liveSelection])

  const arrange = useCallback((z: ZOrder) => {
    const s = activeRef.current
    if (s && liveSelection.length) commitSlide(reorder(s, liveSelection, z))
  }, [commitSlide, liveSelection])

  const align = useCallback((m: AlignMode) => {
    const s = activeRef.current
    if (s && liveSelection.length) commitSlide(alignElements(s, liveSelection, m))
  }, [commitSlide, liveSelection])

  const nudge = useCallback((dx: number, dy: number) => {
    changeSelected((e) => ({ ...e, x: Math.round((e.x + dx) * 100) / 100, y: Math.round((e.y + dy) * 100) / 100 }), NUDGE_GROUP)
  }, [changeSelected])

  const goto = useCallback((delta: number) => {
    const i = Math.min(body.slides.length - 1, Math.max(0, activeIndex + delta))
    if (body.slides[i]) setActiveId(body.slides[i].id)
  }, [activeIndex, body.slides])

  const addSlide = useCallback(() => {
    const slide = newSlideLike(activeRef.current, bodyRef.current)
    const slides = [...bodyRef.current.slides]
    slides.splice(activeIndex + 1, 0, slide)
    commitSlides(slides)
    setActiveId(slide.id)
  }, [activeIndex, commitSlides])

  const download = useCallback(async () => {
    setDownloading(true)
    try {
      // Built from a re-validated copy: the writer trusts what it is given.
      const clean = localProvider.normalizeModel('presentation', bodyRef.current) as PresentationBody
      const blob = buildPptxFromDeck(await webpToPng(clean))
      const url = URL.createObjectURL(blob)
      const a = document.createElement('a')
      a.href = url
      a.download = `${fileSafe(title ?? '')}.pptx`
      document.body.appendChild(a)
      a.click()
      a.remove()
      window.setTimeout(() => URL.revokeObjectURL(url), 30_000)
    } catch {
      toast(td('deck.err.download'))
    } finally {
      setDownloading(false)
    }
  }, [td, title, toast])

  const actions: ToolbarActions = {
    undo: history.undo,
    redo: history.redo,
    insertText: () => {
      const el = newTextBox((STAGE_W - 480) / 2, stageH / 2 - 32, defaults)
      freshIds.current.add(el.id)
      insert([el], { edit: true })
    },
    insertShape: (preset) => insert([newShape(preset, STAGE_W / 2, stageH / 2, defaults)]),
    insertImage: () => fileRef.current?.click(),
    insertTable: (r, c) => insert([newTable(r, c, stageH, defaults)]),
    format,
    paragraph,
    anchor: setAnchor,
    fill: (f: Fill) => changeSelected((e) => {
      if (e.type === 'shape' && !isLine(e)) return { ...e, fill: f }
      if (e.type === 'table') return { ...e, rows: e.rows.map((r) => ({ ...r, cells: r.cells.map((c) => ({ ...c, fill: f.kind === 'none' ? undefined : f })) })) }
      return e
    }),
    stroke: (st: Stroke | null) => changeSelected((e) => (e.type === 'shape' || e.type === 'image' ? { ...e, stroke: st ?? undefined } : e)),
    arrange,
    align,
    distribute: (axis) => { const s = activeRef.current; if (s) commitSlide(distribute(s, liveSelection, axis)) },
    flip: (axis) => changeSelected((e) => (axis === 'h' ? { ...e, flipH: e.flipH ? undefined : true } : { ...e, flipV: e.flipV ? undefined : true })),
    duplicate,
    remove: removeSelected,
    background: (f, all) => {
      const set = (s: Slide): Slide => { const { background: _bg, ...rest } = s; return f ? { ...rest, background: f } : rest }
      commitSlides(bodyRef.current.slides.map((s) => (all || s.id === activeId ? set(s) : s)))
    },
  }

  // Document-level actions live in the document's header bar.
  const headerActions = (
    <>
      <Button
        size="sm"
        variant="ghost"
        onClick={() => { void download() }}
        disabled={downloading}
        title={td('deck.download')}
        aria-label={td('deck.download')}
        leadingIcon={<Download className="w-3.5 h-3.5" />}
      >
        {downloading ? td('deck.downloading') : '.pptx'}
      </Button>
      <Popover
        label={td('deck.present')}
        align="end"
        button={<span className="inline-flex items-center gap-1 text-xs font-medium text-content"><Play className="w-3.5 h-3.5" aria-hidden="true" />{td('deck.present')}</span>}
      >
        {(close) => (
          <div className="w-56">
            <MenuItem icon={<Play className="w-4 h-4" />} label={td('deck.presentStart')} shortcut="F5" onClick={() => { setPresenting({ startId: null }); close() }} />
            <MenuItem icon={<Play className="w-4 h-4" />} label={td('deck.presentCurrent')} shortcut="Shift+F5" onClick={() => { setPresenting({ startId: activeId }); close() }} />
          </div>
        )}
      </Popover>
    </>
  )

  // ── Keyboard ─────────────────────────────────────────────────────────────
  const onKeyDown = (e: React.KeyboardEvent) => {
    if (presenting || isTyping(e.target)) return
    const mod = e.ctrlKey || e.metaKey
    const k = e.key
    if (k === 'F5') { e.preventDefault(); setPresenting({ startId: e.shiftKey ? activeId : null }); return }
    if (mod && k.toLowerCase() === 'z') { e.preventDefault(); if (e.shiftKey) history.redo(); else history.undo(); return }
    if (mod && k.toLowerCase() === 'y') { e.preventDefault(); history.redo(); return }
    if (readOnly) {
      if (k === 'PageDown' || k === 'ArrowDown' || k === 'ArrowRight') { e.preventDefault(); goto(1) }
      if (k === 'PageUp' || k === 'ArrowUp' || k === 'ArrowLeft') { e.preventDefault(); goto(-1) }
      return
    }
    if (mod && k.toLowerCase() === 'm') { e.preventDefault(); addSlide(); return }
    if (mod && k.toLowerCase() === 'a') { e.preventDefault(); setSelection(elements.map((x) => x.id)); return }
    if (!liveSelection.length) {
      if (k === 'PageDown') { e.preventDefault(); goto(1) }
      if (k === 'PageUp') { e.preventDefault(); goto(-1) }
      return
    }
    if (k === 'Delete' || k === 'Backspace') { e.preventDefault(); removeSelected(); return }
    if (k === 'Escape') { e.preventDefault(); setSelection([]); return }
    if (mod && k.toLowerCase() === 'd') { e.preventDefault(); duplicate(); return }
    if (mod && (k === ']' || k === '[')) { e.preventDefault(); arrange(k === ']' ? (e.shiftKey ? 'front' : 'forward') : (e.shiftKey ? 'back' : 'backward')); return }
    if (mod && k.toLowerCase() === 'b') { e.preventDefault(); format({ kind: 'bold' }); return }
    if (mod && k.toLowerCase() === 'i') { e.preventDefault(); format({ kind: 'italic' }); return }
    if (mod && k.toLowerCase() === 'u') { e.preventDefault(); format({ kind: 'underline' }); return }
    const step = e.shiftKey ? 10 : 1
    if (k === 'ArrowLeft') { e.preventDefault(); nudge(-step, 0); return }
    if (k === 'ArrowRight') { e.preventDefault(); nudge(step, 0); return }
    if (k === 'ArrowUp') { e.preventDefault(); nudge(0, -step); return }
    if (k === 'ArrowDown') { e.preventDefault(); nudge(0, step); return }
    if ((k === 'Enter' || k === 'F2') && selectedEls.length === 1) {
      const el = selectedEls[0]
      if ((el.type === 'shape' && !isLine(el)) || el.type === 'table') {
        e.preventDefault()
        onEdit({ id: el.id, cell: el.type === 'table' ? [0, 0] : undefined, selectAll: true })
      }
    }
  }
  const onKeyUp = (e: React.KeyboardEvent) => { if (e.key.startsWith('Arrow')) history.seal() }

  // ── Clipboard (copy/cut/paste events: no permission prompts) ─────────────
  const onCopy = (e: React.ClipboardEvent) => {
    if (editing || isTyping(e.target) || !selectedEls.length) return
    e.preventDefault()
    e.clipboardData.setData(CLIP_TYPE_PLAIN, clipPayload(selectedEls, body))
    const text = selectedEls.map((x) => (x.type === 'shape' && x.text ? x.text.paragraphs.map((p) => p.runs.map((r) => r.text).join('')).join('\n') : '')).filter(Boolean).join('\n')
    if (text) e.clipboardData.setData('text/plain', text)
    pasteCount.current = 0
  }
  const onCut = (e: React.ClipboardEvent) => {
    if (editing || isTyping(e.target) || !selectedEls.length || readOnly) return
    onCopy(e)
    removeSelected()
  }
  const onPaste = (e: React.ClipboardEvent) => {
    if (editing || isTyping(e.target) || readOnly) return
    const data = e.clipboardData.getData(CLIP_TYPE_PLAIN)
    if (data) {
      e.preventDefault()
      pasteCount.current += 1
      const got = readClipPayload(data, bodyRef.current, 16 * pasteCount.current)
      if (!got) return
      if (deckSize(got.body) > MAX_DECK_JSON) { toast(td('deck.err.tooBig')); return }
      insert(got.elements, { base: got.body })
      return
    }
    const files = Array.from(e.clipboardData.files).filter((f) => f.type.startsWith('image/'))
    if (files.length) { e.preventDefault(); void insertPictures(files); return }
    const text = e.clipboardData.getData('text/plain')
    if (text.trim()) {
      e.preventDefault()
      const el = newTextBox((STAGE_W - 480) / 2, stageH / 2 - 32, defaults)
      const lines = text.replace(/\r\n?/g, '\n').split('\n').slice(0, 200)
      const run = el.text?.paragraphs[0].runs[0] ?? { text: '' }
      insert([{ ...el, h: Math.min(stageH * 0.8, 40 + lines.length * 34), text: { ...el.text, paragraphs: lines.map((l) => ({ runs: [{ ...run, text: l }] })) } }])
    }
  }

  // ── Notes ────────────────────────────────────────────────────────────────
  const setNotes = (v: string) => {
    if (!active) return
    const { notes: _n, ...rest } = active
    commitSlide(v ? { ...rest, notes: v.slice(0, 20000) } : rest, `notes:${active.id}`)
  }

  const shown = preview ?? active
  const selectionShapes = selectedEls.filter((e) => e.type === 'shape' && !isLine(e)) as ShapeElement[]
  const firstShape = selectedEls.find((e) => e.type === 'shape' || e.type === 'image') as ShapeElement | undefined
  const textTarget = editing ? elements.find((e) => e.id === editing.id) : selectedEls.find((e) => e.type === 'shape' || e.type === 'table')
  const anchorNow = textTarget?.type === 'shape' ? textTarget.text?.anchor ?? (textTarget.fill.kind !== 'none' && !textTarget.text ? 'middle' : 'top')
    : textTarget?.type === 'table' && editing?.cell ? textTarget.rows[editing.cell[0]]?.cells[editing.cell[1]]?.text?.anchor ?? 'top' : undefined

  return (
    <div
      ref={rootRef}
      tabIndex={-1}
      onKeyDown={onKeyDown}
      onKeyUp={onKeyUp}
      onCopy={onCopy}
      onCut={onCut}
      onPaste={onPaste}
      className="flex h-full min-h-0 w-full bg-surface-base outline-none"
    >
      <Rail
        body={body}
        deck={deck}
        activeId={activeId}
        readOnly={readOnly}
        labels={{
          rail: td('deck.rail.label'), add: t('workspace.deck.addSlide'), more: td('deck.rail.more'),
          duplicate: td('deck.rail.duplicate'), hide: td('deck.hide'), unhide: td('deck.unhide'), hidden: td('deck.rail.hidden'),
          moveUp: t('workspace.deck.moveUp'), moveDown: t('workspace.deck.moveDown'), remove: t('workspace.deck.deleteSlide'),
        }}
        actions={{
          select: setActiveId,
          add: addSlide,
          duplicate: (id) => {
            const i = body.slides.findIndex((s) => s.id === id)
            if (i < 0) return
            const copy = duplicateSlide(body.slides[i])
            const slides = [...body.slides]
            slides.splice(i + 1, 0, copy)
            commitSlides(slides)
            setActiveId(copy.id)
          },
          remove: (id) => {
            if (body.slides.length <= 1) return
            const i = body.slides.findIndex((s) => s.id === id)
            const slides = body.slides.filter((s) => s.id !== id)
            commitSlides(slides)
            if (id === activeId) setActiveId(slides[Math.max(0, i - 1)].id)
          },
          toggleHidden: (id) => commitSlides(body.slides.map((s) => (s.id === id ? { ...s, hidden: s.hidden ? undefined : true } : s))),
          move: (from, to) => commitSlides(moveSlide(body.slides, from, Math.max(0, Math.min(body.slides.length - 1, to)))),
        }}
      />

      <div className="flex-1 min-w-0 flex flex-col">
        {actionsHost && createPortal(headerActions, actionsHost)}
        {!readOnly && (
          <Toolbar
            t={td}
            actions={actions}
            canUndo={history.canUndo}
            canRedo={history.canRedo}
            textEnabled={!!editing || selectedEls.some((e) => e.type === 'table' || (e.type === 'shape' && !isLine(e)))}
            shapeEnabled={selectedEls.length > 0}
            selectionCount={selectedEls.length}
            textState={ts}
            fill={selectionShapes[0]?.fill}
            stroke={firstShape?.stroke}
            anchor={anchorNow}
            background={active?.background}
            fonts={fonts}
            deckColors={deckColors}
          />
        )}

        {/* The slide, fitted to the space. Clicking around it clears the selection. */}
        <div
          ref={areaRef}
          className="relative flex-1 min-h-0 overflow-auto"
          onPointerDown={(e) => {
            if (e.target !== e.currentTarget && !(e.target as HTMLElement).dataset?.stageGap) return
            if (editing) onEdit(null)
            setSelection([])
            focusEditor()
          }}
          onDragOver={(e) => { if (!readOnly && Array.from(e.dataTransfer.items).some((i) => i.kind === 'file')) e.preventDefault() }}
          onDrop={(e) => {
            if (readOnly) return
            const files = Array.from(e.dataTransfer.files).filter((f) => f.type.startsWith('image/'))
            if (files.length) { e.preventDefault(); void insertPictures(files) }
          }}
        >
          <div data-stage-gap="1" className="min-h-full flex items-center justify-center" style={{ padding: pad }}>
            {shown && area.w > 0 && (
              <div style={{ width: stageWidth }} className="shrink-0">
                <SlideStage
                  slide={shown}
                  deck={deck}
                  hideTextOf={editKey(editing)}
                  onScale={setScale}
                  className="w-full rounded-sm shadow-md ring-1 ring-black/5"
                >
                  {!readOnly && (
                    <EditorCanvas
                      slide={active as Slide}
                      stageH={stageH}
                      pxPerPt={pxPerPt}
                      scale={scale}
                      selection={liveSelection}
                      editing={editing}
                      onSelect={setSelection}
                      onEdit={onEdit}
                      onPreview={setPreview}
                      onCommit={(s) => commitSlide(s)}
                      onText={onText}
                      onTextState={setTextState}
                      textRef={textRef}
                      emptyBodyFor={emptyBodyFor}
                      focusEditor={focusEditor}
                      labels={{ title: td('deck.prompt.title'), body: td('deck.prompt.body'), editing: td('deck.editingText'), rotate: td('deck.rotate') }}
                    />
                  )}
                </SlideStage>
              </div>
            )}
          </div>
          {notice && (
            <div role="status" className="sticky bottom-3 mx-auto w-fit max-w-[90%] flex items-start gap-2 rounded-lg border border-line bg-surface shadow-md px-3 py-2 text-sm text-content">
              <span>{notice}</span>
              <button type="button" onClick={() => setNotice(null)} aria-label={t('common.close')} className="text-content-muted hover:text-content"><X className="w-4 h-4" /></button>
            </div>
          )}
        </div>

        {/* Speaker notes */}
        {active && (
          <div className="shrink-0 border-t border-line bg-surface">
            <button
              type="button"
              onClick={() => setNotesOpen((o) => !o)}
              aria-expanded={notesOpen}
              className="w-full flex items-center gap-1.5 px-3 py-1.5 text-xs text-content-secondary hover:text-content"
            >
              <StickyNote className="w-3.5 h-3.5" aria-hidden="true" />
              {td('deck.notes')}
              <span className="ml-auto tabular-nums text-content-tertiary">
                {t('workspace.deck.slideOf', { n: String(activeIndex + 1), total: String(body.slides.length) })}
              </span>
              {notesOpen ? <ChevronDown className="w-3.5 h-3.5" aria-label={td('deck.notesHide')} /> : <ChevronUp className="w-3.5 h-3.5" aria-label={td('deck.notesShow')} />}
            </button>
            {notesOpen && (
              <textarea
                value={active.notes ?? ''}
                readOnly={readOnly}
                onChange={(e) => setNotes(e.target.value)}
                placeholder={readOnly ? '' : td('deck.notesPlaceholder')}
                aria-label={td('deck.notes')}
                rows={3}
                className={cn('block w-full resize-y min-h-[56px] max-h-[40vh] px-3 pb-2 bg-transparent outline-none text-sm text-content placeholder:text-content-muted')}
              />
            )}
          </div>
        )}
      </div>

      <input
        ref={fileRef}
        type="file"
        accept="image/png,image/jpeg,image/gif,image/webp"
        multiple
        className="hidden"
        onChange={(e) => {
          const files = Array.from(e.target.files ?? [])
          e.target.value = ''
          if (files.length) void insertPictures(files)
        }}
      />

      {presenting && (
        <Present
          body={body}
          deck={deck}
          startId={presenting.startId}
          onExit={(last) => { setPresenting(null); if (last) setActiveId(last); window.setTimeout(focusEditor, 0) }}
          labels={{
            exit: td('deck.present.exit'), next: td('deck.present.next'), prev: td('deck.present.prev'), end: td('deck.present.end'),
            counter: (n, total) => td('deck.present.counter', { n, total }),
          }}
        />
      )}
    </div>
  )
}
