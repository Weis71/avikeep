// totp.ts — RFC 6238 TOTP, generated 100% locally in the browser.
//
// Google Authenticator compatible: base32 secrets, otpauth:// URIs, SHA-1/
// SHA-256/SHA-512, 6–8 digits, configurable period (default 30 s). Secrets
// never leave the device unencrypted — the vault stores them inside the
// encrypted item payload, and code generation happens entirely client-side
// with WebCrypto HMAC.
//
// Verified against the RFC 6238 Appendix B test vector: secret
// "12345678901234567890" (base32 GEZDGNBVGY3TQOJQGEZDGNBVGY3TQOJQ), SHA-1,
// 8 digits, T = 59 s → 94287082.

export interface TotpParams {
  /** Base32-encoded shared secret (spaces/dashes/padding tolerated). */
  secret: string
  algorithm?: 'SHA-1' | 'SHA-256' | 'SHA-512'
  digits?: number // 6–8
  period?: number // seconds, usually 30
}

export interface ParsedOtpauth extends TotpParams {
  label: string
  issuer: string
}

const BASE32_ALPHABET = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567'

// base32Decode is deliberately forgiving about formatting: authenticator
// secrets are often shown grouped ("abcd efgh…") and lowercase.
export function base32Decode(input: string): Uint8Array {
  const clean = input.toUpperCase().replace(/[\s-]/g, '').replace(/=+$/, '')
  if (clean.length === 0) throw new Error('empty secret')
  let bits = 0
  let value = 0
  const out: number[] = []
  for (const ch of clean) {
    const idx = BASE32_ALPHABET.indexOf(ch)
    if (idx === -1) throw new Error('invalid base32 character')
    value = (value << 5) | idx
    bits += 5
    if (bits >= 8) {
      out.push((value >>> (bits - 8)) & 0xff)
      bits -= 8
    }
  }
  return new Uint8Array(out)
}

// isValidBase32Secret lets forms validate as the user types, without throwing.
export function isValidBase32Secret(input: string): boolean {
  try {
    return base32Decode(input).length >= 10 // <80 bits is not a real TOTP seed
  } catch {
    return false
  }
}

// generateTOTP computes the current (or a specific timestamp's) code.
export async function generateTOTP(params: TotpParams, timestampMs = Date.now()): Promise<string> {
  const algorithm = params.algorithm ?? 'SHA-1'
  const digits = Math.min(8, Math.max(6, params.digits ?? 6))
  const period = params.period && params.period > 0 ? params.period : 30

  const counter = Math.floor(timestampMs / 1000 / period)
  // 8-byte big-endian counter. >2^32 counters are split manually because
  // bitwise ops in JS are 32-bit.
  const msg = new Uint8Array(8)
  const view = new DataView(msg.buffer)
  view.setUint32(0, Math.floor(counter / 0x100000000), false)
  view.setUint32(4, counter >>> 0, false)

  const key = await crypto.subtle.importKey(
    'raw',
    base32Decode(params.secret) as BufferSource,
    { name: 'HMAC', hash: algorithm },
    false,
    ['sign'],
  )
  const mac = new Uint8Array(await crypto.subtle.sign('HMAC', key, msg as BufferSource))

  // RFC 4226 dynamic truncation.
  const offset = mac[mac.length - 1] & 0x0f
  const binCode =
    ((mac[offset] & 0x7f) << 24) |
    ((mac[offset + 1] & 0xff) << 16) |
    ((mac[offset + 2] & 0xff) << 8) |
    (mac[offset + 3] & 0xff)

  return String(binCode % 10 ** digits).padStart(digits, '0')
}

// secondsRemaining drives the countdown ring: how long the current code stays
// valid before the next 30-second (or custom) window begins.
export function secondsRemaining(period = 30, timestampMs = Date.now()): number {
  const p = period > 0 ? period : 30
  return p - (Math.floor(timestampMs / 1000) % p)
}

// parseOtpauthURI accepts the standard otpauth://totp/... URI encoded in
// authenticator QR codes and returns its parameters. Throws on anything that
// is not a TOTP URI (HOTP counters are intentionally unsupported).
export function parseOtpauthURI(uri: string): ParsedOtpauth {
  let url: URL
  try {
    url = new URL(uri.trim())
  } catch {
    throw new Error('not a valid otpauth URI')
  }
  if (url.protocol !== 'otpauth:' || url.host.toLowerCase() !== 'totp') {
    throw new Error('only otpauth://totp URIs are supported')
  }
  const secret = url.searchParams.get('secret') ?? ''
  if (!isValidBase32Secret(secret)) throw new Error('URI has no valid secret')

  // Label is "/Issuer:account" or "/account"; issuer may also be a query param.
  const rawLabel = decodeURIComponent(url.pathname.replace(/^\//, ''))
  const [labelIssuer, labelAccount] = rawLabel.includes(':')
    ? [rawLabel.slice(0, rawLabel.indexOf(':')), rawLabel.slice(rawLabel.indexOf(':') + 1)]
    : ['', rawLabel]
  const issuer = url.searchParams.get('issuer') || labelIssuer || ''

  const algoParam = (url.searchParams.get('algorithm') || 'SHA1').toUpperCase()
  const algorithm = algoParam === 'SHA256' ? 'SHA-256' : algoParam === 'SHA512' ? 'SHA-512' : 'SHA-1'

  return {
    label: labelAccount.trim(),
    issuer: issuer.trim(),
    secret,
    algorithm,
    digits: Math.min(8, Math.max(6, parseInt(url.searchParams.get('digits') || '6', 10) || 6)),
    period: Math.max(5, parseInt(url.searchParams.get('period') || '30', 10) || 30),
  }
}

// buildOtpauthURI is the export direction — lets the user move an entry into
// Google Authenticator or any other RFC-compliant app.
export function buildOtpauthURI(p: ParsedOtpauth): string {
  const label = encodeURIComponent(p.issuer ? `${p.issuer}:${p.label}` : p.label || 'account')
  const params = new URLSearchParams()
  params.set('secret', p.secret.toUpperCase().replace(/[\s-]/g, '').replace(/=+$/, ''))
  if (p.issuer) params.set('issuer', p.issuer)
  if (p.algorithm && p.algorithm !== 'SHA-1') params.set('algorithm', p.algorithm.replace('-', ''))
  if (p.digits && p.digits !== 6) params.set('digits', String(p.digits))
  if (p.period && p.period !== 30) params.set('period', String(p.period))
  return `otpauth://totp/${label}?${params.toString()}`
}
