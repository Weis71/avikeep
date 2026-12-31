import { english, type TranslationKey } from '../i18n'
import type { Translate } from './accountError'

/** What the audit log's name of an action means ("file.viewed"). One without a
 *  text, from a newer server, is shown as it is. */
export function actionText(action: string, t: Translate): string {
  const key = `audit.${action}`
  return key in english ? t(key as TranslationKey) : action
}
