import type { TranslationKey } from '../i18n'
import type { Translate } from './accountError'

/** What the server warns administrators about (backend/internal/secalert). */
const ALERTS: Record<string, TranslationKey> = {
  signin_locked: 'alert.signinLocked',
  account_guessing: 'alert.accountGuessing',
  failed_signins: 'alert.failedSignins',
  too_many_requests: 'alert.tooManyRequests',
  denied_requests: 'alert.deniedRequests',
  passkey_copied: 'alert.passkeyCopied',
  confirm_guessing: 'alert.confirmGuessing',
  vault_guessing: 'alert.vaultGuessing',
  vault_changed: 'alert.vaultChanged',
  storage_damaged: 'alert.storageDamaged',
  disk_space: 'alert.diskSpace',
  backup_failed: 'alert.backupFailed',
  backup_damaged: 'alert.backupDamaged',
  component_down: 'alert.componentDown',
  audit_log_not_intact: 'alert.auditNotIntact',
}

export const alertText = (category: string, t: Translate) => (ALERTS[category] ? t(ALERTS[category]) : category)
