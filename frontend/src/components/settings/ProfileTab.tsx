import { useEffect, useRef, useState, type FormEvent } from 'react'
import { Camera, Check, Copy, History, Mail, Trash2, User as UserIcon } from 'lucide-react'
import { authApi, type EmailChange, type SignInEntry } from '../../api'
import { useAuth } from '../../context/AuthContext'
import { useLanguage } from '../../context/LanguageContext'
import { useFormat } from '../../context/PreferencesContext'
import { useToast } from '../../context/ToastContext'
import type { TranslationKey } from '../../i18n'
import { accountErrorText } from '../../utils/accountError'
import { emailChangeErrorText } from '../../utils/emailChange'
import { avatarPicture } from '../../utils/picture'
import { refusalOf } from '../../utils/refusal'
import { roleText } from '../../utils/roles'
import Avatar from '../Avatar'
import { Badge, Button, IconButton, Input, SkeletonRow } from '../ui'
import EmailChangePanel from './EmailChangePanel'
import SettingsCard from './SettingsCard'
import SignInList from './SignInList'

/** Settings → Profile: who somebody is on this server. */
export default function ProfileTab() {
  const { me, user, refreshUser } = useAuth()
  const { t } = useLanguage()
  const fmt = useFormat()
  const { showToast } = useToast()

  const [name, setName] = useState(user?.full_name ?? '')
  const [email, setEmail] = useState('')
  const [busy, setBusy] = useState<'' | 'name' | 'email' | 'picture'>('')
  // A new address waits here for its code; user.email stays what it is until
  // then. The note says how the last request about the address went.
  const [change, setChange] = useState<EmailChange | null>(null)
  const [asked, setAsked] = useState(false)
  const [note, setNote] = useState<{ text: string; ok: boolean } | null>(null)
  const [signIns, setSignIns] = useState<SignInEntry[] | null>(null)
  const [copied, setCopied] = useState(false)
  const picker = useRef<HTMLInputElement>(null)

  useEffect(() => { setName(user?.full_name ?? '') }, [user?.full_name])
  useEffect(() => {
    let here = true
    authApi.getEmailChange()
      .then(({ data }) => { if (here) setChange((now) => now ?? data.email_change) })
      .catch(() => { /* a change that waits shows up on the next visit */ })
    authApi.signIns(5)
      .then(({ data }) => { if (here) setSignIns(data.history) })
      .catch(() => { if (here) setSignIns([]) })
    return () => { here = false }
  }, [])

  if (!me || !user) return null

  const run = async (what: typeof busy, action: () => Promise<void>, failed: (err: unknown) => void) => {
    if (busy) return
    setBusy(what)
    try {
      await action()
    } catch (err) {
      failed(err)
    } finally {
      setBusy('')
    }
  }
  const say = (err: unknown) => showToast(accountErrorText(err, t), 'error')

  const saveName = (e: FormEvent) => {
    e.preventDefault()
    void run('name', async () => {
      await authApi.setName(name.trim())
      await refreshUser()
      showToast(t('account.profile.saved'))
    }, say)
  }

  const startChange = (e: FormEvent) => {
    e.preventDefault()
    setNote(null)
    void run('email', async () => {
      const { data } = await authApi.startEmailChange(email.trim())
      setChange(data.email_change)
      setAsked(true)
      setEmail('')
    }, (err) => { if (refusalOf(err).code !== 'REAUTH_CANCELLED') setNote({ text: emailChangeErrorText(err, t), ok: false }) })
  }

  const choosePicture = (file: File | undefined) => {
    if (!file) return
    void run('picture', async () => {
      const picture = await avatarPicture(file).catch(() => null)
      if (!picture) {
        showToast(t('account.err.badPicture'), 'error')
        return
      }
      await authApi.setAvatar(picture)
      await refreshUser()
      showToast(t('account.profile.photoSaved'))
    }, say)
  }
  const removePicture = () => run('picture', async () => {
    await authApi.removeAvatar()
    await refreshUser()
    showToast(t('profile.photoRemoved'))
  }, say)

  const copyId = () => {
    navigator.clipboard.writeText(user.id).then(() => {
      setCopied(true)
      setTimeout(() => setCopied(false), 2000)
    }).catch(() => { /* the browser refused: the text can be selected */ })
  }

  const facts: { label: TranslationKey; value: string; mono?: boolean; action?: JSX.Element }[] = [
    { label: 'profile.role', value: roleText(user.role, t) },
    { label: 'profile.memberSince', value: fmt.date(user.created_at) },
    {
      label: 'profile.accountId', value: user.id, mono: true,
      action: <IconButton size="sm" label={t('profile.copyId')} onClick={copyId}>{copied ? <Check className="h-4 w-4 text-success" /> : <Copy className="h-4 w-4" />}</IconButton>,
    },
  ]

  return (
    <div className="space-y-5">
      <SettingsCard icon={UserIcon} title={t('settingsNav.profile')} badge={me.company.name && <Badge>{me.company.name}</Badge>}>
        <div className="flex flex-wrap items-center gap-4">
          <Avatar name={user.full_name} src={user.avatar} size="lg" />
          <div className="min-w-0 flex-1">
            <p className="truncate text-lg font-medium text-content">{user.full_name}</p>
            <p className="truncate text-sm text-content-secondary">{user.email}</p>
            <div className="mt-2.5 flex flex-wrap gap-2">
              <Button size="sm" onClick={() => picker.current?.click()} loading={busy === 'picture'} disabled={!!busy} leadingIcon={<Camera className="h-3.5 w-3.5" />}>
                {t('profile.uploadPhoto')}
              </Button>
              {user.avatar && (
                <Button size="sm" variant="ghost" onClick={() => void removePicture()} disabled={!!busy} leadingIcon={<Trash2 className="h-3.5 w-3.5" />}>
                  {t('profile.removePhoto')}
                </Button>
              )}
              <input
                ref={picker} type="file" accept="image/*" className="hidden" aria-label={t('profile.uploadPhoto')}
                onChange={(e) => { choosePicture(e.target.files?.[0]); e.target.value = '' }}
              />
            </div>
          </div>
        </div>

        <dl className="mt-6 grid gap-x-6 gap-y-3 border-t border-line-subtle pt-5 sm:grid-cols-2">
          {facts.map(({ label, value, mono, action }) => (
            <div key={label} className="flex min-w-0 items-center gap-2">
              <div className="min-w-0">
                <dt className="text-xs text-content-tertiary">{t(label)}</dt>
                <dd className={`truncate text-sm text-content ${mono ? 'font-mono text-xs' : ''}`}>{value}</dd>
              </div>
              {action}
            </div>
          ))}
        </dl>

        <form onSubmit={saveName} className="mt-6 flex max-w-md flex-wrap items-end gap-2 border-t border-line-subtle pt-5">
          <Input
            id="profile-name" containerClassName="min-w-[200px] flex-1" label={t('profile.fullName')} autoComplete="name" maxLength={100}
            value={name} onChange={(e) => setName(e.target.value)}
          />
          <Button type="submit" loading={busy === 'name'} disabled={!!busy || !name.trim() || name.trim() === user.full_name}>{t('common.save')}</Button>
        </form>
      </SettingsCard>

      <SettingsCard icon={Mail} title={t('profile.emailAddress')} description={user.email}>
        {change ? (
          <EmailChangePanel
            change={change}
            currentEmail={user.email}
            focusCode={asked}
            onChange={setChange}
            onOver={(key, type) => {
              setNote({ text: t(key), ok: type === 'success' })
              if (key === 'emailChange.done') void refreshUser()
            }}
            explain={(err) => emailChangeErrorText(err, t)}
          />
        ) : (
          <form onSubmit={startChange} className="flex max-w-md flex-wrap items-end gap-2" data-testid="email-change">
            <Input
              id="profile-email" containerClassName="min-w-[200px] flex-1" label={t('emailChange.newAddress')} type="email" autoComplete="email"
              value={email} onChange={(e) => setEmail(e.target.value)}
            />
            <Button type="submit" loading={busy === 'email'} disabled={!!busy || !email.trim()}>{t('emailChange.start')}</Button>
          </form>
        )}
        {note && <p role={note.ok ? 'status' : 'alert'} className={`mt-3 text-sm ${note.ok ? 'text-success' : 'text-danger'}`}>{note.text}</p>}
      </SettingsCard>

      <SettingsCard icon={History} title={t('profile.recentActivity')}>
        {!signIns ? <SkeletonRow count={3} />
          : signIns.length ? <SignInList entries={signIns} />
            : <p className="text-sm text-content-tertiary">{t('profile.noActivity')}</p>}
      </SettingsCard>
    </div>
  )
}
