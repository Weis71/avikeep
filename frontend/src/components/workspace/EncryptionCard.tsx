import { useEffect, useState } from 'react'
import type { ReactNode } from 'react'
import { Check, Copy, Hash } from 'lucide-react'
import { useAuth } from '../../context/AuthContext'
import { useLanguage } from '../../context/LanguageContext'
import { fingerprintOf } from '../../utils/workspace/fingerprint'
import type { PublicKeys } from '../../utils/workspace/fingerprint'
import { Button, cn } from '../ui'
import { IconDocumentKey, IconIdentityKey } from './icons'

/**
 * What the encryption of these documents rests on, as things somebody can check.
 *
 * The number of one's own keys is the part that matters. The server is the
 * address book: one that handed out keys of its own could read whatever is
 * shared with them. No encryption notices that; two people comparing numbers
 * over the phone do. So the number is here before there is anything to share.
 */
export default function EncryptionCard({ documents, identity }: {
  documents: number
  /** Null until the keys for sharing are there. */
  identity: PublicKeys | null
}) {
  const { t } = useLanguage()
  const { user } = useAuth()
  const [fingerprint, setFingerprint] = useState('')
  useEffect(() => {
    let over = false
    setFingerprint('')
    if (identity) void fingerprintOf(identity).then((number) => { if (!over) setFingerprint(number) })
    return () => { over = true }
  }, [identity])

  return (
    <div className="divide-y divide-[var(--border-subtle)] overflow-hidden rounded-2xl border border-line bg-surface shadow-xs">
      <Part look="border-success-border bg-success-soft text-success" icon={<IconDocumentKey className="h-[18px] w-[18px]" />} title={t('workspace.encryption.keysTitle')}>
        {t('workspace.encryption.keysBody', { count: documents })}
      </Part>
      {fingerprint && (
        <Part look="border-info-border bg-info-soft text-info" icon={<IconIdentityKey className="h-[18px] w-[18px]" />} title={t('workspace.encryption.identityTitle')} value={fingerprint}>
          {t('workspace.encryption.identityBody')}
        </Part>
      )}
      {/* Easily confused with the number above: that one is for checking
          somebody, this one is for being found, without giving away an address. */}
      <Part look="border-line bg-surface-elevated text-content-tertiary" icon={<Hash className="h-[18px] w-[18px]" />} title={t('workspace.encryption.accountIdTitle')} value={user!.id}>
        {t('workspace.encryption.accountIdBody')}
      </Part>
    </div>
  )
}

function Part({ look, icon, title, value, children }: { look: string; icon: ReactNode; title: string; value?: string; children: ReactNode }) {
  const { t } = useLanguage()
  const [copied, setCopied] = useState(false)
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(value!)
      setCopied(true)
      setTimeout(() => setCopied(false), 1600)
    } catch { /* it stands there to be read and marked */ }
  }
  return (
    <div className="flex items-start gap-3.5 p-4">
      <span className={cn('grid h-9 w-9 shrink-0 place-items-center rounded-xl border', look)} aria-hidden="true">{icon}</span>
      <div className="min-w-0 flex-1">
        <div className="flex items-center justify-between gap-3">
          <p className="text-sm font-semibold text-content">{title}</p>
          {value && (
            <Button size="sm" variant="ghost" onClick={() => void copy()} leadingIcon={copied ? <Check className="h-3.5 w-3.5 text-success" /> : <Copy className="h-3.5 w-3.5" />}>
              {t(copied ? 'backupCodes.copied' : 'backupCodes.copy')}
            </Button>
          )}
        </div>
        <p className="mt-0.5 text-xs text-content-secondary">{children}</p>
        {value && <p className="mt-2.5 select-all break-words font-mono text-xs tracking-wider text-content sm:text-sm">{value}</p>}
      </div>
    </div>
  )
}
