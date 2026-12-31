import type { SpaceRole } from '../../../api/vault'
import type { TranslationKey } from '../../../i18n'
import { SpaceBrokenError } from '../../../services/spaces/space'
import type { Translate } from '../../../utils/accountError'
import { fileErrorText } from '../../../utils/fileError'
import { refusalOf } from '../../../utils/refusal'
import { ContentDamagedError } from '../../../utils/spaces/content'

const TEXT: Record<string, TranslationKey> = {
  NO_VAULT: 'vs.err.noVault',
  MEMBER_KEYS: 'vs.err.otherKeys',
  LAST_MANAGER: 'vs.err.lastManager',
  VAULT_FULL: 'vs.err.full',
  VAULT_LOCKED: 'vs.err.locked',
  SPACE_PAUSED: 'vs.err.paused',
  TOO_MANY: 'vs.err.full',
}

/** Why something about a confidential space did not happen. */
export function spaceErrorText(err: unknown, t: Translate): string {
  if (err instanceof SpaceBrokenError) return t('vs.broken.title')
  if (err instanceof ContentDamagedError) return t('vs.err.damaged')
  const key = TEXT[refusalOf(err).code]
  return key ? t(key) : fileErrorText(err, t)
}

export const ROLE_TEXT: Record<SpaceRole, TranslationKey> = {
  viewer: 'share.role.viewer', editor: 'share.role.editor', manager: 'share.role.manager',
}
export const ROLES: readonly SpaceRole[] = ['viewer', 'editor', 'manager']

/** Saves something that was opened in this browser as a file on this device. */
export function saveBlob(blob: Blob, name: string): void {
  const url = URL.createObjectURL(blob)
  const a = document.createElement('a')
  a.href = url
  a.download = name
  document.body.appendChild(a)
  a.click()
  a.remove()
  setTimeout(() => URL.revokeObjectURL(url), 60_000)
}
