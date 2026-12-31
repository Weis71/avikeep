// SlideStage — a slide at any size, drawn the way PowerPoint does.
//
// WHY A SCALED CANVAS
// ───────────────────
// A slide is an absolute layout: every shape, picture and text box has
// coordinates on a fixed canvas. Reproducing that with CSS flow does not work.
// So this renders one inner canvas at a FIXED size — 1280 px wide, because a
// 16:9 slide is 13.333 in and 13.333 × 96 dpi = 1280, which makes 1 pt of type
// exactly 96/72 px — with every element absolutely positioned (deck/render.tsx),
// then a single CSS transform scales it to whatever width is available. The
// main canvas, the slide rail, the library card and the slideshow all use it,
// so they cannot disagree about what a slide looks like.
//
// `children` are drawn inside the scaled canvas, in stage pixels: the editor
// puts its selection handles there so they line up with the slide exactly.

import { useCallback, useEffect, useRef, useState, type ReactNode } from 'react'
import type { Slide } from '../../../utils/workspace/localProvider'
import { STAGE_W } from '../../../utils/workspace/slides/model'
import { SlideView, type DeckContext } from './deck/render'

const DEFAULT_ASPECT = 16 / 9

export interface SlideStageProps {
  slide: Slide
  deck?: DeckContext
  className?: string
  /** Overlay in stage pixels (the editor's selection layer). */
  children?: ReactNode
  /** Element whose text is being edited in the overlay (drawn without text). */
  hideTextOf?: string | null
  /** Reports the current scale (stage px → screen px). */
  onScale?: (scale: number) => void
  /** Fit inside the parent's height too (the slideshow), not just its width. */
  fit?: 'width' | 'contain'
}

export default function SlideStage({ slide, deck = {}, className, children, hideTextOf, onScale, fit = 'width' }: SlideStageProps) {
  const outerRef = useRef<HTMLDivElement>(null)
  const [scale, setScale] = useState(0)

  const aspect = slide.aspect && slide.aspect > 0.2 ? slide.aspect : DEFAULT_ASPECT
  const stageH = Math.round(STAGE_W / aspect)

  // Measured, not computed from a breakpoint, so the slide is right inside a
  // resizing pane, a full-screen slideshow and a 200 px rail thumbnail alike.
  const measure = useCallback(() => {
    const el = outerRef.current
    if (!el) return
    const s = el.clientWidth / STAGE_W
    setScale(s)
    onScale?.(s)
  }, [onScale])

  useEffect(() => {
    measure()
    const el = outerRef.current
    if (!el || typeof ResizeObserver === 'undefined') return
    const ro = new ResizeObserver(measure)
    ro.observe(el)
    return () => ro.disconnect()
  }, [measure])

  return (
    <div
      ref={outerRef}
      className={className}
      style={{
        aspectRatio: `${aspect}`,
        background: '#ffffff',
        overflow: 'hidden',
        position: 'relative',
        ...(fit === 'contain' ? { maxHeight: '100%', maxWidth: `calc(100vh * ${aspect})`, margin: 'auto' } : {}),
      }}
    >
      {/* Hidden until measured, so nothing flashes at 1:1 scale first. */}
      <div
        style={{
          position: 'absolute',
          top: 0,
          left: 0,
          width: STAGE_W,
          height: stageH,
          transform: `scale(${scale})`,
          transformOrigin: 'top left',
          visibility: scale ? 'visible' : 'hidden',
        }}
      >
        <SlideView slide={slide} deck={deck} hideTextOf={hideTextOf} />
        {children}
      </div>
    </div>
  )
}
