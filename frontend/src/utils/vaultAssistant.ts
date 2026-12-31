// vaultAssistant.ts — local-only Security Assistant recommendations.
//
// Every input here is already-decrypted data already sitting in memory in
// VaultDashboard (the health report from vaultHealth.ts, the vault items,
// and the account's own MFA flag). This module makes no network calls, ever
// — it is pure computation over data the caller already has. Nothing it
// touches leaves the browser. This is also the intended seam for a future
// breach-check or AI-assisted data source: whoever adds one should feed its
// output into computeRecommendations() rather than growing a second,
// parallel recommendations path.

import type { DecryptedItem } from '../components/VaultDashboard'
import type { VaultHealthReport } from './vaultHealth'
import type { TranslationKey } from '../i18n'

const STALE_ITEM_THRESHOLD_DAYS = 365

export interface Recommendation {
  key: TranslationKey
  count?: number
  /** Lower = more urgent; used to sort the list. */
  severity: 1 | 2 | 3
}

function isStale(item: DecryptedItem, thresholdDays = STALE_ITEM_THRESHOLD_DAYS): boolean {
  const ageMs = Date.now() - new Date(item.updatedAt).getTime()
  return ageMs > thresholdDays * 24 * 60 * 60 * 1000
}

/** Computes a short, prioritized list of security recommendations. Bounded
 * to a handful of entries — this is a nudge, not an audit report. */
export function computeRecommendations(
  items: DecryptedItem[],
  health: VaultHealthReport,
  accountTotpEnabled: boolean,
): Recommendation[] {
  const recs: Recommendation[] = []

  if (!accountTotpEnabled) {
    recs.push({ key: 'vault.assistant.recMfa', severity: 1 })
  }
  if (health.weakIds.size > 0) {
    recs.push({ key: 'vault.assistant.recWeak', count: health.weakIds.size, severity: 1 })
  }
  if (health.reusedIds.size > 0) {
    recs.push({ key: 'vault.assistant.recReused', count: health.reusedIds.size, severity: 1 })
  }
  if (health.oldIds.size > 0) {
    recs.push({ key: 'vault.assistant.recOld', count: health.oldIds.size, severity: 2 })
  }
  const staleCount = items.filter((it) => isStale(it)).length
  if (staleCount > 0) {
    recs.push({ key: 'vault.assistant.recStale', count: staleCount, severity: 2 })
  }
  if (health.totalScored > 0 && health.passkeyIds.size === 0) {
    recs.push({ key: 'vault.assistant.recPasskeys', severity: 3 })
  }

  return recs.sort((a, b) => a.severity - b.severity).slice(0, 5)
}
