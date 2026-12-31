import type { TranslationKey } from '../../i18n'
import type { Translate } from '../../utils/accountError'

const REASON: Record<string, TranslationKey> = {
  place: 'admin.backup.why.place',
  other_place: 'admin.backup.why.otherPlace',
  no_space: 'admin.backup.why.space',
  database: 'admin.backup.why.database',
  storage: 'admin.backup.why.storage',
  check: 'admin.backup.why.check',
  interrupted: 'admin.backup.why.interrupted',
  error: 'admin.backup.why.error',
}

/** Why a backup did not work (backend/internal/backup/service.go). */
export const backupReasonText = (reason: string, t: Translate) => t(REASON[reason] ?? 'admin.backup.why.error')
