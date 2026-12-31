// passwordPolicy.ts — which passwords an account can have.
//
// Only this browser can judge that: the server never gets a password, only what
// is made of it. There is one rule besides the length: it must be hard to
// guess. Capital letters or signs are not asked for, because they do not make
// one so, and a few unrelated words do.
import type { TranslationKey } from '../i18n'
import { BITS_LEAST, estimateStrength } from './passwordStrength'

export const LENGTH_LEAST = 12

/** Why a password will not do, or null.
 *  @param about the person's name and address, which are no secret */
export function passwordProblem(password: string, about: readonly string[]): TranslationKey | null {
  if ([...password].length < LENGTH_LEAST) return 'error.pwMinLength'
  if (estimateStrength(password, about).bits < BITS_LEAST) return 'error.pwWeak'
  return null
}
