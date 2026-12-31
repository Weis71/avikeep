import { useState } from 'react'
import { motion, AnimatePresence } from 'framer-motion'
import { ShieldCheck, X, AlertTriangle, ShieldAlert } from 'lucide-react'
import type { TranslationKey } from '../../i18n'
import { Button, IconButton } from '../ui'

const DISMISS_KEY = 'avikeep-vault-notice-dismissed'

/** A once-shown, always-reachable security notice for the vault: reassurance
 * about zero-knowledge encryption plus a couple of concrete safety habits.
 * Shown expanded the first time (or until dismissed), then collapses to a
 * small pill that reopens it on click — never gone entirely, never nagging.
 * Looks like the other info boxes of this app: icon badge + tinted panel. */
export default function VaultSecurityNotice({ t }: { t: (k: TranslationKey) => string }) {
  const [dismissed, setDismissed] = useState(() => {
    try { return localStorage.getItem(DISMISS_KEY) === '1' } catch { return false }
  })

  const dismiss = () => {
    setDismissed(true)
    try { localStorage.setItem(DISMISS_KEY, '1') } catch { /* storage unavailable */ }
  }

  if (dismissed) {
    return (
      <Button
        variant="ghost"
        size="sm"
        onClick={() => setDismissed(false)}
        leadingIcon={<ShieldCheck className="h-3.5 w-3.5" />}
      >
        {t('vault.notice.pill')}
      </Button>
    )
  }

  return (
    <AnimatePresence>
      <motion.div
        initial={{ opacity: 0, height: 0 }}
        animate={{ opacity: 1, height: 'auto' }}
        exit={{ opacity: 0, height: 0 }}
        className="overflow-hidden"
      >
        <div className="flex items-start gap-4 rounded-xl border border-emerald-500/10 bg-emerald-500/5 p-4">
          <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-lg bg-emerald-500/10">
            <ShieldCheck className="h-5 w-5 text-success" />
          </div>
          <div className="min-w-0 flex-1">
            <p className="mb-1 text-sm font-medium dark:text-white text-gray-900">{t('vault.notice.title')}</p>
            <p className="text-xs leading-relaxed dark:text-gray-400 text-gray-600">{t('vault.notice.body')}</p>
            <ul className="mt-2.5 space-y-1.5">
              <li className="flex items-start gap-1.5 text-xs dark:text-gray-400 text-gray-600">
                <AlertTriangle className="mt-0.5 h-3 w-3 shrink-0 text-warning" />
                {t('vault.notice.tipReuse')}
              </li>
              <li className="flex items-start gap-1.5 text-xs dark:text-gray-400 text-gray-600">
                <ShieldAlert className="mt-0.5 h-3 w-3 shrink-0 text-warning" />
                {t('vault.notice.tipDevice')}
              </li>
            </ul>
          </div>
          {/* Was a bare <button> with a `title` and no accessible name — a
              screen reader announced it as an unlabelled button. IconButton
              requires a label, so that class of gap can't recur here. */}
          <IconButton
            variant="ghost"
            size="sm"
            onClick={dismiss}
            label={t('vault.notice.dismiss')}
            className="shrink-0"
          >
            <X className="h-4 w-4" />
          </IconButton>
        </div>
      </motion.div>
    </AnimatePresence>
  )
}
