// deck/TextEditor.tsx — typing on the slide, in place.
//
// A contentEditable laid over the text being edited, styled exactly like the
// renderer draws it (the slide hides that text meanwhile). The browser does
// the typing, selection, Enter/Shift+Enter, its own undo and the formatting
// commands; after every change the DOM is read back into runs (textDom.ts).
// Paste is plain text only, so nothing foreign gets into the DOM.

import { useCallback, useEffect, useImperativeHandle, useLayoutEffect, useRef, forwardRef, type CSSProperties } from 'react'
import { caretIn, putCaret } from '../../../../utils/caret'
import type { Paragraph, Run, TextBody } from '../../../../utils/workspace/slides/model'
import { buildDom, decorateParagraph, ensureEditorCss, paragraphElements, readDom, readParaProps, renumber } from './textDom'
import { fontStack } from './render'

export interface TextState {
  font?: string
  size?: number
  color?: string
  bold: boolean
  italic: boolean
  underline: boolean
  strike: boolean
  align: Paragraph['align']
  bullet?: 'char' | 'number'
}

export interface TextEditorHandle {
  /** Applies a run-level format to the selected text. */
  format: (what: RunFormat) => void
  /** Changes the paragraphs the selection touches. */
  paragraphs: (fn: (p: Paragraph) => Paragraph) => void
  state: () => TextState | null
  focus: () => void
}

export type RunFormat =
  | { kind: 'bold' | 'italic' | 'underline' | 'strike' }
  | { kind: 'color' | 'highlight'; value: string }
  | { kind: 'font'; value: string }
  | { kind: 'size'; value: number }

export interface TextFrame {
  /** The element's box on the stage, with its rotation. */
  outer: { x: number; y: number; w: number; h: number; rot?: number; flipH?: boolean; flipV?: boolean }
  /** Where the text sits inside it, before insets. */
  inner: { x: number; y: number; w: number; h: number }
}

interface Props {
  body: TextBody
  frame: TextFrame
  pxPerPt: number
  /** Where the editing began (a click), to put the caret there. */
  caretAt?: { clientX: number; clientY: number } | null
  selectAll?: boolean
  onChange: (body: TextBody) => void
  onExit: () => void
  onState?: (s: TextState | null) => void
  label: string
}

const TextEditor = forwardRef<TextEditorHandle, Props>(function TextEditor(
  { body, frame, pxPerPt, caretAt, selectAll, onChange, onExit, onState, label },
  ref,
) {
  const edRef = useRef<HTMLDivElement>(null)
  const saved = useRef<Range | null>(null)
  const baseRef = useRef(body)
  baseRef.current = body
  const onChangeRef = useRef(onChange)
  onChangeRef.current = onChange
  const onStateRef = useRef(onState)
  onStateRef.current = onState

  // Built once: from here on the browser owns the DOM until editing ends, or
  // until another text comes from outside.
  const inBox = useRef(body)
  useLayoutEffect(() => {
    const ed = edRef.current
    if (!ed) return
    ensureEditorCss()
    buildDom(ed, body, pxPerPt)
    ed.focus({ preventScroll: true })
    try {
      document.execCommand('styleWithCSS', false, 'true')
      document.execCommand('defaultParagraphSeparator', false, 'div')
    } catch { /* older engines: plain tags instead of styled spans, still parsed */ }
    const sel = window.getSelection()
    if (!sel) return
    let range: Range | null = null
    if (caretAt && !selectAll) {
      const doc = document as Document & { caretRangeFromPoint?: (x: number, y: number) => Range | null }
      const r = doc.caretRangeFromPoint?.(caretAt.clientX, caretAt.clientY) ?? null
      if (r && ed.contains(r.startContainer)) range = r
    }
    if (!range) {
      range = document.createRange()
      range.selectNodeContents(ed)
      if (!selectAll) range.collapse(false)
    }
    sel.removeAllRanges()
    sel.addRange(range)
    saved.current = range.cloneRange()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  // Somebody else changed this very text, or a step was undone. Without this the
  // next key pressed would send the old text over it.
  useLayoutEffect(() => {
    const ed = edRef.current
    if (!ed || body === inBox.current) return
    const same = JSON.stringify(body) === JSON.stringify(inBox.current)
    inBox.current = body
    if (same) return
    const caret = caretIn(ed)
    buildDom(ed, body, pxPerPt)
    if (caret === null) return
    putCaret(ed, caret)
    saved.current = window.getSelection()?.getRangeAt(0).cloneRange() ?? null
  }, [body, pxPerPt])

  const emit = useCallback(() => {
    const ed = edRef.current
    if (!ed) return
    renumber(ed)
    inBox.current = readDom(ed, baseRef.current, pxPerPt)
    onChangeRef.current(inBox.current)
  }, [pxPerPt])

  /**
   * Puts the selection back before a command. The live selection wins while it
   * is still inside the editor (a toolbar button never takes it away, and the
   * browser reports selection changes late); the saved one is for when focus
   * really moved, to the font list or the size box.
   */
  const restore = useCallback(() => {
    const ed = edRef.current
    if (!ed) return false
    const sel = window.getSelection()
    const live = sel && sel.rangeCount && ed.contains(sel.getRangeAt(0).startContainer) ? sel.getRangeAt(0).cloneRange() : null
    if (live) saved.current = live
    ed.focus({ preventScroll: true })
    if (saved.current && sel && ed.contains(saved.current.startContainer)) {
      sel.removeAllRanges()
      sel.addRange(saved.current)
    }
    return true
  }, [])

  /** The current selection's look, for the toolbar. */
  const readState = useCallback((): TextState | null => {
    const ed = edRef.current
    const r = saved.current
    if (!ed || !r) return null
    let node: Node | null = r.startContainer
    if (node.nodeType === Node.TEXT_NODE) node = node.parentNode
    const el = node instanceof HTMLElement && ed.contains(node) ? node : ed
    const cs = getComputedStyle(el)
    const para = paragraphElements(ed).find((d) => d.contains(el)) ?? null
    const props = para ? readParaProps(para) : {}
    const deco = cs.textDecorationLine || ''
    const family = cs.fontFamily.split(',')[0]?.trim().replace(/^["']|["']$/g, '')
    const m = /^rgba?\((\d+),\s*(\d+),\s*(\d+)/.exec(cs.color)
    const hex = m ? `#${[m[1], m[2], m[3]].map((n) => Number(n).toString(16).padStart(2, '0')).join('')}` : undefined
    const scale = baseRef.current.fontScale ?? 1
    let bold = false, italic = false, underline = false, strike = false
    try {
      bold = document.queryCommandState('bold')
      italic = document.queryCommandState('italic')
      underline = document.queryCommandState('underline') || deco.includes('underline')
      strike = document.queryCommandState('strikeThrough') || deco.includes('line-through')
    } catch { /* not supported: computed style below */ }
    return {
      font: family,
      size: Math.round((parseFloat(cs.fontSize) / pxPerPt / scale) * 10) / 10,
      color: hex,
      bold: bold || Number(cs.fontWeight) >= 600,
      italic: italic || cs.fontStyle === 'italic',
      underline,
      strike,
      align: (para?.style.textAlign as Paragraph['align']) || props.align || 'left',
      bullet: props.bullet?.kind,
    }
  }, [pxPerPt])

  // Track the selection inside the editor, so toolbar commands (which move
  // focus to a button or a select) still act on what was selected.
  useEffect(() => {
    const onSel = () => {
      const ed = edRef.current
      const sel = window.getSelection()
      if (!ed || !sel || !sel.rangeCount) return
      const r = sel.getRangeAt(0)
      if (!ed.contains(r.startContainer)) return
      saved.current = r.cloneRange()
      onStateRef.current?.(readState())
    }
    document.addEventListener('selectionchange', onSel)
    return () => document.removeEventListener('selectionchange', onSel)
  }, [readState])

  const selectedParagraphs = useCallback((): HTMLElement[] => {
    const ed = edRef.current
    const r = saved.current
    if (!ed) return []
    const all = paragraphElements(ed)
    if (!r) return all
    const hit = all.filter((d) => r.intersectsNode(d))
    return hit.length ? hit : all
  }, [])

  useImperativeHandle(ref, () => ({
    format: (what) => {
      if (!restore()) return
      const ed = edRef.current as HTMLElement
      const cmd = (name: string, value?: string) => { try { document.execCommand(name, false, value) } catch { /* ignore */ } }
      cmd('styleWithCSS', 'true')
      switch (what.kind) {
        case 'bold': cmd('bold'); break
        case 'italic': cmd('italic'); break
        case 'underline': cmd('underline'); break
        case 'strike': cmd('strikeThrough'); break
        case 'color': cmd('foreColor', what.value); break
        case 'highlight': cmd('hiliteColor', what.value); break
        case 'font': {
          cmd('fontName', what.value)
          // The browser writes the bare name; give it the same fallbacks the
          // renderer uses, so it looks the same before and after.
          for (const el of Array.from(ed.querySelectorAll<HTMLElement>('[style*="font-family"]'))) {
            if (el.style.fontFamily.replace(/["']/g, '') === what.value) el.style.fontFamily = fontStack(what.value)
          }
          for (const f of Array.from(ed.querySelectorAll('font[face]'))) {
            const span = document.createElement('span')
            span.style.fontFamily = fontStack(f.getAttribute('face') ?? what.value)
            while (f.firstChild) span.appendChild(f.firstChild)
            f.replaceWith(span)
          }
          break
        }
        case 'size': {
          // execCommand only knows sizes 1–7: mark with 7, then set the real size.
          cmd('fontSize', '7')
          const px = `${what.value * (baseRef.current.fontScale ?? 1) * pxPerPt}px`
          for (const el of Array.from(ed.querySelectorAll<HTMLElement>('[style*="font-size"]'))) {
            if (el.style.fontSize === 'xxx-large' || el.style.fontSize === '-webkit-xxx-large') el.style.fontSize = px
          }
          for (const f of Array.from(ed.querySelectorAll('font[size="7"]'))) {
            const span = document.createElement('span')
            span.style.fontSize = px
            while (f.firstChild) span.appendChild(f.firstChild)
            f.replaceWith(span)
          }
          break
        }
      }
      emit()
      onStateRef.current?.(readState())
    },
    paragraphs: (fn) => {
      const ed = edRef.current
      if (!ed) return
      restore()
      const scale = baseRef.current.fontScale ?? 1
      for (const div of selectedParagraphs()) {
        const props = readParaProps(div)
        const runs: Run[] = [JSON.parse(div.dataset.r || '{}') as Run].map((r) => ({ ...r, text: div.textContent ?? '' }))
        const next = fn({ ...props, runs, align: (div.style.textAlign as Paragraph['align']) || props.align })
        decorateParagraph(div, { ...next, runs }, pxPerPt, scale, baseRef.current.lineReduction ?? 0)
      }
      emit()
      onStateRef.current?.(readState())
    },
    state: readState,
    focus: () => { restore() },
  }), [emit, pxPerPt, readState, restore, selectedParagraphs])

  const onKeyDown = (e: React.KeyboardEvent<HTMLDivElement>) => {
    // Keys typed here belong to the text, not to the slide around it.
    e.stopPropagation()
    if (e.key === 'Escape') { e.preventDefault(); onExit(); return }
    // Office's paragraph alignment shortcuts.
    const ALIGN_KEYS: Record<string, Paragraph['align']> = { l: 'left', e: 'center', r: 'right', j: 'justify' }
    const align = (e.ctrlKey || e.metaKey) && !e.shiftKey && !e.altKey ? ALIGN_KEYS[e.key.toLowerCase()] : undefined
    if (align) {
      e.preventDefault()
      const scale = baseRef.current.fontScale ?? 1
      for (const div of selectedParagraphs()) {
        const p = readParaProps(div)
        const runs: Run[] = [{ ...(JSON.parse(div.dataset.r || '{}') as Run), text: div.textContent ?? '' }]
        decorateParagraph(div, { ...p, align: align === 'left' ? undefined : align, runs }, pxPerPt, scale, baseRef.current.lineReduction ?? 0)
      }
      emit()
      onStateRef.current?.(readState())
      return
    }
    if (e.key === 'Tab') {
      e.preventDefault()
      const ed = edRef.current
      const bulleted = ed ? selectedParagraphs().some((d) => !!readParaProps(d).bullet) : false
      if (bulleted) {
        // A bulleted line moves a level in or out, like PowerPoint.
        const step = e.shiftKey ? -1 : 1
        const scale = baseRef.current.fontScale ?? 1
        for (const div of selectedParagraphs()) {
          const p = readParaProps(div)
          const level = Math.max(0, Math.min(8, (p.level ?? 0) + step))
          if (level === (p.level ?? 0)) continue
          const marginLeft = Math.max(0, (p.marginLeft ?? 0) + step * 48)
          const runs: Run[] = [{ ...(JSON.parse(div.dataset.r || '{}') as Run), text: div.textContent ?? '' }]
          decorateParagraph(div, { ...p, level, marginLeft, runs }, pxPerPt, scale, baseRef.current.lineReduction ?? 0)
        }
        emit()
      } else if (!e.shiftKey) {
        document.execCommand('insertText', false, '\t')
      }
    }
  }

  const onPaste = (e: React.ClipboardEvent<HTMLDivElement>) => {
    e.preventDefault()
    e.stopPropagation()
    const text = e.clipboardData.getData('text/plain')
    if (text) document.execCommand('insertText', false, text.replace(/\r\n?/g, '\n'))
  }

  const { outer, inner } = frame
  const [l, t, r, b] = body.insets ?? [9.6, 4.8, 9.6, 4.8]
  // Only the text area takes clicks; around it (the rest of a shape, the other
  // cells of a table) clicks reach the slide below.
  const wrap: CSSProperties = {
    position: 'absolute', left: outer.x, top: outer.y, width: Math.max(outer.w, 1), height: Math.max(outer.h, 1),
    transform: outer.rot ? `rotate(${outer.rot}deg)` : undefined, pointerEvents: 'none',
  }
  return (
    <div style={wrap}>
      <div
        onPointerDown={(e) => e.stopPropagation()}
        onDoubleClick={(e) => e.stopPropagation()}
        style={{
          pointerEvents: 'auto',
          position: 'absolute', left: inner.x + l, top: inner.y + t,
          width: Math.max(1, inner.w - l - r), height: Math.max(1, inner.h - t - b),
          display: 'flex', flexDirection: 'column',
          justifyContent: body.anchor === 'middle' ? 'center' : body.anchor === 'bottom' ? 'flex-end' : 'flex-start',
          writingMode: body.vertical ? 'vertical-rl' : undefined,
          transform: body.vertical === 'vert270' ? 'rotate(180deg)' : undefined,
        }}
      >
        <div
          ref={edRef}
          className="avikeep-te"
          contentEditable
          suppressContentEditableWarning
          role="textbox"
          aria-multiline="true"
          aria-label={label}
          spellCheck
          onInput={emit}
          onKeyDown={onKeyDown}
          onPaste={onPaste}
          onDrop={(e) => e.preventDefault()}
          style={{ outline: 'none', cursor: 'text', whiteSpace: body.wrap === false ? 'pre' : 'pre-wrap', overflowWrap: 'break-word', minHeight: '1em' }}
        />
      </div>
    </div>
  )
})

export default TextEditor
