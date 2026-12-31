// deck/EditorCanvas.tsx — selecting and arranging things on the slide.
//
// Drawn inside the scaled stage (SlideStage children), so everything here is
// in stage pixels and lines up with the slide exactly. Each element gets an
// invisible hit area in paint order (the topmost wins, as in PowerPoint);
// the selected one gets a frame with eight resize handles and a rotate
// handle. Moving snaps to the slide's edges and centre and to other
// elements' edges and centres, with guides; Alt turns snapping off and Shift
// keeps the move on one axis. A gesture previews live and is committed once,
// at the end, as one undo step.

import { useCallback, useEffect, useRef, useState, type CSSProperties, type ReactNode } from 'react'
import type { Slide } from '../../../../utils/workspace/localProvider'
import type { ShapeElement, SlideElement, TableElement, TextBody } from '../../../../utils/workspace/slides/model'
import { STAGE_W } from '../../../../utils/workspace/slides/model'
import { LINE_PRESETS, textRect } from '../../../../utils/workspace/slides/geometry'
import { aabb, elementsOf, hasText, unionBox, withElements, type Box } from './ops'
import { tableCells } from './render'
import TextEditor, { type TextEditorHandle, type TextFrame, type TextState } from './TextEditor'

export interface EditTarget {
  id: string
  /** Table cell being edited: [row, column]. */
  cell?: [number, number]
  caretAt?: { clientX: number; clientY: number } | null
  selectAll?: boolean
}

export const editKey = (t: EditTarget | null) => (t ? (t.cell ? `${t.id}:${t.cell[0]}:${t.cell[1]}` : t.id) : null)

interface Props {
  slide: Slide
  stageH: number
  pxPerPt: number
  /** stage px → screen px */
  scale: number
  selection: string[]
  editing: EditTarget | null
  onSelect: (ids: string[]) => void
  onEdit: (t: EditTarget | null) => void
  onPreview: (s: Slide | null) => void
  onCommit: (s: Slide) => void
  onText: (t: EditTarget, body: TextBody) => void
  onTextState: (s: TextState | null) => void
  textRef: React.RefObject<TextEditorHandle>
  /** A text body for a shape that has none yet, in the deck's style. */
  emptyBodyFor: (e: ShapeElement) => TextBody
  focusEditor: () => void
  labels: { title: string; body: string; editing: string; rotate: string }
}

type Gesture =
  | {
      kind: 'move'; x0: number; y0: number; cx0: number; cy0: number; moved: boolean
      starts: Map<string, { x: number; y: number }>; box: Box; xs: number[]; ys: number[]
      clickedId: string; wasAlone: boolean; pointer: { clientX: number; clientY: number }
    }
  | { kind: 'resize'; el: SlideElement; hx: number; hy: number; x0: number; y0: number }
  | { kind: 'rotate'; el: SlideElement }
  | { kind: 'marquee'; x0: number; y0: number; additive: boolean; base: string[] }

/**
 * Selection colour. Deliberately not a theme token: the canvas shows the
 * document, whose colours are the author's, and the selection must read on
 * any slide whatever accent or theme the app uses (as in Office and Slides).
 */
const SEL = '#1a73e8'

const HANDLES: [number, number][] =[[-1, -1], [0, -1], [1, -1], [1, 0], [1, 1], [0, 1], [-1, 1], [-1, 0]]
const CURSORS = ['ew-resize', 'nwse-resize', 'ns-resize', 'nesw-resize']
const round2 = (n: number) => Math.round(n * 100) / 100

const isLine = (e: SlideElement) => e.type === 'shape' && 'preset' in e.geom && LINE_PRESETS.has(e.geom.preset)
const canHoldText = (e: SlideElement) => (e.type === 'shape' && !isLine(e)) || e.type === 'table'

function cursorFor(hx: number, hy: number, rot: number): string {
  const base = (Math.atan2(hy, hx) * 180) / Math.PI + rot
  const idx = Math.round((((base % 180) + 180) % 180) / 45) % 4
  return CURSORS[idx]
}

/** The new box when one handle is dragged, keeping the opposite side in place. */
function resized(el: SlideElement, hx: number, hy: number, dx: number, dy: number, keepAspect: boolean): Box {
  const th = ((el.rot ?? 0) * Math.PI) / 180
  const cos = Math.cos(th), sin = Math.sin(th)
  const lx = dx * cos + dy * sin
  const ly = -dx * sin + dy * cos
  let w = hx ? el.w + hx * lx : el.w
  let h = hy ? el.h + hy * ly : el.h
  if (keepAspect && hx && hy && el.w > 0 && el.h > 0) {
    const s = Math.max(w / el.w, h / el.h)
    w = el.w * s
    h = el.h * s
  }
  w = Math.max(el.w === 0 && !hx ? 0 : 4, w)
  h = Math.max(el.h === 0 && !hy ? 0 : 4, h)
  const clx = (hx * (w - el.w)) / 2, cly = (hy * (h - el.h)) / 2
  const cx = el.x + el.w / 2 + clx * cos - cly * sin
  const cy = el.y + el.h / 2 + clx * sin + cly * cos
  return { x: round2(cx - w / 2), y: round2(cy - h / 2), w: round2(w), h: round2(h) }
}

function applyBox(el: SlideElement, b: Box): SlideElement {
  if (el.type !== 'table') return { ...el, ...b }
  const sx = el.w > 0 ? b.w / el.w : 1, sy = el.h > 0 ? b.h / el.h : 1
  return { ...el, ...b, cols: el.cols.map((c) => round2(c * sx)), rows: el.rows.map((r) => ({ ...r, h: round2(r.h * sy) })) } as TableElement
}

/** A point on the stage, in an element's own (unrotated) coordinates. */
function toLocal(e: SlideElement, x: number, y: number): { x: number; y: number } {
  const th = (-(e.rot ?? 0) * Math.PI) / 180
  const cx = e.x + e.w / 2, cy = e.y + e.h / 2
  const dx = x - cx, dy = y - cy
  return { x: dx * Math.cos(th) - dy * Math.sin(th) + e.w / 2, y: dx * Math.sin(th) + dy * Math.cos(th) + e.h / 2 }
}

function cellAt(t: TableElement, x: number, y: number): [number, number] | undefined {
  const p = toLocal(t, x, y)
  const hit = tableCells(t).find((c) => p.x >= c.x && p.x <= c.x + c.w && p.y >= c.y && p.y <= c.y + c.h)
  return hit ? [hit.r, hit.c] : undefined
}

export default function EditorCanvas({
  slide, stageH, pxPerPt, scale, selection, editing, onSelect, onEdit, onPreview, onCommit,
  onText, onTextState, textRef, emptyBodyFor, focusEditor, labels,
}: Props) {
  const rootRef = useRef<HTMLDivElement>(null)
  const gesture = useRef<Gesture | null>(null)
  const [preview, setPreview] = useState<Slide | null>(null)
  const previewRef = useRef<Slide | null>(null)
  const [guides, setGuides] = useState<{ x: number | null; y: number | null }>({ x: null, y: null })
  const [marquee, setMarquee] = useState<Box | null>(null)
  const k = scale > 0 ? 1 / scale : 1 // one screen pixel, in stage px

  const shown = preview ?? slide
  const elements = elementsOf(shown)
  const selected = new Set(selection)

  const stagePoint = useCallback((clientX: number, clientY: number) => {
    const r = rootRef.current?.getBoundingClientRect()
    if (!r || !r.width) return { x: 0, y: 0 }
    const s = r.width / STAGE_W
    return { x: (clientX - r.left) / s, y: (clientY - r.top) / s }
  }, [])

  const show = useCallback((s: Slide | null) => { previewRef.current = s; setPreview(s); onPreview(s) }, [onPreview])

  // ── Gesture loop ─────────────────────────────────────────────────────────
  // The window listeners are stable functions that call the latest handlers:
  // the selection changes during a marquee, and re-registering on every
  // render would drop the gesture halfway.
  const moveRef = useRef<(ev: PointerEvent) => void>(() => {})
  const upRef = useRef<() => void>(() => {})
  const onMove = useCallback((ev: PointerEvent) => moveRef.current(ev), [])
  const onUp = useCallback(() => upRef.current(), [])

  moveRef.current = (ev: PointerEvent) => {
    const g = gesture.current
    if (!g) return
    const p = stagePoint(ev.clientX, ev.clientY)
    if (g.kind === 'move') {
      if (!g.moved && Math.hypot(ev.clientX - g.cx0, ev.clientY - g.cy0) < 3) return
      g.moved = true
      let dx = p.x - g.x0, dy = p.y - g.y0
      if (ev.shiftKey) { if (Math.abs(dx) > Math.abs(dy)) dy = 0; else dx = 0 }
      let gx: number | null = null, gy: number | null = null
      if (!ev.altKey) {
        const tol = 6 * k
        const best = (pos: number[], targets: number[]) => {
          let hit: { d: number; t: number } | null = null
          for (const q of pos) for (const t of targets) {
            const d = t - q
            if (Math.abs(d) <= tol && (!hit || Math.abs(d) < Math.abs(hit.d))) hit = { d, t }
          }
          return hit
        }
        const b = g.box
        const sx = ev.shiftKey && dx === 0 ? null : best([b.x + dx, b.x + dx + b.w / 2, b.x + dx + b.w], g.xs)
        const sy = ev.shiftKey && dy === 0 ? null : best([b.y + dy, b.y + dy + b.h / 2, b.y + dy + b.h], g.ys)
        if (sx) { dx += sx.d; gx = sx.t }
        if (sy) { dy += sy.d; gy = sy.t }
      }
      setGuides({ x: gx, y: gy })
      const els = elementsOf(slide).map((e) => {
        const s0 = g.starts.get(e.id)
        return s0 ? { ...e, x: round2(s0.x + dx), y: round2(s0.y + dy) } : e
      })
      show({ ...slide, elements: els })
    } else if (g.kind === 'resize') {
      const keep = g.el.type === 'image' ? !ev.shiftKey : ev.shiftKey
      const box = resized(g.el, g.hx, g.hy, p.x - g.x0, p.y - g.y0, keep)
      show({ ...slide, elements: elementsOf(slide).map((e) => (e.id === g.el.id ? applyBox(e, box) : e)) })
    } else if (g.kind === 'rotate') {
      const cx = g.el.x + g.el.w / 2, cy = g.el.y + g.el.h / 2
      let deg = (Math.atan2(p.y - cy, p.x - cx) * 180) / Math.PI + 90
      if (ev.shiftKey) deg = Math.round(deg / 15) * 15
      else { const near = Math.round(deg / 90) * 90; if (Math.abs(deg - near) < 4) deg = near }
      deg = ((deg % 360) + 360) % 360
      show({ ...slide, elements: elementsOf(slide).map((e) => (e.id === g.el.id ? { ...e, rot: deg ? round2(deg) : undefined } : e)) })
    } else if (g.kind === 'marquee') {
      const box = { x: Math.min(g.x0, p.x), y: Math.min(g.y0, p.y), w: Math.abs(p.x - g.x0), h: Math.abs(p.y - g.y0) }
      setMarquee(box)
      const inside = elementsOf(slide).filter((e) => {
        const b = aabb(e)
        return b.x >= box.x && b.y >= box.y && b.x + b.w <= box.x + box.w && b.y + b.h <= box.y + box.h
      }).map((e) => e.id)
      onSelect(g.additive ? [...new Set([...g.base, ...inside])] : inside)
    }
  }

  upRef.current = () => {
    const g = gesture.current
    gesture.current = null
    window.removeEventListener('pointermove', onMove)
    window.removeEventListener('pointerup', onUp)
    window.removeEventListener('pointercancel', onUp)
    setGuides({ x: null, y: null })
    setMarquee(null)
    if (!g) return
    if (g.kind === 'move' && !g.moved) {
      show(null)
      // A second click on the only selected element starts typing in it.
      const el = elementsOf(slide).find((e) => e.id === g.clickedId)
      if (g.wasAlone && el && canHoldText(el)) {
        const p = stagePoint(g.pointer.clientX, g.pointer.clientY)
        onEdit({ id: el.id, cell: el.type === 'table' ? cellAt(el, p.x, p.y) : undefined, caretAt: g.pointer })
      }
      return
    }
    if (g.kind === 'marquee') return
    const done = previewRef.current
    show(null)
    if (done) onCommit(withElements(slide, elementsOf(done)))
  }

  useEffect(() => () => {
    window.removeEventListener('pointermove', onMove)
    window.removeEventListener('pointerup', onUp)
    window.removeEventListener('pointercancel', onUp)
  }, [onMove, onUp])

  const begin = (g: Gesture) => {
    gesture.current = g
    window.addEventListener('pointermove', onMove)
    window.addEventListener('pointerup', onUp)
    window.addEventListener('pointercancel', onUp)
  }

  // ── Starting gestures ──────────────────────────────────────────────────────
  const downOnElement = (ev: React.PointerEvent, el: SlideElement) => {
    if (ev.button !== 0) return
    ev.stopPropagation()
    if (editing?.id === el.id) {
      // Clicks around the text keep editing; in a table, another cell is edited.
      if (el.type === 'table') {
        const p = stagePoint(ev.clientX, ev.clientY)
        const cell = cellAt(el, p.x, p.y)
        if (cell) onEdit({ id: el.id, cell, caretAt: { clientX: ev.clientX, clientY: ev.clientY } })
      }
      return
    }
    focusEditor()
    if (editing) onEdit(null)
    const additive = ev.shiftKey || ev.ctrlKey || ev.metaKey
    let next = selection
    if (additive) {
      next = selected.has(el.id) ? selection.filter((id) => id !== el.id) : [...selection, el.id]
      onSelect(next)
      if (!next.includes(el.id)) return
    } else if (!selected.has(el.id)) {
      next = [el.id]
      onSelect(next)
    }
    const all = elementsOf(slide)
    const moving = all.filter((e) => next.includes(e.id))
    const others = all.filter((e) => !next.includes(e.id)).map(aabb)
    const p = stagePoint(ev.clientX, ev.clientY)
    begin({
      kind: 'move', x0: p.x, y0: p.y, cx0: ev.clientX, cy0: ev.clientY, moved: false,
      starts: new Map(moving.map((e) => [e.id, { x: e.x, y: e.y }])),
      box: unionBox(moving.map(aabb)) ?? { x: 0, y: 0, w: 0, h: 0 },
      xs: [0, STAGE_W / 2, STAGE_W, ...others.flatMap((b) => [b.x, b.x + b.w / 2, b.x + b.w])],
      ys: [0, stageH / 2, stageH, ...others.flatMap((b) => [b.y, b.y + b.h / 2, b.y + b.h])],
      clickedId: el.id,
      wasAlone: !additive && selection.length === 1 && selection[0] === el.id && editing?.id !== el.id,
      pointer: { clientX: ev.clientX, clientY: ev.clientY },
    })
  }

  const doubleClick = (ev: React.MouseEvent, el: SlideElement) => {
    ev.stopPropagation()
    if (!canHoldText(el)) return
    const p = stagePoint(ev.clientX, ev.clientY)
    onSelect([el.id])
    onEdit({ id: el.id, cell: el.type === 'table' ? cellAt(el, p.x, p.y) : undefined, caretAt: { clientX: ev.clientX, clientY: ev.clientY } })
  }

  const downOnBackground = (ev: React.PointerEvent) => {
    if (ev.button !== 0) return
    focusEditor()
    if (editing) onEdit(null)
    const additive = ev.shiftKey || ev.ctrlKey || ev.metaKey
    if (!additive) onSelect([])
    const p = stagePoint(ev.clientX, ev.clientY)
    begin({ kind: 'marquee', x0: p.x, y0: p.y, additive, base: additive ? selection : [] })
  }

  const downOnHandle = (ev: React.PointerEvent, el: SlideElement, hx: number, hy: number) => {
    if (ev.button !== 0) return
    ev.stopPropagation()
    const p = stagePoint(ev.clientX, ev.clientY)
    begin({ kind: 'resize', el, hx, hy, x0: p.x, y0: p.y })
  }

  const downOnRotate = (ev: React.PointerEvent, el: SlideElement) => {
    if (ev.button !== 0) return
    ev.stopPropagation()
    begin({ kind: 'rotate', el })
  }

  // ── Text editing ───────────────────────────────────────────────────────────
  const editEl = editing ? elementsOf(slide).find((e) => e.id === editing.id) : undefined
  let editor: ReactNode = null
  if (editing && editEl) {
    let body: TextBody | undefined
    let frame: TextFrame | null = null
    const outer = { x: editEl.x, y: editEl.y, w: editEl.w, h: editEl.h, rot: editEl.rot }
    if (editEl.type === 'shape') {
      body = editEl.text ?? emptyBodyFor(editEl)
      frame = { outer, inner: textRect(editEl.geom, editEl.w, editEl.h) }
    } else if (editEl.type === 'table' && editing.cell) {
      const [r, c] = editing.cell
      const box = tableCells(editEl).find((x) => x.r === r && x.c === c)
      const cell = editEl.rows[r]?.cells[c]
      if (box && cell) {
        body = cell.text ?? { paragraphs: [{ runs: [{ text: '', size: 16 }] }], anchor: 'middle' }
        frame = { outer, inner: { x: box.x, y: box.y, w: box.w, h: box.h } }
      }
    }
    if (body && frame) {
      editor = (
        <TextEditor
          key={editKey(editing) ?? ''}
          ref={textRef}
          body={body}
          frame={frame}
          pxPerPt={pxPerPt}
          caretAt={editing.caretAt}
          selectAll={editing.selectAll}
          onChange={(b) => onText(editing, b)}
          onExit={() => onEdit(null)}
          onState={onTextState}
          label={labels.editing}
        />
      )
    }
  }

  // ── Drawing ────────────────────────────────────────────────────────────────
  const frameStyle = (e: SlideElement, extra: CSSProperties = {}): CSSProperties => ({
    position: 'absolute', left: e.x, top: e.y, width: Math.max(e.w, 0), height: Math.max(e.h, 0),
    transform: e.rot ? `rotate(${e.rot}deg)` : undefined, ...extra,
  })
  const one = selection.length === 1 ? elements.find((e) => e.id === selection[0]) : undefined
  const hs = 9 * k

  return (
    <div
      ref={rootRef}
      onPointerDown={downOnBackground}
      style={{ position: 'absolute', left: 0, top: 0, width: STAGE_W, height: stageH, touchAction: 'none' }}
    >
      {/* Hit areas, in paint order: the topmost element gets the click. */}
      {elements.map((e) => {
        const thin = Math.max(8 * k, 0)
        const st = frameStyle(e, {
          cursor: editing?.id === e.id ? 'text' : 'move',
          ...(e.h < thin ? { top: e.y + e.h / 2 - thin / 2, height: thin } : {}),
          ...(e.w < thin ? { left: e.x + e.w / 2 - thin / 2, width: thin } : {}),
        })
        return (
          <div
            key={e.id}
            data-el={e.id}
            style={st}
            onPointerDown={(ev) => downOnElement(ev, e)}
            onDoubleClick={(ev) => doubleClick(ev, e)}
          />
        )
      })}

      {/* Empty placeholders say what goes in them (only here, never in the show). */}
      {elements.map((e) => {
        if (e.type !== 'shape' || !e.ph || hasText(e.text) || editing?.id === e.id) return null
        const prompt = e.ph === 'title' || e.ph === 'ctrTitle' ? labels.title : e.ph === 'body' || e.ph === 'obj' || e.ph === 'subTitle' ? labels.body : null
        if (!prompt) return null
        return (
          <div
            key={`ph-${e.id}`}
            style={frameStyle(e, {
              pointerEvents: 'none', border: `${k}px dashed rgba(100,116,139,0.7)`, display: 'flex',
              alignItems: e.text?.anchor === 'middle' ? 'center' : e.text?.anchor === 'bottom' ? 'flex-end' : 'flex-start',
              justifyContent: 'flex-start', padding: 10, color: 'rgba(100,116,139,0.9)',
              fontSize: e.ph === 'title' || e.ph === 'ctrTitle' ? 40 : 26, fontFamily: 'inherit', boxSizing: 'border-box',
            })}
          >
            {prompt}
          </div>
        )
      })}

      {/* Selection frames. */}
      {elements.filter((e) => selected.has(e.id)).map((e) => (
        <div
          key={`sel-${e.id}`}
          style={frameStyle(e, {
            pointerEvents: 'none',
            outline: `${1.5 * k}px ${editing?.id === e.id ? 'dashed' : 'solid'} ${SEL}`,
            outlineOffset: 0,
            // A light halo outside the line, so it reads on a dark slide too.
            boxShadow: `0 0 0 ${3 * k}px rgba(255,255,255,0.55)`,
          })}
        />
      ))}

      {/* Handles on a single selection that is not being typed in. */}
      {one && editing?.id !== one.id && !preview && (
        <div style={frameStyle(one, { pointerEvents: 'none' })}>
          {HANDLES.map(([hx, hy]) => (
            <div
              key={`${hx},${hy}`}
              onPointerDown={(ev) => downOnHandle(ev, one, hx, hy)}
              style={{
                position: 'absolute', left: `${((hx + 1) / 2) * 100}%`, top: `${((hy + 1) / 2) * 100}%`,
                width: hs, height: hs, transform: 'translate(-50%, -50%)', pointerEvents: 'auto',
                background: '#ffffff', border: `${1.5 * k}px solid ${SEL}`, borderRadius: hx && hy ? '50%' : 2 * k,
                cursor: cursorFor(hx, hy, one.rot ?? 0), boxSizing: 'border-box',
              }}
            />
          ))}
          {!isLine(one) && (
            <>
              <div style={{ position: 'absolute', left: '50%', top: -22 * k, width: 1.5 * k, height: 22 * k, background: SEL, transform: 'translateX(-50%)' }} />
              <div
                onPointerDown={(ev) => downOnRotate(ev, one)}
                title={labels.rotate}
                style={{
                  position: 'absolute', left: '50%', top: -26 * k, width: 12 * k, height: 12 * k, transform: 'translate(-50%, -50%)',
                  pointerEvents: 'auto', background: '#ffffff', border: `${1.5 * k}px solid ${SEL}`, borderRadius: '50%',
                  cursor: 'grab', boxSizing: 'border-box',
                }}
              />
            </>
          )}
        </div>
      )}

      {guides.x !== null && <div style={{ position: 'absolute', left: guides.x - 0.5 * k, top: 0, width: k, height: stageH, background: '#e11d48', pointerEvents: 'none' }} />}
      {guides.y !== null && <div style={{ position: 'absolute', top: guides.y - 0.5 * k, left: 0, height: k, width: STAGE_W, background: '#e11d48', pointerEvents: 'none' }} />}
      {marquee && (
        <div style={{ position: 'absolute', left: marquee.x, top: marquee.y, width: marquee.w, height: marquee.h, border: `${k}px solid ${SEL}`, background: 'rgba(37,99,235,0.08)', pointerEvents: 'none' }} />
      )}

      {editor}
    </div>
  )
}
