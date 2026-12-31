import { Building2, ChevronRight, Code2, Eye, ScrollText, Server, ShieldCheck } from 'lucide-react'
import { Link } from 'react-router-dom'
import { repository, version } from '../../../package.json'
import { useLanguage } from '../../context/LanguageContext'
import type { TranslationKey } from '../../i18n'
import BrandMark from '../BrandMark'
import { SupportIcon } from '../icons/AppIcons'
import { Badge, Card, SectionLabel } from '../ui'

const STANDS_FOR: { icon: typeof Server; title: TranslationKey; body: TranslationKey; to: string }[] = [
  { icon: Server, title: 'about.pillarOwnTitle', body: 'about.pillarOwnDesc', to: '/support' },
  { icon: ShieldCheck, title: 'about.pillarPrivateTitle', body: 'about.pillarPrivateDesc', to: '/support/articles/how-encryption-works' },
  { icon: Eye, title: 'about.pillarOpenTitle', body: 'about.pillarOpenDesc', to: '/support/articles/what-administrators-can-see' },
]

const ROW = 'flex items-center gap-3.5 px-4 py-3.5 transition-colors duration-fast hover:bg-surface-hover focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-[var(--color-accent)]'

/** Settings → About. */
export default function AboutTab() {
  const { t } = useLanguage()
  const line = (Icon: React.ElementType, title: string, body: string) => (
    <>
      <Icon className="h-4 w-4 shrink-0 text-content-tertiary" aria-hidden />
      <span className="min-w-0 flex-1">
        <span className="block text-sm font-medium text-content">{title}</span>
        <span className="mt-0.5 block text-xs text-content-tertiary">{body}</span>
      </span>
      <ChevronRight className="h-4 w-4 shrink-0 text-content-tertiary" aria-hidden />
    </>
  )
  return (
    <div className="space-y-6">
      <Card padding="lg" className="flex flex-col items-center gap-3 py-8 text-center">
        <BrandMark size={56} />
        <h2 className="text-2xl font-semibold tracking-tight text-content">AVIkeep</h2>
        <p className="text-sm text-content-secondary">{t('about.heroTagline')}</p>
        <Badge>{t('about.versionBadge', { version })}</Badge>
      </Card>

      <section>
        <SectionLabel className="mb-2 px-1">{t('about.standFor')}</SectionLabel>
        <div className="grid gap-3 sm:grid-cols-3">
          {STANDS_FOR.map(({ icon: Icon, title, body, to }) => (
            <Card key={title} padding="md" className="flex flex-col">
              <Icon className="h-5 w-5 text-content-secondary" aria-hidden />
              <h3 className="mt-3 text-sm font-semibold text-content">{t(title)}</h3>
              <p className="mt-1 flex-1 text-xs leading-relaxed text-content-tertiary">{t(body)}</p>
              <Link to={to} className="mt-3 text-xs font-medium text-content underline-offset-4 hover:underline">{t('about.learnMore')}</Link>
            </Card>
          ))}
        </div>
      </section>

      <section>
        <SectionLabel className="mb-2 px-1">{t('about.resources')}</SectionLabel>
        <Card padding="none" className="divide-y divide-line-subtle overflow-hidden">
          <Link to="/support" className={ROW}>{line(SupportIcon, t('support.title'), t('about.resHelpDesc'))}</Link>
          {/* The licence of AVIkeep (AGPL-3.0), and those of what is built into
              this web app, whose notices have to travel with it
              (scripts/third-party-licenses.mjs). */}
          <a href="/licenses.txt" target="_blank" rel="noreferrer" className={ROW}>{line(ScrollText, t('about.resLicenseTitle'), t('about.resLicenseDesc'))}</a>
          {/* Who runs a changed AVIkeep for others owes them its source (AGPL-3.0,
              section 13): the address is `repository` in package.json. */}
          <a href={repository.url} target="_blank" rel="noreferrer" className={ROW}>{line(Code2, t('about.resSourceTitle'), t('about.resSourceDesc'))}</a>
          <a href="https://aviric.com/" target="_blank" rel="noreferrer" className={ROW}>{line(Building2, 'AVIRIC', t('about.resCompanyDesc'))}</a>
        </Card>
      </section>

      <p className="text-center text-xs text-content-tertiary">{t('about.copyright', { year: new Date().getFullYear() })}</p>
    </div>
  )
}
