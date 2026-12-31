import { useCallback, useEffect, useState, useSyncExternalStore } from 'react'
import { ArrowLeft, LogOut, MoreHorizontal, Pencil, Trash2 } from 'lucide-react'
import { confidentialApi } from '../../../api/vault'
import { useLanguage } from '../../../context/LanguageContext'
import { useVaultEvents } from '../../../context/RealtimeContext'
import { useToast } from '../../../context/ToastContext'
import { useSlow } from '../../../hooks/useSlow'
import { SpaceBrokenError, type Space, type SpaceNow } from '../../../services/spaces/space'
import { trashed } from '../../../services/spaces/files'
import { refusalOf } from '../../../utils/refusal'
import AskName from '../../files/AskName'
import { ActionDialog, Badge, Button, Checkbox, Dropdown, EmptyState, Notice, SkeletonText, TabBar, useWindow, type DropdownItem } from '../../ui'
import SpaceFiles from './SpaceFiles'
import SpaceHistory from './SpaceHistory'
import SpacePeople from './SpacePeople'
import SpaceTrash from './SpaceTrash'
import TransferList from './TransferList'
import type { SpacesProps } from './SpacesView'
import { ROLE_TEXT, spaceErrorText } from './spaceText'

/** What every part of an open space gets. */
export interface PartProps extends SpacesProps { space: Space; now: SpaceNow }

/** One confidential space: opened, checked, and kept up to date. */
export default function SpacePage({ id, ...props }: SpacesProps & { id: string }) {
  const { t } = useLanguage()
  const { spaces, goTo } = props
  const [space, setSpace] = useState<Space | null>(null)
  const [error, setError] = useState<unknown>(null)

  const look = useCallback(async () => {
    try {
      setSpace(await spaces.open(id))
      setError(null)
    } catch (err) {
      setError(err)
    }
  }, [spaces, id])
  useEffect(() => { void look() }, [look])
  useVaultEvents(() => { void look() })
  const slow = useSlow(!space && !error)

  const back = <Button variant="ghost" size="sm" leadingIcon={<ArrowLeft className="h-4 w-4" />} onClick={() => goTo({ view: 'spaces' })}>{t('vs.back')}</Button>
  if (refusalOf(error).status === 404) {
    return <EmptyState title={t('vs.gone')} description={t('vs.goneHint')} action={<Button onClick={() => goTo({ view: 'spaces' }, true)}>{t('vs.back')}</Button>} />
  }
  if (error && (!space?.now || error instanceof SpaceBrokenError)) {
    return (
      <div className="space-y-4">
        {back}
        <Notice tone={error instanceof SpaceBrokenError ? 'danger' : 'warning'} action={<Button size="sm" onClick={() => { void look() }}>{t('common.retry')}</Button>}>
          {error instanceof SpaceBrokenError
            ? <><p className="font-medium text-content">{t('vs.broken.title')}</p><p className="mt-1">{t('vs.broken.body')}</p></>
            : spaceErrorText(error, t)}
        </Notice>
      </div>
    )
  }
  if (!space) return slow ? <SkeletonText /> : null
  return <Opened {...props} space={space} />
}

const PARTS = ['files', 'people', 'trash', 'history'] as const

function Opened(props: SpacesProps & { space: Space }) {
  const { t } = useLanguage()
  const { showToast } = useToast()
  const { spaces, space, place, goTo } = props
  const now = useSyncExternalStore(space.subscribe, space.get)
  const window = useWindow<'rename' | 'leave' | 'delete'>()
  if (!now) return null
  const { problem } = now
  const manager = now.role === 'manager'
  const managers = now.members.filter((m) => m.role === 'manager').length
  const parts = PARTS.filter((p) => p !== 'history' || manager)
  const part = parts.find((p) => p === place.part) ?? 'files'
  const over = (said: string) => { spaces.forget(space.id); showToast(said); goTo({ view: 'spaces' }, true) }

  const more: DropdownItem[] = [
    ...(manager && !problem ? [{ id: 'rename', label: t('vs.rename'), icon: <Pencil className="h-4 w-4" />, onSelect: () => window.show('rename') }] : []),
    { id: 'leave', label: t('vs.leave'), icon: <LogOut className="h-4 w-4" />, disabled: manager && managers === 1, onSelect: () => window.show('leave') },
    ...(manager ? [{ id: 'delete', label: t('vs.delete'), icon: <Trash2 className="h-4 w-4" />, destructive: true, separatorBefore: true, onSelect: () => window.show('delete') }] : []),
  ]
  const asked = { open: window.open, onClose: window.hide, errorText: (err: unknown) => spaceErrorText(err, t) }
  const part_ = { ...props, now }
  return (
    <section aria-label={now.name} data-space-open={space.id} data-problem={problem ?? ''} className="space-y-5">
      <header className="flex flex-wrap items-center gap-3">
        <Button variant="ghost" aria-label={t('vs.back')} title={t('vs.back')} onClick={() => goTo({ view: 'spaces' })}><ArrowLeft className="h-4 w-4" aria-hidden /></Button>
        <h2 className="min-w-0 truncate text-lg font-semibold text-content">{now.name}</h2>
        <Badge>{t(ROLE_TEXT[now.role])}</Badge>
        <span className="ml-auto">
          <Dropdown label={t('files.more')} items={more} trigger={(p) => <Button id="space-more" aria-label={t('files.more')} title={t('files.more')} {...p}><MoreHorizontal className="h-4 w-4" aria-hidden /></Button>} />
        </span>
      </header>

      {problem === 'older' && <Older {...part_} />}
      {problem === 'contents' && <Contents {...part_} />}
      {now.unreadable.size > 0 && <Notice tone="warning">{t('vs.unreadable', { count: now.unreadable.size })}</Notice>}
      {manager && managers === 1 && !problem && <Notice>{t('vs.onlyManager')}</Notice>}

      {problem !== 'older' && (
        <>
          <TabBar
            idBase="space"
            label={now.name}
            value={part}
            onChange={(p) => goTo({ view: 'spaces', space: space.id, part: p })}
            tabs={parts.map((key) => ({
              key,
              label: t(({ files: 'files.title', people: 'vs.people', trash: 'nav.trash', history: 'vs.history' } as const)[key]),
              badge: key === 'people' ? String(now.members.length) : key === 'trash' ? String(trashed(now.entries).length || '') : undefined,
            }))}
          />
          <div role="tabpanel" id={`space-panel-${part}`} aria-labelledby={`space-tab-${part}`}>
            {part === 'files' ? <SpaceFiles {...part_} />
              : part === 'people' ? <SpacePeople {...part_} />
                : part === 'trash' ? <SpaceTrash {...part_} />
                  : <SpaceHistory {...part_} />}
          </div>
        </>
      )}
      <TransferList transfers={spaces.transfers} />

      {window.about === 'rename' && (
        <AskName key={window.key} open={window.open} title={t('vs.rename')} label={t('vs.name')} start={now.name} confirm={t('action.rename')} save={(name) => space.rename(name)} onClose={window.hide} />
      )}
      {window.about === 'leave' && (
        <ActionDialog
          key={window.key} {...asked} danger title={t('vs.leaveAsk', { name: now.name })} description={t('vs.leaveHint')} confirm={t('vs.leave')}
          run={async () => { await confidentialApi.leave(space.id); over(t('vs.left', { name: now.name })) }}
        />
      )}
      {window.about === 'delete' && (
        <ActionDialog
          key={window.key} {...asked} danger title={t('vs.deleteAsk', { name: now.name })} description={t('vs.deleteHint')} confirm={t('files.deleteForGood')}
          typed={{ label: t('vs.deleteType', { name: now.name }), text: now.name }}
          run={async () => { await confidentialApi.remove(space.id); over(t('vs.deleted', { name: now.name })) }}
        />
      )}
    </section>
  )
}

/** Less than this person saw before. Each decides for themselves. */
function Older({ space }: PartProps) {
  const { t } = useLanguage()
  const [sure, setSure] = useState(false)
  return <Warning id="older" title={t('vs.older.title')} body={t('vs.older.body')} confirm={t('vs.older.accept')} sure={sure} run={() => space.accept()}><Checkbox id="older-sure" checked={sure} onChange={setSure}>{t('vs.older.sure')}</Checkbox></Warning>
}

/** Not what a member signed: it can be looked at, and a manager may accept it. */
function Contents({ space, now }: PartProps) {
  const { t } = useLanguage()
  const [sure, setSure] = useState(false)
  return (
    <Warning id="contents" title={t('vs.contents.title')} body={t('vs.contents.body')} confirm={t('vs.contents.accept')} sure={sure} run={now.role === 'manager' ? () => space.accept() : undefined}>
      {now.role === 'manager' && <Checkbox id="contents-sure" checked={sure} onChange={setSure}>{t('vs.contents.sure')}</Checkbox>}
    </Warning>
  )
}

function Warning({ id, title, body, confirm, sure, run, children }: { id: string; title: string; body: string; confirm: string; sure: boolean; run?: () => Promise<void>; children: React.ReactNode }) {
  const { t } = useLanguage()
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const go = async () => {
    setBusy(true)
    setError('')
    try { await run!() } catch (err) { setError(spaceErrorText(err, t)) } finally { setBusy(false) }
  }
  return (
    <Notice tone="danger">
      <p className="font-medium text-content">{title}</p>
      <p className="mt-1">{body}</p>
      <div className="mt-3 space-y-3">
        {children}
        {run && <Button size="sm" variant="danger" id={`accept-${id}`} disabled={!sure} loading={busy} onClick={() => { void go() }}>{confirm}</Button>}
        {error && <p role="alert" className="text-danger">{error}</p>}
      </div>
    </Notice>
  )
}
