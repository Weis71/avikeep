/**
 * Space Lens · Map: a treemap of one folder at a time. Each tile is a folder
 * or a file, sized by the bytes it holds; folders open in place, files show
 * their details, and the tail of tiny items folds into one tile. The Contents
 * list below is the same data as a list (every item, zero-byte ones too), so
 * nothing on the map is reachable only by pointing at it.
 */
import { useEffect, useMemo, useRef, useState, type CSSProperties, type KeyboardEvent } from 'react'
import { ChevronRight, CornerLeftUp, Folder, FolderOpen, Trash2 } from 'lucide-react'
import { CategoryGlyph } from '../files/FileTypeIcon'
import { Badge, Button, Card, CardBody, CardHeader, EmptyState, IconButton, cn } from '../ui'
import { useLanguage } from '../../context/LanguageContext'
import { useFormat } from '../../context/PreferencesContext'
import { CATEGORY_ORDER, type FileCategory, type LensFile, type LensFolder, type LensIndex } from '../../utils/spaceLensAnalysis'
import { foldSmall, squarify, type TreemapRect } from '../../utils/treemap'
import type { TranslationKey } from '../../i18n'
import { CATEGORY_COLOR, bytes, count, percent } from './format'
import { Flags, Swatch } from './ui'

type Mix = Record<FileCategory, number>
const emptyMix = (): Mix => ({ images: 0, videos: 0, audio: 0, documents: 0, archives: 0, code: 0, other: 0 })

/** Bytes per file type for every folder's whole subtree (and the top level under ''). */
function folderMixes(index: LensIndex): Map<string, Mix> {
  const out = new Map<string, Mix>()
  const parent = new Map<string, string | null>()
  // Iterative, like the index build: a deep tree cannot overflow the stack.
  const stack: LensFolder[] = [index.root]
  while (stack.length) {
    const f = stack.pop()!
    for (const c of f.folders) { parent.set(c.id as string, f.id); stack.push(c) }
  }
  for (const file of index.files) {
    let id: string | null = file.folderId
    for (;;) {
      const key = id ?? ''
      let m = out.get(key)
      if (!m) { m = emptyMix(); out.set(key, m) }
      m[file.category] += file.size
      if (id === null) break
      id = parent.get(id) ?? null
    }
  }
  return out
}

interface Item {
  key: string
  kind: 'folder' | 'file' | 'rest'
  value: number
  name: string
  folder?: LensFolder
  file?: LensFile
  rest?: number
}

export default function MapTab({
  index, folderId, onFolder, onRequestTrash, onShowInFiles,
}: {
  index: LensIndex
  folderId: string | null
  onFolder: (id: string | null) => void
  onRequestTrash: (files: LensFile[]) => void
  onShowInFiles: (folderId: string | null, fileId?: string) => void
}) {
  const { t, currentLanguage: lang } = useLanguage()
  const fmt = useFormat()
  const folder = index.folder(folderId) ?? index.root
  const chain = useMemo(() => index.chain(folder.id), [index, folder.id])
  const mixes = useMemo(() => folderMixes(index), [index])
  const [selectedId, setSelectedId] = useState<string | null>(null)
  const selected = selectedId ? index.file(selectedId) ?? null : null
  const contentsRef = useRef<HTMLDivElement>(null)

  // A file stays selected only while it is in this folder and still exists.
  useEffect(() => {
    if (selectedId && (!selected || selected.folderId !== folder.id)) setSelectedId(null)
  }, [selectedId, selected, folder.id])

  const items: Item[] = useMemo(() => [
    ...folder.folders.map((f): Item => ({ key: `d:${f.id}`, kind: 'folder', value: f.bytes, name: f.name, folder: f })),
    ...folder.files.map((f): Item => ({ key: `f:${f.id}`, kind: 'file', value: f.size, name: f.name, file: f })),
  ].sort((a, b) => b.value - a.value || a.name.localeCompare(b.name)), [folder])

  const open = (it: Item) => {
    if (it.kind === 'folder' && it.folder) { setSelectedId(null); onFolder(it.folder.id) }
    else if (it.kind === 'file' && it.file) setSelectedId(it.file.id)
    else contentsRef.current?.scrollIntoView({ block: 'start' })
  }

  const rootName = t('lens.map.root')
  const name = folder.id === null ? rootName : folder.name

  return (
    <div className="space-y-5">
      <div className="grid grid-cols-1 gap-5 lg:grid-cols-3">
        <Card padding="lg" className="lg:col-span-2">
          <div className="flex items-start justify-between gap-3">
            <nav aria-label={t('lens.tab.map')} className="min-w-0">
              <ol className="flex min-w-0 flex-wrap items-center gap-1 text-sm">
                <li className="flex items-center">
                  {folder.id === null ? (
                    <span aria-current="page" className="font-medium text-content">{rootName}</span>
                  ) : (
                    <button type="button" onClick={() => onFolder(null)} className="rounded text-content-tertiary transition-colors duration-fast hover:text-content">{rootName}</button>
                  )}
                </li>
                {chain.map((c, i) => (
                  <li key={c.id} className="flex min-w-0 items-center gap-1">
                    <ChevronRight className="h-3.5 w-3.5 shrink-0 text-content-tertiary" aria-hidden="true" />
                    {i === chain.length - 1 ? (
                      <span aria-current="page" className="truncate font-medium text-content" title={c.name}>{c.name}</span>
                    ) : (
                      <button type="button" onClick={() => onFolder(c.id)} className="truncate rounded text-content-tertiary transition-colors duration-fast hover:text-content" title={c.name}>{c.name}</button>
                    )}
                  </li>
                ))}
              </ol>
              <p className="mt-1 text-xs text-content-tertiary">
                {t('lens.map.folderStats', { files: count(folder.fileCount, lang), size: bytes(folder.bytes) })}
              </p>
            </nav>
            <IconButton
              size="sm"
              variant="secondary"
              label={t('lens.map.up')}
              disabled={folder.id === null}
              onClick={() => onFolder(folder.parentId)}
            >
              <CornerLeftUp className="h-4 w-4" />
            </IconButton>
          </div>
          <p className="mt-3 text-xs text-content-tertiary">{t('lens.map.desc')}</p>
          <div className="mt-3">
            <Treemap
              items={items}
              total={folder.bytes}
              name={name}
              selectedKey={selected ? `f:${selected.id}` : null}
              mixes={mixes}
              onOpen={open}
            />
          </div>
        </Card>

        <Card padding="lg" data-testid="lens-details">
          {selected ? (
            <FileDetails
              file={selected}
              location={index.path(selected.folderId) || rootName}
              share={percent(selected.size, folder.bytes)}
              onShowInFiles={() => onShowInFiles(selected.folderId, selected.id)}
              onTrash={() => onRequestTrash([selected])}
              fmtDate={fmt.date}
            />
          ) : (
            <FolderSummary
              name={name}
              folder={folder}
              mix={mixes.get(folder.id ?? '') ?? emptyMix()}
              onShowInFiles={() => onShowInFiles(folder.id)}
            />
          )}
        </Card>
      </div>

      <div ref={contentsRef} className="scroll-mt-4">
        <Contents
          items={items}
          folderBytes={folder.bytes}
          selectedId={selected?.id ?? null}
          onOpen={open}
          fmtDate={fmt.date}
        />
      </div>
    </div>
  )
}

// ─── Treemap ────────────────────────────────────────────────────────────────

const GAP = 2
const PEEK_PAD = 6

/**
 * One level of a folder's contents laid out inside its tile: subfolders as
 * plain blocks, files in their type colour, biggest first. Decoration only:
 * the whole tile still opens the folder, and the Contents list and the
 * tooltip carry the words. Null when the space or the folder is too small.
 */
function folderPeek(folder: LensFolder, width: number, height: number): (TreemapRect & { color: string | null })[] | null {
  if (width < 40 || height < 24) return null
  const kids = [
    ...folder.folders.map((f) => ({ id: `d:${f.id}`, value: f.bytes, color: null as string | null })),
    ...folder.files.map((f) => ({ id: `f:${f.id}`, value: f.size, color: CATEGORY_COLOR[f.category] })),
  ].filter((k) => k.value > 0).sort((a, b) => b.value - a.value).slice(0, 40)
  if (!kids.length) return null
  const color = new Map(kids.map((k) => [k.id, k.color]))
  return squarify(kids, width, height).map((r) => ({ ...r, color: color.get(r.id) ?? null }))
}

function Treemap({ items, total, name, selectedKey, mixes, onOpen }: {
  items: Item[]; total: number; name: string; selectedKey: string | null
  mixes: Map<string, Mix>; onOpen: (it: Item) => void
}) {
  const { t, currentLanguage: lang } = useLanguage()
  const box = useRef<HTMLDivElement>(null)
  const [width, setWidth] = useState(0)
  const [tip, setTip] = useState<string | null>(null)
  const [focusIdx, setFocusIdx] = useState(0)
  const tileRefs = useRef<(HTMLButtonElement | null)[]>([])

  useEffect(() => {
    const el = box.current
    if (!el) return
    const ro = new ResizeObserver(([e]) => setWidth(Math.floor(e.contentRect.width)))
    ro.observe(el)
    setWidth(Math.floor(el.getBoundingClientRect().width))
    return () => ro.disconnect()
  }, [])

  const height = Math.round(Math.min(460, Math.max(260, width * 0.56)))

  const { tiles, byKey } = useMemo(() => {
    const { shown, rest } = foldSmall(items.map((i) => ({ ...i, id: i.key })), 0.004, 36)
    const restBytes = rest.reduce((s, i) => s + i.value, 0)
    const all: Item[] = [...shown, ...(rest.length ? [{ key: 'rest', kind: 'rest' as const, value: restBytes, name: '', rest: rest.length }] : [])]
    const rects = width > 0 ? squarify(all.map((i) => ({ id: i.key, value: i.value })), width, height) : []
    return { tiles: rects, byKey: new Map(all.map((i) => [i.key, i])) }
  }, [items, width, height])

  useEffect(() => { setFocusIdx(0) }, [items])

  const empty = total <= 0 || items.every((i) => i.value <= 0)

  const onKey = (e: KeyboardEvent, i: number) => {
    const last = tiles.length - 1
    const j = e.key === 'ArrowRight' || e.key === 'ArrowDown' ? Math.min(last, i + 1)
      : e.key === 'ArrowLeft' || e.key === 'ArrowUp' ? Math.max(0, i - 1)
        : e.key === 'Home' ? 0
          : e.key === 'End' ? last
            : -1
    if (j < 0) return
    e.preventDefault()
    setFocusIdx(j)
    tileRefs.current[j]?.focus()
  }

  const describe = (it: Item) => {
    const of = t('lens.map.ofFolder', { p: percent(it.value, total) })
    if (it.kind === 'rest') return `${t('lens.map.smaller', { n: count(it.rest ?? 0, lang) })}, ${bytes(it.value)}, ${of}`
    if (it.kind === 'folder') return `${it.name}, ${bytes(it.value)}, ${of}, ${t('lens.types.count', { n: count(it.folder?.fileCount ?? 0, lang) })}`
    return `${it.name}, ${bytes(it.value)}, ${of}`
  }

  const tipRect = tip ? tiles.find((r) => r.id === tip) : undefined
  const tipItem = tip ? byKey.get(tip) : undefined

  // The measured box is always rendered, so the size observer never loses its element.
  return (
    <div ref={box} className="w-full">
      {empty ? (
        <div className="rounded-md border border-dashed border-line">
          <EmptyState size="sm" icon={<FolderOpen className="h-5 w-5" />} title={t('lens.map.emptyFolder')} />
        </div>
      ) : (
        <div
          role="group"
          aria-label={t('lens.map.aria', { name })}
          className="relative w-full select-none"
          style={{ height }}
          onMouseLeave={() => setTip(null)}
          data-testid="lens-treemap"
        >
          {tiles.map((r, i) => {
            const it = byKey.get(r.id)!
            return (
              <Tile
                key={r.id}
                rect={r}
                item={it}
                mix={it.kind === 'folder' ? mixes.get(it.folder!.id as string) : undefined}
                selected={selectedKey === r.id}
                tileRef={(el) => { tileRefs.current[i] = el }}
                tabIndex={i === Math.min(focusIdx, tiles.length - 1) ? 0 : -1}
                label={describe(it)}
                onClick={() => onOpen(it)}
                onKeyDown={(e) => onKey(e, i)}
                onFocus={() => { setFocusIdx(i); setTip(r.id) }}
                onBlur={() => setTip(null)}
                onHover={() => setTip(r.id)}
                smallerLabel={t('lens.map.smaller', { n: count(it.rest ?? 0, lang) })}
              />
            )
          })}
          {tipRect && tipItem && (
            <div
              aria-hidden="true"
              className="pointer-events-none absolute z-20 max-w-[260px] rounded-md border border-line bg-surface-overlay px-2.5 py-1.5 text-xs shadow-md"
              style={{
                left: Math.min(Math.max(8, tipRect.x + tipRect.w / 2), width - 8),
                top: tipRect.y > 64 ? tipRect.y - 6 : tipRect.y + tipRect.h + 6,
                transform: `translate(${tipRect.x + tipRect.w / 2 > width - 130 ? '-100%' : tipRect.x + tipRect.w / 2 < 130 ? '0' : '-50%'}, ${tipRect.y > 64 ? '-100%' : '0'})`,
              }}
            >
              <div className="truncate font-medium text-content">
                {tipItem.kind === 'rest' ? t('lens.map.smaller', { n: count(tipItem.rest ?? 0, lang) }) : tipItem.name}
              </div>
              <div className="tabular-nums text-content-secondary">
                {bytes(tipItem.value)} · {t('lens.map.ofFolder', { p: percent(tipItem.value, total) })}
              </div>
              {tipItem.kind === 'folder' && (
                <div className="text-content-tertiary">{t('lens.types.count', { n: count(tipItem.folder?.fileCount ?? 0, lang) })}</div>
              )}
            </div>
          )}
        </div>
      )}
    </div>
  )
}

const Tile = ({
  rect, item, mix, selected, tabIndex, label, onClick, onKeyDown, onFocus, onBlur, onHover, smallerLabel, tileRef,
}: {
  rect: TreemapRect; item: Item; mix?: Mix; selected: boolean; tabIndex: number; label: string
  onClick: () => void; onKeyDown: (e: KeyboardEvent) => void; onFocus: () => void; onBlur: () => void; onHover: () => void
  smallerLabel: string
  /** Not `ref`: a plain function component does not receive one in React 18. */
  tileRef: (el: HTMLButtonElement | null) => void
}) => {
  const w = Math.max(0, rect.w - GAP)
  const h = Math.max(0, rect.h - GAP)
  const showName = w >= 56 && h >= 28
  const showSize = w >= 56 && h >= 46
  const color = item.file ? CATEGORY_COLOR[item.file.category] : undefined
  const style: CSSProperties = {
    left: rect.x + GAP / 2,
    top: rect.y + GAP / 2,
    width: w,
    height: h,
  }
  if (item.kind === 'file' && color) {
    style.background = `color-mix(in srgb, ${color} 22%, var(--bg-surface))`
    style.boxShadow = `inset 3px 0 0 ${color}`
  } else if (item.kind === 'rest') {
    style.background = 'repeating-linear-gradient(135deg, var(--bg-elevated) 0 6px, var(--bg-surface) 6px 12px)'
  }
  const mixTotal = mix ? CATEGORY_ORDER.reduce((s, k) => s + mix[k], 0) : 0
  // A folder big enough shows what is inside it (one level), under its name.
  // It used to be an empty box with a thin bar at the bottom, which read as
  // a tile that had failed to draw.
  const peekTop = showSize ? 48 : showName ? 30 : PEEK_PAD
  const peek = item.kind === 'folder' && item.folder ? folderPeek(item.folder, w - PEEK_PAD * 2, h - peekTop - PEEK_PAD) : null
  return (
    <button
      ref={tileRef}
      type="button"
      tabIndex={tabIndex}
      aria-label={label}
      onClick={onClick}
      onKeyDown={onKeyDown}
      onFocus={onFocus}
      onBlur={onBlur}
      onMouseEnter={onHover}
      data-kind={item.kind}
      className={cn(
        'absolute overflow-hidden rounded-[6px] text-left transition-[filter,box-shadow] duration-fast ease-out hover:brightness-110',
        item.kind === 'folder' && 'border border-line bg-surface-elevated',
        item.kind === 'rest' && 'border border-line',
        selected && 'ring-2 ring-[color:var(--text-primary)] ring-offset-1 ring-offset-[color:var(--bg-surface)]',
      )}
      style={style}
    >
      {showName && (
        <span className="absolute inset-x-0 top-0 block px-2 pt-1.5">
          <span className="flex min-w-0 items-center gap-1.5">
            {item.kind === 'folder' && <Folder className="h-3.5 w-3.5 shrink-0 text-content-tertiary" aria-hidden="true" />}
            <span className="truncate text-xs font-medium text-content">
              {item.kind === 'rest' ? smallerLabel : item.name}
            </span>
          </span>
          {showSize && <span className="mt-0.5 block truncate text-2xs tabular-nums text-content-secondary">{bytes(item.value)}</span>}
        </span>
      )}
      {peek && (
        <span aria-hidden="true" className="pointer-events-none absolute" style={{ left: PEEK_PAD, top: peekTop, width: w - PEEK_PAD * 2, height: h - peekTop - PEEK_PAD }}>
          {peek.map((p) => (
            <span
              key={p.id}
              className="absolute flex items-center justify-center rounded-[3px]"
              style={{
                left: p.x + 1,
                top: p.y + 1,
                width: Math.max(0, p.w - 2),
                height: Math.max(0, p.h - 2),
                // A subfolder: a lighter block with a clear edge and, when
                // there is room, a folder icon. It used to be drawn in the
                // page colour, which read as a hole rather than a folder.
                background: p.color
                  ? `color-mix(in srgb, ${p.color} 24%, var(--bg-surface))`
                  : 'color-mix(in srgb, var(--text-primary) 7%, var(--bg-elevated))',
                boxShadow: p.color ? `inset 2px 0 0 ${p.color}` : 'inset 0 0 0 1px var(--border-default)',
              }}
            >
              {!p.color && p.w >= 28 && p.h >= 28 && <Folder className="h-3.5 w-3.5 text-content-tertiary" />}
            </span>
          ))}
        </span>
      )}
      {!peek && mix && mixTotal > 0 && h >= 40 && w >= 40 && (
        <span className="absolute inset-x-2 bottom-2 flex h-1 gap-px overflow-hidden rounded-full" aria-hidden="true">
          {CATEGORY_ORDER.filter((k) => mix[k] > 0).map((k) => (
            <span key={k} className="h-full min-w-[2px]" style={{ flex: `${mix[k] / mixTotal} 1 0`, background: CATEGORY_COLOR[k] }} />
          ))}
        </span>
      )}
    </button>
  )
}

// ─── Details ────────────────────────────────────────────────────────────────

function FileDetails({ file, location, share, onShowInFiles, onTrash, fmtDate }: {
  file: LensFile; location: string; share: string
  onShowInFiles: () => void; onTrash: () => void; fmtDate: (v: string) => string
}) {
  const { t } = useLanguage()
  const rows: [string, string][] = [
    [t('lens.detail.location'), location],
    [t('lens.detail.size'), `${bytes(file.size)} · ${t('lens.map.ofFolder', { p: share })}`],
    [t('lens.detail.type'), `${t(`lens.cat.${file.category}` as TranslationKey)}${file.ext ? ` · ${file.ext.toUpperCase()}` : ''}`],
    [t('lens.detail.added'), file.createdAt ? fmtDate(file.createdAt) : '—'],
    [t('lens.detail.changed'), file.updatedAt ? fmtDate(file.updatedAt) : '—'],
  ]
  return (
    <div className="flex h-full flex-col" data-testid="lens-file-details">
      <div className="flex items-start gap-3">
        <CategoryGlyph category={file.category} />
        <h3 className="min-w-0 break-words text-sm font-semibold text-content">{file.name}</h3>
      </div>
      {(file.starred || file.shared) && (
        <div className="mt-3 flex flex-wrap gap-1.5">
          {file.starred && <Badge tone="neutral">{t('lens.flag.starred')}</Badge>}
          {file.shared && <Badge tone="info">{t('lens.flag.shared')}</Badge>}
        </div>
      )}
      <dl className="mt-4 space-y-2.5">
        {rows.map(([k, v]) => (
          <div key={k} className="grid grid-cols-[6.5rem_minmax(0,1fr)] gap-2 text-sm">
            <dt className="text-content-tertiary">{k}</dt>
            <dd className="break-words text-content">{v}</dd>
          </div>
        ))}
      </dl>
      <div className="mt-auto flex flex-wrap gap-2 pt-5">
        <Button size="sm" variant="secondary" onClick={onShowInFiles} leadingIcon={<FolderOpen className="h-3.5 w-3.5" />}>
          {t('lens.showInFiles')}
        </Button>
        <Button size="sm" variant="danger" onClick={onTrash} leadingIcon={<Trash2 className="h-3.5 w-3.5" />} data-testid="lens-detail-trash">
          {t('lens.trashAction')}
        </Button>
      </div>
    </div>
  )
}

function FolderSummary({ name, folder, mix, onShowInFiles }: {
  name: string; folder: LensFolder; mix: Mix; onShowInFiles: () => void
}) {
  const { t, currentLanguage: lang } = useLanguage()
  const total = CATEGORY_ORDER.reduce((s, k) => s + mix[k], 0)
  const rows = CATEGORY_ORDER.filter((k) => mix[k] > 0).sort((a, b) => mix[b] - mix[a])
  return (
    <div className="flex h-full flex-col">
      <CardHeader
        title={name}
        description={t('lens.map.folderStats', { files: count(folder.fileCount, lang), size: bytes(folder.bytes) })}
        icon={<FolderOpen className="h-4 w-4" />}
      />
      <CardBody className="flex-1">
        {rows.length > 0 ? (
          <ul className="space-y-2">
            {rows.map((k) => (
              <li key={k} className="flex items-center gap-2.5 text-sm">
                <Swatch fill={CATEGORY_COLOR[k]} />
                <span className="min-w-0 flex-1 truncate text-content-secondary">{t(`lens.cat.${k}` as TranslationKey)}</span>
                <span className="tabular-nums text-content">{bytes(mix[k])}</span>
                <span className="w-10 text-right text-2xs tabular-nums text-content-tertiary">{percent(mix[k], total)}%</span>
              </li>
            ))}
          </ul>
        ) : (
          <p className="text-sm text-content-tertiary">{t('lens.map.emptyFolder')}</p>
        )}
        <p className="mt-4 text-xs text-content-tertiary">{t('lens.map.hint')}</p>
      </CardBody>
      <div className="pt-5">
        <Button size="sm" variant="secondary" onClick={onShowInFiles} leadingIcon={<FolderOpen className="h-3.5 w-3.5" />}>
          {t('lens.showInFiles')}
        </Button>
      </div>
    </div>
  )
}

// ─── Contents (the map as a list) ───────────────────────────────────────────

const PAGE = 50

function Contents({ items, folderBytes, selectedId, onOpen, fmtDate }: {
  items: Item[]; folderBytes: number; selectedId: string | null
  onOpen: (it: Item) => void; fmtDate: (v: string) => string
}) {
  const { t, currentLanguage: lang } = useLanguage()
  const [limit, setLimit] = useState(PAGE)
  useEffect(() => { setLimit(PAGE) }, [items])
  const shown = items.slice(0, limit)
  return (
    <Card padding="lg">
      <CardHeader title={t('lens.map.contents')} description={t('lens.map.items', { n: count(items.length, lang) })} />
      <CardBody>
        {items.length === 0 ? (
          <p className="py-6 text-center text-sm text-content-tertiary">{t('lens.map.emptyFolder')}</p>
        ) : (
          <>
            <ul className="divide-y divide-[color:var(--border-subtle)]" data-testid="lens-contents">
              {shown.map((it) => {
                const sel = it.file && it.file.id === selectedId
                return (
                  <li key={it.key}>
                    <button
                      type="button"
                      onClick={() => onOpen(it)}
                      aria-current={sel ? 'true' : undefined}
                      className={cn(
                        'grid w-full grid-cols-[auto_minmax(0,1fr)_auto] items-center gap-3 rounded-md px-2 py-2 text-left transition-colors duration-fast ease-out',
                        sel ? 'bg-surface-selected' : 'hover:bg-surface-hover',
                      )}
                    >
                      {it.kind === 'folder'
                        ? <span className="flex h-6 w-6 items-center justify-center text-content-tertiary" aria-hidden="true"><Folder className="h-4 w-4" /></span>
                        : <CategoryGlyph category={it.file!.category} size="sm" />}
                      <span className="min-w-0">
                        <span className="flex min-w-0 items-center gap-2">
                          <span className="truncate text-sm text-content" title={it.name}>{it.name}</span>
                          {it.file && <Flags starred={it.file.starred} shared={it.file.shared} />}
                        </span>
                        <span className="mt-1 flex items-center gap-2">
                          <span className="block h-1 w-24 shrink-0 rounded-full sm:w-40" style={{ background: 'var(--viz-track)' }} aria-hidden="true">
                            <span
                              className="block h-full rounded-full"
                              style={{
                                width: `${folderBytes > 0 ? Math.max(it.value > 0 ? 2 : 0, (it.value / folderBytes) * 100) : 0}%`,
                                background: it.file ? CATEGORY_COLOR[it.file.category] : 'var(--viz-series)',
                              }}
                            />
                          </span>
                          <span className="truncate text-2xs text-content-tertiary">
                            {it.kind === 'folder'
                              ? t('lens.types.count', { n: count(it.folder?.fileCount ?? 0, lang) })
                              : t('lens.list.changed', { date: fmtDate(it.file!.updatedAt) })}
                          </span>
                        </span>
                      </span>
                      <span className="text-right">
                        <span className="block text-sm tabular-nums text-content">{bytes(it.value)}</span>
                        <span className="block text-2xs tabular-nums text-content-tertiary">{percent(it.value, folderBytes)}%</span>
                      </span>
                    </button>
                  </li>
                )
              })}
            </ul>
            {items.length > limit && (
              <div className="mt-3 flex items-center justify-between gap-3">
                <span className="text-xs text-content-tertiary">
                  {t('lens.list.showing', { shown: count(shown.length, lang), total: count(items.length, lang) })}
                </span>
                <Button size="sm" variant="secondary" onClick={() => setLimit((l) => l + PAGE)}>{t('common.showMore')}</Button>
              </div>
            )}
          </>
        )}
      </CardBody>
    </Card>
  )
}
