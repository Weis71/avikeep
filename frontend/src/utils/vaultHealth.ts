// vaultHealth.ts — client-side password health scoring.
//
// Everything here runs against already-decrypted vault items sitting in
// memory (see VaultDashboard.tsx) — nothing here ever touches the network or
// the server. Mirrors the "vault health report" concept found in mainstream
// password managers: flag weak, reused and stale passwords, and roll them
// into one score so a user can see their overall exposure at a glance.

import { estimateStrength } from './passwordStrength'
import type { DecryptedItem } from '../components/VaultDashboard'

/** Passwords older than this are flagged for rotation. */
export const PASSWORD_AGE_THRESHOLD_DAYS = 180

export type HealthIssue = 'weak' | 'reused' | 'old' | 'strong'

export interface VaultHealthReport {
  /** login items with a password set — everything else is out of scope. */
  totalScored: number
  weakIds: Set<string>
  reusedIds: Set<string>
  oldIds: Set<string>
  /** Union of the three sets above — items with at least one issue. */
  issueIds: Set<string>
  /** Scored items with zero issues — the inverse of issueIds. */
  strongIds: Set<string>
  /** Login items with the self-reported `hasPasskey` flag set (see
   * VaultPayload) — informational only, AVIkeep never manages a real
   * passkey for an external site. */
  passkeyIds: Set<string>
  /** Any item (login or dedicated OTP) with a TOTP secret attached. */
  totpEnabledIds: Set<string>
  /** 0-100, share of scored items with zero issues. */
  percent: number
  grade: 'A' | 'B' | 'C' | 'D' | 'F'
}

/** Score-band descriptor for the X/100 display — mirrors `gradeFor` but as a
 * translation-key suffix (`vault.health.<descriptor>`) rather than a letter. */
export type ScoreDescriptor = 'excellent' | 'great' | 'good' | 'fair' | 'poor'

export function scoreDescriptor(score: number): ScoreDescriptor {
  if (score >= 95) return 'excellent'
  if (score >= 80) return 'great'
  if (score >= 60) return 'good'
  if (score >= 40) return 'fair'
  return 'poor'
}

function loginsWithPassword(items: DecryptedItem[]): DecryptedItem[] {
  return items.filter((it) => it.itemType === 'login' && !!it.payload.password)
}

/** estimateStrength score is 0 (very weak) through 4 (excellent) — treat the
 * bottom two bands as "weak" for the health report. */
export function isWeakPassword(password: string): boolean {
  return estimateStrength(password).score <= 1
}

/** Groups login items by exact password match; returns the id set of every
 * item that shares its password with at least one other item. */
export function findReusedIds(items: DecryptedItem[]): Set<string> {
  const byPassword = new Map<string, string[]>()
  for (const it of loginsWithPassword(items)) {
    const pw = it.payload.password as string
    const list = byPassword.get(pw)
    if (list) list.push(it.id)
    else byPassword.set(pw, [it.id])
  }
  const reused = new Set<string>()
  for (const ids of byPassword.values()) {
    if (ids.length > 1) for (const id of ids) reused.add(id)
  }
  return reused
}

export function isOldPassword(item: DecryptedItem, thresholdDays = PASSWORD_AGE_THRESHOLD_DAYS): boolean {
  const stamp = item.payload.passwordUpdatedAt ?? item.createdAt
  const ageMs = Date.now() - new Date(stamp).getTime()
  return ageMs > thresholdDays * 24 * 60 * 60 * 1000
}

function gradeFor(percent: number): VaultHealthReport['grade'] {
  if (percent >= 95) return 'A'
  if (percent >= 80) return 'B'
  if (percent >= 60) return 'C'
  if (percent >= 40) return 'D'
  return 'F'
}

export function computeVaultHealth(items: DecryptedItem[]): VaultHealthReport {
  const scored = loginsWithPassword(items)
  const weakIds = new Set(scored.filter((it) => isWeakPassword(it.payload.password as string)).map((it) => it.id))
  const reusedIds = findReusedIds(items)
  const oldIds = new Set(scored.filter((it) => isOldPassword(it)).map((it) => it.id))
  const issueIds = new Set<string>([...weakIds, ...reusedIds, ...oldIds])
  const strongIds = new Set(scored.filter((it) => !issueIds.has(it.id)).map((it) => it.id))

  const passkeyIds = new Set(items.filter((it) => it.itemType === 'login' && it.payload.hasPasskey).map((it) => it.id))
  const totpEnabledIds = new Set(items.filter((it) => !!it.payload.totp).map((it) => it.id))

  const totalScored = scored.length
  const clean = totalScored - issueIds.size
  const percent = totalScored === 0 ? 100 : Math.round((clean / totalScored) * 100)

  return {
    totalScored, weakIds, reusedIds, oldIds, issueIds, strongIds, passkeyIds, totpEnabledIds,
    percent, grade: gradeFor(percent),
  }
}

/** Per-item security score (0-100) for the Password Timeline. Only login
 * items with a password are meaningfully scored — everything else (notes,
 * API keys, files, items with no password yet) shows a clean 100 since
 * there's nothing to penalize. Reuse is inherently a cross-item check, so
 * this takes the already-computed vault-wide report rather than recomputing
 * it per item. */
export function computeItemScore(item: DecryptedItem, health: VaultHealthReport): number {
  if (item.itemType !== 'login' || !item.payload.password) return 100
  let score = 100
  if (health.weakIds.has(item.id)) score -= 40
  if (health.reusedIds.has(item.id)) score -= 30
  if (health.oldIds.has(item.id)) score -= 15
  return Math.max(0, score)
}
