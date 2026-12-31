// The addresses inside the app. Every page has one, so that a reload, the
// browser's back button and a copied address lead to the same place again.
import type { Item, SearchType } from '../api'
import type { WorkspaceKind } from './workspace/provider'

export const PLACES = {
  home: '/',
  files: '/files',
  shared: '/files/shared',
  starred: '/files/starred',
  trash: '/files/trash',
  workspace: '/workspace',
  vault: '/vault',
  lens: '/lens',
  assistant: '/assistant',
  backup: '/backup',
  administration: '/administration',
  settings: '/settings',
  support: '/support',
} as const

/** The pages of Administration. */
export const ADMIN = {
  overview: PLACES.administration,
  people: `${PLACES.administration}/people`,
  groups: `${PLACES.administration}/groups`,
  spaces: `${PLACES.administration}/team-folders`,
  links: `${PLACES.administration}/links`,
  rules: `${PLACES.administration}/rules`,
  alerts: `${PLACES.administration}/alerts`,
  audit: `${PLACES.administration}/audit-log`,
  visits: `${PLACES.administration}/audit-log/opened-files`,
  server: `${PLACES.administration}/server`,
  backups: `${PLACES.administration}/backups`,
  announcements: `${PLACES.administration}/announcements`,
  settings: `${PLACES.administration}/settings`,
} as const

export const personPath = (id: string) => `${ADMIN.people}/${id}`
/** The audit log, narrowed to what somebody did (`actor`), what was done to
 *  somebody's account (`about`), one space or one visit. */
export const auditPath = (filter: Partial<Record<'actor' | 'about' | 'space' | 'visit' | 'actions', string>>) =>
  `${ADMIN.audit}?${new URLSearchParams(filter)}`

/** Files of one kind, wherever they are: /files/images. */
export const KINDS = { documents: 'office', images: 'image', videos: 'video', audio: 'audio' } as const satisfies Record<string, SearchType>
export type Kind = keyof typeof KINDS

export const kindPath = (kind: Kind) => `/files/${kind}`

/** A folder, or the top of a space without one. `item` is brought into view. */
export function folderPath(space: string, folder?: string | null, item?: string): string {
  return `/files/${space}${folder ? `/${folder}` : ''}${item ? `#${item}` : ''}`
}

/** The folder something lies in, with the thing itself in view. */
export const itemPath = (it: Pick<Item, 'id' | 'space_id' | 'parent_id'>) => folderPath(it.space_id, it.parent_id, it.id)

/** Without a space: one's own. */
export const trashPath = (space?: string) => (space ? `${PLACES.trash}/${space}` : PLACES.trash)
export const lensPath = (space?: string) => (space ? `${PLACES.lens}/${space}` : PLACES.lens)

/** A private document, open. */
export const workspacePath = (id: string) => `/workspace/${id}`
/** Uses an invitation whose key this tab keeps (utils/workspace/invitationSecret.ts), and opens its document. */
export const invitationPath = (id: string) => `/workspace/invitation/${id}`
/** Starts a new one. */
export const newDocumentPath = (kind: WorkspaceKind) => `/workspace/new/${kind}`
/** The Vault, already looking for something. The words stay out of the address
 *  that is sent (see searchPath). */
export const vaultPath = (words: string) => `/vault#${encodeURIComponent(words)}`

/** Where somebody is in the Vault. This stands in the browser's history, not in
 *  the address. */
export interface VaultPlace {
  view: 'items' | 'authenticator' | 'spaces'
  /** A confidential space, and where in it. */
  space?: string
  folder?: string | null
  part?: 'files' | 'people' | 'trash' | 'history'
}

/** Where something is, when only its id is known: a message, say, or a link.
 *  The page finds out and goes on to the place. */
export const findPath = (id: string) => `/files/item/${id}`

/** The words stand behind the #, which browsers do not send: they stay out of
 *  every server's log. */
export const searchPath = (words: string) => `/files/search#${encodeURIComponent(words)}`

/** What stands behind the # of searchPath and vaultPath. */
export function searchWords(hash: string): string {
  try {
    return decodeURIComponent(hash.replace(/^#/, ''))
  } catch {
    return ''
  }
}
