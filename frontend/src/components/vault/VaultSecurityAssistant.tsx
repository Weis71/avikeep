import { useMemo, useState } from 'react'
import { motion, AnimatePresence } from 'framer-motion'
import { ChevronDown } from 'lucide-react'
import { AssistantIcon } from '../icons/AppIcons'
import { computeVaultHealth } from '../../utils/vaultHealth'
import { computeRecommendations } from '../../utils/vaultAssistant'
import type { DecryptedItem } from '../VaultDashboard'
import type { TranslationKey } from '../../i18n'
import type { TranslationParams } from '../../context/LanguageContext'

const COLLAPSED_KEY = 'avikeep-vault-assistant-collapsed'

/** Optional, local-only Security Assistant. Every input is already-decrypted
 * data VaultDashboard already holds in memory (see utils/vaultAssistant.ts)
 * — this component makes no network calls of its own and nothing it
 * displays ever leaves the browser. Starts collapsed (explicitly an
 * opt-in extra, not a mandatory panel) and remembers the user's choice. */
export default function VaultSecurityAssistant({ items, health, accountTotpEnabled, userName, t }: {
  items: DecryptedItem[]
  health: ReturnType<typeof computeVaultHealth>
  accountTotpEnabled: boolean
  userName?: string
  t: (k: TranslationKey, params?: TranslationParams) => string
}) {
  const [collapsed, setCollapsed] = useState(() => {
    try { return localStorage.getItem(COLLAPSED_KEY) !== '0' } catch { return true }
  })

  const recommendations = useMemo(
    () => computeRecommendations(items, health, accountTotpEnabled),
    [items, health, accountTotpEnabled],
  )

  if (health.totalScored === 0) return null

  const toggle = () => {
    const next = !collapsed
    setCollapsed(next)
    try { localStorage.setItem(COLLAPSED_KEY, next ? '1' : '0') } catch { /* storage unavailable */ }
  }

  const firstName = userName?.trim().split(/\s+/)[0]

  return (
    <div className="rounded-2xl border dark:border-white/10 border-gray-200 dark:bg-white/[0.02] bg-gray-50/60 overflow-hidden">
      {/* Kept as a bespoke element rather than a Button: this is a disclosure
          row (full-bleed, multi-line, chevron), not an action button, and
          forcing it into Button would fight every one of Button's layout
          rules. It does get the accessibility Button would have provided. */}
      <button
        type="button"
        onClick={toggle}
        aria-expanded={!collapsed}
        className="w-full flex items-center gap-3 p-4 text-left"
      >
        <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg" style={{ background: 'color-mix(in srgb, var(--color-accent) 14%, transparent)' }}>
          <AssistantIcon className="h-4 w-4" style={{ color: 'var(--color-accent-light)' }} />
        </div>
        <div className="min-w-0 flex-1">
          <p className="text-sm font-semibold dark:text-white text-gray-900">{t('vault.assistant.title')}</p>
          <p className="text-xs text-gray-500">{t('vault.assistant.subtitle')}</p>
        </div>
        <ChevronDown className={`h-4 w-4 text-gray-500 shrink-0 transition-transform ${collapsed ? '' : 'rotate-180'}`} />
      </button>
      <AnimatePresence initial={false}>
        {!collapsed && (
          <motion.div
            initial={{ opacity: 0, height: 0 }}
            animate={{ opacity: 1, height: 'auto' }}
            exit={{ opacity: 0, height: 0 }}
            className="overflow-hidden"
          >
            <div className="px-4 pb-4 space-y-3">
              <p className="text-sm dark:text-gray-300 text-gray-700">
                {firstName ? t('vault.assistant.greeting', { name: firstName }) : t('vault.assistant.greetingGeneric')}
              </p>
              <p className="text-xs dark:text-gray-400 text-gray-600">
                {t('vault.assistant.scoreLabel', { score: health.percent })}
              </p>
              {recommendations.length === 0 ? (
                <p className="text-xs text-success">{t('vault.assistant.noRecommendations')}</p>
              ) : (
                <ul className="space-y-1.5">
                  {recommendations.map((r, i) => (
                    <li key={i} className="flex items-start gap-1.5 text-xs dark:text-gray-300 text-gray-700">
                      <span className="mt-1 h-1 w-1 rounded-full bg-current shrink-0" />
                      {t(r.key, r.count !== undefined ? { count: r.count } : undefined)}
                    </li>
                  ))}
                </ul>
              )}
              <p className="text-2xs text-gray-500 pt-1 border-t dark:border-white/5 border-gray-200/70">{t('vault.assistant.footnote')}</p>
            </div>
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  )
}
