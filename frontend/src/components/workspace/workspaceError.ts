import type { TranslationKey } from '../../i18n'
import type { Translate } from '../../utils/accountError'
import { fileErrorText } from '../../utils/fileError'
import { formatBytes } from '../../utils/format'
import { refusalOf } from '../../utils/refusal'
import { IdentityReplacedError } from '../../utils/workspace/identity'

const TEXT: Record<string, TranslationKey> = {
  // A document counts for whoever made it, also while others write in it.
  QUOTA_EXCEEDED: 'workspace.err.full',
  TOO_MANY: 'workspace.err.tooMany',
  NOT_FOUND: 'workspace.err.gone',
  EPOCH_STALE: 'workspace.err.changed',
  REVISION_CONFLICT: 'workspace.err.changed',
  ALREADY_SHARED: 'workspace.share.already',
  TOO_MANY_INVITES: 'workspace.err.invites',
  SELF_SHARE: 'workspace.share.selfShare',
  EMAIL_INVALID: 'admin.err.email',
  ALREADY_COLLABORATIVE: 'workspace.err.inOffice',
  NOT_COLLABORATIVE: 'workspace.err.notInOffice',
  OFFICE_CLOSING: 'workspace.err.officeClosing',
  OFFICE_NOT_SAVED: 'workspace.err.officeNotSaved',
  COLLAB_DISABLED: 'workspace.err.officeOff',
}

/** Why something about documents did not happen, for the person who wanted it. */
export function workspaceErrorText(err: unknown, t: Translate): string {
  if (err instanceof IdentityReplacedError) return t('workspace.err.replaced')
  const { code, data } = refusalOf(err)
  if (code === 'TOO_LARGE' || code === 'FILE_TOO_LARGE') return t('workspace.err.tooLarge', { most: formatBytes(Number(data.most) || 0) })
  return TEXT[code] ? t(TEXT[code]) : fileErrorText(err, t)
}
