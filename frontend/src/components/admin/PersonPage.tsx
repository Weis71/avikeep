import { useEffect, useState, type ReactNode } from 'react'
import { Ban, FolderOpen, KeyRound, LogOut, MoreHorizontal, Pencil, PlayCircle, ShieldOff, Trash2, UserCog } from 'lucide-react'
import { Link, useNavigate, useParams } from 'react-router-dom'
import { adminPeopleApi, peopleApi, type Group, type PersonDetails, type Role, type SignInEntry } from '../../api'
import { useAuth } from '../../context/AuthContext'
import { useLanguage } from '../../context/LanguageContext'
import { useFormat } from '../../context/PreferencesContext'
import { useToast } from '../../context/ToastContext'
import { useAnswer } from '../../hooks/useAnswer'
import { adminErrorText } from '../../utils/adminError'
import { deviceText, whereText } from '../../utils/device'
import { looksLikeEmail } from '../../utils/email'
import { formatBytes } from '../../utils/format'
import { firstPassword, newPassword } from '../../utils/password'
import { ADMIN, auditPath } from '../../utils/places'
import { roleText } from '../../utils/roles'
import Avatar from '../Avatar'
import PeoplePicker from '../PeoplePicker'
import SettingsCard, { SettingsRow } from '../settings/SettingsCard'
import SignInList from '../settings/SignInList'
import { Badge, Button, Chip, Dropdown, IconButton, Input, Notice, Select, Textarea, type DropdownItem } from '../ui'
import { RoleField } from './AddPerson'
import HandOver from './HandOver'
import { AdminPage, Doing, Facts, Missing, SizeField, bytesOf, sizeOf, useWindow } from './kit'
import OpenFiles from './OpenFiles'
import { reloadOverview } from './overviewStore'
import { PersonBadges, usedOf } from './People'

type What = 'open' | 'change' | 'role' | 'suspend' | 'reactivate' | 'sign-out' | 'password' | 'two-factor' | 'delete'

/** Everything about one account that an administrator may know, and what they
 *  may do with it. */
export default function PersonPage() {
  const { id = '' } = useParams()
  const { t } = useLanguage()
  const answer = useAnswer(id, () => adminPeopleApi.get(id))
  const back = <Link to={ADMIN.people} className="transition-colors hover:text-content">{t('admin.people')}</Link>
  if (!answer.data) {
    return <AdminPage title={t('admin.person')} back={back} testId="admin-person-page"><Missing error={answer.error} onRetry={answer.reload} busy={answer.busy} /></AdminPage>
  }
  return <Person details={answer.data} back={back} onChanged={answer.set} reload={answer.reload} />
}

function Person({ details, back, onChanged, reload }: { details: PersonDetails; back: ReactNode; onChanged: (now: PersonDetails) => void; reload: () => Promise<void> }) {
  const { t } = useLanguage()
  const fmt = useFormat()
  const { me, can } = useAuth()
  const doing = useWindow<What>()
  const { person: p, confidential } = details
  const itsMe = p.id === me!.user.id
  const mayOpen = can('files.open') && !itsMe
  const items: DropdownItem[] = p.may_manage ? [
    { id: 'change', label: t('admin.do.change'), icon: <Pencil />, onSelect: () => doing.show('change') },
    { id: 'role', label: t('admin.do.role'), icon: <UserCog />, onSelect: () => doing.show('role'), disabled: me!.user.role !== 'owner' },
    { id: 'password', label: t('admin.do.password'), icon: <KeyRound />, onSelect: () => doing.show('password'), separatorBefore: true },
    { id: 'two-factor', label: t('admin.do.twoFactor'), icon: <ShieldOff />, onSelect: () => doing.show('two-factor'), disabled: !p.two_factor && details.passkeys === 0 },
    { id: 'sign-out', label: t('admin.do.signOut'), icon: <LogOut />, onSelect: () => doing.show('sign-out'), disabled: details.open_sessions.length === 0 },
    p.status === 'active'
      ? { id: 'suspend', label: t('admin.do.suspend'), icon: <Ban />, onSelect: () => doing.show('suspend'), separatorBefore: true }
      : { id: 'reactivate', label: t('admin.do.reactivate'), icon: <PlayCircle />, onSelect: () => doing.show('reactivate'), separatorBefore: true },
    { id: 'delete', label: t('admin.do.delete'), icon: <Trash2 />, onSelect: () => doing.show('delete'), destructive: true },
  ] : itsMe && p.role === 'owner' ? [
    { id: 'role', label: t('admin.do.role'), icon: <UserCog />, onSelect: () => doing.show('role') },
  ] : []

  return (
    <AdminPage
      back={back}
      testId="admin-person-page"
      title={<span className="flex min-w-0 items-center gap-3"><Avatar name={p.name} src={p.avatar} size="md" /><span className="truncate">{p.name}</span></span>}
      description={<span className="flex flex-wrap items-center gap-x-2 gap-y-1"><span className="break-all">{p.email}</span><Badge>{roleText(p.role, t)}</Badge><PersonBadges person={p} /></span>}
      actions={(
        <>
          {mayOpen && (
            <Button
              id="open-files" leadingIcon={<FolderOpen className="h-4 w-4" />} disabled={!me!.company.admins_open_personal}
              title={me!.company.admins_open_personal ? undefined : t('files.err.personalClosed')} onClick={() => doing.show('open')}
            >
              {t('admin.open')}
            </Button>
          )}
          {items.length > 0 && (
            <Dropdown
              label={t('admin.actions')} items={items}
              trigger={(props) => <Button {...props} id="person-actions" trailingIcon={<MoreHorizontal className="h-4 w-4" />}>{t('admin.actions')}</Button>}
            />
          )}
        </>
      )}
    >
      {p.status === 'suspended' && <Notice tone="warning">{p.status_reason ? t('admin.person.suspendedFor', { reason: p.status_reason }) : t('admin.person.suspended')}</Notice>}
      {p.must_change_password && p.password_expires_at && new Date(p.password_expires_at) < new Date() && <Notice tone="warning">{t('admin.person.passwordOver')}</Notice>}
      {p.key_locked && <Notice>{t('admin.person.keyLocked')}</Notice>}
      {confidential.only_member > 0 && <Notice tone="warning">{t('admin.person.onlyMember', { n: confidential.only_member })}</Notice>}
      {confidential.only_manager > 0 && <Notice>{t('admin.person.onlyManager', { n: confidential.only_manager })}</Notice>}

      <div className="grid items-start gap-5 lg:grid-cols-2">
        <div className="space-y-5">
          <SettingsCard title={t('admin.person.account')} testId="person-account">
            <Facts
              facts={[
                [t('admin.person.since'), fmt.date(p.created_at)],
                [t('admin.lastSeen'), p.last_seen ? fmt.relative(p.last_seen) : t('admin.never')],
                [t('admin.person.password'), !p.must_change_password ? t('admin.person.ownPassword') : p.password_expires_at ? t('admin.person.firstUntil', { date: fmt.dateTime(p.password_expires_at) }) : t('admin.firstPassword')],
                [t('admin.person.twoFactor'), t(p.two_factor ? 'admin.on' : 'admin.off')],
                [t('admin.person.recoveryKey'), t(p.recovery_key ? 'admin.person.has' : 'admin.person.hasNone')],
                [t('admin.person.passkeys'), details.passkeys],
                [t('admin.storage'), usedOf(p.used_bytes, p.quota_bytes, t('admin.noLimit'))],
                [t('admin.person.speed'), p.download_limit === null ? t('admin.noLimit') : `${formatBytes(p.download_limit, 1)}/s`],
              ]}
            />
            {can('audit.view') && (
              <p className="mt-5 flex flex-wrap gap-x-5 gap-y-2 text-sm">
                <Link to={auditPath({ actor: p.id })} className="font-medium text-content underline underline-offset-4">{t('admin.person.did')}</Link>
                <Link to={auditPath({ about: p.id })} className="font-medium text-content underline underline-offset-4">{t('admin.person.happened')}</Link>
              </p>
            )}
          </SettingsCard>
          <InGroups details={details} reload={reload} />
          <Sessions details={details} reload={reload} />
        </div>
        <SignIns id={p.id} />
      </div>

      {doing.about && <Do key={doing.key} what={doing.about} open={doing.open} onClose={doing.hide} details={details} onChanged={onChanged} reload={reload} />}
    </AdminPage>
  )
}

// ── What can be done ────────────────────────────────────────────────────────

interface DoProps { open: boolean; onClose: () => void; details: PersonDetails; onChanged: (now: PersonDetails) => void; reload: () => Promise<void> }

function Do({ what, ...props }: DoProps & { what: What }) {
  const { t } = useLanguage()
  const { showToast } = useToast()
  const { open, onClose, details: { person: p, space_id }, reload } = props
  const name = p.name
  /** Runs something that has no answer, and looks again. */
  const act = (does: () => Promise<unknown>, said: string) => async () => {
    await does()
    showToast(said)
    void reloadOverview()
    await reload()
  }
  switch (what) {
    case 'open': return <OpenFiles open={open} onClose={onClose} space={space_id} name={name} personal />
    case 'change': return <Change {...props} />
    case 'role': return <ChangeRole {...props} act={act} />
    case 'suspend': return <Suspend {...props} act={act} />
    case 'reactivate': return (
      <Doing
        open={open} onClose={onClose} title={t('admin.reactivate.title', { name })} description={t('admin.reactivate.text')} confirm={t('admin.do.reactivate')}
        run={act(() => adminPeopleApi.reactivate(p.id), t('admin.reactivate.done', { name }))}
      />
    )
    case 'sign-out': return (
      <Doing
        open={open} onClose={onClose} title={t('admin.signOut.title', { name })} description={t('admin.signOut.text')} confirm={t('admin.do.signOut')}
        run={act(() => adminPeopleApi.signOut(p.id), t('admin.signOut.done', { name }))}
      />
    )
    case 'password': return <RenewPassword {...props} />
    case 'two-factor': return (
      <Doing
        open={open} onClose={onClose} title={t('admin.twoFactor.title', { name })} description={t('admin.twoFactor.text', { name })} confirm={t('admin.twoFactor.confirm')} danger
        run={act(() => adminPeopleApi.removeTwoFactor(p.id), t('admin.twoFactor.done', { name }))}
      />
    )
    case 'delete': return <Delete {...props} />
  }
}

type Act = (does: () => Promise<unknown>, said: string) => () => Promise<void>

function Change({ open, onClose, details: { person: p }, onChanged }: DoProps) {
  const { t } = useLanguage()
  const { showToast } = useToast()
  const [name, setName] = useState(p.name)
  const [email, setEmail] = useState(p.email)
  const [quota, setQuota] = useState(sizeOf(p.quota_bytes))
  const [speed, setSpeed] = useState(sizeOf(p.download_limit))
  const [most, rate] = [bytesOf(quota), bytesOf(speed)]
  const save = async () => {
    // Only what was changed: rounding "1.23 GB" is no change.
    const { data } = await adminPeopleApi.change(p.id, {
      ...(name.trim() !== p.name && { name: name.trim() }),
      ...(email.trim() !== p.email && { email: email.trim() }),
      ...(most !== bytesOf(sizeOf(p.quota_bytes)) && { quota_bytes: most }),
      ...(rate !== bytesOf(sizeOf(p.download_limit)) && { download_limit: rate }),
    })
    onChanged(data)
    showToast(t('admin.saved'))
  }
  return (
    <Doing
      open={open} onClose={onClose} title={t('admin.change.title', { name: p.name })} confirm={t('common.save')} run={save}
      ready={!!name.trim() && looksLikeEmail(email) && most !== undefined && rate !== undefined && (rate === null || rate >= 1024)}
    >
      <Input id="person-name" label={t('admin.name')} value={name} maxLength={100} autoComplete="off" onChange={(e) => setName(e.target.value)} />
      <Input id="person-email" type="email" label={t('admin.email')} hint={t('admin.change.emailHint')} value={email} maxLength={254} autoComplete="off" spellCheck={false} onChange={(e) => setEmail(e.target.value)} />
      <SizeField id="person-quota" label={t('admin.limit.most')} hint={t('admin.limit.mostHint')} value={quota} onChange={setQuota} />
      <SizeField id="person-speed" label={t('admin.person.speed')} hint={t('admin.limit.speedHint')} value={speed} onChange={setSpeed} perSecond />
    </Doing>
  )
}

function ChangeRole({ open, onClose, details: { person: p }, act }: DoProps & { act: Act }) {
  const { t } = useLanguage()
  const { user, refreshUser } = useAuth()
  const navigate = useNavigate()
  const [role, setRole] = useState<Role>(p.role)
  const itsMe = p.id === user!.id
  const run = async () => {
    const save = () => adminPeopleApi.setRole(p.id, role)
    if (!itsMe) return act(save, t('admin.role.done', { name: p.name, role: roleText(role, t) }))()
    await save()
    const now = await refreshUser() // a member has no Administration any more
    if (!now?.permissions.includes('people.view')) navigate('/')
  }
  return (
    <Doing
      open={open} onClose={onClose} title={t('admin.role.title', { name: p.name })} confirm={t('common.save')} danger={itsMe} ready={role !== p.role} run={run}
      description={itsMe ? t('admin.role.own') : undefined}
    >
      <RoleField value={role} onChange={setRole} />
    </Doing>
  )
}

function Suspend({ open, onClose, details: { person: p }, act }: DoProps & { act: Act }) {
  const { t } = useLanguage()
  const [reason, setReason] = useState('')
  return (
    <Doing
      open={open} onClose={onClose} title={t('admin.suspend.title', { name: p.name })} description={t('admin.suspend.text')} confirm={t('admin.do.suspend')} danger
      run={act(() => adminPeopleApi.suspend(p.id, reason.trim()), t('admin.suspend.done', { name: p.name }))}
    >
      <Textarea id="suspend-reason" label={t('admin.suspend.reason')} hint={t('admin.suspend.reasonHint')} rows={2} maxLength={300} value={reason} onChange={(e) => setReason(e.target.value)} />
    </Doing>
  )
}

function RenewPassword({ open, onClose, details: { person: p }, reload }: DoProps) {
  const { t } = useLanguage()
  const [password, setPassword] = useState('')
  const renew = async () => {
    const made = firstPassword()
    await adminPeopleApi.renewPassword(p.id, (await newPassword(made)).password)
    setPassword(made)
    void reload()
    return false
  }
  if (password) return <HandOver open={open} onClose={onClose} title={t('admin.password.done')} name={p.name} email={p.email} password={password} />
  return (
    <Doing open={open} onClose={onClose} title={t('admin.password.title', { name: p.name })} description={t('admin.password.text', { name: p.name })} confirm={t('admin.password.confirm')} danger run={renew}>
      {!p.recovery_key && <Notice tone="warning">{t('admin.password.noRecoveryKey')}</Notice>}
    </Doing>
  )
}

function Delete({ open, onClose, details: { person: p, confidential } }: DoProps) {
  const { t } = useLanguage()
  const { showToast } = useToast()
  const navigate = useNavigate()
  const [keep, setKeep] = useState(p.used_bytes > 0)
  const [folder, setFolder] = useState(() => t('admin.delete.folderName', { name: p.name }))
  const [manager, setManager] = useState<{ id: string; name: string } | null>(null)
  const run = async () => {
    await adminPeopleApi.remove(p.id, { confirm: p.email, ...(keep && { team_folder: folder.trim(), manager: manager!.id }) })
    showToast(t('admin.delete.done', { name: p.name }))
    void reloadOverview()
    navigate(ADMIN.people)
  }
  return (
    <Doing
      open={open} onClose={onClose} title={t('admin.delete.title', { name: p.name })} description={t('admin.delete.text')} confirm={t('admin.do.delete')} danger size="lg"
      ready={!keep || (!!folder.trim() && !!manager)} typed={{ label: t('admin.delete.type', { email: p.email }), text: p.email }} run={run}
    >
      {confidential.only_member > 0 && <Notice tone="danger">{t('admin.person.onlyMember', { n: confidential.only_member })}</Notice>}
      <fieldset className="space-y-2">
        <legend className="mb-1.5 text-xs font-medium text-content-secondary">{t('admin.delete.files')}</legend>
        {([[true, 'admin.delete.keep'], [false, 'admin.delete.drop']] as const).map(([value, text]) => (
          <label key={text} className="flex cursor-pointer items-start gap-2.5 text-sm text-content">
            <input type="radio" name="their-files" checked={keep === value} onChange={() => setKeep(value)} className="mt-0.5 h-4 w-4 accent-[var(--color-accent)]" />
            {t(text)}
          </label>
        ))}
      </fieldset>
      {keep && (
        <div className="space-y-4 rounded-xl border border-line p-4">
          <Input id="heir-folder" label={t('admin.space.name')} value={folder} maxLength={100} autoComplete="off" onChange={(e) => setFolder(e.target.value)} />
          <div>
            <p className="mb-1.5 text-xs font-medium text-content-secondary">{t('admin.delete.manager')}</p>
            {manager
              ? <Chip onRemove={() => setManager(null)}>{manager.name}</Chip>
              : <PeoplePicker label={t('admin.findPerson')} without={new Set([p.id])} onPick={(who) => { if (who.kind === 'person') setManager(who.person) }} />}
          </div>
        </div>
      )}
    </Doing>
  )
}

// ── Groups, sessions, sign-ins ──────────────────────────────────────────────

/** Runs one small change at a time, says how it went, and looks again. */
function useSmallChange(reload: () => Promise<void>) {
  const { t } = useLanguage()
  const { showToast } = useToast()
  const [busy, setBusy] = useState('')
  const run = async (id: string, does: () => Promise<unknown>, said: string) => {
    setBusy(id)
    try {
      await does()
      showToast(said)
      await reload()
    } catch (err) {
      showToast(adminErrorText(err, t), 'error')
    } finally {
      setBusy('')
    }
  }
  return { busy, run }
}

function InGroups({ details: { person: p, groups }, reload }: { details: PersonDetails; reload: () => Promise<void> }) {
  const { t } = useLanguage()
  const { can } = useAuth()
  const { busy, run } = useSmallChange(reload)
  const [all, setAll] = useState<Group[]>([])
  const may = can('groups.manage')
  useEffect(() => { if (may) peopleApi.groups().then(({ data }) => setAll(data.groups)).catch(() => {}) }, [may])
  const others = all.filter((g) => !groups.some((mine) => mine.id === g.id))
  return (
    <SettingsCard title={t('admin.groups')} testId="person-groups">
      <div className="flex flex-wrap items-center gap-2">
        {groups.map((g) => (
          <Chip key={g.id} onRemove={may && !busy ? () => void run(g.id, () => adminPeopleApi.setMember(g.id, p.id, false), t('admin.group.left', { name: p.name, group: g.name })) : undefined}>{g.name}</Chip>
        ))}
        {groups.length === 0 && <span className="text-sm text-content-tertiary">{t('admin.person.noGroups')}</span>}
      </div>
      {may && others.length > 0 && (
        <Select
          aria-label={t('admin.group.addTo')} value="" disabled={!!busy} containerClassName="mt-4 max-w-xs"
          options={[{ value: '', label: t('admin.group.addTo') }, ...others.map((g) => ({ value: g.id, label: g.name }))]}
          onChange={(e) => {
            const g = others.find((x) => x.id === e.target.value)
            if (g) void run(g.id, () => adminPeopleApi.setMember(g.id, p.id, true), t('admin.group.joined', { name: p.name, group: g.name }))
          }}
        />
      )}
    </SettingsCard>
  )
}

function Sessions({ details: { person: p, open_sessions: open }, reload }: { details: PersonDetails; reload: () => Promise<void> }) {
  const { t } = useLanguage()
  const fmt = useFormat()
  const { me } = useAuth()
  const { busy, run } = useSmallChange(reload)
  return (
    <SettingsCard title={t('sec.activeSessions')} testId="person-sessions">
      {open.length === 0 ? <p className="text-sm text-content-tertiary">{t('admin.person.noSessions')}</p> : (
        <ul className="space-y-2">
          {open.map((s) => (
            <SettingsRow
              key={s.id}
              title={deviceText(s.device) || t('sec.unknownDevice')}
              detail={[whereText(s.location, t) || t('sec.unknownLocation'), s.ip, t('sec.lastActive', { when: fmt.relative(s.last_activity) })].join(' · ')}
              action={p.may_manage && s.id !== me!.session_id && (
                <IconButton
                  size="sm" label={`${t('admin.session.end')}: ${deviceText(s.device) || t('sec.unknownDevice')}`} loading={busy === s.id} disabled={!!busy}
                  onClick={() => void run(s.id, () => adminPeopleApi.endSession(s.id), t('admin.session.ended', { name: p.name }))}
                >
                  <LogOut className="h-4 w-4" />
                </IconButton>
              )}
            />
          ))}
        </ul>
      )}
    </SettingsCard>
  )
}

const SIGN_INS = 25

function SignIns({ id }: { id: string }) {
  const { t } = useLanguage()
  const [entries, setEntries] = useState<SignInEntry[] | null>(null)
  const [total, setTotal] = useState(0)
  const [error, setError] = useState<unknown>(null)
  const [busy, setBusy] = useState(false)
  const load = async (from: number) => {
    setBusy(true)
    try {
      const { data } = await adminPeopleApi.signIns(id, SIGN_INS, from)
      setEntries((was) => (from === 0 ? data.history : [...(was ?? []), ...data.history]))
      setTotal(data.total)
      setError(null)
    } catch (err) {
      setError(err)
    } finally {
      setBusy(false)
    }
  }
  // eslint-disable-next-line react-hooks/exhaustive-deps -- once for each person
  useEffect(() => { void load(0) }, [id])
  return (
    <SettingsCard title={t('admin.person.signIns')} testId="person-sign-ins">
      {error || !entries ? <Missing error={error} onRetry={() => void load(0)} busy={busy} /> : (
        <>
          {entries.length === 0 ? <p className="text-sm text-content-tertiary">{t('admin.person.noSignIns')}</p> : <SignInList entries={entries} />}
          {entries.length < total && <Button className="mt-4" size="sm" onClick={() => void load(entries.length)} loading={busy}>{t('common.showMore')}</Button>}
        </>
      )}
    </SettingsCard>
  )
}
