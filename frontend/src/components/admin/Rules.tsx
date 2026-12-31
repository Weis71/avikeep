import { useEffect, useMemo, useState, type ReactNode } from 'react'
import { companyApi, type CompanyAnswer, type Policy } from '../../api'
import { useAuth } from '../../context/AuthContext'
import { useLanguage } from '../../context/LanguageContext'
import { useToast } from '../../context/ToastContext'
import type { TranslationKey } from '../../i18n'
import { useAnswer } from '../../hooks/useAnswer'
import { adminErrorText } from '../../utils/adminError'
import { refusalOf } from '../../utils/refusal'
import SettingsCard from '../settings/SettingsCard'
import { Button, Input, Notice, Select, Switch, Textarea } from '../ui'
import { AdminPage, Missing, SizeField } from './kit'
import { BOUNDS, formOf, networks, policyOf, type Counted, type PolicyForm } from './policyForm'

/** The company's rules: they hold for everybody on the server, from the moment
 *  they are saved. */
export default function Rules() {
  const { t } = useLanguage()
  const { data, error, busy, reload, set } = useAnswer('company', companyApi.get)
  return (
    <AdminPage title={t('admin.rules')} description={t('admin.rules.about')} testId="admin-rules-page">
      {data ? <Form key={JSON.stringify(data.company.policy)} answer={data} onSaved={set} /> : <Missing error={error} onRetry={reload} busy={busy} />}
    </AdminPage>
  )
}

function Form({ answer: { company: { policy }, your_address }, onSaved }: { answer: CompanyAnswer; onSaved: (now: CompanyAnswer) => void }) {
  const { t } = useLanguage()
  const { can, refreshUser } = useAuth()
  const { showToast } = useToast()
  const may = can('policies.manage')
  const [form, setForm] = useState(() => formOf(policy))
  const [wrong, setWrong] = useState<Partial<Record<keyof Policy, string>>>({})
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const start = useMemo(() => formOf(policy), [policy])
  const changed = JSON.stringify(form) !== JSON.stringify(start)
  useEffect(() => {
    if (!changed) return
    const ask = (e: BeforeUnloadEvent) => e.preventDefault()
    window.addEventListener('beforeunload', ask)
    return () => window.removeEventListener('beforeunload', ask)
  }, [changed])

  const put = (change: Partial<PolicyForm>) => {
    setForm((was) => ({ ...was, ...change }))
    setError('')
    setWrong((was) => Object.fromEntries(Object.entries(was).filter(([field]) => !(field in change))))
  }
  const save = async () => {
    const typed = policyOf(form, policy)
    if ('wrong' in typed) {
      setWrong(Object.fromEntries(typed.wrong.map((field) => [field, field in BOUNDS
        ? t('admin.rule.range', { least: BOUNDS[field as Counted][0], most: BOUNDS[field as Counted][1] }) : t('admin.rule.size')])))
      document.getElementById(`rule-${typed.wrong[0]}`)?.focus()
      return
    }
    setBusy(true)
    try {
      onSaved((await companyApi.setPolicy(typed.policy)).data)
      showToast(t('admin.rules.saved'))
      void refreshUser() // some of them say what this page itself shows
    } catch (err) {
      const { code, data } = refusalOf(err)
      if (code === 'POLICY_INVALID' && data.field === 'ip_allowlist') setWrong({ ip_allowlist: t('admin.rule.network') })
      else if (code === 'WOULD_LOCK_YOU_OUT') setWrong({ ip_allowlist: t('admin.rule.lockedOut', { address: String(data.your_address) }) })
      else setError(adminErrorText(err, t))
    } finally {
      setBusy(false)
    }
  }

  const toggle = (field: 'require_2fa' | 'link_password_required' | 'third_party_ai' | 'admins_open_personal', title: TranslationKey, hint: TranslationKey) => (
    <Rule title={t(title)} hint={t(hint)} htmlFor={`rule-${field}`}>
      <Switch id={`rule-${field}`} label={t(title)} checked={form[field]} disabled={!may} onChange={(on) => put({ [field]: on })} />
    </Rule>
  )
  const number = (field: Counted, title: TranslationKey, hint: TranslationKey, noLimit = false) => (
    <Rule title={t(title)} hint={t(hint)} htmlFor={`rule-${field}`}>
      <Input
        id={`rule-${field}`} aria-label={t(title)} value={form[field]} inputMode="numeric" autoComplete="off" maxLength={6} disabled={!may} error={wrong[field]}
        placeholder={noLimit ? t('admin.noLimit') : undefined} onChange={(e) => put({ [field]: e.target.value })} containerClassName="w-32"
      />
    </Rule>
  )
  const mine = networks(form.ip_allowlist)

  return (
    <div className="space-y-5">
      {!may && <Notice>{t('admin.rules.readOnly')}</Notice>}
      <SettingsCard title={t('admin.rules.signIn')}>
        <Rows>
          {toggle('require_2fa', 'admin.rule.twoFactor', 'admin.rule.twoFactorHint')}
          {number('session_idle_minutes', 'admin.rule.idle', 'admin.rule.idleHint', true)}
          <div className="py-4 first:pt-0 last:pb-0">
            <Textarea
              id="rule-ip_allowlist" label={t('admin.rule.networks')} hint={t('admin.rule.networksHint')} error={wrong.ip_allowlist} rows={Math.min(8, Math.max(3, mine.length + 1))}
              value={form.ip_allowlist} placeholder={t('admin.rule.everywhere')} spellCheck={false} disabled={!may} onChange={(e) => put({ ip_allowlist: e.target.value })} className="font-mono"
            />
            {may && (
              <p className="mt-2 flex flex-wrap items-center gap-2 text-xs text-content-tertiary">
                {t('admin.rule.yourAddress', { address: your_address })}
                {!mine.includes(your_address) && <Button size="sm" onClick={() => put({ ip_allowlist: [...mine, your_address].join('\n') })}>{t('admin.rule.addMine')}</Button>}
              </p>
            )}
          </div>
        </Rows>
      </SettingsCard>

      <SettingsCard title={t('admin.rules.sharing')}>
        <Rows>
          <Rule title={t('admin.rule.links')} hint={t('admin.rule.linksHint')} htmlFor="rule-public_links">
            <Select
              id="rule-public_links" aria-label={t('admin.rule.links')} value={form.public_links} disabled={!may} containerClassName="w-56"
              onChange={(e) => put({ public_links: e.target.value as Policy['public_links'] })}
              options={[{ value: 'allowed', label: t('admin.rule.links.allowed') }, { value: 'approval', label: t('admin.rule.links.approval') }, { value: 'disabled', label: t('admin.rule.links.disabled') }]}
            />
          </Rule>
          {number('link_max_days', 'admin.rule.linkDays', 'admin.rule.linkDaysHint', true)}
          {toggle('link_password_required', 'admin.rule.linkPassword', 'admin.rule.linkPasswordHint')}
        </Rows>
      </SettingsCard>

      <SettingsCard title={t('admin.rules.privacy')}>
        <Rows>
          {toggle('admins_open_personal', 'admin.rule.openPersonal', 'admin.rule.openPersonalHint')}
          {toggle('third_party_ai', 'admin.rule.ai', 'admin.rule.aiHint')}
          <Rule title={t('admin.rule.creators')} hint={t('admin.rule.creatorsHint')} htmlFor="rule-confidential_creators">
            <Select
              id="rule-confidential_creators" aria-label={t('admin.rule.creators')} value={form.confidential_creators} disabled={!may} containerClassName="w-56"
              onChange={(e) => put({ confidential_creators: e.target.value as Policy['confidential_creators'] })}
              options={[{ value: 'everyone', label: t('admin.rule.creators.everyone') }, { value: 'administrators', label: t('admin.rule.creators.admins') }]}
            />
          </Rule>
        </Rows>
      </SettingsCard>

      <SettingsCard title={t('admin.rules.storage')}>
        <Rows>
          <Rule title={t('admin.rule.quota')} hint={t('admin.rule.quotaHint')} htmlFor="rule-default_quota_bytes">
            <div className="w-44"><SizeField id="rule-default_quota_bytes" ariaLabel={t('admin.rule.quota')} value={form.default_quota_bytes} disabled={!may} error={wrong.default_quota_bytes} onChange={(v) => put({ default_quota_bytes: v })} /></div>
          </Rule>
          <Rule title={t('admin.rule.confidentialQuota')} hint={t('admin.rule.confidentialQuotaHint')} htmlFor="rule-confidential_quota_bytes">
            <div className="w-44"><SizeField id="rule-confidential_quota_bytes" ariaLabel={t('admin.rule.confidentialQuota')} value={form.confidential_quota_bytes} disabled={!may} error={wrong.confidential_quota_bytes} onChange={(v) => put({ confidential_quota_bytes: v })} /></div>
          </Rule>
          {number('trash_days', 'admin.rule.trash', 'admin.rule.trashHint')}
          {number('versions_kept', 'admin.rule.versions', 'admin.rule.versionsHint')}
          {number('audit_keep_days', 'admin.rule.audit', 'admin.rule.auditHint', true)}
        </Rows>
      </SettingsCard>

      {may && (changed || error) && (
        <div className="sticky bottom-4 z-10 flex flex-wrap items-center justify-end gap-3 rounded-xl border border-line-strong bg-surface-elevated px-5 py-3 [box-shadow:var(--surface-highlight),var(--shadow-lg)]">
          <p role={error ? 'alert' : undefined} className={`mr-auto text-sm ${error ? 'text-danger' : 'text-content-secondary'}`}>{error || t('admin.rules.unsaved')}</p>
          <Button onClick={() => { setForm(start); setWrong({}); setError('') }} disabled={busy}>{t('admin.discard')}</Button>
          <Button id="save-rules" variant="primary" onClick={() => void save()} loading={busy}>{t('common.save')}</Button>
        </div>
      )}
    </div>
  )
}

const Rows = ({ children }: { children: ReactNode }) => <div className="divide-y divide-[var(--border-subtle)]">{children}</div>

/** A rule: what it says, and beside it what it is set to. */
function Rule({ title, hint, htmlFor, children }: { title: string; hint: string; htmlFor: string; children: ReactNode }) {
  return (
    <div className="flex flex-wrap items-start justify-between gap-x-8 gap-y-3 py-4 first:pt-0 last:pb-0">
      <div className="min-w-[15rem] max-w-[60ch] flex-1">
        <label htmlFor={htmlFor} className="text-sm font-medium text-content">{title}</label>
        <p className="mt-0.5 text-sm leading-relaxed text-content-tertiary">{hint}</p>
      </div>
      <div className="shrink-0">{children}</div>
    </div>
  )
}
