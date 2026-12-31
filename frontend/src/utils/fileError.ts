import type { TranslationKey } from '../i18n'
import type { Translate } from './accountError'
import { formatBytes } from './format'
import { refusalOf, type Refusal } from './refusal'

const TEXT: Record<string, TranslationKey> = {
  NAME_TAKEN: 'files.err.nameTaken',
  BAD_NAME: 'files.err.badName',
  BAD_PLACE: 'files.err.badPlace',
  FOLDER_GONE: 'files.err.folderGone',
  NOT_FOUND: 'files.err.notFound',
  READ_ONLY: 'files.err.readOnly',
  NOT_ALLOWED: 'files.err.readOnly',
  QUOTA_EXCEEDED: 'files.err.full',
  DISK_FULL: 'files.err.diskFull',
  TOO_MANY: 'files.err.tooMany',
  TOO_MANY_UPLOADS: 'files.err.tooManyUploads',
  UPLOAD_INCOMPLETE: 'files.err.incomplete',
  INCOMPLETE: 'files.err.incomplete',
  CONTENT_DAMAGED: 'files.err.damaged',
  BUSY: 'error.temporarilyUnavailable',
  UNAVAILABLE: 'error.temporarilyUnavailable',
  RATE_LIMIT_UNAVAILABLE: 'error.temporarilyUnavailable',
  MAINTENANCE_MODE: 'gate.maintenance.title',
  SERVER_ERROR: 'files.err.server',

  // Found out in this browser (services/uploads.ts, services/import).
  SOURCE_GONE: 'files.err.sourceGone',
  SOURCE_DAMAGED: 'files.err.sourceDamaged',
  ZIP_UNREADABLE: 'files.err.zipUnreadable',
  ZIP_TOO_MANY: 'files.err.zipTooMany',

  PERSONAL_CLOSED: 'files.err.personalClosed',
  PERSONAL_WHOLE: 'share.err.personalWhole',
  LINKS_OFF: 'share.err.linksOff',
  LINK_TOO_LONG: 'share.err.tooLong',
  LINK_NEEDS_PASSWORD: 'share.err.needsPassword',
  LINK_PASSWORD_SHORT: 'share.err.passwordShort',
}

/** Why something about files did not happen, for the person who wanted it. */
export function fileErrorText(why: unknown | Refusal, t: Translate): string {
  const r = why && typeof why === 'object' && 'code' in why && 'data' in why ? (why as Refusal) : refusalOf(why)
  if (r.status === 0) return t('files.err.noAnswer')
  if (r.code === 'REAUTH_CANCELLED') return r.message // the closed window's own words
  if (r.code === 'FILE_TOO_LARGE') return t('files.err.tooLarge', { most: formatBytes(Number(r.data.most) || 0) })
  if (TEXT[r.code]) return t(TEXT[r.code])
  if (r.status === 429) return t('error.rateLimit')
  return t('files.err.generic')
}
