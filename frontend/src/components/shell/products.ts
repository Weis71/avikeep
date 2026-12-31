import type { TranslationKey } from '../../i18n'
import { PLACES } from '../../utils/places'
import { AssistantIcon, BackupIcon, FilesIcon, HomeIcon, LensIcon, VaultIcon, WorkspaceIcon, type AnyIcon } from '../icons/AppIcons'

/** The top level of navigation. Everything else lives one level down. */
export type ProductId = 'home' | 'files' | 'workspace' | 'vault' | 'lens' | 'ai' | 'backup'

export interface ProductDef {
  id: ProductId
  navId: string
  path: string
  /** Short, under the icon. */
  railKey: TranslationKey
  /** In full, for tooltips and screen readers. */
  nameKey: TranslationKey
  icon: AnyIcon
}

export const PRODUCTS: ProductDef[] = [
  { id: 'home',      navId: 'nav-home',      path: PLACES.home,      railKey: 'rail.home',      nameKey: 'rail.home',     icon: HomeIcon },
  { id: 'files',     navId: 'nav-files',     path: PLACES.files,     railKey: 'rail.files',     nameKey: 'rail.files',    icon: FilesIcon },
  { id: 'workspace', navId: 'nav-workspace', path: PLACES.workspace, railKey: 'rail.workspace', nameKey: 'nav.workspace', icon: WorkspaceIcon },
  { id: 'vault',     navId: 'nav-vault',     path: PLACES.vault,     railKey: 'rail.vault',     nameKey: 'nav.vault',     icon: VaultIcon },
  { id: 'lens',      navId: 'nav-insights',  path: PLACES.lens,      railKey: 'rail.lens',      nameKey: 'nav.insights',  icon: LensIcon },
  { id: 'ai',        navId: 'nav-ai',        path: PLACES.assistant, railKey: 'rail.ai',        nameKey: 'nav.avikeepAI', icon: AssistantIcon },
  { id: 'backup',    navId: 'nav-backup',    path: PLACES.backup,    railKey: 'rail.backup',    nameKey: 'nav.backup',    icon: BackupIcon },
]

/** The part of the app an address belongs to. */
export function productOfPath(pathname: string): ProductId | 'administration' {
  const first = `/${pathname.split('/')[1] ?? ''}`
  if (first === PLACES.administration) return 'administration'
  return PRODUCTS.find((p) => p.path === first)?.id ?? 'home'
}
