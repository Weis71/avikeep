import { base64URLStringToBuffer } from '@simplewebauthn/browser'

// PRF_SALT_B64URL is the fixed "first" salt requested on every
// registration/authentication ceremony's "prf" extension. It is NOT a
// secret — PRF security comes entirely from the credential's own hardware-
// bound private key, not from this salt being unknown. It only needs to stay
// IDENTICAL across every ceremony for a given credential, since the
// authenticator derives a deterministic secret from (credential, salt): a
// different salt would simply produce a different (still valid, but
// inconsistent) secret each time.
const PRF_SALT_B64URL = 'vzYNEpu9SPHwJQGpd0NgEGo4V-mteKQRhfWNCIU7zfU'

interface PRFExtensionInput {
  prf: { eval: { first: BufferSource } }
}

interface PRFCapabilityInput {
  prf: Record<string, never>
}

interface PRFExtensionOutputs {
  prf?: {
    enabled?: boolean
    results?: { first?: ArrayBuffer }
  }
}

// buildPrfEvalExtension merges onto a ceremony's options object right before
// handing it to startAuthentication (or startRegistration, when we also want
// an immediate result) — requests the actual PRF secret for the fixed salt.
export function buildPrfEvalExtension(): PRFExtensionInput {
  return { prf: { eval: { first: base64URLStringToBuffer(PRF_SALT_B64URL) } } }
}

// buildPrfCapabilityExtension requests only the "prf.enabled" capability
// flag at registration time — cheaper than requesting eval, and all that's
// needed since this app always does a separate, dedicated ceremony (see
// prf/link/begin+finish) to actually fetch a verified PRF secret.
export function buildPrfCapabilityExtension(): PRFCapabilityInput {
  return { prf: {} }
}

// extractPrfSecret reads the PRF output from a completed ceremony's
// clientExtensionResults, returning null if the browser/authenticator
// doesn't support PRF or didn't evaluate it for this ceremony.
export function extractPrfSecret(clientExtensionResults: unknown): Uint8Array | null {
  const results = (clientExtensionResults as PRFExtensionOutputs | undefined)?.prf?.results?.first
  if (!results) return null
  return new Uint8Array(results)
}

// prfCapabilityEnabled reads the registration-time "prf.enabled" capability
// flag — true means this specific authenticator supports PRF, independent
// of whether an actual secret was returned in this particular ceremony.
export function prfCapabilityEnabled(clientExtensionResults: unknown): boolean {
  return (clientExtensionResults as PRFExtensionOutputs | undefined)?.prf?.enabled === true
}
