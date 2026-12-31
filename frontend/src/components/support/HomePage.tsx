import { Link } from 'react-router-dom'
import { Bell, LifeBuoy, Lock, ShieldCheck } from 'lucide-react'
import { useLanguage } from '../../context/LanguageContext'
import { useFormat } from '../../context/PreferencesContext'
import { HELP_TOPICS } from '../../data/help'
import type { TranslationKey } from '../../i18n'
import AskAdministrator from './AskAdministrator'
import HelpSearch from './HelpSearch'
import { useAnnouncements, useServiceStatus } from './hooks'
import { StatusPill } from './StatusPage'
import { useHelp } from './useHelp'
import { ArticleRow, EnglishNotice, SectionHeading, TOPIC_ICONS, Tile, guideIcon, topicDescKey, topicTitleKey } from './shared'

// Shortcuts under the search box. Each is a real article, so a chip is never a
// search that might come back empty.
const QUICK_LINKS: { labelKey: TranslationKey; article: string }[] = [
  { labelKey: 'sc.home.chip.password', article: 'forgot-password' },
  { labelKey: 'sc.home.chip.twoFactor', article: 'turn-on-two-factor' },
  { labelKey: 'sc.home.chip.share', article: 'share-a-secure-link' },
  { labelKey: 'sc.home.chip.storage', article: 'free-up-space' },
  { labelKey: 'sc.home.chip.vaultPin', article: 'vault-pin' },
  { labelKey: 'sc.home.chip.passkeys', article: 'passkeys' },
]

export default function HomePage() {
  const { t } = useLanguage()
  const fmt = useFormat()
  const status = useServiceStatus()
  const announcements = useAnnouncements()
  const help = useHelp()
  const popular = help.popularArticles()

  return (
    <div className="animate-fade-in">
      {/* ── Hero ─────────────────────────────────────────────────────────── */}
      <section className="canvas-grid border-b border-line-subtle">
        <div className="mx-auto max-w-6xl px-4 pb-12 pt-10 sm:px-6 sm:pb-16 sm:pt-14">
          <div className="mx-auto max-w-2xl text-center">
            <div className="mb-4 flex justify-center">
              <StatusPill report={status.report} error={status.error} loading={status.loading} />
            </div>
            <h1 className="text-3xl font-semibold tracking-[-0.03em] text-content sm:text-[2.6rem] sm:leading-[1.1]">
              {t('sc.home.title')}
            </h1>
            <p className="mx-auto mt-3 max-w-xl text-sm text-content-secondary sm:text-base">{t('sc.home.subtitle')}</p>
            <HelpSearch size="hero" shortcut className="mt-7 text-left" />
            <div className="mt-4 flex flex-wrap justify-center gap-1.5">
              <span className="py-1 text-xs text-content-tertiary">{t('sc.home.popularSearches')}</span>
              {QUICK_LINKS.map((q) => (
                <Link
                  key={q.article}
                  to={`/support/articles/${q.article}`}
                  className="rounded-full border border-line-subtle bg-surface px-3 py-1 text-xs text-content-secondary transition-colors duration-base hover:border-line hover:text-content"
                >
                  {t(q.labelKey)}
                </Link>
              ))}
            </div>
          </div>
        </div>
      </section>

      <div className="mx-auto max-w-6xl space-y-12 px-4 py-10 sm:px-6">
        {/* ── Notices from the administrator ─────────────────────────────── */}
        {announcements.length > 0 && (
          <section aria-label={t('sc.home.notices')} className="space-y-2">
            {announcements.map((a) => (
              <div key={a.id} className="flex items-start gap-3 rounded-2xl border border-info-border bg-info-soft px-4 py-3">
                <Bell className="mt-0.5 h-4 w-4 shrink-0 text-info" aria-hidden />
                <div className="min-w-0">
                  <p className="text-sm font-semibold text-content">{a.title}</p>
                  <p className="mt-0.5 whitespace-pre-wrap text-sm text-content-secondary">{a.body}</p>
                  <p className="mt-1 text-2xs text-content-tertiary">{fmt.date(a.created_at)}</p>
                </div>
              </div>
            ))}
          </section>
        )}

        {/* ── Guided troubleshooters ─────────────────────────────────────── */}
        <section>
          <SectionHeading title={t('sc.home.guidesTitle')} />
          <p className="-mt-1.5 mb-4 text-xs text-content-tertiary">{t('sc.home.guidesHint')}</p>
          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-5">
            {help.guides.map((g) => (
              <Tile key={g.id} to={`/support/troubleshoot/${g.id}`} icon={guideIcon(g.id)} title={g.title} description={g.summary} />
            ))}
          </div>
        </section>

        {/* ── Topics ─────────────────────────────────────────────────────── */}
        <section>
          <SectionHeading
            title={t('sc.home.topicsTitle')}
            action={<Link to="/support/help" className="text-xs font-medium text-content-secondary hover:text-content">{t('sc.home.allArticles')}</Link>}
          />
          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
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

        {/* ── Popular articles ───────────────────────────────────────────── */}
        <section>
          <SectionHeading title={t('sc.home.popularTitle')} />
          <EnglishNotice show={popular.some((a) => !a.translated)} className="mb-3" />
          <div className="grid gap-x-6 gap-y-0.5 rounded-2xl border border-line-subtle bg-surface p-2 shadow-xs md:grid-cols-2">
            {popular.map((a) => <ArticleRow key={a.id} article={a} />)}
          </div>
        </section>

        <AskAdministrator />

        {/* ── Trust strip ────────────────────────────────────────────────── */}
        <section className="grid gap-3 border-t border-line-subtle pt-8 text-xs text-content-tertiary sm:grid-cols-3">
          <p className="flex items-start gap-2"><Lock className="mt-0.5 h-3.5 w-3.5 shrink-0" aria-hidden />{t('sc.home.trust.private')}</p>
          <p className="flex items-start gap-2"><ShieldCheck className="mt-0.5 h-3.5 w-3.5 shrink-0" aria-hidden />{t('sc.home.trust.never')}</p>
          <p className="flex items-start gap-2">
            <LifeBuoy className="mt-0.5 h-3.5 w-3.5 shrink-0" aria-hidden />
            <span>{t('sc.home.trust.status')} <Link to="/support/status" className="font-medium text-content-secondary underline-offset-4 hover:text-content hover:underline">{t('sc.home.trust.statusLink')}</Link></span>
          </p>
        </section>
      </div>
    </div>
  )
}
