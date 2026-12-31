import type { Translate } from '../../utils/accountError'
import type { Dropped } from '../../utils/workspace/dropped'

/** What a file held that this app's own editors cannot: "Charts: 2". */
export const lostText = (dropped: readonly Dropped[], t: Translate): string[] =>
  dropped.map(({ what, count }) => t(`workspace.lost.${what}`, { n: count }))
