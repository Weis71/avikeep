import type { TranslationKey } from '../i18n'
import { UnsafeStretching } from './password'
import { refusalOf } from './refusal'
import { NotARecoveryKey } from './signIn'
import { formatCountdown } from './vaultLockRules'

export type Translate = (key: TranslationKey, params?: Record<string, string | number>) => string

const TEXT: Record<string, TranslationKey> = {
  PASSWORD_REQUIRED: 'account.err.passwordRequired',
  CODE_REQUIRED: 'account.err.codeRequired',
  SAME_PASSWORD: 'account.err.samePassword',
  FIRST_PASSWORD_EXPIRED: 'account.err.firstPasswordExpired',
  ACCOUNT_CHANGED: 'account.err.changedMeanwhile',
  KEY_MISMATCH: 'account.err.keyOutdated',
  NO_ACCOUNT_KEY: 'account.err.keyOutdated',
  WRONG_CODE: 'account.err.wrongCode',
  TOTP_ALREADY_USED: 'account.err.codeUsed',
  TOTP_SETUP_EXPIRED: 'account.err.setupExpired',
  TWO_FACTOR_NOT_ON: 'account.err.twoFactorNotOn',
  TWO_FACTOR_MANDATORY: 'account.err.twoFactorMandatory',
  RECOVERY_REFUSED: 'account.err.recoveryRefused',
  LAST_OWNER: 'account.err.lastOwner',
  BAD_NAME: 'account.err.badName',
  BAD_PICTURE: 'account.err.badPicture',
  TOO_LARGE: 'account.err.badPicture',

  PASSKEYS_OFF: 'passkey.err.off',
  PASSKEY_EXPIRED: 'passkey.err.expired',
  PASSKEY_REFUSED: 'passkey.err.refused',
  PASSKEY_LOCKED: 'passkey.err.locked',
  PASSKEY_CANNOT_UNLOCK: 'passkey.err.cannotUnlock',
  TOO_MANY_PASSKEYS: 'passkey.err.tooMany',

  LOGIN_UNAVAILABLE: 'error.temporarilyUnavailable',
  RATE_LIMIT_UNAVAILABLE: 'error.temporarilyUnavailable',
  UNAVAILABLE: 'error.temporarilyUnavailable',
}

/** Why something about the account did not happen, for the person who asked
 *  for it. The same words wherever it is done. */
export function accountErrorText(err: unknown, t: Translate): string {
  if (err instanceof NotARecoveryKey) return t('account.recovery.notAKey')
  if (err instanceof UnsafeStretching) return t('account.err.unsafe')
  const { status, code, message, retryAfterSeconds: wait } = refusalOf(err)
  if (status === 0) return t('account.err.noAnswer')
  if (code === 'REAUTH_CANCELLED') return message // the closed window's own words
  if (code === 'WRONG_CREDENTIALS') return wait > 0 ? t('account.err.wrongWait', { time: formatCountdown(wait) }) : t('account.err.wrong')
  if (code === 'REAUTH_RESTING') return t('account.err.resting', { time: formatCountdown(wait) })
  if (TEXT[code]) return t(TEXT[code])
  if (status === 429) return t('error.rateLimit')
  return t('account.err.generic')
}
