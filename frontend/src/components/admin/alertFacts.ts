import type { Alert } from '../../api'
import { english, type Language, type TranslationKey } from '../../i18n'
import type { Translate } from '../../utils/accountError'
import { formatBytes } from '../../utils/format'
import { count } from '../spacelens/format'
import { PARTS } from '../support/serverParts'
import { auditReasonText } from './auditReason'
import { backupReasonText } from './backupReason'

const PLACE: Record<string, TranslationKey> = { files: 'admin.fact.place.files', server: 'admin.fact.place.server', backups: 'admin.fact.place.backups' }
const PROBLEM: Record<string, TranslationKey> = { signature: 'admin.fact.problem.signature', rollback: 'admin.fact.problem.rollback', contents: 'admin.fact.problem.contents' }
const FOUND_BY: Record<string, TranslationKey> = { backup: 'admin.fact.found.backup', check: 'admin.fact.found.check', reader: 'admin.fact.found.reader' }

/** What the server knows about an alert (its `metadata`; each kind has its own,
 *  see backend/internal/secalert), in words. */
export function alertFacts({ category, metadata: m }: Pick<Alert, 'category' | 'metadata'>, t: Translate, lang: Language): [label: string, value: string][] {
  const n = (value: unknown) => count(Number(value) || 0, lang)
  const list = (value: unknown) => (Array.isArray(value) ? value.map(String) : [])
  const word = (words: Record<string, TranslationKey>, value: unknown) => (words[String(value)] ? t(words[String(value)]) : String(value))
  const facts: [string, string][] = []
  const add = (label: TranslationKey, value: string) => { if (value) facts.push([t(label), value]) }

  switch (category) {
    case 'account_guessing': {
      const known = list(m.accounts)
      const more = (Number(m.number) || 0) - known.length
      add('admin.fact.accounts', known.join(', ') + (more > 0 ? ` ${t('admin.fact.andMore', { n: n(more) })}` : ''))
      add('admin.fact.tries', n(m.failures))
      break
    }
    case 'signin_locked':
    case 'confirm_guessing':
      add('admin.fact.tries', n(m.failures))
      break
    case 'vault_guessing':
      add('admin.fact.tries', n(m.failures))
      if (m.disabled) add('admin.fact.pin', t('admin.fact.pinOff'))
      break
    case 'failed_signins':
    case 'too_many_requests':
    case 'denied_requests':
      add('admin.fact.howMany', t('admin.fact.inMinutes', { n: n(m.number), minutes: n(m.minutes) }))
      break
    case 'passkey_copied':
      add('admin.fact.passkey', String(m.passkey ?? ''))
      break
    case 'vault_changed':
      add('admin.fact.problem', word(PROBLEM, m.problem))
      if (m.confidential_space) add('admin.fact.where', t('admin.fact.confidential'))
      break
    case 'storage_damaged':
      add('admin.fact.damaged', n(m.number))
      add('admin.fact.lost', Number(m.lost) > 0 ? n(m.lost) : t('admin.fact.lostNone'))
      add('admin.fact.found', word(FOUND_BY, m.found_by))
      add('admin.fact.files', list(m.files).join(', '))
      break
    case 'backup_damaged':
      add('admin.fact.renewed', n(m.number))
      add('admin.fact.files', list(m.files).join(', '))
      break
    case 'backup_failed':
      add('admin.fact.reason', m.reason === 'overdue' ? t('admin.fact.overdue', { n: n(m.days) }) : backupReasonText(String(m.reason ?? ''), t))
      break
    case 'disk_space':
      add('admin.fact.where', word(PLACE, m.place))
      add('admin.fact.room', t('admin.fact.freeOf', { free: formatBytes(Number(m.free_bytes) || 0, 1), total: formatBytes(Number(m.total_bytes) || 0, 1) }))
      break
    case 'component_down':
      add('admin.fact.parts', list(m.components).map((id) => (PARTS[id] ? t(PARTS[id].name) : id)).join(', '))
      break
    case 'audit_log_not_intact':
      add('admin.fact.reason', auditReasonText(String(m.reason ?? ''), t))
      if (m.entry) add('admin.audit.number', String(m.entry))
      break
  }
  return facts
}

/** What to do about it, for the kinds where that is not obvious. */
export function alertAdvice(category: string, t: Translate): string {
  const key = `admin.advice.${category}`
  return key in english ? t(key as TranslationKey) : ''
}
