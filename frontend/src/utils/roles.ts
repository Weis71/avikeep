import type { Role } from '../api'
import type { TranslationKey } from '../i18n'
import type { Translate } from './accountError'

const NAMES: Record<Role, TranslationKey> = {
  owner: 'role.owner', admin: 'role.admin', auditor: 'role.auditor', member: 'role.member',
}

/** A role's name. The audit log also knows "operator": a command on the
 *  server itself. */
export function roleText(role: string, t: Translate): string {
  if (role === 'operator') return t('role.operator')
  return role in NAMES ? t(NAMES[role as Role]) : role
}
