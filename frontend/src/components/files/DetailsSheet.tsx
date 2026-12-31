import { useCallback, useEffect, useState, type ReactNode } from 'react'
import { Download, RotateCcw, Trash2 } from 'lucide-react'
import { itemsApi, spacesApi, type Crumb, type FileVersion, type Item, type SpaceActivity } from '../../api'
import { useLanguage } from '../../context/LanguageContext'
import { useFormat } from '../../context/PreferencesContext'
import { useSpaces } from '../../context/SpacesContext'
import { useToast } from '../../context/ToastContext'
import { filesChanged } from '../../services/fileChanges'
import { actionText } from '../../utils/actions'
import { fileErrorText } from '../../utils/fileError'
import { typeKey } from '../../utils/fileTypes'
import { formatBytes } from '../../utils/format'
import { saveAddress } from '../../utils/saveAddress'
import { Badge, Button, IconButton, Sheet, SkeletonText, TabBar } from '../ui'
import { canEdit, canManage, spaceName } from './names'
import TryAgain from './TryAgain'

type Tab = 'facts' | 'versions' | 'activity'

/** Everything known about a file or a folder: where it is, who changed it, its
 *  earlier versions and what happened to it. */
export default function DetailsSheet({ open, item: given, onClose }: { open: boolean; item: Item; onClose: () => void }) {
  const { t } = useLanguage()
  const [tab, setTab] = useState<Tab>('facts')
  const [item, setItem] = useState(given)
  const [path, setPath] = useState<Crumb[] | null>(null)

  const reload = useCallback(() => {
    itemsApi.get(given.id).then(({ data }) => { setItem(data.item); setPath(data.path) }).catch(() => setPath([]))
  }, [given.id])
  useEffect(reload, [reload])

  const tabs = [
    { key: 'facts' as const, label: t('files.details') },
    ...(item.kind === 'file' && canEdit(item) ? [{ key: 'versions' as const, label: t('files.versions') }] : []),
    ...(canManage(item) ? [{ key: 'activity' as const, label: t('files.activity') }] : []),
  ]
  return (
    <Sheet open={open} onClose={onClose} title={item.name} size="lg">
      {tabs.length > 1 && <TabBar tabs={tabs} value={tab} onChange={setTab} label={t('files.details')} idBase="item-details" />}
      <div className="min-h-[16rem] pt-4" role="tabpanel" id={`item-details-panel-${tab}`} aria-labelledby={`item-details-tab-${tab}`}>
        {tab === 'facts' && <Facts item={item} path={path} />}
        {tab === 'versions' && <Versions item={item} onChanged={() => { reload(); filesChanged() }} />}
        {tab === 'activity' && <Activity item={item} />}
      </div>
    </Sheet>
  )
}

function Facts({ item, path }: { item: Item; path: Crumb[] | null }) {
  const { t } = useLanguage()
  const fmt = useFormat()
  const { byId } = useSpaces()
  const space = byId(item.space_id)
  const top = space ? spaceName(space, t) : item.place ? (item.place.mine ? t('files.mine') : item.place.space) : ''
  const where = [top, ...(path ?? []).filter((c) => c.id !== item.id).map((c) => c.name)].filter(Boolean).join(' › ')
  const rows: [string, ReactNode][] = [
    [t('table.type'), item.kind === 'folder' ? t('fileList.folder') : t(typeKey(item.mime))],
    ...(item.kind === 'file' ? [[t('table.size'), formatBytes(item.size)] as [string, ReactNode]] : []),
    ...(where ? [[t('files.where'), where] as [string, ReactNode]] : []),
    [t('table.modified'), item.updated_by ? t('files.byAt', { who: item.updated_by, when: fmt.dateTime(item.updated_at) }) : fmt.dateTime(item.updated_at)],
    [t('files.created'), fmt.dateTime(item.created_at)],
    [t('files.youMay'), t(item.role === 'manager' ? 'files.may.manager' : item.role === 'editor' ? 'files.may.editor' : 'files.may.viewer')],
  ]
  return (
    <dl className="divide-y divide-[var(--border-subtle)] text-sm">
      {rows.map(([name, value]) => (
        <div key={name} className="flex gap-4 py-2.5">
          <dt className="w-32 shrink-0 text-content-tertiary">{name}</dt>
          <dd className="min-w-0 flex-1 break-words text-content">{value}</dd>
        </div>
      ))}
    </dl>
  )
}

function Versions({ item, onChanged }: { item: Item; onChanged: () => void }) {
  const { t } = useLanguage()
  const fmt = useFormat()
  const { showToast } = useToast()
  const [versions, setVersions] = useState<FileVersion[] | null>(null)
  const [error, setError] = useState<unknown>(null)
  const [asked, setAsked] = useState('') // about deleting this one
  const [busy, setBusy] = useState('')

  const load = useCallback(() => {
    itemsApi.versions(item.id).then(({ data }) => { setVersions(data.versions); setError(null) }).catch(setError)
  }, [item.id])
  useEffect(load, [load])

  const act = async (id: string, what: () => Promise<unknown>, said: string) => {
    setBusy(id)
    try {
      await what()
      showToast(said)
      onChanged()
      load()
    } catch (err) {
      showToast(fileErrorText(err, t), 'error')
    } finally {
      setBusy('')
      setAsked('')
    }
  }

  if (error && !versions) return <TryAgain error={error} onRetry={load} />
  if (!versions) return <SkeletonText />
  return (
    <>
      <p className="pb-3 text-sm text-content-tertiary">{t(versions.length ? 'files.versionsHint' : 'files.noVersions')}</p>
      <ul className="divide-y divide-[var(--border-subtle)]">
        <li className="flex items-center gap-3 py-2.5">
          <VersionLine version={item.version} size={item.size} by={item.updated_by} at={fmt.dateTime(item.updated_at)} />
          <Badge tone="success">{t('files.current')}</Badge>
        </li>
        {versions.map((v) => (
          <li key={v.id} className="flex flex-wrap items-center gap-x-3 gap-y-2 py-2.5">
            <VersionLine version={v.version} size={v.size} by={v.by} at={fmt.dateTime(v.created_at)} />
            {asked === v.id ? (
              <span className="flex items-center gap-2">
                <span className="text-sm text-content-secondary">{t('files.versionDeleteAsk')}</span>
                <Button size="sm" variant="danger" loading={busy === v.id} onClick={() => act(v.id, () => itemsApi.deleteVersion(item.id, v.id), t('files.versionDeleted'))}>{t('files.deleteForGood')}</Button>
                <Button size="sm" onClick={() => setAsked('')}>{t('common.cancel')}</Button>
              </span>
            ) : (
              <span className="flex items-center gap-0.5">
                <IconButton size="sm" label={t('files.versionDownload', { n: v.version })} onClick={() => saveAddress(itemsApi.versionAddress(item.id, v.id))}><Download className="h-4 w-4" /></IconButton>
                <IconButton size="sm" label={t('files.versionRestore', { n: v.version })} loading={busy === v.id} onClick={() => act(v.id, () => itemsApi.restoreVersion(item.id, v.id), t('files.versionRestored', { n: v.version }))}><RotateCcw className="h-4 w-4" /></IconButton>
                {canManage(item) && <IconButton size="sm" label={t('files.versionDelete', { n: v.version })} onClick={() => setAsked(v.id)}><Trash2 className="h-4 w-4" /></IconButton>}
              </span>
            )}
          </li>
        ))}
      </ul>
    </>
  )
}

function VersionLine({ version, size, by, at }: { version: number; size: number; by: string; at: string }) {
  const { t } = useLanguage()
  return (
    <span className="min-w-[12rem] flex-1">
      <span className="block text-sm font-medium text-content">{t('files.version', { n: version })}</span>
      <span className="num block text-xs text-content-tertiary">{[at, by, formatBytes(size)].filter(Boolean).join(' · ')}</span>
    </span>
  )
}

function Activity({ item }: { item: Item }) {
  const { t } = useLanguage()
  const fmt = useFormat()
  const [entries, setEntries] = useState<SpaceActivity[] | null>(null)
  const [more, setMore] = useState(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<unknown>(null)

  const load = useCallback(async (before?: number) => {
    setBusy(true)
    setError(null)
    try {
      const { data } = await spacesApi.activity(item.space_id, { item: item.id, before })
      setEntries((had) => (before && had ? [...had, ...data.entries] : data.entries))
      setMore(data.more)
    } catch (err) {
      setError(err)
    } finally {
      setBusy(false)
    }
  }, [item.space_id, item.id])
  useEffect(() => { void load() }, [load])

  if (error && !entries) return <TryAgain error={error} onRetry={() => load()} />
  if (!entries) return <SkeletonText />
  if (entries.length === 0) return <p className="text-sm text-content-tertiary">{t('files.noActivity')}</p>
  return (
    <>
      <ul className="divide-y divide-[var(--border-subtle)]">
        {entries.map((e) => (
          <li key={e.seq} className="py-2.5 text-sm">
            <span className="flex flex-wrap items-center gap-2 text-content">
              {actionText(e.action, t)}
              {e.visit && <Badge tone="warning">{t('files.asAdministrator')}</Badge>}
              {e.result !== 'success' && <Badge tone="danger">{t('files.refused')}</Badge>}
            </span>
            {e.item_name && e.item_name !== item.name && <span className="block truncate text-content-secondary">{e.item_name}</span>}
            <span className="block text-xs text-content-tertiary">
              {[e.who || t(e.action.startsWith('link.') ? 'files.visitor' : 'files.server'), fmt.dateTime(e.at)].join(' · ')}
            </span>
          </li>
        ))}
      </ul>
      {!!error && <p className="pt-2 text-sm text-danger">{fileErrorText(error, t)}</p>}
      {more && <div className="flex justify-center pt-3"><Button size="sm" loading={busy} onClick={() => load(entries[entries.length - 1].seq)}>{t('common.showMore')}</Button></div>}
    </>
  )
}
