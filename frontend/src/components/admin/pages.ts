import {
  Activity, Archive, BellRing, Gauge, Link2, Megaphone, Scale, ScrollText, Settings2, UserRound, Users, UsersRound, type LucideIcon,
} from 'lucide-react'
import type { OverviewAnswer, Permission } from '../../api'
import type { TranslationKey } from '../../i18n'
import { ADMIN } from '../../utils/places'

export interface AdminPageInfo {
  id: string
  to: string
  icon: LucideIcon
  name: TranslationKey
  need: Permission
  /** Something waits there. */
  waiting?: (now: OverviewAnswer['now']) => number
}

/** Every page of Administration, and what one needs to see it. The server asks
 *  for the same permissions. */
export const ADMIN_PAGES: { title: TranslationKey | null; pages: AdminPageInfo[] }[] = [
  { title: null, pages: [{ id: 'admin-overview', to: ADMIN.overview, icon: Gauge, name: 'admin.overview', need: 'overview.view' }] },
  {
    title: 'admin.part.people',
    pages: [
      { id: 'admin-people', to: ADMIN.people, icon: UserRound, name: 'admin.people', need: 'people.view' },
      { id: 'admin-groups', to: ADMIN.groups, icon: Users, name: 'admin.groups', need: 'people.view' },
    ],
  },
  {
    title: 'admin.part.files',
    pages: [
      { id: 'admin-spaces', to: ADMIN.spaces, icon: UsersRound, name: 'admin.spaces', need: 'spaces.view' },
      { id: 'admin-links', to: ADMIN.links, icon: Link2, name: 'admin.links', need: 'links.view', waiting: (n) => n.links_pending },
    ],
  },
  {
    title: 'admin.part.security',
    pages: [
      { id: 'admin-rules', to: ADMIN.rules, icon: Scale, name: 'admin.rules', need: 'policies.view' },
      { id: 'admin-alerts', to: ADMIN.alerts, icon: BellRing, name: 'admin.alerts', need: 'alerts.view', waiting: (n) => n.alerts_open },
      { id: 'admin-audit', to: ADMIN.audit, icon: ScrollText, name: 'admin.audit', need: 'audit.view' },
    ],
  },
  {
    title: 'admin.part.server',
    pages: [
      { id: 'admin-server', to: ADMIN.server, icon: Activity, name: 'admin.server', need: 'system.view' },
      { id: 'admin-backups', to: ADMIN.backups, icon: Archive, name: 'admin.backups', need: 'backups.manage' },
      { id: 'admin-announcements', to: ADMIN.announcements, icon: Megaphone, name: 'admin.announcements', need: 'announcements.manage' },
      { id: 'admin-settings', to: ADMIN.settings, icon: Settings2, name: 'admin.settings', need: 'settings.manage' },
    ],
  },
]
