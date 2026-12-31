import { useAuth } from '../../context/AuthContext'
import { useLanguage } from '../../context/LanguageContext'
import { Panel, PanelLink, PanelSection } from '../shell/Panel'
import { useOverview } from './overviewStore'
import { ADMIN_PAGES, type AdminPageInfo } from './pages'

/** The pages of Administration this person may see. */
export default function AdminPanel({ className }: { className?: string }) {
  const { t } = useLanguage()
  const { can } = useAuth()
  const { data } = useOverview()
  const link = ({ id, to, icon: Icon, name, waiting }: AdminPageInfo) => {
    const n = data && waiting ? waiting(data.now) : 0
    return (
      <PanelLink
        key={id} id={id} to={to} end={id === 'admin-overview'} icon={<Icon />}
        badge={n > 0 && <span className="num rounded-full bg-[color:var(--sel-fg)] px-1.5 text-2xs font-semibold leading-[1.125rem] text-[color:var(--bg-base)]">{n}</span>}
      >
        {t(name)}
      </PanelLink>
    )
  }
  return (
    <Panel label={t('menu.administration')} className={className}>
      {ADMIN_PAGES.map(({ title, pages }) => {
        const mine = pages.filter((p) => can(p.need)).map(link)
        if (mine.length === 0) return null
        return title ? <PanelSection key={title} title={t(title)}>{mine}</PanelSection> : <div key="top" className="space-y-0.5">{mine}</div>
      })}
    </Panel>
  )
}
