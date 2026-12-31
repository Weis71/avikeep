import { useState, type MouseEvent } from 'react'
import { FolderOpen, MoreHorizontal, Pencil, Plus, ScrollText, Trash2, UserCog, UsersRound } from 'lucide-react'
import { useNavigate } from 'react-router-dom'
import { adminSpacesApi, type Person, type StaffSpace } from '../../api'
import { useAuth } from '../../context/AuthContext'
import { useLanguage } from '../../context/LanguageContext'
import { useSpaces } from '../../context/SpacesContext'
import { useToast } from '../../context/ToastContext'
import { usePages } from '../../hooks/usePages'
import { filesChanged, useFilesChanged } from '../../services/fileChanges'
import { formatBytes } from '../../utils/format'
import { auditPath, folderPath } from '../../utils/places'
import { useItemActions } from '../files/ItemActions'
import PeoplePicker from '../PeoplePicker'
import { count } from '../spacelens/format'
import { Button, Chip, ContextMenu, EmptyState, IconButton, Input, Textarea, cn, type DropdownItem } from '../ui'
import { AdminPage, CELL, Doing, Missing, ROW, SearchField, SizeField, Table, bytesOf, sizeOf, useFilters, useWindow } from './kit'
import OpenFiles from './OpenFiles'
import { reloadOverview } from './overviewStore'
import { usedOf } from './People'

type What = { do: 'make' } | { do: 'change' | 'delete' | 'open'; space: StaffSpace }

/** Every team folder: whose it is, how big it is and who gets in. What is in
 *  one shows only to its members, or on a visit with a reason. */
export default function TeamFolders() {
  const { t, currentLanguage: lang } = useLanguage()
  const { can } = useAuth()
  const navigate = useNavigate()
  const { byId } = useSpaces()
  const { share } = useItemActions()
  const { values, set, any } = useFilters(['q'] as const)
  const doing = useWindow<What>()
  const [menuOf, setMenuOf] = useState<{ at: { x: number; y: number }; space: StaffSpace } | null>(null)
  const may = can('spaces.manage')
  const list = usePages<StaffSpace, { items: StaffSpace[]; more: boolean }>(values.q, async (offset, limit) => {
    const { data } = await adminSpacesApi.list({ kind: 'team', q: values.q, limit, offset })
    return { items: data.spaces, more: offset + data.spaces.length < data.total }
  }, 50, 200)
  useFilesChanged(list.reload)
  const about = doing.about

  const menu = (s: StaffSpace): DropdownItem[] => {
    const inside = !!byId(s.id) // a member, or on a visit already
    return [
      inside ? { id: 'go', label: t('admin.space.go'), icon: <FolderOpen />, onSelect: () => navigate(folderPath(s.id)) }
        : { id: 'open', label: t('admin.open'), icon: <FolderOpen />, onSelect: () => doing.show({ do: 'open', space: s }), disabled: !can('files.open') },
      ...(may ? [
        { id: 'access', label: t('admin.space.access'), icon: <UserCog />, onSelect: () => share({ space: s }) },
        { id: 'change', label: t('admin.space.change'), icon: <Pencil />, onSelect: () => doing.show({ do: 'change', space: s }) },
      ] : []),
      ...(can('audit.view') ? [{ id: 'audit', label: t('admin.space.audit'), icon: <ScrollText />, onSelect: () => navigate(auditPath({ space: s.id })) }] : []),
      ...(may ? [{ id: 'delete', label: t('admin.space.delete'), icon: <Trash2 />, onSelect: () => doing.show({ do: 'delete', space: s }), destructive: true, separatorBefore: true }] : []),
    ]
  }

  return (
    <AdminPage
      title={t('admin.spaces')} description={t('admin.spaces.about')} testId="admin-spaces-page"
      actions={may && <Button id="add-space" variant="primary" leadingIcon={<Plus className="h-4 w-4" />} onClick={() => doing.show({ do: 'make' })}>{t('admin.space.make')}</Button>}
    >
      <SearchField value={values.q} onChange={(q) => set({ q })} label={t('admin.spaces.search')} className="max-w-md" />
      {list.error || list.loading ? <Missing error={list.error} onRetry={list.reload} busy={list.busy} />
        : list.items.length === 0 ? <EmptyState icon={<UsersRound className="h-6 w-6" />} title={t(any ? 'admin.nothingFound' : 'admin.spaces.none')} description={any ? undefined : t('admin.spaces.noneHint')} />
          : (
            <>
              <Table
                label={t('admin.spaces')} busy={list.busy}
                columns={[
                  { label: t('table.name') },
                  { label: t('admin.space.files'), className: 'hidden w-[13%] md:table-cell' },
                  { label: t('admin.space.access'), className: 'hidden w-[15%] md:table-cell' },
                  { label: t('admin.storage'), className: 'hidden w-[22%] sm:table-cell' },
                  { label: t('table.actions'), className: 'w-14', hidden: true },
                ]}
              >
                {list.items.map((s) => (
                  <tr key={s.id} data-space={s.name} className={ROW}>
                    <td className="max-w-0 px-4 py-2.5">
                      <p className="truncate text-sm font-medium text-content">{s.name}</p>
                      <p className="truncate text-xs text-content-tertiary">{s.description || <span className="sm:hidden">{usedOf(s.used_bytes, s.quota_bytes, t('admin.noLimit'))}</span>}</p>
                    </td>
                    <td className={cn(CELL, 'num hidden md:table-cell')}>{count(s.files, lang)}</td>
                    <td className={cn(CELL, 'num hidden md:table-cell')}>{s.members}</td>
                    <td className={cn(CELL, 'num hidden sm:table-cell')} title={s.trash_bytes > 0 ? t('admin.space.trash', { size: formatBytes(s.trash_bytes, 1) }) : undefined}>{usedOf(s.used_bytes, s.quota_bytes, t('admin.noLimit'))}</td>
                    <td className="px-2 py-2 text-right">
                      <IconButton
                        size="sm" label={t('admin.actionsFor', { name: s.name })} aria-haspopup="menu" aria-expanded={menuOf?.space.id === s.id}
                        onClick={(e: MouseEvent<HTMLButtonElement>) => {
                          const { right, bottom } = e.currentTarget.getBoundingClientRect()
                          setMenuOf({ at: { x: right, y: bottom + 4 }, space: s })
                        }}
                      >
                        <MoreHorizontal className="h-4 w-4" />
                      </IconButton>
                    </td>
                  </tr>
                ))}
              </Table>
              {list.more && <div className="flex justify-center"><Button size="sm" onClick={list.loadMore} loading={list.busy}>{t('common.showMore')}</Button></div>}
            </>
          )}
      <ContextMenu
        at={menuOf?.at ?? null} onClose={() => setMenuOf(null)} title={menuOf?.space.name} items={menuOf ? menu(menuOf.space) : []}
        label={menuOf ? t('admin.actionsFor', { name: menuOf.space.name }) : ''}
      />
      {about && (about.do === 'open' ? <OpenFiles key={doing.key} open={doing.open} onClose={doing.hide} space={about.space.id} name={about.space.name} personal={false} />
        : about.do === 'delete' ? <Delete key={doing.key} open={doing.open} onClose={doing.hide} space={about.space} />
          : <Describe key={doing.key} open={doing.open} onClose={doing.hide} space={about.do === 'change' ? about.space : null} />)}
    </AdminPage>
  )
}

/** Something about team folders changed: every list of them looks again. */
function changed() {
  filesChanged()
  void reloadOverview()
}

function Describe({ open, onClose, space }: { open: boolean; onClose: () => void; space: StaffSpace | null }) {
  const { t } = useLanguage()
  const { showToast } = useToast()
  const [name, setName] = useState(space?.name ?? '')
  const [about, setAbout] = useState(space?.description ?? '')
  const [quota, setQuota] = useState(sizeOf(space ? space.quota_bytes : null))
  const [managers, setManagers] = useState<Person[]>([])
  const most = bytesOf(quota)
  const save = async () => {
    if (space) {
      await adminSpacesApi.change(space.id, { name: name.trim(), description: about.trim(), ...(most !== bytesOf(sizeOf(space.quota_bytes)) && { quota_bytes: most }) })
    } else {
      await adminSpacesApi.create({ name: name.trim(), description: about.trim(), quota_bytes: most ?? null, managers: managers.map((m) => m.id) })
    }
    showToast(t(space ? 'admin.saved' : 'admin.space.made', { name: name.trim() }))
    changed()
  }
  return (
    <Doing
      open={open} onClose={onClose} title={space ? t('admin.space.changeTitle', { name: space.name }) : t('admin.space.make')} confirm={t(space ? 'common.save' : 'common.create')}
      ready={!!name.trim() && most !== undefined && (!!space || managers.length > 0)} run={save}
    >
      <Input id="space-name" label={t('table.name')} value={name} maxLength={100} autoFocus autoComplete="off" onChange={(e) => setName(e.target.value)} />
      <Textarea id="space-about" label={t('admin.description')} rows={2} value={about} maxLength={500} onChange={(e) => setAbout(e.target.value)} />
      <SizeField id="space-quota" label={t('admin.limit.most')} hint={t('admin.limit.mostHint')} value={quota} onChange={setQuota} />
      {!space && (
        <div className="space-y-2">
          <p className="text-xs font-medium text-content-secondary">{t('admin.space.managers')}</p>
          {managers.length > 0 && (
            <div className="flex flex-wrap gap-2">
              {managers.map((m) => <Chip key={m.id} onRemove={() => setManagers((was) => was.filter((x) => x.id !== m.id))}>{m.name}</Chip>)}
            </div>
          )}
          <PeoplePicker label={t('admin.findPerson')} without={new Set(managers.map((m) => m.id))} onPick={(who) => { if (who.kind === 'person') setManagers((was) => [...was, who.person]) }} />
          <p className="text-xs text-content-tertiary">{t('admin.space.managersHint')}</p>
        </div>
      )}
    </Doing>
  )
}

function Delete({ open, onClose, space }: { open: boolean; onClose: () => void; space: StaffSpace }) {
  const { t, currentLanguage: lang } = useLanguage()
  const { showToast } = useToast()
  const run = async () => {
    await adminSpacesApi.remove(space.id, space.name)
    showToast(t('admin.space.deleted', { name: space.name }))
    changed()
  }
  return (
    <Doing
      open={open} onClose={onClose} title={t('admin.space.deleteTitle', { name: space.name })} confirm={t('admin.space.delete')} danger run={run}
      description={t('admin.space.deleteText', { files: count(space.files, lang), size: formatBytes(space.used_bytes, 1) })}
      typed={{ label: t('admin.space.deleteType', { name: space.name }), text: space.name }}
    />
  )
}
