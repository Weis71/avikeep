import { useEffect, useId, useMemo, useRef, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { ArrowRight, CornerDownLeft, Search, X } from 'lucide-react'
import { useLanguage } from '../../context/LanguageContext'
import { cn } from '../ui'
import { TOPIC_ICONS, topicTitleKey, type HelpLinkState } from './shared'
import { useHelpSearch } from './useHelp'

/** Renders text with the words that matched the query emphasised. */
export function Highlighted({ text, query }: { text: string; query: string }) {
  const searcher = useHelpSearch()
  const segments = useMemo(() => searcher.highlight(text, query), [searcher, text, query])
  return (
    <>
      {segments.map((s, i) => (s.hit
        ? <mark key={i} className="rounded-[3px] bg-transparent px-0 font-semibold text-content underline decoration-[color:var(--color-accent)] decoration-2 underline-offset-[3px]">{s.text}</mark>
        : <span key={i}>{s.text}</span>))}
    </>
  )
}

interface HelpSearchProps {
  size?: 'hero' | 'md'
  initialQuery?: string
  autoFocus?: boolean
  /** Bind "/" to focus this box. Only one box per page should take it. */
  shortcut?: boolean
  /** When set, typing updates the caller instead of opening a dropdown. */
  onQueryChange?: (q: string) => void
  /** Set when the box sits outside the Help Center: the page it is on. */
  from?: string
  className?: string
}

const DROPDOWN_LIMIT = 6

export default function HelpSearch({ size = 'md', initialQuery = '', autoFocus, shortcut, onQueryChange, from, className }: HelpSearchProps) {
  const { t } = useLanguage()
  const navigate = useNavigate()
  const searcher = useHelpSearch()
  const [query, setQuery] = useState(initialQuery)
  const [open, setOpen] = useState(false)
  const [active, setActive] = useState(0)
  const inputRef = useRef<HTMLInputElement>(null)
  const boxRef = useRef<HTMLDivElement>(null)
  const listId = useId()
  const inline = !!onQueryChange

  useEffect(() => { setQuery(initialQuery) }, [initialQuery])

  const results = useMemo(() => (query.trim() && !inline ? searcher.search(query, { limit: DROPDOWN_LIMIT }) : []), [query, inline, searcher])
  useEffect(() => { setActive(0) }, [query])

  useEffect(() => {
    if (!shortcut) return
    const onKey = (e: KeyboardEvent) => {
      const el = e.target as HTMLElement | null
      const typing = !!el && (el.tagName === 'INPUT' || el.tagName === 'TEXTAREA' || el.tagName === 'SELECT' || el.isContentEditable)
      if (e.key === '/' && !typing && !e.metaKey && !e.ctrlKey && !e.altKey) {
        e.preventDefault()
        inputRef.current?.focus()
      }
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [shortcut])

  // Close the dropdown on a click anywhere else.
  useEffect(() => {
    if (!open) return
    const onDown = (e: PointerEvent) => {
      if (boxRef.current && !boxRef.current.contains(e.target as Node)) setOpen(false)
    }
    document.addEventListener('pointerdown', onDown)
    return () => document.removeEventListener('pointerdown', onDown)
  }, [open])

  const change = (q: string) => {
    setQuery(q)
    if (inline) onQueryChange!(q)
    else setOpen(q.trim().length > 0)
  }

  const linkState = from ? { state: { from } satisfies HelpLinkState } : undefined
  const openArticle = (id: string) => {
    setOpen(false)
    navigate(`/support/articles/${id}`, linkState)
  }

  const seeAll = () => {
    setOpen(false)
    navigate(`/support/help?q=${encodeURIComponent(query.trim())}`, linkState)
  }

  const browse = () => {
    setOpen(false)
    navigate('/support/help', linkState)
  }

  const onKeyDown = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (e.key === 'Escape') {
      if (open) { e.preventDefault(); setOpen(false) } else if (query) { change('') } else inputRef.current?.blur()
      return
    }
    if (inline || !query.trim()) return
    // Options: each result, then "see all" (or every article, with no results).
    const count = results.length + 1
    if (e.key === 'ArrowDown') { e.preventDefault(); setOpen(true); setActive((a) => (a + 1) % count) }
    else if (e.key === 'ArrowUp') { e.preventDefault(); setOpen(true); setActive((a) => (a - 1 + count) % count) }
    else if (e.key === 'Enter') {
      e.preventDefault()
      if (open && active < results.length) openArticle(results[active].article.id)
      else if (results.length === 0) browse()
      else seeAll()
    }
  }

  const hero = size === 'hero'
  return (
    <div ref={boxRef} className={cn('group/search relative', className)}>
      <div
        className={cn(
          'flex items-center gap-3 rounded-2xl border bg-surface transition-[border-color,box-shadow] duration-base group-focus-within/search:border-line-strong',
          hero ? 'h-14 px-4 shadow-md border-line' : 'h-11 px-3.5 shadow-xs border-line',
          open && query.trim() && !inline && 'rounded-b-none',
        )}
      >
        <Search className={cn('shrink-0 text-content-tertiary', hero ? 'h-5 w-5' : 'h-4 w-4')} aria-hidden />
        <input
          ref={inputRef}
          value={query}
          autoFocus={autoFocus}
          onChange={(e) => change(e.target.value)}
          onFocus={() => { if (query.trim() && !inline) setOpen(true) }}
          onKeyDown={onKeyDown}
          placeholder={t('sc.search.placeholder')}
          aria-label={t('sc.search.label')}
          role={inline ? undefined : 'combobox'}
          aria-expanded={inline ? undefined : open}
          aria-controls={inline ? undefined : listId}
          aria-autocomplete={inline ? undefined : 'list'}
          aria-activedescendant={!inline && open ? `${listId}-${active}` : undefined}
          maxLength={200}
          // The frame around the box shows focus, as in the AI composer; the
          // global keyboard ring on the bare input drew a second ring inside it.
          className={cn('min-w-0 flex-1 bg-transparent text-content placeholder:text-content-tertiary focus:outline-none focus-visible:shadow-none', hero ? 'text-base' : 'text-sm')}
        />
        {query ? (
          <button type="button" onClick={() => { change(''); inputRef.current?.focus() }} aria-label={t('sc.search.clear')} className="rounded-md p-1 text-content-tertiary transition-colors hover:bg-surface-elevated hover:text-content">
            <X className="h-4 w-4" />
          </button>
        ) : shortcut ? (
          <kbd className="hidden rounded-md border border-line-subtle bg-surface-elevated px-1.5 py-0.5 font-mono text-2xs text-content-tertiary sm:inline">/</kbd>
        ) : null}
      </div>

      {!inline && open && query.trim() && (
        <div
          id={listId}
          role="listbox"
          className="absolute left-0 right-0 top-full z-30 -mt-px overflow-hidden rounded-b-2xl border border-t-0 border-line bg-surface shadow-lg animate-fade-in group-focus-within/search:border-line-strong"
        >
          <div className="max-h-[min(60vh,26rem)] overflow-y-auto p-1.5">
            {results.length === 0 ? (
              <div className="px-3 py-4 text-sm text-content-secondary">
                {t('sc.search.none', { q: query.trim() })}
              </div>
            ) : results.map((r, i) => {
              const Icon = TOPIC_ICONS[r.article.topic]
              return (
                <button
                  key={r.article.id}
                  id={`${listId}-${i}`}
                  role="option"
                  aria-selected={active === i}
                  type="button"
                  onMouseEnter={() => setActive(i)}
                  onClick={() => openArticle(r.article.id)}
                  className={cn('flex w-full items-start gap-3 rounded-xl px-3 py-2.5 text-left transition-colors', active === i ? 'bg-surface-elevated' : 'hover:bg-surface-elevated')}
                >
                  <span className="mt-0.5 flex h-7 w-7 shrink-0 items-center justify-center rounded-lg border border-line-subtle text-content-secondary">
                    <Icon className="h-3.5 w-3.5" />
                  </span>
                  <span className="min-w-0 flex-1">
                    <span className="block text-sm text-content"><Highlighted text={r.article.title} query={query} /></span>
                    <span className="mt-0.5 block truncate text-xs text-content-tertiary">
                      {t(topicTitleKey(r.article.topic))} · <Highlighted text={r.snippet ?? r.article.summary} query={query} />
                    </span>
                  </span>
                  {active === i && <CornerDownLeft className="mt-1.5 h-3.5 w-3.5 shrink-0 text-content-tertiary" aria-hidden />}
                </button>
              )
            })}
          </div>
          <button
            type="button"
            id={`${listId}-${results.length}`}
            role="option"
            aria-selected={active === results.length}
            onMouseEnter={() => setActive(results.length)}
            onClick={results.length === 0 ? browse : seeAll}
            className={cn('flex w-full items-center justify-between gap-2 border-t border-line-subtle px-4 py-3 text-left text-xs font-medium transition-colors', active === results.length ? 'bg-surface-elevated text-content' : 'text-content-secondary hover:bg-surface-elevated hover:text-content')}
          >
            {results.length === 0 ? t('sc.home.allArticles') : t('sc.search.seeAll', { q: query.trim() })}
            <ArrowRight className="h-3.5 w-3.5" aria-hidden />
          </button>
        </div>
      )}
    </div>
  )
}
