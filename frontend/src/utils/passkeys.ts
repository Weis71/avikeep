// passkeys.ts — what the app does with a passkey besides signing in, and what
// went wrong with one.
import { startAuthentication, WebAuthnError } from '@simplewebauthn/browser'
import { passkeysApi } from '../api'
import type { TranslationKey } from '../i18n'
import { sealUnderPasskey } from './accountKey'
import { accountErrorText, type Translate } from './accountError'
import { refusalOf } from './refusal'
import { buildPrfEvalExtension, extractPrfSecret } from './webauthnPrf'

/** Lets a passkey open the account key: signing in with it then takes no
 *  password. The browser asks for the passkey once more. false when this
 *  device cannot do that. */
export async function linkPasskey(id: string, accountKey: Uint8Array): Promise<boolean> {
  const { data } = await passkeysApi.linkBegin(id)
  const credential = await startAuthentication({ optionsJSON: { ...data.publicKey, extensions: buildPrfEvalExtension() } as never })
  const secret = extractPrfSecret(credential.clientExtensionResults)
  if (!secret) return false
  await passkeysApi.linkFinish(id, credential, await sealUnderPasskey(accountKey, secret))
  return true
}

const BROWSER_SAYS: Record<string, TranslationKey> = {
  ERROR_AUTHENTICATOR_PREVIOUSLY_REGISTERED: 'passkey.err.known',
  ERROR_AUTHENTICATOR_MISSING_DISCOVERABLE_CREDENTIAL_SUPPORT: 'passkey.err.device',
  ERROR_AUTHENTICATOR_MISSING_USER_VERIFICATION_SUPPORT: 'passkey.err.device',
  ERROR_AUTHENTICATOR_NO_SUPPORTED_PUBKEYCREDPARAMS_ALG: 'passkey.err.device',
  ERROR_INVALID_DOMAIN: 'passkey.err.address',
  ERROR_INVALID_RP_ID: 'passkey.err.address',
}

/** The browser's own window was closed, or nobody answered it: nothing was
 *  changed, and the person knows. */
export function passkeyCancelled(err: unknown): boolean {
  const e = err as { name?: string; code?: string } | null
  return e?.code === 'ERROR_CEREMONY_ABORTED' || e?.name === 'NotAllowedError' || e?.name === 'AbortError'
}

export function passkeyErrorText(err: unknown, t: Translate): string {
  if (passkeyCancelled(err)) return t('account.err.cancelled')
  const { status, code } = refusalOf(err)
  if (status >= 0 || code) return accountErrorText(err, t)
  const known = err instanceof WebAuthnError ? BROWSER_SAYS[err.code] : undefined
  return t(known ?? 'passkey.err.browser')
}
