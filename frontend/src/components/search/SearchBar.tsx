import { forwardRef, useEffect, useId, useImperativeHandle, useMemo, useRef, useState, type ReactNode } from 'react'
import { Lock, Search, X } from 'lucide-react'
import { cn } from '../ui/cn'
import { VaultIcon } from '../icons/AppIcons'
import { KIND_META } from '../workspace/kinds'
import KindIcon from '../workspace/KindIcon'
import { useNavigate } from 'react-router-dom'
import { itemsApi, type Item } from '../../api'
import { useAuth } from '../../context/AuthContext'
import { useAccountKey } from '../../context/AccountKeyContext'
import { useLanguage } from '../../context/LanguageContext'
import { formatBytes } from '../../utils/format'
import { searchPath, vaultPath, workspacePath } from '../../utils/places'
import type { TranslationKey } from '../../i18n'
import type { Command } from '../command/CommandPalette'
import { ItemGlyph } from '../files/FileTypeIcon'
import { useItemActions } from '../files/ItemActions'
import { placeText } from '../files/names'
import { loadDocumentTitles, type DocSummary } from '../home/documentTitles'
import { buildSections, flatten, LIMITS, moveActive, type SearchItem, type SearchSectionId } from './searchModel'

/**
 * The search bar: files, documents, places and actions in one box.
 *
 * ARIA combobox (1.2 pattern): the input owns a listbox, the highlighted row is
 * `aria-activedescendant`, arrows move, Enter opens, Escape clears then
 * closes. Focus never leaves the input, so typing can always continue.
 *
 * Sources, and what reaches the server:
 *   files      the server's search in the names of files and folders, from 2
 *              characters: what is typed is sent. Confidential spaces are not
 *              part of it, the server cannot read their names.
 *   documents  Workspace titles decrypted in this browser (documentTitles.ts)
 *              and matched here: no request of their own
 *   commands   the command palette's own list, matched here
 *   Vault      never searched from here. The last row hands the words to the
 *              Vault, which asks for its PIN before reading anything.
 */

export interface SearchBarHandle {
  focus: () => void
}

interface SearchBarProps {
  commands: Command[]
  /** `bar`: results float under the input (desktop top bar). `panel`: results sit below it (mobile sheet). */
  variant?: 'bar' | 'panel'
  autoFocus?: boolean
  /** Called after a result was opened, e.g. to close the mobile sheet. */
  onDone?: () => void
  className?: string
}

const SECTION_LABEL: Record<SearchSectionId, TranslationKey> = {
  files: 'search.files',
  documents: 'search.documents',
  goto: 'search.goto',
  actions: 'search.actions',
  vault: 'nav.vault',
}

const NOTHING = { items: [], more: false }

function isMac(): boolean {
  return typeof navigator !== 'undefined' && /Mac|iPhone|iPad/.test(navigator.platform || navigator.userAgent)
}

/** The label with the matched characters picked out. */
function Highlight({ text, indices }: { text: string; indices: number[] }) {
  if (!indices.length) return <>{text}</>
  const hit = new Set(indices)
  return (
    <>
      {[...text].map((ch, i) => (hit.has(i) ? <mark key={i} className="bg-transparent font-semibold text-content">{ch}</mark> : <span key={i}>{ch}</span>))}
    </>
  )
}

export const SearchBar = forwardRef<SearchBarHandle, SearchBarProps>(function SearchBar(
  { commands, variant = 'bar', autoFocus, onDone, className },
  ref,
) {
  const { t } = useLanguage()
  const { user } = useAuth()
  const { getAccountKey } = useAccountKey()
  const actions = useItemActions()
  const navigate = useNavigate()
  const listId = useId()
  const optionId = (key: string) => `${listId}-${key.replace(/[^a-zA-Z0-9_-]/g, '_')}`

  const inputRef = useRef<HTMLInputElement>(null)
  const rootRef = useRef<HTMLDivElement>(null)
  const [query, setQuery] = useState('')
  const [open, setOpen] = useState(variant === 'panel')
  const [active, setActive] = useState(-1)
  const [found, setFound] = useState<{ items: Item[]; more: boolean }>(NOTHING)
  const [searching, setSearching] = useState(false)
  const [docs, setDocs] = useState<DocSummary[]>([])

  useImperativeHandle(ref, () => ({
    focus: () => { inputRef.current?.focus(); inputRef.current?.select() },
  }), [])

  // Decrypted titles, read when the box is used (not on every page). Every
  // focus asks again: the read is served from a short cache that the
  // Workspace clears whenever a title changes (documentTitles.ts).
  const ensureDocs = () => {
    if (!user) return
    loadDocumentTitles(user.id, getAccountKey).then(setDocs).catch(() => setDocs([]))
  }
  useEffect(() => { if (autoFocus) ensureDocs() }, []) // eslint-disable-line react-hooks/exhaustive-deps

  // Server file search, debounced; a late answer to an old query is dropped.
  const q = query.trim()
  useEffect(() => {
    if ([...q].length < 2) { setFound(NOTHING); setSearching(false); return }
    const stop = new AbortController()
    setSearching(true)
    const timer = setTimeout(() => {
      itemsApi.search(q, 'all', { limit: LIMITS.files, signal: stop.signal })
        .then(({ data }) => setFound(data))
        .catch(() => { if (!stop.signal.aborted) setFound(NOTHING) })
        .finally(() => { if (!stop.signal.aborted) setSearching(false) })
    }, 220)
    return () => { stop.abort(); clearTimeout(timer) }
  }, [q])

  const sections = useMemo(() => buildSections({
    query,
    files: found.items.map((f) => ({ id: f.id, name: f.name, kind: f.kind, mime: f.mime, size: f.kind === 'file' ? formatBytes(f.size) : '', place: placeText(f, t) })),
    moreFiles: found.more,
    docs: docs.map((d) => ({ id: d.id, title: d.title, kind: d.kind })),
    commands,
  }), [query, found, docs, commands, t])
  const flat = useMemo(() => flatten(sections), [sections])

  // A new query highlights its best result, so Enter does the obvious thing.
  useEffect(() => { setActive(q ? 0 : -1) }, [q, flat.length])

  // Outside click closes the floating list.
  useEffect(() => {
    if (variant !== 'bar' || !open) return
    const onDown = (e: MouseEvent) => {
      if (rootRef.current && !rootRef.current.contains(e.target as Node)) setOpen(false)
    }
    document.addEventListener('mousedown', onDown)
    return () => document.removeEventListener('mousedown', onDown)
  }, [open, variant])

  const finish = () => {
    setQuery('')
    setFound(NOTHING)
    if (variant === 'bar') { setOpen(false); inputRef.current?.blur() }
    onDone?.()
  }

  const perform = (item: SearchItem) => {
    switch (item.section) {
      case 'files': {
        if ('all' in item) { navigate(searchPath(item.all)); break }
        const file = found.items.find((f) => f.id === item.file.id)
        if (file) actions.open(file, found.items.filter((f) => f.kind === 'file'))
        break
      }
      case 'documents': navigate(workspacePath(item.doc.id)); break
      case 'vault': navigate(vaultPath(item.query)); break
      default: item.command.perform()
    }
    finish()
  }

  const onKeyDown = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      e.preventDefault()
      setOpen(true)
      setActive((i) => moveActive(i, flat.length, e.key === 'ArrowDown' ? 1 : -1))
    } else if (e.key === 'Enter') {
      const item = flat[active]
      if (item) { e.preventDefault(); perform(item) }
    } else if (e.key === 'Escape') {
      e.preventDefault()
      if (query) setQuery('')
      else if (variant === 'bar') { setOpen(false); inputRef.current?.blur() }
      else onDone?.()
    } else if (e.key === 'Tab' && variant === 'bar') {
      setOpen(false)
    } else if (e.key.toLowerCase() === 'k' && (e.metaKey || e.ctrlKey)) {
      // Already here: keep the browser from taking the shortcut.
      e.preventDefault()
      inputRef.current?.select()
    }
  }

  const showList = open && (variant === 'panel' || flat.length > 0 || !!q)
  const activeItem = active >= 0 ? flat[active] : undefined
  const shortcut = isMac() ? '⌘K' : 'Ctrl K'

  const rowClass = (selected: boolean) => cn(
    'flex w-full cursor-pointer items-center gap-3 rounded-lg px-2.5 py-2 text-left text-sm transition-colors duration-fast',
    selected ? 'bg-[var(--bg-selected)] text-content' : 'text-content-secondary hover:bg-[var(--bg-hover)]',
  )

  const renderItem = (item: SearchItem, index: number): ReactNode => {
    const selected = index === active
    const common = {
      id: optionId(item.key),
      role: 'option' as const,
      'aria-selected': selected,
      // For the E2E suite: what the row is, without parsing its text.
      'data-section': item.section,
      'data-id': item.section === 'files' ? ('all' in item ? 'all' : item.file.id) : item.section === 'documents' ? item.doc.id : item.section === 'vault' ? 'vault' : item.command.id,
      className: rowClass(selected),
      onMouseDown: (e: React.MouseEvent) => e.preventDefault(), // keep focus in the input
      onMouseEnter: () => setActive(index),
      onClick: () => perform(item),
    }
    if (item.section === 'files' && 'all' in item) {
      return (
        <div key={item.key} {...common}>
          <Search className="ml-1 mr-1 h-4 w-4 shrink-0 text-content-tertiary" aria-hidden />
          <span className="min-w-0 flex-1 truncate">{t('search.allFiles')}</span>
        </div>
      )
    }
    if (item.section === 'files') {
      return (
        <div key={item.key} {...common}>
          <ItemGlyph size="sm" item={item.file} />
          <span className="min-w-0 flex-1">
            <span className="block truncate text-content">{item.file.name}</span>
            <span className="block truncate text-xs text-content-tertiary">{item.file.place}</span>
          </span>
          <span className="num shrink-0 text-xs text-content-tertiary">{item.file.size}</span>
        </div>
      )
    }
    if (item.section === 'documents') {
      const meta = KIND_META[item.doc.kind]
      return (
        <div key={item.key} {...common}>
          <KindIcon kind={item.doc.kind} size={24} className="shrink-0" />
          <span className="min-w-0 flex-1 truncate"><Highlight text={item.doc.title} indices={item.indices} /></span>
          <span className="shrink-0 text-xs text-content-tertiary">{t(meta.labelKey)}</span>
        </div>
      )
    }
    if (item.section === 'vault') {
      const label = t('search.vault', { query: item.query })
      const hint = <span className="flex shrink-0 items-center gap-1 text-xs text-content-tertiary"><Lock className="h-3 w-3" aria-hidden />{t('search.vaultHint')}</span>
      return (
        <div key={item.key} {...common}>
          <span className="grid h-6 w-6 shrink-0 place-items-center rounded-md bg-surface-elevated text-content ring-1 ring-[var(--border-default)]" aria-hidden><VaultIcon className="h-3.5 w-3.5" /></span>
          {variant === 'panel' ? (
            // A phone is too narrow for both on one line: the hint goes under
            // the label, so the label is not cut down to "Search t…".
            <span className="flex min-w-0 flex-1 flex-col gap-0.5">
              <span className="truncate text-content">{label}</span>
              {hint}
            </span>
          ) : (
            <>
              <span className="min-w-0 flex-1 truncate text-content">{label}</span>
              {hint}
            </>
          )}
        </div>
      )
    }
    return (
      <div key={item.key} {...common}>
        <span className="grid h-6 w-6 shrink-0 place-items-center text-content-tertiary" aria-hidden>{item.command.icon}</span>
        <span className="min-w-0 flex-1 truncate"><Highlight text={item.command.label} indices={item.indices} /></span>
        {item.command.shortcut && <kbd className="shrink-0 text-2xs text-content-tertiary">{item.command.shortcut}</kbd>}
      </div>
    )
  }

  const onlyVault = !!q && flat.length === 1 && flat[0].section === 'vault'
  let index = -1

  return (
    <div ref={rootRef} className={cn('relative', className)}>
      <div className="relative">
        <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-content-tertiary" aria-hidden />
        <input
          ref={inputRef}
          type="search"
          role="combobox"
          aria-label={t('search.label')}
          aria-expanded={showList}
          aria-controls={listId}
          aria-autocomplete="list"
          aria-activedescendant={showList && activeItem ? optionId(activeItem.key) : undefined}
          autoComplete="off"
          spellCheck={false}
          autoFocus={autoFocus}
          value={query}
          placeholder={t('search.placeholder')}
          onChange={(e) => { setQuery(e.target.value); setOpen(true) }}
          onFocus={() => { setOpen(true); ensureDocs() }}
          onKeyDown={onKeyDown}
          className={cn(
            'h-10 w-full rounded-xl border border-line pl-9 pr-16 text-sm text-content placeholder:text-content-muted',
            // Focus looks like every other field (ui/Input): the accent border
            // plus the app's global focus ring, which the resting highlight
            // would otherwise override, so the highlight is dropped on focus.
            '[background:var(--card-sheen),var(--bg-surface)] [&:not(:focus)]:[box-shadow:var(--surface-highlight)]',
            'transition-colors duration-fast ease-out hover:border-line-strong focus:border-[var(--color-accent)] focus:outline-none',
            '[&::-webkit-search-cancel-button]:hidden',
          )}
        />
        {query ? (
          <button
            type="button"
            onClick={() => { setQuery(''); inputRef.current?.focus() }}
            aria-label={t('bulk.clear')}
            className="absolute right-2 top-1/2 grid h-7 w-7 -translate-y-1/2 place-items-center rounded-md text-content-tertiary hover:bg-[var(--bg-hover)] hover:text-content"
          >
            <X className="h-4 w-4" aria-hidden />
          </button>
        ) : (
          variant === 'bar' && (
            <kbd className="pointer-events-none absolute right-2.5 top-1/2 -translate-y-1/2 rounded-md border border-line px-1.5 py-0.5 font-sans text-2xs font-medium text-content-tertiary" aria-hidden>
              {shortcut}
            </kbd>
          )
        )}
      </div>

      {showList && (
        <div
          className={cn(
            variant === 'bar'
              ? 'absolute left-0 right-0 top-full z-50 mt-2 max-h-[min(70vh,560px)] overflow-y-auto rounded-xl border border-line bg-surface-elevated p-1.5 [box-shadow:var(--surface-highlight),var(--shadow-lg)]'
              : 'mt-3',
          )}
        >
          <div id={listId} role="listbox" aria-label={t('search.label')}>
            {sections.map((section) => (
              <div key={section.id} role="group" aria-labelledby={`${listId}-${section.id}`} className="py-1">
                <div id={`${listId}-${section.id}`} className="px-2.5 pb-1 pt-1.5 text-2xs font-medium uppercase tracking-[0.08em] text-content-tertiary">
                  {t(SECTION_LABEL[section.id])}
                </div>
                {section.items.map((item) => { index += 1; return renderItem(item, index) })}
              </div>
            ))}
          </div>
          {q && searching && (
            <p className="px-2.5 py-2 text-xs text-content-tertiary">{t('search.searching')}</p>
          )}
          {onlyVault && !searching && (
            <p className="px-2.5 pb-2 text-xs text-content-tertiary">{t('search.noMatches', { query: q })}</p>
          )}
        </div>
      )}
      <span className="sr-only" aria-live="polite">{q && !searching ? t('search.count', { n: String(flat.length) }) : ''}</span>
    </div>
  )
})

export default SearchBar
