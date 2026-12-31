import type { TranslationKey } from '../../i18n'
import type { Translate } from '../../utils/accountError'

const REASON: Record<string, TranslationKey> = {
  entry_changed: 'admin.check.changed',
  chain_broken: 'admin.check.order',
  entry_missing: 'admin.check.missing',
  bad_signature: 'admin.check.signature',
  unknown_key: 'admin.check.key',
  head_changed: 'admin.check.end',
  head_unsigned: 'admin.check.end',
  entries_beyond: 'admin.check.end',
}

/** Why the audit log is not what was written (backend/internal/audit). */
export const auditReasonText = (reason: string, t: Translate) => (REASON[reason] ? t(REASON[reason]) : reason)
