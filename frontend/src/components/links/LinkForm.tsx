import { useState, type FormEvent, type ReactNode } from 'react'
import { Dices } from 'lucide-react'
import type { LinkSettings, PublicLink } from '../../api'
import { useAuth } from '../../context/AuthContext'
import { useLanguage } from '../../context/LanguageContext'
import { fileErrorText } from '../../utils/fileError'
import { generatePassword } from '../../utils/passwordGen'
import { Button, IconButton, Input, Notice, Switch } from '../ui'

const DAY = 24 * 60 * 60 * 1000
const DOWNLOADS_MOST = 1_000_000
const PASSWORD_LEAST = 8

/** A day as a date field writes it, in the time of this device. */
const dayOf = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`

/**
 * What a public link allows. The company's rules are shown as they are: what
 * they ask for cannot be switched off here, and the server checks it again.
 */
export default function LinkForm({ link, onSave, onCancel }: {
  /** The one to change; without it a new one is made. */
  link?: PublicLink
  onSave: (settings: LinkSettings) => Promise<void>
  onCancel: () => void
}) {
  const { t } = useLanguage()
  const { me, can } = useAuth()
  const rules = me!.company
  const since = link ? new Date(link.created_at).getTime() : Date.now()
  const longest = rules.link_max_days ? since + rules.link_max_days * DAY : null
  const usual = Math.min(Date.now() + 30 * DAY, longest ?? Infinity)

  const [label, setLabel] = useState(link?.label ?? '')
  const [download, setDownload] = useState(link?.may_download ?? true)
  const [locked, setLocked] = useState(link?.has_password || rules.link_password_required)
  const [password, setPassword] = useState('')
  const [ends, setEnds] = useState(link ? !!link.expires_at || !!longest : true)
  const [day, setDay] = useState(dayOf(new Date(link?.expires_at ?? usual)))
  const [counted, setCounted] = useState(!!link?.max_downloads)
  const [most, setMost] = useState(String(link?.max_downloads ?? 10))
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)

  const keeps = !!link?.has_password // an empty field leaves the password as it is
  const needsWord = locked && !keeps
  const waits = rules.public_links === 'approval' && !can('links.manage')

  const submit = async (e: FormEvent) => {
    e.preventDefault()
    let expires: string | null = null
    if (ends) {
      const [y, m, d] = day.split('-').map(Number)
      const end = Math.min(new Date(y, (m || 1) - 1, d || 1, 23, 59, 59).getTime(), longest ?? Infinity)
      // The day that was there is left as it is, to the minute.
      expires = link?.expires_at && dayOf(new Date(link.expires_at)) === day ? link.expires_at : Number.isFinite(end) ? new Date(end).toISOString() : null
      if (!expires || new Date(expires).getTime() <= Date.now()) { setError(t('share.form.dayPast')); return }
    }
    if (locked && (password ? password.length < PASSWORD_LEAST : needsWord)) { setError(t('share.err.passwordShort')); return }
    const times = Math.floor(Number(most))
    if (download && counted && !(times >= 1 && times <= DOWNLOADS_MOST)) { setError(t('share.form.countWrong')); return }
    setBusy(true)
    setError('')
    try {
      await onSave({
        label: label.trim(),
        may_download: download,
        password: locked ? password || (keeps ? null : '') : '',
        expires_at: expires,
        max_downloads: download && counted ? times : null,
      })
    } catch (err) {
      setError(fileErrorText(err, t))
      setBusy(false)
    }
  }

  return (
    <form onSubmit={submit} className="space-y-4">
      {waits && <Notice>{t('share.form.waits')}</Notice>}
      <Input label={t('share.form.label')} hint={t('share.form.labelHint')} value={label} maxLength={100} onChange={(e) => setLabel(e.target.value)} />
      <Choice id="link-download" title={t('share.form.download')} hint={t(download ? 'share.form.downloadOn' : 'share.form.downloadOff')} on={download} onChange={setDownload} />
      <Choice id="link-password" title={t('share.form.password')} hint={rules.link_password_required ? t('share.form.passwordRule') : t('share.form.passwordHint')} on={locked} onChange={setLocked} fixed={rules.link_password_required}>
        <Input
          aria-label={t('share.form.password')}
          autoComplete="off"
          spellCheck={false}
          value={password}
          maxLength={200}
          placeholder={keeps ? t('share.form.passwordKept') : ''}
          onChange={(e) => setPassword(e.target.value)}
          trailingSlot={(
            <IconButton size="sm" label={t('share.form.passwordMake')} onClick={() => setPassword(generatePassword({ length: 16, upper: true, lower: true, digits: true, symbols: false }))}>
              <Dices className="h-4 w-4" />
            </IconButton>
          )}
        />
      </Choice>
      <Choice id="link-ends" title={t('share.form.ends')} hint={rules.link_max_days ? t('share.form.endsRule', { days: rules.link_max_days }) : t('share.form.endsHint')} on={ends} onChange={setEnds} fixed={!!longest}>
        <Input type="date" aria-label={t('share.form.ends')} value={day} min={dayOf(new Date())} max={longest ? dayOf(new Date(longest)) : undefined} onChange={(e) => setDay(e.target.value)} containerClassName="max-w-[12rem]" />
      </Choice>
      {download && (
        <Choice id="link-count" title={t('share.form.count')} hint={t('share.form.countHint')} on={counted} onChange={setCounted}>
          <Input type="number" inputMode="numeric" aria-label={t('share.form.count')} value={most} min={1} max={DOWNLOADS_MOST} onChange={(e) => setMost(e.target.value)} containerClassName="max-w-[12rem]" />
        </Choice>
      )}
      {error && <p role="alert" className="text-sm text-danger">{error}</p>}
      <div className="flex justify-end gap-2">
        <Button onClick={onCancel}>{t('common.cancel')}</Button>
        <Button type="submit" variant="primary" loading={busy}>{t(link ? 'common.save' : 'share.form.create')}</Button>
      </div>
    </form>
  )
}

function Choice({ id, title, hint, on, onChange, fixed, children }: {
  id: string
  title: string
  hint: string
  on: boolean
  onChange: (on: boolean) => void
  /** The company's rules decide. */
  fixed?: boolean
  /** What there is to say when it is on. */
  children?: ReactNode
}) {
  return (
    <div>
      <div className="flex items-start gap-3">
        <span className="min-w-0 flex-1">
          <label htmlFor={id} className="block text-sm font-medium text-content">{title}</label>
          <span className="block text-xs text-content-tertiary">{hint}</span>
        </span>
        <Switch id={id} size="sm" label={title} checked={on} onChange={onChange} disabled={fixed} />
      </div>
      {on && children && <div className="pt-2">{children}</div>}
    </div>
  )
}
