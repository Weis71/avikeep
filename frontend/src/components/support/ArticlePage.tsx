import { useEffect } from 'react'
import { Link, Navigate, useParams } from 'react-router-dom'
import { AlertTriangle, Info, Lightbulb } from 'lucide-react'
import { useLanguage } from '../../context/LanguageContext'
import type { HelpBlock } from '../../data/help'
import type { LocalizedArticle } from '../../data/help/locale'
import { Button, cn } from '../ui'
import AskAdministrator from './AskAdministrator'
import { ArticleRow, Breadcrumbs, EnglishNotice, RichText, TOPIC_ICONS, actionIcon, topicTitleKey, useRunHelpAction } from './shared'
import { useHelp } from './useHelp'

const NOTE_STYLE = {
  tip:     { icon: Lightbulb,     cls: 'border-info-border bg-info-soft',       iconCls: 'text-info' },
  warning: { icon: AlertTriangle, cls: 'border-warning-border bg-warning-soft', iconCls: 'text-warning' },
  info:    { icon: Info,          cls: 'border-line-subtle bg-surface-elevated', iconCls: 'text-content-tertiary' },
} as const

export function ArticleBlocks({ blocks }: { blocks: HelpBlock[] }) {
  return (
    <div className="space-y-5">
      {blocks.map((b, i) => {
        switch (b.type) {
          case 'p':
            return <p key={i} className="text-[15px] leading-7 text-content-secondary"><RichText text={b.text} /></p>
          case 'steps':
            return (
              <ol key={i} className="space-y-3">
                {b.items.map((item, j) => (
                  <li key={j} className="flex gap-3">
                    <span className="num mt-0.5 flex h-6 w-6 shrink-0 items-center justify-center rounded-full border border-line bg-surface-elevated text-xs font-semibold text-content">{j + 1}</span>
                    <span className="pt-0.5 text-[15px] leading-7 text-content-secondary"><RichText text={item} /></span>
                  </li>
                ))}
              </ol>
            )
          case 'list':
            return (
              <ul key={i} className="space-y-2.5">
                {b.items.map((item, j) => (
                  <li key={j} className="flex gap-3">
                    <span className="mt-[11px] h-1.5 w-1.5 shrink-0 rounded-full bg-[color:var(--text-tertiary)]" aria-hidden />
                    <span className="text-[15px] leading-7 text-content-secondary"><RichText text={item} /></span>
                  </li>
                ))}
              </ul>
            )
          case 'note': {
            const s = NOTE_STYLE[b.tone]
            const Icon = s.icon
            return (
              <div key={i} className={cn('flex gap-3 rounded-xl border px-4 py-3', s.cls)}>
                <Icon className={cn('mt-1 h-4 w-4 shrink-0', s.iconCls)} aria-hidden />
                <p className="text-sm leading-6 text-content-secondary"><RichText text={b.text} /></p>
              </div>
            )
          }
        }
      })}
    </div>
  )
}

export default function ArticlePage() {
  const { t } = useLanguage()
  const run = useRunHelpAction()
  const { id } = useParams()
  const help = useHelp()
  const article = help.getArticle(id)

  useEffect(() => { window.scrollTo({ top: 0 }) }, [id])

  if (!article) return <Navigate to="/support/help" replace />
  const TopicIcon = TOPIC_ICONS[article.topic]
  const related = (article.related ?? []).map((rid) => help.getArticle(rid)).filter((a): a is LocalizedArticle => !!a)
  const siblings = help.articlesForTopic(article.topic).filter((a) => a.id !== article.id)
  const ActionIcon = article.action ? actionIcon(article.action) : null

  return (
    <div className="mx-auto max-w-6xl px-4 py-8 sm:px-6 sm:py-10 animate-fade-in">
      <Breadcrumbs items={[
        { label: t('sc.home.allArticles'), to: '/support/help' },
        { label: t(topicTitleKey(article.topic)), to: `/support/help/${article.topic}` },
        { label: article.title },
      ]} />
      <div className="grid gap-10 lg:grid-cols-[minmax(0,1fr)_17rem]">
        <article className="min-w-0 max-w-3xl">
          <Link to={`/support/help/${article.topic}`} className="inline-flex items-center gap-1.5 rounded-full border border-line-subtle bg-surface px-2.5 py-1 text-2xs font-medium text-content-secondary transition-colors hover:border-line hover:text-content">
            <TopicIcon className="h-3.5 w-3.5" />{t(topicTitleKey(article.topic))}
          </Link>
          <h1 className="mt-4 text-[1.75rem] font-semibold leading-tight tracking-[-0.025em] text-content sm:text-3xl">{article.title}</h1>
          <p className="mt-3 text-base leading-7 text-content-secondary">{article.summary}</p>
          <EnglishNotice show={!article.translated} page className="mt-5" />
          <div className="my-7 h-px bg-[color:var(--border-subtle)]" />
          <ArticleBlocks blocks={article.blocks} />
          {article.action && ActionIcon && (
            <div className="mt-8">
              <Button variant="primary" leadingIcon={<ActionIcon className="h-4 w-4" />} onClick={() => run(article.action!)}>
                {article.action.label}
              </Button>
            </div>
          )}
          {related.length > 0 && (
            <section className="mt-10">
              <p className="eyebrow mb-3">{t('sc.article.related')}</p>
              <div className="space-y-0.5 rounded-2xl border border-line-subtle bg-surface p-2 shadow-xs">
                {related.map((a) => <ArticleRow key={a.id} article={a} />)}
              </div>
            </section>
          )}
        </article>

        <aside className="space-y-6 lg:sticky lg:top-24 lg:self-start">
          {siblings.length > 0 && (
            <div>
              <p className="eyebrow mb-2">{t('sc.article.inTopic')}</p>
              <nav className="space-y-0.5">
                {siblings.slice(0, 8).map((a) => (
                  <Link key={a.id} to={`/support/articles/${a.id}`} className="block rounded-lg px-2.5 py-1.5 text-sm text-content-secondary transition-colors hover:bg-surface-hover hover:text-content">
                    {a.title}
                  </Link>
                ))}
              </nav>
            </div>
          )}
          <AskAdministrator source={article.title} />
        </aside>
      </div>
    </div>
  )
}
