import { useState } from 'react'
import { Pencil, Plus, Trash2, UserMinus, Users } from 'lucide-react'
import { adminPeopleApi, peopleApi, type Group } from '../../api'
import { useAuth } from '../../context/AuthContext'
import { useLanguage } from '../../context/LanguageContext'
import { useToast } from '../../context/ToastContext'
import { useAnswer } from '../../hooks/useAnswer'
import { adminErrorText } from '../../utils/adminError'
import Avatar from '../Avatar'
import PeoplePicker, { GroupMark, type Picked } from '../PeoplePicker'
import { Button, Dialog, EmptyState, IconButton, Input, Textarea, cn } from '../ui'
import { AdminPage, CELL, Doing, Missing, ROW, Table, useWindow } from './kit'

type What = { do: 'make' } | { do: 'change' | 'delete' | 'members'; group: Group }

/** Groups: people who get access together. */
export default function Groups() {
  const { t } = useLanguage()
  const { can } = useAuth()
  const { data, error, busy, reload } = useAnswer('groups', peopleApi.groups)
  const doing = useWindow<What>()
  const may = can('groups.manage')
  const about = doing.about
  return (
    <AdminPage
      title={t('admin.groups')} description={t('admin.groups.about')} testId="admin-groups-page"
      actions={may && <Button id="add-group" variant="primary" leadingIcon={<Plus className="h-4 w-4" />} onClick={() => doing.show({ do: 'make' })}>{t('admin.group.make')}</Button>}
    >
      {!data ? <Missing error={error} onRetry={reload} busy={busy} />
        : data.groups.length === 0 ? <EmptyState icon={<Users className="h-6 w-6" />} title={t('admin.groups.none')} description={t('admin.groups.noneHint')} />
          : (
            <Table
              label={t('admin.groups')} busy={busy}
              columns={[
                { label: t('table.name') },
                { label: t('admin.group.members'), className: 'w-28' },
                { label: t('admin.group.spaces'), className: 'hidden w-36 sm:table-cell' },
                ...(may ? [{ label: t('table.actions'), className: 'w-24', hidden: true }] : []),
              ]}
            >
              {data.groups.map((g) => (
                <tr key={g.id} data-group={g.name} className={ROW}>
                  <td className="max-w-0 px-4 py-2.5">
                    <div className="flex items-center gap-3">
                      <GroupMark />
                      <div className="min-w-0 flex-1">
                        <button type="button" onClick={() => doing.show({ do: 'members', group: g })} className="block max-w-full truncate text-left text-sm font-medium text-content hover:underline">{g.name}</button>
                        {g.description && <span className="block truncate text-xs text-content-tertiary">{g.description}</span>}
                      </div>
                    </div>
                  </td>
                  <td className={cn(CELL, 'num')}>{g.members}</td>
                  <td className={cn(CELL, 'num hidden sm:table-cell')}>{g.spaces}</td>
                  {may && (
                    <td className="px-3 py-2">
                      <div className="flex justify-end">
                        <IconButton size="sm" label={t('admin.group.change', { name: g.name })} onClick={() => doing.show({ do: 'change', group: g })}><Pencil className="h-4 w-4" /></IconButton>
                        <IconButton size="sm" label={t('admin.group.delete', { name: g.name })} onClick={() => doing.show({ do: 'delete', group: g })}><Trash2 className="h-4 w-4" /></IconButton>
                      </div>
                    </td>
                  )}
                </tr>
              ))}
            </Table>
          )}
      {about && (about.do === 'members' ? <Members key={doing.key} open={doing.open} onClose={doing.hide} group={about.group} may={may} onChanged={reload} />
        : about.do === 'delete' ? <Delete key={doing.key} open={doing.open} onClose={doing.hide} group={about.group} reload={reload} />
          : <Describe key={doing.key} open={doing.open} onClose={doing.hide} group={about.do === 'change' ? about.group : null} reload={reload} />)}
    </AdminPage>
  )
}

function Describe({ open, onClose, group, reload }: { open: boolean; onClose: () => void; group: Group | null; reload: () => Promise<void> }) {
  const { t } = useLanguage()
  const { showToast } = useToast()
  const [name, setName] = useState(group?.name ?? '')
  const [about, setAbout] = useState(group?.description ?? '')
  const save = async () => {
    if (group) await adminPeopleApi.changeGroup(group.id, name.trim(), about.trim())
    else await adminPeopleApi.createGroup(name.trim(), about.trim())
    showToast(t('admin.saved'))
    void reload()
  }
  return (
    <Doing
      open={open} onClose={onClose} ready={!!name.trim()} run={save}
      title={group ? t('admin.group.change', { name: group.name }) : t('admin.group.make')} confirm={t(group ? 'common.save' : 'common.create')}
    >
      <Input id="group-name" label={t('table.name')} value={name} maxLength={100} autoFocus autoComplete="off" onChange={(e) => setName(e.target.value)} />
      <Textarea id="group-about" label={t('admin.description')} rows={2} value={about} maxLength={500} onChange={(e) => setAbout(e.target.value)} />
    </Doing>
  )
}

function Delete({ open, onClose, group, reload }: { open: boolean; onClose: () => void; group: Group; reload: () => Promise<void> }) {
  const { t } = useLanguage()
  const { showToast } = useToast()
  const run = async () => {
    await adminPeopleApi.deleteGroup(group.id)
    showToast(t('admin.group.deleted', { name: group.name }))
    void reload()
  }
  return (
    <Doing
      open={open} onClose={onClose} run={run} danger confirm={t('admin.group.deleteConfirm')} title={t('admin.group.delete', { name: group.name })}
      description={t('admin.group.deleteText', { members: group.members, spaces: group.spaces })}
    />
  )
}

function Members({ open, onClose, group, may, onChanged }: { open: boolean; onClose: () => void; group: Group; may: boolean; onChanged: () => Promise<void> }) {
  const { t } = useLanguage()
  const { showToast } = useToast()
  const [changing, setChanging] = useState('')
  const { data, error, busy, reload } = useAnswer(group.id, () => adminPeopleApi.groupMembers(group.id))
  const set = async (id: string, name: string, inside: boolean) => {
    setChanging(id)
    try {
      await adminPeopleApi.setMember(group.id, id, inside)
      showToast(t(inside ? 'admin.group.joined' : 'admin.group.left', { name, group: group.name }))
      await reload()
      void onChanged()
    } catch (err) {
      showToast(adminErrorText(err, t), 'error')
    } finally {
      setChanging('')
    }
  }
  const add = (who: Picked) => { if (who.kind === 'person') void set(who.person.id, who.person.name, true) }
  return (
    <Dialog open={open} onClose={onClose} title={group.name} description={group.description || undefined} size="lg" className="sm:min-h-[26rem]">
      {!data ? <Missing error={error} onRetry={reload} busy={busy} /> : (
        <div className="space-y-4 pt-1">
          {may && <PeoplePicker label={t('admin.group.add')} without={new Set(data.people.map((p) => p.id))} onPick={add} disabled={!!changing} />}
          {data.people.length === 0 ? <p className="text-sm text-content-tertiary">{t('admin.group.empty')}</p> : (
            <ul aria-label={t('admin.group.members')} className="divide-y divide-[var(--border-subtle)]">
              {data.people.map((p) => (
                <li key={p.id} data-member={p.email} className="flex items-center gap-3 py-2">
                  <Avatar name={p.name} src={p.avatar} />
                  <span className="min-w-0 flex-1">
                    <span className="block truncate text-sm text-content">{p.name}</span>
                    <span className="block truncate text-xs text-content-tertiary">{p.email}</span>
                  </span>
                  {may && <IconButton size="sm" label={t('admin.group.takeOut', { name: p.name })} loading={changing === p.id} disabled={!!changing} onClick={() => void set(p.id, p.name, false)}><UserMinus className="h-4 w-4" /></IconButton>}
                </li>
              ))}
            </ul>
          )}
        </div>
      )}
    </Dialog>
  )
}
