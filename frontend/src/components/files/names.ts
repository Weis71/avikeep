// What places are called for the person looking at them.
import type { AccessRole, Item, Space } from '../../api'
import type { Translate } from '../../utils/accountError'

export function spaceName(s: Pick<Space, 'mine' | 'kind' | 'name' | 'owner_name' | 'owner_email'>, t: Translate): string {
  if (s.mine) return t('files.mine')
  return s.kind === 'team' ? s.name : s.owner_name || s.owner_email
}

/** Where something lies, for lists across spaces: "Marketing › Plans". */
export function placeText(item: Pick<Item, 'place'>, t: Translate): string {
  const { place } = item
  if (!place) return ''
  return [place.mine ? t('files.mine') : place.space, place.folder].filter(Boolean).join(' › ')
}

export const canEdit = (x: { role: AccessRole | '' }) => x.role === 'editor' || x.role === 'manager'
export const canManage = (x: { role: AccessRole | '' }) => x.role === 'manager'
