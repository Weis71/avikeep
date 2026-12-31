import type { ReactNode } from 'react'
import { LifeBuoy } from 'lucide-react'
import { useAuth } from '../../context/AuthContext'
import { useLanguage } from '../../context/LanguageContext'
import GateScreen from './GateScreen'
import RecoveryKeySetup from './RecoveryKeySetup'
import UnlockGate from './UnlockGate'

/**
 * RecoveryKeyGate — nobody uses an account without a recovery key: after a
 * forgotten password, everything that only they can read would be lost.
 *
 * It opens a second copy of the account key, so that key has to be open first.
 */
export default function RecoveryKeyGate({ children }: { children: ReactNode }) {
  const { me, refreshUser } = useAuth()
  const { t } = useLanguage()
  if (me?.step !== 'recovery_key') return <>{children}</>
  return (
    <UnlockGate>
      <GateScreen icon={LifeBuoy} title={t('account.recovery.title')} description={t('account.recovery.body')} testId="recovery-gate">
        <RecoveryKeySetup onDone={async () => { await refreshUser() }} />
      </GateScreen>
    </UnlockGate>
  )
}
