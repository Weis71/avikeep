import { useLocation } from 'react-router-dom'
import { searchWords } from '../../utils/places'
import VaultDashboard from '../VaultDashboard'

/** The Vault. Words the search bar handed over stand behind the # (see
 *  utils/places.ts); they only fill the Vault's own search. */
export default function VaultArea() {
  const { hash } = useLocation()
  const words = searchWords(hash)
  return <VaultDashboard key={words} initialSearch={words || undefined} />
}
