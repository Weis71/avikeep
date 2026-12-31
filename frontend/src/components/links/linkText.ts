import type { PublicLink } from '../../api'
import type { TranslationKey } from '../../i18n'
import type { Translate } from '../../utils/accountError'

type Tone = 'neutral' | 'success' | 'warning' | 'danger'

const PROBLEM: Record<Exclude<PublicLink['problem'], ''>, TranslationKey> = {
  links_off: 'share.link.off',
  trashed: 'share.link.trashed',
  expired: 'share.link.expired',
  used_up: 'share.link.usedUp',
  maker: 'share.link.maker',
  needs_password: 'share.link.needsPassword',
}

/** Whether a link opens, and if not, why. */
export function linkState(link: Pick<PublicLink, 'state' | 'problem'>, t: Translate): { tone: Tone; text: string } {
  if (link.state === 'pending') return { tone: 'warning', text: t('share.link.pending') }
  if (link.state === 'rejected') return { tone: 'danger', text: t('share.link.rejected') }
  if (link.problem) return { tone: link.problem === 'expired' || link.problem === 'used_up' ? 'neutral' : 'warning', text: t(PROBLEM[link.problem]) }
  return { tone: 'success', text: t('share.link.open') }
}

/** What a link allows, in short. */
export function linkFacts(link: PublicLink, t: Translate, date: (v: string) => string): string[] {
  return [
    t(link.may_download ? 'share.link.mayDownload' : 'share.link.viewOnly'),
    ...(link.has_password ? [t('share.link.withPassword')] : []),
    link.expires_at ? t('share.link.until', { date: date(link.expires_at) }) : t('share.link.noEnd'),
    ...(link.may_download ? [link.max_downloads ? t('share.link.downloadsOf', { count: link.downloads, most: link.max_downloads }) : t('share.link.downloads', { count: link.downloads })] : []),
  ]
}
