// services/ai/deck.ts — presentations as the agent reads and edits them.
//
// A slide authored in Workspace is a title plus a body (one bullet per line).
// A designed slide (imported from PowerPoint, or laid out by hand in the
// editor) instead carries positioned elements; the agent can read their text,
// but rewriting one as title + body would throw its layout away, so such
// slides are read-only to the agent and the error says so. Pure functions, no
// DOM.

import { newSlideId, type PresentationBody, type Slide } from '../../utils/workspace/localProvider'
import { elementTexts } from '../../utils/workspace/slides/model'

export const MAX_SLIDES = 200

/** Designed = laid out as positioned elements (even none), not title + body. */
const isDesigned = (s: Slide) => Array.isArray(s.elements)

function slideText(s: Slide): string {
  if (isDesigned(s)) {
    const elements = s.elements ?? []
    const texts = elementTexts(elements)
    const images = elements.filter((e) => e.type === 'image').length
    return [texts.join('\n'), images ? `[${images} image${images === 1 ? '' : 's'}]` : ''].filter(Boolean).join('\n')
  }
  return s.body
}

export function deckToText(body: PresentationBody): string {
  return body.slides.map((s, i) => {
    const designed = isDesigned(s) ? ' (designed layout: read-only to the assistant)' : ''
    const title = s.title.trim() || '(no title)'
    const text = slideText(s).trim()
    return `Slide ${i + 1}${designed}: ${title}${text ? `\n${text}` : ''}`
  }).join('\n\n')
}

export function slidesToDeck(slides: { title: string; body?: string }[]): PresentationBody {
  const list = slides.slice(0, MAX_SLIDES).map((s) => ({ id: newSlideId(), title: s.title ?? '', body: s.body ?? '' }))
  return { schema: 1, kind: 'presentation', slides: list.length ? list : [{ id: newSlideId(), title: '', body: '' }] }
}

export interface DeckOp {
  op: 'replace' | 'insert_after' | 'delete' | 'append'
  slide?: number
  title?: string
  body?: string
}

export interface SlideChange { label: string; before: string; after: string }

function describe(s: { title: string; body: string }): string {
  return [s.title, s.body].filter((x) => x.trim()).join('\n')
}

/**
 * Applies operations to a copy of the deck. Slide numbers refer to the deck as
 * it was before this edit, so several operations in one call do not shift each
 * other's targets.
 */
export function applyDeckOps(body: PresentationBody, ops: DeckOp[]): { body: PresentationBody; changes: SlideChange[] } | { error: string } {
  const n = body.slides.length
  const slots: Slide[][] = body.slides.map((s) => [s])
  const head: Slide[] = []
  const after: Slide[][] = body.slides.map(() => [])
  const tail: Slide[] = []
  const changes: SlideChange[] = []
  const touched = new Set<number>()

  for (const op of ops) {
    const idx = op.slide !== undefined ? op.slide - 1 : -1
    const needsSlide = op.op === 'replace' || op.op === 'delete' || (op.op === 'insert_after' && op.slide !== 0)
    if (needsSlide && (op.slide === undefined || !Number.isInteger(op.slide) || idx < 0 || idx >= n)) {
      return { error: `Slide ${op.slide ?? '(missing)'} does not exist: the presentation has ${n} slide${n === 1 ? '' : 's'}.` }
    }
    const fresh = (): Slide => ({ id: newSlideId(), title: op.title ?? '', body: op.body ?? '' })
    switch (op.op) {
      case 'replace': {
        const old = body.slides[idx]
        if (isDesigned(old)) return { error: `Slide ${op.slide} has a designed layout imported from PowerPoint; the assistant cannot rewrite it. Insert a new slide instead, or ask the person to edit it.` }
        if (touched.has(idx)) return { error: `Slide ${op.slide} is changed twice in one edit.` }
        touched.add(idx)
        const next = { ...old, title: op.title ?? old.title, body: op.body ?? old.body }
        slots[idx] = [next]
        changes.push({ label: `Slide ${op.slide}`, before: describe(old), after: describe(next) })
        break
      }
      case 'delete': {
        if (touched.has(idx)) return { error: `Slide ${op.slide} is changed twice in one edit.` }
        touched.add(idx)
        slots[idx] = []
        changes.push({ label: `Slide ${op.slide} (removed)`, before: describe({ title: body.slides[idx].title, body: slideText(body.slides[idx]) }), after: '' })
        break
      }
      case 'insert_after': {
        const s = fresh()
        if (op.slide === 0) head.push(s)
        else after[idx].push(s)
        changes.push({ label: op.slide === 0 ? 'New first slide' : `New slide after ${op.slide}`, before: '', after: describe(s) })
        break
      }
      case 'append': {
        const s = fresh()
        tail.push(s)
        changes.push({ label: 'New slide at the end', before: '', after: describe(s) })
        break
      }
    }
  }
  const slides = [...head, ...slots.flatMap((slot, i) => [...slot, ...after[i]]), ...tail]
  if (slides.length > MAX_SLIDES) return { error: `A presentation can have at most ${MAX_SLIDES} slides.` }
  if (slides.length === 0) return { error: 'This edit would remove every slide; a presentation needs at least one.' }
  return { body: { ...body, slides }, changes }
}
