// What a message in the bell says, where it leads and how much it matters.
// The kinds are the server's (backend/internal/api/notices.go).
import type { Notice, Role } from '../api'
import type { Translate } from './accountError'
import { alertText } from './alerts'
import { ADMIN, findPath, folderPath, lensPath, PLACES, workspacePath } from './places'
import { roleText } from './roles'

export type NoticeTone = 'neutral' | 'info' | 'warning' | 'danger'
export interface NoticeView { title: string; detail?: string; to?: string; tone: NoticeTone; about: 'account' | 'files' | 'link' | 'vault' | 'server' }

const text = (v: unknown) => (typeof v === 'string' ? v : '')
const number = (v: unknown) => (typeof v === 'number' ? v : 0)

export function noticeView({ kind, data }: Notice, t: Translate, dateTime: (iso: string) => string): NoticeView {
  const by = text(data.by) || t('notice.someone')
  const name = text(data.name)
  const count = number(data.count)
  // Whoever reads it has to be able to say: that was not me.
  const account = (title: string, tone: NoticeTone = 'warning'): NoticeView =>
    ({ title, tone, detail: t('notice.notYou'), to: `${PLACES.settings}?section=security`, about: 'account' })
  const vault = (title: string, tone: NoticeTone = 'warning', detail?: string): NoticeView => ({ title, tone, detail, to: PLACES.vault, about: 'vault' })
  const link = (title: string, tone: NoticeTone, detail?: string): NoticeView => ({ title, tone, detail, to: `${PLACES.shared}/links`, about: 'link' })

  switch (kind) {
    case 'account.password_changed': return account(t('notice.passwordChanged'))
    case 'account.password_reset': return account(t(data.by === 'admin' ? 'notice.passwordResetAdmin' : 'notice.passwordResetKey'))
    case 'account.recovery_key_changed': return account(t('notice.recoveryKeyChanged'))
    case 'account.two_factor_changed': return account(t('notice.twoFactorChanged'))
    case 'account.two_factor_off': return account(t('notice.twoFactorOff'))
    case 'account.two_factor_reset':
      return account(t(data.by === 'admin' ? 'notice.twoFactorResetAdmin' : data.by === 'server' ? 'notice.twoFactorResetServer' : 'notice.twoFactorResetKey'))
    case 'account.passkey_added': return account(t('notice.passkeyAdded'))
    case 'account.passkey_locked': return account(t('notice.passkeyLocked', { name }), 'danger')
    case 'account.confirm_failures': return account(t('notice.confirmFailures', { count }), 'danger')
    case 'account.backup_code_used': return account(t('notice.backupCodeUsed', { left: number(data.left) }))
    case 'account.email_changed': return account(t('notice.emailChangedAdmin'))
    case 'account.role_changed': return { title: t('notice.roleChanged', { role: roleText(text(data.role) as Role, t) }), tone: 'info', about: 'account' }

    case 'files.visit_started': return {
      title: t('notice.visit', { name: text(data.administrator) }),
      detail: t('notice.visitWhy', { reason: text(data.reason), until: dateTime(text(data.until)) }),
      tone: 'warning', to: PLACES.files, about: 'files',
    }
    case 'files.shared': return {
      title: t(data.kind === 'space' ? 'notice.sharedSpace' : data.kind === 'folder' ? 'notice.sharedFolder' : 'notice.sharedFile', { by, name }),
      tone: 'info', to: data.kind === 'space' ? folderPath(text(data.space_id)) : findPath(text(data.item_id)), about: 'files',
    }
    case 'files.space_full': return { title: t('notice.spaceFull', { percent: number(data.percent) }), tone: 'warning', to: lensPath(text(data.space_id)), about: 'files' }
    case 'document.shared': return { title: t('notice.document', { by }), tone: 'info', to: workspacePath(text(data.document_id)), about: 'files' }

    case 'link.approval_requested': return { title: t('notice.linkRequested', { by, name }), tone: 'info', to: ADMIN.links, about: 'link' }
    case 'link.approved': return link(t('notice.linkApproved', { name }), 'info')
    case 'link.rejected': return link(t('notice.linkRejected', { name }), 'warning', text(data.note) || undefined)
    case 'link.removed_by_admin': return link(t('notice.linkRemoved', { name }), 'warning')

    case 'vault.wrong_pins': return vault(t('notice.wrongPins', { count }), 'danger', t('notice.vaultNotYou'))
    case 'vault.pin_disabled': return vault(t('notice.pinDisabled'), 'danger', t('notice.vaultNotYou'))
    case 'vault.pin_changed': return vault(t('notice.pinChanged'), 'warning', t('notice.vaultNotYou'))
    case 'vault.pin_reset': return vault(t('notice.pinReset'), 'warning', t('notice.vaultNotYou'))
    case 'vault.code_on': return vault(t('notice.codeOn'), 'info')
    case 'vault.code_off': return vault(t('notice.codeOff'))
    case 'vault.differs': return vault(t('notice.vaultDiffers'), 'danger')
    case 'vault.space_added': return vault(t('notice.confidentialAdded', { by }), 'info')
    case 'vault.space_removed': return vault(t('notice.confidentialRemoved', { by }), 'info')
    case 'vault.space_deleted': return vault(t('notice.confidentialDeleted', { by }))
    case 'vault.space_renew': return vault(t('notice.confidentialRenew'))
    case 'vault.space_differs': return vault(t('notice.confidentialDiffers'), 'danger')

    case 'alert.raised': return {
      title: t('notice.alert', { what: alertText(text(data.category), t) }),
      tone: data.severity === 'high' || data.severity === 'critical' ? 'danger' : 'warning',
      to: ADMIN.alerts, about: 'server',
    }
    case 'server.backup_key_shown':
    case 'server.backup_key_made': return {
      title: t(kind === 'server.backup_key_made' ? 'notice.backupKeyMade' : 'notice.backupKeyShown', { by: data.by === 'server' ? t('notice.byCommand') : by }),
      tone: 'warning', to: ADMIN.backups, about: 'server',
    }
  }
  return { title: t('notice.generic'), tone: 'neutral', about: 'server' }
}
