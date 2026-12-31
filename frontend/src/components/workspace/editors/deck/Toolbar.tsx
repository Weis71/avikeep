// deck/Toolbar.tsx — the slide editor's ribbon.
//
// Groups in the order PowerPoint users look for them: history, insert, text,
// shape, arrange, slide. Text commands act on the selected words while
// typing, and on all the text of the selected shapes otherwise. Every control
// keeps the text selection (see Popover.tsx).

import { useEffect, useState } from 'react'
import {
  AArrowDown, AArrowUp, AlignCenter, AlignCenterHorizontal, AlignCenterVertical, AlignEndHorizontal, AlignEndVertical,
  AlignHorizontalDistributeCenter, AlignJustify, AlignLeft, AlignRight, AlignStartHorizontal, AlignStartVertical,
  AlignVerticalDistributeCenter, AlignVerticalJustifyCenter, AlignVerticalJustifyEnd, AlignVerticalJustifyStart,
  Baseline, Bold, BringToFront, Copy, FlipHorizontal2, FlipVertical2, Highlighter, ImagePlus,
  Italic, Layers, List, ListOrdered, PaintBucket, PenLine, Redo2, SendToBack, Shapes, Strikethrough, Table2,
  Trash2, Type, Underline, Undo2, ArrowUp, ArrowDown,
} from 'lucide-react'
import type { Fill, Paragraph, Stroke } from '../../../../utils/workspace/slides/model'
import { geometryPaths } from '../../../../utils/workspace/slides/geometry'
import type { AlignMode, ZOrder } from './ops'
import { SHAPE_PRESETS } from './ops'
import type { RunFormat, TextState } from './TextEditor'
import { ColorButtonFace, ColorGrid, MenuItem, Popover, ToolButton, keepSelection } from './Popover'
import type { DeckKey } from '../../../../i18n/en/slides'

export interface ToolbarActions {
  undo: () => void
  redo: () => void
  insertText: () => void
  insertShape: (preset: string) => void
  insertImage: () => void
  insertTable: (rows: number, cols: number) => void
  format: (f: RunFormat) => void
  paragraph: (fn: (p: Paragraph) => Paragraph) => void
  anchor: (a: 'top' | 'middle' | 'bottom') => void
  fill: (f: Fill) => void
  stroke: (s: Stroke | null) => void
  arrange: (z: ZOrder) => void
  align: (m: AlignMode) => void
  distribute: (axis: 'h' | 'v') => void
  flip: (axis: 'h' | 'v') => void
  duplicate: () => void
  remove: () => void
  background: (f: Fill | null, all: boolean) => void
}

export interface ToolbarProps {
  t: (key: DeckKey, params?: Record<string, string | number>) => string
  actions: ToolbarActions
  canUndo: boolean
  canRedo: boolean
  textEnabled: boolean
  shapeEnabled: boolean
  selectionCount: number
  textState: TextState | null
  fill?: Fill
  stroke?: Stroke
  anchor?: 'top' | 'middle' | 'bottom'
  background?: Fill
  fonts: string[]
  deckColors: string[]
}

const SIZES = [8, 9, 10, 10.5, 11, 12, 14, 16, 18, 20, 24, 28, 32, 36, 40, 44, 48, 54, 60, 66, 72, 80, 88, 96]
const WIDTHS = [0.75, 1, 1.5, 2.25, 3, 4.5, 6]
const PT = 96 / 72

function Divider() {
  return <span className="w-px h-6 bg-line mx-1 shrink-0" aria-hidden="true" />
}

function ShapeIcon({ preset }: { preset: string }) {
  const spec = SHAPE_PRESETS.find((p) => p.preset === preset)
  const w = 22, h = spec?.line ? 0 : 16
  const paths = geometryPaths({ preset }, w, h)
  return (
    <svg width="24" height="18" viewBox="-1 -1 24 18" aria-hidden="true">
      {paths.map((p, i) => (
        <path key={i} d={p.d} transform={spec?.line ? 'translate(0 8)' : undefined} fill={p.fill && !spec?.line ? 'currentColor' : 'none'} fillOpacity={0.15} stroke="currentColor" strokeWidth="1.3" />
      ))}
      {spec?.arrow && <path d="M 17 5 L 22 8 L 17 11" fill="none" stroke="currentColor" strokeWidth="1.3" />}
    </svg>
  )
}

function TablePicker({ onPick, label }: { onPick: (r: number, c: number) => void; label: (r: number, c: number) => string }) {
  const [hover, setHover] = useState<[number, number]>([0, 0])
  return (
    <div className="p-1">
      <div className="grid grid-cols-8 gap-0.5" onMouseLeave={() => setHover([0, 0])}>
        {Array.from({ length: 64 }, (_, i) => {
          const r = Math.floor(i / 8) + 1, c = (i % 8) + 1
          const on = r <= hover[0] && c <= hover[1]
          return (
            <button
              key={i}
              type="button"
              aria-label={label(r, c)}
              onMouseDown={keepSelection}
              onMouseEnter={() => setHover([r, c])}
              onFocus={() => setHover([r, c])}
              onClick={() => onPick(r, c)}
              className={`w-4 h-4 rounded-[2px] border ${on ? 'bg-[var(--color-accent)] border-[var(--color-accent)]' : 'border-line bg-surface'}`}
            />
          )
        })}
      </div>
      <div className="text-xs text-content-secondary text-center pt-1.5 tabular-nums">{hover[0] ? label(hover[0], hover[1]) : ' '}</div>
    </div>
  )
}

export default function Toolbar(props: ToolbarProps) {
  const { t, actions: a, textState: ts, fonts, deckColors } = props
  const [sizeText, setSizeText] = useState('')
  useEffect(() => { setSizeText(ts?.size ? String(ts.size) : '') }, [ts?.size])

  const applySize = (n: number) => {
    if (!Number.isFinite(n) || n <= 0) return
    a.format({ kind: 'size', value: Math.min(400, Math.max(1, Math.round(n * 2) / 2)) })
  }
  const step = (dir: 1 | -1) => {
    const cur = ts?.size ?? 18
    const next = dir > 0 ? SIZES.find((s) => s > cur) ?? cur + 8 : [...SIZES].reverse().find((s) => s < cur) ?? Math.max(1, cur - 1)
    applySize(next)
  }

  const fillColor = props.fill?.kind === 'solid' ? props.fill.color : null
  const strokeColor = props.stroke?.color ?? null
  const disabledText = !props.textEnabled
  const disabledShape = !props.shapeEnabled
  const none = props.selectionCount === 0

  return (
    <div role="toolbar" aria-label={t('deck.toolbar')} className="flex flex-wrap items-center gap-0.5 px-2 py-1.5 border-b border-line bg-surface">
      {/* History */}
      <ToolButton label={`${t('deck.undo')} (Ctrl+Z)`} disabled={!props.canUndo} onClick={a.undo}><Undo2 className="w-4 h-4" /></ToolButton>
      <ToolButton label={`${t('deck.redo')} (Ctrl+Y)`} disabled={!props.canRedo} onClick={a.redo}><Redo2 className="w-4 h-4" /></ToolButton>
      <Divider />

      {/* Insert */}
      <ToolButton label={t('deck.insert.text')} onClick={a.insertText}><Type className="w-4 h-4" /><span className="text-xs hidden 2xl:inline">{t('deck.insert.text')}</span></ToolButton>
      <Popover label={t('deck.insert.shape')} button={<Shapes className="w-4 h-4" />}>
        {(close) => (
          <div className="grid grid-cols-5 gap-1 p-0.5 w-[200px]">
            {SHAPE_PRESETS.map((s) => (
              <button
                key={s.preset}
                type="button"
                title={t(`deck.shape.${s.preset}` as DeckKey)}
                aria-label={t(`deck.shape.${s.preset}` as DeckKey)}
                onMouseDown={keepSelection}
                onClick={() => { a.insertShape(s.preset); close() }}
                className="h-9 rounded-md flex items-center justify-center text-content-secondary hover:bg-surface-elevated hover:text-content"
              >
                <ShapeIcon preset={s.preset} />
              </button>
            ))}
          </div>
        )}
      </Popover>
      <ToolButton label={t('deck.insert.image')} onClick={a.insertImage}><ImagePlus className="w-4 h-4" /></ToolButton>
      <Popover label={t('deck.insert.table')} button={<Table2 className="w-4 h-4" />}>
        {(close) => <TablePicker label={(r, c) => t('deck.insert.tableSize', { rows: String(r), cols: String(c) })} onPick={(r, c) => { a.insertTable(r, c); close() }} />}
      </Popover>
      <Divider />

      {/* Text */}
      <select
        aria-label={t('deck.font')}
        title={t('deck.font')}
        disabled={disabledText}
        value={ts?.font && fonts.includes(ts.font) ? ts.font : ''}
        onChange={(e) => { if (e.target.value) a.format({ kind: 'font', value: e.target.value }) }}
        className="h-8 w-[132px] rounded-md border border-line bg-surface px-1.5 text-sm text-content disabled:opacity-40"
      >
        <option value="" disabled>{ts?.font ?? t('deck.font')}</option>
        {fonts.map((f) => <option key={f} value={f} style={{ fontFamily: f }}>{f}</option>)}
      </select>
      <div className="inline-flex items-center">
        <input
          aria-label={t('deck.size')}
          title={t('deck.size')}
          disabled={disabledText}
          inputMode="decimal"
          list="deck-font-sizes"
          value={sizeText}
          onChange={(e) => setSizeText(e.target.value)}
          onKeyDown={(e) => { e.stopPropagation(); if (e.key === 'Enter') { e.preventDefault(); applySize(Number(sizeText)) } }}
          onBlur={() => { const n = Number(sizeText); if (n && n !== ts?.size) applySize(n) }}
          className="h-8 w-[52px] ml-0.5 rounded-md border border-line bg-surface px-1.5 text-sm text-content tabular-nums disabled:opacity-40"
        />
        <datalist id="deck-font-sizes">{SIZES.map((s) => <option key={s} value={s} />)}</datalist>
      </div>
      <ToolButton label={t('deck.sizeUp')} disabled={disabledText} onClick={() => step(1)}><AArrowUp className="w-4 h-4" /></ToolButton>
      <ToolButton label={t('deck.sizeDown')} disabled={disabledText} onClick={() => step(-1)}><AArrowDown className="w-4 h-4" /></ToolButton>
      <ToolButton label={`${t('deck.bold')} (Ctrl+B)`} disabled={disabledText} active={!!ts?.bold} onClick={() => a.format({ kind: 'bold' })}><Bold className="w-4 h-4" /></ToolButton>
      <ToolButton label={`${t('deck.italic')} (Ctrl+I)`} disabled={disabledText} active={!!ts?.italic} onClick={() => a.format({ kind: 'italic' })}><Italic className="w-4 h-4" /></ToolButton>
      <ToolButton label={`${t('deck.underline')} (Ctrl+U)`} disabled={disabledText} active={!!ts?.underline} onClick={() => a.format({ kind: 'underline' })}><Underline className="w-4 h-4" /></ToolButton>
      <ToolButton label={t('deck.strike')} disabled={disabledText} active={!!ts?.strike} onClick={() => a.format({ kind: 'strike' })}><Strikethrough className="w-4 h-4" /></ToolButton>
      <Popover label={t('deck.textColor')} disabled={disabledText} button={<ColorButtonFace icon={<Baseline className="w-4 h-4" />} color={ts?.color} />}>
        {(close) => (
          <ColorGrid value={ts?.color} deckColors={deckColors} deckLabel={t('deck.colors.deck')} customLabel={t('deck.colors.custom')}
            onPick={(c) => { a.format({ kind: 'color', value: c }); close() }} />
        )}
      </Popover>
      <Popover label={t('deck.highlight')} disabled={disabledText} button={<Highlighter className="w-4 h-4" />}>
        {(close) => (
          <ColorGrid deckColors={[]} deckLabel={t('deck.colors.deck')} customLabel={t('deck.colors.custom')} noneLabel={t('deck.noHighlight')}
            onNone={() => { a.format({ kind: 'highlight', value: 'transparent' }); close() }}
            onPick={(c) => { a.format({ kind: 'highlight', value: c }); close() }} />
        )}
      </Popover>
      {(() => {
        const ICONS = { left: AlignLeft, center: AlignCenter, right: AlignRight, justify: AlignJustify } as const
        const KEYS = { left: 'Ctrl+L', center: 'Ctrl+E', right: 'Ctrl+R', justify: 'Ctrl+J' } as const
        const Current = ICONS[ts?.align ?? 'left']
        return (
          <Popover label={t(`deck.align.${ts?.align ?? 'left'}`)} disabled={disabledText} button={<Current className="w-4 h-4" />}>
            {(close) => (
              <div className="w-48">
                {(['left', 'center', 'right', 'justify'] as const).map((al) => {
                  const Icon = ICONS[al]
                  return (
                    <MenuItem key={al} icon={<Icon className="w-4 h-4" />} label={t(`deck.align.${al}`)} shortcut={KEYS[al]} active={(ts?.align ?? 'left') === al}
                      onClick={() => { a.paragraph((p) => ({ ...p, align: al === 'left' ? undefined : al })); close() }} />
                  )
                })}
              </div>
            )}
          </Popover>
        )
      })()}
      {/* On for every selected line, or off for every one: decided by the line the toolbar shows. */}
      <ToolButton label={t('deck.bullets')} disabled={disabledText} active={ts?.bullet === 'char'}
        onClick={() => {
          const off = ts?.bullet === 'char'
          a.paragraph((p) => (off
            ? { ...p, bullet: undefined, marginLeft: undefined, indent: undefined }
            : { ...p, bullet: { kind: 'char', char: '•' }, marginLeft: Math.max(p.marginLeft ?? 0, 36), indent: -28 }))
        }}>
        <List className="w-4 h-4" />
      </ToolButton>
      <ToolButton label={t('deck.numbering')} disabled={disabledText} active={ts?.bullet === 'number'}
        onClick={() => {
          const off = ts?.bullet === 'number'
          a.paragraph((p) => (off
            ? { ...p, bullet: undefined, marginLeft: undefined, indent: undefined }
            : { ...p, bullet: { kind: 'number', scheme: 'arabicPeriod', start: 1 }, marginLeft: Math.max(p.marginLeft ?? 0, 40), indent: -32 }))
        }}>
        <ListOrdered className="w-4 h-4" />
      </ToolButton>
      <Popover label={t('deck.anchor')} disabled={disabledText}
        button={props.anchor === 'middle' ? <AlignVerticalJustifyCenter className="w-4 h-4" /> : props.anchor === 'bottom' ? <AlignVerticalJustifyEnd className="w-4 h-4" /> : <AlignVerticalJustifyStart className="w-4 h-4" />}>
        {(close) => (
          <div className="w-44">
            <MenuItem icon={<AlignVerticalJustifyStart className="w-4 h-4" />} label={t('deck.anchor.top')} active={(props.anchor ?? 'top') === 'top'} onClick={() => { a.anchor('top'); close() }} />
            <MenuItem icon={<AlignVerticalJustifyCenter className="w-4 h-4" />} label={t('deck.anchor.middle')} active={props.anchor === 'middle'} onClick={() => { a.anchor('middle'); close() }} />
            <MenuItem icon={<AlignVerticalJustifyEnd className="w-4 h-4" />} label={t('deck.anchor.bottom')} active={props.anchor === 'bottom'} onClick={() => { a.anchor('bottom'); close() }} />
          </div>
        )}
      </Popover>
      <Divider />

      {/* Shape */}
      <Popover label={t('deck.fill')} disabled={disabledShape} button={<ColorButtonFace icon={<PaintBucket className="w-4 h-4" />} color={fillColor} />}>
        {(close) => (
          <ColorGrid value={fillColor ?? undefined} deckColors={deckColors} deckLabel={t('deck.colors.deck')} customLabel={t('deck.colors.custom')} noneLabel={t('deck.noFill')}
            onNone={() => { a.fill({ kind: 'none' }); close() }}
            onPick={(c) => { a.fill({ kind: 'solid', color: c }); close() }} />
        )}
      </Popover>
      <Popover label={t('deck.outline')} disabled={disabledShape} button={<ColorButtonFace icon={<PenLine className="w-4 h-4" />} color={strokeColor} />}>
        {(close) => (
          <div className="space-y-1">
            <ColorGrid value={strokeColor ?? undefined} deckColors={deckColors} deckLabel={t('deck.colors.deck')} customLabel={t('deck.colors.custom')} noneLabel={t('deck.noOutline')}
              onNone={() => { a.stroke(null); close() }}
              onPick={(c) => { a.stroke({ ...(props.stroke ?? { width: 1.33 }), color: c }); close() }} />
            <div className="border-t border-line pt-1">
              <div className="text-2xs text-content-muted px-2 pb-0.5">{t('deck.outlineWidth')}</div>
              {WIDTHS.map((w) => (
                <MenuItem key={w} label={`${w} pt`} active={!!props.stroke && Math.abs(props.stroke.width - w * PT) < 0.05}
                  icon={<span className="block w-4 bg-current rounded-full" style={{ height: Math.max(1, w * 0.9) }} />}
                  onClick={() => { a.stroke({ ...(props.stroke ?? { color: '#000000' }), width: Math.round(w * PT * 100) / 100 }); close() }} />
              ))}
            </div>
          </div>
        )}
      </Popover>
      <Popover label={t('deck.arrange')} disabled={none} button={<Layers className="w-4 h-4" />}>
        {(close) => {
          const run = (fn: () => void) => () => { fn(); close() }
          return (
            <div className="w-56">
              <MenuItem icon={<BringToFront className="w-4 h-4" />} label={t('deck.front')} shortcut="Ctrl+Shift+]" onClick={run(() => a.arrange('front'))} />
              <MenuItem icon={<ArrowUp className="w-4 h-4" />} label={t('deck.forward')} shortcut="Ctrl+]" onClick={run(() => a.arrange('forward'))} />
              <MenuItem icon={<ArrowDown className="w-4 h-4" />} label={t('deck.backward')} shortcut="Ctrl+[" onClick={run(() => a.arrange('backward'))} />
              <MenuItem icon={<SendToBack className="w-4 h-4" />} label={t('deck.back')} shortcut="Ctrl+Shift+[" onClick={run(() => a.arrange('back'))} />
              <div className="my-1 border-t border-line" />
              <MenuItem icon={<AlignStartVertical className="w-4 h-4" />} label={t('deck.objAlign.left')} onClick={run(() => a.align('left'))} />
              <MenuItem icon={<AlignCenterVertical className="w-4 h-4" />} label={t('deck.objAlign.center')} onClick={run(() => a.align('center'))} />
              <MenuItem icon={<AlignEndVertical className="w-4 h-4" />} label={t('deck.objAlign.right')} onClick={run(() => a.align('right'))} />
              <MenuItem icon={<AlignStartHorizontal className="w-4 h-4" />} label={t('deck.objAlign.top')} onClick={run(() => a.align('top'))} />
              <MenuItem icon={<AlignCenterHorizontal className="w-4 h-4" />} label={t('deck.objAlign.middle')} onClick={run(() => a.align('middle'))} />
              <MenuItem icon={<AlignEndHorizontal className="w-4 h-4" />} label={t('deck.objAlign.bottom')} onClick={run(() => a.align('bottom'))} />
              {props.selectionCount >= 3 && (
                <>
                  <MenuItem icon={<AlignHorizontalDistributeCenter className="w-4 h-4" />} label={t('deck.distributeH')} onClick={run(() => a.distribute('h'))} />
                  <MenuItem icon={<AlignVerticalDistributeCenter className="w-4 h-4" />} label={t('deck.distributeV')} onClick={run(() => a.distribute('v'))} />
                </>
              )}
              <div className="my-1 border-t border-line" />
              <MenuItem icon={<FlipHorizontal2 className="w-4 h-4" />} label={t('deck.flipH')} onClick={run(() => a.flip('h'))} />
              <MenuItem icon={<FlipVertical2 className="w-4 h-4" />} label={t('deck.flipV')} onClick={run(() => a.flip('v'))} />
            </div>
          )
        }}
      </Popover>
      <ToolButton label={`${t('deck.duplicate')} (Ctrl+D)`} disabled={none} onClick={a.duplicate}><Copy className="w-4 h-4" /></ToolButton>
      <ToolButton label={`${t('deck.delete')} (Del)`} disabled={none} onClick={a.remove} className="hover:text-danger"><Trash2 className="w-4 h-4" /></ToolButton>
      <Divider />

      {/* Slide */}
      <Popover label={t('deck.background')} align="end" button={<ColorButtonFace icon={<PaintBucket className="w-4 h-4 opacity-70" />} color={props.background?.kind === 'solid' ? props.background.color : '#ffffff'} />}>
        {(close) => <BackgroundPicker t={t} deckColors={deckColors} value={props.background} onPick={(f, all) => { a.background(f, all); close() }} />}
      </Popover>
    </div>
  )
}

function BackgroundPicker({ t, deckColors, value, onPick }: {
  t: ToolbarProps['t']; deckColors: string[]; value?: Fill; onPick: (f: Fill | null, all: boolean) => void
}) {
  const [all, setAll] = useState(false)
  return (
    <div>
      <ColorGrid value={value?.kind === 'solid' ? value.color : undefined} deckColors={deckColors} deckLabel={t('deck.colors.deck')} customLabel={t('deck.colors.custom')} noneLabel={t('deck.bgNone')}
        onNone={() => onPick(null, all)} onPick={(c) => onPick({ kind: 'solid', color: c }, all)} />
      <label className="flex items-center gap-2 text-sm text-content px-1.5 pt-1.5 border-t border-line mt-1 cursor-pointer">
        <input type="checkbox" checked={all} onChange={(e) => setAll(e.target.checked)} />
        {t('deck.bgApplyAll')}
      </label>
    </div>
  )
}
