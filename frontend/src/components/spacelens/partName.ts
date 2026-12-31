import type { Insights } from '../../api'
import type { Translate } from '../../utils/accountError'
import { restParts, type StoragePart } from '../../utils/spaceLens'

/** What a part of the storage is called. The rest is called by its own name
 *  when there is only one thing in it. */
export function partName(key: StoragePart, r: Insights, t: Translate): string {
  if (key === 'trash') return t('lens.clean.trash')
  if (key !== 'rest') return t(`lens.cat.${key}`)
  const rest = restParts(r)
  return rest.length === 1 ? t(`lens.rest.${rest[0].key}`) : t('lens.rest')
}
