/**
 * Space Lens: see what uses the storage and free it up safely.
 *
 *   Overview   how full, by type, forecast, suggestions, activity, largest
 *              folders and formats
 *   Map        a treemap of any folder, with file details and actions
 *   Clean up   duplicates, large files, old files and the Trash, with
 *              multi-select, confirmation and Undo
 *
 * It looks at one space at a time: one's own, or a team folder one manages.
 * It reads names, sizes, types and dates, never what is inside a file. Every
 * action goes through the same requests as Files and Trash
 * (spacelens/actions.ts), and every result is read from the server again.
 */
import { useCallback, useEffect, useId, useRef, useState, type ReactNode } from 'react'
import { Navigate, useNavigate, useParams } from 'react-router-dom'
import { Download, FolderOpen, RefreshCw } from 'lucide-react'
import { spacesApi } from '../api'
import { useLanguage } from '../context/LanguageContext'
import { useSpaces } from '../context/SpacesContext'
import { useToast } from '../context/ToastContext'
import { filesChanged } from '../services/fileChanges'
import { folderPath, lensPath, PLACES, trashPath } from '../utils/places'
import { reclaimableTotal } from '../utils/spaceLens'
import type { LensFile } from '../utils/spaceLensAnalysis'
import { canManage, spaceName } from './files/names'
import { LensIcon } from './icons/AppIcons'
import CleanupTab, { type CleanupActions } from './spacelens/CleanupTab'
import MapTab from './spacelens/MapTab'
import OverviewTab from './spacelens/OverviewTab'
import { ConfirmForeverDialog, ConfirmTrashDialog, ResultBanner, type LensProgress, type LensResult } from './spacelens/dialogs'
import { deleteForever, moveToTrash, restoreFromTrash } from './spacelens/actions'
import { buildReportCsv, downloadCsv } from './spacelens/csv'
import { bytes, count } from './spacelens/format'
import { INDEX_MOST, useSpaceLens } from './spacelens/useSpaceLens'
import type { CleanPreset, CleanView, LensTab } from './spacelens/types'
import { Button, Card, EmptyState, IconButton, Notice, PageHeader, Select, Skeleton, TabBar, cn } from './ui'

const TAB_KEY = 'avikeep:lens:tab'

function readTab(): LensTab {
  try {
    const v = sessionStorage.getItem(TAB_KEY)
    return v === 'map' || v === 'cleanup' ? v : 'overview'
  } catch {
    return 'overview'
  }
}

export default function SpaceLensDashboard() {
  const { t } = useLanguage()
  const navigate = useNavigate()
  const { space } = useParams()
  const { personal, teams, loaded, failed, reload } = useSpaces()
  if (!personal) {
    return (
      <Shell>
        {failed && !loaded
          ? <Card padding="lg"><LoadError onRetry={() => void reload()} /></Card>
          : <Loading />}
      </Shell>
    )
  }
  // Cleaning up takes a manager, so the other team folders are not offered.
  const spaces = [personal, ...teams.filter(canManage)]
  const here = space ? spaces.find((s) => s.id === space) : personal
  if (!here) return <Navigate to={PLACES.lens} replace />
  return (
    <Lens
      key={here.id}
      space={here.id}
      mine={here.mine}
      picker={spaces.length > 1 && (
        <Select
          size="sm"
          aria-label={t('lens.whose')}
          options={spaces.map((s) => ({ value: s.id, label: spaceName(s, t) }))}
          value={here.id}
          onChange={(e) => navigate(lensPath(e.target.value === personal.id ? undefined : e.target.value))}
          containerClassName="w-48"
        />
      )}
    />
  )
}

function Shell({ actions, children }: { actions?: ReactNode; children: ReactNode }) {
  const { t } = useLanguage()
  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <div className="flex-1 overflow-y-auto [scrollbar-gutter:stable]" data-testid="lens-scroll">
        <div className="mx-auto w-full max-w-6xl space-y-5 px-5 pb-12 sm:px-8">
          <PageHeader flush eyebrow={t('dashboard.storage')} title="Space Lens" description={t('lens.subtitle')} actions={actions} />
          {children}
        </div>
      </div>
    </div>
  )
}

function Loading() {
  return (
    <div className="space-y-5" aria-busy="true">
      <Skeleton height="h-10" />
      <Card padding="lg"><Skeleton height="h-8" width="w-48" /><Skeleton height="h-2.5" className="mt-6" /><Skeleton height="h-16" className="mt-6" /></Card>
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-4">
        {[0, 1, 2, 3].map((i) => <Card key={i} padding="md"><Skeleton height="h-14" /></Card>)}
      </div>
      <Card padding="lg"><Skeleton height="h-40" /></Card>
    </div>
  )
}

function LoadError({ onRetry }: { onRetry: () => void }) {
  const { t } = useLanguage()
  return (
    <EmptyState
      icon={<LensIcon className="h-6 w-6" />}
      title={t('lens.loadError.title')}
      description={t('lens.loadError.body')}
      action={<Button variant="primary" onClick={onRetry}>{t('common.retry')}</Button>}
    />
  )
}

/** What the last "Move to Trash" moved: for Undo, and for deleting it for good. */
interface Moved { entries: string[]; bytes: number }

type ForeverTarget =
  | { mode: 'files'; items: { id: string; size: number }[]; count: number; bytes: number }
  | { mode: 'trash'; count: number; bytes: number }

function Lens({ space, mine, picker }: { space: string; mine: boolean; picker: ReactNode }) {
  const { t, currentLanguage: lang } = useLanguage()
  const { showToast } = useToast()
  const navigate = useNavigate()
  const { data, failed, refreshing, version, reload } = useSpaceLens(space)
  const idBase = useId().replace(/:/g, '')

  const [tab, setTabState] = useState<LensTab>(readTab)
  const [cleanView, setCleanView] = useState<CleanView>('duplicates')
  const [preset, setPreset] = useState<CleanPreset | null>(null)
  const [presetKey, setPresetKey] = useState(0)
  const [mapFolder, setMapFolder] = useState<string | null>(null)

  const [confirmTrash, setConfirmTrash] = useState<{ files: LensFile[]; lastCopySets: number } | null>(null)
  const [forever, setForever] = useState<ForeverTarget | null>(null)
  const [progress, setProgress] = useState<LensProgress | null>(null)
  const [result, setResult] = useState<LensResult | null>(null)
  const moved = useRef<Moved>({ entries: [], bytes: 0 })
  const busy = progress !== null

  const setTab = useCallback((next: LensTab) => {
    setTabState(next)
    try { sessionStorage.setItem(TAB_KEY, next) } catch { /* not remembered */ }
  }, [])

  const openCleanup = useCallback((view: CleanView, p?: CleanPreset) => {
    setCleanView(view)
    setPreset(p ?? null)
    setPresetKey((k) => k + 1)
    setTab('cleanup')
  }, [setTab])

  const openMap = useCallback((folderId: string | null) => {
    setMapFolder(folderId)
    setTab('map')
  }, [setTab])

  const refresh = async () => {
    if (!(await reload()) && data) showToast(t('lens.loadError.title'), 'error')
  }

  // ── Actions ────────────────────────────────────────────────────────────────

  /** The lists are read again before the next step can begin: what is gone must
   *  not be there to be ticked. */
  const finish = async (what: LensResult) => {
    await reload()
    setProgress(null)
    setResult(what)
    filesChanged()
  }

  const runTrash = async () => {
    if (!confirmTrash) return
    const { files } = confirmTrash
    setConfirmTrash(null)
    setResult(null)
    setProgress({ kind: 'trash', done: 0, total: files.length })
    const res = await moveToTrash(files.map((f) => f.id), (done, total) => setProgress({ kind: 'trash', done, total }))
    const ok = new Set(res.ok)
    const freed = files.reduce((sum, f) => sum + (ok.has(f.id) ? f.size : 0), 0)
    moved.current = { entries: res.entries, bytes: freed }
    await finish({ kind: 'moved', count: res.ok.length, bytes: freed, failed: res.failed.length })
  }

  const runRestore = async (entries: string[]) => {
    if (!entries.length || busy) return
    setResult(null)
    setProgress({ kind: 'restore', done: 0, total: entries.length })
    const res = await restoreFromTrash(entries, (done, total) => setProgress({ kind: 'restore', done, total }))
    await finish({ kind: 'restored', count: res.ok.length, failed: res.failed.length })
  }

  const runForever = async () => {
    if (!forever) return
    const target = forever
    setForever(null)
    setResult(null)
    setProgress({ kind: 'delete', done: 0, total: target.count })
    if (target.mode === 'trash') {
      const done = await spacesApi.emptyTrash(space).then(() => true, () => false)
      await finish(done ? { kind: 'emptied', bytes: target.bytes } : { kind: 'emptyFailed' })
      return
    }
    const res = await deleteForever(target.items.map((i) => i.id), (done, total) => setProgress({ kind: 'delete', done, total }))
    const ok = new Set(res.ok)
    await finish({
      kind: 'deleted',
      count: res.ok.length,
      bytes: res.failed.length === 0 ? target.bytes : target.items.reduce((sum, i) => sum + (ok.has(i.id) ? i.size : 0), 0),
      failed: res.failed.length,
    })
  }

  const showInFiles = useCallback((folderId: string | null, fileId?: string) => {
    navigate(folderPath(space, folderId, fileId))
  }, [navigate, space])

  const actions: CleanupActions = {
    requestTrash: (files, lastCopySets = 0) => { if (files.length && !busy) setConfirmTrash({ files, lastCopySets }) },
    restore: (entries) => { void runRestore(entries) },
    deleteForever: (items) => {
      if (items.length && !busy) setForever({ mode: 'files', items, count: items.length, bytes: items.reduce((s, i) => s + i.size, 0) })
    },
    emptyTrash: (n, size) => { if (n > 0 && !busy) setForever({ mode: 'trash', count: n, bytes: size }) },
    showInFiles,
    openTrashView: () => navigate(trashPath(mine ? undefined : space)),
  }

  const exportCsv = () => {
    if (!data?.index) return
    const d = new Date()
    const stamp = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
    downloadCsv(buildReportCsv(data.index, t), `space-lens-${stamp}.csv`)
    showToast(t('lens.exported'), 'success')
  }

  // What an action did is no news for ever. "Moved" stays: it carries the way back.
  useEffect(() => {
    if (!result || result.kind === 'moved') return
    const id = window.setTimeout(() => setResult((r) => (r === result ? null : r)), 12_000)
    return () => window.clearTimeout(id)
  }, [result])

  // ── Render ────────────────────────────────────────────────────────────────

  const headerActions = (
    <>
      {picker}
      <Button
        size="sm"
        variant="secondary"
        onClick={exportCsv}
        disabled={!data?.index}
        leadingIcon={<Download className="h-3.5 w-3.5" />}
        data-testid="lens-export"
      >
        {t('lens.export')}
      </Button>
      <IconButton size="sm" variant="secondary" label={t('lens.refresh')} onClick={() => void refresh()} disabled={!data && refreshing}>
        <RefreshCw className={cn('h-4 w-4', refreshing && data && 'animate-spin')} />
      </IconButton>
    </>
  )

  if (!data) {
    return (
      <Shell actions={headerActions}>
        {failed && !refreshing ? <Card padding="lg"><LoadError onRetry={() => void reload()} /></Card> : <Loading />}
      </Shell>
    )
  }

  const r = data.report
  // A result stays in sight after the last file is gone.
  if (r.used === 0 && r.file_count === 0 && r.trash_count === 0 && !result && !progress) {
    return (
      <Shell actions={headerActions}>
        <Card padding="lg">
          <EmptyState
            icon={<LensIcon className="h-6 w-6" />}
            title={t('lens.empty.title')}
            description={t('lens.empty.body')}
            action={<Button variant="primary" leadingIcon={<FolderOpen className="h-4 w-4" />} onClick={() => navigate(mine ? PLACES.files : folderPath(space))}>{t('lens.empty.action')}</Button>}
          />
        </Card>
      </Shell>
    )
  }

  const reclaim = reclaimableTotal(r)
  const tabs = [
    { key: 'overview' as const, label: t('lens.tab.overview') },
    { key: 'map' as const, label: t('lens.tab.map') },
    { key: 'cleanup' as const, label: t('lens.tab.cleanup'), badge: reclaim > 0 ? bytes(reclaim) : undefined },
  ]

  return (
    <>
      <Shell actions={headerActions}>
        <TabBar tabs={tabs} value={tab} onChange={setTab} label={t('lens.tabs')} idBase={idBase} />

        {data.index?.truncated && <Notice>{t('lens.truncated', { n: count(INDEX_MOST, lang) })}</Notice>}
        {!data.index && (
          <Notice tone="warning" action={<Button size="sm" variant="secondary" onClick={() => void refresh()}>{t('common.retry')}</Button>}>
            {t('lens.indexError')}
          </Notice>
        )}

        <ResultBanner
          result={result}
          progress={progress}
          onUndo={() => void runRestore(moved.current.entries)}
          onDeleteNow={() => {
            const { entries, bytes: size } = moved.current
            if (entries.length) setForever({ mode: 'files', items: entries.map((id) => ({ id, size: 0 })), count: entries.length, bytes: size })
          }}
          onDismiss={() => setResult(null)}
        />

        <div
          role="tabpanel"
          id={`${idBase}-panel-${tab}`}
          aria-labelledby={`${idBase}-tab-${tab}`}
          aria-busy={refreshing || undefined}
          className={cn('transition-opacity duration-base ease-out', refreshing && 'opacity-60')}
          data-testid={`lens-tab-${tab}`}
        >
          {tab === 'overview' && <OverviewTab data={data} onOpenCleanup={openCleanup} onOpenMap={openMap} />}
          {tab === 'map' && (
            data.index
              ? <MapTab
                  index={data.index}
                  folderId={mapFolder}
                  onFolder={setMapFolder}
                  onRequestTrash={(files) => actions.requestTrash(files)}
                  onShowInFiles={showInFiles}
                />
              : <Notice>{t('lens.indexError')}</Notice>
          )}
          {tab === 'cleanup' && (
            <CleanupTab
              space={space}
              data={data}
              view={cleanView}
              onView={(v) => { setCleanView(v); setPreset(null) }}
              preset={preset}
              presetKey={presetKey}
              version={version}
              busy={busy}
              actions={actions}
            />
          )}
        </div>
      </Shell>

      <ConfirmTrashDialog
        files={confirmTrash?.files ?? null}
        lastCopySets={confirmTrash?.lastCopySets ?? 0}
        folderPath={(id) => data.index?.path(id) || t('lens.map.root')}
        onConfirm={() => void runTrash()}
        onClose={() => setConfirmTrash(null)}
      />
      <ConfirmForeverDialog
        target={forever}
        onConfirm={() => void runForever()}
        onClose={() => setForever(null)}
      />
    </>
  )
}
