import ChangePasswordCard from './ChangePasswordCard'
import PasskeysCard from './PasskeysCard'
import SessionsCard from './SessionsCard'
import SettingsRecoverySection from './SettingsRecoverySection'
import TwoFactorCard from './TwoFactorCard'

/** Settings → Security: how one gets in, and where the account is open. */
export default function SecurityTab() {
  return (
    <div className="space-y-5">
      <ChangePasswordCard />
      <TwoFactorCard />
      <PasskeysCard />
      <SettingsRecoverySection />
      <SessionsCard />
    </div>
  )
}
