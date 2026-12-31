import { useState, type ReactNode } from 'react'
import { ShieldAlert } from 'lucide-react'
import { useAuth } from '../../context/AuthContext'
import { useLanguage } from '../../context/LanguageContext'
import GateScreen, { InFront } from './GateScreen'
import TwoFactorSetup from './TwoFactorSetup'

/**
 * TwoFactorGate — whoever runs the server or watches over it must have
 * two-factor, and so must everybody where the company's rules ask for it.
 */
export default function TwoFactorGate({ children }: { children: ReactNode }) {
  const { me, refreshUser } = useAuth()
  const { t } = useLanguage()
  // Two-factor is on, and the backup codes are still on screen.
  const [showingCodes, setShowingCodes] = useState(false)
  const page = me?.step === 'two_factor' || showingCodes ? (
    <GateScreen icon={ShieldAlert} title={t('sec.twoFactorTitle')} description={t('account.2fa.must')} testId="two-factor-gate">
      <TwoFactorSetup
        onEnabled={() => setShowingCodes(true)}
        onDone={async () => { await refreshUser(); setShowingCodes(false) }}
      />
    </GateScreen>
  ) : null
  return <InFront page={page}>{children}</InFront>
}
