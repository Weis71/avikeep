import { lazy, Suspense, useEffect, useRef, type ReactNode } from 'react'
import { Compass } from 'lucide-react'
import { Link, Route, Routes, useLocation } from 'react-router-dom'
import type { Permission } from '../api'
import BrandSpinner from '../components/BrandSpinner'
import { EmptyState } from '../components/ui'
import { useAuth } from '../context/AuthContext'
import { useLanguage } from '../context/LanguageContext'
import { PLACES } from '../utils/places'

const Overview = lazy(() => import('../components/admin/Overview'))
const People = lazy(() => import('../components/admin/People'))
const PersonPage = lazy(() => import('../components/admin/PersonPage'))
const Groups = lazy(() => import('../components/admin/Groups'))
const TeamFolders = lazy(() => import('../components/admin/TeamFolders'))
const Links = lazy(() => import('../components/admin/Links'))
const Rules = lazy(() => import('../components/admin/Rules'))
const Alerts = lazy(() => import('../components/admin/Alerts'))
const AuditLog = lazy(() => import('../components/admin/AuditLog'))
const Server = lazy(() => import('../components/admin/Server'))
const Backups = lazy(() => import('../components/admin/Backups'))
const Announcements = lazy(() => import('../components/admin/Announcements'))
const CompanySettings = lazy(() => import('../components/admin/CompanySettings'))

/** Administration: what owners, administrators and auditors look after. The
 *  pages are listed in components/admin/pages.ts. */
export default function Administration() {
  const { pathname } = useLocation()
  const { can } = useAuth()
  const box = useRef<HTMLDivElement>(null)
  useEffect(() => { box.current?.scrollTo({ top: 0 }) }, [pathname])
  // To somebody without the permission the page does not exist, as on the server.
  const page = (need: Permission, what: ReactNode) => (can(need) ? what : <NoSuchPage />)
  return (
    <div ref={box} className="flex min-h-0 flex-1 flex-col overflow-y-auto overflow-x-hidden [scrollbar-gutter:stable]" data-testid="administration">
      <Suspense fallback={<div className="flex flex-1 items-center justify-center"><BrandSpinner size={40} /></div>}>
        <Routes>
          <Route index element={page('overview.view', <Overview />)} />
          <Route path="people" element={page('people.view', <People />)} />
          <Route path="people/:id" element={page('people.view', <PersonPage key={pathname} />)} />
          <Route path="groups" element={page('people.view', <Groups />)} />
          <Route path="team-folders" element={page('spaces.view', <TeamFolders />)} />
          <Route path="links" element={page('links.view', <Links />)} />
          <Route path="rules" element={page('policies.view', <Rules />)} />
          <Route path="alerts" element={page('alerts.view', <Alerts />)} />
          <Route path="audit-log" element={page('audit.view', <AuditLog tab="log" />)} />
          <Route path="audit-log/opened-files" element={page('audit.view', <AuditLog tab="visits" />)} />
          <Route path="server" element={page('system.view', <Server />)} />
          <Route path="backups" element={page('backups.manage', <Backups />)} />
          <Route path="announcements" element={page('announcements.manage', <Announcements />)} />
          <Route path="settings" element={page('settings.manage', <CompanySettings />)} />
          <Route path="*" element={<NoSuchPage />} />
        </Routes>
      </Suspense>
    </div>
  )
}

function NoSuchPage() {
  const { t } = useLanguage()
  return (
    <div className="m-auto" data-testid="no-such-page">
      <EmptyState icon={<Compass className="h-6 w-6" />} title={t('notFound.title')} description={t('notFound.text')} action={<Link to={PLACES.home} className="text-sm font-medium text-content underline underline-offset-4">{t('notFound.back')}</Link>} />
    </div>
  )
}
