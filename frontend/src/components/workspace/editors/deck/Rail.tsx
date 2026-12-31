// deck/Rail.tsx — the slide thumbnails.
//
// Real miniatures (the same renderer as the canvas), reordered by dragging.
// Each has its actions under a "more" button and on right-click: duplicate,
// hide, move, delete. Arrow keys move between slides when the rail has focus.

import { memo, useState } from 'react'
import { ArrowDown, ArrowUp, Copy, Ellipsis, EyeOff, Eye, Plus, Trash2 } from 'lucide-react'
import type { PresentationBody, Slide } from '../../../../utils/workspace/localProvider'
import { Button, cn } from '../../../ui'
import SlideStage from '../SlideStage'
import type { DeckContext } from './render'
import { MenuItem } from './Popover'

export interface RailActions {
  select: (id: string) => void
  add: () => void
  duplicate: (id: string) => void
  remove: (id: string) => void
  toggleHidden: (id: string) => void
  move: (from: number, to: number) => void
}

interface Props {
  body: PresentationBody
  deck: DeckContext
  activeId: string
  readOnly: boolean
  actions: RailActions
  labels: {
    rail: string; add: string; more: string; duplicate: string; hide: string; unhide: string; hidden: string
    moveUp: string; moveDown: string; remove: string
  }
}

const Thumb = memo(function Thumb({ slide, deck }: { slide: Slide; deck: DeckContext }) {
  return <SlideStage slide={slide} deck={deck} className="w-full" />
})

export default function Rail({ body, deck, activeId, readOnly, actions, labels }: Props) {
  const [menuFor, setMenuFor] = useState<string | null>(null)
  const [dragFrom, setDragFrom] = useState<number | null>(null)
  const [dropAt, setDropAt] = useState<number | null>(null)
  const n = body.slides.length

  const onKeyDown = (e: React.KeyboardEvent) => {
    const i = body.slides.findIndex((s) => s.id === activeId)
    if (e.key === 'ArrowDown' || e.key === 'ArrowRight') { e.preventDefault(); if (i < n - 1) actions.select(body.slides[i + 1].id) }
    else if (e.key === 'ArrowUp' || e.key === 'ArrowLeft') { e.preventDefault(); if (i > 0) actions.select(body.slides[i - 1].id) }
    else if (e.key === 'Home') { e.preventDefault(); actions.select(body.slides[0].id) }
    else if (e.key === 'End') { e.preventDefault(); actions.select(body.slides[n - 1].id) }
    else if (!readOnly && (e.key === 'Delete' || e.key === 'Backspace') && n > 1) { e.preventDefault(); actions.remove(activeId) }
    else if (!readOnly && (e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'd') { e.preventDefault(); actions.duplicate(activeId) }
    else if (!readOnly && e.key === 'Enter') { e.preventDefault(); actions.add() }
  }

  return (
    <nav aria-label={labels.rail} className="w-[168px] sm:w-[200px] shrink-0 flex flex-col border-r border-line bg-surface">
      <div
        className="flex-1 min-h-0 overflow-auto p-2.5 space-y-2 outline-none"
        tabIndex={0}
        onKeyDown={onKeyDown}
        onDragOver={(e) => { if (dragFrom !== null) e.preventDefault() }}
      >
        {body.slides.map((slide, i) => {
          const isActive = slide.id === activeId
          return (
            <div
              key={slide.id}
              className="relative"
              onDragOver={(e) => {
                if (dragFrom === null) return
                e.preventDefault()
                const r = (e.currentTarget as HTMLElement).getBoundingClientRect()
                setDropAt(e.clientY < r.top + r.height / 2 ? i : i + 1)
              }}
              onDrop={(e) => {
                e.preventDefault()
                if (dragFrom !== null && dropAt !== null) actions.move(dragFrom, dropAt > dragFrom ? dropAt - 1 : dropAt)
                setDragFrom(null); setDropAt(null)
              }}
            >
              {dropAt === i && dragFrom !== null && <div className="absolute -top-1.5 left-0 right-0 h-0.5 rounded-full bg-[var(--color-accent)]" aria-hidden="true" />}
              <div className="flex gap-1.5 items-start">
                <span className={cn('w-4 pt-1 text-2xs tabular-nums text-right shrink-0', isActive ? 'text-content' : 'text-content-muted')} aria-hidden="true">{i + 1}</span>
                <button
                  type="button"
                  draggable={!readOnly}
                  onDragStart={(e) => { setDragFrom(i); e.dataTransfer.effectAllowed = 'move'; e.dataTransfer.setData('text/plain', String(i)) }}
                  onDragEnd={() => { setDragFrom(null); setDropAt(null) }}
                  onClick={() => actions.select(slide.id)}
                  onContextMenu={(e) => { if (!readOnly) { e.preventDefault(); actions.select(slide.id); setMenuFor(slide.id) } }}
                  aria-current={isActive}
                  aria-label={`${i + 1}. ${slide.title || ''}${slide.hidden ? ` (${labels.hidden})` : ''}`}
                  className={cn(
                    'group relative flex-1 min-w-0 text-left rounded-md border overflow-hidden',
                    'transition-colors duration-fast ease-out',
                    isActive ? 'border-[var(--color-accent)] ring-1 ring-[var(--color-accent)]' : 'border-line hover:border-line-strong',
                    dragFrom === i && 'opacity-40',
                  )}
                >
                  <div className={cn(slide.hidden && 'opacity-45')}>
                    <Thumb slide={slide} deck={deck} />
                  </div>
                  {slide.hidden && (
                    <span className="absolute top-1 left-1 inline-flex items-center rounded bg-surface px-1 text-2xs text-content-secondary">
                      <EyeOff className="w-3 h-3" aria-hidden="true" />
                    </span>
                  )}
                </button>
              </div>
              {!readOnly && (
                <button
                  type="button"
                  aria-label={labels.more}
                  title={labels.more}
                  aria-haspopup="menu"
                  aria-expanded={menuFor === slide.id}
                  onClick={() => setMenuFor(menuFor === slide.id ? null : slide.id)}
                  className={cn(
                    'absolute top-1 right-1 h-6 w-6 inline-flex items-center justify-center rounded bg-surface border border-line text-content-secondary',
                    'opacity-0 focus:opacity-100 hover:opacity-100',
                    (isActive || menuFor === slide.id) && 'opacity-100',
                  )}
                >
                  <Ellipsis className="w-3.5 h-3.5" />
                </button>
              )}
              {menuFor === slide.id && (
                <SlideMenu
                  labels={labels}
                  hidden={!!slide.hidden}
                  first={i === 0}
                  last={i === n - 1}
                  only={n <= 1}
                  onClose={() => setMenuFor(null)}
                  onDuplicate={() => actions.duplicate(slide.id)}
                  onHide={() => actions.toggleHidden(slide.id)}
                  onUp={() => actions.move(i, i - 1)}
                  onDown={() => actions.move(i, i + 1)}
                  onRemove={() => actions.remove(slide.id)}
                />
              )}
            </div>
          )
        })}
        {dropAt === n && dragFrom !== null && <div className="h-0.5 rounded-full bg-[var(--color-accent)]" aria-hidden="true" />}
      </div>
      {!readOnly && (
        <div className="shrink-0 p-2.5 border-t border-line">
          <Button size="sm" variant="secondary" fullWidth leadingIcon={<Plus className="w-3.5 h-3.5" />} onClick={actions.add}>
            {labels.add}
          </Button>
        </div>
      )}
    </nav>
  )
}

function SlideMenu({ labels, hidden, first, last, only, onClose, onDuplicate, onHide, onUp, onDown, onRemove }: {
  labels: Props['labels']; hidden: boolean; first: boolean; last: boolean; only: boolean
  onClose: () => void; onDuplicate: () => void; onHide: () => void; onUp: () => void; onDown: () => void; onRemove: () => void
}) {
  const run = (fn: () => void) => () => { fn(); onClose() }
  return (
    <>
      <div className="fixed inset-0 z-40" onPointerDown={onClose} aria-hidden="true" />
      <div role="menu" className="absolute right-1 top-8 z-50 w-48 rounded-lg border border-line bg-surface shadow-md p-1"
        onKeyDown={(e) => { if (e.key === 'Escape') { e.stopPropagation(); onClose() } }}>
        <MenuItem icon={<Copy className="w-4 h-4" />} label={labels.duplicate} shortcut="Ctrl+D" onClick={run(onDuplicate)} />
        <MenuItem icon={hidden ? <Eye className="w-4 h-4" /> : <EyeOff className="w-4 h-4" />} label={hidden ? labels.unhide : labels.hide} onClick={run(onHide)} />
        {!first && <MenuItem icon={<ArrowUp className="w-4 h-4" />} label={labels.moveUp} onClick={run(onUp)} />}
        {!last && <MenuItem icon={<ArrowDown className="w-4 h-4" />} label={labels.moveDown} onClick={run(onDown)} />}
        {!only && <MenuItem icon={<Trash2 className="w-4 h-4" />} label={labels.remove} danger onClick={run(onRemove)} />}
      </div>
    </>
  )
}
