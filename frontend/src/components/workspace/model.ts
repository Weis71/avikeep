// workspace/model.ts — the hub's shared vocabulary.
//
// Everything the Workspace UI agrees on lives here: the decrypted document
// shape, status and folder-colour metadata, the section list, and the pure
// filter/sort function the browse view and the dashboard both run on.
//
// Keeping the derivation pure (no hooks, no context) is what lets the
// dashboard reuse the exact same "recent" and "starred" logic the browse view
// uses, instead of two subtly different definitions drifting apart.

import { LayoutDashboard, Files, PenLine, Eye, CheckCircle2, Archive } from 'lucide-react'
import {
  IconRecent, IconFavorites, IconFolder, IconSharedWithMe, IconSharedByMe,
} from './icons'
import type { WorkspaceIconType } from './icons'
import type { WorkspaceDocumentWire, WorkspaceFolderColor, WorkspaceStatus } from '../../api'
import type { TranslationKey } from '../../i18n'

/** A document with its ciphertext fields already opened. */
export interface WorkspaceDoc extends WorkspaceDocumentWire {
  title: string
  tags: string[]
}

export interface WorkspaceFolderView {
  id: string
  name: string
  color: WorkspaceFolderColor
  createdAt: string
  /** Filled by the shell so folder chips can show a count without a re-scan. */
  count: number
}

// ── Sections ─────────────────────────────────────────────────────────────────

/**
 * `shared` is the recipient's inbox — documents other people shared with me.
 * `sharedByMe` is the mirror an owner needs: my documents that other people can
 * currently open. They are deliberately two sections rather than one toggle,
 * because the answer to "who can read this?" should not be a mode you have to
 * remember you are in.
 */
export type SectionId =
  | 'home' | 'all' | 'recent' | 'starred' | 'shared' | 'sharedByMe' | 'folders'

export interface SectionDef {
  id: SectionId
  icon: WorkspaceIconType
  labelKey: TranslationKey
}

export const SECTIONS: readonly SectionDef[] = [
  { id: 'home',    icon: LayoutDashboard,  labelKey: 'workspace.section.home' },
  { id: 'all',     icon: Files,            labelKey: 'workspace.section.all' },
  { id: 'recent',  icon: IconRecent,       labelKey: 'workspace.section.recent' },
  { id: 'starred', icon: IconFavorites,    labelKey: 'workspace.section.starred' },
  { id: 'folders', icon: IconFolder,       labelKey: 'workspace.section.folders' },
  { id: 'shared',  icon: IconSharedWithMe, labelKey: 'workspace.section.shared' },
  { id: 'sharedByMe', icon: IconSharedByMe, labelKey: 'workspace.section.sharedByMe' },
] as const

// ── Status ───────────────────────────────────────────────────────────────────
// Colours are semantic state tokens, never raw hex, so light mode is correct
// by construction — index.css defines darker variants under [data-theme='light'].

export interface StatusMeta {
  icon: WorkspaceIconType
  labelKey: TranslationKey
  fg: string
  bg: string
  border: string
}

export const STATUS_META: Record<WorkspaceStatus, StatusMeta> = {
  draft:     { icon: PenLine,      labelKey: 'workspace.status.draft',    fg: 'text-content-tertiary', bg: 'bg-surface-elevated', border: 'border-line' },
  in_review: { icon: Eye,          labelKey: 'workspace.status.inReview', fg: 'text-warning', bg: 'bg-warning-soft', border: 'border-warning-border' },
  final:     { icon: CheckCircle2, labelKey: 'workspace.status.final',    fg: 'text-success', bg: 'bg-success-soft', border: 'border-success-border' },
  archived:  { icon: Archive,      labelKey: 'workspace.status.archived', fg: 'text-content-muted', bg: 'bg-surface-elevated', border: 'border-line' },
}

export const STATUS_ORDER: readonly WorkspaceStatus[] = ['draft', 'in_review', 'final', 'archived'] as const

// ── Folder colours ───────────────────────────────────────────────────────────
// The palette is a fixed key set (mirrored by validFolderColor in the Go
// handler) so the stored value stays meaningful if the palette is re-tuned.

export interface FolderColorMeta {
  labelKey: TranslationKey
  fg: string
  bg: string
  border: string
  /** Solid dot for the colour picker. */
  dot: string
}

export const FOLDER_COLORS: Record<WorkspaceFolderColor, FolderColorMeta> = {
  slate:  { labelKey: 'workspace.color.slate',  fg: 'text-content-secondary', bg: 'bg-surface-elevated', border: 'border-line',           dot: 'bg-content-tertiary' },
  blue:   { labelKey: 'workspace.color.blue',   fg: 'text-info',              bg: 'bg-info-soft',        border: 'border-info-border',    dot: 'bg-info' },
  green:  { labelKey: 'workspace.color.green',  fg: 'text-success',           bg: 'bg-success-soft',     border: 'border-success-border', dot: 'bg-success' },
  amber:  { labelKey: 'workspace.color.amber',  fg: 'text-warning',           bg: 'bg-warning-soft',     border: 'border-warning-border', dot: 'bg-warning' },
  violet: { labelKey: 'workspace.color.violet', fg: 'text-[var(--color-violet)]', bg: 'bg-[var(--color-violet-soft)]', border: 'border-[var(--color-violet-border)]', dot: 'bg-[var(--color-violet)]' },
  rose:   { labelKey: 'workspace.color.rose',   fg: 'text-danger',            bg: 'bg-danger-soft',      border: 'border-danger-border',  dot: 'bg-danger' },
}

export const FOLDER_COLOR_ORDER: readonly WorkspaceFolderColor[] =
  ['slate', 'blue', 'green', 'amber', 'violet', 'rose'] as const

// ── Filtering & sorting ──────────────────────────────────────────────────────

export type SortKey = 'modified' | 'created' | 'name' | 'size'
export type ViewMode = 'grid' | 'list'

export interface BrowseQuery {
  section: SectionId
  search: string
  kinds: Set<string>
  statuses: Set<WorkspaceStatus>
  tags: Set<string>
  folderId: string | null
  sort: SortKey
}

/** "Recent" means opened or edited within the last 14 days. */
const RECENT_WINDOW_MS = 14 * 24 * 60 * 60 * 1000

export function lastTouched(doc: WorkspaceDoc): number {
  // opened_at wins when present — reading a document is the strongest signal
  // that it's on your mind, and a background autosave shouldn't outrank it.
  return new Date(doc.opened_at || doc.updated_at).getTime()
}

export function isRecent(doc: WorkspaceDoc, now = Date.now()): boolean {
  return now - lastTouched(doc) < RECENT_WINDOW_MS
}

/**
 * The single source of truth for what a section shows. Both the browse view
 * and the dashboard call this, so "Starred" can never mean two things.
 */
export function selectDocuments(docs: WorkspaceDoc[], q: BrowseQuery): WorkspaceDoc[] {
  const needle = q.search.trim().toLowerCase()
  const now = Date.now()

  const filtered = docs.filter((d) => {
    switch (q.section) {
      case 'starred': if (!d.starred) return false; break
      case 'recent':  if (!isRecent(d, now)) return false; break
      // What others shared is a list of its own (SharedWithMe.tsx).
      case 'shared':  return false
      // Mine, and at least one other person can open it now.
      case 'sharedByMe': if (d.share_count < 1) return false; break
      default: break
    }
    // Archived documents stay out of the general views unless explicitly asked
    // for; that is the entire point of archiving.
    if (d.status === 'archived' && !q.statuses.has('archived') && q.section !== 'all') return false
    if (q.folderId !== null && d.folder_id !== q.folderId) return false
    if (q.kinds.size && !q.kinds.has(d.kind)) return false
    if (q.statuses.size && !q.statuses.has(d.status)) return false
    if (q.tags.size && !d.tags.some((t) => q.tags.has(t))) return false
    if (needle) {
      const inTitle = d.title.toLowerCase().includes(needle)
      const inTags = d.tags.some((t) => t.toLowerCase().includes(needle))
      if (!inTitle && !inTags) return false
    }
    return true
  })

  const byName = (d: WorkspaceDoc) => (d.title || '￿').toLowerCase()

  return filtered.sort((a, b) => {
    // Starred floats in every view except the explicitly time-ordered one,
    // where forcing it would defeat the sort the user just chose.
    if (q.section !== 'recent' && a.starred !== b.starred) return a.starred ? -1 : 1
    switch (q.sort) {
      case 'name':     return byName(a).localeCompare(byName(b))
      case 'created':  return b.created_at.localeCompare(a.created_at)
      case 'size':     return b.size_bytes - a.size_bytes
      default:         return lastTouched(b) - lastTouched(a)
    }
  })
}

/** Every distinct tag across the library, alphabetised, for the filter row. */
export function allTags(docs: WorkspaceDoc[]): string[] {
  const set = new Set<string>()
  for (const d of docs) for (const t of d.tags) set.add(t)
  return [...set].sort((a, b) => a.localeCompare(b))
}

export interface WorkspaceStats {
  total: number
  documents: number
  spreadsheets: number
  presentations: number
  starred: number
  folders: number
  recent: number
  totalBytes: number
}

export function computeStats(docs: WorkspaceDoc[], folderCount: number): WorkspaceStats {
  const now = Date.now()
  return {
    total: docs.length,
    documents: docs.filter((d) => d.kind === 'document').length,
    spreadsheets: docs.filter((d) => d.kind === 'spreadsheet').length,
    presentations: docs.filter((d) => d.kind === 'presentation').length,
    starred: docs.filter((d) => d.starred).length,
    folders: folderCount,
    recent: docs.filter((d) => isRecent(d, now)).length,
    totalBytes: docs.reduce((sum, d) => sum + d.size_bytes, 0),
  }
}

// ── Home analytics ───────────────────────────────────────────────────────────
// Everything below is derived from data already decrypted in memory. Nothing
// is computed server-side, nothing is sent anywhere — the "insights" on the
// Home page are arithmetic over the user's own library, not telemetry.

const DAY_MS = 24 * 60 * 60 * 1000

/** Where a category/suggestion tile sends you when clicked. */
export interface BrowseIntent {
  section?: SectionId
  kinds?: string[]
  statuses?: WorkspaceStatus[]
  folderId?: string | null
  search?: string
}

export type SuggestionTone = 'info' | 'warning' | 'success' | 'neutral'

export interface Suggestion {
  id: string
  icon: WorkspaceIconType
  tone: SuggestionTone
  titleKey: TranslationKey
  bodyKey: TranslationKey
  /** Substituted into both strings as {{n}}. */
  count: number
  intent: BrowseIntent
  ctaKey: TranslationKey
}

/**
 * Smart suggestions.
 *
 * Deliberately rule-based and honest: each one is a fact about the library
 * ("6 documents aren't in a folder"), not a guess dressed up as intelligence.
 * Ordered by how actionable they are, capped at three so the section stays a
 * nudge rather than a chore list.
 */
export function buildSuggestions(
  docs: WorkspaceDoc[],
  folders: WorkspaceFolderView[],
): Suggestion[] {
  const now = Date.now()
  const out: Suggestion[] = []

  const inReview = docs.filter((d) => d.status === 'in_review')
  if (inReview.length) {
    out.push({
      id: 'review', icon: Eye, tone: 'warning', count: inReview.length,
      titleKey: 'workspace.sug.reviewTitle', bodyKey: 'workspace.sug.reviewBody',
      ctaKey: 'workspace.sug.reviewCta',
      intent: { section: 'all', statuses: ['in_review'] },
    })
  }

  // Only worth surfacing once there's enough in the library for filing to
  // actually help — nagging someone with three documents is noise.
  const unfiled = docs.filter((d) => !d.folder_id)
  if (unfiled.length >= 4 && docs.length >= 5) {
    out.push({
      id: 'organise', icon: IconFolder, tone: 'info', count: unfiled.length,
      titleKey: 'workspace.sug.organiseTitle', bodyKey: 'workspace.sug.organiseBody',
      ctaKey: 'workspace.sug.organiseCta',
      intent: { section: 'folders' },
    })
  }

  const stale = docs.filter((d) => d.status === 'draft' && now - lastTouched(d) > 30 * DAY_MS)
  if (stale.length) {
    out.push({
      id: 'stale', icon: IconRecent, tone: 'neutral', count: stale.length,
      titleKey: 'workspace.sug.staleTitle', bodyKey: 'workspace.sug.staleBody',
      ctaKey: 'workspace.sug.staleCta',
      intent: { section: 'all', statuses: ['draft'] },
    })
  }

  if (docs.length >= 3 && docs.every((d) => !d.starred)) {
    out.push({
      id: 'star', icon: IconFavorites, tone: 'success', count: 0,
      titleKey: 'workspace.sug.starTitle', bodyKey: 'workspace.sug.starBody',
      ctaKey: 'workspace.sug.starCta',
      intent: { section: 'all' },
    })
  }

  if (docs.length >= 4 && folders.length === 0) {
    out.push({
      id: 'folder', icon: IconFolder, tone: 'info', count: docs.length,
      titleKey: 'workspace.sug.folderTitle', bodyKey: 'workspace.sug.folderBody',
      ctaKey: 'workspace.sug.folderCta',
      intent: { section: 'folders' },
    })
  }

  return out.slice(0, 3)
}

export interface WeeklyPulse {
  /** Documents created in the last 7 days. */
  created: number
  /** Documents touched (opened or edited) in the last 7 days. */
  touched: number
  /** Per-day activity counts, oldest → newest, length 7. */
  spark: number[]
  /** Days in the last 7 with at least one activity entry. */
  activeDays: number
}

/**
 * The "this week" widget. Buckets by local calendar day rather than rolling
 * 24h windows so the bars line up with what the user thinks of as days.
 */
export function weeklyPulse(docs: WorkspaceDoc[], activityDates: string[]): WeeklyPulse {
  const startOfToday = new Date()
  startOfToday.setHours(0, 0, 0, 0)
  const dayIndex = (iso: string) => {
    const d = new Date(iso)
    if (Number.isNaN(d.getTime())) return -1
    d.setHours(0, 0, 0, 0)
    const diff = Math.round((startOfToday.getTime() - d.getTime()) / DAY_MS)
    // 0 = today … 6 = six days ago; anything else falls outside the window.
    return diff >= 0 && diff <= 6 ? 6 - diff : -1
  }

  const spark = [0, 0, 0, 0, 0, 0, 0]
  for (const iso of activityDates) {
    const i = dayIndex(iso)
    if (i >= 0) spark[i]++
  }

  const weekAgo = Date.now() - 7 * DAY_MS
  return {
    created: docs.filter((d) => new Date(d.created_at).getTime() >= weekAgo).length,
    touched: docs.filter((d) => lastTouched(d) >= weekAgo).length,
    spark,
    activeDays: spark.filter((n) => n > 0).length,
  }
}

/** Empty query, so callers can spread-and-override rather than build one. */
export function emptyQuery(section: SectionId = 'all'): BrowseQuery {
  return {
    section,
    search: '',
    kinds: new Set(),
    statuses: new Set(),
    tags: new Set(),
    folderId: null,
    sort: 'modified',
  }
}
