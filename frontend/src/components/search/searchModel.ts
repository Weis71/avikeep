// components/search/searchModel.ts — what the search bar shows for a query.
//
// Pure (no React, no DOM, no network) so tests/search-model.test.ts can pin the
// grouping and the order down. The bar feeds it three sources:
//
//   files      the server's own search in the names of files and folders
//   documents  Workspace titles, decrypted in this browser
//   commands   the same list the command palette uses (useAppCommands)
//
// The Vault is deliberately not a source. Nothing in it can be read before its
// PIN; the bar offers to take the words there instead.

import { fuzzyMatch, fuzzyMatchAny } from '../command/fuzzy'
import type { Command } from '../command/CommandPalette'

export type SearchSectionId = 'files' | 'documents' | 'goto' | 'actions' | 'vault'

/** Display order of the sections: fixed, so the eye learns where things are. */
export const SECTION_ORDER: SearchSectionId[] = ['files', 'documents', 'goto', 'actions', 'vault']

/** Rows per section. Beyond these, refining the query beats scrolling. */
export const LIMITS: Record<Exclude<SearchSectionId, 'vault'>, number> = {
  files: 6,
  documents: 5,
  goto: 5,
  actions: 4,
}

/** With nothing typed: a few shortcuts instead of an empty box. */
export const IDLE_LIMITS = { actions: 4, goto: 6 } as const

/** What a command found only through a hidden keyword or its description gives up against one found by its name. */
export const HIDDEN_HIT_PENALTY = 8

export interface SearchFile {
  id: string
  name: string
  kind: 'file' | 'folder'
  mime?: string
  /** "" for a folder. */
  size: string
  /** Where it is: "Marketing › Plans". */
  place: string
}

export interface SearchDoc {
  id: string
  title: string
  kind: 'document' | 'spreadsheet' | 'presentation'
}

export type SearchItem =
  | { key: string; section: 'files'; file: SearchFile }
  | { key: string; section: 'files'; all: string }
  | { key: string; section: 'documents'; doc: SearchDoc; indices: number[] }
  | { key: string; section: 'goto' | 'actions'; command: Command; indices: number[] }
  | { key: string; section: 'vault'; query: string }

export interface SearchSection {
  id: SearchSectionId
  items: SearchItem[]
}

/** Actions are the commands that do something; everything else takes you somewhere. */
export function commandSection(c: Command): 'goto' | 'actions' {
  return c.id.startsWith('action-') ? 'actions' : 'goto'
}

/**
 * Ids of the "Go to" entries offered with an empty query: the products, in
 * rail order, then Settings. Anything else is one keystroke away.
 */
export const IDLE_GOTO_IDS = ['nav-home', 'nav-all', 'nav-workspace', 'nav-vault', 'nav-insights', 'nav-ai', 'nav-backup', 'nav-settings']

export interface SearchInput {
  query: string
  files: SearchFile[]
  /** The server found more than these. */
  moreFiles?: boolean
  docs: SearchDoc[]
  commands: Command[]
}

export function buildSections({ query, files, moreFiles, docs, commands }: SearchInput): SearchSection[] {
  const q = query.trim()

  if (!q) {
    const byId = new Map(commands.map((c) => [c.id, c]))
    const goto = IDLE_GOTO_IDS.map((id) => byId.get(id)).filter((c): c is Command => !!c).slice(0, IDLE_LIMITS.goto)
    const actions = commands.filter((c) => commandSection(c) === 'actions').slice(0, IDLE_LIMITS.actions)
    return [
      { id: 'actions' as const, items: actions.map((c) => ({ key: `actions:${c.id}`, section: 'actions' as const, command: c, indices: [] })) },
      { id: 'goto' as const, items: goto.map((c) => ({ key: `goto:${c.id}`, section: 'goto' as const, command: c, indices: [] })) },
    ].filter((s) => s.items.length > 0)
  }

  const sections: SearchSection[] = []

  // Files: the server already decided what matches and in which order.
  const fileItems: SearchItem[] = files.slice(0, LIMITS.files).map((f) => ({ key: `files:${f.id}`, section: 'files', file: f }))
  if (moreFiles || files.length > LIMITS.files) fileItems.push({ key: 'files:all', section: 'files', all: q })
  if (fileItems.length) sections.push({ id: 'files', items: fileItems })

  const docItems = docs
    .map((d) => ({ d, m: fuzzyMatch(q, d.title) }))
    .filter((x) => x.d.title && x.m.matched)
    .sort((a, b) => b.m.score - a.m.score)
    .slice(0, LIMITS.documents)
    .map(({ d, m }) => ({ key: `documents:${d.id}`, section: 'documents' as const, doc: d, indices: m.indices }))
  if (docItems.length) sections.push({ id: 'documents', items: docItems })

  const ranked = commands
    .map((c) => {
      // A hit on the command's own name counts in full and is highlighted. A
      // hit only on a hidden keyword or the description still finds it, but
      // gives up HIDDEN_HIT_PENALTY: the matcher prefers short targets, so
      // without it the keyword "secrets" (Vault) beat the label "Security &
      // Auth" for "sec". A strong hidden hit still beats a weak, scattered
      // label hit, because the better of the two scores is kept.
      const onLabel = fuzzyMatch(q, c.label)
      const hidden = fuzzyMatchAny(q, [c.description, ...(c.keywords ?? [])])
      const labelScore = onLabel.matched ? onLabel.score : -Infinity
      const hiddenScore = hidden.matched ? hidden.score - HIDDEN_HIT_PENALTY : -Infinity
      return {
        c,
        score: Math.max(labelScore, hiddenScore),
        matched: onLabel.matched || hidden.matched,
        indices: onLabel.matched ? onLabel.indices : [],
      }
    })
    .filter((x) => x.matched)
    .sort((a, b) => b.score - a.score)

  for (const id of ['goto', 'actions'] as const) {
    const items = ranked
      .filter((x) => commandSection(x.c) === id)
      .slice(0, LIMITS[id])
      .map((x) => ({ key: `${id}:${x.c.id}`, section: id, command: x.c, indices: x.indices }))
    if (items.length) sections.push({ id, items })
  }

  sections.push({ id: 'vault', items: [{ key: 'vault:query', section: 'vault', query: q }] })
  return sections.sort((a, b) => SECTION_ORDER.indexOf(a.id) - SECTION_ORDER.indexOf(b.id))
}

/** The rows in keyboard order: what ArrowDown walks through. */
export function flatten(sections: SearchSection[]): SearchItem[] {
  return sections.flatMap((s) => s.items)
}

/** Next highlighted row for an arrow key, wrapping at both ends. -1 stays -1 on an empty list. */
export function moveActive(current: number, count: number, delta: 1 | -1): number {
  if (count <= 0) return -1
  if (current < 0) return delta === 1 ? 0 : count - 1
  return (current + delta + count) % count
}
