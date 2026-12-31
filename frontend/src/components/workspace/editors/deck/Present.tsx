// deck/Present.tsx — the slide show.
//
// Full screen on black, one slide at a time, the largest it fits. Hidden
// slides are skipped, as in PowerPoint. Next: click, →, ↓, Space, Page Down,
// Enter, N. Previous: ←, ↑, Page Up, Backspace, P. Home/End jump; B blacks
// the screen; Esc ends. The pointer hides itself when still.

import { useCallback, useEffect, useRef, useState } from 'react'
import { ChevronLeft, ChevronRight, X } from 'lucide-react'
import type { PresentationBody } from '../../../../utils/workspace/localProvider'
import SlideStage from '../SlideStage'
import type { DeckContext } from './render'
import { aspectOf } from './ops'

interface Props {
  body: PresentationBody
  deck: DeckContext
  startId: string | null
  onExit: (lastSlideId: string | null) => void
  labels: { exit: string; next: string; prev: string; end: string; counter: (n: number, total: number) => string }
}

export default function Present({ body, deck, startId, onExit, labels }: Props) {
  const rootRef = useRef<HTMLDivElement>(null)
  const shown = body.slides.filter((s) => !s.hidden)
  const startAt = Math.max(0, startId ? shown.findIndex((s) => s.id === startId) : 0)
  const [index, setIndex] = useState(startAt)
  const [black, setBlack] = useState(false)
  const [idle, setIdle] = useState(false)
  const idleTimer = useRef<number | undefined>(undefined)
  const atEnd = index >= shown.length
  const slide = shown[Math.min(index, shown.length - 1)]

  const exit = useCallback(() => {
    if (document.fullscreenElement) void document.exitFullscreen().catch(() => {})
    onExit(shown[Math.min(index, shown.length - 1)]?.id ?? null)
  }, [index, onExit, shown])

  const next = useCallback(() => { setBlack(false); setIndex((i) => Math.min(shown.length, i + 1)) }, [shown.length])
  const prev = useCallback(() => { setBlack(false); setIndex((i) => Math.max(0, i - 1)) }, [])

  useEffect(() => {
    const el = rootRef.current
    el?.focus({ preventScroll: true })
    // Full screen is asked for once, from the click that opened the show.
    if (el && !document.fullscreenElement && el.requestFullscreen) void el.requestFullscreen().catch(() => {})
  }, [])

  // Leaving full screen with the browser's own control ends the show too.
  useEffect(() => {
    let wasFull = false
    const onChange = () => {
      if (document.fullscreenElement) wasFull = true
      else if (wasFull) exit()
    }
    document.addEventListener('fullscreenchange', onChange)
    return () => document.removeEventListener('fullscreenchange', onChange)
  }, [exit])

  const onKeyDown = (e: React.KeyboardEvent) => {
    e.stopPropagation()
    const k = e.key
    if (k === 'Escape') { e.preventDefault(); exit() }
    else if (['ArrowRight', 'ArrowDown', 'PageDown', ' ', 'Enter', 'n', 'N'].includes(k)) { e.preventDefault(); if (atEnd) exit(); else next() }
    else if (['ArrowLeft', 'ArrowUp', 'PageUp', 'Backspace', 'p', 'P'].includes(k)) { e.preventDefault(); prev() }
    else if (k === 'Home') { e.preventDefault(); setIndex(0) }
    else if (k === 'End') { e.preventDefault(); setIndex(Math.max(0, shown.length - 1)) }
    else if (k === 'b' || k === 'B' || k === '.') { e.preventDefault(); setBlack((b) => !b) }
  }

  const wake = () => {
    setIdle(false)
    window.clearTimeout(idleTimer.current)
    idleTimer.current = window.setTimeout(() => setIdle(true), 2200)
  }
  useEffect(() => () => window.clearTimeout(idleTimer.current), [])

  const aspect = slide ? aspectOf(slide) : 16 / 9

  return (
    <div
      ref={rootRef}
      role="dialog"
      aria-modal="true"
      aria-label={labels.counter(Math.min(index + 1, shown.length), shown.length)}
      tabIndex={-1}
      onKeyDown={onKeyDown}
      onMouseMove={wake}
      onClick={() => { if (atEnd) exit(); else next() }}
      onContextMenu={(e) => { e.preventDefault(); prev() }}
      className="fixed inset-0 z-[200] bg-black flex items-center justify-center outline-none select-none"
      style={{ cursor: idle ? 'none' : 'default' }}
    >
      {atEnd || !slide ? (
        <p className="text-sm text-white/70">{labels.end}</p>
      ) : !black && (
        <div style={{ width: `min(100vw, calc(100vh * ${aspect}))` }}>
          <SlideStage slide={slide} deck={deck} className="w-full" />
        </div>
      )}
      <div
        className="fixed bottom-3 right-3 flex items-center gap-1 transition-opacity duration-base"
        style={{ opacity: idle ? 0 : 0.85 }}
        onClick={(e) => e.stopPropagation()}
      >
        <button type="button" aria-label={labels.prev} title={labels.prev} onClick={prev} className="h-8 w-8 inline-flex items-center justify-center rounded-md bg-white/10 text-white hover:bg-white/20"><ChevronLeft className="w-4 h-4" /></button>
        <span className="px-2 text-xs tabular-nums text-white/80">{labels.counter(Math.min(index + 1, shown.length), shown.length)}</span>
        <button type="button" aria-label={labels.next} title={labels.next} onClick={() => (atEnd ? exit() : next())} className="h-8 w-8 inline-flex items-center justify-center rounded-md bg-white/10 text-white hover:bg-white/20"><ChevronRight className="w-4 h-4" /></button>
        <button type="button" aria-label={labels.exit} title={labels.exit} onClick={exit} className="h-8 w-8 inline-flex items-center justify-center rounded-md bg-white/10 text-white hover:bg-white/20"><X className="w-4 h-4" /></button>
      </div>
    </div>
  )
}
