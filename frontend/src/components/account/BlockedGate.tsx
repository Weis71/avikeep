import { useCallback, useEffect, useState, type ReactNode } from 'react'
import { ShieldX, Unplug, Wrench } from 'lucide-react'
import { useAuth } from '../../context/AuthContext'
import { useLanguage } from '../../context/LanguageContext'
import { Button } from '../ui'
import GateScreen, { InFront } from './GateScreen'

const LOOK_AGAIN_MS = 30_000

/** Asks the server now and then, and on request, until the page can go. */
function CheckAgain() {
  const { refreshUser } = useAuth()
  const { t } = useLanguage()
  const [busy, setBusy] = useState(false)

  const look = useCallback(async () => {
    setBusy(true)
    try { await refreshUser() } finally { setBusy(false) }
  }, [refreshUser])

  useEffect(() => {
    const timer = window.setInterval(() => void refreshUser(), LOOK_AGAIN_MS)
    return () => window.clearInterval(timer)
  }, [refreshUser])

  return <Button variant="primary" size="lg" fullWidth loading={busy} onClick={() => void look()}>{t('gate.checkAgain')}</Button>
}

/**
 * BlockedGate — the company's rules refuse this person right now: the server is
 * closed for maintenance, or it can only be used from other networks.
 */
export default function BlockedGate({ children }: { children: ReactNode }) {
  const { me } = useAuth()
  const { t } = useLanguage()
  const company = me?.company.name || t('gate.thisServer')
  const note = me?.company.maintenance_note

  const page = me?.blocked === 'NETWORK_BLOCKED' ? (
    <GateScreen icon={ShieldX} title={t('gate.network.title')} description={t('gate.network.body', { company })} testId="network-gate">
      <CheckAgain />
    </GateScreen>
  ) : me?.blocked ? (
    <GateScreen icon={Wrench} title={t('gate.maintenance.title')} description={t('gate.maintenance.body', { company })} testId="maintenance-gate">
      {note && (
        <div className="mb-5 rounded-xl border border-line bg-surface-elevated p-4 text-sm leading-relaxed">
          <p className="text-xs font-medium text-content-tertiary">{t('gate.maintenance.from')}</p>
          <p className="mt-1 whitespace-pre-line break-words text-content">{note}</p>
        </div>
      )}
      <CheckAgain />
    </GateScreen>
  ) : null

  return <InFront page={page}>{children}</InFront>
}

/** Nobody could say whether somebody is signed in: the server does not answer. */
export function UnreachableScreen() {
  const { t } = useLanguage()
  return (
    <GateScreen icon={Unplug} title={t('gate.unreachable.title')} description={t('gate.unreachable.body')} testId="unreachable">
      <CheckAgain />
    </GateScreen>
  )
}
