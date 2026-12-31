import { accountErrorText, type Translate } from './accountError'
import { refusalOf } from './refusal'

/** Why the server refuses something about a new address of the account
 *  (backend/internal/api/account.go). */
export function emailChangeErrorText(err: unknown, t: Translate): string {
  const { code, retryAfterSeconds } = refusalOf(err)
  switch (code) {
    case 'EMAIL_TAKEN': return t('emailChange.taken')
    case 'EMAIL_INVALID': return t('emailChange.invalid')
    case 'EMAIL_SAME': return t('emailChange.same')
    case 'MAIL_NOT_SET_UP': return t('emailChange.noMail')
    case 'EMAIL_CODE_WRONG': return t('emailGate.invalid')
    case 'EMAIL_CHANGE_LIMIT': return t('emailChange.limit')
    case 'EMAIL_CHANGE_WAIT': return `${t('emailGate.resendWait')} ${retryAfterSeconds || 60}s`
    default: return accountErrorText(err, t)
  }
}
