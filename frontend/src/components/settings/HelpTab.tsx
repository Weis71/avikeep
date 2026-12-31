import { motion } from 'framer-motion'
import { ArrowRight, ArrowUpRight, ShieldCheck } from 'lucide-react'
import { Link, useNavigate } from 'react-router-dom'
import { SupportIcon } from '../icons/AppIcons'
import { useLanguage } from '../../context/LanguageContext'
import AskAdministrator from '../support/AskAdministrator'
import HelpSearch from '../support/HelpSearch'
import { useServiceStatus } from '../support/hooks'
import { StatusPill } from '../support/StatusPage'
import { ArticleRow, EnglishNotice, Tile, guideIcon } from '../support/shared'
import { useHelp } from '../support/useHelp'

// Settings → Help is the Help Center's front door inside the app: the same
// articles and guides, one click from where people already are. Every link says
// it came from here, so the technical details a person can copy name the page
// (see rememberHelpOrigin).
const FROM = '/settings'

const SECTION_LABEL = 'text-2xs font-semibold uppercase tracking-wider text-gray-500'

export default function HelpTab() {
  const navigate = useNavigate()
  const { t } = useLanguage()
  const status = useServiceStatus()
  // Suspends until the reader's language is loaded; Settings shows its
  // section spinner meanwhile.
  const help = useHelp()
  const popular = help.popularArticles()

  return (
    <motion.div initial={{ opacity: 0, y: 10 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: 0.35 }} className="space-y-7">
      {/* Header + search. No overflow-hidden here: the search results open
          below the card, and clipping them would cut the list off. */}
      <div className="glass relative rounded-2xl p-6 sm:p-7">
        <div
          className="pointer-events-none absolute inset-0 rounded-[inherit]"
          style={{ background: 'radial-gradient(120% 100% at 12% -10%, color-mix(in srgb, var(--color-accent) 14%, transparent), transparent 60%)' }}
        />
        <div className="relative">
          <div className="mb-3 flex flex-col gap-4 sm:flex-row sm:items-start">
            <div className="flex min-w-0 flex-1 items-center gap-3">
              <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-2xl bg-[color:var(--btn-primary-bg)] text-[color:var(--btn-primary-fg)]">
                <SupportIcon className="h-5 w-5" />
              </span>
              <div className="min-w-0">
                <p className="text-2xs font-semibold uppercase tracking-wider" style={{ color: 'var(--color-accent-light)' }}>{t('menu.support')}</p>
                <h2 className="text-xl font-bold" style={{ color: 'var(--text-primary)' }}>{t('support.title')}</h2>
              </div>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <StatusPill report={status.report} error={status.error} loading={status.loading} from={FROM} />
              <button
                type="button"
                onClick={() => navigate('/support', { state: { from: FROM } })}
                className="flex shrink-0 items-center gap-2 rounded-xl bg-[color:var(--btn-primary-bg)] px-4 py-2 text-sm font-semibold text-[color:var(--btn-primary-fg)] transition-colors hover:bg-[color:var(--btn-primary-hover)]"
              >
                {t('sc.settings.open')} <ArrowUpRight className="h-4 w-4" aria-hidden />
              </button>
            </div>
          </div>
          <p className="mb-5 max-w-xl text-sm" style={{ color: 'var(--text-secondary)' }}>{t('sc.home.subtitle')}</p>
          <HelpSearch from={FROM} className="max-w-xl" />
        </div>
      </div>

      {/* Guided troubleshooters */}
      <div>
        <div className="mb-3 px-1">
          <p className={SECTION_LABEL}>{t('sc.home.guidesTitle')}</p>
          <p className="mt-1 text-xs text-gray-500">{t('sc.home.guidesHint')}</p>
        </div>
        <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
          {help.guides.map((g) => (
            <Tile key={g.id} to={`/support/troubleshoot/${g.id}`} from={FROM} icon={guideIcon(g.id)} title={g.title} description={g.summary} />
          ))}
        </div>
      </div>

      {/* Popular articles */}
      <div>
        <div className="mb-3 flex items-baseline justify-between gap-3 px-1">
          <p className={SECTION_LABEL}>{t('sc.home.popularTitle')}</p>
          <Link to="/support/help" state={{ from: FROM }} className="flex items-center gap-1 text-xs font-medium text-content-secondary hover:text-content">
            {t('sc.home.allArticles')} <ArrowRight className="h-3.5 w-3.5" aria-hidden />
          </Link>
        </div>
        <EnglishNotice show={popular.some((a) => !a.translated)} className="mb-3" />
        <div className="glass grid gap-x-6 gap-y-0.5 rounded-2xl p-2 md:grid-cols-2">
          {popular.map((a) => <ArticleRow key={a.id} article={a} from={FROM} />)}
        </div>
      </div>

      <AskAdministrator />

      <p className="flex items-start gap-2 px-1 text-xs text-gray-500">
        <ShieldCheck className="mt-0.5 h-3.5 w-3.5 shrink-0" aria-hidden />
        {t('sc.home.trust.never')}
      </p>
    </motion.div>
  )
}
