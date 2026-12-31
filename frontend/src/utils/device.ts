import type { Device } from '../api'
import type { Translate } from './accountError'

/** "Edge · Windows", or "" when the browser did not say. The server reads it
 *  from the User-Agent header (backend/internal/useragent). */
export function deviceText({ browser, os }: Device): string {
  return [browser, os].filter((part) => part && part !== 'Unknown').join(' · ')
}

/** Where a request came from, or "". The server knows towns by their own names
 *  and calls every address inside a private network "Local"
 *  (backend/internal/geoip). */
export const whereText = (location: string, t: Translate) => (location === 'Local' ? t('sec.localNetwork') : location)
