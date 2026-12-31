import { useMemo } from 'react'
import { ShieldAlert, Copy, Clock3, ShieldCheck, KeyRound, Timer } from 'lucide-react'
import { computeVaultHealth, scoreDescriptor, type HealthIssue } from '../../utils/vaultHealth'
import { computeRecommendations } from '../../utils/vaultAssistant'
import type { DecryptedItem } from '../VaultDashboard'
import type { TranslationKey } from '../../i18n'
import type { TranslationParams } from '../../context/LanguageContext'
import { Chip } from '../ui'

const DESCRIPTOR_COLORS: Record<string, string> = {
  excellent: '#34d399', great: '#22d3ee', good: '#fbbf24', fair: '#fb923c', poor: '#f87171',
}

/** Compact "vault health" summary — weak / reused / old / strong counts and
 * an overall X/100 score (never a percentage — see the request this shipped
 * against), in the same spirit as Bitwarden's Watchtower / 1Password's
 * Watchtower report. Runs entirely against already-decrypted items already
 * held in memory by VaultDashboard — nothing here touches the network. */
export default function VaultHealthPanel({
  items, activeIssue, onFilterIssue, accountTotpEnabled, t,
}: {
  items: DecryptedItem[]
  activeIssue: HealthIssue | null
  onFilterIssue: (issue: HealthIssue | null) => void
  accountTotpEnabled: boolean
  t: (k: TranslationKey, params?: TranslationParams) => string
}) {
  const report = useMemo(() => computeVaultHealth(items), [items])
  const recommendations = useMemo(
    () => computeRecommendations(items, report, accountTotpEnabled).slice(0, 3),
    [items, report, accountTotpEnabled],
  )

  // Nothing to score yet (no login items with a password saved) — don't
  // show an empty/pointless report on a fresh vault.
  if (report.totalScored === 0) return null

  const descriptor = scoreDescriptor(report.percent)
  const descriptorColor = DESCRIPTOR_COLORS[descriptor]
  const stats: { issue: HealthIssue; count: number; icon: React.ElementType; labelKey: TranslationKey }[] = [
    { issue: 'weak', count: report.weakIds.size, icon: ShieldAlert, labelKey: 'vault.health.weak' },
    { issue: 'reused', count: report.reusedIds.size, icon: Copy, labelKey: 'vault.health.reused' },
    { issue: 'old', count: report.oldIds.size, icon: Clock3, labelKey: 'vault.health.old' },
    { issue: 'strong', count: report.strongIds.size, icon: ShieldCheck, labelKey: 'vault.health.strong' },
  ]

  return (
    <div className="rounded-2xl border dark:border-white/10 border-gray-200 dark:bg-white/[0.02] bg-gray-50/60 p-4 space-y-3">
      <div className="flex flex-wrap items-center gap-4">
        <div className="flex items-center gap-3 shrink-0">
          <span
            className="flex h-12 w-12 items-center justify-center rounded-2xl text-sm font-extrabold tabular-nums"
            style={{ background: `${descriptorColor}1f`, color: descriptorColor }}
          >
            {report.percent}
          </span>
          <div>
            <p className="text-sm font-semibold dark:text-white text-gray-900">{t('vault.health.title')}</p>
            <p className="text-xs font-medium" style={{ color: descriptorColor }}>
              {t('vault.health.scoreLabel', { score: report.percent })} · {t(`vault.health.${descriptor}` as TranslationKey)}
            </p>
          </div>
        </div>

        <div className="flex flex-1 flex-wrap items-center gap-2 sm:justify-end">
          {report.issueIds.size === 0 ? (
            <span className="flex items-center gap-1.5 text-xs font-medium text-success">
              <ShieldCheck className="h-3.5 w-3.5" /> {t('vault.health.allGood')}
            </span>
          ) : (
            stats.filter((s) => s.count > 0).map((s) => {
              const active = activeIssue === s.issue
              return (
                // Chip, not Button: these toggle a filter on and off, and Chip
                // is the primitive that carries aria-pressed. As a plain
                // <button> the on/off state was purely visual — a screen
                // reader had no way to know a filter was active.
                <Chip
                  key={s.issue}
                  selected={active}
                  onClick={() => onFilterIssue(active ? null : s.issue)}
                  icon={<s.icon className="h-3.5 w-3.5" />}
                  count={s.count}
                >
                  {t(s.labelKey)}
                </Chip>
              )
            })
          )}
        </div>
      </div>

      {(report.passkeyIds.size > 0 || report.totpEnabledIds.size > 0) && (
        <div className="flex flex-wrap items-center gap-3 pt-1 border-t dark:border-white/5 border-gray-200/70">
          <span className="flex items-center gap-1.5 text-2xs text-gray-500">
            <KeyRound className="h-3.5 w-3.5" /> {t('vault.health.passkeys', { count: report.passkeyIds.size })}
          </span>
          <span className="flex items-center gap-1.5 text-2xs text-gray-500">
            <Timer className="h-3.5 w-3.5" /> {t('vault.health.totpEnabled', { count: report.totpEnabledIds.size })}
          </span>
        </div>
      )}

      {recommendations.length > 0 && (
        <div className="pt-1 border-t dark:border-white/5 border-gray-200/70 space-y-1">
          <p className="text-2xs font-semibold uppercase tracking-wide text-gray-500">{t('vault.health.recommendations')}</p>
          {recommendations.map((r, i) => (
            <p key={i} className="text-xs dark:text-gray-400 text-gray-600">
              · {t(r.key, r.count !== undefined ? { count: r.count } : undefined)}
            </p>
          ))}
        </div>
      )}
    </div>
  )
}
