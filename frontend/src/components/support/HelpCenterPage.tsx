import { useMemo } from 'react'
import { Link, Navigate, useParams, useSearchParams } from 'react-router-dom'
import { LifeBuoy, SearchX } from 'lucide-react'
import { useLanguage } from '../../context/LanguageContext'
import { HELP_TOPICS, isHelpTopicId } from '../../data/help'
import AskAdministrator from './AskAdministrator'
import HelpSearch, { Highlighted } from './HelpSearch'
import { ArticleRow, Breadcrumbs, EnglishNotice, SectionHeading, TOPIC_ICONS, Tile, topicDescKey, topicTitleKey } from './shared'
import { useHelp, useHelpSearch } from './useHelp'

/** /support/help — every topic, and full search results when ?q= is set. */
export function HelpIndexPage() {
  const { t } = useLanguage()
  const [params, setParams] = useSearchParams()
  const q = params.get('q') ?? ''
  const help = useHelp()
  const searcher = useHelpSearch()
  const results = useMemo(() => (q.trim() ? searcher.search(q, { limit: 50 }) : []), [q, searcher])

  const setQuery = (next: string) => {
    const p = new URLSearchParams(params)
    if (next.trim()) p.set('q', next)
    else p.delete('q')
    setParams(p, { replace: true })
  }

  return (
    <div className="mx-auto max-w-5xl px-4 py-8 sm:px-6 sm:py-10 animate-fade-in">
      <p className="eyebrow">{t('sc.help.eyebrow')}</p>
      <h1 className="mt-2 text-2xl font-semibold tracking-[-0.022em] text-content">{t('sc.home.allArticles')}</h1>
      <p className="mt-1.5 text-sm text-content-tertiary">
        {t('sc.help.subtitle', { articles: help.articles.length, topics: HELP_TOPICS.length })}
      </p>
      <HelpSearch initialQuery={q} onQueryChange={setQuery} autoFocus={!!q} shortcut className="mt-6" />
      <EnglishNotice show={!help.complete} className="mt-3" />

      {q.trim() ? (
        <section className="mt-8" aria-live="polite">
          <SectionHeading title={t('sc.help.results', { count: results.length, q: q.trim() })} />
          {results.length === 0 ? (
            <>
              <div className="flex flex-col items-center gap-3 rounded-2xl border border-dashed border-line-subtle px-6 py-12 text-center">
                <SearchX className="h-7 w-7 text-content-tertiary" aria-hidden />
                <div>
                  <p className="text-sm font-medium text-content">{t('sc.help.noResults')}</p>
                  <p className="mx-auto mt-1 max-w-md text-xs text-content-tertiary">{t('sc.help.noResultsHint')}</p>
                </div>
              </div>
              <AskAdministrator className="mt-4" />
            </>
          ) : (
            <div className="space-y-0.5 rounded-2xl border border-line-subtle bg-surface p-2 shadow-xs">
              {results.map((r) => (
                <ArticleRow key={r.article.id} article={r.article}>
                  <Highlighted text={r.snippet ?? r.article.summary} query={q} />
                </ArticleRow>
              ))}
            </div>
          )}
        </section>
      ) : (
        <>
          <section className="mt-8">
            <SectionHeading title={t('sc.home.topicsTitle')} />
            <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
              {HELP_TOPICS.map((topic) => (
                <Tile
                  key={topic.id}
                  to={`/support/help/${topic.id}`}
                  icon={TOPIC_ICONS[topic.id]}
                  title={t(topicTitleKey(topic.id))}
                  description={t(topicDescKey(topic.id))}
                  meta={<span className="num shrink-0 text-2xs text-content-tertiary">{help.articlesForTopic(topic.id).length}</span>}
                />
              ))}
            </div>
          </section>
          <section className="mt-10">
            <SectionHeading title={t('sc.home.guidesTitle')} />
            <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
              {help.guides.map((g) => (
                <Tile key={g.id} to={`/support/troubleshoot/${g.id}`} icon={LifeBuoy} title={g.title} description={g.summary} />
              ))}
            </div>
          </section>
        </>
      )}
    </div>
  )
}

/** /support/help/:topic — the articles of one topic. */
export function TopicPage() {
  const { t } = useLanguage()
  const { topic } = useParams()
  const help = useHelp()
  if (!isHelpTopicId(topic)) return <Navigate to="/support/help" replace />
  const Icon = TOPIC_ICONS[topic]
  const articles = help.articlesForTopic(topic)
  const guides = help.guides.filter((g) => g.topic === topic)

  return (
    <div className="mx-auto max-w-6xl px-4 py-8 sm:px-6 sm:py-10 animate-fade-in">
      <Breadcrumbs items={[{ label: t('sc.nav.home'), to: '/support' }, { label: t('sc.home.allArticles'), to: '/support/help' }, { label: t(topicTitleKey(topic)) }]} />
      <div className="grid gap-8 lg:grid-cols-[minmax(0,1fr)_16rem]">
        <div className="min-w-0">
          <div className="flex items-start gap-4">
            <span className="flex h-12 w-12 shrink-0 items-center justify-center rounded-2xl bg-[color:var(--btn-primary-bg)] text-[color:var(--btn-primary-fg)]">
              <Icon className="h-6 w-6" />
            </span>
            <div className="min-w-0">
              <h1 className="text-2xl font-semibold tracking-[-0.022em] text-content">{t(topicTitleKey(topic))}</h1>
              <p className="mt-1 text-sm text-content-tertiary">{t(topicDescKey(topic))}</p>
            </div>
          </div>
          <EnglishNotice show={[...articles, ...guides].some((x) => !x.translated)} className="mt-5" />

          {guides.length > 0 && (
            <div className="mt-6 grid gap-3 sm:grid-cols-2">
              {guides.map((g) => (
                <Tile key={g.id} to={`/support/troubleshoot/${g.id}`} icon={LifeBuoy} title={g.title} description={g.summary}
                  meta={<span className="rounded-md border border-line-subtle px-1.5 py-px text-2xs text-content-tertiary">{t('sc.help.guide')}</span>} />
              ))}
            </div>
          )}

          <section className="mt-6">
            <SectionHeading title={t('sc.help.articleCount', { count: articles.length })} />
            <div className="space-y-0.5 rounded-2xl border border-line-subtle bg-surface p-2 shadow-xs">
              {articles.map((a) => <ArticleRow key={a.id} article={a} />)}
            </div>
          </section>

          <AskAdministrator className="mt-8" />
        </div>

        <aside className="hidden lg:block">
          <p className="eyebrow mb-3">{t('sc.help.otherTopics')}</p>
          <nav className="space-y-0.5">
            {HELP_TOPICS.map((tp) => {
              const TIcon = TOPIC_ICONS[tp.id]
              const current = tp.id === topic
              return (
                <Link
                  key={tp.id}
                  to={`/support/help/${tp.id}`}
                  aria-current={current ? 'page' : undefined}
                  className={current
                    ? 'flex items-center gap-2.5 rounded-lg bg-surface-selected px-2.5 py-1.5 text-sm font-medium text-content'
                    : 'flex items-center gap-2.5 rounded-lg px-2.5 py-1.5 text-sm text-content-secondary transition-colors hover:bg-surface-hover hover:text-content'}
                >
                  <TIcon className="h-4 w-4 shrink-0" />
                  <span className="truncate">{t(topicTitleKey(tp.id))}</span>
                </Link>
              )
            })}
          </nav>
        </aside>
      </div>
    </div>
  )
}
