import { Database, FileText, HardDrive } from 'lucide-react'
import type { ComponentHealth } from '../../api'
import type { TranslationKey } from '../../i18n'

/** The server names its checks by what it looks at; people care about what that
 *  means for them, so each has a name and a sentence. */
export const PARTS: Record<string, { name: TranslationKey; desc: TranslationKey; icon: typeof Database }> = {
  database: { name: 'sc.status.comp.database', desc: 'sc.status.comp.database.desc', icon: Database },
  storage: { name: 'sc.status.comp.storage', desc: 'sc.status.comp.storage.desc', icon: HardDrive },
  office: { name: 'sc.status.comp.office', desc: 'sc.status.comp.office.desc', icon: FileText },
}
export const PART_STATE: Record<ComponentHealth['status'], { key: TranslationKey; tone: string }> = {
  operational: { key: 'sc.status.state.operational', tone: 'var(--color-success)' },
  degraded: { key: 'sc.status.state.degraded', tone: 'var(--color-warning)' },
  outage: { key: 'sc.status.state.outage', tone: 'var(--color-danger)' },
}
