import { useState } from 'react'
import { Check, Fingerprint, TriangleAlert, X } from 'lucide-react'
import { useAuth } from '../context/AuthContext'
import { useLanguage } from '../context/LanguageContext'
import { Button, IconButton } from './ui'

/**
 * PasskeyLinkBanner — offers to let somebody's passkey open what only they can
 * read, so that signing in with it takes no password. The browser's passkey
 * window opens only when they press the button.
 */
export default function PasskeyLinkBanner() {
  const { passkeyOffer, dismissPasskeyOffer, acceptPasskeyOffer } = useAuth()
  const { t } = useLanguage()
  const [busy, setBusy] = useState(false)
  const [linked, setLinked] = useState<boolean | null>(null)

  const accept = async () => {
    if (busy) return
    setBusy(true)
    try {
      setLinked(await acceptPasskeyOffer())
      setTimeout(() => setLinked(null), 5000)
    } finally {
      setBusy(false)
    }
  }

  if (!passkeyOffer && linked === null) return null
  return (
    <div className="fixed inset-x-0 bottom-6 z-[95] flex justify-center px-4 sm:inset-x-auto sm:right-6 sm:px-0" data-testid="passkey-offer">
      <div className="flex w-full max-w-sm items-start gap-3 rounded-xl border border-line bg-surface p-4 [box-shadow:var(--surface-highlight),var(--shadow-lg)]">
        {linked !== null ? (
          <>
            {linked
              ? <Check className="mt-0.5 h-4 w-4 shrink-0 text-success" aria-hidden />
              : <TriangleAlert className="mt-0.5 h-4 w-4 shrink-0 text-warning" aria-hidden />}
            <p role="status" className="text-sm leading-relaxed text-content">{t(linked ? 'passkeyBanner.success' : 'passkeyBanner.failure')}</p>
          </>
        ) : (
          <>
            <Fingerprint className="mt-0.5 h-5 w-5 shrink-0 text-accent" aria-hidden />
            <div className="min-w-0 flex-1">
              <p className="text-sm font-medium text-content">{t('passkeyBanner.title')}</p>
              <p className="mt-1 text-xs leading-relaxed text-content-secondary">{t('passkeyBanner.subtitle')}</p>
              <div className="mt-3 flex flex-wrap gap-2">
                <Button size="sm" variant="primary" loading={busy} onClick={() => void accept()}>{t('passkeyBanner.enable')}</Button>
                <Button size="sm" variant="ghost" disabled={busy} onClick={dismissPasskeyOffer}>{t('passkeyBanner.notNow')}</Button>
              </div>
            </div>
            <IconButton size="sm" label={t('common.close')} disabled={busy} onClick={dismissPasskeyOffer}><X className="h-4 w-4" /></IconButton>
          </>
        )}
      </div>
    </div>
  )
}
