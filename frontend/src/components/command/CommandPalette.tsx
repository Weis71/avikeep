import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import type { ReactNode } from 'react'
import { createPortal } from 'react-dom'
import { AnimatePresence, motion } from 'framer-motion'
import { Search, CornerDownLeft, ArrowUp, ArrowDown } from 'lucide-react'
import { cn } from '../ui/cn'
import { EmptyState } from '../ui/Feedback'
import { fuzzyMatchAny } from './fuzzy'

/**
 * Command palette (⌘K / Ctrl+K).
 *
 * Architecture note: the palette knows nothing about vaults, files or spaces.
 * Callers hand it `commands`, and each area of the app contributes its own —
 * so adding a searchable surface later never means editing this file. That
 * matters because the alternative (a palette that imports from every feature)
 * becomes the most coupled module in the codebase within a month.
 *
 * Keyboard contract, matching what Linear/Raycast users already expect:
 *   ⌘K / Ctrl+K  toggle
 *   ↑ ↓          move, wrapping at both ends
 *   ⏎            run the highlighted command
 *   Esc          close
 *
 * The list is a listbox with aria-activedescendant rather than roving focus:
 * the input must keep DOM focus so typing continues to work while the
 * highlight moves, which is exactly the case aria-activedescendant exists for.
 */

export interface Command {
  id: string
  label: string
  /** Second line. Also searched, so "trash" can find "Deleted files". */
  description?: string
  /** Grouping header. Results keep the order groups first appear in. */
  group: string
  icon?: ReactNode
  /** Extra search terms that shouldn't be displayed. */
  keywords?: string[]
  /** Right-aligned hint, e.g. a shortcut. */
  shortcut?: string
  perform: () => void
}

export interface CommandPaletteProps {
  open: boolean
  onClose: () => void
  commands: Command[]
  placeholder?: string
}

/** Cap on rendered rows. Beyond this the list stops being scannable, and
 *  rendering hundreds of nodes per keystroke is the main way palettes get
 *  slow. Refining the query is faster than scrolling. */
const MAX_RESULTS = 40

export function CommandPalette({ open, onClose, commands, placeholder = 'Search or jump to…' }: CommandPaletteProps) {
  const [query, setQuery] = useState('')
  const [active, setActive] = useState(0)
  const inputRef = useRef<HTMLInputElement>(null)
  const listRef = useRef<HTMLDivElement>(null)
  const restoreFocusRef = useRef<HTMLElement | null>(null)

  // Rank, cap, then group — grouping last so a group can't smuggle a
  // low-scoring item above a better match from another group.
  const groups = useMemo(() => {
    const scored = commands
      .map(c => ({ c, m: fuzzyMatchAny(query, [c.label, c.description, ...(c.keywords ?? [])]) }))
      .filter(x => x.m.matched)
      .sort((a, b) => b.m.score - a.m.score)
      .slice(0, MAX_RESULTS)

    const order: string[] = []
    const byGroup = new Map<string, Command[]>()
    for (const { c } of scored) {
      if (!byGroup.has(c.group)) { byGroup.set(c.group, []); order.push(c.group) }
      byGroup.get(c.group)!.push(c)
    }
    return order.map(name => ({ name, items: byGroup.get(name)! }))
  }, [commands, query])

  /** Flattened view — the highlight indexes into this, not into groups. */
  const flat = useMemo(() => groups.flatMap(g => g.items), [groups])

  useEffect(() => { setActive(0) }, [query])

  useEffect(() => {
    if (!open) {
      restoreFocusRef.current?.focus?.()
      return
    }
    restoreFocusRef.current = document.activeElement as HTMLElement | null
    setQuery('')
    setActive(0)
    const id = window.requestAnimationFrame(() => inputRef.current?.focus())
    return () => window.cancelAnimationFrame(id)
  }, [open])

  // Keep the highlighted row in view without yanking the whole page.
  useEffect(() => {
    if (!open) return
    const el = listRef.current?.querySelector<HTMLElement>(`[data-index="${active}"]`)
    el?.scrollIntoView({ block: 'nearest' })
  }, [active, open])

  const run = useCallback((cmd: Command | undefined) => {
    if (!cmd) return
    onClose()
    // Defer so the palette has unmounted before the command runs — otherwise a
    // command that moves focus fights the palette's own focus restoration.
    window.requestAnimationFrame(() => cmd.perform())
  }, [onClose])

  const onKeyDown = (e: React.KeyboardEvent) => {
    switch (e.key) {
      case 'Escape':
        e.preventDefault(); onClose(); break
      case 'ArrowDown':
        e.preventDefault()
        if (flat.length) setActive(i => (i + 1) % flat.length)
        break
      case 'ArrowUp':
        e.preventDefault()
        if (flat.length) setActive(i => (i - 1 + flat.length) % flat.length)
        break
      case 'Home':
        e.preventDefault(); setActive(0); break
      case 'End':
        e.preventDefault(); setActive(Math.max(0, flat.length - 1)); break
      case 'Enter':
        e.preventDefault(); run(flat[active]); break
    }
  }

  let renderIndex = -1

  return createPortal(
    <AnimatePresence>
      {open && (
        <div className="fixed inset-0 z-[400] flex items-start justify-center p-4 pt-[12vh]">
          <motion.div
            initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }}
            transition={{ duration: 0.12 }}
            className="absolute inset-0 bg-black/50"
            onClick={onClose}
            aria-hidden="true"
          />
          <motion.div
            role="dialog"
            aria-modal="true"
            aria-label="Command palette"
            initial={{ opacity: 0, y: -8, scale: 0.98 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={{ opacity: 0, y: -8, scale: 0.98 }}
            transition={{ duration: 0.15, ease: [0.22, 1, 0.36, 1] }}
            onKeyDown={onKeyDown}
            className={cn(
              'relative w-full max-w-xl flex flex-col overflow-hidden',
              'bg-surface border border-line rounded-xl shadow-lg',
            )}
          >
            {/* Search row */}
            <div className="flex items-center gap-2.5 px-4 h-12 border-b border-line-subtle shrink-0">
              <Search className="w-4 h-4 text-content-tertiary shrink-0" aria-hidden="true" />
              <input
                ref={inputRef}
                value={query}
                onChange={e => setQuery(e.target.value)}
                placeholder={placeholder}
                aria-label="Search commands"
                aria-controls="command-list"
                aria-activedescendant={flat[active] ? `command-${flat[active].id}` : undefined}
                autoComplete="off"
                spellCheck={false}
                className="flex-1 bg-transparent text-sm text-content placeholder:text-content-muted outline-none"
              />
              <kbd className="text-2xs text-content-tertiary border border-line rounded-sm px-1.5 py-0.5 shrink-0">
                Esc
              </kbd>
            </div>

            {/* Results */}
            <div
              id="command-list"
              ref={listRef}
              role="listbox"
              aria-label="Results"
              className="overflow-y-auto max-h-[min(24rem,50vh)] p-1.5"
            >
              {flat.length === 0 ? (
                <EmptyState
                  size="sm"
                  title="No results"
                  description={query ? `Nothing matches “${query}”.` : 'Start typing to search.'}
                />
              ) : (
                groups.map(group => (
                  <div key={group.name} className="mb-1 last:mb-0">
                    <div className="px-2.5 py-1.5 text-2xs font-semibold uppercase tracking-wide text-content-tertiary">
                      {group.name}
                    </div>
                    {group.items.map(cmd => {
                      renderIndex++
                      const i = renderIndex
                      const isActive = i === active
                      return (
                        <div
                          key={cmd.id}
                          id={`command-${cmd.id}`}
                          data-index={i}
                          role="option"
                          aria-selected={isActive}
                          onClick={() => run(cmd)}
                          onMouseMove={() => setActive(i)}
                          className={cn(
                            'flex items-center gap-3 px-2.5 py-2 rounded-md cursor-pointer',
                            'transition-colors duration-fast ease-out',
                            isActive ? 'bg-surface-elevated' : 'row-hover-elevated',
                          )}
                        >
                          {cmd.icon && (
                            <span className={cn('shrink-0', isActive ? 'text-content' : 'text-content-tertiary')} aria-hidden="true">
                              {cmd.icon}
                            </span>
                          )}
                          <span className="flex-1 min-w-0">
                            <span className={cn('block text-sm truncate', isActive ? 'text-content' : 'text-content-secondary')}>
                              {cmd.label}
                            </span>
                            {cmd.description && (
                              <span className="block text-2xs text-content-tertiary truncate">{cmd.description}</span>
                            )}
                          </span>
                          {cmd.shortcut && (
                            <kbd className="text-2xs text-content-tertiary border border-line rounded-sm px-1.5 py-0.5 shrink-0">
                              {cmd.shortcut}
                            </kbd>
                          )}
                        </div>
                      )
                    })}
                  </div>
                ))
              )}
            </div>

            {/* Hint bar — teaches the shortcuts without a tour. */}
            <div className="flex items-center gap-4 px-4 h-9 border-t border-line-subtle text-2xs text-content-tertiary shrink-0">
              <span className="flex items-center gap-1">
                <ArrowUp className="w-3 h-3" aria-hidden="true" />
                <ArrowDown className="w-3 h-3" aria-hidden="true" />
                navigate
              </span>
              <span className="flex items-center gap-1">
                <CornerDownLeft className="w-3 h-3" aria-hidden="true" />
                select
              </span>
              <span className="ml-auto tabular-nums">
                {flat.length} result{flat.length === 1 ? '' : 's'}
              </span>
            </div>
          </motion.div>
        </div>
      )}
    </AnimatePresence>,
    document.body,
  )
}

/**
 * Global ⌘K / Ctrl+K listener.
 *
 * Skips the shortcut while the user is typing in a field, so ⌘K inside a
 * search box or the AI composer does nothing surprising. The palette's own
 * input is exempt via the `open` check in the caller.
 */
export function useCommandPaletteShortcut(onToggle: () => void) {
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key.toLowerCase() !== 'k' || !(e.metaKey || e.ctrlKey)) return
      const el = document.activeElement
      const typing = el instanceof HTMLElement &&
        (el.tagName === 'INPUT' || el.tagName === 'TEXTAREA' || el.isContentEditable)
      if (typing && !el.closest('[aria-label="Command palette"]')) return
      e.preventDefault()
      onToggle()
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [onToggle])
}
