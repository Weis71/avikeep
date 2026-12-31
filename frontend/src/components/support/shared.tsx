import { Fragment, type ComponentType, type ReactNode } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import {
  ArrowRight, Building2, ChevronRight, Globe2, KeyRound, LifeBuoy, Link2, Lock,
  Paperclip, Rocket, Settings2, ShieldCheck, UserRound,
} from 'lucide-react'
import {
  AssistantIcon, BackupIcon, FilesIcon, LensIcon, VaultIcon, WorkspaceIcon,
} from '../icons/AppIcons'
import { useLanguage } from '../../context/LanguageContext'
import type { TranslationKey } from '../../i18n'
import type { HelpAction, HelpArticle, HelpTopicId } from '../../data/help'
import { cn } from '../ui'

// ─── Inline text ────────────────────────────────────────────────────────────────

/**
 * Renders the one markup articles support, **bold**, as <strong>. Everything
 * else is text: React escapes it, so article content can never become markup.
 */
export function RichText({ text }: { text: string }) {
  const parts = text.split('**')
  return (
    <>
      {parts.map((p, i) => (i % 2 === 1
        ? <strong key={i} className="font-semibold text-content">{p}</strong>
        : <Fragment key={i}>{p}</Fragment>))}
    </>
  )
}

// ─── Topics ────────────────────────────────────────────────────────────────────

type IconType = ComponentType<{ className?: string; style?: React.CSSProperties }>

export const TOPIC_ICONS: Record<HelpTopicId, IconType> = {
  'getting-started': Rocket,
  account: UserRound,
  security: ShieldCheck,
  files: FilesIcon,
  sharing: Link2,
  storage: LensIcon,
  vault: VaultIcon,
  workspace: WorkspaceIcon,
  backup: BackupIcon,
  ai: AssistantIcon,
  administration: Building2,
  settings: Settings2,
  troubleshooting: LifeBuoy,
}

export const topicTitleKey = (id: HelpTopicId) => `sc.topic.${id}` as TranslationKey
export const topicDescKey = (id: HelpTopicId) => `sc.topic.${id}.desc` as TranslationKey

// ─── Help actions ───────────────────────────────────────────────────────────────

/** Carried by links into the Help Center: the in-app page they came from. */
export interface HelpLinkState {
  from?: string
}

export function useRunHelpAction() {
  const navigate = useNavigate()
  return (action: HelpAction) => {
    switch (action.kind) {
      case 'route':
        navigate(action.to)
        break
      case 'troubleshoot':
        navigate(`/support/troubleshoot/${action.id}`)
        break
    }
  }
}

export function actionIcon(action: HelpAction): IconType {
  if (action.kind === 'troubleshoot') return LifeBuoy
  return action.to.startsWith('/settings') ? KeyRound : ArrowRight
}

const GUIDE_ICONS: Record<string, IconType> = {
  'sign-in': Lock,
  'two-factor': ShieldCheck,
  upload: Paperclip,
  'share-link': Link2,
  'vault-access': KeyRound,
}

/** The icon for a guided troubleshooter, by its id. */
export function guideIcon(id: string): IconType {
  return GUIDE_ICONS[id] ?? LifeBuoy
}

// ─── Layout pieces ──────────────────────────────────────────────────────────────

/**
 * Says that what follows is in English because its translation is missing.
 * Shown only then: pass `show` when the article, guide or list on screen holds
 * something untranslated. `page` is the wording for a single article or guide.
 */
export function EnglishNotice({ show, page, className }: { show: boolean; page?: boolean; className?: string }) {
  const { t, currentLanguage } = useLanguage()
  if (!show || currentLanguage === 'en') return null
  return (
    <p className={cn('flex items-start gap-2 rounded-lg border border-line-subtle bg-surface-elevated px-3 py-2 text-xs text-content-secondary', className)}>
      <Globe2 className="mt-0.5 h-3.5 w-3.5 shrink-0 text-content-tertiary" aria-hidden />
      {t(page ? 'sc.englishNotice.page' : 'sc.englishNotice')}
    </p>
  )
}

export function SectionHeading({ title, action, className }: { title: ReactNode; action?: ReactNode; className?: string }) {
  return (
    <div className={cn('mb-3 flex items-end justify-between gap-3', className)}>
      <h2 className="text-sm font-semibold tracking-[-0.01em] text-content">{title}</h2>
      {action}
    </div>
  )
}

export function Breadcrumbs({ items }: { items: { label: string; to?: string }[] }) {
  return (
    <nav aria-label="Breadcrumb" className="mb-4 flex min-w-0 flex-wrap items-center gap-1 text-xs text-content-tertiary">
      {items.map((it, i) => (
        <span key={i} className="flex min-w-0 items-center gap-1">
          {i > 0 && <ChevronRight className="h-3 w-3 shrink-0" aria-hidden />}
          {it.to
            ? <Link to={it.to} className="truncate transition-colors hover:text-content">{it.label}</Link>
            : <span className="truncate text-content-secondary" aria-current="page">{it.label}</span>}
        </span>
      ))}
    </nav>
  )
}

/** One article in a list: icon of its topic, title, summary. */
export function ArticleRow({ article, children, compact, from }: { article: HelpArticle; children?: ReactNode; compact?: boolean; from?: string }) {
  const { t } = useLanguage()
  const Icon = TOPIC_ICONS[article.topic]
  return (
    <Link
      to={`/support/articles/${article.id}`}
      state={from ? { from } : undefined}
      className="group flex items-start gap-3 rounded-xl border border-transparent px-3 py-2.5 transition-colors duration-base hover:border-line-subtle hover:bg-surface-elevated"
    >
      <span className="mt-0.5 flex h-7 w-7 shrink-0 items-center justify-center rounded-lg border border-line-subtle bg-surface text-content-secondary">
        <Icon className="h-3.5 w-3.5" />
      </span>
      <span className="min-w-0 flex-1">
        <span className="block text-sm font-medium text-content group-hover:underline group-hover:decoration-line-strong group-hover:underline-offset-4">{article.title}</span>
        {!compact && <span className="mt-0.5 block text-xs text-content-tertiary line-clamp-2">{children ?? article.summary}</span>}
        {compact && <span className="mt-0.5 block text-2xs text-content-tertiary">{t(topicTitleKey(article.topic))}</span>}
      </span>
      <ChevronRight className="mt-1 h-4 w-4 shrink-0 text-content-tertiary opacity-0 transition-opacity group-hover:opacity-100" aria-hidden />
    </Link>
  )
}

/** A card-like tile used for topics and quick actions. */
export function Tile({ to, from, onClick, icon: Icon, title, description, meta }: {
  to?: string
  /** With `to`, when the tile sits outside the Help Center: the page it is on. */
  from?: string
  onClick?: () => void
  icon: IconType
  title: string
  description?: string
  meta?: ReactNode
}) {
  const body = (
    <>
      <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl border border-line-subtle bg-surface-elevated text-content transition-colors group-hover:border-line">
        <Icon className="h-[18px] w-[18px]" />
      </span>
      <span className="min-w-0 flex-1">
        {/* Up to three lines before a title is cut, so a guide like
            "Two-factor authentication problems" reads whole even in the home
            page's five-column row; the count or badge stays level with the
            first line. Descriptions are short and always shown whole. */}
        <span className="flex items-baseline gap-2">
          <span className="min-w-0 text-sm font-semibold text-content line-clamp-3">{title}</span>
          {meta}
        </span>
        {description && <span className="mt-1 block text-xs leading-relaxed text-content-tertiary">{description}</span>}
      </span>
    </>
  )
  const cls = 'group flex h-full w-full items-start gap-3 rounded-2xl border border-line-subtle bg-surface p-4 text-left shadow-xs transition-[border-color,transform,box-shadow] duration-base hover:-translate-y-0.5 hover:border-line hover:shadow-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[color:var(--color-accent)]'
  if (to) return <Link to={to} state={from ? { from } : undefined} className={cls}>{body}</Link>
  return <button type="button" onClick={onClick} className={cls}>{body}</button>
}
