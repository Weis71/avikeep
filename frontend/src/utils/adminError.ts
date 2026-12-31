import type { TranslationKey } from '../i18n'
import { accountErrorText, type Translate } from './accountError'
import { fileErrorText } from './fileError'
import { refusalOf } from './refusal'

const TEXT: Record<string, TranslationKey> = {
  EMAIL_INVALID: 'admin.err.email',
  EMAIL_TAKEN: 'admin.err.emailTaken',
  NAME_INVALID: 'admin.err.name',
  BAD_NAME: 'admin.err.name',
  NAME_TAKEN: 'admin.err.nameTaken',
  CONFIRM_MISMATCH: 'admin.err.confirm',
  NOT_ALLOWED: 'admin.err.notAllowed',
  OWNER_ONLY: 'admin.err.notAllowed',
  READ_ONLY: 'admin.err.notAllowed',
  LAST_OWNER: 'admin.err.lastOwner',
  NOT_FOUND: 'admin.err.gone',
  REASON_NEEDED: 'admin.err.reason',
  WOULD_LOCK_YOU_OUT: 'admin.err.lockedOut',
  BACKUP_RUNNING: 'admin.err.backupRunning',
  MAIL_NOT_SET_UP: 'admin.err.noMail',
  INVALID_REQUEST: 'admin.err.invalid',
}
const OF_FILES = new Set(['PERSONAL_CLOSED', 'DISK_FULL', 'QUOTA_EXCEEDED'])

/** Why something in Administration did not happen. */
export function adminErrorText(err: unknown, t: Translate): string {
  const { code, data } = refusalOf(err)
  if (code === 'MAIL_FAILED') return t('admin.err.mail', { reason: String(data.reason ?? '') })
  if (TEXT[code]) return t(TEXT[code])
  return OF_FILES.has(code) ? fileErrorText(err, t) : accountErrorText(err, t)
}
