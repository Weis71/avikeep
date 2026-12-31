// authenticator.ts — the Authenticator screen's pure helpers: turning what was
// pasted or scanned into entries, and spotting duplicates and the account's
// own AVIkeep code. No network, no DOM.

import { isValidBase32Secret, parseOtpauthURI } from './totp'
import { isMigrationUri, parseMigrationUri, type MigrationSkipReason, type OtpAlgorithm } from './otpMigration'

export interface AuthEntryDraft {
  issuer: string
  account: string
  /** Base32, normalised (see normalizeSecret). */
  secret: string
  algorithm: OtpAlgorithm
  digits: number
  period: number
}

export type AuthInput =
  | { kind: 'entries'; entries: AuthEntryDraft[]; skipped: { name: string; reason: MigrationSkipReason }[]; part: number; parts: number }
  /** A bare setup key: the user still has to name it. */
  | { kind: 'key'; secret: string }
  | { kind: 'invalid' }

export function normalizeSecret(s: string): string {
  return s.toUpperCase().replace(/[\s-]/g, '').replace(/=+$/, '')
}

/** Reads an otpauth:// link, a Google Authenticator export link, or a key. */
export function parseAuthenticatorInput(text: string): AuthInput {
  const s = text.trim()
  if (!s) return { kind: 'invalid' }
  if (isMigrationUri(s)) {
    try {
      const b = parseMigrationUri(s)
      return {
        kind: 'entries',
        entries: b.accounts.map((a) => ({ issuer: a.issuer, account: a.account, secret: normalizeSecret(a.secret), algorithm: a.algorithm, digits: a.digits, period: 30 })),
        skipped: b.skipped.map((k) => ({ name: k.issuer || k.account, reason: k.reason })),
        part: b.part,
        parts: b.parts,
      }
    } catch {
      return { kind: 'invalid' }
    }
  }
  if (/^otpauth:\/\//i.test(s)) {
    try {
      const p = parseOtpauthURI(s)
      return {
        kind: 'entries',
        entries: [{
          issuer: p.issuer, account: p.label, secret: normalizeSecret(p.secret),
          algorithm: p.algorithm ?? 'SHA-1', digits: p.digits ?? 6, period: p.period ?? 30,
        }],
        skipped: [],
        part: 1,
        parts: 1,
      }
    } catch {
      return { kind: 'invalid' }
    }
  }
  return isValidBase32Secret(s) ? { kind: 'key', secret: normalizeSecret(s) } : { kind: 'invalid' }
}

/**
 * Whether an entry is the code of the AVIkeep account itself (issuer
 * "AVIkeep"). Keeping it only inside the Vault it protects would be circular,
 * so the screen warns about it. Only the issuer counts: an email address at an
 * "avikeep" domain says nothing.
 */
export function isOwnServerEntry(e: { issuer?: string }): boolean {
  return /\bavikeep\b/i.test(e.issuer ?? '')
}

/** The name an entry is saved under. */
export function entryName(e: AuthEntryDraft): string {
  return (e.issuer || e.account).trim()
}
