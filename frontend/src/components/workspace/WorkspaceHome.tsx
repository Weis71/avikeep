import { useMemo, useRef } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import { motion } from 'framer-motion'
import {
  Files, ArrowRight, FolderPlus, ShieldCheck, Flame, Plus,
  ChevronRight,
} from 'lucide-react'
import {
  IconFavorites, IconRecent, IconSmartSuggestions, IconSearch,
  IconImport, IconAnalytics, IconActivity, IconWorkspaceOverview,
  IconProductivityWidgets, IconDocumentKey,
} from './icons'
import type { WorkspaceIconType } from './icons'
import { Button, cn } from '../ui'
import { useLanguage } from '../../context/LanguageContext'
import { useFormat } from '../../context/PreferencesContext'
import { useAuth } from '../../context/AuthContext'
import { useAnswer } from '../../hooks/useAnswer'
import { useSearchKey } from '../../hooks/useSearchKey'
import { workspaceApi } from '../../api'
import type { WorkspaceActivityAction, WorkspaceActivityWire } from '../../api'
import type { TranslationKey } from '../../i18n'
import { formatBytes } from '../../utils/format'
import { lensPath, newDocumentPath, workspacePath } from '../../utils/places'
import { KIND_META, KIND_ORDER } from './kinds'
import {
  computeStats, lastTouched, buildSuggestions, weeklyPulse,
  STATUS_META, STATUS_ORDER,
  type WorkspaceDoc, type WorkspaceFolderView, type BrowseIntent, type SuggestionTone,
} from './model'
import type { WorkspaceKind } from '../../utils/workspace/provider'
import type { PublicKeys } from '../../utils/workspace/fingerprint'
import { StatusBadge } from './DocumentCard'
import EncryptionCard from './EncryptionCard'
import KindIcon, { KIND_PALETTE } from './KindIcon'
import KindArt from './KindArt'
import { relativeTime } from '../home/homeLogic'

/**
 * Workspace Home — the productivity hub's landing surface.
 *
 * Ordered by intent, not by data availability: get back into work, start
 * something, act on what needs attention, then (secondary) browse and reflect.
 * Counters sit near the bottom because a number is not why anyone opens a
 * workspace.
 *
 * Every colour is a semantic token and every size is a scale step, so light
 * and OLED dark are both correct by construction rather than by two sets of
 * overrides.
 */

export interface WorkspaceHomeProps {
  docs: WorkspaceDoc[]
  folders: WorkspaceFolderView[]
  onCreateFolder: () => void
  onImport: () => void
  /** Jump to the browse view with a filter pre-applied. */
  onBrowse: (intent: BrowseIntent) => void
  /** One's own keys for sharing, once they are there. */
  identity: PublicKeys | null
}

const EASE = [0.22, 1, 0.36, 1] as const

/** Staggered section entrance — one shared rhythm, so the page settles as a whole. */
const section = (i: number) => ({
  initial: { opacity: 0, y: 10 },
  animate: { opacity: 1, y: 0 },
  transition: { duration: 0.32, delay: i * 0.05, ease: EASE },
})

const TONE_STYLES: Record<SuggestionTone, { bg: string; border: string; fg: string }> = {
  info:    { bg: 'bg-info-soft',    border: 'border-info-border',    fg: 'text-info' },
  warning: { bg: 'bg-warning-soft', border: 'border-warning-border', fg: 'text-warning' },
  success: { bg: 'bg-success-soft', border: 'border-success-border', fg: 'text-success' },
  neutral: { bg: 'bg-surface-elevated', border: 'border-line',       fg: 'text-content-tertiary' },
}

export default function WorkspaceHome({
  docs, folders, onCreateFolder, onImport, onBrowse, identity,
}: WorkspaceHomeProps) {
  const { t } = useLanguage()
  const { me, user } = useAuth()
  const navigate = useNavigate()
  const searchRef = useRef<HTMLInputElement>(null)
  useSearchKey(searchRef)
  const { data } = useAnswer('activity', () => workspaceApi.activity(200))
  const activity = useMemo(() => data?.activity ?? [], [data])

  const stats = useMemo(() => computeStats(docs, folders.length), [docs, folders.length])
  const recent = useMemo(
    () => [...docs].sort((a, b) => lastTouched(b) - lastTouched(a)).slice(0, 4),
    [docs],
  )
  const favorites = useMemo(() => docs.filter((d) => d.starred).slice(0, 8), [docs])
  const suggestions = useMemo(() => buildSuggestions(docs, folders), [docs, folders])
  const pulse = useMemo(
    () => weeklyPulse(docs, activity.map((a) => a.created_at)),
    [docs, activity],
  )

  const firstName = (user?.full_name || '').trim().split(/\s+/)[0] || ''
  const greeting = (() => {
    const h = new Date().getHours()
    if (h < 12) return t('workspace.greetMorning')
    if (h < 18) return t('workspace.greetAfternoon')
    return t('workspace.greetEvening')
  })()

  const submitSearch = (value: string) => {
    const q = value.trim()
    if (q) onBrowse({ section: 'all', search: q })
  }

  // ── First run ─────────────────────────────────────────────────────────────
  if (docs.length === 0) {
    return <EmptyHome onImport={onImport} onCreateFolder={onCreateFolder} />
  }

  return (
    <div className="space-y-10">

      {/* ── Greeting + search ──────────────────────────────────────────────
          The page header above already names the page, so the greeting is a
          line of context, not a second headline. */}
      <motion.div {...section(0)} className="flex flex-col gap-4 lg:flex-row lg:items-center lg:justify-between">
        <div className="min-w-0">
          <h2 className="flex items-center gap-2 text-xl font-semibold tracking-tight text-content">
            <span className="truncate">{firstName ? `${greeting}, ${firstName}` : greeting}</span>
            {/* Decorative only, and outside the translated string so no
                locale has to carry an emoji it doesn't want. */}
            <span aria-hidden="true" className="leading-none">👋</span>
          </h2>
          <p className="mt-1 text-sm text-content-secondary tabular-nums">
            {t('workspace.homeSubtitle', { count: stats.total, recent: stats.recent })}
          </p>
        </div>

        {/* Submits to the All tab rather than filtering in place: Home is a
            launchpad, and results belong where the filters and sort live. */}
        <div className="relative w-full lg:max-w-md">
          <IconSearch
            className="absolute left-3.5 top-1/2 -translate-y-1/2 w-4 h-4 text-content-tertiary pointer-events-none"
            aria-hidden="true"
          />
          <input
            ref={searchRef}
            type="search"
            enterKeyHint="search"
            placeholder={t('workspace.searchPlaceholder')}
            aria-label={t('workspace.searchPlaceholder')}
            onKeyDown={(e) => { if (e.key === 'Enter') submitSearch(e.currentTarget.value) }}
            className="w-full h-11 pl-10 pr-12 rounded-xl border border-line bg-surface shadow-xs
                       text-sm text-content placeholder:text-content-muted outline-none
                       transition-[border-color,box-shadow] duration-base ease-out
                       hover:border-line-strong
                       focus:border-[var(--color-accent)]
                       focus:shadow-[0_0_0_4px_var(--color-accent-shadow)]
                       [&::-webkit-search-cancel-button]:appearance-none"
          />
          {/* content-secondary, not tertiary: tertiary on surface-elevated
              measures 4.34:1 in the light theme, under AA for text this small. */}
          <kbd
            className="absolute right-3 top-1/2 -translate-y-1/2 hidden sm:inline-flex items-center
                       h-6 px-2 rounded-md border border-line bg-surface-elevated
                       text-2xs font-medium text-content-secondary pointer-events-none"
          >
            {t('workspace.searchHint')}
          </kbd>
        </div>
      </motion.div>

      {/* ── Create new ─────────────────────────────────────────────────────
          A blank page of each kind, the way an office suite opens: the
          picture says what you will get before you read the label. */}
      <motion.section {...section(1)} aria-label={t('wsx.createNew')}>
        <SectionHeading icon={Plus} title={t('wsx.createNew')} />
        <CreateGallery onImport={onImport} onCreateFolder={onCreateFolder} />
      </motion.section>

      {/* ── Recent ─────────────────────────────────────────────────────────── */}
      <motion.section {...section(2)} aria-label={t('workspace.continueWorking')}>
        <SectionHeading
          icon={IconRecent}
          title={t('workspace.continueWorking')}
          action={
            <Button size="sm" variant="ghost" trailingIcon={<ArrowRight className="w-3.5 h-3.5" />} onClick={() => onBrowse({ section: 'recent' })}>
              {t('workspace.viewAll')}
            </Button>
          }
        />
        <ul className="grid gap-3 grid-cols-2 lg:grid-cols-4">
          {recent.map((doc, i) => (
            <RecentDocCard key={doc.id} doc={doc} index={i} folders={folders} />
          ))}
        </ul>
      </motion.section>

      {/* ── Smart suggestions ──────────────────────────────────────────────── */}
      {suggestions.length > 0 && (
        <motion.section {...section(3)} aria-label={t('workspace.suggestions')}>
          <SectionHeading icon={IconSmartSuggestions} title={t('workspace.suggestions')} />
          <div className="grid gap-3 grid-cols-1 md:grid-cols-3">
            {suggestions.map((s, i) => {
              const tone = TONE_STYLES[s.tone]
              const sub = (k: TranslationKey) => t(k, { n: s.count })
              return (
                <motion.button
                  key={s.id}
                  initial={{ opacity: 0, y: 8 }}
                  animate={{ opacity: 1, y: 0 }}
                  transition={{ duration: 0.26, delay: 0.1 + i * 0.05, ease: EASE }}
                  onClick={() => onBrowse(s.intent)}
                  className="group flex items-start gap-3.5 p-4 rounded-2xl border border-line bg-surface
                             shadow-xs text-left
                             transition-[border-color,box-shadow,transform] duration-base ease-out
                             hover:border-line-strong hover:shadow-sm hover:-translate-y-0.5
                             focus-visible:border-line-strong"
                >
                  <span className={cn(
                    'w-10 h-10 shrink-0 rounded-xl border flex items-center justify-center',
                    'transition-transform duration-base ease-out group-hover:scale-105',
                    tone.bg, tone.border,
                  )}>
                    <s.icon className={cn('w-4 h-4', tone.fg)} aria-hidden="true" />
                  </span>
                  <span className="min-w-0 flex-1">
                    <span className="block text-sm font-semibold text-content">{sub(s.titleKey)}</span>
                    <span className="block text-xs text-content-tertiary mt-0.5 leading-snug">{sub(s.bodyKey)}</span>
                    {/* accent-light in dark: the solid accent is tuned for
                        white, and a dark accent (e.g. "ink", #52525b) drops to
                        2.56:1 on the OLED black surface. */}
                    <span className="inline-flex items-center gap-1 mt-2 text-2xs font-medium
                                     text-[var(--color-accent)] dark:text-[var(--color-accent-light)]">
                      {t(s.ctaKey)}
                      <ChevronRight className="w-3 h-3 transition-transform duration-base ease-out group-hover:translate-x-0.5" aria-hidden="true" />
                    </span>
                  </span>
                </motion.button>
              )
            })}
          </div>
        </motion.section>
      )}

      {/* ── Starred + activity ─────────────────────────────────────────────── */}
      <motion.section {...section(4)} className="grid gap-6 lg:grid-cols-3">
        <div className="lg:col-span-2 min-w-0">
          <SectionHeading
            icon={IconFavorites}
            title={t('workspace.section.starred')}
            action={favorites.length > 0 ? (
              <Button size="sm" variant="ghost" trailingIcon={<ArrowRight className="w-3.5 h-3.5" />} onClick={() => onBrowse({ section: 'starred' })}>
                {t('workspace.viewAll')}
              </Button>
            ) : undefined}
          />
          {favorites.length === 0 ? (
            <InlineEmpty icon={IconFavorites} text={t('workspace.noFavorites')} />
          ) : (
            <div className="flex flex-wrap gap-2">
              {favorites.map((doc) => (
                <Link
                  key={doc.id}
                  to={workspacePath(doc.id)}
                  className="group inline-flex items-center gap-2.5 h-11 pl-2 pr-4 rounded-xl border border-line
                             bg-surface shadow-xs text-sm text-content max-w-[280px]
                             transition-[border-color,box-shadow,transform] duration-base ease-out
                             hover:border-line-strong hover:shadow-sm hover:-translate-y-0.5"
                >
                  <KindIcon kind={doc.kind} size={28} className="shrink-0" />
                  <span className="truncate font-medium">{doc.title || t('workspace.untitled')}</span>
                </Link>
              ))}
            </div>
          )}
        </div>
        <div className="min-w-0">
          <SectionHeading icon={IconActivity} title={t('workspace.activity')} />
          <ActivityTimeline activity={activity} docs={docs} />
        </div>
      </motion.section>

      {/* ── Overview ───────────────────────────────────────────────────────
          What the library holds, how this week went and how much room it
          takes, side by side. One place for the numbers instead of four
          scattered sections. */}
      <motion.section {...section(5)} aria-label={t('workspace.statistics')}>
        <SectionHeading icon={IconWorkspaceOverview} title={t('workspace.statistics')} />
        <div className="grid gap-3 lg:grid-cols-3">
          <KindBreakdown stats={stats} onBrowse={onBrowse} />
          <PulseWidget pulse={pulse} />
          <StorageWidget
            bytes={stats.totalBytes}
            count={stats.total}
            quota={me?.storage.quota_bytes ?? 0}
            onManage={() => navigate(lensPath())}
          />
        </div>

        {/* Status row: the second axis people browse by. */}
        <div className="mt-3 flex flex-wrap gap-2">
          {STATUS_ORDER.map((s) => {
            const meta = STATUS_META[s]
            const count = docs.filter((d) => d.status === s).length
            if (!count) return null
            return (
              <button
                key={s}
                onClick={() => onBrowse({ section: 'all', statuses: [s] })}
                className={cn(
                  'inline-flex items-center gap-1.5 h-8 px-3 rounded-md border text-xs font-medium text-content',
                  'transition-colors duration-fast ease-out hover:border-line-strong',
                  meta.bg, meta.border,
                )}
              >
                <meta.icon className={cn('w-3.5 h-3.5', meta.fg)} aria-hidden="true" />
                {t(meta.labelKey)}
                {/* secondary, not tertiary: on a tinted status background
                    tertiary drops to 4.34:1 in the light theme. */}
                <span className="tabular-nums text-content-secondary">{count}</span>
              </button>
            )
          })}
        </div>
      </motion.section>

      {/* ── Encryption ─────────────────────────────────────────────────────
          Last on purpose. It is reassurance and an out-of-band check, not a
          task — putting it above the work would make the page about the
          plumbing instead of the documents. */}
      <motion.section {...section(6)} aria-label={t('workspace.encryption.heading')}>
        <SectionHeading icon={IconDocumentKey} title={t('workspace.encryption.heading')} />
        <EncryptionCard documents={docs.length} identity={identity} />
      </motion.section>
    </div>
  )
}

// ── Pieces ───────────────────────────────────────────────────────────────────

function SectionHeading({
  icon: Icon, title, action,
}: { icon: WorkspaceIconType; title: string; action?: React.ReactNode }) {
  // text-base, not text-sm: card titles are already text-sm font-semibold, so
  // a section heading at the same step gave the page two levels that looked
  // identical. One step up is the whole hierarchy fix.
  return (
    <div className="flex items-center justify-between gap-3 mb-4">
      <h2 className="inline-flex items-center gap-2 text-base font-semibold tracking-tight text-content">
        <Icon className="w-4 h-4 text-content-tertiary" aria-hidden="true" />
        {title}
      </h2>
      {action}
    </div>
  )
}

/**
 * "Create new": a blank page of each kind, then Import and New folder.
 *
 * Shared by the populated Home and the first-run screen, so starting
 * something looks the same whether the library is empty or full.
 */
function CreateGallery({ onImport, onCreateFolder }: { onImport: () => void; onCreateFolder: () => void }) {
  const { t } = useLanguage()
  return (
    <div className="grid gap-3 grid-cols-2 sm:grid-cols-3 lg:grid-cols-4">
      {KIND_ORDER.map((kind, i) => <CreateTile key={kind} kind={kind} index={i} />)}
      <div className="col-span-2 grid gap-3 grid-cols-2 sm:col-span-3 lg:col-span-1 lg:grid-cols-1">
        <SmallAction
          index={3}
          icon={<IconImport className="w-5 h-5 text-content-secondary" />}
          label={t('workspace.import')}
          hint={t('workspace.importHint')}
          onClick={onImport}
        />
        <SmallAction
          index={4}
          icon={<FolderPlus className="w-5 h-5 text-content-secondary" />}
          label={t('workspace.newFolder')}
          hint={t('workspace.organise')}
          onClick={onCreateFolder}
        />
      </div>
    </div>
  )
}

const BLANK_KEY: Record<WorkspaceKind, 'wsx.blank.document' | 'wsx.blank.spreadsheet' | 'wsx.blank.presentation'> = {
  document: 'wsx.blank.document',
  spreadsheet: 'wsx.blank.spreadsheet',
  presentation: 'wsx.blank.presentation',
}

function CreateTile({ kind, index }: { kind: WorkspaceKind; index: number }) {
  const { t } = useLanguage()
  const navigate = useNavigate()
  return (
    <motion.button
      type="button"
      data-new={kind}
      initial={{ opacity: 0, y: 10 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: 0.26, delay: 0.06 + index * 0.04, ease: EASE }}
      onClick={() => navigate(newDocumentPath(kind))}
      className={cn(
        'group flex flex-col overflow-hidden rounded-2xl border border-line bg-surface shadow-xs text-left',
        'transition-[border-color,box-shadow,transform] duration-base ease-out',
        'hover:border-line-strong hover:shadow-md hover:-translate-y-0.5 active:translate-y-0',
        'focus-visible:border-line-strong',
      )}
    >
      <span className="relative block h-28 sm:h-32 overflow-hidden">
        <KindArt
          kind={kind}
          blank
          className="absolute inset-0 transition-transform duration-slow ease-out group-hover:scale-[1.04]"
        />
      </span>
      <span className="flex items-center gap-2 border-t border-line-subtle px-3.5 py-3">
        <Plus className="w-4 h-4 shrink-0 text-content-tertiary transition-colors duration-fast group-hover:text-content" aria-hidden="true" />
        <span className="min-w-0 truncate text-sm font-semibold text-content">{t(BLANK_KEY[kind])}</span>
      </span>
    </motion.button>
  )
}

function SmallAction({
  index, icon, label, hint, onClick,
}: { index: number; icon: React.ReactNode; label: string; hint: string; onClick: () => void }) {
  return (
    <motion.button
      initial={{ opacity: 0, y: 10 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: 0.26, delay: 0.06 + index * 0.04, ease: EASE }}
      onClick={onClick}
      className={cn(
        'group flex h-full items-center gap-3 p-3.5 rounded-2xl border border-line bg-surface shadow-xs text-left',
        'transition-[border-color,box-shadow,transform] duration-base ease-out',
        'hover:border-line-strong hover:shadow-sm hover:-translate-y-0.5 active:translate-y-0',
        'focus-visible:border-line-strong',
      )}
    >
      <span className="w-10 h-10 shrink-0 rounded-xl border border-line bg-surface-elevated flex items-center justify-center
                       transition-transform duration-base ease-out group-hover:scale-105">
        {icon}
      </span>
      <span className="min-w-0 flex-1">
        <span className="block text-sm font-semibold text-content truncate">{label}</span>
        <span className="block text-2xs text-content-tertiary mt-0.5 line-clamp-2">{hint}</span>
      </span>
    </motion.button>
  )
}

/** A recent document: its kind's picture, its icon, name, and when it was last edited. */
function RecentDocCard({ doc, index, folders }: { doc: WorkspaceDoc; index: number; folders: WorkspaceFolderView[] }) {
  const { t, currentLanguage } = useLanguage()
  const fmt = useFormat()
  const meta = KIND_META[doc.kind]
  // The label says "Edited", so it shows the last edit, not the last time the
  // file was opened (the list is still ordered by whichever is later).
  const edited = doc.updated_at
  const folder = doc.folder_id ? folders.find((f) => f.id === doc.folder_id) : undefined
  return (
    <motion.li
      initial={{ opacity: 0, y: 8 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: 0.24, delay: 0.03 * index, ease: EASE }}
      className="min-w-0"
    >
      <Link
        to={workspacePath(doc.id)}
        className="group w-full h-full flex flex-col overflow-hidden rounded-2xl border border-line bg-surface shadow-xs text-left
                   transition-[border-color,box-shadow,transform] duration-base ease-out
                   hover:border-line-strong hover:shadow-md hover:-translate-y-0.5
                   focus-visible:border-line-strong"
      >
        <span className="relative block h-24 sm:h-28 overflow-hidden">
          <KindArt
            kind={doc.kind}
            className="absolute inset-0 transition-transform duration-slow ease-out group-hover:scale-[1.03]"
          />
          {doc.status !== 'draft' && (
            <span className="absolute left-2 top-2"><StatusBadge status={doc.status} /></span>
          )}
          {doc.starred && (
            <IconFavorites className="absolute right-2.5 top-2.5 w-3.5 h-3.5 text-warning fill-current" aria-hidden="true" />
          )}
        </span>
        <span className="flex items-start gap-2.5 border-t border-line-subtle p-3">
          <KindIcon kind={doc.kind} size={28} className="shrink-0" title={t(meta.labelKey)} />
          <span className="min-w-0 flex-1">
            <span className="block text-sm font-semibold text-content truncate">
              {doc.title || t('workspace.untitled')}
            </span>
            <span className="block mt-0.5 text-2xs text-content-tertiary truncate" title={fmt.date(edited)}>
              {t('home.docs.edited', { when: relativeTime(edited, currentLanguage) })}
              {folder ? ` · ${folder.name || t('workspace.untitledFolder')}` : ''}
            </span>
          </span>
        </span>
      </Link>
    </motion.li>
  )
}

/**
 * What the library holds, by kind: one proportional bar and a row per kind
 * that opens the All tab filtered to it. Each row carries the kind's icon,
 * name, count and share, so the colours are never the only label.
 */
function KindBreakdown({
  stats, onBrowse,
}: { stats: ReturnType<typeof computeStats>; onBrowse: (intent: BrowseIntent) => void }) {
  const { t } = useLanguage()
  const rows = KIND_ORDER.map((kind) => ({
    kind,
    count: kind === 'document' ? stats.documents
      : kind === 'spreadsheet' ? stats.spreadsheets : stats.presentations,
  }))
  const total = stats.total || 1

  return (
    <div className="p-4 rounded-2xl border border-line bg-surface shadow-xs">
      <span className="inline-flex items-center gap-1.5 text-2xs text-content-tertiary">
        <Files className="w-3.5 h-3.5" aria-hidden="true" />
        {t('workspace.stat.total')}
      </span>
      <p className="mt-1.5 text-lg font-bold tracking-tight text-content tabular-nums">
        {stats.total}
        <span className="ml-1.5 text-2xs font-medium text-content-tertiary">
          {formatBytes(stats.totalBytes)}
        </span>
      </p>

      {/* 2px gaps between the segments, so two neighbours never read as one. */}
      <div className="mt-2.5 flex h-2 gap-0.5 overflow-hidden rounded-full bg-surface-elevated" aria-hidden="true">
        {rows.map(({ kind, count }) => count > 0 && (
          <motion.span
            key={kind}
            initial={{ width: 0 }}
            animate={{ width: `${(count / total) * 100}%` }}
            transition={{ duration: 0.7, ease: EASE }}
            className="h-full first:rounded-l-full last:rounded-r-full"
            style={{ backgroundColor: KIND_PALETTE[kind].from }}
          />
        ))}
      </div>

      <ul className="mt-3 -mx-1.5 space-y-0.5">
        {rows.map(({ kind, count }) => {
          const meta = KIND_META[kind]
          return (
            <li key={kind}>
              <button
                onClick={() => onBrowse({ section: 'all', kinds: [kind] })}
                className="group w-full flex items-center gap-2.5 rounded-lg px-1.5 py-1.5 text-left text-xs
                           transition-colors duration-fast ease-out hover:bg-surface-elevated"
              >
                <KindIcon kind={kind} size={24} className="shrink-0" />
                <span className="flex-1 min-w-0 truncate text-content-secondary group-hover:text-content">{t(meta.pluralKey)}</span>
                <span className="tabular-nums font-semibold text-content">{count}</span>
                <span className="w-9 text-right tabular-nums text-content-tertiary">{Math.round((count / total) * 100)}%</span>
                <ChevronRight className="w-3.5 h-3.5 shrink-0 text-content-tertiary transition-transform duration-base ease-out group-hover:translate-x-0.5" aria-hidden="true" />
              </button>
            </li>
          )
        })}
      </ul>
    </div>
  )
}

/**
 * This week — two counters, a seven-day productivity graph and a day rail.
 *
 * The bars carry a weekday label and a per-bar tooltip because an unlabelled
 * sparkline is decoration: you can see *that* something happened without ever
 * learning *when*. Today's column is marked with the accent so the row reads
 * as a calendar rather than an abstract chart.
 */
function PulseWidget({ pulse }: { pulse: ReturnType<typeof weeklyPulse> }) {
  const { t, currentLanguage } = useLanguage()
  const max = Math.max(1, ...pulse.spark)
  // spark is oldest → newest and always length 7, so index 6 is today.
  const dayLabels = useMemo(() => {
    const fmtDay = new Intl.DateTimeFormat(currentLanguage, { weekday: 'short' })
    const out: string[] = []
    for (let i = 6; i >= 0; i--) {
      const d = new Date()
      d.setDate(d.getDate() - i)
      out.push(fmtDay.format(d))
    }
    return out
  }, [currentLanguage])

  return (
    <div className="p-4 rounded-2xl border border-line bg-surface shadow-xs">
      <span className="inline-flex items-center gap-1.5 text-2xs text-content-tertiary">
        <IconAnalytics className="w-3.5 h-3.5" aria-hidden="true" />
        {t('workspace.thisWeek')}
      </span>
      <div className="mt-1.5 flex items-center justify-between gap-2">
        <span className="text-2xs text-content-tertiary">{t('workspace.pulse.created')}</span>
        <span className="text-lg font-bold tracking-tight text-content tabular-nums">{pulse.created}</span>
      </div>
      <div className="mt-1 flex items-center justify-between gap-2">
        <span className="text-2xs text-content-tertiary">{t('workspace.pulse.touched')}</span>
        <span className="text-sm font-semibold text-content-secondary tabular-nums">{pulse.touched}</span>
      </div>

      <div className="mt-4 flex items-end gap-1.5 h-16" role="img" aria-label={t('workspace.pulse.chartLabel')}>
        {pulse.spark.map((n, i) => {
          const isToday = i === 6
          return (
            <span key={i} className="group/bar flex-1 h-full flex items-end" title={`${dayLabels[i]} · ${n}`}>
              <motion.span
                initial={{ height: '6%' }}
                animate={{ height: `${Math.max(6, (n / max) * 100)}%` }}
                transition={{ duration: 0.55, delay: i * 0.045, ease: EASE }}
                className={cn(
                  'w-full rounded-md transition-opacity duration-fast ease-out',
                  'group-hover/bar:opacity-80',
                  n === 0
                    ? 'bg-surface-elevated'
                    : isToday ? 'bg-[var(--color-accent)]' : 'bg-line-strong',
                )}
              />
            </span>
          )
        })}
      </div>

      {/* Day rail — the labels are what turn the bars into a week. */}
      <div className="mt-1.5 flex gap-1.5" aria-hidden="true">
        {dayLabels.map((d, i) => (
          <span
            key={i}
            className={cn(
              'flex-1 text-center text-2xs tabular-nums',
              i === 6 ? 'font-semibold text-content-secondary' : 'text-content-tertiary',
            )}
          >
            {d}
          </span>
        ))}
      </div>

      <p className="mt-3 pt-3 border-t border-line-subtle inline-flex items-center gap-1.5 text-2xs text-content-tertiary">
        <Flame className={cn('w-3.5 h-3.5', pulse.activeDays >= 3 ? 'text-warning' : 'text-content-tertiary')} aria-hidden="true" />
        {t('workspace.pulse.activeDays', { n: pulse.activeDays })}
      </p>
    </div>
  )
}

function StorageWidget({
  bytes, count, quota, onManage,
}: { bytes: number; count: number; quota: number; onManage?: () => void }) {
  const { t } = useLanguage()
  // 0: no limit. The bar is scaled against the account quota, not the workspace total —
  // a bar that always reads 100% because it measures a number against itself
  // is the most common way storage meters end up meaningless.
  const pct = quota > 0 ? Math.min(100, (bytes / quota) * 100) : 0
  // Below ~0.5% a proportional bar renders as nothing at all, which reads as
  // broken rather than as "barely any usage". Floor it at a visible sliver.
  const width = bytes > 0 ? Math.max(1.5, pct) : 0

  return (
    <div className="p-4 rounded-2xl border border-line bg-surface shadow-xs">
      <span className="inline-flex items-center gap-1.5 text-2xs text-content-tertiary">
        <IconProductivityWidgets className="w-3.5 h-3.5" aria-hidden="true" />
        {t('workspace.stat.size')}
      </span>

      <p className="mt-1.5 text-lg font-bold tracking-tight text-content tabular-nums">
        {formatBytes(bytes)}
        {quota > 0 && (
          <span className="ml-1 text-2xs font-medium text-content-tertiary">
            / {formatBytes(quota)}
          </span>
        )}
      </p>

      {quota > 0 && (
        <div
          className="mt-2.5 h-1.5 rounded-full bg-surface-elevated overflow-hidden"
          role="progressbar"
          aria-valuemin={0}
          aria-valuemax={100}
          aria-valuenow={Math.round(pct)}
          aria-label={t('workspace.stat.size')}
        >
          <motion.span
            className="block h-full rounded-full bg-[var(--color-accent)]"
            initial={{ width: 0 }}
            animate={{ width: `${width}%` }}
            transition={{ duration: 0.7, ease: EASE }}
          />
        </div>
      )}

      {/* content-muted measures 3.85:1 at this size in the light theme —
          under the AA floor. Anything at text-2xs uses tertiary or better. */}
      <p className="mt-2 text-2xs text-content-tertiary">
        {t('workspace.storageAcross', { n: count })}
      </p>

      {onManage && (
        <Button size="sm" variant="secondary" className="mt-3 w-full" onClick={onManage}>
          {t('workspace.manageStorage')}
        </Button>
      )}
    </div>
  )
}

/**
 * Activity timeline. The server stores only the action and a document id, so
 * the readable line is assembled here against documents this client already
 * decrypted — there was never a title on the server to leak.
 */
const ACT: Record<WorkspaceActivityAction, TranslationKey> = {
  created: 'workspace.act.created',
  edited: 'workspace.act.edited',
  renamed: 'workspace.act.renamed',
  moved: 'workspace.act.moved',
  starred: 'workspace.act.starred',
  unstarred: 'workspace.act.unstarred',
  status_changed: 'workspace.act.status_changed',
  restored: 'workspace.act.restored',
  deleted: 'workspace.act.deleted',
  imported: 'workspace.act.imported',
  converted: 'workspace.act.converted',
  returned: 'workspace.act.returned',
  shared: 'workspace.act.shared',
  unshared: 'workspace.act.unshared',
}

function ActivityTimeline({ activity, docs }: { activity: WorkspaceActivityWire[]; docs: WorkspaceDoc[] }) {
  const { t } = useLanguage()
  const fmt = useFormat()
  const byId = useMemo(() => new Map(docs.map((d) => [d.id, d])), [docs])

  if (!activity.length) {
    return <InlineEmpty icon={IconActivity} text={t('workspace.activityEmpty')} />
  }

  const items = activity.slice(0, 7)
  return (
    <ol className="relative rounded-2xl border border-line bg-surface shadow-xs p-3.5">
      {/* Connector rail, inset so it starts and ends inside the first/last dot.
          left is an alignment calculation, not a design token: p-3.5 (14px)
          + half the 28px dot (14px) = 28px. It has to move whenever the
          padding does, which is why the arithmetic is written down. */}
      <span
        className="absolute left-[28px] top-6 bottom-6 w-px bg-line-subtle"
        aria-hidden="true"
      />
      {items.map((item, i) => {
        const doc = item.document_id ? byId.get(item.document_id) : undefined
        const kind = (doc?.kind ?? item.kind) as keyof typeof KIND_META | undefined
        const meta = kind && KIND_META[kind] ? KIND_META[kind] : null
        const name = doc?.title || t('workspace.untitled')
        return (
          <motion.li
            key={item.id}
            initial={{ opacity: 0, x: -6 }}
            animate={{ opacity: 1, x: 0 }}
            transition={{ duration: 0.24, delay: i * 0.03, ease: EASE }}
            className="relative flex items-start gap-3 py-2"
          >
            {meta && kind
              ? <KindIcon kind={kind as WorkspaceKind} size={28} className="relative z-10 shrink-0" />
              : (
                <span className="relative z-10 w-7 h-7 shrink-0 rounded-full border border-line bg-surface-elevated flex items-center justify-center">
                  <IconActivity className="w-3 h-3 text-content-tertiary" aria-hidden="true" />
                </span>
              )}
            <span className="min-w-0 flex-1 pt-0.5">
              <span className="block text-xs text-content truncate">
                {t(ACT[item.action], { name })}
              </span>
              <span className="block text-2xs text-content-tertiary mt-0.5">{fmt.dateTime(item.created_at)}</span>
            </span>
          </motion.li>
        )
      })}
    </ol>
  )
}

function InlineEmpty({ icon: Icon, text }: { icon: WorkspaceIconType; text: string }) {
  return (
    <div className="flex items-center gap-3.5 p-4 rounded-2xl border border-dashed border-line bg-surface">
      <span className="w-10 h-10 shrink-0 rounded-xl border border-line bg-surface-elevated flex items-center justify-center">
        <Icon className="w-4 h-4 text-content-tertiary" aria-hidden="true" />
      </span>
      <p className="text-xs text-content-secondary">{text}</p>
    </div>
  )
}

/**
 * First-run Home.
 *
 * A blank workspace is the highest-leverage screen in the product: it is the
 * only one every user sees, and it is where they decide whether this is worth
 * their documents. So it gets a real welcome and three large, unambiguous
 * starting points rather than a shrunken version of the populated layout.
 */
function EmptyHome({ onImport, onCreateFolder }: { onImport: () => void; onCreateFolder: () => void }) {
  const { t } = useLanguage()
  const { user } = useAuth()
  const firstName = (user?.full_name || '').trim().split(/\s+/)[0] || ''

  return (
    <div className="flex flex-col items-center text-center py-10 sm:py-16">
      <motion.div
        initial={{ opacity: 0, scale: 0.94 }}
        animate={{ opacity: 1, scale: 1 }}
        transition={{ duration: 0.4, ease: EASE }}
        className="relative mb-6"
      >
        {/* Three plates fanned out — the product's own iconography as the
            illustration, so the empty state still looks like AVIkeep. */}
        <div className="flex items-end gap-2">
          {KIND_ORDER.map((kind, i) => {
            return (
              <motion.span
                key={kind}
                initial={{ opacity: 0, y: 12, rotate: 0 }}
                animate={{ opacity: 1, y: 0, rotate: (i - 1) * 8 }}
                transition={{ duration: 0.5, delay: 0.1 + i * 0.08, ease: EASE }}
                className={cn('drop-shadow-md', i === 1 && '-mx-1 z-10')}
              >
                <KindIcon kind={kind} size={i === 1 ? 72 : 60} />
              </motion.span>
            )
          })}
        </div>
      </motion.div>

      <motion.h1
        initial={{ opacity: 0, y: 8 }}
        animate={{ opacity: 1, y: 0 }}
        transition={{ duration: 0.32, delay: 0.2, ease: EASE }}
        className="text-2xl sm:text-3xl font-bold tracking-tight text-content"
      >
        {firstName
          ? t('workspace.emptyHeroTitleNamed', { name: firstName })
          : t('workspace.emptyHeroTitle')}
      </motion.h1>
      <motion.p
        initial={{ opacity: 0, y: 8 }}
        animate={{ opacity: 1, y: 0 }}
        transition={{ duration: 0.32, delay: 0.26, ease: EASE }}
        className="mt-2 max-w-md text-sm text-content-secondary"
      >
        {t('workspace.emptyHeroBody')}
      </motion.p>

      <motion.div
        initial={{ opacity: 0, y: 10 }}
        animate={{ opacity: 1, y: 0 }}
        transition={{ duration: 0.32, delay: 0.32, ease: EASE }}
        className="mt-8 w-full max-w-4xl text-left"
      >
        <CreateGallery onImport={onImport} onCreateFolder={onCreateFolder} />
      </motion.div>

      <motion.div
        initial={{ opacity: 0 }}
        animate={{ opacity: 1 }}
        transition={{ duration: 0.32, delay: 0.42, ease: EASE }}
        className="mt-6 flex flex-col items-center gap-3"
      >
        <span className="inline-flex items-center gap-1.5 text-2xs text-content-tertiary">
          <ShieldCheck className="w-3.5 h-3.5 text-success" aria-hidden="true" />
          {t('workspace.e2eeFooter')}
        </span>
      </motion.div>
    </div>
  )
}
