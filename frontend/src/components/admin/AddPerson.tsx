import { useEffect, useState } from 'react'
import { adminPeopleApi, peopleApi, type Group, type Role } from '../../api'
import { useAuth } from '../../context/AuthContext'
import { useLanguage } from '../../context/LanguageContext'
import type { TranslationKey } from '../../i18n'
import { looksLikeEmail } from '../../utils/email'
import { firstPassword, newPassword } from '../../utils/password'
import { roleText } from '../../utils/roles'
import { Input, Select } from '../ui'
import HandOver from './HandOver'
import { Doing, SizeField, bytesOf, sizeOf } from './kit'

const MAY: Record<Role, TranslationKey> = {
  owner: 'admin.role.ownerMay', admin: 'admin.role.adminMay', auditor: 'admin.role.auditorMay', member: 'admin.role.memberMay',
}

/** The role somebody gets, with what it lets them do. Administrators look after
 *  members; everybody above that is the owners' business. */
export function RoleField({ value, onChange }: { value: Role; onChange: (role: Role) => void }) {
  const { t } = useLanguage()
  const { user } = useAuth()
  const roles: Role[] = user?.role === 'owner' ? ['member', 'auditor', 'admin', 'owner'] : ['member']
  return (
    <Select
      id="person-role" label={t('admin.role')} hint={t(MAY[value])} value={value} onChange={(e) => onChange(e.target.value as Role)}
      options={roles.map((r) => ({ value: r, label: roleText(r, t) }))} disabled={roles.length === 1}
    />
  )
}

/** Makes an account. Its first password is made here, in the browser, like
 *  every password: the server never sees it. */
export default function AddPerson({ open, onClose, onAdded }: { open: boolean; onClose: () => void; onAdded: () => void }) {
  const { t } = useLanguage()
  const [name, setName] = useState('')
  const [email, setEmail] = useState('')
  const [role, setRole] = useState<Role>('member')
  const [limit, setLimit] = useState<'default' | 'none' | 'own'>('default')
  const [size, setSize] = useState(sizeOf(50 * 2 ** 30))
  const [groups, setGroups] = useState<Group[]>([])
  const [inside, setInside] = useState<ReadonlySet<string>>(new Set())
  const [made, setMade] = useState<{ name: string; email: string; password: string } | null>(null)
  useEffect(() => { peopleApi.groups().then(({ data }) => setGroups(data.groups)).catch(() => {}) }, []) // can be done later as well

  const bytes = bytesOf(size)
  const create = async () => {
    const password = firstPassword()
    const { data } = await adminPeopleApi.create({
      name: name.trim(), email: email.trim(), role, password: (await newPassword(password)).password, groups: [...inside],
      ...(limit === 'default' ? {} : { quota_bytes: limit === 'none' ? null : bytes! }),
    })
    setMade({ name: data.person.name, email: data.person.email, password })
    onAdded()
    return false // the password is still to be shown
  }
  if (made) return <HandOver open={open} onClose={onClose} title={t('admin.add.done')} {...made} />

  return (
    <Doing
      open={open} onClose={onClose} title={t('admin.add')} confirm={t('admin.add.confirm')}
      ready={!!name.trim() && looksLikeEmail(email) && (limit !== 'own' || typeof bytes === 'number')} run={create}
    >
      <Input id="person-name" label={t('admin.name')} value={name} maxLength={100} autoFocus autoComplete="off" onChange={(e) => setName(e.target.value)} />
      <Input id="person-email" type="email" label={t('admin.email')} hint={t('admin.add.emailHint')} value={email} maxLength={254} autoComplete="off" spellCheck={false} onChange={(e) => setEmail(e.target.value)} />
      <RoleField value={role} onChange={setRole} />
      <Select
        id="person-limit" label={t('admin.storage')} value={limit} onChange={(e) => setLimit(e.target.value as typeof limit)}
        options={[{ value: 'default', label: t('admin.limit.default') }, { value: 'none', label: t('admin.noLimit') }, { value: 'own', label: t('admin.limit.own') }]}
      />
      {limit === 'own' && <SizeField id="person-quota" label={t('admin.limit.most')} value={size} onChange={setSize} />}
      {groups.length > 0 && (
        <fieldset>
          <legend className="mb-1.5 text-xs font-medium text-content-secondary">{t('admin.groups')}</legend>
          <div className="max-h-40 space-y-0.5 overflow-y-auto rounded-lg border border-line p-1.5">
            {groups.map((g) => (
              <label key={g.id} className="flex cursor-pointer items-center gap-2.5 rounded-md px-2 py-1.5 text-sm text-content hover:bg-surface-hover">
                <input
                  type="checkbox" checked={inside.has(g.id)} className="h-4 w-4 accent-[var(--color-accent)]"
                  onChange={(e) => setInside((was) => { const next = new Set(was); if (e.target.checked) next.add(g.id); else next.delete(g.id); return next })}
                />
                <span className="min-w-0 truncate">{g.name}</span>
              </label>
            ))}
          </div>
        </fieldset>
      )}
    </Doing>
  )
}
