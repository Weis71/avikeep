import { useMemo } from 'react'
import { useNavigate } from 'react-router-dom'
import {
  Bell, Building2, CloudDownload, Database, FileText, FolderPlus, Globe, HelpCircle, Image, Info, Key, Layers, LogOut, Moon, Music,
  Palette, Settings, Shield, Star, Sun, Trash2, Upload, User, Users, Video, type LucideIcon,
} from 'lucide-react'
import type { Permission } from '../../api'
import type { TranslationKey } from '../../i18n'
import type { Translate } from '../../utils/accountError'
import { kindPath, PLACES } from '../../utils/places'
import { AssistantIcon, BackupIcon, HomeIcon, LensIcon, VaultIcon, WorkspaceIcon, type AnyIcon } from '../icons/AppIcons'
import type { Shell } from '../shell/shell'
import type { Command } from './CommandPalette'

/*
 * Everything one can get to or do by typing its name into the search bar.
 * `keywords` are words nobody sees. They stay English on purpose: whoever types
 * "2fa" means the security settings in every language.
 */
interface Entry { id: string; label: TranslationKey; icon: LucideIcon | AnyIcon; to: string; keywords?: string[]; may?: Permission }

const PAGES: Entry[] = [
  { id: 'nav-home', label: 'rail.home', icon: HomeIcon, to: PLACES.home, keywords: ['start', 'overview', 'dashboard'] },
  { id: 'nav-all', label: 'files.mine', icon: Layers, to: PLACES.files, keywords: ['browse', 'files', 'folders', 'everything'] },
  { id: 'nav-workspace', label: 'nav.workspace', icon: WorkspaceIcon, to: PLACES.workspace, keywords: ['documents', 'spreadsheets', 'slides', 'write'] },
  { id: 'nav-shared', label: 'nav.shared', icon: Users, to: PLACES.shared, keywords: ['links', 'public', 'team'] },
  { id: 'nav-favorites', label: 'nav.favorites', icon: Star, to: PLACES.starred, keywords: ['starred'] },
  { id: 'nav-documents', label: 'nav.documents', icon: FileText, to: kindPath('documents'), keywords: ['pdf', 'docs', 'word', 'excel'] },
  { id: 'nav-images', label: 'filter.images', icon: Image, to: kindPath('images'), keywords: ['photos', 'pictures'] },
  { id: 'nav-videos', label: 'filter.videos', icon: Video, to: kindPath('videos'), keywords: ['movies', 'clips'] },
  { id: 'nav-audio', label: 'nav.audio', icon: Music, to: kindPath('audio'), keywords: ['music', 'sound'] },
  { id: 'nav-vault', label: 'nav.vault', icon: VaultIcon, to: PLACES.vault, keywords: ['passwords', 'secrets', 'logins', '2fa', 'totp', 'confidential', 'salaries'] },
  { id: 'nav-insights', label: 'nav.insights', icon: LensIcon, to: PLACES.lens, keywords: ['storage', 'usage', 'analytics', 'space lens'] },
  { id: 'nav-ai', label: 'nav.avikeepAI', icon: AssistantIcon, to: PLACES.assistant, keywords: ['assistant', 'agent', 'chat', 'ask'] },
  { id: 'nav-backup', label: 'nav.backup', icon: BackupIcon, to: PLACES.backup, keywords: ['backup', 'restore', 'versions', 'snapshot', 'schedule', 'ransomware'] },
  { id: 'nav-trash', label: 'nav.trash', icon: Trash2, to: PLACES.trash, keywords: ['deleted', 'bin', 'recycle'] },
  { id: 'nav-administration', label: 'menu.administration', icon: Building2, to: PLACES.administration, keywords: ['admin', 'people', 'users', 'groups', 'audit', 'rules', 'policy'], may: 'overview.view' },
  { id: 'nav-settings', label: 'settings.title', icon: Settings, to: PLACES.settings, keywords: ['preferences', 'options'] },
]

const setting = (section: string) => `${PLACES.settings}?section=${section}`
const SETTINGS: Entry[] = [
  { id: 'settings-profile', label: 'settingsNav.profile', icon: User, to: setting('profile'), keywords: ['name', 'avatar', 'account'] },
  { id: 'settings-security', label: 'settingsNav.security', icon: Shield, to: setting('security'), keywords: ['2fa', 'mfa', 'passkey', 'password', 'sessions'] },
  { id: 'settings-privacy', label: 'settingsNav.privacy', icon: Database, to: setting('privacy'), keywords: ['data', 'export'] },
  { id: 'settings-encryption', label: 'settingsNav.encryption', icon: Key, to: setting('encryption'), keywords: ['e2ee', 'keys', 'recovery'] },
  { id: 'settings-language', label: 'settings.language', icon: Globe, to: setting('language'), keywords: ['locale', 'translation', 'language'] },
  { id: 'settings-notifications', label: 'settingsNav.notifications', icon: Bell, to: setting('notifications'), keywords: ['email', 'alerts'] },
  { id: 'settings-appearance', label: 'settingsNav.appearance', icon: Palette, to: setting('appearance'), keywords: ['theme', 'accent', 'colour', 'color', 'font', 'radius', 'density'] },
  { id: 'settings-help', label: 'settingsNav.help', icon: HelpCircle, to: setting('help'), keywords: ['support', 'guide', 'documentation'] },
  { id: 'settings-about', label: 'settingsNav.about', icon: Info, to: setting('about'), keywords: ['version', 'licence', 'license', 'open source'] },
]

export function useAppCommands({ can, isDark, onToggleTheme, shell, onSignOut, t }: {
  can: (p: Permission) => boolean
  /** Dark or Midnight: what the switch leaves. */
  isDark: boolean
  onToggleTheme: () => void
  shell: Shell
  onSignOut: () => void
  t: Translate
}): Command[] {
  const navigate = useNavigate()
  return useMemo(() => {
    const goto = (group: string) => (e: Entry): Command => ({
      id: e.id, group, label: t(e.label), keywords: e.keywords, icon: <e.icon className="h-4 w-4" />, perform: () => navigate(e.to),
    })
    const act = (id: string, label: string, Icon: LucideIcon, keywords: string[], perform: () => void): Command =>
      ({ id, group: 'Actions', label, keywords, icon: <Icon className="h-4 w-4" />, perform })
    return [
      ...PAGES.filter((p) => !p.may || can(p.may)).map(goto('Navigation')),
      ...SETTINGS.map(goto(t('settings.title'))),
      act('action-upload', t('action.upload'), Upload, ['add', 'new'], () => shell.upload()),
      act('action-import', t('import.cmd'), CloudDownload, ['import', 'migrate', 'move', 'dropbox', 'mega', 'google drive', 'proton', 'zip', 'folder', 'cloud'], shell.openImport),
      act('action-new-folder', t('action.newFolder'), FolderPlus, ['create', 'directory'], shell.newFolder),
      act('action-theme', t(isDark ? 'theme.toLight' : 'theme.toDark'), isDark ? Sun : Moon, ['theme', 'dark', 'light', 'appearance', 'mode'], onToggleTheme),
      act('action-logout', t('menu.signOut'), LogOut, ['logout', 'exit', 'sign out'], onSignOut),
    ]
  }, [navigate, can, isDark, onToggleTheme, shell, onSignOut, t])
}
